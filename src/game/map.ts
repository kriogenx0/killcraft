// Seeded terrain generation: lakes and woods from smoothed noise, ore fields around crystal rocks,
// and clearings for the bases.
import { G, LAND_BLK, SEA_BLK, type Tile } from './state.ts';
import { GATE_SIZE, GATE_TILE } from '../data/hell.ts';
import { BASE_W, MW, MH, GRASS, WATER, TREE, SHALLOW, ROCK, walkable, floatable } from './const.ts';
import { hash, mulberry32 } from '../util/math.ts';
import { SEA_SHAPES, type MapKind } from '../data/setup.ts';
import {
  SPARSE, smallBounds, smallSize,
  layoutFor, LAKE_IN, LAKE_OUT, ISLAND_MID, ISLAND_R, ISLET_R, SEA_ISLAND_MID, SEA_ISLAND_R, SEA_ISLET_R, SEA_BAY, SEA_COAST, type MapLayout, PORTAL_CHANCE, PORTAL_DOUBLE_CHANCE, PORTAL_CLEAR, WATER_LEVEL, HILL_HEIGHT, PLATEAU_HEIGHT, RIVER_CHANCE, COAST_CHANCE,
} from '../data/map.ts';
import { OIL_TILE_MAX, OIL_WELL_RADIUS, TREE_WOOD } from '../data/economy.ts';
import { ORE_FIELD_RADIUS, ORE_TILE_MAX } from '../data/ore.ts';

/** Map size against the 64-tile map the terrain was tuned on: noise cells and rivers scale with it, so lakes and woods stay the same size. */
/** Feature sizes are drawn for a 64-tile map and scaled by this (set for the map's size by generateMap). */
let K = MW / 64;

function valueGrid(rnd: () => number, cells: number): (x: number, y: number) => number {
  const sz = Math.round(cells * K), a: number[] = [];
  for (let i = 0; i < (sz + 1) * (sz + 1); i++) a.push(rnd());
  const s = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x * sz, fy = y * sz, ix = Math.floor(fx), iy = Math.floor(fy), sx = s(fx - ix), sy = s(fy - iy);
    const v = (i: number, j: number) => a[(iy + j) * (sz + 1) + ix + i];
    return (v(0, 0) * (1 - sx) + v(1, 0) * sx) * (1 - sy) + (v(0, 1) * (1 - sx) + v(1, 1) * sx) * sy;
  };
}

export function eachInDisk(cx: number, cy: number, r: number, fn: (i: number, x: number, y: number) => void): void {
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++)
      if (x >= 0 && y >= 0 && x < MW && y < MH && Math.hypot(x - cx, y - cy) <= r) fn(y * MW + x, x, y);
}

/** 0..1, eased: 0 at or below a, 1 at or above b. */
const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Distance (tiles, 8-way chamfer) from every tile to the nearest tile where `src` is true. */
function distanceTo(src: (i: number) => boolean): Float32Array {
  const d = new Float32Array(MW * MH).fill(1e6);
  for (let i = 0; i < MW * MH; i++) if (src(i)) d[i] = 0;
  const pass = (dirs: [number, number, number][], y0: number, y1: number, step: number, x0: number, x1: number) => {
    for (let y = y0; y !== y1; y += step)
      for (let x = x0; x !== x1; x += step) {
        const i = y * MW + x;
        for (const [dx, dy, c] of dirs) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && d[ny * MW + nx] + c < d[i]) d[i] = d[ny * MW + nx] + c;
        }
      }
  };
  pass([[-1, 0, 1], [0, -1, 1], [-1, -1, 1.41], [1, -1, 1.41]], 0, MH, 1, 0, MW);
  pass([[1, 0, 1], [0, 1, 1], [1, 1, 1.41], [-1, 1, 1.41]], MH - 1, -1, -1, MW - 1, -1);
  return d;
}

/** Distance from a point to a polyline, in tiles. */
function distToLine(x: number, y: number, pts: [number, number][]): { d: number; t: number } {
  let best = 1e9, bt = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)), d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
    if (d < best) { best = d; bt = (k + t) / (pts.length - 1); }
  }
  return { d: best, t: bt };
}

/**
 * A meandering river between two map edges, crossing the line between the bases, as a polyline
 * plus where along it the fords are (shares of its length).
 */
function riverCourse(rnd: () => number): { pts: [number, number][]; fords: number[]; width: number } {
  // run from the top-left side to the bottom-right side, so it lies between the two bases
  const along = rnd() < 0.5;
  const a: [number, number] = along ? [-2, (8 + rnd() * 20) * K] : [(8 + rnd() * 20) * K, -2];
  const b: [number, number] = along ? [MW + 2, MH - (8 + rnd() * 20) * K] : [MW - (8 + rnd() * 20) * K, MH + 2];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), px = -(b[1] - a[1]) / len, py = (b[0] - a[0]) / len;
  const amp = (3 + rnd() * 4) * K, f1 = 1.5 + rnd() * 1.5, f2 = 3 + rnd() * 3, ph1 = rnd() * 6.3, ph2 = rnd() * 6.3;
  const pts: [number, number][] = [];
  const n = Math.round(48 * K);
  for (let k = 0; k <= n; k++) {
    const t = k / n, off = Math.sin(t * Math.PI * 2 * f1 + ph1) * amp + Math.sin(t * Math.PI * 2 * f2 + ph2) * amp * 0.35;
    pts.push([a[0] + (b[0] - a[0]) * t + px * off, a[1] + (b[1] - a[1]) * t + py * off]);
  }
  const fords = [0.18 + rnd() * 0.12, 0.42 + rnd() * 0.16, 0.7 + rnd() * 0.12];
  return { pts, fords, width: 1.1 + rnd() * 0.5 };
}

