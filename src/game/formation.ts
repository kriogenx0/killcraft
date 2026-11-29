// Marching in formation (Alex, 2026-11-28: "units should attempt to stay in formation once they are
// in it"; "formations have issues with narrow areas"). The block moves as one along a single route:
// a centre point walks the route from where the group stands to the goal at the group's pace, and
// every unit heads for its own place in the block around that point, turned the way the route runs.
// Each unit walks straight at its place, at full speed when it's out of place (so it hurries back),
// and waits once there for the block to move on. The centre holds while too many lag behind, so the
// block doesn't string out. Where the route runs through a gap too narrow for the block's width
// (between cliffs, woods, walls), places that would be on blocked ground pull in toward the route
// and drop back behind it, so the block files through and spreads out again beyond. A unit far from
// its place, or with no straight way to it, finds its own path there. Once the centre reaches the
// goal, everyone walks to their spot in the final block (order.ts formationSlots).
import { G, blkAt, isAir, tileOf, unitDef, type Ent } from './state.ts';
import { MW, MH, TS, walkable } from './const.ts';
import { findPath, los, nearestFree, pathFor } from './path.ts';

interface Place { back: number; lat: number }
interface Form {
  /** the route: points (px) from the group's middle to the goal, and the distance along it to each */
  pts: [number, number][];
  cum: number[];
  /** how far along the route the centre is (px), when it was last moved, and its pace (px/s) */
  s: number;
  t: number;
  pace: number;
  /** each member's place: tiles behind the centre, and to its right */
  at: Map<number, Place>;
}

const forms = new Map<number, Form>();

/** A unit counts as in its place within this many tiles. */
const IN_PLACE = 1.2;
/** Further than this (tiles) from its place, or with no straight way there, a unit paths there itself. */
const ASTRAY = 3;
/** The centre waits while more than this share of the block is out of place. */
const LAGGING = 0.4;
/** ...and creeps on at this share of the pace meanwhile, so a block filing through a gap keeps going. */
const CREEP = 0.5;
/** The block moves at this share of its slowest member's speed, so even the slowest can catch up its place. */
const MARCH = 0.9;

/** Start a formation march: the route from the group's middle to (gx, gy), and each unit's place. */
export function startForm(fid: number, us: Ent[], slots: [number, number][], gx: number, gy: number, pace: number, heading: number): void {
  const ground = us.filter((u) => !isAir(u));
  if (ground.length < 2) return;
  const cx = ground.reduce((s, u) => s + u.x, 0) / ground.length, cy = ground.reduce((s, u) => s + u.y, 0) / ground.length;
  let sx = tileOf(cx), sy = tileOf(cy);
  if (G.blk[sy * MW + sx] || !walkable(G.terr[sy * MW + sx])) { const f = nearestFree(sx, sy); if (!f) return; [sx, sy] = f; }
  // the route ends in the middle of the spots (the goal itself may be off the edge, or blocked)
  const mx = slots.reduce((s, t) => s + t[0], 0) / slots.length, my = slots.reduce((s, t) => s + t[1], 0) / slots.length;
  let ex = Math.round(mx), ey = Math.round(my);
  if (G.blk[ey * MW + ex] || !walkable(G.terr[ey * MW + ex])) [ex, ey] = [gx, gy];
  const route = findPath(sx, sy, ex, ey, us[0].team);
  if (route.length < 3) return; // nearly there: just walk to the spots
  const pts: [number, number][] = [[cx, cy], ...route.map(([x, y]) => [(x + 0.5) * TS, (y + 0.5) * TS] as [number, number])];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  // places in the block, from the spots at the goal, in the frame they were laid out in (facing `heading`)
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const at = new Map<number, Place>();
  us.forEach((u, i) => {
    if (isAir(u)) return;
    const ox = slots[i][0] - mx, oy = slots[i][1] - my;
    at.set(u.id, { back: -(ox * fx + oy * fy), lat: ox * -fy + oy * fx });
  });
  forms.set(fid, { pts, cum, s: 0, t: G.gameT, pace: pace * MARCH * TS, at });
}

/** The way the route runs at point i (unit vector). */
function dirAt(pts: [number, number][], i: number): [number, number] {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, Math.max(1, i))];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

/** The point `d` px along the route (before its start: back along the first leg), and the way it runs there. */
function along(f: Form, d: number): { x: number; y: number; dx: number; dy: number } {
  let i = 1;
  while (i < f.cum.length - 1 && f.cum[i] < d) i++;
  const [dx, dy] = dirAt(f.pts, i), a = f.pts[i - 1], k = d - f.cum[i - 1];
  return { x: a[0] + dx * k, y: a[1] + dy * k, dx, dy };
}

