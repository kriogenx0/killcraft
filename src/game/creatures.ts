// Wild creatures of Greek myth: placing their lairs, how they guard them, beating one down until it
// kneels, and capturing it. Tuning lives in data/creatures.ts.
import { G, defaultStance, hooks, isOrganic, say, tileOf, unitDef, valid, type Ent, type Tile } from './state.ts';
import { GRASS, MH, MW, TS, walkable } from './const.ts';
import { mulberry32 } from '../util/math.ts';
import { WATER_LEVEL, scaleSpot } from '../data/map.ts';
import { UNIT, type UnitType } from '../data/unit.ts';
import {
  BEASTS, CAPTURE_REACH, CAPTURE_TIME, GUARD_RADIUS, LAIR_FFA_SITES, LAIR_PAIRS, LAIR_PAIRS_PER_MAP, LEASH, PACK_CALL, PETRIFY_IMMUNE, PROVOKED_LEASH, PROVOKED_TIME, REBIRTH_HP, RISE_HP,
  RESPAWN_TIME, SONG_RANGE, SUBDUE_AT, SUBDUE_RECOVER, WILD_REGEN, BEE_LIFE, SWARM_EVERY, SWARM_MAX, SWARM_REACH,
} from '../data/creatures.ts';
import { eachInDisk, fairPlaces, images, mapLayout, nearPortal } from './map.ts';
import { addUnit } from './entity.ts';
import { acquire, canAttack, combatStep, isFoe } from './combat.ts';
import { orderMove, setOrder } from './order.ts';
import { followPath, steer, stepOf } from './move.ts';
import { burst, part } from './fx.ts';
import { WEAPON, type WeaponType } from '../data/weapon.ts';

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

function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** The lairs a map with this seed gets, and the creature in each. */
export function lairsFor(seed: number): [Tile, UnitType][] {
  const rnd = mulberry32(seed ^ 0xbea57), kinds = shuffled(BEASTS, rnd);
  // fair maps: the lairs that mirror each other hold the same creature, so no side has the stronger one near
  if (G.teams > 2) return LAIR_FFA_SITES.map((t) => [scaleSpot(t), kinds[0]]);
  return shuffled(LAIR_PAIRS, rnd).slice(0, LAIR_PAIRS_PER_MAP).flatMap((pair, i) => pair.map((t): [Tile, UnitType] => [scaleSpot(t), kinds[i % kinds.length]]));
}

/** A wild creature guarding a lair at this point (px). */
export function addBeast(type: UnitType, x: number, y: number): Ent {
  const u = addUnit(type, -1, x, y);
  u.wild = { lx: x, ly: y, down: false, downT: 0, by: -1, held: 0 };
  return u;
}

/**
 * Put the lairs on a freshly generated map: clear a little meadow around each site, and if the spot
 * is cut off by water or woods, move it to the nearest ground both bases can walk to.
 */
/** No creature's lair this close (tiles) to a side's starting Town Hall. */
export const LAIR_CLEAR = 14;

export function placeCreatures(seed: number): void {
  G.respawns = [];
  const yards = mapLayout().yards.filter((_, t) => !G.absent?.[t]);
  // the lair sites suit the usual corner bases; a mission's own Town Hall spots can land right by one,
  // and its creature then fights off the Workers from the first minute (campaign, Wonders), so skip it
  const lairs = lairsFor(seed).filter(([[sx, sy]]) => !yards.some(([x, y]) => Math.hypot(x + 1.5 - sx, y + 1.5 - sy) < LAIR_CLEAR));
  for (const [sx, sy] of lairs.flatMap(([[x, y]]) => images(x, y))) eachInDisk(sx, sy, 2, (i) => { if (!G.blk[i]) { G.terr[i] = GRASS; G.ore[i] = 0; G.oilField[i] = 0; G.treeWood[i] = 0; G.elev[i] = Math.max(G.elev[i], WATER_LEVEL + 0.08); } });
  const ok = reachable(), taken = new Set<number>();
  // a lair that mirrors another sits the same way from its side's base (fair maps)
  const at = fairPlaces(lairs.map(([t]) => t), (x, y) => { const i = y * MW + x; return !!ok[i] && !G.blk[i] && G.ore[i] === 0 && !G.oilField[i] && !nearPortal(x, y, 2) && !taken.has(i); });
  lairs.forEach(([[sx], type], k) => {
    const best = at[k];
    if (!best) return;
    taken.add(best[1] * MW + best[0]);
    const u = addBeast(type, (best[0] + 0.5) * TS, (best[1] + 0.5) * TS);
    u.face = u.tface = (seed % 8) * 0.8 + sx;
  });
}