/**
 * How a map's shape and terrain tune the generator (data/setup.ts MAPS): water, cliffs, woods and hills.
 * Classic grassland is the map there always was, so its numbers must not move (old map numbers would change).
 */
interface MapParams {
  /** noise lakes: water where the wet noise passes this (higher: fewer, smaller lakes) */
  lake: number;
  /** share of maps with a random river, and with a sea in an empty corner */
  river: number; coast: number;
  /** plateaus where the plateau noise passes this (lower: more of them; 1: none), their height, and how much of a rim is a ramp */
  plateau: number; plateauHeight: number; ramp: number;
  /** scattered woods: where the tree noise passes `trees`, each tile a tree at `treeOdds` */
  trees: number; treeOdds: number;
  /** height of the rolling hills */
  hills: number;
}

function mapParams(kind: MapKind, desert: boolean, forest = false): MapParams {
  const p: MapParams = { lake: 0.645, river: RIVER_CHANCE, coast: COAST_CHANCE, plateau: 0.64, plateauHeight: PLATEAU_HEIGHT, ramp: 0.6, trees: 0.62, treeOdds: 0.8, hills: HILL_HEIGHT };
  if (kind === 'canyons') Object.assign(p, { lake: 0.7, river: 0, coast: 0, plateau: 0.7 });
  else if (kind === 'lake') Object.assign(p, { lake: 2, river: 0, coast: 0, plateau: 0.68 });
  else if (kind === 'rivers') Object.assign(p, { lake: 0.76, river: 0, coast: 0, plateau: 0.68 });
  else if (kind === 'highlands') Object.assign(p, { lake: 0.7, river: 0, coast: 0, plateau: 0.5, ramp: 0.55, hills: HILL_HEIGHT * 1.3 });
  else if (kind === 'plains') Object.assign(p, { lake: 2, river: 0, coast: 0, plateau: 2, trees: 0.66, treeOdds: 0.6, hills: HILL_HEIGHT * 0.45 });
  else if (kind === 'coast') Object.assign(p, { lake: 0.72, river: 0, coast: 0, plateau: 0.68 });
  else if (kind === 'islands') Object.assign(p, { lake: 2, river: 0, coast: 0, plateau: 0.7, trees: 0.58, treeOdds: 0.85 });
  else if (kind === 'strait') Object.assign(p, { lake: 0.76, river: 0, coast: 0, plateau: 0.7 });
  else if (kind === 'inland') Object.assign(p, { lake: 2, river: 0, coast: 0, plateau: 0.7 });
  else if (kind === 'swamp') Object.assign(p, { lake: 2, river: 0, coast: 0, plateau: 2, trees: 0.5, treeOdds: 0.85, hills: HILL_HEIGHT * 0.22 });
  // a desert: few lakes (oases instead), rivers rarer, more and taller mesas, sparse palms and cacti
  if (desert) Object.assign(p, { lake: p.lake + 0.05, river: p.river * 0.5, plateau: p.plateau - 0.04, plateauHeight: p.plateauHeight * 1.3, trees: p.trees + 0.03, treeOdds: p.treeOdds * 0.6 });
  // a forest: woods nearly everywhere, but thinner trees so armies still wind through
  if (forest) Object.assign(p, { trees: p.trees - 0.17, treeOdds: Math.min(0.92, p.treeOdds * 1.15) });
  return p;
}

/** The map's middle tile (set for the map's size by generateMap). */
let CX = (MW - 1) / 2, CY = (MH - 1) / 2;

/** Every copy of a point that the layout's symmetry makes: its mirror through the centre (2 bases), or its four flips (4 bases). */
export const images = (x: number, y: number): [number, number][] =>
  G.teams > 2 ? [[x, y], [MW - 1 - x, y], [x, MH - 1 - y], [MW - 1 - x, MH - 1 - y]] : [[x, y], [MW - 1 - x, MH - 1 - y]];

/**
 * A shape's own water (deep >= 1, shallow >= 0.5) and rock walls for a tile, before the usual noise.
 * `n` is a smooth 0..1 noise to roughen the edges with.
 */
