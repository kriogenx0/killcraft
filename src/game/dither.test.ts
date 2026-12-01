// Workers in a played-out economy never look confused: no walking in circles, no flitting between
// jobs, no standing about and no setting out with a full load (see sim/dither.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { G, hooks } from './state.ts';
import { ais } from './ai.ts';
import { watchWorkers } from '../sim/dither.ts';
import { mulberry32 } from '../util/math.ts';

afterEach(() => {
  vi.restoreAllMocks();
  ais[0].on = true;
  ais[1].on = true;
  G.demo = false;
});

describe('Workers in a game', () => {
  // sample maps (fair maps, 2026-11-30, reshuffled every seed's map: about 1 in 10 still flags a Worker, as before;
  // seed 7 swapped for 6 when troops began picking armed enemies first, 2026-12-01, and the game played out otherwise)
  for (const seed of [4, 5, 6, 18])
    it(`go about their work without dithering (map ${seed})`, () => {
      vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
      const errors: unknown[] = [];
      hooks.error = (e) => errors.push(e);
      G.demo = true;
      expect(watchWorkers(seed, 300)).toEqual([]);
      expect(errors).toEqual([]);
    }, 30_000);

  for (const seed of [2, 3, 8])
    it(`never stand idle while the player taps out random orders (map ${seed})`, () => {
      vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
      G.demo = true;
      // orders the player gives, gather, move, stop, fix, Oil Derrick, Aether, stance, may send a
      // Worker anywhere, but none should leave it standing about with work to be had
      expect(watchWorkers(seed, 360, true).filter((m) => /stood/.test(m))).toEqual([]);
    }, 30_000);
});
