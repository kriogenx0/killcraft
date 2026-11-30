// Zig-zag formation check (Alex, 2026-11-30: "lets start running tests with groups of units zig
// zagging commands to see who ends up in front (with formation on)"). A mixed group (front-line
// melee, Medics, ranged troops, siege) on open ground is given a run of move orders in formation
// that turn sharply each time (some right about), some given only once it's there, some while it's
// still on the way. Through each leg it watches who leads along the way the group is going: Medics,
// ranged troops and siege should never be out in front of the front line. Used by zigzag.test.ts
// and by `node src/sim/zigzag.ts [seed...]` (ZZ_DEBUG=1 prints each leg).
import { G, isAir, type Ent } from '../game/state.ts';
import { STEP, TS } from '../game/const.ts';
import { update } from '../game/world.ts';
import { addUnit } from '../game/entity.ts';
import { applyCommand } from '../game/command.ts';
import { formRank } from '../game/order.ts';
import { openField } from './jam.ts';
import { mulberry32 } from '../util/math.ts';
import type { UnitType } from '../data/unit.ts';

/** The groups tried: a full army, and ones without a front line of melee (the ranged troops are the front then). */
export const GROUPS: Record<string, [UnitType, number][]> = {
  mixed: [['swordsman', 4], ['knight', 2], ['medic', 3], ['rifleman', 4], ['crossbowman', 3], ['catapult', 2]],
  ranged: [['medic', 3], ['rifleman', 6], ['crossbowman', 3], ['catapult', 2]],
  tanks: [['medic', 2], ['tank', 4], ['rifleman', 4], ['artillery', 2]],
};

/** The legs: where to, and how long (s) after the last order this one is given (Infinity: once everyone's there). */
const LEGS: [number, number, number][] = [
  [40, 22, Infinity], [20, 40, Infinity], [44, 44, Infinity], [24, 24, Infinity],
  [44, 30, 11], [22, 34, 12], [40, 46, 10], [42, 20, 12], [20, 22, Infinity],
];

export interface LegReport { leg: number; to: [number, number]; samples: number; ahead: Record<string, number>; worst: Record<string, number> }
export interface ZigzagResult { legs: LegReport[]; ahead: Record<string, number>; samples: number; finalAhead: Record<string, number>; strays: number }

/** How far (tiles) in front of the leading front-line unit another counts as out in front. */
export const LEAD_SLACK = 1;
/** Seconds into a leg before anyone is judged (time to turn round and form up). */
export const SETTLE = 5;

const KIND = ['melee', 'medic', 'ranged', 'siege', 'unarmed'];

