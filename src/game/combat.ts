// Weapons, damage by armor class, target acquisition and projectiles.
import { G, allied, demonAfter, fair, hostile, hooks, altOf, bldDef, isAir, reactOf, tileOf, unitDef, valid, type Ent, type Projectile } from './state.ts';
import { noteKill } from './stats.ts';
import { MW, TS } from './const.ts';
import { clamp, lerp } from '../util/math.ts';
import { CHAIN_FALLOFF, CHAIN_REACH, WEAPON, type ArmorClass, type WeaponType } from '../data/weapon.ts';
import { isWall } from '../data/building.ts';
import { edgeDist } from './path.ts';
import { angleDiff, approach, steer, stepOf, turnToward } from './move.ts';
import { kill, lowPower } from './entity.ts';
import { dropSalvage } from './economy.ts';
import { payBounty } from './bounty.ts';
import { burst, explosion, impact, part, zap } from './fx.ts';
import { orderFlee, setOrder } from './order.ts';
import { evade, evades, mayRun } from './evade.ts';
import { cloakedFrom, hex, unveil, wardDamage } from './aether.ts';
import { hideFactor, kneeling, petrify, provoke, riseFromAshes, subdue } from './creatures.ts';
import { GUARD_RADIUS as WILD_REACH } from '../data/creatures.ts';
import { armorFactor, weaponFactor } from './upgrade.ts';
import { applyElement, elementMult, soakShield } from './spells.ts';
import { stoneLands } from './weather.ts';
import { sparkTrees } from './wildfire.ts';
import { FIRE_CATCH, FIRE_CATCH_CD } from '../data/wildfire.ts';

/** A fast-firing flame (a Flamethrower's hose) catches the woods less per shot, so by the second it's no worse than a dragon's breath. */
const catchChance = (cd: number): number => FIRE_CATCH * Math.min(1, cd / FIRE_CATCH_CD);

const ALERT_COOLDOWN = 8;
const TURRET_TURN = 4.5;
const AIM_TOLERANCE = 0.2;
/** A jet fires when its nose is within this many radians of the target (missiles seek the rest of the way). */
const JET_AIM = 0.6;
/** seconds from the start of a swing or thrust until the blow lands (and the damage with it) */
export const MELEE_LAND = 0.15;
/** how far a target may step away mid-swing and still be struck (px) */
const MELEE_SLACK = 12;
/** tracer and flash colours for weapons that don't fire plain lead */
const BEAM_COL: Partial<Record<WeaponType, string>> = { starbeam: '#c9a8ff', hexrifle: '#9dff8a', lightning: '#bfe4ff', chainspell: '#a8dcff', railgun: '#8ad8ff', gaze: '#b8ff70' };

export const armorOf = (e: Ent): ArmorClass => (e.kind === 'unit' ? unitDef(e).armor : 'building');
export const weaponOf = (e: Ent): WeaponType | null => (e.kind === 'unit' ? unitDef(e).weapon : e.kind === 'bld' ? bldDef(e).weapon ?? null : null);

/** Can this weapon hurt this target at all? (Swords can't reach aircraft; flak only fires upward.) */
export const canHit = (wt: WeaponType | null, t: Ent): boolean => !!wt && t.kind !== 'source' && WEAPON[wt].vs[armorOf(t)] > 0 && seaRule(WEAPON[wt], t);
/**
 * Ships and the weapons that reach them (game/naval.ts): blades and claws can't reach a ship, only
 * deep weapons (torpedoes, depth charges) reach a submerged Submarine, and a torpedo only hits ships.
 */
/** Depth charges hit a submerged Submarine harder (the Destroyer's job). */
const depthFactor = (w: (typeof WEAPON)[WeaponType], t: Ent): number => (w.depth && t.kind === 'unit' && unitDef(t).submerged ? w.depth : 1);
function seaRule(w: (typeof WEAPON)[WeaponType], t: Ent): boolean {
  const d = t.kind === 'unit' ? unitDef(t) : null;
  if (!d?.sea) return !w.naval;
  if (w.proj === 'melee') return false;
  return !d.submerged || !!w.deep;
}
/** Can this unit or turret attack this target? */
export const canAttack = (s: Ent, t: Ent): boolean => canHit(weaponOf(s), t);
/**
 * Is `t` still fair game for `s`: alive, not on its side, and a real enemy, a demon, or a wild
 * creature that's still fighting? A creature changes sides when it's captured, so a target picked a moment ago may
 * have become a friend since.
 */
export const isFoe = (s: { team: number }, t: Ent): boolean => !t.dead && !allied(s.team, t.team) && fair(t) && !kneeling(t);