const open = (x: number, y: number): boolean => {
  const tx = tileOf(x), ty = tileOf(y);
  return tx >= 0 && ty >= 0 && tx < MW && ty < MH && !blkAt(x, y) && walkable(G.terr[ty * MW + tx]);
};

/** Where a unit's place in the block is now (px): pulled in toward the route, and back along it, where the block won't fit. */
function placeOf(f: Form, p: Place): [number, number] {
  for (const k of [1, 0.5, 0]) {
    // squeezed in from the side: drop back behind the route instead, a file rather than a row
    const back = p.back + (1 - k) * (Math.abs(p.lat) + (p.lat < 0 ? 0.5 : 0));
    const c = along(f, f.s - back * TS), x = c.x - c.dy * p.lat * k * TS, y = c.y + c.dx * p.lat * k * TS;
    if (k === 0 || (open(x, y) && los(c.x, c.y, x, y, 2))) return [x, y];
  }
  return [f.pts[0][0], f.pts[0][1]];
}

/** Members still marching: alive, and on this formation's move order (not off fighting something). */
const marching = (fid: number) => G.ents.filter((e) => !e.dead && e.order?.t === 'move' && e.order.fid === fid && !e.order.sub);

/** Move the centre on: at the pace, unless too much of the block is out of place. */
function advance(fid: number, f: Form): void {
  const dt = G.gameT - f.t;
  f.t = G.gameT;
  if (dt <= 0) return;
  const us = marching(fid).filter((u) => f.at.has(u.id));
  if (!us.length) { forms.delete(fid); return; }
  const out = us.filter((u) => { const [x, y] = placeOf(f, f.at.get(u.id) as Place); return Math.hypot(x - u.x, y - u.y) > IN_PLACE * TS; }).length;
  f.s = Math.min(f.s + f.pace * dt * (out <= us.length * LAGGING ? 1 : CREEP), f.cum[f.cum.length - 1]);
}

const pathedAt = new WeakMap<Ent, number>();
const released = new WeakSet<Ent>();

/**
 * Walk a unit marching in formation: towards its place in the block (`step` px this tick at full
 * speed, `steer` turning and moving it). Returns null when the unit isn't marching in a formation
 * block (or the block has reached the goal): it then follows its own path as usual.
 */
export function formStep(u: Ent, dt: number, step: number, steer: (tx: number, ty: number, max: number) => void): boolean | null {
  const o = u.order;
  if (o?.t !== 'move' || o.fid == null || o.sub || isAir(u)) return null;
  const f = forms.get(o.fid), p = f?.at.get(u.id);
  if (!f || !p) return null;
  if (f.t !== G.gameT) advance(o.fid, f);
  if (!forms.has(o.fid)) return null;
  // the centre is at the goal: on to its spot in the final block
  if (f.s >= f.cum[f.cum.length - 1]) {
    if (!released.has(u)) { released.add(u); u.goal = [o.gx, o.gy]; u.path = pathFor(u, o.gx, o.gy); }
    return null;
  }
  const [x, y] = placeOf(f, p), d = Math.hypot(x - u.x, y - u.y);
  if (d > ASTRAY * TS || !los(u.x, u.y, x, y, 4)) {
    // well off: its own way there, worked out again now and then as the place moves
    if (!u.path?.length || G.gameT - (pathedAt.get(u) ?? -9) > 1) { u.path = pathFor(u, tileOf(x), tileOf(y)); pathedAt.set(u, G.gameT); }
    return u.path.length ? null : false;
  }
  u.path = [[tileOf(x), tileOf(y)]];
  if (d > 2) steer(x, y, Math.min(step, d));
  else {
    // in its place, waiting for the block to move on: face the way the block is going
    u.moving = false;
    const c = along(f, f.s - p.back * TS);
    u.face = turnTo(u.face, Math.atan2(c.dy, c.dx), unitDef(u).turn * dt);
  }
  return false;
}

/** Turn heading `a` toward `b` by at most `max` radians. */
function turnTo(a: number, b: number, max: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= max ? b : a + Math.sign(d) * max;
}

/** Is this unit marching in a formation block right now (its pace is the block's, not its own)? */
export const inForm = (u: Ent): boolean => {
  const o = u.order;
  return o?.t === 'move' && o.fid != null && !o.sub && !!forms.get(o.fid)?.at.has(u.id) && !released.has(u);
};