export const wildBeasts = (): Ent[] => G.ents.filter((e) => !e.dead && !!e.wild);

/** Is this a wild creature, beaten down and waiting to be captured? */
export const kneeling = (e: Ent): boolean => !!e.wild?.down;

/** The nearest unit that has strayed close to a creature's lair and that it can fight. */
function intruder(u: Ent): Ent | null {
  const w = u.wild;
  if (!w) return null;
  let best: Ent | null = null, bd = GUARD_RADIUS * TS;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || e.team < 0 || !canAttack(u, e)) continue;
    const d = Math.hypot(e.x - u.x, e.y - u.y);
    if (d < bd && Math.hypot(e.x - w.lx, e.y - w.ly) < LEASH * TS) { bd = d; best = e; }
  }
  return best;
}

/**
 * A wild creature was hit by `src`: it wakes at once and goes after it (or, if it can't reach a
 * flyer, after the flyer's side), and the creatures near it wake and join in (Alex: "the moment a
 * creature is attacked, it should wake up and attack").
 */
export function provoke(u: Ent, src: Ent): void {
  if (!u.wild || u.wild.down || src.team < 0) return;
  const until = G.gameT + PROVOKED_TIME;
  for (const e of G.ents) {
    const w = e.wild;
    if (e.dead || !w || w.down) continue;
    if (e !== u && Math.hypot(e.x - u.x, e.y - u.y) > PACK_CALL * TS) continue;
    // a packmate already angry at someone else keeps at it; the one that's hit turns on the latest attacker only if it has nobody to fight
    const cur = w.mad && G.gameT <= w.mad.until ? valid(w.mad.id) : null;
    if (cur && cur !== src && (e !== u || madTarget(e))) { if (cur.team === src.team) w.mad!.until = until; continue; }
    w.mad = { id: src.id, until };
    e.scan = 0; // answer now, not at the next look round
  }
}

/** The unit the creature is angry at, while the anger lasts. */
function madAt(u: Ent): Ent | null {
  const w = u.wild;
  if (!w?.mad) return null;
  const f = G.gameT <= w.mad.until ? valid(w.mad.id) : null;
  if (!f || f.team < 0) w.mad = undefined;
  return f && f.team >= 0 ? f : null;
}

