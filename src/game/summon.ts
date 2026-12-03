// Things casters call up (Alex 2026-12-03): the Queen's Wave and the Warlock's risen dead. They ride
// on the Bee Queen's swarm rules (Ent.bee, creatures.ts updBee): each fights what its caller fights,
// stays near it, and is gone with no body or loss counted when its time is up or its caller falls.
import { G, hooks, isOrganic, unitDef, type Ent } from './state.ts';
import { TS } from './const.ts';
import { addUnit } from './entity.ts';
import { burst, part } from './fx.ts';
import { RAISE_EVERY, RAISE_LIFE, RAISE_MAX, SPELL } from '../data/spells.ts';

/** What this caster has called up and is still standing. */
export const summonsOf = (q: Ent, type?: string): Ent[] => G.ents.filter((e) => !e.dead && e.bee?.q === q.id && (!type || e.type === type));

/** The Queen calls a Wave up beside her, facing her foe `t`. One at a time. */
export function callWave(q: Ent, t: Ent): boolean {
  if (summonsOf(q, 'wave').length) return false;
  const a = Math.atan2(t.y - q.y, t.x - q.x), x = q.x + Math.cos(a) * TS * 0.8, y = q.y + Math.sin(a) * TS * 0.8;
  const w = addUnit('wave', q.team, x, y);
  w.bee = { q: q.id, until: G.gameT + SPELL.wave.dur };
  w.face = w.tface = a;
  burst('spark', x, y, 14, 40, 120, '#9ad8ff', 6);
  part('flash', x, y - 6, { max: 0.4, size: 30, col: '#60b8ff' });
  return true;
}

/**
 * An enemy foot soldier fell: the nearest Warlock of another side within its `raise` range may raise it
 * as a Skeleton on its side. Returns true if it rose (so no body is left behind).
 */
export function raiseDead(dead: Ent): boolean {
  if (G.visualOnly || dead.kind !== 'unit' || !isOrganic(dead) || dead.team < 0) return false;
  const d = unitDef(dead);
  if (d.summoned || d.beast || d.giant || d.hatched || dead.wild || dead.demon) return false;
  let best: Ent | null = null, bd = Infinity;
  for (const w of G.ents) {
    const r = w.kind === 'unit' && !w.dead ? unitDef(w).raise : 0;
    if (!r || w.team === dead.team || w.team < 0 || G.gameT < (w.raiseT ?? 0)) continue;
    const dist = Math.hypot(w.x - dead.x, w.y - dead.y);
    if (dist <= r * TS && dist < bd && summonsOf(w, 'skeleton').length < RAISE_MAX) { bd = dist; best = w; }
  }
  if (!best) return false;
  best.raiseT = G.gameT + RAISE_EVERY;
  const s = addUnit('skeleton', best.team, dead.x, dead.y);
  s.bee = { q: best.id, until: G.gameT + RAISE_LIFE };
  s.face = s.tface = dead.face;
  burst('spark', dead.x, dead.y, 10, 30, 90, '#9a60ff', 4);
  hooks.sfx('spell', dead.x, dead.y);
  return true;
}
