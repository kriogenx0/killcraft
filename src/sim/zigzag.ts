// Zig-zag formation check (Alex, 2026-11-30: "lets start running tests with groups of units zig
// zagging commands to see who ends up in front (with formation on)"; "lets analyze narrow areas").
// A mixed group (front-line melee, Medics, ranged troops, siege) is given a run of move orders in
// formation that turn sharply each time (some right about), some given once it's there, some while
// it's still on the way. Every leg crosses the middle of the map, where the ground can be open, or
// a river with two narrow bridges, a cliff with three gaps, a band of buildings with lanes between
// them, a winding canyon, or a river crossed only by a pair of Waygates. Through each leg it watches
// who leads, by how far each unit still has to walk to the goal (so a file through a gap is judged
// along the way it actually goes): Medics, ranged troops and siege should never be out in front of
// the front line. It also counts units that stop short of their spot or stand stuck with an order,
// how long each leg takes, and whether the block is back in shape once there.
// Used by zigzag.test.ts and by `node src/sim/zigzag.ts [seed...]`
// (ZZ_GROUP=mixed|ranged|tanks, ZZ_MAP=open|bridge|cliffs|town|canyon|waygate|all, ZZ_CHOKE=1 starts strung out in the narrow place, ZZ_FOES=1, ZZ_DEBUG=1 per leg, ZZ_WHO=1 who and where).
import { G, isAir, type Ent } from '../game/state.ts';
import { GRASS, MH, MW, ROCK, STEP, TS, WATER, walkable } from '../game/const.ts';
import { update } from '../game/world.ts';
import { addBuilding, addUnit } from '../game/entity.ts';
import { rebuildBlk } from '../game/map.ts';
import { nearestFree } from '../game/path.ts';
import { syncWaygates } from '../game/aether.ts';
import { applyCommand } from '../game/command.ts';
import { formRank } from '../game/order.ts';
import { waitingTurn } from '../game/formation.ts';
import { openField } from './jam.ts';
import { mulberry32 } from '../util/math.ts';
import type { UnitType } from '../data/unit.ts';

/** The groups tried: a full army, and ones without a front line of melee (the ranged troops are the front then). */
export const GROUPS: Record<string, [UnitType, number][]> = {
  mixed: [['swordsman', 4], ['knight', 2], ['medic', 3], ['rifleman', 4], ['crossbowman', 3], ['catapult', 2]],
  ranged: [['medic', 3], ['rifleman', 6], ['crossbowman', 3], ['catapult', 2]],
  tanks: [['medic', 2], ['tank', 4], ['rifleman', 4], ['artillery', 2]],
};

/** The ground in the middle of the map (columns ~28-36) that every leg crosses. */
export const MAPS: Record<string, () => void> = {
  open: () => {},
  /** a river with two bridges two tiles wide */
  bridge: () => { for (let y = 0; y < MH; y++) for (let x = 29; x < 35; x++) if (!(y >= 23 && y <= 24) && !(y >= 39 && y <= 40)) G.terr[y * MW + x] = WATER; },
  /** a cliff two tiles thick with three gaps three tiles wide */
  cliffs: () => { for (let y = 0; y < MH; y++) if (![19, 20, 21, 32, 33, 34, 45, 46, 47].includes(y)) G.terr[y * MW + 31] = G.terr[y * MW + 32] = ROCK; },
  /** a band of the side's own buildings, two-tile lanes between them */
  town: () => { for (let c = 0; c < 8; c++) for (let r = 0; r < 2; r++) addBuilding('power', 0, 28 + r * 5, 14 + c * 5, false); },
  /** a canyon three tiles wide that winds through a band of rock */
  canyon: () => {
    for (let y = 0; y < MH; y++) for (let x = 27; x < 37; x++) G.terr[y * MW + x] = ROCK;
    const cut = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) G.terr[y * MW + x] = GRASS; };
    cut(27, 30, 30, 32); cut(30, 24, 32, 32); cut(30, 24, 34, 26); cut(32, 24, 34, 40); cut(32, 38, 36, 40);
  },
  /** a river with no way over but a pair of Waygates, one each side */
  waygate: () => {
    for (let y = 0; y < MH; y++) for (let x = 28; x < 36; x++) G.terr[y * MW + x] = WATER;
    addBuilding('waygate', 0, 24, 30, false); addBuilding('waygate', 0, 38, 30, false);
  },
};