/** `dot`: a tick of burning or poison, which neither sprays sparks nor sends the unit after whoever caused it. `quiet`: weather, which raises no "under attack" alarm. */
export function dealDamage(t: Ent, dmg: number, src: Ent | null, dot = false, quiet = false): void {
  if (t.dead || t.kind === 'source' || kneeling(t)) return;
  const raw = Math.max(1, wardDamage(t, dmg * weaponFactor(src) * armorFactor(t)));
  const left = dot ? raw : soakShield(t, raw);
  t.hp -= left;
  t.flash = 0.1;
  if (!dot) t.hitT = G.gameT;
  if (left <= 0) { /* the Shield took it all */ } else if (dot) { /* the flames and fumes show it (render3d/status3d.ts) */ } else if (t.kind === 'unit' && unitDef(t).cls === 'infantry') burst('blood', t.x, t.y - 6, 3, 30, 90);
  else if (isAir(t)) burst('spark', t.x, t.y, 3, 50, 140, null, altOf(t));
  else burst('spark', t.x + (Math.random() - 0.5) * (t.w || 0.6) * TS * 0.6, t.y - 6, 3, 50, 140);
  if (t.team >= 0 && !quiet) {
    if (t.team === G.viewer) G.lastAlert = { x: t.x, y: t.y };
    if (!G.demo && G.gameT - G.alertT[t.team] > ALERT_COOLDOWN) {
      G.alertT[t.team] = G.gameT;
      hooks.notify(t.team, t.kind === 'bld' ? 'Our base is under attack!' : 'Unit under attack!');
      hooks.alert(t.team, t.x, t.y, t.id, t.type);
    }
  }
  if (t.wild && subdue(t)) return; // wild creatures kneel instead of dying
  if (t.hp <= 0 && riseFromAshes(t)) return; // a Phoenix bursts alight and rises again, once
  if (t.hp <= 0) { noteKill(t, src); hooks.killedBy(t, src); payBounty(t, src); kill(t); dropSalvage(t); return; }
  if (dot || t.kind !== 'unit' || !src || src.dead || allied(src.team, t.team) || !fair(src)) return;
  // remember who started it: a unit keeps fighting its first attacker rather than flitting between them
  if (!attacker(t) || t.foe === src.id) { t.foe = src.id; t.foeT = G.gameT; }
  // the unit reacts as it's set to when attacked (reactOf): evaders run, pursuers go after the attacker,
  // the rest stay where they are. Orders you gave come first: only an idle unit, or one at work or in a
  // fight it picked itself, runs. A wild creature wakes, with its packmates, and goes after its
  // attacker on its own longer leash (provoke, updWild).
  if (t.wild) { provoke(t, src); return; }
  const r = reactOf(t), o = t.order;
  if (evades(t)) { if (mayRun(t) && !(o?.t === 'move' && o.flee)) evade(t, src); return; }
  if (r === 'evade' && (!o || o.t === 'harvest' || (o.t === 'attack' && o.auto) || (o.t === 'heal' && !o.sent))) orderFlee(t, src);
  else if (r === 'pursue' && !o && t.stance === 'engage' && canAttack(t, src)) setOrder(t, { t: 'attack', tgt: src.id, auto: true, ox: t.x, oy: t.y });
}

/** Heavy blasts that shake the ground where they land (Alex 2026-12-04: catapults and artillery), by how hard. */
const QUAKE: Partial<Record<WeaponType, number>> = { catapult: 0.55, howitzer: 0.7, bertha: 1, meteor: 0.6, frostcomet: 0.5, cruisemissile: 0.7, jetbomb: 0.55, quake: 0.3 };

function hit(wt: WeaponType, t: Ent, src: Ent | null, x: number, y: number): void {
  const w = WEAPON[wt], blast = w.proj === 'boulder' || wt === 'quake' ? impact : explosion;
  if (QUAKE[wt]) hooks.shake(x, y, QUAKE[wt]);
  if (w.proj === 'melee' && armorOf(t) !== 'none') burst('spark', (x + (src?.x ?? x)) / 2, (y + (src?.y ?? y)) / 2 - 8, 4, 60, 160); // steel on steel
  // a bullet striking: a small flash where it lands, so every hit reads at a glance
  if (w.proj === 'bullet') part('flash', x + (Math.random() - 0.5) * 6, y - 6, { max: 0.09, size: wt === 'starbeam' ? 16 : 6, z: altOf(t), col: BEAM_COL[wt] ?? '#fff2c0' });
  if (G.visualOnly) { if (w.splash) blast(x, y, w.splash); return; } // the server decides damage
  dealDamage(t, w.dmg * w.vs[armorOf(t)] * elementMult(w.element, t) * hideFactor(wt, t) * depthFactor(w, t), src);
  applyElement(t, w.element, src);
  if (w.element === 'fire') sparkTrees(x, y, w.splash, catchChance(w.cd)); // a stray flame can catch the woods
  if (w.slow) hex(t, w.slow);
  if (w.petrify && !t.dead) petrify(t, w.petrify);
  if (!w.splash) return;
  blast(x, y, w.splash);
  for (const e of G.ents) {
    if (e === t || e.dead || e.kind !== 'unit' || (src && allied(e.team, src.team)) || (src?.demon && !demonAfter(src, e.team) && e.team >= 0) || !canHit(wt, e)) continue;
    if (Math.hypot(e.x - x, e.y - y) < w.splash + unitDef(e).radius) { dealDamage(e, w.dmg * 0.5 * w.vs[armorOf(e)] * elementMult(w.element, e) * hideFactor(wt, e) * depthFactor(w, e), src); applyElement(e, w.element, src); }
  }
}

