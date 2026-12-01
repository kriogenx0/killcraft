// Aether deposits: placing them on the map, drawing Aether from a held deposit, and the tricks the
// hidden units use (slowing hexes and cloaks). Tuning lives in data/aether.ts.
import { G, allied, hooks, say, tileOf, unitDef, type Ent, type Tile } from './state.ts';
import { BUILDING, type BldType } from '../data/building.ts';
import { noteGathered } from './stats.ts';
import { GRASS, MH, MW, TS, walkable } from './const.ts';
import { mulberry32 } from '../util/math.ts';
import { WATER_LEVEL } from '../data/map.ts';
import {
  AETHER_FFA_SHARE, AETHER_FFA_SITES, AETHER_MIDDLE, AETHER_MIDDLE_CHANCE, AETHER_MIDDLE_SHARE, AETHER_PER_DEPOSIT, AETHER_RATE, AETHER_REGROW, AETHER_DRY, AETHER_BANK_REACH, AETHER_CARRY, AETHER_REACH, AETHER_RETURN_MIN, AETHER_SITES,
  CLOAK_DETECT, CLOAK_REVEAL, MAX_WAYGATES, SHARD_DANGER, SHARD_ENEMY_BASE, SHARD_PICKUP, SHARD_SEEK, SHRINE_HEAL, SHRINE_RANGE, SLOW_FACTOR, WARD_FACTOR, WARD_STONE_SIGHT,
} from '../data/aether.ts';
import { AETHER_BANKS, bankAt } from './haul.ts';
import { edgeDist } from './path.ts';
import { eachInDisk, fairPlaces, images, mapLayout, nearPortal, setBlk } from './map.ts';
import { scaleSpot } from '../data/map.ts';

const teams = (): number[] => Array.from({ length: G.teams }, (_, t) => t);

/** Ground tiles reachable on foot from any base (on island maps each side has its own). */
function reachable(): Uint8Array {
  const seen = new Uint8Array(MW * MH), q: number[] = [];
  for (const [ax, ay] of mapLayout().yards) { const s = (ay + 1) * MW + ax + 1; if (!seen[s]) { seen[s] = 1; q.push(s); } }
  while (q.length) {
    const i = q.pop() as number, x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, ni = ny * MW + nx;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || seen[ni] || !walkable(G.terr[ni])) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  return seen;
}

/** The deposit sites a map with this seed gets. */
export function aetherSites(seed: number): Tile[] {
  const rnd = mulberry32(seed ^ 0x5eed);
  // on a bigger map the sites move out with it
  if (G.teams > 2) return AETHER_FFA_SITES.map(scaleSpot);
  return (rnd() < AETHER_MIDDLE_CHANCE ? [...AETHER_SITES, ...AETHER_MIDDLE] : [...AETHER_SITES]).map(scaleSpot);
}

/** A deposit entity holding `amount` Aether (its hp). */
export function addAether(tx: number, ty: number, amount = AETHER_PER_DEPOSIT, full = AETHER_PER_DEPOSIT): Ent {
  const e: Ent = {
    id: G.nextId++, kind: 'source', type: 'aether', team: -1, x: (tx + 0.5) * TS, y: (ty + 0.5) * TS, hp: amount, maxhp: full, dead: false, flash: 0,
    tx, ty, w: 1, h: 1,
    order: null, path: null, goal: null, cd: 0, face: 0, tface: 0, carry: 0,
    scan: 0, rep: 0, px: 0, py: 0, stkT: 0, walk: 0, moving: false, atkT: 0, stance: 'engage', shot: null, breach: null, foe: null, foeT: -99,
    done: true, prog: 1, repairing: false, rally: null,
  };
  setBlk(e, true);
  G.ents.push(e);
  G.byId.set(e.id, e);
  return e;
}

/**
 * Put the deposits on a freshly generated map: clear a little meadow around each site, and if the
 * spot is cut off by water or woods, move it to the nearest ground both bases can walk to.
 */
