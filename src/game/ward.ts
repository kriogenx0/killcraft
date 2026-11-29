// A Medic's group (Alex, 2026-11-29: "when there is a selected group of units with a medic, it's the
// medic's job to heal everyone in that group"). Ordered together with other units, a Medic takes
// them as its ward: it heals them before anyone else, goes further to reach them, and keeps up with
// them when they move off. An order for the Medic without them ends it.
import { valid, type Ent } from './state.ts';

/** Give the Medics among units ordered together the rest of them as their ward. */
export function setWards(us: Ent[]): void {
  for (const u of us) {
    if (u.type !== 'medic') continue;
    const rest = us.filter((e) => e !== u && e.type !== 'medic').map((e) => e.id);
    u.ward = rest.length ? rest : undefined;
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