/** Where each map's narrow place is (tiles x0, y0, x1, y1): a group can start strung out in and around it. */
export const CHOKES: Record<string, [number, number, number, number]> = {
  open: [26, 26, 37, 34], bridge: [25, 21, 38, 26], cliffs: [27, 30, 36, 37], town: [26, 23, 40, 31], canyon: [26, 28, 37, 34], waygate: [20, 27, 42, 35],
};

/** The legs: where to, and how long (s) after the last order this one is given (Infinity: once everyone's there). */
const LEGS: [number, number, number][] = [
  [40, 22, Infinity], [20, 40, Infinity], [44, 44, Infinity], [24, 24, Infinity],
  [44, 30, 11], [22, 34, 12], [40, 46, 10], [42, 20, 12], [20, 22, Infinity],
];

export interface LegReport { leg: number; to: [number, number]; samples: number; ahead: Record<string, number>; worst: Record<string, number>; secs: number }
export interface ZigzagResult { back: number; worstBack: number; legs: LegReport[]; ahead: Record<string, number>; samples: number; finalAhead: Record<string, number>; strays: number; stuck: number; secs: number }

/** How far (tiles of walking) in front of the leading front-line unit another counts as out in front. */
export const LEAD_SLACK = 1.5;
/** Seconds into a leg before anyone is judged (time to turn round and form up). */
export const SETTLE = 5;
/** Seconds standing still with an order before a unit counts as stuck (the back rank standing by a bridge waits for the whole block to file past it first). */
const STUCK = 12;

const KIND = ['melee', 'medic', 'ranged', 'siege', 'unarmed'];

/** Walking distance (tiles) from every tile to tile (gx, gy), through team 0's Waygates too. */
function walkField(gx: number, gy: number): Float32Array {
  const d = new Float32Array(MW * MH).fill(Infinity), open = (i: number) => !G.blk[i] && walkable(G.terr[i]);
  const q: number[] = [gy * MW + gx];
  d[q[0]] = 0;
  // a small Dijkstra over the grid (diagonals cost more), good enough at this size
  while (q.length) {
    let bi = 0;
    for (let k = 1; k < q.length; k++) if (d[q[k]] < d[q[bi]]) bi = k;
    const i = q[bi];
    q[bi] = q[q.length - 1]; q.pop();
    const x = i % MW, y = (i / MW) | 0;
    const step = (j: number, c: number) => { if (d[i] + c < d[j]) { d[j] = d[i] + c; q.push(j); } };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const j = ny * MW + nx;
      if (!open(j) || (dx && dy && (!open(y * MW + nx) || !open(ny * MW + x)))) continue;
      step(j, dx && dy ? Math.SQRT2 : 1);
    }
    if (G.warp[i] >= 0 && G.warpTeam[i] !== 1) step(G.warp[i], 1);
  }
  return d;
}

/** (with the game's dice seeded too, so a run comes out the same whatever ran before it) */
export function zigzag(seed: number, foes = false, group = 'mixed', map = 'open', inChoke = false): ZigzagResult {
  const prev = Math.random;
  Math.random = mulberry32(seed * 7919 + 11);
  try { return zigzagRun(seed, foes, group, map, inChoke); } finally { Math.random = prev; }
}

