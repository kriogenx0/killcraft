// Groups in formation given zig-zagging move orders (src/sim/zigzag.ts): after each turn, Medics,
// ranged troops and siege never end up out in front of the front line, and nobody drops out of
// the march short of their spot (Alex, 2026-11-30).
import { describe, expect, it } from 'vitest';
import { zigzag, GROUPS } from '../sim/zigzag.ts';

describe('zig-zag in formation', () => {
  for (const group of Object.keys(GROUPS)) {
    for (const foes of [false, true]) {
      it(`${group}${foes ? ', running into enemies' : ''}: nobody leads the front line, nobody stops short`, () => {
        const r = zigzag(foes ? 2 : 1, foes, group);
        expect(r.samples).toBeGreaterThan(200);
        expect(r.ahead).toEqual({});
        expect(r.finalAhead).toEqual({});
        expect(r.strays).toBe(0);
      }, 120_000);
    }
  }
});