export function placeAether(seed: number, deposits = true): void {
  G.aether = teams().map(() => 0);
  G.aetherFound = teams().map(() => false);
  G.ward = teams().map(() => false);
  G.mech = teams().map(() => false);
  G.spells = teams().map(() => []);
  G.waygates = [];
  G.warpTeam.fill(-1);
  const sites = deposits ? aetherSites(seed) : [];
  // the meadow round each site, and round its mirror images (a site a tile off its mirror stays fair)
  for (const [sx, sy] of sites.flatMap(([x, y]) => images(x, y))) eachInDisk(sx, sy, 2, (i) => { G.terr[i] = GRASS; G.ore[i] = 0; G.oilField[i] = 0; G.treeWood[i] = 0; G.elev[i] = Math.max(G.elev[i], WATER_LEVEL + 0.08); });
  const ok = reachable();
  // each side's deposits are the same way from its base (fair maps)
  const places = fairPlaces(sites, (x, y) => !!ok[y * MW + x] && G.ore[y * MW + x] === 0 && !G.oilField[y * MW + x] && !G.blk[y * MW + x] && !nearPortal(x, y, 3) && !G.ents.some((e) => e.type === 'aether' && e.tx === x && e.ty === y));
  places.forEach((at, k) => {
    const full = Math.round(AETHER_PER_DEPOSIT * (G.teams > 2 ? AETHER_FFA_SHARE : k >= AETHER_SITES.length ? AETHER_MIDDLE_SHARE : 1));
    if (at) addAether(at[0], at[1], full, full);
  });
}

/** Deposits with Aether left to draw (a dry one stays on the map, growing back). */
export const deposits = (): Ent[] => G.ents.filter((e) => !e.dead && e.type === 'aether' && e.hp >= AETHER_DRY);

/** Every deposit grows back a little, up to full. */
export function regrowAether(dt: number): void {
  for (const d of G.ents) if (!d.dead && d.type === 'aether' && d.hp < d.maxhp) d.hp = Math.min(d.maxhp, d.hp + AETHER_REGROW * dt);
}

/** The team holding a deposit: it has a unit next to it and no other side does. -1 if nobody or contested. */
/** A unit keeps showing its beam this long after its last draw (draws come once a second). */
export const DRAW_SHOW = 1.25;
export const isDrawing = (u: Ent): boolean => (u.drawT ?? 0) > G.gameT;

/** The deposit a drawing unit is drawing from (the nearest one in reach). */
export function drawingFrom(u: Ent): Ent | null {
  let best: Ent | null = null, bd = AETHER_REACH * TS + 4;
  for (const d of deposits()) { const dist = Math.hypot(d.x - u.x, d.y - u.y); if (dist <= bd) { bd = dist; best = d; } }
  return best;
}

export function holderOf(d: Ent): number {
  const r = AETHER_REACH * TS;
  let holder = -1;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || e.team < 0 || (holder >= 0 && allied(e.team, holder))) continue;
    if (Math.hypot(e.x - d.x, e.y - d.y) > r) continue;
    if (holder >= 0) return -1;
    holder = e.team;
  }
  return holder;
}

/**
 * Draw `dt` seconds of Aether from every held deposit into the holder's nearest unit with room to
 * carry it. Nothing is banked here: see bankAether.
 */
export function drawAether(dt: number): void {
  for (const d of deposits()) {
    const team = holderOf(d);
    if (team < 0) continue;
    const r = AETHER_REACH * TS;
    const carrier = G.ents
      .filter((e) => !e.dead && e.kind === 'unit' && e.team === team && (e.ae ?? 0) < AETHER_CARRY - 0.01 && Math.hypot(e.x - d.x, e.y - d.y) <= r)
      .sort((a, b) => Math.hypot(a.x - d.x, a.y - d.y) - Math.hypot(b.x - d.x, b.y - d.y))[0];
    if (!carrier) continue; // everyone here is full: take it home
    const a = Math.min(d.hp, AETHER_RATE * dt, AETHER_CARRY - (carrier.ae ?? 0));
    d.hp -= a;
    carrier.ae = (carrier.ae ?? 0) + a;
    // show it like an attack: the unit turns to the shards and channels a beam, pulsing with each draw
    carrier.drawT = G.gameT + DRAW_SHOW;
    carrier.atkT = Math.max(carrier.atkT, 0.25);
    if (!carrier.order && !carrier.moving) carrier.face = carrier.tface = Math.atan2(d.y - carrier.y, d.x - carrier.x);
  }
}