/** Fire a weapon from a unit or turret at a target. */
export function fire(s: Ent, wt: WeaponType, t: Ent): void {
  // buildings shoot from their top (a tall tower from its battlements), units from the hip
  // aircraft shoot from where they fly
  const air = isAir(s), z = s.kind === 'bld' ? Math.max(16, bldDef(s).top) : air ? altOf(s) : 8;
  const w = WEAPON[wt], mx = s.x + Math.cos(s.tface) * (s.kind === 'bld' ? 16 : 12), my = s.y - (s.kind === 'bld' ? z - 2 : air ? 0 : 6) + Math.sin(s.tface) * 10;
  s.atkT = w.swing ?? 0.25;
  unveil(s);
  hooks.fired(s, wt, t);
  if (w.proj === 'melee') {
    // the swing starts now; the blow and its damage land as the blade comes down (see updProjs)
    // many heads bite many foes at once
    // a sweeping swing catches what's in its arc, up to `heads` foes if it has a limit
    const more = w.sweep ? otherFoesInReach(s, t, wt, (w.heads ?? 99) - 1, w.sweep) : w.heads ? otherFoesInReach(s, t, wt, w.heads - 1) : [];
    for (const e of [t, ...more])
      G.projs.push({ kind: 'melee', x: s.x, y: s.y, z: 0, z0: 0, tid: e.id, dmg: w.dmg, src: s.id, team: s.team, weapon: wt, sp: 0, d0: 0, tr: 0, a: 0, dead: false });
    return;
  }
  // gunpowder flashes; bows and catapults don't
  const bomb = wt === 'bomb' || wt === 'jetbomb';
  if (!bomb && (w.proj === 'bullet' || w.proj === 'shell' || w.proj === 'rocket')) {
    part('flash', mx, my, { max: 0.1, size: w.proj === 'bullet' ? 12 : 24, z: air ? z : 0, col: BEAM_COL[wt] ?? null });
    if (w.proj !== 'bullet') part('smoke', mx, my, { max: 0.9, size: 4, soft: true, vz: 12, z: air ? z : 0 });
  }
  if (w.proj === 'bullet') {
    // lightning crackles down in a jagged arc; everything else streaks straight
    if (w.element === 'electric') zap(mx, my, air ? z : 8, t.x, t.y - 6, altOf(t) + 4, BEAM_COL[wt] ?? '#bfe4ff', 0.24, w.chain && w.chain > 2 ? 1.5 : 1);
    else part('tracer', mx, my, { ex: t.x + (Math.random() - 0.5) * 8, ey: t.y - 6 + (Math.random() - 0.5) * 8, ez: altOf(t), max: wt === 'starbeam' ? 0.25 : 0.13, z: air ? z : 0, col: BEAM_COL[wt] ?? null, size: wt === 'starbeam' ? 3 : 1 });
    hit(wt, t, s, t.x, t.y);
    if (w.chain) chainOn(s, wt, t, w.chain);
    return;
  }
  const ground = w.ground ? { gx: t.x, gy: t.y } : {};
  G.projs.push({ ...ground, kind: w.proj, x: bomb ? s.x : mx, y: bomb ? s.y : air ? s.y + Math.sin(s.tface) * 10 : my + z, z, z0: z, tid: t.id, dmg: w.dmg, src: s.id, team: s.team, weapon: wt, sp: w.speed, d0: Math.hypot(t.x - s.x, t.y - s.y), tr: 0, a: 0, dead: false });
}