export function zigzag(seed: number, foes = false, group = 'mixed'): ZigzagResult {
  openField();
  // with foes: small enemy squads to run into on the way, which the front line stops to fight
  if (foes) for (const [x, y] of [[30, 26], [30, 40], [36, 32], [26, 30]]) for (let i = 0; i < 3; i++) addUnit(i ? 'swordsman' : 'rifleman', 1, (x + i) * TS, y * TS);
  const rnd = mulberry32(seed);
  const us: Ent[] = [];
  let k = 0;
  for (const [t, n] of GROUPS[group]) for (let i = 0; i < n; i++, k++) us.push(addUnit(t, 0, (12 + (k % 5) + rnd()) * TS, (28 + Math.floor(k / 5) + rnd()) * TS));
  // shuffle who stands where to start with
  for (let i = us.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [us[i].x, us[j].x] = [us[j].x, us[i].x]; [us[i].y, us[j].y] = [us[j].y, us[i].y]; }
  const ids = us.map((u) => u.id);
  const legs: LegReport[] = [], total: Record<string, number> = {}, finalAhead: Record<string, number> = {};
  let samples = 0, strays = 0;
  for (let l = 0; l < LEGS.length; l++) {
    const [tx, ty, after] = LEGS[l];
    // wait for the last leg to finish (or for the time it's cut short at)
    const t0 = G.gameT;
    while (G.gameT - t0 < (after === Infinity ? 60 : after) && (after !== Infinity || us.some((u) => !u.dead && u.order))) update(STEP);
    if (process.env.ZZ_WHO) console.log(`leg ${l + 1} starts at ${G.gameT.toFixed(0)}s: ${us.map((u) => `${u.type[0]}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? '*' : ''}`).join(' ')}`);
    applyCommand(0, { c: 'move', ids, tx, ty, form: true });
    const live = us.filter((u) => !u.dead && !isAir(u));
    const cx = live.reduce((s, u) => s + u.x, 0) / live.length, cy = live.reduce((s, u) => s + u.y, 0) / live.length;
    const gl = Math.hypot((tx + 0.5) * TS - cx, (ty + 0.5) * TS - cy) || 1, fx = ((tx + 0.5) * TS - cx) / gl, fy = ((ty + 0.5) * TS - cy) / gl;
    const rep: LegReport = { leg: l + 1, to: [tx, ty], samples: 0, ahead: {}, worst: {} };
    const next = LEGS[l + 1]?.[2] ?? Infinity, start = G.gameT;
    const judge = (into: Record<string, number>, worst?: Record<string, number>) => {
      // the front line: the armed rank nearest the front there is (melee, else ranged, else siege)
      const lead = Math.min(...live.filter((u) => u.type !== 'medic').map(formRank));
      const front = Math.max(...live.filter((u) => u.type !== 'medic' && formRank(u) === lead).map((u) => (u.x * fx + u.y * fy) / TS));
      for (const u of live) {
        const r = formRank(u);
        if (u.type !== 'medic' && r <= lead) continue;
        const by = (u.x * fx + u.y * fy) / TS - front;
        if (by > LEAD_SLACK) {
          into[KIND[r]] = (into[KIND[r]] ?? 0) + 1;
          if (worst) worst[KIND[r]] = Math.max(worst[KIND[r]] ?? 0, Math.round(by * 10) / 10);
          if (process.env.ZZ_WHO) console.log(`   t+${(G.gameT - start).toFixed(1)} ${u.type}#${u.id} ${by.toFixed(1)} ahead at ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)} order=${u.order?.t}${(u.order as { sub?: number })?.sub ? ' fighting' : ''} path=${u.path?.length}`);
        }
      }
    };
    const goals = new Map(us.map((u) => [u, u.order?.t === 'move' ? [u.order.gx, u.order.gy] : null]));
    for (let i = 0; G.gameT - start < Math.min(next, 60); i++) {
      const had = us.filter((u) => u.order);
      const tr = G.byId.get(Number(process.env.ZZ_TRACE ?? -1));
      if (tr && i % 5 === 0 && tr.order) console.log(`     #${tr.id} t+${(G.gameT - start).toFixed(1)} ${(tr.x / TS).toFixed(2)},${(tr.y / TS).toFixed(2)} moving=${tr.moving} path=${JSON.stringify(tr.path)} goal=${tr.goal} order=${JSON.stringify(tr.order)}`);
      update(STEP);
      // anyone who gave up the march well short of its spot
      for (const u of had) { const g = goals.get(u); if (!u.order && !u.dead && g && Math.hypot((g[0] + 0.5) * TS - u.x, (g[1] + 0.5) * TS - u.y) > 3 * TS) { strays++; if (process.env.ZZ_WHO) console.log(`   t+${(G.gameT - start).toFixed(1)} ${u.type}#${u.id} stopped at ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)}, its spot ${g}`); } }
      if (G.gameT - start < SETTLE || i % 15) continue;
      if (!us.some((u) => !u.dead && u.order)) break;
      rep.samples++; samples++;
      judge(rep.ahead, rep.worst);
    }
    for (const [kd, n] of Object.entries(rep.ahead)) total[kd] = (total[kd] ?? 0) + n;
    if (next === Infinity) {
      // once there: the block as it stands
      for (let i = 0; i < 20 / STEP && us.some((u) => !u.dead && u.order); i++) update(STEP);
      judge(finalAhead);
    }
    legs.push(rep);
    if (process.env.ZZ_DEBUG) console.log(`leg ${rep.leg} to ${tx},${ty}${LEGS[l][2] === Infinity ? '' : ` (given ${LEGS[l][2]}s into the last)`}: ${rep.samples} looks, out in front: ${JSON.stringify(rep.ahead)} worst ${JSON.stringify(rep.worst)}`);
  }
  return { legs, ahead: total, samples, finalAhead, strays };
}

if (process.argv[1]?.endsWith('zigzag.ts')) {
  const seeds = process.argv.slice(2).map(Number);
  for (const s of seeds.length ? seeds : [1, 2, 3]) {
    const g = process.env.ZZ_GROUP ?? 'mixed', r = zigzag(s, !!process.env.ZZ_FOES, g);
    console.log(`${g} seed ${s}: ${r.samples} looks (×${GROUPS[g].reduce((a, [, n]) => a + n, 0)} units), out in front of the front line: ${JSON.stringify(r.ahead)}; at the end of legs: ${JSON.stringify(r.finalAhead)}; stopped short: ${r.strays}`);
  }
}
