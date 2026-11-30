import { describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { MW, MH } from './const.ts';
import { initWorld } from './world.ts';
import { images, mapLayout } from './map.ts';
import { MAPS, MAP_IDS, landStart, mapPlay } from '../data/setup.ts';

/** How many tiles differ from any of their mirror images, in each grid. */
function mismatches(): { terr: number; ore: number; oil: number } {
  let terr = 0, ore = 0, oil = 0;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const i = y * MW + x;
    for (const [ix, iy] of images(x, y).slice(1)) {
      const j = iy * MW + ix;
      if (G.terr[i] !== G.terr[j]) terr++;
      if (G.ore[i] !== G.ore[j]) ore++;
      if (G.oilField[i] !== G.oilField[j]) oil++;
    }
  }
  return { terr, ore, oil };
}

/** Each side's distances to the things it competes for: sorted, so they can be compared side to side. */
function reachOf(type: (e: (typeof G.ents)[number]) => boolean): number[][] {
  const yards = mapLayout().yards, things = G.ents.filter((e) => !e.dead && type(e));
  return yards.map(([yx, yy]) => things.map((e) => Math.round(Math.hypot(e.x / 32 - yx - 1.5, e.y / 32 - yy - 1.5))).sort((a, b) => a - b));
}

// Alex, 2026-11-30: "Balance each map out so there are no advantages" and "Consider access to aether"
describe('fair maps: every side gets the same map', () => {
  for (const id of MAP_IDS) for (const teams of [2, 4]) it(`${MAPS[id].name}, ${teams} players`, () => {
    const { map, terrain, seed } = mapPlay(id);
    initWorld(seed, teams, { map, ...landStart(terrain) });
    const m = mismatches();
    expect(m).toEqual({ terr: 0, ore: 0, oil: 0 });
    // Aether, creatures' lairs: each side has the same ones as near
    const aether = reachOf((e) => e.type === 'aether'), lairs = reachOf((e) => !!e.wild);
    for (const a of aether.slice(1)) expect(a).toEqual(aether[0]);
    for (const l of lairs.slice(1)) expect(l).toEqual(lairs[0]);
  });
});