/** Lightning leaps from the foe it struck to the nearest other foe, and on again, weaker each time. */
export function chainOn(s: Ent, wt: WeaponType, first: Ent, leaps: number): void {
  const w = WEAPON[wt], struck = new Set([first.id]), reach = w.chainReach ?? CHAIN_REACH, falloff = w.chainFalloff ?? CHAIN_FALLOFF;
  let from = first, dmg = w.dmg;
  for (let i = 0; i < leaps; i++) {
    let next: Ent | null = null, best = reach;
    for (const e of G.ents) {
      if (e.dead || e.kind !== 'unit' || struck.has(e.id) || allied(e.team, s.team) || !fair(e) || kneeling(e) || !canHit(wt, e)) continue;
      const d = Math.hypot(e.x - from.x, e.y - from.y);
      if (d < best) { best = d; next = e; }
    }
    if (!next) return;
    dmg *= falloff;
    struck.add(next.id);
    // each leap arcs over from the last foe to the next, a beat after the one before
    zap(from.x, from.y - 6, altOf(from) + 6, next.x, next.y - 6, altOf(next) + 6, BEAM_COL[wt] ?? '#bfe4ff', 0.26 + i * 0.04, leaps > 2 ? 1.3 : 1);
    part('flash', next.x, next.y - 6, { max: 0.12, size: leaps > 2 ? 16 : 10, z: altOf(next), col: BEAM_COL[wt] ?? null });
    if (leaps > 2) burst('spark', next.x, next.y - 6, 5, 40, 120, BEAM_COL[wt] ?? null, altOf(next));
    if (!G.visualOnly) { dealDamage(next, dmg * w.vs[armorOf(next)] * elementMult(w.element, next) * hideFactor(wt, next), s); applyElement(next, w.element, s); }
    from = next;
  }
}

/** Up to `n` foes besides `t` within a melee weapon's reach of `s`. */
function otherFoesInReach(s: Ent, t: Ent, wt: WeaponType, n: number, arc = Math.PI): Ent[] {
  const r = WEAPON[wt].range * TS, out: Ent[] = [], aim = Math.atan2(t.y - s.y, t.x - s.x);
  for (const e of G.ents) {
    if (out.length >= n) break;
    if (e === t || e.dead || allied(e.team, s.team) || !fair(e) || kneeling(e) || !canHit(wt, e)) continue;
    if (edgeDist(s, e) > r) continue;
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(e.y - s.y, e.x - s.x) - aim), Math.cos(Math.atan2(e.y - s.y, e.x - s.x) - aim)));
    if (off <= arc) out.push(e);
  }
  return out;
}

/** How long (s) a unit remembers who hit it. */
const FOE_MEMORY = 4;

/** Whoever hit `u` lately, whether or not `u` can answer it (a Minotaur hit by a Griffin can't). */
export function hitBy(u: Ent): Ent | null {
  const f = valid(u.foe);
  return f && G.gameT - u.foeT <= FOE_MEMORY && isFoe(u, f) ? f : null;
}

/** The enemy that is attacking this unit, if it hit lately and can be fought back. */
export function attacker(u: Ent): Ent | null {
  const f = valid(u.foe);
  // a dug-in gun can't answer an attacker inside its minimum range (it backs off from one it's already fighting)
  if (!f || G.gameT - u.foeT > FOE_MEMORY || !isFoe(u, f) || !canAttack(u, f) || cloakedFrom(f, u.team) || insideMin(edgeDist(u, f), tooClose(u))) return null;
  if (outOfReachNow(u, f)) return null; // can't get at it: no use answering it
  return f;
}

/**
 * A better target than the current one, or null to keep it. Whoever is attacking the unit comes
 * first; and nobody keeps hacking at something that can't fight back (a plain building, a
 * harvester) while an armed enemy is within reach.
 */
export function betterTarget(u: Ent, cur: Ent | null, radiusTiles: number, picked = false): Ent | null {
  // a Titan Chicken close by pulls every eye off whatever else it was fighting
  const lure = picked || (cur?.kind === 'unit' && unitDef(cur).lure) ? null : lurer(u, radiusTiles);
  if (lure) return lure;
  const a = attacker(u);
  if (a && a !== cur && edgeDist(u, a) <= radiusTiles * TS) return a;
  // a target the player picked isn't dropped just because something armed is about; one the unit
  // found itself gives way to anything higher in threatRank (a Worker for a Rifleman, a farm for a tower)
  if (!cur || picked) return null;
  const tier = rankTier(cur);
  if (tier === 0) return null;
  const b = acquire(u, radiusTiles);
  return b && rankTier(b) < tier ? b : null;
}