function shapeAt(kind: MapKind, x: number, y: number, n: number, ph: number): { wet: number; wall: boolean } {
  const four = G.teams > 2;
  if (kind === 'canyons') {
    // walls of rock across the middle, each broken by a few passes about five tiles wide
    if (!four) {
      // two walls across the line between the bases (it runs bottom-left to top-right), mirrored through the centre
      const wall = (wx: number, wy: number) => {
        const across = wx - wy, along = wx + wy, wob = Math.sin(along * 0.11 + ph) * 2.5 + (n - 0.5) * 3;
        const pass = [0.3, 0.72].some((t) => Math.abs(along - (30 + t * 130)) < 7);
        return Math.abs(across - 30 - wob) < 2.6 && !pass;
      };
      return { wet: 0, wall: wall(x, y) || wall(MW - 1 - x, MH - 1 - y) };
    }
    // four players: a wall between each pair of neighbouring corners, from the edge to an open middle
    const ax = Math.abs(x - CX), ay = Math.abs(y - CY), wob = (n - 0.5) * 1.6;
    const arm = (off: number, along: number) => Math.abs(off - wob) < 2.4 && along > 9 && Math.abs(along - 25) > 3;
    return { wet: 0, wall: arm(ax, ay) || arm(ay, ax) };
  }
  if (kind === 'lake') {
    // a ring of water round an island in the middle, waded at fords toward each corner
    const d = Math.hypot(x - CX, y - CY) + (n - 0.5) * 2.2, a = Math.atan2(y - CY, x - CX);
    const mid = (LAKE_IN + LAKE_OUT) / 2, half = (LAKE_OUT - LAKE_IN) / 2, off = Math.abs(d - mid);
    const ford = [0.25, 0.75, 1.25, 1.75].some((k) => { const da = Math.abs(((a - k * Math.PI + Math.PI * 3) % (Math.PI * 2)) - Math.PI); return da * d < 1.7; });
    return { wet: off < half - 0.8 ? (ford ? 0.7 : 1.2) : off < half ? 0.7 : 0, wall: false };
  }
  if (kind === 'rivers') {
    if (!four) {
      // two rivers between the bases, mirrored through the centre, each with three fords
      const river = (wx: number, wy: number) => {
        const across = wx - wy, along = wx + wy, at = 34 + Math.sin(along * 0.07 + ph) * 4 + (n - 0.5) * 2;
        const d = Math.abs(across - at) / Math.SQRT2, ford = [0.2, 0.5, 0.8].some((t) => Math.abs(along - (34 + t * 122)) < 5);
        return d < 1.6 ? (ford ? 0.7 : 1.2) : d < 2.6 ? 0.7 : 0;
      };
      return { wet: Math.max(river(x, y), river(MW - 1 - x, MH - 1 - y)), wall: false };
    }
    // four players: rivers cross in the middle, one between each pair of neighbours, with fords
    const ax = Math.abs(x - CX), ay = Math.abs(y - CY);
    const river = (off: number, along: number) => {
      const w = 1.5 + Math.sin(along * 0.2 + ph) * 0.35 + (n - 0.5) * 0.6, ford = along < 4.5 || Math.abs(along - 26) < 3;
      return off < w ? (ford ? 0.7 : 1.2) : off < w + 1 ? 0.7 : 0;
    };
    return { wet: Math.max(river(ax, ay), river(ay, ax)), wall: false };
  }
  if (kind === 'strait' || kind === 'inland' || kind === 'swamp') {
    const f = BASE_W / MW, bx = x * f, by = y * f, bc = (BASE_W - 1) / 2;
    const sea = (d: number) => (d > 1.4 ? 1.2 : d > 0 ? 0.7 : 0);
    if (kind === 'strait') {
      // a sea channel between the sides, with one neck of land across its middle
      // (two bases lie bottom left and top right, so the strait runs from the top-left corner to the bottom right)
      const wob = (n - 0.5) * 4 + Math.sin((four ? bx + by : bx + by) * 0.09 + ph) * 2.5;
      const neck = four ? Math.hypot(bx - bc, by - bc) < 15 : Math.abs(bx + by - 2 * bc) < 5 + (n - 0.5) * 2;
      if (neck) return { wet: 0, wall: false };
      const width = 8;
      const d = four ? Math.max(width - Math.abs(bx - bc - wob * 0.5), width - Math.abs(by - bc - wob * 0.5)) : width - Math.abs(bx - by - wob);
      return { wet: sea(d), wall: false };
    }
    if (kind === 'inland') {
      // a wide sea in the middle, its shore bays and headlands; ore fields out in it stand on islands
      const r = 30 + (n - 0.5) * 8 + Math.sin(Math.atan2(by - bc, bx - bc) * (four ? 4 : 3) + ph) * 4;
      return { wet: sea(r - Math.hypot(bx - bc, by - bc)), wall: false };
    }
    // swamp: wide shallows among hummocks, a few deep winding channels, and open sea on the coasts
    const marsh = n * 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(bx * 0.23 + ph) * Math.sin(by * 0.19 - ph));
    // each base stands on firm ground, with its woods round it
    const dHome = Math.min(...mapLayout().yards.map(([yx, yy]) => Math.hypot(bx - (yx + 1.5) * f, by - (yy + 1.5) * f)));
    let wet = marsh > 0.47 + Math.max(0, 1 - dHome / 18) ? 0.7 : 0;
    const chan = Math.abs(Math.sin((bx - by) * 0.06 + n * 2.5 + ph)) < 0.07 || Math.abs(Math.sin((bx + by) * 0.05 + n * 2 - ph)) < 0.05;
    if (chan && marsh > 0.35) wet = 1.2;
    const coast = four ? Math.max(SEA_BAY - 6 - Math.hypot(Math.abs(bx - bc) * 0.8, bc + 6 - Math.abs(by - bc)), SEA_BAY - 6 - Math.hypot(Math.abs(by - bc) * 0.8, bc + 6 - Math.abs(bx - bc)))
      : Math.max(SEA_COAST - 8 - (bx + by) - (n - 0.5) * 7, SEA_COAST - 8 - (2 * (BASE_W - 1) - bx - by) - (n - 0.5) * 7);
    return { wet: Math.max(wet, sea(coast)), wall: false };
  }
  if (kind === 'coast' || kind === 'islands') {
    // drawn in layout tiles (data/map.ts), so the shapes spread out with the bigger map
    const f = BASE_W / MW, bx = x * f, by = y * f, bc = (BASE_W - 1) / 2;
    // a beach of shallows, then open sea
    const sea = (d: number) => (d > 1.4 ? 1.2 : d > 0 ? 0.7 : 0);
    if (kind === 'coast') {
      if (!four) {
        // open ocean in the two empty corners; the shore runs across each in long bays and headlands
        const shore = (wx: number, wy: number) => SEA_COAST - (wx + wy) - (n - 0.5) * 7 - Math.sin((wx - wy) * 0.07 + ph) * 5 - Math.sin((wx - wy) * 0.19 + ph * 2) * 1.5;
        return { wet: Math.max(sea(shore(bx, by)), sea(shore(BASE_W - 1 - bx, BASE_W - 1 - by))), wall: false };
      }
      // a wide bay in the middle of each edge, between neighbouring bases
      const ax = Math.abs(bx - bc), ay = Math.abs(by - bc), wob = (n - 0.5) * 5 + Math.sin(Math.atan2(by - bc, bx - bc) * 6 + ph) * 1.5;
      const bay = (along: number, off: number) => SEA_BAY - Math.hypot(along * 0.8, bc + 6 - off) - wob;
      return { wet: Math.max(sea(bay(ax, ay)), sea(bay(ay, ax))), wall: false };
    }
    // islands: each base's island, the middle one, and an islet round every other ore field
    const r = (n - 0.5) * 6 + Math.sin(Math.atan2(by - bc, bx - bc) * 4 + ph) * 1.5;
    const { yards, ore } = mapLayout();
    const home = yards.map(([yx, yy]) => [(yx + 1.5) * f, (yy + 1.5) * f]);
    // the campaign's sea missions are mostly open water
    const [homeR, midR, isletR, wob] = G.cutOff ? [SEA_ISLAND_R, SEA_ISLAND_MID, SEA_ISLET_R, 0.5] : [ISLAND_R, ISLAND_MID, ISLET_R, 1];
    let d = midR + r * wob - Math.hypot(bx - bc, by - bc);
    for (const [hx, hy] of home) d = Math.max(d, homeR + r * wob - Math.hypot(bx - hx, by - hy));
    for (const [ox, oy] of ore) {
      const cx = (ox + 0.5) * f, cy = (oy + 0.5) * f;
      if (home.some(([hx, hy]) => Math.hypot(cx - hx, cy - hy) < homeR - 4) || Math.hypot(cx - bc, cy - bc) < midR) continue;
      d = Math.max(d, isletR + r * 0.5 * wob - Math.hypot(bx - cx, by - cy));
    }
    return { wet: d > 1.4 ? 0 : d > 0 ? 0.7 : 1.2, wall: false };
  }
  return { wet: 0, wall: false };
}

