// A small top-down picture of a map, one pixel per tile, for the map picker's thumbnails
// (Alex, 2026-11-30: "Make map selector expand and show thumbnails"). Pure: reads the current map
// from G and returns RGBA pixels, so the build (src/build/map_thumbs.ts) can draw every named map.
import { G } from './state.ts';
import { MW, MH, WATER, TREE, SHALLOW, ROCK } from './const.ts';
import { mapLayout } from './map.ts';
import { GATE_SIZE, GATE_TILE } from '../data/hell.ts';
import { TEAM } from '../data/team.ts';

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

/** Ground, trees and rock in each land. */
const LAND: Record<'grass' | 'forest' | 'snow' | 'desert', { ground: RGB; tree: RGB; rock: RGB }> = {
  grass: { ground: [96, 142, 62], tree: [42, 86, 38], rock: [122, 112, 100] },
  forest: { ground: [88, 132, 58], tree: [34, 74, 34], rock: [118, 110, 98] },
  snow: { ground: [226, 232, 240], tree: [70, 104, 86], rock: [140, 146, 156] },
  desert: { ground: [214, 184, 124], tree: [104, 136, 60], rock: [170, 98, 62] },
};
const DEEP: RGB = [36, 92, 140], SHOAL: RGB = [70, 138, 172], ORE: RGB = [232, 184, 48], OIL: RGB = [24, 22, 20];

/** The current map as RGBA pixels, MW by MH: land, water, woods, ore, oil, the Gate of Hell and each side's base. */
export function mapThumb(): { w: number; h: number; px: Uint8Array } {
  const land = LAND[G.desert ? 'desert' : G.snow ? 'snow' : G.forest ? 'forest' : 'grass'];
  const px = new Uint8Array(MW * MH * 4);
  const elev = (x: number, y: number) => G.elev[Math.min(MH - 1, Math.max(0, y)) * MW + Math.min(MW - 1, Math.max(0, x))];
  const put = (i: number, c: RGB, k = 1) => { for (let j = 0; j < 3; j++) px[i * 4 + j] = Math.max(0, Math.min(255, Math.round(c[j] * k))); px[i * 4 + 3] = 255; };
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const i = y * MW + x, t = G.terr[i];
    if (t === WATER || t === SHALLOW) { put(i, t === WATER ? DEEP : SHOAL); continue; }
    // hill shading, lit from the top left, and higher ground a little lighter
    // (in steps of 4%, so the picture packs small)
    const shade = Math.round((1 + (elev(x - 1, y - 1) - elev(x + 1, y + 1)) * 0.18 + G.elev[i] * 0.05) * 25) / 25;
    const c = G.ore[i] > 0 ? ORE : G.oilField[i] > 0 ? OIL : t === TREE ? land.tree : t === ROCK ? land.rock : land.ground;
    put(i, c, G.ore[i] > 0 || G.oilField[i] > 0 ? 1 : shade);
  }
  const block = (x0: number, y0: number, w: number, h: number, c: RGB) => {
    for (let y = Math.max(0, y0); y < Math.min(MH, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(MW, x0 + w); x++) put(y * MW + x, c);
  };
  if (G.hell?.gate) { block(GATE_TILE[0], GATE_TILE[1], GATE_SIZE, GATE_SIZE, [58, 10, 8]); block(GATE_TILE[0] + 1, GATE_TILE[1] + 1, GATE_SIZE - 2, GATE_SIZE - 2, [255, 80, 20]); }
  // each side's starting yard, ringed in white so it shows on any ground
  const s = Math.max(4, Math.round(MW / 20));
  mapLayout().yards.forEach(([x, y], team) => {
    const cx = x + 4, cy = y + 1;
    block(cx - (s >> 1) - 1, cy - (s >> 1) - 1, s + 2, s + 2, [255, 255, 255]);
    block(cx - (s >> 1), cy - (s >> 1), s, s, hex(TEAM[team % TEAM.length].m));
  });
  return { w: MW, h: MH, px };
}
