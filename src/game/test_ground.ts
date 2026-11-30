// For tests that play out at fixed spots on a seeded map: since maps became mirror-fair
// (Alex, 2026-11-30), a seed's map can put a lake or a wood where a test wants open ground, so the
// test clears it first.
import { G } from './state.ts';
import { GRASS, MH, MW } from './const.ts';
import { rebuildBlk } from './map.ts';
import { WATER_LEVEL } from '../data/map.ts';

/** Turn the tiles in [x0, x1] x [y0, y1] into plain dry grass; ore and oil stay unless `bare`. */
export function clearGround(x0: number, y0: number, x1: number, y1: number, bare = false): void {
  for (let y = Math.max(0, y0); y <= Math.min(MH - 1, y1); y++)
    for (let x = Math.max(0, x0); x <= Math.min(MW - 1, x1); x++) {
      const i = y * MW + x;
      G.terr[i] = GRASS;
      G.treeWood[i] = 0;
      G.elev[i] = Math.max(G.elev[i], WATER_LEVEL + 0.08);
      if (bare) { G.ore[i] = 0; G.oilField[i] = 0; }
    }
  rebuildBlk();
}
