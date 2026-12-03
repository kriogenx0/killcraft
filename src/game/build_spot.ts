import { G, blkAt, type Ent } from './state.ts';
import { TS } from './const.ts';
import { clamp } from '../util/math.ts';
import { steer, stepOf } from './move.ts';
import { speedOf } from './upgrade.ts';

/**
 * Workers building or repairing a building walk right up to its walls to hammer (Alex, 2026-12-03:
 * "workers should be closer to building when building"), each to its own spot round the footprint
 * so a crew spreads out instead of bunching up.
 */

/** How far (px) out from the footprint's edge a Worker stands to hammer: its body just clear of the wall. */
const HUG = 9;
/** Least gap (px, along the edge) between two Workers' spots. */
const SPACING = 18;
/** How long (s) over the walk a Worker may take getting to its spot before it settles for where it is. */
const SHUFFLE = 2;
/** Furthest apart (px, along the edge) a crew spreads out. */
const SPREAD = 2.5 * TS;
/** How far on round the ring (px) a Worker aims while it walks round to its spot. */
const AHEAD = 14;
/** How far (px) a Worker can be shoved off its spot before it steps back. */
const DRIFT = 7;

interface Spot { order: unknown; tgt: number; p: number; x: number; y: number; until: number; set: boolean; back: number }
const spots = new WeakMap<Ent, Spot>();

/** The footprint grown by HUG on every side: [left, top, width, height] in px. */
function ring(t: Ent): [number, number, number, number] {
  return [t.tx * TS - HUG, t.ty * TS - HUG, t.w * TS + HUG * 2, t.h * TS + HUG * 2];
}

/** The point `p` px round the ring (clockwise from the top-left corner). */
function at(t: Ent, p: number): [number, number] {
  const [l, tp, w, h] = ring(t), per = 2 * (w + h);
  p = ((p % per) + per) % per;
  if (p < w) return [l + p, tp];
  if (p < w + h) return [l + w, tp + (p - w)];
  if (p < 2 * w + h) return [l + w - (p - w - h), tp + h];
  return [l, tp + h - (p - 2 * w - h)];
}

/** How far round the ring the point on it closest to (x, y) is. */
function along(t: Ent, x: number, y: number): number {
  const [l, tp, w, h] = ring(t);
  const cx = clamp(x, l, l + w), cy = clamp(y, tp, tp + h);
  // distance to each side; the nearest one is where it lands
  const d = [cy - tp, l + w - cx, tp + h - cy, cx - l];
  const side = d.indexOf(Math.min(...d));
  if (side === 0) return cx - l;
  if (side === 1) return w + (cy - tp);
  if (side === 2) return w + h + (l + w - cx);
  return 2 * w + h + (tp + h - cy);
}

/** The other Workers' spots at this building, round the ring. */
function taken(u: Ent, t: Ent): number[] {
  const out: number[] = [];
  for (const e of G.ents) {
    if (e === u || e.dead || e.kind !== 'unit' || e.team !== u.team) continue;
    const s = spots.get(e);
    if (s?.tgt === t.id && e.order?.t === 'heal' && e.order.tgt === t.id) out.push(s.p);
  }
  return out;
}

/** Is a point on the ring out past a corner of the footprint (diagonally off it, further from the walls)? */
function offCorner(t: Ent, x: number, y: number): boolean {
  const l = t.tx * TS, tp = t.ty * TS;
  return (x < l || x > l + t.w * TS) && (y < tp || y > tp + t.h * TS);
}

/** Round the ring from a to b the short way: signed px. */
function round(per: number, a: number, b: number): number {
  const d = (((b - a) % per) + per) % per;
  return d > per / 2 ? d - per : d;
}

/**
 * Pick a spot on the ring as near round it as can be to where the Worker came up, but well clear of
 * the rest of the crew: the more there are, the closer they may stand (never nearer than SPACING),
 * so a crew ends up spread round the walls rather than in a queue along one side.
 */
function pick(u: Ent, t: Ent): Spot {
  const [, , w, h] = ring(t), per = 2 * (w + h), p0 = along(t, u.x, u.y), others = taken(u, t);
  const want = Math.min(per / (others.length + 1), SPREAD);
  const free = (p: number, gap: number): boolean => {
    const [x, y] = at(t, p);
    return !offCorner(t, x, y) && !blkAt(x, y) && others.every((o) => Math.abs(round(per, o, p)) >= gap);
  };
  for (const gap of want > SPACING ? [want, SPACING] : [SPACING]) {
    for (let k = 0; k <= per / 2; k += 4) {
      for (const p of k ? [p0 + k, p0 - k] : [p0]) {
        if (!free(p, gap)) continue;
        const [x, y] = at(t, p), walk = Math.abs(round(per, p0, p)) + Math.hypot(x - u.x, y - u.y);
        return { order: u.order, tgt: t.id, p: ((p % per) + per) % per, x, y, until: G.gameT + SHUFFLE + walk / (speedOf(u) * TS), set: false, back: 0 };
      }
    }
  }
  // nowhere free (a ring of walls, or a big crowd): hammer from where it is
  return { order: u.order, tgt: t.id, p: p0, x: u.x, y: u.y, until: G.gameT, set: true, back: 0 };
}

/**
 * A Worker in reach of a building it builds or repairs steps up to its own spot against the walls.
 * Returns true once it's there (or gave up getting closer) and can hammer.
 */
export function hugSite(u: Ent, t: Ent, dt: number): boolean {
  let s = spots.get(u);
  // each new order to it picks a fresh spot (it may have wandered off since)
  if (!s || s.tgt !== t.id || s.order !== u.order) { s = pick(u, t); spots.set(u, s); }
  if (s.set) {
    // shoved off it (by a crew-mate walking round past it): step back, a few times at most
    if (s.back >= 3 || Math.hypot(s.x - u.x, s.y - u.y) < DRIFT) return true;
    s.back++; s.set = false; s.until = G.gameT + SHUFFLE;
  }
  if (G.gameT >= s.until || Math.hypot(s.x - u.x, s.y - u.y) < 1.5) { s.set = true; return true; }
  // walk round the walls (not into them) to a spot on another side: aim a little way on along the ring
  const [, , w, h] = ring(t), per = 2 * (w + h), q = along(t, u.x, u.y), left = round(per, q, s.p);
  const [ax, ay] = Math.abs(left) > AHEAD ? at(t, q + Math.sign(left) * AHEAD) : [s.x, s.y];
  const r = steer(u, ax, ay, stepOf(u, dt), dt, false);
  if (r === 'arrived' && (ax !== s.x || ay !== s.y)) return false;
  if (r === 'moving') return false;
  s.set = true; // there, or a wall in the way: hammer from here
  return true;
}
