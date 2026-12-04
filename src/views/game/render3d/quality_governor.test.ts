import { describe, expect, it } from 'vitest';
import { QualityGovernor } from './quality_governor.ts';

/** Run frames for `secs` seconds; `ms(level)` gives the frame time at each quality level. */
function run(g: QualityGovernor, clock: { t: number }, secs: number, ms: (level: number) => number, hitchEvery = 0): void {
  let n = 0;
  for (const end = clock.t + secs * 1000; clock.t < end;) {
    const dt = hitchEvery && ++n % hitchEvery === 0 ? 60 : ms(g.level);
    clock.t += dt;
    g.frame(clock.t, dt);
  }
}

describe('QualityGovernor', () => {
  it('steps down in a heavy battle and back up to best once it ends', () => {
    const g = new QualityGovernor(4), c = { t: 0 };
    run(g, c, 20, l => [45, 32, 24, 18][l]);
    expect(g.level).toBeGreaterThanOrEqual(2);
    run(g, c, 60, l => [16.7, 15, 14, 13][l]);
    expect(g.level).toBe(0);
  });

  it('still steps up with occasional hitches', () => {
    const g = new QualityGovernor(4), c = { t: 0 };
    run(g, c, 20, l => [45, 32, 24, 18][l]);
    run(g, c, 90, () => 16.7, 90); // a 60 ms frame every ~1.5 s
    expect(g.level).toBe(0);
  });

  it('settles on a level without flickering', () => {
    const g = new QualityGovernor(4), c = { t: 0 };
    let changes = 0, last = g.level;
    const ms = (l: number): number => [30, 20, 15, 12][l];
    for (let i = 0; i < 20000; i++) {
      const dt = ms(g.level);
      c.t += dt; g.frame(c.t, dt);
      if (g.level !== last) { changes++; last = g.level; }
    }
    // level 0 is too slow, level 1 is fine: a few tries at 0, then it stays at 1
    expect(g.level).toBe(1);
    expect(changes).toBeLessThan(16) // tries at 0 wait 5, 10, 20 ... up to 120 s apart;
  });

  it('keeps best quality when lowering it does not help (30 fps cap)', () => {
    const g = new QualityGovernor(4), c = { t: 0 };
    run(g, c, 60, () => 33.3);
    expect(g.level).toBe(0);
  });
});