/** An enemy that lures foes (the Titan Chicken) close enough to this unit to draw it, and within the radius. */
const lures = { t: -1, ents: G.ents, list: [] as Ent[] };
function lurer(u: Ent, radiusTiles: number): Ent | null {
  // the lurers on the field, gathered once a tick (there are rarely any)
  if (lures.t !== G.gameT || lures.ents !== G.ents) { lures.t = G.gameT; lures.ents = G.ents; lures.list = G.ents.filter((e) => !e.dead && e.kind === 'unit' && unitDef(e).lure); }
  let best: Ent | null = null, bd = Infinity;
  for (const e of lures.list) {
    if (e.dead || !isFoe(u, e) || cloakedFrom(e, u.team) || !canAttack(u, e)) continue;
    const d = edgeDist(u, e);
    if (d <= Math.min(radiusTiles, unitDef(e).lure!) * TS && d < bd) { bd = d; best = e; }
  }
  return best;
}

/** Targets a unit just found it can't get at (walled in by trees or buildings), and until when it leaves them be. */
const outOfReach = new WeakMap<Ent, { id: number; until: number }>();
/** Note that `u` can't reach `t`, so it doesn't pick it straight back up. */
export function cantReachFoe(u: Ent, t: Ent): void { outOfReach.set(u, { id: t.id, until: G.gameT + UNREACHABLE_FOR }); }
const outOfReachNow = (u: Ent, t: Ent): boolean => { const m = outOfReach.get(u); return !!m && m.id === t.id && m.until > G.gameT; };
/** Seconds a unit leaves a target it couldn't reach. */
const UNREACHABLE_FOR = 15;

/**
 * Best enemy within a radius (tiles), in threatRank order: armed units and defensive buildings first,
 * then unarmed units, then plain buildings; wild creatures (data/creatures.ts) after real enemies.
 */
export function acquire(s: Ent, radiusTiles: number, unitsOnly = false, armedOnly = false, minTiles = tooClose(s)): Ent | null {
  const r = radiusTiles * TS, rmin = minTiles * TS;
  // a gun that outranges its own sight only fires at what its side can see
  const spotted = radiusTiles > (s.kind === 'bld' ? bldDef(s).sight : s.kind === 'unit' ? unitDef(s).sight : Infinity) ? G.sight[s.team] : null;
  let best: Ent | null = null, bs = 1e9;
  const miss = outOfReach.get(s), skip = miss && miss.until > G.gameT ? miss.id : -1;
  for (const e of G.ents) {
    if (e.id === skip) continue;
    if (e.dead || allied(e.team, s.team) || !fair(e) || kneeling(e) || e.kind === 'source' || (unitsOnly && e.kind !== 'unit')) continue;
    // distance before the dearer checks (a cloak check looks over every unit on the map)
    const dist = edgeDist(s, e);
    if (dist > r || (rmin > 0 && dist < rmin)) continue;
    if ((armedOnly && !weaponOf(e)) || cloakedFrom(e, s.team) || !canAttack(s, e)) continue;
    if (e.kind === 'bld' && isWall(e.type)) continue; // walls are only broken when they're in the way (breach.ts)
    if (e.wild && dist > WILD_REACH * TS) continue; // only a creature that's close, not one minding its lair over there
    if (e.demon && !demonAfter(e, s.team)) continue; // demons lurking by their gate, or out after someone else, are left alone unless they start something
    if (spotted && spotted[tileOf(e.y) * MW + tileOf(e.x)] !== 2) continue;
    const score = dist + threatRank(e, dist);
    if (score < bs) { bs = score; best = e; }
  }
  return best;
}

/**
 * How far down the list a target goes when a unit picks its own (added to the distance, px). Whatever
 * can fight comes first: armed units, then towers and turrets just behind them, so an army never
 * strolls past a firing enemy to hit something harmless. Then Medics (they keep that army going),
 * then other unarmed units (Workers, Spies, Harvesters), then plain buildings, and wild creatures last.
 * Each step outweighs any distance a unit looks over, so it's a strict order; nearest first within a step.
 */
const RANK = 10000;
/** Which step of threatRank a target is on (0 = armed, unit or building). */
const rankTier = (e: Ent): number => Math.max(0, Math.floor(threatRank(e, Infinity) / RANK) * RANK);
function threatRank(e: Ent, dist: number): number {
  if (e.kind === 'unit' && dist <= (unitDef(e).lure ?? 0) * TS) return -RANK; // the Titan Chicken: nobody can look away
  if (e.wild) return 5 * RANK;
  if (e.kind === 'bld') return bldDef(e).weapon ? 2 * TS : 4 * RANK;
  if (weaponOf(e) && e.type !== 'worker') return 0; // a Worker's pick is only to fend off trouble
  return e.type === 'medic' ? 2 * RANK : 3 * RANK;
}

/**
 * Is a target this close (px, edge to edge) inside a gun's minimum range (tiles)? Only guns that have
 * one: something right overhead (a War Balloon bombing a tower) is closer than 0, and must still count.
 */
