// Formation on does better than off (Alex, 2026-12-01: "A/B test attacks and movements with formation
// on and off. The intention is that formations do better"). A few seeds of the A/B sim (src/sim/abtest.ts);
// the full report is `node src/sim/abtest.ts 12`.
import { describe, expect, it } from 'vitest';
import { battle } from '../sim/abtest.ts';
import { formfight } from '../sim/formfight.ts';

const SEEDS = [1, 2, 3, 4];
const SQUAD = ['swordsman', 'swordsman', 'knight', 'rifleman', 'rifleman', 'rifleman', 'crossbowman', 'crossbowman', 'swordsman', 'rifleman'] as const;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('formation A/B', () => {
  it('two armies meeting: the one in formation wins more and loses fewer', () => {
    const on = SEEDS.map((s) => battle(s, true, true)), off = SEEDS.map((s) => battle(s, false, true));
    expect(on.filter((r) => r.won).length).toBeGreaterThanOrEqual(off.filter((r) => r.won).length);
    expect(sum(on.map((r) => r.lost))).toBeLessThan(sum(off.map((r) => r.lost)));
  }, 120_000);

  it('ambushed on the march: formation loses fewer and stays together', () => {
    for (const from of ['front', 'side', 'behind']) {
      const on = SEEDS.map((s) => formfight(from, s, 'engage', { form: true, foes: [...SQUAD] })), off = SEEDS.map((s) => formfight(from, s, 'engage', { form: false, foes: [...SQUAD] }));
      expect(sum(on.map((r) => r.lost)), from).toBeLessThan(sum(off.map((r) => r.lost)));
      expect(sum(on.map((r) => r.wander)), from).toBeLessThan(sum(off.map((r) => r.wander)));
    }
  }, 120_000);
});