/** Kinds of map whose water is a sea: oil wells that fall out in it stay out there, for Work Boats. */
const SEA_KINDS: readonly MapKind[] = SEA_SHAPES;

/** Fill the terrain for one seed. Returns false if any base can't reach the others. */
/** Fewest noise-grown trees on a 96-tile map (more woods, forests and palms come on top). */
const MIN_WOOD = 560;

function genMap(seed: number): boolean {
  const { terr, ore, oilField, treeWood, elev } = G;
  const { yards, ore: allSources, oil, forests } = mapLayout();
  // islands: no ore field in the middle, where the sea between them runs
  const sources = G.islands ? allSources.filter(([x, y]) => Math.abs(x - y) > 10) : allSources;
  const lean = smallSize(G.small) > 0 && smallSize(G.small) < SPARSE;
  // a campaign mission's map (its own layout, a small map or islands) keeps the classic shape
  const kind: MapKind = G.layout || smallSize(G.small) || G.islands ? 'classic' : G.map;
  const P = mapParams(kind, G.desert, G.forest);
  const rnd = mulberry32(seed);
  // Fair maps (Alex, 2026-11-30: "Balance each map out so there are no advantages"): every map but a
  // campaign mission's is the same for every side, under the layout's symmetry (images): water and
  // walls are joined with their mirror images, the noise for hills, cliffs, ramps and woods is
  // averaged over them, and each tile's dice are its mirror tiles' dice.
  const fair = !G.layout && !smallSize(G.small) && !G.islands;
  const canon = (i: number): number => { if (!fair) return i; let c = i; for (const [x, y] of images(i % MW, (i / MW) | 0)) c = Math.min(c, y * MW + x); return c; };
  /** a tile's own dice, shared with its mirror tiles */
  const dice = (i: number, k = 0): number => (fair ? hashTile(seed + k * 7919, canon(i)) : rnd());
  const sym = (fn: (u: number, v: number) => number) => (fair ? (u: number, v: number): number => {
    const ims = images(Math.round(u * MW), Math.round(v * MH));
    let sum = 0;
    for (const [x, y] of ims) sum += fn(x / MW, y / MH);
    // averaging flattens the noise: stretch it back out about its middle
    return 0.5 + (sum / ims.length - 0.5) * (ims.length > 2 ? 1.55 : 1.3);
  } : fn);
  const w1 = valueGrid(rnd, 5), w2 = valueGrid(rnd, 11), w1s = sym(w1), w2s = sym(w2), t1 = sym(valueGrid(rnd, 7)), t2 = valueGrid(rnd, 15), t2s = sym(t2);
  const h1 = sym(valueGrid(rnd, 3)), h2 = sym(valueGrid(rnd, 7)), h3 = sym(valueGrid(rnd, 13)), pl = sym(valueGrid(rnd, 4)), rp = sym(valueGrid(rnd, 9));
  const river = rnd() < P.river ? riverCourse(rnd) : null;
  const coast = rnd() < P.coast && G.teams <= 2 && !smallSize(G.small) ? (rnd() < 0.5 ? [0, 0] : [MW, MH]) : null, coastR = (13 + rnd() * 6) * K * (fair ? 0.72 : 1); // fair: it's in both corners, so smaller
  // the shape's own dice come after the classic ones, so a classic map's terrain stays as it was
  const ph = kind === 'classic' ? 0 : rnd() * 6.3, pf = kind === 'highlands' ? valueGrid(rnd, 9) : null;
  terr.fill(GRASS);
  ore.fill(0);
  G.scrap.fill(0);
  oilField.fill(0);
  const walls = new Uint8Array(MW * MH);
  // how wet each tile is: >= 1 deep water, >= 0.5 shallow
  const wet = new Float32Array(MW * MH);
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x, u = x / MW, v = y / MH;
      const wn = (w1s(u, v) + w2s(u, v) * 0.5) / 1.5;
      const lake = P.lake + (fair ? (G.teams > 2 ? 0.03 : 0.01) : 0); // fair noise is stretched, so a touch higher
      let w = smooth(lake, lake + 0.075, wn) * 1.2;
      if (kind !== 'classic') {
        // the shape's noise is folded by the layout's symmetry, so each side gets the same walls and water
        const fu = G.teams > 2 ? Math.min(x, MW - 1 - x) / MW : u, fv = G.teams > 2 ? Math.min(y, MH - 1 - y) / MH : v;
        const sh = shapeAt(kind, x, y, G.teams > 2 ? t2(fu, fv) : (t2(u, v) + t2((MW - 1 - x) / MW, (MH - 1 - y) / MH)) / 2, ph); // the mirrored tile's noise (1 - u would run off the grid on the first row)
        w = Math.max(w, sh.wet);
        if (sh.wall) walls[i] = 1;
      }
      if (river) {
        const { d, t } = distToLine(x + 0.5, y + 0.5, river.pts), ford = river.fords.some((f) => Math.abs(t - f) < 0.03 / K); // fords stay the same width in tiles
        const r = river.width * (0.85 + w2(u, v) * 0.4) * (fair ? (G.teams > 2 ? 0.55 : 0.75) : 1); // fair: it runs mirrored too, so narrower
        w = Math.max(w, d < r && !ford ? 1.2 : d < r + 1.3 ? 0.7 : 0);
      }
      if (coast) {
        const d = Math.hypot(x - coast[0], y - coast[1]) + (t2(u, v) - 0.5) * 8 * K;
        w = Math.max(w, d < coastR ? 1.2 : d < coastR + 2 ? 0.7 : 0);
      }
      if (smallSize(G.small)) {
        // a small map: sea all round the middle, with a ragged shore
        const [lo, hi] = smallBounds(smallSize(G.small));
        const out = Math.max(lo - x, x - hi, lo - y, y - hi) + (t2(u, v) - 0.5) * 6;
        w = Math.max(w, out > 0 ? 1.2 : out > -1.5 ? 0.7 : 0);
      }
      if (G.islands) {
        // a sound along the diagonal between the two bases: deep all the way, so only aircraft cross
        const d = Math.abs(x - y) - 5 + (w2(u, v) - 0.5) * 4;
        w = Math.max(w, d < 0 ? 1.2 : d < 1.5 ? 0.7 : w);
      }
      wet[i] = w;
    }
  // fair: each side's water and walls are the others' too
  if (fair) {
    const w0 = wet.slice(), k0 = walls.slice();
    for (let i = 0; i < MW * MH; i++) for (const [x, y] of images(i % MW, (i / MW) | 0)) { wet[i] = Math.max(wet[i], w0[y * MW + x]); walls[i] |= k0[y * MW + x]; }
  }
  for (let i = 0; i < MW * MH; i++) terr[i] = wet[i] >= 1 ? WATER : wet[i] >= 0.5 ? SHALLOW : GRASS;
  const oases = G.desert ? placeOases(seed, yards, sources, oil) : [];
  // rolling hills everywhere, and plateaus ringed by cliffs (with ramps up) away from the water
  const dWater = distanceTo((i) => terr[i] !== GRASS);
  const plateau = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x, u = x / MW, v = y / MH;
      const hills = (h1(u, v) + h2(u, v) * 0.5 + h3(u, v) * 0.2) / 1.7;
      elev[i] = (hills - 0.35) * P.hills;
      // desert dunes: long low ridges across the wind, wavering with the hills
      if (G.desert) {
        const dune = (dx: number, dy: number) => Math.sin((dx * 0.82 + dy * 0.57) * 0.42 + hills * 9) * 0.5 + 0.5;
        const ims = fair ? images(x, y) : [[x, y]];
        elev[i] += (ims.reduce((a, [dx, dy]) => a + dune(dx, dy), 0) / ims.length) * 0.32 * smooth(2, 6, dWater[i]);
      }
      // highlands: a finer second noise breaks the high ground up, in two tiers
      const pn = pf ? (pl(u, v) + pf(u, v) * 0.8) / 1.8 : pl(u, v);
      if (pn > P.plateau && dWater[i] > 3 && !walls[i]) plateau[i] = pf && pn > P.plateau + 0.09 ? 2 : 1;
    }
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x;
      if (!plateau[i]) continue;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && plateau[ny * MW + nx] < plateau[i]) edge = true;
      }
      // the rim is a cliff, unless it's a ramp halfway up
      const ramp = edge && rp(x / MW, y / MH) >= P.ramp;
      elev[i] += (plateau[i] - 1) * P.plateauHeight + (ramp ? P.plateauHeight * 0.5 : P.plateauHeight);
      if (edge && !ramp) terr[i] = ROCK;
    }
  // a shape's walls of rock: a ridge rising to a crest of cliffs
  let dWall: Float32Array | null = null;
  if (walls.some((k) => k)) {
    dWall = distanceTo((i) => walls[i] === 1);
    for (let i = 0; i < MW * MH; i++) {
      if (terr[i] !== GRASS && !walls[i]) continue;
      elev[i] += P.plateauHeight * (walls[i] ? 1.15 : 0.55 * (1 - smooth(0, 4, dWall[i])));
      if (walls[i]) terr[i] = ROCK;
    }
  }
  // cliff tops stand level with the plateau they ring, so the drop is all on the outside
  const raw = elev.slice();
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      if (terr[y * MW + x] !== ROCK) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && plateau[ny * MW + nx]) elev[y * MW + x] = Math.max(elev[y * MW + x], raw[ny * MW + nx]);
        }
    }
  // woods where the tree noise is high; a map whose noise came out flat (mirror-averaged noise is
  // flatter) still gets a fair amount of wood: the threshold drops until there's enough
  const woodable: [number, number][] = [];
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x, u = x / MW, v = y / MH;
      if (dWall && dWall[i] < 3) continue; // canyon floors and passes stay open
      if (!G.oneWood && terr[i] === GRASS && dice(i, 1) < (lean ? 0.5 : P.treeOdds)) woodable.push([i, Math.round(((t1(u, v) + t2s(u, v) * 0.6) / 1.6) * 1e5) / 1e5]);
    }
  let treeCut = lean ? 0.7 : P.trees;
  const minWood = lean || G.oneWood ? 0 : Math.round(MIN_WOOD * (MW * MH) / (96 * 96));
  if (woodable.filter(([, tn]) => tn > treeCut).length < minWood) treeCut = Math.min(treeCut, woodable.map(([, tn]) => tn).sort((a, b) => b - a)[minWood] ?? 0);
  for (const [i, tn] of woodable) if (tn > treeCut) terr[i] = TREE;
  // palms round each oasis
  for (const [cx, cy, r] of oases) eachInDisk(cx, cy, r + 3, (i, x, y) => { if (terr[i] === GRASS && Math.hypot(x - cx, y - cy) > r + 0.6 && hashTile(seed, i) < 0.6) terr[i] = TREE; });
  for (const [cx, cy, r] of forests) eachInDisk(cx, cy, r, (i) => { if (terr[i] === GRASS && dice(i, 2) < 0.85) terr[i] = TREE; });
  const flats: [number, number, number][] = [];
  const clear = (cx: number, cy: number, r: number) => { flats.push([cx, cy, r]); eachInDisk(cx, cy, r, (i) => { terr[i] = GRASS; }); };
  for (const [x, y] of yards) clear(x + 1, y + 1, 9);
  for (const [x, y] of sources) {
    // ore is always on land (Alex: ore in the sea makes no sense): a field the sea would cover is an islet
    clear(x, y, ORE_FIELD_RADIUS + 1);
    eachInDisk(x, y, ORE_FIELD_RADIUS, (i, tx, ty) => {
      const d = Math.hypot(tx - x, ty - y);
      // dense and rich near the rock, thinning toward the edge
      if ((tx !== x || ty !== y) && dice(i, 3) < 0.97 - d * 0.06) ore[i] = Math.round(ORE_TILE_MAX * (0.55 + 0.45 * dice(i, 4)) * (1 - d / (ORE_FIELD_RADIUS + 3)));
    });
  }
  for (const [x, y] of oil) {
    // out at sea on a sea map: an offshore oil field on the water (game/sea_map.ts), not an island
    if (SEA_KINDS.includes(kind) && terr[y * MW + x] === WATER) {
      eachInDisk(x, y, OIL_WELL_RADIUS + 0.5, (i, tx, ty) => { if (terr[i] === WATER) { ore[i] = 0; oilField[i] = Math.round(OIL_TILE_MAX * (1 - Math.hypot(tx - x, ty - y) / (OIL_WELL_RADIUS + 1.5))); } });
      continue;
    }
    clear(x, y, OIL_WELL_RADIUS + 2);
    eachInDisk(x, y, OIL_WELL_RADIUS + 0.5, (i, tx, ty) => {
      ore[i] = 0;
      oilField[i] = Math.round(OIL_TILE_MAX * (1 - Math.hypot(tx - x, ty - y) / (OIL_WELL_RADIUS + 1.5)));
    });
  }
  // a forest: cut trails through the woods to every other base, the middle and each ore field
  if (G.forest) carveTrails(yardTile(yards[0]), [...yards.slice(1).map(yardTile), [GATE_TILE[0] + 1, GATE_TILE[1] + 1], ...sources]);
  shapeHeights(flats);
  // fair: anything still uneven (a field that sits a tile off its mirror, the shared middle) takes its
  // mirror tiles' ground, so every side has exactly the same map
  if (fair) for (let i = 0; i < MW * MH; i++) {
    const c = canon(i);
    if (c === i) continue;
    terr[i] = terr[c]; elev[i] = elev[c]; ore[i] = ore[c]; oilField[i] = oilField[c];
  }
  for (let i = 0; i < MW * MH; i++) treeWood[i] = terr[i] === TREE ? TREE_WOOD : 0;
  // islands are meant to be cut off; elsewhere every base must reach the others on foot (and, on the
  // new shapes, the middle of the map, where the Gate of Hell and the middle ore field are)
  if (G.islands) return !connected(yards[0], yards[1]);
  if (kind === 'islands') return true;
  const home = reachable(yardTile(yards[0]));
  if (!yards.every(([x, y]) => home[(y + 1) * MW + x + 1] === 1)) return false;
  // fair maps: wood within reach of every base
  if (fair && !G.oneWood && !yards.every(([x, y]) => {
    let near = 0;
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) if (terr[(y + dy) * MW + x + dx] === TREE) near++;
    return near > 15;
  })) return false;
  // the sea maps' middles and some ore stand out in the water, for boats
  if ((SEA_SHAPES.includes(kind) && kind !== 'coast') || (kind === 'classic' && !fair)) return true;
  // walls and rings can shut a field in: every ore field must be reachable too
  return home[(GATE_TILE[1] + 1) * MW + GATE_TILE[0] + 1] === 1 && sources.every(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => home[(y + dy) * MW + x + dx] === 1));
}