const insideMin = (dist: number, minTiles: number): boolean => minTiles > 0 && dist < minTiles * TS;

/** Rotate the weapon toward a target; returns true once it is aimed. */
export function aim(s: Ent, t: Ent, dt: number, hasTurret: boolean): boolean {
  const want = Math.atan2(t.y - s.y, t.x - s.x);
  if (!hasTurret) {
    // on the move, shoot from the hip rather than steer off course; standing, turn the body to face
    s.tface = want;
    const wt = weaponOf(s);
    if (wt === 'bomb' || wt === 'jetbomb') return true; // bombs just drop
    // a jet's guns and missiles point where it flies: it fires when its nose is on the target
    if (s.kind === 'unit' && unitDef(s).jet) return angleDiff(s.face, want) < JET_AIM;
    if (s.moving) return true;
    s.face = turnToward(s.face, want, unitDef(s).turn * dt);
    return angleDiff(s.face, want) < AIM_TOLERANCE;
  }
  s.tface = turnToward(s.tface, want, TURRET_TURN * dt);
  return angleDiff(s.tface, want) < AIM_TOLERANCE;
}

/**
 * Tiles inside which a dug-in gun (UnitDef.deploy, the Artillery Tank) can't drop a shell: its
 * weapon's minRange. Other units ignore minRange.
 */
export const tooClose = (s: Ent): number => {
  if (s.kind !== 'unit') return 0;
  const d = unitDef(s);
  return d.deploy && d.weapon ? WEAPON[d.weapon].minRange ?? 0 : 0;
};

/** How far (tiles) a unit looks for a fight: its sight, or a dug-in gun's full range (it fires at what its side spots). */
export const lookRange = (u: Ent): number => {
  const d = unitDef(u);
  return d.deploy && d.weapon ? Math.max(d.sight, WEAPON[d.weapon].range) : d.sight;
};

/** Has a gun that must dig in (UnitDef.deploy) stood still long enough to fire? Everything else always may. */
export const dugIn = (u: Ent): boolean => {
  const need = u.kind === 'unit' ? unitDef(u).deploy : 0;
  return !need || (!u.moving && (u.setT ?? 0) >= need);
};

/** Seconds a dug-in gun keeps backing away from one enemy before letting it go. */
const BACK_OFF_MAX = 4;
/** The enemy each gun is backing away from, since when, and when it last did. */
const backing = new WeakMap<Ent, { t: number; since: number; last: number }>();

/**
 * A dug-in gun with an enemy inside its minimum range drives away from it to make room to fire,
 * slanting off if straight back is blocked. Cornered, it lets that enemy go and gets on with its order.
 */
function backOff(u: Ent, t: Ent, dt: number): boolean {
  // backing away for a while and still too close (hemmed in, or it keeps following): give it up
  const b = backing.get(u);
  const since = b && b.t === t.id && G.gameT - b.last < 0.5 ? b.since : G.gameT;
  backing.set(u, { t: t.id, since, last: G.gameT });
  if (G.gameT - since > BACK_OFF_MAX) { backing.delete(u); return false; }
  const a = Math.atan2(u.y - t.y, u.x - t.x);
  u.path = null;
  for (const turn of [0, 0.9, -0.9, 1.6, -1.6]) {
    const gx = u.x + Math.cos(a + turn) * TS * 2, gy = u.y + Math.sin(a + turn) * TS * 2;
    if (steer(u, gx, gy, stepOf(u, dt), dt, false) !== 'blocked') return true;
  }
  return false;
}

/** Approach and attack. Returns false if the target can't be reached or the unit is unarmed. */
export function combatStep(u: Ent, t: Ent, dt: number): boolean {
  const d = unitDef(u);
  if (!d.weapon || !isFoe(u, t) || !canHit(d.weapon, t) || cloakedFrom(t, u.team)) return false;
  // walled off from the target: break through the wall in the way first
  const via = valid(u.breach);
  if (!via) u.breach = null;
  const at = via && via !== t ? via : t;
  // a blade reaches a building's wall from a little further off (a body pressed to a footprint's edge can't get closer)
  const w = WEAPON[d.weapon], r = approach(u, at, w.range * TS + (w.proj === 'melee' && at.w ? MELEE_SLACK / 2 : 0), dt);
  if (r === null) return false;
  const min = tooClose(u);
  if (r && min && edgeDist(u, at) < min * TS) return backOff(u, at, dt);
  if (r && aim(u, at, dt, d.turret) && u.cd <= 0 && dugIn(u)) { const wt = shotFor(u, at); u.cd = WEAPON[wt].cd; fire(u, wt, at); }
  return true;
}