/** Units carrying Aether bank it once they're near their own Town Hall, Refinery or Resource Drop. */
export function bankAether(): void {
  for (const u of G.ents) {
    if (u.dead || u.kind !== 'unit' || !u.ae) continue;
    const home = bankAt(u, AETHER_BANKS);
    if (!home || edgeDist(u, home) > AETHER_BANK_REACH * TS) continue;
    G.aether[u.team] = (G.aether[u.team] ?? 0) + u.ae;
    hooks.gain(u.team, u.x, u.y, 'aether', u.ae, u.id);
    noteGathered(u.team, 'aether', u.ae);
    u.ae = 0;
    if (!G.aetherFound[u.team]) { G.aetherFound[u.team] = true; say(u.team, 'Aether found! Hidden units revealed'); }
  }
}

/**
 * Return Aether (on unless the player switched it off for this unit): should it walk the Aether it
 * carries home now, ignoring its orders? Not while it's still filling up at a deposit its side holds
 * (once on its way, it keeps going, so it doesn't dither at the edge of a deposit's reach).
 */
export function wantsHome(u: Ent): boolean {
  if (u.kind !== 'unit' || u.team < 0 || u.aeKeep || (u.ae ?? 0) < AETHER_RETURN_MIN) return false;
  if (!u.aeRun && (u.ae ?? 0) < AETHER_CARRY - 0.5) {
    const r = AETHER_REACH * TS;
    if (deposits().some((d) => Math.hypot(d.x - u.x, d.y - u.y) <= r && holderOf(d) === u.team)) return false;
  }
  return true;
}

/** Speed multiplier for a unit (hexed units crawl for a moment). */
export const slowFactor = (u: Ent): number => ((u.slowT ?? 0) > G.gameT ? SLOW_FACTOR : 1);

/** Mark a unit hexed for `secs` seconds. */
export function hex(u: Ent, secs: number): void {
  if (u.kind === 'unit') u.slowT = Math.max(u.slowT ?? 0, G.gameT + secs);
}

/** A cloaked unit fired: it shows for a moment. */
export function unveil(u: Ent): void {
  if (u.kind === 'unit' && unitDef(u).cloak) u.shownT = G.gameT + CLOAK_REVEAL;
}

/** Is `e` a cloaked unit that `team` can't see right now? Enemies very close see through the cloak (a Spy's, only closer still). */
export function cloakedFrom(e: Ent, team: number): boolean {
  if (e.kind !== 'unit' || allied(e.team, team) || e.team < 0 || !unitDef(e).cloak || (e.shownT ?? 0) > G.gameT) return false;
  const r = (unitDef(e).spot ?? CLOAK_DETECT) * TS;
  for (const o of G.ents) {
    if (o.dead || o.team < 0 || !allied(o.team, team) || o.kind === 'source') continue;
    if (o.type === 'wardstone' && o.done && Math.hypot(o.x - e.x, o.y - e.y) <= WARD_STONE_SIGHT * TS) return false;
    if (o.kind === 'unit' && Math.hypot(o.x - e.x, o.y - e.y) <= (unitDef(o).detect ?? 0) * TS) return false; // a Sphinx's eyes
    if (Math.hypot(o.x - e.x, o.y - e.y) - (o.w ? (o.w * TS) / 2 : 0) <= r) return false;
  }
  return true;
}

