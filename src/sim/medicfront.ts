// Where Medics stand in a fight (Alex, 2026-12-02: "Medics should evade attackers while healing
// troops. They keep ending up in front, when they should be back"). A mixed group with Medics meets an
// enemy squad: marching in formation and attacked (front, side, behind), sent to attack it, or
// standing about when it walks in. Counts, while the fight lasts, the seconds Medics spend ahead of
// their own fighters (nearer the closest enemy than any of them) and in an enemy's reach, and how
// many Medics fall.
// Used by medic_back.test.ts and by `node src/sim/medicfront.ts [scenario|all] [seed...]` (MF_DEBUG=1 each second).
import { G, isHarvester, unitDef, type Ent } from '../game/state.ts';
import { STEP, TS } from '../game/const.ts';
import { update } from '../game/world.ts';
import { addUnit } from '../game/entity.ts';
import { applyCommand } from '../game/command.ts';
import { WEAPON } from '../data/weapon.ts';
import { openField } from './jam.ts';
import { mulberry32 } from '../util/math.ts';
import type { UnitType } from '../data/unit.ts';

const GROUP: [UnitType, number][] = [['swordsman', 4], ['knight', 2], ['medic', 3], ['rifleman', 4], ['crossbowman', 3]];
const FOES: UnitType[] = ['swordsman', 'rifleman', 'swordsman', 'rifleman', 'crossbowman', 'swordsman', 'crossbowman', 'knight', 'rifleman', 'swordsman', 'crossbowman', 'knight'];

export const SCENARIOS = ['front', 'side', 'behind', 'attack', 'idle'] as const;
export type Scenario = (typeof SCENARIOS)[number];

export interface MedicResult { ahead: number; inReach: number; medicsLost: number; fightersLost: number; foesLeft: number; secs: number }

export function medicfront(sc: Scenario, seed = 1): MedicResult {
  const prev = Math.random;
  Math.random = mulberry32(seed * 7919 + 17);
  try { return run(sc, seed); } finally { Math.random = prev; }
}

const reach = (e: Ent): number => { const w = unitDef(e).weapon; return w ? WEAPON[w].range * TS : 0; };

function run(sc: Scenario, seed: number): MedicResult {
  openField();
  const rnd = mulberry32(seed);
  const us: Ent[] = [];
  let k = 0;
  for (const [t, n] of GROUP) for (let i = 0; i < n; i++, k++) us.push(addUnit(t, 0, (12 + (k % 5) + rnd()) * TS, (30 + Math.floor(k / 5) + rnd()) * TS));
  const ids = us.map((u) => u.id), medics = us.filter((u) => u.type === 'medic');
  const foes: Ent[] = [];
  const squad = (fx: number, fy: number) => FOES.forEach((f, i) => foes.push(addUnit(f, 1, (fx + (i % 3) + rnd()) * TS, (fy + Math.floor(i / 3) + rnd()) * TS)));
  if (sc === 'attack' || sc === 'idle') squad(34, 31);
  if (sc === 'attack') applyCommand(0, { c: 'attack', ids, target: foes[0].id });
  else if (sc === 'idle') applyCommand(1, { c: 'move', ids: foes.map((f) => f.id), tx: 14, ty: 32 });
  else applyCommand(0, { c: 'move', ids, tx: 52, ty: 32, form: true });
  let ahead = 0, inReach = 0, t = 0;
  for (; t < 90; t += STEP) {
    if (sc !== 'attack' && sc !== 'idle' && Math.abs(t - 3) < STEP / 2) {
      const from = { front: [36, 31], side: [26, 18], behind: [2, 31] }[sc]!;
      squad(from[0], from[1]);
      const live = us.filter((u) => !u.dead);
      applyCommand(1, { c: 'move', ids: foes.map((f) => f.id), tx: Math.round(live.reduce((a, u) => a + u.x, 0) / live.length / TS) + (sc === 'behind' ? 30 : 6), ty: 32 });
    }
    update(STEP);
    const live = foes.filter((f) => !f.dead);
    if (t > 3 && !live.length) break;
    if (!live.length) continue;
    const fighters = us.filter((u) => !u.dead && u.type !== 'medic' && !isHarvester(u));
    if (!fighters.length) break; // the group is beaten: nobody left to be behind
    for (const m of medics) {
      if (m.dead) continue;
      let near: Ent | null = null, nd = Infinity;
      for (const f of live) { const d = Math.hypot(f.x - m.x, f.y - m.y); if (d < nd) { nd = d; near = f; } }
      if (!near) continue;
      const front = Math.min(...fighters.map((u) => Math.hypot(u.x - near!.x, u.y - near!.y)));
      if (nd < front - 0.5 * TS) ahead += STEP;
      if (live.some((f) => Math.hypot(f.x - m.x, f.y - m.y) < reach(f) + 0.5 * TS)) inReach += STEP;
    }
    if (process.env.MF_DEBUG && Math.round(t / STEP) % Math.round(1 / STEP) === 0) {
      console.log(`${t.toFixed(0)}s foes ${live.length} | ${us.filter((u) => !u.dead).map((u) => `${u.type.slice(0, 2)}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? u.order.t[0] : '.'}`).join(' ')} | ${live.map((f) => `${(f.x / TS).toFixed(0)},${(f.y / TS).toFixed(0)}`).join(' ')}`);
    }
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return { ahead: r1(ahead), inReach: r1(inReach), medicsLost: medics.filter((m) => m.dead).length, fightersLost: us.filter((u) => u.dead && u.type !== 'medic').length, foesLeft: foes.filter((f) => !f.dead).length, secs: Math.round(t) };
}

if (process.argv[1]?.endsWith('medicfront.ts')) {
  const which = process.argv[2] ?? 'all', seeds = process.argv.slice(3).map(Number);
  const tot = { ahead: 0, inReach: 0, medicsLost: 0, fightersLost: 0, foesLeft: 0 };
  for (const sc of which === 'all' ? SCENARIOS : [which as Scenario]) for (const s of seeds.length ? seeds : [1, 2, 3]) {
    const r = medicfront(sc, s);
    for (const key of Object.keys(tot) as (keyof typeof tot)[]) tot[key] += r[key];
    console.log(`${sc} seed ${s}: ${JSON.stringify(r)}`);
  }
  console.log(`total: ${JSON.stringify(Object.fromEntries(Object.entries(tot).map(([a, b]) => [a, Math.round(b * 10) / 10])))}`);
}