/**
 * Shoot whatever is in range without stopping or turning aside: for skirmishing units, whether
 * they are moving or standing still. Turrets track freely; others turn to fire.
 */
/** The weapon a unit fires at `t`: its own, or its wetWeapon at a soaked foe (the Queen's lightning). */
function shotFor(u: Ent, t: Ent): WeaponType {
  const d = unitDef(u), alt = d.wetWeapon;
  return alt && (t.wetT ?? 0) > G.gameT && canHit(alt, t) ? alt : d.weapon!;
}

export function fireOnTheMove(u: Ent, dt: number): void {
  const d = unitDef(u);
  if (!d.weapon) return;
  const w = WEAPON[d.weapon];
  let t = valid(u.shot);
  if (t && (!isFoe(u, t) || edgeDist(u, t) > w.range * TS || insideMin(edgeDist(u, t), tooClose(u)) || cloakedFrom(t, u.team))) t = null;
  u.scan -= dt;
  if (!t) u.shot = null;
  if (u.scan <= 0) {
    u.scan = 0.3;
    // shoot back at an attacker in range first, and prefer armed enemies over buildings
    const b = betterTarget(u, t, w.range) ?? (t ? null : acquire(u, w.range));
    if (b) { t = b; u.shot = b.id; }
  }
  if (!t) return;
  if (aim(u, t, dt, d.turret) && u.cd <= 0 && dugIn(u)) { const wt = shotFor(u, t); u.cd = WEAPON[wt].cd; fire(u, wt, t); }
}

/** The nearest armed enemy unit within a radius (tiles), for units on Evade to run from. */
export function nearestThreat(u: Ent, radiusTiles: number): Ent | null {
  let best: Ent | null = null, bd = radiusTiles * TS;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || !hostile(e.team, u.team) || !unitDef(e).weapon || cloakedFrom(e, u.team)) continue;
    const dist = Math.hypot(e.x - u.x, e.y - u.y);
    if (dist < bd) { bd = dist; best = e; }
  }
  return best;
}

/** Building weapons (turrets). */
export function updTurret(b: Ent, dt: number): void {
  const wt = bldDef(b).weapon;
  if (!wt || !b.done) return;
  const w = WEAPON[wt];
  b.cd -= dt;
  b.scan -= dt;
  let t = valid(b.order?.t === 'attack' ? b.order.tgt : null);
  if (t && (!isFoe(b, t) || edgeDist(b, t) > w.range * TS || insideMin(edgeDist(b, t), w.minRange ?? 0) || cloakedFrom(t, b.team))) t = null;
  if (!t && b.scan <= 0) {
    b.scan = 0.3;
    t = acquire(b, w.range, !w.ground, false, w.minRange);
    b.order = t ? { t: 'attack', tgt: t.id, auto: true, ox: b.x, oy: b.y } : null;
  }
  if (t && aim(b, t, dt, true) && b.cd <= 0) {
    b.cd = w.cd * (lowPower(b.team) ? 2.5 : 1);
    fire(b, wt, t);
  }
}

/** A sword or lance blow: once the swing comes down, a bright arc sweeps across the target and it takes the hit. */
function landBlow(p: Projectile, t: Ent, dt: number): void {
  p.tr += dt;
  const sw = WEAPON[p.weapon as WeaponType].swing;
  if (p.tr < (sw ? sw * 0.5 : MELEE_LAND)) return;
  p.dead = true;
  const s = valid(p.src), wt = p.weapon as WeaponType;
  if (!s || edgeDist(s, t) > WEAPON[wt].range * TS + MELEE_SLACK) return; // the attacker fell, or the target got clear
  if (wt === 'quake') { impact(t.x, t.y, 30); burst('debris', t.x, t.y, 6, 60, 160); } // the club knocks it flying
  part('slash', t.x, t.y, { rot: Math.atan2(t.y - s.y, t.x - s.x), max: 0.22, size: wt === 'sword' ? 1 : wt === 'quake' ? 3 : 1.3, z: altOf(t), col: wt === 'wraithlance' ? '#c9a8ff' : null });
  hit(wt, t, s, t.x, t.y);
}

/** the sparks a spell leaves in its wake */
export const ORB_COL: Partial<Record<string, string>> = { fireball: '#ffa040', meteor: '#ff7030', frostcomet: '#a8e8ff', tidal: '#50b0ff', plague: '#8aff40', tar: '#c08a30', chimerafire: '#ff8a20', phoenixfire: '#ffc040', dragonfire: '#ff5a10', drakefire: '#ff4010', impfire: '#ff7a20' };