/** Damage a building takes after its side's Aether Ward. */
export const wardDamage = (t: Ent, dmg: number): number => (t.kind === 'bld' && G.ward[t.team] ? dmg * WARD_FACTOR : dmg);

// ---- Aether structures ----

/** Star Shrines heal their side's units nearby, vehicles and aircraft too. Call once per `dt` seconds. */
export function shrineHeal(dt: number): void {
  const shrines = G.ents.filter((e) => !e.dead && e.type === 'shrine' && e.done);
  if (!shrines.length) return;
  const r = (SHRINE_RANGE + 1) * TS; // from the shrine's centre: its 2×2 footprint plus the range
  for (const u of G.ents) {
    if (u.dead || u.kind !== 'unit' || u.hp >= u.maxhp) continue;
    if (shrines.some((s) => s.team === u.team && Math.hypot(s.x - u.x, s.y - u.y) <= r)) u.hp = Math.min(u.maxhp, u.hp + u.maxhp * SHRINE_HEAL * dt);
  }
}

/** The walkable tile in front of a Waygate where units step in, or null if it's hemmed in. */
function gateTile(b: Ent): Tile | null {
  const cand: Tile[] = [];
  for (let x = b.tx; x < b.tx + b.w; x++) cand.push([x, b.ty + b.h]); // in front (the arch faces +y)
  for (let y = b.ty; y < b.ty + b.h; y++) cand.push([b.tx + b.w, y], [b.tx - 1, y]);
  for (let x = b.tx; x < b.tx + b.w; x++) cand.push([x, b.ty - 1]);
  for (const [x, y] of cand) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
    const i = y * MW + x;
    if (!G.blk[i] && G.terr[i] === GRASS && G.warp[i] < 0) return [x, y];
  }
  return null;
}

/** Link each side's first two finished Waygates. Call whenever Waygates may have changed (cheap). */
export function syncWaygates(): void {
  for (const w of G.waygates) for (const [x, y] of [w.a, w.b]) { G.warp[y * MW + x] = -1; G.warpTeam[y * MW + x] = -1; }
  G.waygates = [];
  for (const team of teams()) {
    const gates = G.ents.filter((e) => !e.dead && e.team === team && e.type === 'waygate' && e.done).sort((a, b) => a.id - b.id).slice(0, MAX_WAYGATES);
    if (gates.length < 2) continue;
    const a = gateTile(gates[0]);
    if (!a) continue;
    G.warp[a[1] * MW + a[0]] = 0; // reserve it while choosing the other end
    const b = gateTile(gates[1]);
    G.warp[a[1] * MW + a[0]] = -1;
    if (!b) continue;
    G.waygates.push({ a, b, team });
    G.warp[a[1] * MW + a[0]] = b[1] * MW + b[0];
    G.warp[b[1] * MW + b[0]] = a[1] * MW + a[0];
    G.warpTeam[a[1] * MW + a[0]] = G.warpTeam[b[1] * MW + b[0]] = team;
  }
}

/** Is this Waygate one of a linked pair? */
export function waygateLinked(b: Ent): boolean {
  if (!G.waygates.some((w) => w.team === b.team)) return false;
  return G.ents.filter((e) => !e.dead && e.team === b.team && e.type === 'waygate' && e.done).sort((x, y) => x.id - y.id).slice(0, MAX_WAYGATES).includes(b);
}

// ---- dropped Aether ----

/** Aether on the ground, dropped by a carrier that fell: a small glowing pickup that doesn't block. */
export function addShard(x: number, y: number, amount: number): Ent {
  const e: Ent = {
    id: G.nextId++, kind: 'source', type: 'shard', team: -1, x, y, hp: amount, maxhp: AETHER_CARRY, dead: false, flash: 0,
    tx: Math.floor(x / TS), ty: Math.floor(y / TS), w: 0, h: 0,
    order: null, path: null, goal: null, cd: 0, face: Math.random() * Math.PI * 2, tface: 0, carry: 0,
    scan: 0, rep: 0, px: x, py: y, stkT: 0, walk: 0, moving: false, atkT: 0, stance: 'engage', shot: null, breach: null, foe: null, foeT: -99,
    done: true, prog: 1, repairing: false, rally: null,
  };
  G.ents.push(e);
  G.byId.set(e.id, e);
  return e;
}

