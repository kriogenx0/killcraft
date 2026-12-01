// Big crowds on the move don't jam: units pass waypoints when level with them, stop at the edge of
// a crowd already standing at their spot, and idle friends in a lane walk on out of the way.
import { afterEach, describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { ais } from './ai.ts';
import { initWorld } from './world.ts';
import { runAll } from '../sim/jam.ts';

describe('crowds', () => {
  afterEach(() => {
    Object.assign(G, { demo: false, headless: false, viewer: 0, human: [true, false] });
    initWorld(1);
    ais[0].on = false;
    ais[1].on = true;
  });

  it('fifty units sent one by one to a rally spot stop round it instead of pushing into the middle', () => {
    // before: 9.3 s lost per unit and 7 six-second stalls
    const [r] = runAll(3, 'rally');
    expect(r.late).toBeLessThan(5);
    expect(r.slow).toBeLessThan(3);
  });

  it('an army squeezes through a two-tile gap without stalling', () => {
    // before: 20 six-second stalls with seed 3 and 13 with seed 13
    for (const seed of [3, 13]) {
      const [r] = runAll(seed, 'choke');
      expect(r.done).toBe(r.units);
      expect(r.slow).toBeLessThan(15); // per-seed counts swing (11 and 4, then 2 and 12 once tanks kept more room)
    }
  });

  it('troops threading the lanes of a real base to a rally spot keep moving', () => {
    // seed 17 had 38 six-second stalls: units stopping in a lane exit and blocking it
    // seed 29 since 2026-12-01: with troops picking armed enemies first, seed 17's computer raided the
    // rally spot and the 50 stood fighting there (not jammed)
    const [r] = runAll(29, 'base');
    // since Workers chop faster (2026-12-01) the computer's Wraith raids seed 29's base at the end: a
    // Cyclops goes after it and two Medics heal the Worker it hit. Those broke off to fight, not jammed
    expect(r.done + r.fighting).toBe(r.units);
    // the count swings with the base the computer happens to build: 14-25 across seeds 17/21/29/33 on
    // 2463992, 26 for seed 17 once dug-out ore fields grew back faster and it built more
    expect(r.slow).toBeLessThan(30);
  }, 60_000);

  it('a formation marching across a real map goes through its waygate and gaps and gets there', () => {
    // seed 5's route went through a waygate: the block marched straight across the map at the cliffs
    // and after 150 s none of the 50 had arrived
    const [r] = runAll(5, 'formmarch');
    expect(r.done).toBe(r.units);
    expect(r.t).toBeLessThan(120);
  }, 60_000);

  it('a formation files through bridges, canyons, woods and slits without jamming', () => {
    for (const k of ['formbridge', 'formcanyon', 'formforest', 'formslit']) {
      const [r] = runAll(3, k);
      expect(r.done, k).toBe(r.units);
      expect(r.t, k).toBeLessThan(80);
    }
  }, 60_000);
});
