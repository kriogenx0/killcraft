// Fixed layout of the skirmish map; terrain between these points is generated from a seed.
import type { Tile } from '../game/state.ts';
import { MW, MH } from '../game/const.ts';
import type { MapKind } from './setup.ts';

// The map is 96×96 tiles (Alex, 2026-11-24: "50% bigger map", 1.5× each side of the old 64×64).
// Each base keeps its old distance from its corner and its own ore, oil and woods sit where they
// did beside it; everything in between spread out 1.5× from the centre, with more ore fields, oil
// wells and lairs to fill the extra ground. Two-player layouts mirror through the centre:
// a tile (x, y) pairs with (95 - x, 95 - y), a 3×3 Town Hall's corner with (93 - x, 93 - y).

/** Top-left tile of each team's Town Hall (index = team). */
export const START_YARDS: Tile[] = [
  [6, 82],
  [87, 11],
];

/** Ore crystal rocks. Each grows an ore field around it. The first two sit by the bases. */
export const ORE_SOURCES: Tile[] = [
  [14, 86],
  [81, 9],
  [24, 42],
  [71, 53],
  [48, 47],
  [6, 51],
  [89, 44],
  [37, 89],
  [58, 6],
];

/** Oil wells: pools of oil that never refill. One near each base, two in the contested middle. */
export const OIL_WELLS: Tile[] = [
  [15, 77],
  [80, 18],
  [36, 56],
  [59, 39],
  [22, 26],
  [73, 69],
];

/** Guaranteed woods near each base, in reach of a Lumber Mill: [centerX, centerY, radius]. */
export const FORESTS: [number, number, number][] = [
  [4, 73, 4],
  [91, 22, 4],
];

/**
 * Portal layouts. Some maps get one or two linked pairs, chosen by the map seed. Every pair
 * mirrors itself through the map centre (like the bases and ore), so neither side gets a better gate.
 */
export const PORTAL_LAYOUTS: [Tile, Tile][] = [
  [[4, 4], [91, 91]], // the two empty corners
  [[39, 6], [56, 89]], // top edge to bottom edge
  [[5, 30], [90, 65]], // left edge to right edge
  [[33, 66], [62, 29]], // a shortcut between the two front lines
];
/** Share of maps with portals, and of those, the share with two pairs. */
export const PORTAL_CHANCE = 0.5;
export const PORTAL_DOUBLE_CHANCE = 0.3;
/** Colour of each linked pair, so players can tell which gates go together. */
export const PORTAL_COLORS = ['#a070ff', '#3fd8c4'];
/** How close (tiles) a unit heading through a gate must get to its centre to be carried across. The gate art matches it. */
export const PORTAL_RADIUS = 1.1;
/** Ground kept clear around each gate (tiles). */
export const PORTAL_CLEAR = 3;

/**
 * Four-player free-for-all layout: one base in each corner, mirrored left-right and top-bottom so no
 * corner is favoured. Each base keeps its own ore field, oil well and woods; four more ore fields sit
 * midway along the edges and one in the middle, with four oil wells around it, and one more ore field on the way out of each corner. No portals: the
 * two-player gates are placed for two bases, not four.
 */
const flipX = ([x, y]: Tile, s = 1): Tile => [MW - s - x, y];
const flipY = ([x, y]: Tile, s = 1): Tile => [x, MH - s - y];
/** The same point in each corner, in team order: bottom-left, top-right, top-left, bottom-right. */
const corners = (t: Tile, s = 1): Tile[] => [t, flipX(flipY(t, s), s), flipY(t, s), flipX(t, s)];
export const FFA_YARDS: Tile[] = corners(START_YARDS[0], 3);
export const FFA_ORE_SOURCES: Tile[] = [...corners(ORE_SOURCES[0]), [6, 47], [89, 48], [47, 6], [48, 89], [48, 47], ...corners([24, 66])];
export const FFA_OIL_WELLS: Tile[] = [...corners(OIL_WELLS[0]), ...corners(OIL_WELLS[2]).slice(0, 2), flipX(OIL_WELLS[2]), flipY(OIL_WELLS[2])];
export const FFA_FORESTS: [number, number, number][] = corners([FORESTS[0][0], FORESTS[0][1]]).map(([x, y]) => [x, y, FORESTS[0][2]]);

/**
 * A small map (campaign missions; Alex: "Level 1 map smaller", "Level 2 map half size"): the same 96x96
 * grid, but only a square of `size` tiles in the middle is land; the rest is sea. Two bases, mirrored
 * through the centre like the full map (a tile (x, y) pairs with (95 - x, 95 - y), a Town Hall's corner
 * with (93 - x, 93 - y)). Below SPARSE tiles across it's a lean map: few ore fields and little wood.
 */