/** Which desert tree stands on a tile (looks only): date palms by the water, and out in the sand, palms or cacti. */
export function desertKind(x: number, y: number): 'palm' | 'cactus' {
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && (G.terr[ny * MW + nx] === WATER || G.terr[ny * MW + nx] === SHALLOW)) return 'palm';
    }
  return hash(x * 1.31 + 4, y * 0.77 - 2) < 0.55 ? 'cactus' : 'palm';
}

/** A fixed 0..1 dice roll per tile and seed (so oasis palms don't shift the map's other dice). */
const hashTile = (seed: number, i: number): number => mulberry32((seed * 2654435761 + i * 40503) >>> 0)();

/**
 * Desert oases: small pools of water ringed by palms, out in the open sand between the bases, in
 * mirrored sets like the rest of the layout. Returns each pool as [x, y, radius].
 */
function placeOases(seed: number, yards: Tile[], sources: Tile[], oil: Tile[]): [number, number, number][] {
  const rnd = mulberry32((seed * 3571 + 911) >>> 0), out: [number, number, number][] = [];
  const want = G.teams > 2 ? 2 : 3;
  const far = (x: number, y: number) => yards.every(([a, b]) => Math.hypot(a + 1 - x, b + 1 - y) > 16)
    && sources.every(([a, b]) => Math.hypot(a - x, b - y) > 10) && oil.every(([a, b]) => Math.hypot(a - x, b - y) > 8)
    && Math.hypot(x - CX, y - CY) > 8 && out.every(([a, b]) => Math.hypot(a - x, b - y) > 14);
  for (let tries = 0; tries < 200 && out.length < want * images(0, 0).length; tries++) {
    const x = 8 + rnd() * (MW - 16), y = 8 + rnd() * (MH - 16), r = 1.6 + rnd() * 1.2;
    const all = images(x, y);
    if (!all.every(([a, b]) => far(a, b) && G.terr[Math.round(b) * MW + Math.round(a)] === GRASS)) continue;
    for (const [a, b] of all) {
      out.push([a, b, r]);
      eachInDisk(a, b, r, (i, tx, ty) => { G.terr[i] = Math.hypot(tx - a, ty - b) < r - 1 ? WATER : SHALLOW; });
    }
  }
  return out;
}