/** Whom an angry creature goes for: whoever hit it, or if it can't hurt that (a flyer), the nearest of its side it can. */
function madTarget(u: Ent): Ent | null {
  const w = u.wild, f = madAt(u);
  if (!w || !f) return null;
  const inLeash = (e: Ent) => Math.hypot(e.x - w.lx, e.y - w.ly) <= PROVOKED_LEASH * TS;
  if (canAttack(u, f) && inLeash(f)) return f;
  let best: Ent | null = null, bd = Infinity;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || e.team !== f.team || !canAttack(u, e) || !inLeash(e)) continue;
    const d = Math.hypot(e.x - u.x, e.y - u.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** A wild creature's turn: fight off intruders near its lair and anyone who hits it, then go home and lick its wounds. */
export function updWild(u: Ent, dt: number): void {
  const w = u.wild;
  if (!w) return;
  if (w.down) {
    u.order = null;
    u.path = null;
    if (w.by < 0 && G.gameT - w.downT > SUBDUE_RECOVER) rise(u);
    return;
  }
  const mad = madAt(u);
  let t = u.order?.t === 'attack' ? valid(u.order.tgt) : null;
  // it chases those who hit it (and their side) further from home than it chases a mere passer-by
  const leash = (e: Ent) => (mad && e.team === mad.team ? PROVOKED_LEASH : LEASH) * TS;
  if (t && (t.team < 0 || Math.hypot(t.x - w.lx, t.y - w.ly) > leash(t))) t = null;
  if (!t) {
    u.scan -= dt;
    if (u.scan <= 0) { u.scan = 0.4; t = (mad && madTarget(u)) || intruder(u); }
  }
  if (t) {
    if (u.order?.t !== 'attack' || u.order.tgt !== t.id) setOrder(u, { t: 'attack', tgt: t.id, auto: true, ox: w.lx, oy: w.ly });
    if (combatStep(u, t, dt)) return;
    setOrder(u, null);
  } else if (u.order?.t === 'attack') setOrder(u, null);
  // nobody about: walk back to the lair and heal
  if (Math.hypot(u.x - w.lx, u.y - w.ly) > TS * 1.2) {
    if (u.order?.t !== 'move') orderMove(u, tileOf(w.lx), tileOf(w.ly));
    if (followPath(u, dt)) setOrder(u, null);
    return;
  }
  if (u.order) setOrder(u, null);
  u.hp = Math.min(u.maxhp, u.hp + u.maxhp * WILD_REGEN * dt);
}

/** Teams with a unit within reach of a creature. */
function sidesNear(u: Ent, reach: number): boolean[] {
  const near = teams().map(() => false);
  for (const e of G.ents) {
    if (e === u || e.dead || e.kind !== 'unit' || e.team < 0) continue;
    if (Math.hypot(e.x - u.x, e.y - u.y) <= reach * TS) near[e.team] = true;
  }
  return near;
}

/** The side capturing a kneeling creature: it has a unit beside it and no other side does. -1 if nobody or contested. */
export function captorOf(u: Ent): number {
  const sides = sidesNear(u, CAPTURE_REACH).flatMap((n, t) => (n ? [t] : []));
  return sides.length === 1 ? sides[0] : -1;
}

/** Health fell to the threshold: the creature stops fighting and kneels. Returns true if it did. */
export function subdue(u: Ent): boolean {
  const w = u.wild;
  if (!w || w.guard || w.down || u.hp > u.maxhp * SUBDUE_AT) return false;
  u.hp = Math.max(1, Math.ceil(u.maxhp * SUBDUE_AT));
  Object.assign(w, { down: true, downT: G.gameT, by: -1, held: 0, mad: undefined });
  setOrder(u, null);
  const near = sidesNear(u, GUARD_RADIUS * 2), name = unitDef(u).name;
  for (const t of teams()) if (near[t]) say(t, `The ${name} kneels! Stand beside it to capture it`);
  return true;
}

function rise(u: Ent): void {
  const w = u.wild;
  if (!w) return;
  Object.assign(w, { down: false, by: -1, held: 0, mad: undefined });
  u.hp = Math.max(u.hp, u.maxhp * RISE_HP);
}

function capture(u: Ent, team: number): void {
  const type = u.type as UnitType, name = UNIT[type].name;
  u.lair = { x: u.wild?.lx ?? u.x, y: u.wild?.ly ?? u.y };
  u.wild = undefined;
  u.team = team;
  u.hp = Math.max(u.hp, u.maxhp * RISE_HP);
  u.stance = defaultStance(u.type, team);
  setOrder(u, null);
  // a fresh start on its new side: no grudges against its captors, and the fire and poison they left on it go out
  u.foe = u.shot = null;
  u.burnT = u.poisonT = 0;
  for (const e of G.ents) if (e.team === team && (e.foe === u.id || e.shot === u.id)) { if (e.foe === u.id) e.foe = null; if (e.shot === u.id) e.shot = null; }
  // a captured creature joins its captor, but catching one doesn't teach the side to train more (Alex, 2026-12-02)
  say(team, `${name} captured! It fights for you now`);
  for (const t of teams()) if (t !== team) say(t, `The enemy captured a ${name}`);
}

/** Advance `dt` seconds of capturing on every kneeling creature. */
export function captureBeasts(dt: number): void {
  for (const u of G.ents) {
    const w = u.wild;
    if (u.dead || !w?.down) continue;
    const team = captorOf(u);
    if (team < 0) { w.by = -1; w.held = 0; continue; }
    if (team !== w.by) { w.by = team; w.held = 0; }
    w.held += dt;
    w.downT = G.gameT; // held: it stays down
    if (w.held >= CAPTURE_TIME - 1e-6) capture(u, team);
  }
}

/**
 * A creature from a lair died (a captured one, or a wild one that drowned or burned): a minute later
 * a new one of its kind turns up somewhere else on the map, wild, well away from everyone's troops
 * and buildings, and that spot is its new lair (Alex, 2026-12-02). Creatures hatched from a Mystery
 * Egg have no lair and stay dead.
 */
export function beastDied(u: Ent): void {
  const home = u.wild ? { x: u.wild.lx, y: u.wild.ly } : u.lair;
  if (!home || !UNIT[u.type as UnitType]?.beast || u.wild?.guard) return;
  G.respawns.push({ type: u.type as string, x: home.x, y: home.y, t: G.gameT + RESPAWN_TIME });
}

/** Tiles a creature coming back keeps from any side's units and buildings, if the map has room. */
export const RESPAWN_CLEAR = 14;

/**
 * A random open spot (px) for a creature to turn up at: ground every base can walk to, not in the
 * woods, on ore or oil or by a portal, and as far as the map allows from every side's units and
 * buildings (and other creatures), ideally RESPAWN_CLEAR tiles or more. Null if the map has no room at all.
 */
export function wildSpot(rnd: () => number = Math.random): { x: number; y: number } | null {
  const ok = reachable(), others = G.ents.filter((e) => !e.dead && (e.team >= 0 || !!e.wild));
  const gap = (x: number, y: number) => {
    let d = Infinity;
    for (const e of others) d = Math.min(d, Math.hypot(e.x / TS - x, e.y / TS - y));
    return d;
  };
  let best: { x: number; y: number } | null = null, bd = -1;
  for (let k = 0; k < 400; k++) {
    const tx = 3 + Math.floor(rnd() * (MW - 6)), ty = 3 + Math.floor(rnd() * (MH - 6)), i = ty * MW + tx;
    if (!ok[i] || G.blk[i] || G.terr[i] !== GRASS || G.ore[i] || G.oilField[i] || G.treeWood[i] || nearPortal(tx, ty, 2)) continue;
    const x = tx + 0.5, y = ty + 0.5, d = gap(x, y);
    if (d >= RESPAWN_CLEAR) return { x: x * TS, y: y * TS };
    if (d > bd) { bd = d; best = { x: x * TS, y: y * TS }; }
  }
  return best;
}

/** Bring back creatures whose minute is up, each somewhere new and away from everyone. */
export function respawnBeasts(): void {
  if (!G.respawns.length) return;
  G.respawns = G.respawns.filter((r) => {
    if (r.t > G.gameT) return true;
    const at = wildSpot() ?? { x: r.x, y: r.y };
    addBeast(r.type as UnitType, at.x, at.y);
    return false;
  });
}

// ---- the creatures' gifts: the Medusa's gaze, the Nemean Lion's hide, the Phoenix's rebirth, the Satyr's pipes ----

/** Is this unit turned to stone right now? */
export const stone = (u: Ent): boolean => (u.stoneT ?? 0) > G.gameT;

/** A Medusa's gaze: the unit turns to stone for `secs`, unless it has only just turned back. */
export function petrify(u: Ent, secs: number): void {
  if (u.kind !== 'unit' || u.wild?.down || G.gameT < (u.stoneT ?? -1e9) + PETRIFY_IMMUNE) return;
  u.stoneT = G.gameT + secs;
  u.moving = false;
  burst('debris', u.x, u.y - 6, 6, 30, 90);
}

/** Arrows, bolts and bullets glance off a hide like the Nemean Lion's. */
export function hideFactor(wt: WeaponType, t: Ent): number {
  const h = t.kind === 'unit' ? unitDef(t).hide : undefined, p = WEAPON[wt].proj;
  return h != null && (p === 'bullet' || p === 'bolt') ? h : 1;
}

/** A Phoenix struck down bursts into flame and rises again, once a life. Returns true if it did. */
export function riseFromAshes(u: Ent): boolean {
  if (u.kind !== 'unit' || u.reborn || !unitDef(u).rebirth) return false;
  u.reborn = true;
  u.hp = u.maxhp * REBIRTH_HP;
  part('flash', u.x, u.y, { max: 0.5, size: 40, z: 40, col: '#ffb030' });
  burst('spark', u.x, u.y, 18, 60, 200, null, 40);
  if (u.team >= 0) say(u.team, `The ${unitDef(u).name} rises from its ashes!`);
  return true;
}

/** Satyrs' pipes heal the friendly foot soldiers and creatures around them. Call once per `dt` seconds. */
export function satyrSong(dt: number): void {
  const pipers = G.ents.filter((e) => !e.dead && e.kind === 'unit' && e.team >= 0 && !!unitDef(e).song && !stone(e));
  if (!pipers.length) return;
  const r = SONG_RANGE * TS;
  for (const u of G.ents) {
    if (u.dead || !isOrganic(u) || u.team < 0 || u.hp >= u.maxhp) continue;
    let rate = 0;
    for (const s of pipers) if (s.team === u.team && Math.hypot(s.x - u.x, s.y - u.y) <= r) rate = Math.max(rate, unitDef(s).song ?? 0);
    if (rate) u.hp = Math.min(u.maxhp, u.hp + u.maxhp * rate * dt);
  }
}

// ---- the Bee Queen's swarm ----

/** What a Bee Queen is fighting right now, if it's close enough to send her swarm at. */
function queenFoe(q: Ent): Ent | null {
  const t = valid(q.order?.t === 'attack' ? q.order.tgt : q.shot);
  return t && isFoe(q, t) && Math.hypot(t.x - q.x, t.y - q.y) <= SWARM_REACH * TS ? t : null;
}

/** A Queen's Bees still flying. */
export const beesOf = (q: Ent): Ent[] => G.ents.filter((e) => !e.dead && e.bee?.q === q.id);

/** A Bee Queen in a fight calls up a few more Bees every SWARM_EVERY seconds, up to SWARM_MAX at once. */
export function callSwarm(q: Ent): void {
  const n = unitDef(q).swarm;
  if (!n || q.dead || kneeling(q) || G.gameT < (q.swarmT ?? 0) || !queenFoe(q)) return;
  q.swarmT = G.gameT + SWARM_EVERY;
  const room = Math.min(n, SWARM_MAX - beesOf(q).length);
  for (let i = 0; i < room; i++) {
    const a = Math.random() * Math.PI * 2, b = addUnit('bee', q.team, q.x + Math.cos(a) * 12, q.y + Math.sin(a) * 12);
    b.bee = { q: q.id, until: G.gameT + BEE_LIFE };
    b.face = b.tface = a;
  }
  if (room > 0) burst('spark', q.x, q.y, 6, 30, 80, null, 30);
}

/** A Bee flies home into its Queen: gone, with no body left behind and no loss counted. */
function flyHome(b: Ent): void {
  b.dead = true;
  hooks.killed(b);
}

/**
 * A Bee's turn: sting whatever its Queen is fighting, or the nearest foe near her, and otherwise
 * buzz round her. It flies home when its time is up, or when she falls, kneels or changes sides.
 */
export function updBee(b: Ent, dt: number): void {
  const q = valid(b.bee?.q);
  if (!q || !b.bee || G.gameT >= b.bee.until || q.team !== b.team || kneeling(q)) { flyHome(b); return; }
  const near = (t: Ent | null): Ent | null => (t && isFoe(b, t) && Math.hypot(t.x - q.x, t.y - q.y) <= SWARM_REACH * TS ? t : null);
  let t = queenFoe(q) ?? near(valid(b.order?.t === 'attack' ? b.order.tgt : null));
  if (!t) {
    b.scan -= dt;
    if (b.scan <= 0) { b.scan = 0.4; t = near(acquire(b, 3, true)); }
  }
  if (t) {
    if (b.order?.t !== 'attack' || b.order.tgt !== t.id) setOrder(b, { t: 'attack', tgt: t.id, auto: true, ox: q.x, oy: q.y });
    if (combatStep(b, t, dt)) return;
  }
  if (b.order) setOrder(b, null);
  // nothing to sting: circle the Queen
  const a = G.gameT * 2.5 + b.id * 1.7, gx = q.x + Math.cos(a) * TS * 0.9, gy = q.y + Math.sin(a) * TS * 0.9;
  if (Math.hypot(gx - b.x, gy - b.y) > 2) steer(b, gx, gy, stepOf(b, dt), dt, true);
}