/** A unit carrying Aether died: its Aether falls where it stood (merging into a shard already there). */
export function dropAether(u: Ent): void {
  const a = u.ae ?? 0;
  u.ae = 0;
  if (a <= 0.01 || G.visualOnly) return;
  const near = G.ents.find((e) => !e.dead && e.type === 'shard' && Math.hypot(e.x - u.x, e.y - u.y) < TS * 0.6);
  if (near) { near.hp += a; near.maxhp = Math.max(near.maxhp, near.hp); } else addShard(u.x, u.y, a).maxhp = Math.max(AETHER_CARRY, a);
}

export const shards = (): Ent[] => G.ents.filter((e) => !e.dead && e.type === 'shard');

/** Any unit, of any side, that walks over dropped Aether picks up what it has room for. Call every step. */
export function pickUpShards(): void {
  if (G.visualOnly) return;
  for (const s of G.ents) {
    if (s.dead || s.type !== 'shard') continue;
    for (const u of G.ents) {
      if (u.dead || u.kind !== 'unit' || u.team < 0 || Math.hypot(u.x - s.x, u.y - s.y) > SHARD_PICKUP * TS) continue;
      const a = Math.min(s.hp, AETHER_CARRY - (u.ae ?? 0));
      if (a <= 0.01) continue;
      u.ae = (u.ae ?? 0) + a;
      s.hp -= a;
      if (s.hp <= 0.01) { s.dead = true; hooks.killed(s); break; }
    }
  }
}

/** Can this side see the spot right now? (Computers play without fog, so a Worker's own eyes do for them.) */
function sideSees(u: Ent, x: number, y: number): boolean {
  if (G.reveal || G.sight[u.team]?.[Math.floor(y / TS) * MW + Math.floor(x / TS)] === 2) return true;
  return Math.hypot(x - u.x, y - u.y) <= unitDef(u).sight * TS;
}

/**
 * The nearest dropped Aether a Worker should fetch, if it has room: within `reach` tiles, somewhere
 * its side can see, not where an armed enemy (or enemy tower) is about or in the enemy's base, and
 * not one another of the side's Workers is already on its way to.
 */
export function shardFor(u: Ent, reach = SHARD_SEEK): Ent | null {
  if ((u.ae ?? 0) >= AETHER_CARRY - 0.5) return null;
  let best: Ent | null = null, bd = reach * TS, foes: Ent[] | null = null, bases: Ent[] = [];
  for (const s of G.ents) {
    if (s.dead || s.type !== 'shard') continue;
    const d = Math.hypot(s.x - u.x, s.y - u.y);
    if (d >= bd || !sideSees(u, s.x, s.y)) continue;
    if (!foes) {
      foes = G.ents.filter((e) => !e.dead && e.team >= 0 && !allied(e.team, u.team) && (e.kind === 'unit' ? !!unitDef(e).weapon && e.type !== 'worker' : e.kind === 'bld' && !!BUILDING[e.type as BldType]?.weapon));
      bases = G.ents.filter((e) => !e.dead && e.team >= 0 && e.kind === 'bld' && !allied(e.team, u.team));
    }
    if (foes.some((e) => Math.hypot(e.x - s.x, e.y - s.y) < SHARD_DANGER * TS)) continue;
    if (bases.some((e) => Math.hypot(e.x - s.x, e.y - s.y) < SHARD_ENEMY_BASE * TS)) continue;
    const tx = tileOf(s.x), ty = tileOf(s.y);
    if (G.ents.some((w) => w !== u && !w.dead && w.team === u.team && w.type === 'worker' && w.order?.t === 'move' && w.order.gx === tx && w.order.gy === ty)) continue;
    bd = d; best = s;
  }
  return best;
}