function zigzagRun(seed: number, foes = false, group = 'mixed', map = 'open', inChoke = false): ZigzagResult {
  openField();
  MAPS[map]();
  rebuildBlk();
  syncWaygates();
  // with foes: small enemy squads to run into on the way, which the front line stops to fight
  if (foes) for (const [x, y] of [[24, 26], [24, 40], [40, 32], [40, 26]]) for (let i = 0; i < 3; i++) addUnit(i ? 'swordsman' : 'rifleman', 1, (x + i) * TS, y * TS);
  const rnd = mulberry32(seed);
  const us: Ent[] = [];
  let k = 0;
  // (in the choke: strung out through the narrow place and either side of it, as after a fight there)
  const [bx0, by0, bx1, by1] = CHOKES[map], taken = new Set<number>();
  const spot = (): [number, number] => {
    for (;;) {
      const x = bx0 + Math.floor(rnd() * (bx1 - bx0 + 1)), y = by0 + Math.floor(rnd() * (by1 - by0 + 1)), i = y * MW + x;
      if (!taken.has(i) && !G.blk[i] && walkable(G.terr[i]) && G.warp[i] < 0) { taken.add(i); return [x, y]; }
    }
  };
  for (const [t, n] of GROUPS[group]) for (let i = 0; i < n; i++, k++) {
    if (inChoke) { const [x, y] = spot(); us.push(addUnit(t, 0, (x + 0.3 + rnd() * 0.4) * TS, (y + 0.3 + rnd() * 0.4) * TS)); }
    else us.push(addUnit(t, 0, (12 + (k % 5) + rnd()) * TS, (28 + Math.floor(k / 5) + rnd()) * TS));
  }
  // shuffle who stands where to start with
  for (let i = us.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [us[i].x, us[j].x] = [us[j].x, us[i].x]; [us[i].y, us[j].y] = [us[j].y, us[i].y]; }
  const ids = us.map((u) => u.id);
  const legs: LegReport[] = [], total: Record<string, number> = {}, finalAhead: Record<string, number> = {};
  const still = new Map<Ent, [number, number, number]>(), stuckOnes = new Set<Ent>();
  let samples = 0, strays = 0, back = 0, worstBack = 0, legsN = 0;
  const T0 = G.gameT;
  const tick = () => {
    update(STEP);
    for (const u of us) {
      // (the tail of a block waiting its turn at a bridge or gap isn't stuck)
      if (u.dead || !u.order || u.atkT > 0 || waitingTurn(u)) { still.delete(u); continue; }
      const w = still.get(u);
      if (!w || Math.hypot(u.x - w[0], u.y - w[1]) > TS * 0.5) still.set(u, [u.x, u.y, G.gameT]);
      else if (G.gameT - w[2] > STUCK) { if (process.env.ZZ_WHO && !stuckOnes.has(u)) console.log(`   STUCK t=${(G.gameT - T0).toFixed(0)} ${u.type}#${u.id} at ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)} order=${JSON.stringify(u.order)} path=${JSON.stringify(u.path?.slice(0, 3))}`); stuckOnes.add(u); }
    }
  };
  for (let l = 0; l < LEGS.length; l++) {
    const [tx, ty, after] = LEGS[l];
    // wait for the last leg to finish (or for the time it's cut short at)
    const t0 = G.gameT;
    while (G.gameT - t0 < (after === Infinity ? 90 : after) && (after !== Infinity || us.some((u) => !u.dead && u.order))) tick();
    if (process.env.ZZ_WHO) console.log(`leg ${l + 1} starts at ${G.gameT.toFixed(0)}s: ${us.map((u) => `${u.type[0]}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? '*' : ''}`).join(' ')}`);
    applyCommand(0, { c: 'move', ids, tx, ty, form: true });
    const live = us.filter((u) => !u.dead && !isAir(u));
    // judged by the walk to a point well beyond the goal, the way the group is going: the block's
    // front row stands past the goal itself, and should still count as in front
    const cx = live.reduce((s, u) => s + u.x, 0) / live.length / TS, cy = live.reduce((s, u) => s + u.y, 0) / live.length / TS;
    const hl = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy) || 1;
    let fx = Math.round(tx + ((tx + 0.5 - cx) / hl) * 10), fy = Math.round(ty + ((ty + 0.5 - cy) / hl) * 10);
    fx = Math.max(1, Math.min(MW - 2, fx)); fy = Math.max(1, Math.min(MH - 2, fy));
    const far = nearestFree(fx, fy) ?? [tx, ty];
    const field = walkField(far[0], far[1]);
    const left = (u: Ent) => {
      // tiles still to walk: by way of whichever tile round it is best, from exactly where it stands
      const x = Math.floor(u.x / TS), y = Math.floor(u.y / TS);
      let best = Infinity;
      for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
        if (i < 0 || j < 0 || i >= MW || j >= MH) continue;
        best = Math.min(best, field[j * MW + i] + Math.hypot(u.x / TS - i - 0.5, u.y / TS - j - 0.5));
      }
      return best;
    };
    const rep: LegReport = { leg: l + 1, to: [tx, ty], samples: 0, ahead: {}, worst: {}, secs: 0 };
    const next = LEGS[l + 1]?.[2] ?? Infinity, start = G.gameT;
    const judge = (into: Record<string, number>, worst?: Record<string, number>) => {
      // the front line: the armed rank nearest the front there is (melee, else ranged, else siege)
      const lead = Math.min(...live.filter((u) => u.type !== 'medic' && !u.dead).map(formRank));
      const front = Math.min(...live.filter((u) => !u.dead && u.type !== 'medic' && formRank(u) === lead).map(left));
      for (const u of live) {
        const r = formRank(u);
        if (u.dead || (u.type !== 'medic' && r <= lead)) continue;
        const by = front - left(u);
        if (by > LEAD_SLACK && Number.isFinite(by)) {
          into[KIND[r]] = (into[KIND[r]] ?? 0) + 1;
          if (worst) worst[KIND[r]] = Math.max(worst[KIND[r]] ?? 0, Math.round(by * 10) / 10);
          if (process.env.ZZ_WHO) console.log(`   t+${(G.gameT - start).toFixed(1)} ${u.type}#${u.id} ${by.toFixed(1)} ahead at ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)} order=${u.order?.t}${(u.order as { sub?: number })?.sub ? ' fighting' : ''}`);
        }
      }
    };
    const goals = new Map(us.map((u) => [u, u.order?.t === 'move' ? [u.order.gx, u.order.gy] : null]));
    let foughtAt = -Infinity;
    // how far each walks away from where it's going (tiles): turning round to its place behind it
    const prev = new Map(live.map((u) => [u, left(u)])), backed = new Map<Ent, number>(), best = new Map<Ent, number>();
    for (let i = 0; G.gameT - start < Math.min(next, 90); i++) {
      const had = us.filter((u) => u.order);
      // (the spot it was last going to: a block draws up a little past the goal when need be)
      for (const u of had) if (u.order?.t === 'move' && !u.order.sub && goals.get(u)) goals.set(u, [u.order.gx, u.order.gy]);
      tick();
      if (process.env.ZZ_FIGHT && i % 30 === 0) console.log(`   FIGHT t=${(G.gameT - T0).toFixed(0)} ${us.filter((u) => !u.dead && u.order?.t === 'move' && u.order.sub).map((u) => { const t = G.byId.get(u.order!.t === 'move' ? (u.order as { sub: number }).sub : 0); return `${u.type}#${u.id}@${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}->${t?.type}@${t ? (t.x / TS).toFixed(0) + ',' + (t.y / TS).toFixed(0) : ''} hp${t?.hp.toFixed(0)}`; }).join(' ')}`);
      for (const u of live) {
        if (u.dead || !u.order || u.atkT > 0) continue;
        const now = left(u), was = prev.get(u) as number;
        if (Number.isFinite(now) && Number.isFinite(was) && now !== was) {
          // (the furthest it ever got back from the nearest it had come: shuffling to and fro in a crowd doesn't add up)
          best.set(u, Math.min(best.get(u) ?? was, now));
          if (now > was) backed.set(u, Math.max(backed.get(u) ?? 0, now - (best.get(u) as number)));
          if (now > was && process.env.ZZ_TRACE && u.id === Number(process.env.ZZ_TRACE)) console.log(`   BACK leg ${l + 1} t+${(G.gameT - start).toFixed(1)} #${u.id} ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)} left ${was.toFixed(1)}->${now.toFixed(1)} order=${JSON.stringify(u.order)} path=${JSON.stringify(u.path)} moving=${u.moving}`);
          prev.set(u, now);
        }
      }
      // anyone who gave up the march well short of its spot
      for (const u of had) {
        // (or the spot it was given on the tick it finished: the block drawing up beyond the goal)
        const g = goals.get(u), off = (p: number[] | null | undefined) => (p ? Math.hypot((p[0] + 0.5) * TS - u.x, (p[1] + 0.5) * TS - u.y) : Infinity);
        if (u.order || u.dead || !g || Math.min(off(g), off(u.goal)) <= 3 * TS) continue;
        strays++;
        if (process.env.ZZ_WHO) console.log(`   t+${(G.gameT - start).toFixed(1)} ${u.type}#${u.id} stopped at ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)}, its spot ${g}`);
      }
      if (!us.some((u) => !u.dead && u.order)) break;
      if (process.env.ZZ_LATE && l + 1 === Number(process.env.ZZ_LATE) && i % 300 === 0) console.log(`   t+${(G.gameT - start).toFixed(0)} busy: ${us.filter((u) => u.order).map((u) => `${u.type}#${u.id}@${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)}${u.moving ? '' : '.'} p${u.path?.length}`).join(' ')}`);
      // (not while some of the block is off fighting, nor for a few seconds after while it falls back in:
      // the front line chasing a squad that came at it from the side or behind isn't a march)
      if (live.some((u) => !u.dead && u.order?.t === 'move' && u.order.sub && u.type !== 'medic')) foughtAt = G.gameT;
      if (G.gameT - start < SETTLE || i % 15 || G.gameT - foughtAt < SETTLE) continue;
      rep.samples++; samples++;
      judge(rep.ahead, rep.worst);
    }
    rep.secs = Math.round(G.gameT - start);
    if (G.gameT - start > 3) {
      // (a tile's step back and forth while jostling isn't walking back)
      const b = live.map((u) => Math.max(0, (backed.get(u) ?? 0) - 1));
      if (process.env.ZZ_BACKS) for (const [u, v] of backed) if (v > 1) console.log(`   backed leg ${l + 1} ${u.type}#${u.id} ${v.toFixed(1)}`);
      back += b.reduce((a, c) => a + c, 0) / live.length; legsN++;
      worstBack = Math.max(worstBack, ...b);
      if (process.env.ZZ_BACK) console.log(`   leg ${l + 1}: back ${live.map((u, i) => b[i] > 1 ? `${u.type}#${u.id} ${b[i].toFixed(1)}` : '').filter(Boolean).join(', ')}`);
    }
    for (const [kd, n] of Object.entries(rep.ahead)) total[kd] = (total[kd] ?? 0) + n;
    // once there: the block as it stands
    if (next === Infinity && !us.some((u) => !u.dead && u.order)) judge(finalAhead);
    legs.push(rep);
    if (process.env.ZZ_DEBUG) console.log(`leg ${rep.leg} to ${tx},${ty}${LEGS[l][2] === Infinity ? '' : ` (given ${LEGS[l][2]}s into the last)`}: ${rep.secs}s, ${rep.samples} looks, out in front: ${JSON.stringify(rep.ahead)} worst ${JSON.stringify(rep.worst)}`);
  }
  return { back: Math.round((back / Math.max(1, legsN)) * 100) / 100, worstBack: Math.round(worstBack * 10) / 10, legs, ahead: total, samples, finalAhead, strays, stuck: stuckOnes.size, secs: Math.round(G.gameT - T0) };
}

if (process.argv[1]?.endsWith('zigzag.ts')) {
  const seeds = process.argv.slice(2).map(Number), g = process.env.ZZ_GROUP ?? 'mixed', m = process.env.ZZ_MAP ?? 'open';
  for (const map of m === 'all' ? Object.keys(MAPS) : m.split(',')) for (const s of seeds.length ? seeds : [1, 2, 3]) {
    const r = zigzag(s, !!process.env.ZZ_FOES, g, map, !!process.env.ZZ_CHOKE);
    console.log(`${g} on ${map} seed ${s}: ${r.secs}s for all legs (${r.legs.filter((l) => LEGS[l.leg - 1][2] === Infinity).map((l) => l.secs).join('/')}s to arrive), ${r.samples} looks, out in front: ${JSON.stringify(r.ahead)}; once there: ${JSON.stringify(r.finalAhead)}; stopped short ${r.strays}, stuck ${r.stuck}; walked back ${r.back} tiles a leg each on average, worst ${r.worstBack}`);
  }
}