/**
 * Finish the height map: level the clearings (so bases and fields sit flat), sink lake and river
 * beds below the water, and let the land slope down to meet the shore.
 */
function shapeHeights(flats: [number, number, number][]): void {
  const { terr, elev } = G;
  for (const [cx, cy, r] of flats) {
    const c = elev[Math.min(MH - 1, Math.max(0, Math.round(cy))) * MW + Math.min(MW - 1, Math.max(0, Math.round(cx)))];
    eachInDisk(cx, cy, r + 4, (i, x, y) => { elev[i] += (c - elev[i]) * (1 - smooth(r - 1, r + 4, Math.hypot(x - cx, y - cy))); });
  }
  const dShore = distanceTo((i) => terr[i] === WATER || terr[i] === SHALLOW);
  const dDeep = distanceTo((i) => terr[i] !== WATER);
  for (let i = 0; i < MW * MH; i++) {
    if (terr[i] === WATER) elev[i] = WATER_LEVEL - 0.35 - Math.min(0.6, dDeep[i] * 0.2);
    else if (terr[i] === SHALLOW) elev[i] = WATER_LEVEL - 0.18;
    else {
      // beaches: the land eases down toward the water's edge
      const k = smooth(0.5, 6, dShore[i]);
      elev[i] = (WATER_LEVEL + 0.08) * (1 - k) + Math.max(elev[i], WATER_LEVEL + 0.08) * k;
    }
  }
}
/**
 * Trails through a forest map's woods: the cheapest way from `from` to each target, where a tree costs
 * more than open ground, cleared two tiles wide, in every copy the layout's symmetry makes (so each
 * side gets the same trails). Trees that stand in the way are felled; water and cliffs aren't crossed.
 */
