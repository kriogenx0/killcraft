// Groups in formation given zig-zagging move orders (src/sim/zigzag.ts), on open ground and through
// narrow places: bridges, cliff gaps, lanes between buildings, a winding canyon, a pair of Waygates.
// After each turn Medics, ranged troops and siege never end up out in front of the front line,
// nobody drops out of the march short of their spot or stands stuck or walks back far for their place, the block is back in shape
// once there, and getting through the narrow places takes not much longer than open ground
// (Alex, 2026-11-30).
import { describe, expect, it } from 'vitest';
import { zigzag, GROUPS, MAPS } from '../sim/zigzag.ts';

/** Most seconds all nine legs may take on each map (open ground takes ~200; the canyon winds, so its way is longer). */
const LIMIT: Record<string, number> = { open: 215, bridge: 235, cliffs: 225, town: 225, canyon: 275, waygate: 225 };

const check = (group: string, map: string, foes = false, seed = 1, inChoke = false) => {
  const r = zigzag(seed, foes, group, map, inChoke);
  expect(r.samples).toBeGreaterThan(200);
  // (strung out either side of the canyon wall to start with, the group isn't one block on the
  // first leg: those outside walk straight there while the rest come through the canyon)
  const legs = inChoke && map === 'canyon' ? r.legs.slice(1) : r.legs;
  expect(Object.assign({}, ...legs.map((l) => l.ahead))).toEqual({});
  expect(r.finalAhead).toEqual({});
  expect(r.strays).toBe(0);
  expect(r.stuck).toBe(0);
  expect(r.secs).toBeLessThan(LIMIT[map]);
  // and nobody turns back far for their place (Alex, 2026-11-30: "units go too far back when in formation")
  expect(r.back).toBeLessThan(map === 'open' && !foes ? 0.05 : 0.25); // (with foes, turning to fight one is Attack & Pursue, not walking back)
};

describe('zig-zag in formation', () => {
  for (const map of Object.keys(MAPS)) it(`mixed army, ${map}`, () => check('mixed', map), 120_000);
  for (const group of Object.keys(GROUPS).filter((g) => g !== 'mixed'))
    for (const map of ['open', 'bridge', 'waygate']) it(`${group}, ${map}`, () => check(group, map), 120_000);
  for (const map of ['open', 'cliffs']) it(`mixed army running into enemies, ${map}`, () => check('mixed', map, true, 2), 120_000);
  // ordered on while strung out in and around the narrow place (Alex, 2026-11-30: "formations still
  // have trouble going through narrow areas, especially when they should be hurrying to their formation location")
  for (const map of Object.keys(MAPS).filter((m) => m !== 'open')) it(`mixed army starting in the narrow place, ${map}`, () => check('mixed', map, false, 2, true), 120_000);
});
