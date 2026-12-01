// A block marching in formation on Attack & Pursue is attacked from the front, the side or behind
// (src/sim/formfight.ts): it halts and fights together, nobody is left behind or wanders off far,
// and once the fight is over it falls back in and gets there (Alex, 2026-12-01).
import { describe, expect, it } from 'vitest';
import { formfight, FROM } from '../sim/formfight.ts';

describe('a formation attacked on the march', () => {
  for (const from of Object.keys(FROM)) it(`from ${from}`, () => {
    const r = formfight(from, 1);
    expect(r.foesLeft).toBe(0);
    expect(r.arrived).toBe(true);
    expect(r.off).toBe(0);
    expect(r.stuck).toBe(0);
    expect(r.ahead).toBe(0);
    // (attacked from behind, the block used to march on and leave its Catapults fighting 20 tiles back)
    expect(r.wander).toBeLessThan(10);
    expect(r.lost).toBeLessThanOrEqual(2);
    expect(r.secs).toBeLessThan(50);
  }, 60_000);
});