function carveTrails(from: Tile, targets: Tile[]): void {
  const terr = G.terr, n = MW * MH, cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  const start = from[1] * MW + from[0];
  cost[start] = 0;
  // Dijkstra with a binary heap of [cost, tile]
  const heap: [number, number][] = [[0, start]];
  const push = (c: number, i: number) => {
    heap.push([c, i]);
    for (let k = heap.length - 1; k > 0;) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop() as [number, number];
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const l = k * 2 + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [c, i] = pop();
    if (c > cost[i]) continue;
    const x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const ni = ny * MW + nx, t = terr[ni];
      if (t !== TREE && !walkable(t)) continue;
      const nc = c + (t === TREE ? 6 : 1);
      if (nc < cost[ni]) { cost[ni] = nc; prev[ni] = i; push(nc, ni); }
    }
  }
  const fell = (x: number, y: number) => {
    for (const [ix, iy] of images(x, y)) for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]]) {
      const tx = ix + ox, ty = iy + oy;
      if (tx >= 0 && ty >= 0 && tx < MW && ty < MH && terr[ty * MW + tx] === TREE) terr[ty * MW + tx] = GRASS;
    }
  };
  for (const [tx, ty] of targets) {
    // the nearest reachable tile next to the target (an ore field's middle may be ore, not open ground)
    let best = -1;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const i = (ty + dy) * MW + tx + dx;
      if (tx + dx >= 0 && ty + dy >= 0 && tx + dx < MW && ty + dy < MH && cost[i] < (best < 0 ? Infinity : cost[best])) best = i;
    }
    for (let i = best; i >= 0 && i !== start; i = prev[i]) fell(i % MW, (i / MW) | 0);
  }
}

/**
 * Fair places for spots that mirror each other (Aether deposits, lairs; Alex 2026-11-30: "Balance each
 * map out so there are no advantages"): each site goes to the nearest tile that `ok` allows, and a site
 * that is the mirror image of one already placed takes the mirror image of that place, when it's allowed.
 */
