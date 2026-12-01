// A block on the march in formation is attacked (Alex, 2026-12-01: "formations are still behaving
// oddly, especially when attacked"). A mixed group on Attack & Pursue (the default) is sent across
// open ground in formation; a few seconds in, an enemy squad comes at it from the front, the side or
// behind. Watches what the block does: whether it fights and then carries on in shape, how far its
// troops wander off chasing, whether anyone is left standing about with an order, and whether the
// front line is still in front once the fight is over.
// Used by formfight.test.ts and by `node src/sim/formfight.ts [front|side|behind|all] [seed...]` (FF_DEBUG=1 each second).
import { G, isAir, type Ent } from '../game/state.ts';
import { STEP, TS } from '../game/const.ts';
import { update } from '../game/world.ts';
import { addUnit } from '../game/entity.ts';
import { applyCommand } from '../game/command.ts';
import { formRank } from '../game/order.ts';
import { openField } from './jam.ts';
import { mulberry32 } from '../util/math.ts';
import type { Stance } from '../game/state.ts';
import type { UnitType } from '../data/unit.ts';

const GROUP: [UnitType, number][] = [['swordsman', 4], ['knight', 2], ['medic', 3], ['rifleman', 4], ['crossbowman', 3], ['catapult', 2]];
const FOES: UnitType[] = ['swordsman', 'rifleman', 'swordsman', 'rifleman', 'crossbowman'];
/** where the squad comes from, relative to the march from (14, 32) to (52, 32) */
export const FROM: Record<string, [number, number]> = { front: [36, 32], side: [26, 18], behind: [4, 32] };

export interface FightResult { arrived: boolean; secs: number; stuck: number; wander: number; ahead: number; foesLeft: number; lost: number; off: number; /** share of the group's health lost (dead count in full) */ hurt: number; /** seconds from the squad showing up to the last of it falling */ fightSecs: number }

/** Options for A/B runs (abtest.ts): formation off, and a different enemy squad. */
export interface FightOpts { form?: boolean; foes?: UnitType[] }

/** (with the game's dice seeded too, so a run comes out the same whatever ran before it) */
export function formfight(from: string, seed = 1, stance: Stance = 'engage', opts: FightOpts = {}): FightResult {
  const prev = Math.random;
  Math.random = mulberry32(seed * 7919 + 11);
  try { return formfightRun(from, seed, stance, opts); } finally { Math.random = prev; }
}

function formfightRun(from: string, seed = 1, stance: Stance = 'engage', opts: FightOpts = {}): FightResult {
  const FOE = opts.foes ?? FOES;
  openField();
  const rnd = mulberry32(seed);
  const us: Ent[] = [];
  let k = 0;
  for (const [t, n] of GROUP) for (let i = 0; i < n; i++, k++) { const u = addUnit(t, 0, (12 + (k % 5) + rnd()) * TS, (30 + Math.floor(k / 5) + rnd()) * TS); u.stance = stance; us.push(u); }
  const ids = us.map((u) => u.id);
  applyCommand(0, { c: 'move', ids, tx: 52, ty: 32, form: opts.form ?? true });
  const foes: Ent[] = [];
  const still = new Map<Ent, [number, number, number]>(), stuck = new Set<Ent>();
  let wander = 0, ahead = 0, t = 0, calm = 0, over = -1;
  for (; t < 120; t += STEP) {
    if (Math.abs(t - 3) < STEP / 2) { const [fx, fy] = FROM[from]; FOE.forEach((f, i) => foes.push(addUnit(f, 1, (fx + (i % 3) + rnd()) * TS, (fy + Math.floor(i / 3) + rnd()) * TS)));
      // they come at the block: across its way, or after it from behind
      const live = us.filter((u) => !u.dead);
      applyCommand(1, { c: 'move', ids: foes.map((f) => f.id), tx: Math.round(live.reduce((a, u) => a + u.x, 0) / live.length / TS) + (from === 'behind' ? 30 : 6), ty: 32 });
    }
    update(STEP);
    const live = us.filter((u) => !u.dead && !isAir(u));
    const cx = live.reduce((s, u) => s + u.x, 0) / live.length, cy = live.reduce((s, u) => s + u.y, 0) / live.length;
    const fighting = foes.some((f) => !f.dead);
    if (fighting || t < 5) calm = t;
    if (!fighting && t > 3 && over < 0) over = t;
    for (const u of live) {
      // how far anyone gets from the rest of the group (chasing off after someone)
      wander = Math.max(wander, Math.hypot(u.x - cx, u.y - cy) / TS);
      // standing still with an order, not fighting, not healing
      if (!u.order || u.atkT > 0) { still.delete(u); continue; }
      const w = still.get(u);
      if (!w || Math.hypot(u.x - w[0], u.y - w[1]) > TS * 0.5) still.set(u, [u.x, u.y, t]);
      else if (t - w[2] > 8) stuck.add(u);
    }
    // once the fight's over and it's on its way again (a few seconds to fall back in, the front line
    // passing whoever stayed put rather than them turning back): the front line in front (along the march, +x)
    if (!fighting && t - calm > 3 && Math.round(t / STEP) % 15 === 0 && live.some((u) => u.order)) {
      const front = Math.max(...live.filter((u) => formRank(u) === 0).map((u) => u.x));
      ahead += live.filter((u) => formRank(u) > 0 && u.x - front > 1.5 * TS).length;
    }
    if (process.env.FF_DEBUG && Math.round(t / STEP) % Math.round(1 / STEP) === 0) {
      console.log(`${t.toFixed(0)}s foes ${foes.filter((f) => !f.dead).length} centre ${(cx / TS).toFixed(1)},${(cy / TS).toFixed(1)} | ${live.map((u) => `${u.type.slice(0, 2)}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? u.order.t[0] + ((u.order as { sub?: number }).sub ? '!' : '') : '.'}`).join(' ')}`);
    }
    if (!fighting && t > 5 && !live.some((u) => u.order)) break;
  }
  const live = us.filter((u) => !u.dead && !isAir(u));
  // where they ended up against where they were sent: everyone near the goal
  const off = live.filter((u) => Math.hypot(u.x / TS - 52, u.y / TS - 32) > 6).length;
  return { arrived: !live.some((u) => u.order), secs: Math.round(t), stuck: stuck.size, wander: Math.round(wander * 10) / 10, ahead, foesLeft: foes.filter((f) => !f.dead).length, lost: us.length - live.length, off,
    hurt: Math.round((us.reduce((a, u) => a + (u.dead ? u.maxhp : u.maxhp - u.hp), 0) / us.reduce((a, u) => a + u.maxhp, 0)) * 1000) / 1000,
    fightSecs: over < 0 ? Infinity : Math.round((over - 3) * 10) / 10 };
}

if (process.argv[1]?.endsWith('formfight.ts')) {
  const which = process.argv[2] ?? 'all', seeds = process.argv.slice(3).map(Number);
  for (const from of which === 'all' ? Object.keys(FROM) : [which]) for (const s of seeds.length ? seeds : [1, 2]) {
    const r = formfight(from, s, (process.env.FF_STANCE as Stance) ?? 'engage');
    console.log(`from ${from} seed ${s}: ${JSON.stringify(r)}`);
  }
}
