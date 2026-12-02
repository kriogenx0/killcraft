// Medics keep behind the fighting (Alex, 2026-12-02: "Medics should evade attackers while healing
// troops. They keep ending up in front, when they should be back"). game/medic_back.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { G, hooks } from './state.ts';
import { STEP, TS } from './const.ts';
import { ais } from './ai.ts';
import { update } from './world.ts';
import { addUnit } from './entity.ts';
import { openField } from '../sim/jam.ts';
import { medicfront } from '../sim/medicfront.ts';
import { mulberry32 } from '../util/math.ts';

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(20261202));
  hooks.error = (e) => { throw e; };
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const a of ais) a.on = false;
});

describe('medics behind the fighting', () => {
  /** A swordsman of ours in a melee with an unkillable one, with or without a Medic (starting on the enemy's side). */
  const melee = (medic: boolean) => {
    openField();
    const foe = addUnit('swordsman', 1, 30 * TS, 32 * TS);
    foe.hp = foe.maxhp = 1e6; // it doesn't fall during the test
    const mine = addUnit('swordsman', 0, 28.5 * TS, 32 * TS);
    mine.hp = mine.maxhp = 4000;
    const m = medic ? addUnit('medic', 0, 32 * TS, 34 * TS) : null;
    let closest = Infinity;
    for (let i = 0; i < 12 / STEP; i++) {
      update(STEP);
      if (m && i * STEP > 3) closest = Math.min(closest, Math.hypot(m.x - foe.x, m.y - foe.y));
    }
    return { m, mine, closest };
  };

  it("heal a swordsman in a melee from behind it, out of the enemy swordsman's way", () => {
    const alone = melee(false).mine.hp;
    const { m, mine, closest } = melee(true);
    expect(m!.dead).toBe(false);
    // it went round to our side and keeps clear of the enemy...
    expect(closest).toBeGreaterThan(2.5 * TS);
    expect(m!.x).toBeLessThan(mine.x);
    // ...and heals from there
    expect(mine.hp).toBeGreaterThan(alone + 20);
  });

  it('stay behind their own fighters in a fight', () => {
    let ahead = 0, lost = 0;
    for (const sc of ['front', 'idle'] as const) for (const s of [1, 2, 3, 4]) {
      const r = medicfront(sc, s);
      ahead += r.ahead;
      lost += r.medicsLost;
    }
    // (before: 44 Medic-seconds out in front and 3 Medics lost over these eight fights)
    expect(ahead).toBeLessThan(5);
    expect(lost).toBe(0);
  }, 60_000);
});
