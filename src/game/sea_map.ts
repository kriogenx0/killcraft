// What lies out on the water for Work Boats (game/naval.ts): offshore oil slicks (oil on water tiles,
// which never refills). There is no ore at sea (Alex, 2026-11-30). Placed on any map with a big enough sea, mirrored like the rest of the layout so no side is
// favoured, from a random stream of its own so the land stays the same for a seed.
import { G, type Tile } from './state.ts';
import { MH, MW, WATER, floatable } from './const.ts';
import { mulberry32 } from '../util/math.ts';
import { ORE_FIELD_RADIUS } from '../data/ore.ts';
import { OIL_TILE_MAX, OIL_WELL_RADIUS } from '../data/economy.ts';
import { SEA_BODY_MIN, SEA_OIL_PER, SEA_SPOT_MAX } from '../data/naval.ts';
import { eachInDisk, mapLayout } from './map.ts';

/** Tiles of each body of water (4-connected), keyed by a label per tile (0: dry land). */
export function waterBodies(): { label: Int32Array; size: number[] } {
  const label = new Int32Array(MW * MH), size = [0];
  for (let s = 0; s < MW * MH; s++) {
    if (label[s] || !floatable(G.terr[s])) continue;
    const id = size.length, stack = [s];
    let n = 0;
    label[s] = id;
    while (stack.length) {
      const i = stack.pop() as number, x = i % MW, y = (i / MW) | 0;
      n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * MW + nx;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || label[j] || !floatable(G.terr[j])) continue;
        label[j] = id;
        stack.push(j);
      }
    }
    size.push(n);
  }
  return { label, size };
}

/** Distance (tiles, rough) from each tile to the nearest dry land. */
function toLand(): Float32Array {
  const d = new Float32Array(MW * MH).fill(1e6), q: number[] = [];
  for (let i = 0; i < MW * MH; i++) if (!floatable(G.terr[i])) { d[i] = 0; q.push(i); }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * MW + nx;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || d[j] <= d[i] + 1) continue;
      d[j] = d[i] + 1;
      q.push(j);
    }
  }
  return d;
}

/** The same spot for every side: mirrored through the centre (two sides) or into each corner (four). */
function mirrors(t: Tile): Tile[] {
  const [x, y] = t, fx = MW - 1 - x, fy = MH - 1 - y;
  return G.teams > 2 ? [[x, y], [fx, fy], [x, fy], [fx, y]] : [[x, y], [fx, fy]];
}

/**
 * Put sea shoals and oil slicks on the water. Returns the shoals' rock tiles (the caller adds the
 * rocks, which regrow the ore round them). Nothing on maps with no big sea.
 */
export function placeSeaCatch(seed: number, home = false): Tile[] {
  G.slicks = [];
  const { label, size } = waterBodies(), dl = toLand(), yards = mapLayout().yards;
  const big = (i: number) => size[label[i]] >= SEA_BODY_MIN;
  let water = 0;
  for (let i = 0; i < MW * MH; i++) if (label[i] && big(i)) water++;
  if (!water) return [];
  const rnd = mulberry32((seed * 2654435761 + 97) >>> 0);
  const taken: Tile[] = [];
  // a good spot: open deep water a little way out from the shore, not by a Town Hall, and clear of other catch
  const clearOfCatch = (x: number, y: number): boolean => {
    let ok = true;
    eachInDisk(x, y, ORE_FIELD_RADIUS + 1, (i) => { if (G.ore[i] > 0 || G.oilField[i] > 0) ok = false; });
    return ok;
  };
  const fits = ([x, y]: Tile, gap: number): boolean => {
    if (x < 3 || y < 3 || x >= MW - 3 || y >= MH - 3) return false;
    const i = y * MW + x;
    return G.terr[i] === WATER && big(i) && dl[i] >= 2 && dl[i] <= 7 && clearOfCatch(x, y) &&
      yards.every(([a, b]) => Math.hypot(a + 1 - x, b + 1 - y) > 9) && taken.every(([a, b]) => Math.hypot(a - x, b - y) > gap);
  };
  const pick = (n: number, gap: number): Tile[] => {
    const out: Tile[] = [];
    let placed = 0;
    for (let tries = 0; tries < 600 && placed < n; tries++) {
      const t: Tile = [Math.floor(rnd() * MW), Math.floor(rnd() * MH)];
      const all = mirrors(t);
      if (!all.every((m) => fits(m, gap))) continue;
      // mirrored copies must not crowd each other either
      if (all.some((a, k) => all.some((b, j) => j > k && Math.hypot(a[0] - b[0], a[1] - b[1]) < gap))) continue;
      out.push(...all);
      taken.push(...all);
      placed++;
    }
    return out;
  };
  // oil just off every base's own shore first (campaign sea missions: Alex couldn't find the oil out at sea)
  const homeOil: Tile[] = [];
  if (home) for (const [a, b] of yards) {
    let best: Tile | null = null, bd = Infinity;
    for (let y = 3; y < MH - 3; y++) for (let x = 3; x < MW - 3; x++) {
      const d = Math.hypot(x - a - 1, y - b - 1);
      if (d < bd && fits([x, y], OIL_WELL_RADIUS * 2 + 6)) { bd = d; best = [x, y]; }
    }
    if (best) { homeOil.push(best); taken.push(best); }
  }
  const sides = G.teams > 2 ? 4 : 2;
  const nOil = Math.min(SEA_SPOT_MAX, Math.round(water / SEA_OIL_PER / sides));
  // no ore out at sea (Alex, 2026-11-30: it makes no sense): only offshore oil
  for (const [x, y] of [...homeOil, ...pick(nOil, OIL_WELL_RADIUS * 2 + 6)]) {
    G.slicks.push([x, y]);
    eachInDisk(x, y, OIL_WELL_RADIUS + 0.5, (i, tx, ty) => {
      if (G.terr[i] !== WATER) return;
      G.ore[i] = 0;
      G.oilField[i] = Math.round(OIL_TILE_MAX * (1 - Math.hypot(tx - x, ty - y) / (OIL_WELL_RADIUS + 1.5)));
    });
  }
  return [];
}
