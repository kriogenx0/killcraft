// Creating, destroying and counting entities (units, buildings, ore crystal rocks).
import { initMana } from './spells.ts';
import { bldHp, refitBonus } from './refit.ts';
import { G, hooks, bldDef, defaultStance, isOrganic, unitDef, type Ent, type EntKind, type EntType } from './state.ts';
import { TS } from './const.ts';
import { UNIT, type UnitType } from '../data/unit.ts';
import { BUILDING, type BldType } from '../data/building.ts';
import { LEADER_PLANTS } from '../data/economy.ts';
import { setBlk } from './map.ts';
import { burst, explosion } from './fx.ts';
import { dropAether } from './aether.ts';
import { salvageSpots } from './economy.ts';
import { leaderHandicap } from './ai.ts';
import { drown } from './naval.ts';
import { raiseDead } from './summon.ts';

/** Workers start on "Fix, then harvest" (they never attack); a player's troops on Move & attack, the computer's on engage. */
function baseEnt(kind: EntKind, type: EntType, team: number, x: number, y: number, hp: number): Ent {
  return {
    id: G.nextId++, kind, type, team, x, y, hp, maxhp: hp, dead: false, flash: 0,
    tx: 0, ty: 0, w: 0, h: 0,
    order: null, path: null, goal: null, cd: 0, face: Math.PI / 2, tface: Math.PI / 2, carry: 0,
    scan: Math.random() * 0.3, rep: 0, px: x, py: y, stkT: 0.5, walk: 0, moving: false, atkT: 0, stance: defaultStance(type, team), shot: null, breach: null, foe: null, foeT: -99,
    done: true, prog: 1, repairing: false, rally: null,
  };
}

function register(e: Ent): Ent {
  G.ents.push(e);
  G.byId.set(e.id, e);
  return e;
}

export function addUnit(type: UnitType, team: number, x: number, y: number): Ent {
  const u = register(baseEnt('unit', type, team, x, y, UNIT[type].hp));
  initMana(u);
  return u;
}

function placeRect(e: Ent, tx: number, ty: number, size: number): Ent {
  Object.assign(e, { tx, ty, w: size, h: size, x: (tx + size / 2) * TS, y: (ty + size / 2) * TS });
  setBlk(e, true);
  return register(e);
}

/** A new building rises out of the ground for a moment before it works. */
export function addBuilding(type: BldType, team: number, tx: number, ty: number, rising: boolean): Ent {
  const lvl = team >= 0 ? G.era[team] ?? 0 : 0;
  const e = baseEnt('bld', type, team, 0, 0, bldHp(type, lvl));
  e.lvl = lvl;
  e.done = !rising;
  e.prog = rising ? 0 : 1;
  e.face = e.tface = Math.PI / 2;
  return placeRect(e, tx, ty, BUILDING[type].size);
}

export function addSource(tx: number, ty: number): Ent {
  return placeRect(baseEnt('source', 'source', -1, 0, 0, 1), tx, ty, 1);
}

export function kill(e: Ent): void {
  if (e.dead) return;
  e.dead = true;
  hooks.killed(e);
  if (e.aboard?.length) drown(e); // a transport's troops go down with it
  if (e.kind === 'unit' && e.ae) dropAether(e); // carried Aether falls where it stood
  if (e.w) setBlk(e, false);
  if (e.kind === 'source') return; // crystals and Aether just vanish: no rubble
  const base = { t: 0, team: e.team, seed: e.id, w: e.w, r: 0, a: e.face };
  // living things fall as bodies; machines blow up and leave a wreck
  const machine = e.kind === 'unit' && !isOrganic(e) && !unitDef(e).beast;
  if (e.kind === 'unit' && unitDef(e).summoned && e.type !== 'bee') {
    // a Wave falls back into the ground, a Skeleton crumbles: no body
    burst('spark', e.x, e.y - 4, 10, 40, 110, e.type === 'wave' ? '#9ad8ff' : '#d8d0c0');
    return;
  }
  if (e.kind === 'unit' && !machine && raiseDead(e)) return; // a Warlock raises it instead of leaving a body
  if (e.kind === 'unit' && !machine) {
    G.decals.push({ kind: 'corpse', x: e.x, y: e.y, max: 40, ...base });
    burst('blood', e.x, e.y - 4, 8, 50, 120);
    return;
  }
  if (e.kind === 'unit') {
    explosion(e.x, e.y, UNIT[e.type as UnitType].radius * 1.3);
    G.decals.push({ kind: 'wreck', x: e.x, y: e.y, max: 60, ...base, r: UNIT[e.type as UnitType].radius, tiles: salvageSpots(e) });
    return;
  }
  G.decals.push({ kind: 'rubble', x: e.x, y: e.y, max: 120, ...base });
  const n = e.w * e.h;
  hooks.shake(e.x, e.y, Math.min(0.8, 0.15 + n * 0.06)); // a big building coming down shakes the ground
  for (let i = 0; i < n; i++) explosion(e.tx * TS + (Math.random() * e.w) * TS, e.ty * TS + Math.random() * e.h * TS, 18 + Math.random() * 10);
}

/** Power produced and used by a team's finished buildings. */
export function power(team: number): { made: number; used: number } {
  let made = 0, used = 0;
  for (const e of G.ents) {
    if (e.dead || e.team !== team || e.kind !== 'bld' || !e.done) continue;
    const p = bldDef(e).power;
    if (p > 0) made += Math.round(p * refitBonus(e) * Math.max(0.25, e.hp / e.maxhp));
    else used -= p;
  }
  // a runaway leader's plants make less (see LEADER_PLANTS)
  if (leaderHandicap(team)) made = Math.round(made * LEADER_PLANTS);
  return { made, used };
}

export function lowPower(team: number): boolean {
  const p = power(team);
  return p.used > p.made;
}

export function hasBuilding(team: number, type: BldType): boolean {
  return G.ents.some((e) => !e.dead && e.team === team && e.type === type && e.done);
}

/**
 * The highest upgrade level (the age it's been built or upgraded to, game/refit.ts) among a side's
 * finished buildings of a type, or -1 with none.
 */
export function bldLevel(team: number, type: BldType): number {
  return G.ents.reduce((m, e) => (!e.dead && e.team === team && e.type === type && e.done ? Math.max(m, e.lvl ?? 0) : m), -1);
}

export function countOf(team: number, type: EntType): number {
  return G.ents.filter((e) => !e.dead && e.team === team && e.type === type).length;
}