/** How high each kind of projectile arcs (fraction of the distance, and a cap in px). */
const ARC: Record<string, [number, number]> = { shell: [0, 0], rocket: [0.12, 30], bolt: [0.08, 18], boulder: [0.4, 150], orb: [0.15, 40], ground: [0.35, 320] };

/** How steeply a shell lobbed at a spot is climbing (+) or diving (-) right now: rise over run, for drawing it nose first. */
export function lobSlope(p: Projectile): number {
  const k = clamp(p.tr / Math.max(p.d0, 1), 0, 1), h = p.sky ? 0 : Math.min(ARC.ground[1], p.d0 * ARC.ground[0]);
  return (4 - p.z0 + Math.PI * Math.cos(k * Math.PI) * h) / Math.max(p.d0, 1);
}

/** A lobbed shell lands: everything near the spot takes damage, falling off toward the edge of the blast. */
function shellLands(wt: WeaponType, x: number, y: number, src: Ent | null, team: number): void {
  const w = WEAPON[wt];
  explosion(x, y, w.splash);
  burst('debris', x, y, 10, 60, 180);
  if (QUAKE[wt]) hooks.shake(x, y, QUAKE[wt]);
  if (G.visualOnly) return; // the server decides damage
  if (w.element === 'fire') sparkTrees(x, y, w.splash, catchChance(w.cd));
  for (const e of G.ents) {
    if (e.dead || e.kind === 'source' || allied(e.team, team) || !seaRule(w, e)) continue;
    const d = e.w ? edgeDist({ x, y }, e) : Math.max(0, Math.hypot(e.x - x, e.y - y) - unitDef(e).radius);
    if (d > w.splash) continue;
    dealDamage(e, w.dmg * w.vs[armorOf(e)] * elementMult(w.element, e) * (1 - 0.6 * (d / w.splash)), src);
    applyElement(e, w.element, src);
  }
}

/** Shells fly straight; rockets and bolts arc a little; boulders are lobbed high. */
export function updProjs(dt: number): void {
  for (const p of G.projs) {
    const t = valid(p.tid);
    if (p.gx != null && p.gy != null) {
      // lobbed at a spot: flies on even if the target dies or moves
      const dx = p.gx - p.x, dy = p.gy - p.y, dist = Math.hypot(dx, dy), st = p.sp * dt;
      p.a = Math.atan2(dy, dx);
      p.tr += st;
      const k = clamp(p.tr / Math.max(p.d0, 1), 0, 1), [arc, cap] = ARC.ground;
      p.z = lerp(p.z0, 4, k) + (p.sky ? 0 : Math.sin(k * Math.PI) * Math.min(cap, p.d0 * arc));
      if (p.kind === 'orb') part('flash', p.x, p.y, { max: 0.3, size: 9, z: p.z, col: ORB_COL[p.weapon] ?? null });
      // shells leave their own smoke trail in the view (render3d/shells3d.ts)
      if (p.kind !== 'shell' && Math.random() < 0.5) part('trail', p.x, p.y - p.z, { max: 0.5, size: p.kind === 'orb' ? 4 : 2, soft: true });
      if (dist <= st + 2) { p.dead = true; if (p.sky) stoneLands(p.gx, p.gy); else shellLands(p.weapon as WeaponType, p.gx, p.gy, valid(p.src), p.team); }
      else { p.x += (dx / dist) * st; p.y += (dy / dist) * st; }
      continue;
    }
    if (!t || allied(p.team, t.team)) { p.dead = true; continue; } // gone, or a creature captured while the shot was in the air
    if (p.kind === 'melee') { landBlow(p, t, dt); continue; }
    const dx = t.x - p.x, dy = t.y - 6 - p.y, dist = Math.hypot(dx, dy), st = p.sp * dt;
    p.a = Math.atan2(dy, dx);
    p.tr += st;
    const k = clamp(p.tr / Math.max(p.d0, 1), 0, 1);
    const [arc, cap] = ARC[p.kind] ?? [0, 0];
    p.z = lerp(p.z0, 4 + altOf(t), k) + Math.sin(k * Math.PI) * Math.min(cap, p.d0 * arc);
    if (p.kind === 'rocket' && Math.random() < 0.8) part('trail', p.x, p.y - p.z, { max: 0.8, size: 4.5, soft: true });
    if (p.kind === 'orb' && Math.random() < 0.8) part('flash', p.x, p.y, { max: 0.25, size: 5, z: p.z, col: ORB_COL[p.weapon] ?? null });
    if (dist <= st + 6) {
      p.dead = true;
      hit(p.weapon as WeaponType, t, valid(p.src), t.x, t.y);
    } else { p.x += (dx / dist) * st; p.y += (dy / dist) * st; }
  }
  G.projs = G.projs.filter((p) => !p.dead);
}