export const SPARSE = 60;
/** A small map's size in tiles (0 for the full map); saves from before sizes were numbers say `true`, which was 52. */
export const smallSize = (small: number | boolean | undefined): number => (small === true ? 52 : typeof small === 'number' ? small : 0);
/** The land's first and last tiles across a small map of this size (0: the full map). */
export const smallBounds = (size: number): [number, number] => { const lo = Math.round((MW - size) / 2); return [lo, lo + size]; };
const mirror = ([x, y]: Tile, s = 1): Tile => [MW - s - x, MH - s - y];
function smallLayout(size: number): Omit<MapLayout, 'portals'> {
  const [lo, hi] = smallBounds(size), yard: Tile = [lo + 5, hi - 13], at = (dx: number, dy: number): Tile => [yard[0] + dx, yard[1] + dy];
  const lean = size < SPARSE;
  const ore: Tile[] = [at(8, 4), mirror(at(8, 4)), [48, 47]];
  // a roomier map gets an ore field halfway along each side too
  if (!lean) ore.push([lo + Math.round(size * 0.2), 44], mirror([lo + Math.round(size * 0.2), 44]));
  const forest: [number, number, number] = [yard[0] - 1, yard[1] - 9, lean ? 3 : 4];
  const [fx, fy] = mirror([forest[0], forest[1]]);
  return {
    yards: [yard, mirror(yard, 3)],
    ore,
    oil: [at(9, -5), mirror(at(9, -5))],
    // a lean map: one small wood by the player's base only, and sparse trees elsewhere (map.ts)
    forests: lean ? [forest] : [forest, [fx, fy, forest[2]]],
  };
}

export interface MapLayout { yards: Tile[]; ore: Tile[]; oil: Tile[]; forests: [number, number, number][]; portals: [Tile, Tile][] }

/**
 * Great Lake (game/map.ts): the lake rings the middle between LAKE_IN and LAKE_OUT tiles from the
 * centre, so the ore fields that sat in its way move out past it (mirrored as before).
 */
export const LAKE_IN = 20.5;
export const LAKE_OUT = 25;
const LAKE_MOVE: Record<string, Tile> = { '24,42': [16, 40], '71,53': [79, 55], '24,66': [22, 68], '71,66': [73, 68], '24,29': [22, 27], '71,29': [73, 27] };

/**
 * Coastline (game/map.ts): two players get a sea in each empty corner, its shore SEA_COAST (x + y)
 * from the corner; four get a bay in the middle of each edge, SEA_BAY tiles across, so the ore fields
 * there move inland.
 */
export const SEA_COAST = 62;
/** Islands: each base's island reaches about this far from its Town Hall, and the middle island this far from the centre. */
export const ISLAND_R = 31;
export const ISLAND_MID = 11;
export const SEA_BAY = 18;
const COAST_MOVE: Record<string, Tile> = { '6,51': [10, 59], '89,44': [85, 36], '58,6': [64, 8], '37,89': [31, 87] };
const BAY_MOVE: Record<string, Tile> = { '6,47': [22, 47], '89,48': [73, 48], '47,6': [47, 22], '48,89': [48, 73] };

/** The map layout for a number of players (2, or 4 for a free-for-all), and the map's shape. */
export function layoutFor(teams: number, small: number | boolean = 0, kind: MapKind = 'classic'): MapLayout {
  const base: MapLayout = smallSize(small) && teams <= 2 ? { ...smallLayout(smallSize(small)), portals: [] }
    : teams > 2
      ? { yards: FFA_YARDS, ore: FFA_ORE_SOURCES, oil: FFA_OIL_WELLS, forests: FFA_FORESTS, portals: [] }
      : { yards: START_YARDS, ore: ORE_SOURCES, oil: OIL_WELLS, forests: FORESTS, portals: PORTAL_LAYOUTS };
  if (kind === 'lake' && !smallSize(small)) return { ...base, ore: base.ore.map((t) => LAKE_MOVE[`${t[0]},${t[1]}`] ?? t) };
  if (kind === 'coast' && !smallSize(small)) return { ...base, ore: base.ore.map((t) => (teams > 2 ? BAY_MOVE : COAST_MOVE)[`${t[0]},${t[1]}`] ?? t) };
  return base;
}

/** Alex, 2026-11-30: "most games are resource struggles": 3500 -> 4000. */
export const START_CREDITS = 4000;
export const START_WOOD = 400;
export const START_OIL = 0;
/** Every side starts with its Town Hall and two Workers to build with (Alex, 2026-11-23). */
export const START_UNITS = ['worker', 'worker'] as const;

// ---- terrain shape ----
/** Ground units in shallow water move at this share of their speed (paths count the cost). */
export const SHALLOW_SPEED = 0.5;
/** Height of the water's surface, in tiles. Shallow beds sit a little below it, deep beds well below. */
export const WATER_LEVEL = -0.12;
/** Height of rolling hills (peak to trough) and of the plateaus that rise above them on cliffs, in tiles. */
export const HILL_HEIGHT = 1.8;
export const PLATEAU_HEIGHT = 1.5;
/** Share of maps crossed by a river (with shallow fords), and with a sea in one of the empty corners. */
export const RIVER_CHANCE = 0.7;
export const COAST_CHANCE = 0.45;
