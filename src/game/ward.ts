// A Medic's group (Alex, 2026-11-29: "when there is a selected group of units with a medic, it's the
// medic's job to heal everyone in that group"). Ordered together with other units, a Medic takes
// them as its ward: it heals them before anyone else, goes further to reach them, and keeps up with
// them when they move off. An order for the Medic without them ends it.
//
// Sent at an enemy with its group (Alex, 2026-11-29: "when medics target enemy units or buildings,
// they should keep their distance"), a Medic doesn't walk up to the target: it hangs back behind
// the group, on the far side from the target, close enough to heal the group but out of the
// target's reach where it can be.
import { WEAPON } from '../data/weapon.ts';
import { TS } from './const.ts';
import { bldDef, isAir, unitDef, valid, type Ent } from './state.ts';

/**
 * Give the Medics among units ordered together the rest of them as their ward. `shy` is the enemy
 * an attack order sent them at, which the Medics keep their distance from (any other order ends it).
 */
export function setWards(us: Ent[], shy?: number): void {
  for (const u of us) {
    if (u.type !== 'medic') continue;
    const rest = us.filter((e) => e !== u && e.type !== 'medic').map((e) => e.id);
    u.ward = rest.length ? rest : undefined;
    u.shy = rest.length ? shy : undefined;
  }
}

/** The living members of a Medic's ward (dropping the fallen from it). */
export function wardOf(u: Ent): Ent[] {
  if (!u.ward) return [];
  const us = u.ward.map(valid).filter((e): e is Ent => !!e && !e.dead);
  if (us.length < u.ward.length) u.ward = us.length ? us.map((e) => e.id) : undefined;
  return us;
}

export const inWard = (u: Ent, e: Ent): boolean => !!u.ward?.includes(e.id);

/** How far (tiles) a target reaches with its weapon, 0 if it has none. */
function reachOf(t: Ent): number {
  const w = t.kind === 'unit' ? unitDef(t).weapon : t.kind === 'bld' ? bldDef(t).weapon : undefined;
  return w ? WEAPON[w].range : 0;
}

/** Tiles a Medic stays behind its group's middle: at least one, at most three (so it can still heal the front). */
const BACK_MIN = 1, BACK_MAX = 3;
/** Tiles of room a Medic leaves beyond the target's reach. */
const SHY_MARGIN = 1.5;

/** The enemy a Medic's group was sent at, while it stands (cleared once it's gone). */
export function shyOf(u: Ent): Ent | null {
  if (u.shy == null) return null;
  const t = valid(u.shy);
  if (!t || t.dead || t.team === u.team) { u.shy = undefined; return null; }
  return t;
}

/**
 * Where a Medic whose group was sent at an enemy waits: on the line from the target through the
 * middle of its group, behind the group, out of the target's reach if that leaves it within a
 * few tiles of the group. Null if there's no target (or no group on the ground) to place it by.
 */
export function backSpot(u: Ent): { x: number; y: number } | null {
  const t = shyOf(u);
  if (!t) return null;
  const us = wardOf(u).filter((e) => !isAir(e));
  if (!us.length) return null;
  const cx = us.reduce((s, e) => s + e.x, 0) / us.length, cy = us.reduce((s, e) => s + e.y, 0) / us.length;
  let dx = cx - t.x, dy = cy - t.y, d = Math.hypot(dx, dy);
  if (d < TS) { dx = u.x - t.x; dy = u.y - t.y; d = Math.hypot(dx, dy) || 1; }
  const body = t.kind === 'bld' ? (bldDef(t).size * TS) / 2 : 0;
  const safe = body + (reachOf(t) + SHY_MARGIN) * TS;
  const r = Math.min(Math.max(safe, Math.hypot(cx - t.x, cy - t.y) + BACK_MIN * TS), Math.hypot(cx - t.x, cy - t.y) + BACK_MAX * TS);
  return { x: t.x + (dx / d) * r, y: t.y + (dy / d) * r };
}