export function fairPlaces(sites: Tile[], ok: (x: number, y: number) => boolean): (Tile | null)[] {
  const done: { site: Tile; at: Tile }[] = [];
  return sites.map(([sx, sy]) => {
    for (const p of done) {
      const ims = images(p.site[0], p.site[1]), ats = images(p.at[0], p.at[1]);
      const k = ims.findIndex(([ix, iy]) => Math.abs(ix - sx) <= 1 && Math.abs(iy - sy) <= 1);
      if (k > 0 && ok(ats[k][0], ats[k][1])) return ats[k];
    }
    let best: Tile | null = null, bd = 1e9;
    for (let y = 1; y < MH - 1; y++)
      for (let x = 1; x < MW - 1; x++) {
        const d = Math.hypot(x - sx, y - sy);
        if (d < bd && ok(x, y)) { bd = d; best = [x, y]; }
      }
    if (best) done.push({ site: [sx, sy], at: best });
    return best;
  });
}

/** Tiles reachable on foot from a tile. */
function reachable(from: Tile): Uint8Array {
  const seen = new Uint8Array(MW * MH), start = from[1] * MW + from[0], q = [start];
  seen[start] = 1;
  while (q.length) {
    const i = q.pop() as number, x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const ni = ny * MW + nx;
      if (seen[ni] || !walkable(G.terr[ni])) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  return seen;
}

const yardTile = (t: Tile): Tile => [t[0] + 1, t[1] + 1];

function connected(a: Tile, b: Tile): boolean {
  return reachable(yardTile(a))[(b[1] + 1) * MW + b[0] + 1] === 1;
}

/** Some seeds get one or two portal pairs. Uses its own random stream so terrain stays the same per seed. */
function placePortals(seed: number): void {
  G.portals = [];
  G.warp.fill(-1);
  const rnd = mulberry32((seed * 7919 + 104729) >>> 0), { yards, portals } = mapLayout();
  // a campaign sea mission: only ships cross (Alex: "Shipwrights should not have a portal")
  if (G.cutOff || rnd() >= PORTAL_CHANCE || !portals.length) return;
  const order = portals.map((p) => ({ p, k: rnd() })).sort((a, b) => a.k - b.k).map((o) => o.p);
  const want = rnd() < PORTAL_DOUBLE_CHANCE ? 2 : 1;
  for (const [a, b] of order) {
    if (G.portals.length >= want) break;
    // clear a little plaza round each gate, then make sure both sides can walk to it
    const layers = [G.terr, G.ore, G.oilField, G.treeWood, G.elev], saved = layers.map((l) => l.slice());
    for (const [x, y] of [a, b]) eachInDisk(x, y, PORTAL_CLEAR, (i) => { G.terr[i] = GRASS; G.ore[i] = 0; G.oilField[i] = 0; G.treeWood[i] = 0; G.elev[i] = Math.max(G.elev[i], WATER_LEVEL + 0.08); });
    const home = reachable(yardTile(yards[0]));
    if (!home[a[1] * MW + a[0]] || !home[b[1] * MW + b[0]]) { layers.forEach((l, k) => l.set(saved[k] as never)); continue; }
    G.portals.push({ a: [a[0], a[1]], b: [b[0], b[1]] });
    G.warp[a[1] * MW + a[0]] = b[1] * MW + b[0];
    G.warp[b[1] * MW + b[0]] = a[1] * MW + a[0];
  }
}

/** Is a tile within `r` tiles (square) of a gate? A map portal's stone ring is wider, so it keeps one more tile clear. */
export function nearPortal(tx: number, ty: number, r = 1): boolean {
  const near = (gates: { a: Tile; b: Tile }[], d: number) => gates.some((p) => [p.a, p.b].some(([x, y]) => Math.abs(x - tx) <= d && Math.abs(y - ty) <= d));
  return near(G.portals, r + 1) || near(G.waygates, r);
}

/** Is this tile one of the map's portal gates (not a player's Waygate)? */
export const isMapPortal = (tx: number, ty: number): boolean => G.portals.some((p) => [p.a, p.b].some(([x, y]) => x === tx && y === ty));

/** Generate a playable map, trying following seeds until the bases connect. Returns the seed used. */
/** The current map's layout: a campaign mission's own, or the standard one for the player count and map size. */
export const mapLayout = (): MapLayout => G.layout ?? layoutFor(G.teams, G.small, G.map);

export function generateMap(seed: number): number {
  K = MW / 64; CX = (MW - 1) / 2; CY = (MH - 1) / 2;
  let s = seed;
  for (let tries = 0; tries < 80 && !genMap(s); tries++) s++;
  placePortals(s);
  G.seed = s;
  return s;
}

/** Bumped whenever the blocked grids are rebuilt from the terrain, so caches drawn from it know to redo. */
export let terrVer = 0;

export function rebuildBlk(): void {
  terrVer++;
  const land = LAND_BLK, sea = SEA_BLK;
  for (let i = 0; i < MW * MH; i++) { land[i] = walkable(G.terr[i]) ? 0 : 1; sea[i] = floatable(G.terr[i]) ? 0 : 1; }
  // the Gate of Hell in the middle (data/hell.ts)
  if (G.hell?.gate) for (let y = GATE_TILE[1]; y < GATE_TILE[1] + GATE_SIZE; y++) for (let x = GATE_TILE[0]; x < GATE_TILE[0] + GATE_SIZE; x++) land[y * MW + x] = 1;
  for (const e of G.ents) if (!e.dead && e.w) setBlk(e, true);
}

/** Mark a footprint blocked (or open again) on both the land grid and the ships' sea grid. */
export function setBlk(e: { tx: number; ty: number; w: number; h: number }, on: boolean): void {
  for (let y = e.ty; y < e.ty + e.h; y++)
    for (let x = e.tx; x < e.tx + e.w; x++) {
      const i = y * MW + x;
      LAND_BLK[i] = on || !walkable(G.terr[i]) ? 1 : 0;
      SEA_BLK[i] = on || !floatable(G.terr[i]) ? 1 : 0;
    }
}
