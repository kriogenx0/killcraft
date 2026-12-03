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
import { G, blkAt, hostile, isAir, tileOf, unitDef, valid, type Ent, type Tile } from './state.ts';
import { canAttack } from './combat.ts';
import { MW, MH, TS, walkable } from './const.ts';
import { findPath, los, nearestFree, pathFor } from './path.ts';
import { BODY_GAP, bodyRadius } from './move.ts';

interface Place { back: number; lat: number }
interface Form {
  /** the route: points (px) from the group's middle to the goal, and the distance along it to each */
  pts: [number, number][];
  cum: number[];
  /** where the route goes through a waygate: jump[i] when pts[i - 1] -> pts[i] is a warp, not a walk */
  jump: boolean[];
  /** how far along the route the centre is (px), when it was last moved, and its pace (px/s) */
  s: number;
  t: number;
  pace: number;
  /** each member's place: tiles behind the centre, and to its right */
  at: Map<number, Place>;
  /** the block's rows front to back (by how far behind the centre), whether vehicles need a tile clear after it, and its half-width (tiles) */
  rows: { back: number; ids: number[]; hull: boolean }[];
  half: number;
  /** when the march began, and whether the block has formed up yet (it hardly moves off till then) */
  t0: number;
  formed: boolean;
  /** everyone's place this tick, and the tick it was worked out */
  lay?: Map<number, Spot>;
  layT: number;
  /** how far (px) the block draws up beyond its spots at the goal, so nobody there walks back to theirs */
  shift?: number;
  /** the way the block faces at the goal */
  hx: number;
  hy: number;
  /** some of it was fighting last tick (it forms up afresh once that's over) */
  fought?: boolean;
  /** set by layout when the block had to file (a row split for narrow ground, or the tail held) */
  narrowed?: boolean;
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
/**
 * Forming up (Alex, 2026-11-30: "units still don't hurry to formation position"): when the order is
 * given the centre barely moves (FORM_CREEP of the pace) until all but FORMED of the block are in
 * place, or FORM_MAX seconds pass, so everyone runs straight to their place in a block that's
 * standing still and the march sets off in shape, instead of chasing places that walk away from them.
 */
const FORMED = 0.15, FORM_CREEP = 0.15, FORM_MAX = 4;
/** The most (tiles) a block draws up beyond its spots at the goal, so nobody walks back to theirs. */
const SHIFT_MAX = 4;
/** How near (tiles) an enemy the block is fighting must be for the rest of it on Attack & Pursue to join in. */
const JOIN = 10;
/** Enemies this near (tiles) one the block is fighting count as part of that fight; each already taken on puts the next joiner off it by SPREAD tiles. */
const NEAR_FIGHT = 4, SPREAD = 1.5;
/** The furthest (tiles) the block moves on to form up again after a fight. */
const REFORM_MAX = 6;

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
  // a group split by a wall, a cliff or a river (some through a gap, some still the far side of it)
  // isn't one block yet: each walks its own way to its spot and the block forms up there, rather
  // than all trailing back round to where the group's middle happens to be (Alex, 2026-11-30)
  const walk = (t: Tile[]) => t.reduce((d, p, i) => d + (i ? Math.hypot(p[0] - t[i - 1][0], p[1] - t[i - 1][1]) : 0), 0);
  for (const u of ground) {
    const ux = tileOf(u.x), uy = tileOf(u.y), straight = Math.hypot(ux - sx, uy - sy);
    if (straight > 2 && walk(findPath(ux, uy, sx, sy, u.team)) > straight * 1.6 + 4) return;
  }
  // (from the group's middle, or the nearest open tile to it when that's in water or rock)
  const mid: [number, number] = G.blk[tileOf(cy) * MW + tileOf(cx)] || !walkable(G.terr[tileOf(cy) * MW + tileOf(cx)]) ? [(sx + 0.5) * TS, (sy + 0.5) * TS] : [cx, cy];
  const pts: [number, number][] = [mid, ...route.map(([x, y]) => [(x + 0.5) * TS, (y + 0.5) * TS] as [number, number])];
  // a step of more than a tile is a waygate: the block goes through it, not straight across the map
  const cum = [0], jump = [false];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    jump.push(i > 1 && l > 1.5 * TS);
    cum.push(cum[i - 1] + (jump[i] ? 0 : l));
  }
  if (jump[jump.length - 1]) return; // it ends coming out of a waygate: just walk to the spots
  // places in the block, from the spots at the goal, in the frame they were laid out in (facing `heading`)
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const at = new Map<number, Place>();
  us.forEach((u, i) => {
    if (isAir(u)) return;
    const ox = slots[i][0] - mx, oy = slots[i][1] - my;
    at.set(u.id, { back: -(ox * fx + oy * fy), lat: ox * -fy + oy * fx });
  });
  const rows = new Map<number, { back: number; ids: number[]; hull: boolean }>();
  for (const u of ground) {
    const p = at.get(u.id) as Place, k = Math.round(p.back * 4);
    const r = rows.get(k) ?? { back: p.back, ids: [], hull: false };
    r.ids.push(u.id);
    r.hull ||= unitDef(u).cls === 'vehicle';
    rows.set(k, r);
  }
  roomFor(ground, at, [...rows.values()]);
  const half = Math.ceil(Math.max(1, ...[...at.values()].map((p) => Math.abs(p.lat))));
  // the block forms up where nobody has to turn back for their place (Alex, 2026-11-30: "units go
  // too far back when in formation"): it starts on along the route far enough that the place of
  // whoever is furthest ahead of theirs is level with them, so the rest hurry forward to theirs.
  // (Never more than the block's depth on, nor past the goal.)
  const lx = pts[1][0] - pts[0][0], ly = pts[1][1] - pts[0][1], ll = Math.hypot(lx, ly) || 1;
  let s0 = 0;
  for (const u of ground) s0 = Math.max(s0, ((u.x - pts[0][0]) * lx + (u.y - pts[0][1]) * ly) / ll + (at.get(u.id) as Place).back * TS);
  s0 = Math.min(s0, cum[cum.length - 1] * 0.5, jump.findIndex((j) => j) > 0 ? cum[jump.findIndex((j) => j)] : Infinity);
  forms.set(fid, { pts, cum, jump, s: s0, t: G.gameT, pace: pace * MARCH * TS, at, rows: [...rows.values()].sort((a, b) => a.back - b.back), half, t0: G.gameT, formed: false, layT: -1, hx: fx, hy: fy });
  // starting in narrow ground (strung out through a gap, a canyon, a bridge): there's no room to
  // draw up here, so it doesn't wait to form up: it files on in order and draws up beyond
  const f = forms.get(fid) as Form;
  layout(f, ground);
  if (f.narrowed) f.formed = true;
}

/**
 * Room in the block for everyone's body (Alex, 2026-12-03: "still having issues with units walking
 * into each other"). Places come from tile spots a tile apart, but a Cyclops, a Minotaur or a tank
 * is wider than that: side by side they stood in each other's places and shoved each other the
 * whole march. Each row is spread out so neighbours are at least their bodies apart (kept centred
 * where it was), and each row stands far enough behind the one in front for the biggest in both.
 */
function roomFor(us: Ent[], at: Map<number, Place>, rows: { back: number; ids: number[] }[]): void {
  const body = new Map(us.map((u) => [u.id, bodyRadius(u)]));
  const r = (id: number) => body.get(id) ?? 0;
  const gap = (a: number, b: number) => (a + b + BODY_GAP) / TS;
  for (const row of rows) {
    const ids = [...row.ids].sort((a, b) => lat(a) - lat(b));
    function lat(id: number) { return (at.get(id) as Place).lat; }
    const was = ids.map(lat), now = [...was];
    for (let k = 1; k < ids.length; k++) now[k] = Math.max(now[k], now[k - 1] + gap(r(ids[k - 1]), r(ids[k])));
    const shift = (was.reduce((s, v) => s + v, 0) - now.reduce((s, v) => s + v, 0)) / ids.length;
    ids.forEach((id, k) => { (at.get(id) as Place).lat = now[k] + shift; });
  }
  const sorted = [...rows].sort((a, b) => a.back - b.back);
  let push = 0;
  sorted.forEach((row, i) => {
    row.back += push;
    if (i + 1 >= sorted.length) return;
    const next = sorted[i + 1], need = gap(Math.max(...row.ids.map(r)), Math.max(...next.ids.map(r)));
    push += Math.max(0, row.back + need - (next.back + push));
  });
  for (const row of rows) for (const id of row.ids) (at.get(id) as Place).back = row.back;
}

/**
 * The point `d` px along the route (before its start: back along the first leg; past its end: on
 * along the last), the way it runs there, and which leg it's on (legs are split by waygates).
 */
function along(f: Form, d: number): { x: number; y: number; dx: number; dy: number; leg: number } {
  let i = 1, leg = 0;
  while (i < f.cum.length - 1 && (f.cum[i] < d || f.jump[i])) { i++; if (f.jump[i]) leg++; }
  const a = f.pts[i - 1], b = f.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, k = d - f.cum[i - 1];
  return { x: a[0] + dx * k, y: a[1] + dy * k, dx, dy, leg };
}

/** Which leg of the route a unit is on: it moves on to the next one when it comes out of that waygate. */
const legOf = new WeakMap<Ent, { f: Form; leg: number }>();
function unitLeg(f: Form, u: Ent): number {
  // (counted afresh for each march: a gate gone through on an earlier one doesn't count)
  const was = legOf.get(u);
  let leg = was?.f === f ? was.leg : 0;
  for (let i = 1, k = 0; i < f.pts.length; i++) {
    if (!f.jump[i]) continue;
    k++;
    if (k > leg && Math.hypot(u.x - f.pts[i][0], u.y - f.pts[i][1]) < 1.5 * TS) leg = k;
  }
  legOf.set(u, { f, leg });
  return leg;
}

const open = (x: number, y: number): boolean => {
  const tx = tileOf(x), ty = tileOf(y);
  return tx >= 0 && ty >= 0 && tx < MW && ty < MH && !blkAt(x, y) && walkable(G.terr[ty * MW + tx]);
};

/**
 * Where everyone's place in the block is right now (px), laid out row by row from the front back.
 * A row stands where it belongs when there's room for it there; where the ground is too narrow
 * (a bridge, a canyon, a gap between woods or buildings) it splits into shorter rows that fill
 * the width there is, middle first, one behind the other, and every row behind it drops back to
 * make room. So in a narrow passage the block files through in order, front ranks first, nobody
 * shares a place, and it spreads back out as soon as the ground opens up again. A place that falls
 * on blocked ground (the tail of a long file behind where the march began) is a hold: the unit
 * waits where it is.
 */
interface Spot { x: number; y: number; hold: boolean; dx: number; dy: number; leg: number }
function layout(f: Form, members: Ent[]): Map<number, Spot> {
  const out = new Map<number, Spot>(), here = new Set(members.map((u) => u.id));
  let b = 0, prev: number | null = null;
  for (const row of f.rows) {
    const ids = row.ids.filter((id) => here.has(id));
    b = prev == null ? row.back : b + Math.max(1, row.back - prev);
    prev = row.back;
    if (!ids.length) continue;
    // nearest the middle first: they go through a gap first, the outer ones follow
    const q = ids.sort((i, j) => Math.abs(lat(f, i)) - Math.abs(lat(f, j)) || lat(f, i) - lat(f, j));
    for (let first = true; q.length; first = false) {
      if (!first) b += row.hull ? 2 : 1;
      const c = along(f, f.s - b * TS), nx = -c.dy, ny = c.dx;
      const at = (l: number): [number, number] => [c.x + nx * l * TS, c.y + ny * l * TS];
      // a tile further on too: a row about to go into a gap lines up behind it, not along the cliff face
      const on = along(f, f.s - (b - 1) * TS);
      const fits = (l: number) => {
        const [x, y] = at(l), ax = on.x - on.dy * l * TS, ay = on.y + on.dx * l * TS;
        return open(x, y) && los(c.x, c.y, x, y, 2) && (!open(on.x, on.y) || (open(ax, ay) && los(on.x, on.y, ax, ay, 2)));
      };
      const spot = (x: number, y: number, hold = false): Spot => ({ x, y, hold, dx: c.dx, dy: c.dy, leg: c.leg });
      if (!open(c.x, c.y)) { f.narrowed = true; for (const id of q.splice(0)) out.set(id, spot(c.x, c.y, true)); break; }
      // the whole (rest of the) row fits as it stands
      if (q.every((id) => fits(lat(f, id)))) { for (const id of q.splice(0)) { const [x, y] = at(lat(f, id)); out.set(id, spot(x, y)); } break; }
      // too narrow: as many as there's room for, side by side across the gap, the rest a row back
      f.narrowed = true;
      let lo = 0, hi = 0;
      while (lo > -f.half && fits(lo - 1)) lo--;
      while (hi < f.half && fits(hi + 1)) hi++;
      const take = q.splice(0, hi - lo + 1).sort((i, j) => lat(f, i) - lat(f, j));
      // a short last row keeps to its own side of the gap
      const mean = take.reduce((s, id) => s + lat(f, id), 0) / take.length;
      const start = Math.max(lo, Math.min(hi - take.length + 1, Math.round(mean - (take.length - 1) / 2)));
      take.forEach((id, k) => { const [x, y] = at(start + k); out.set(id, spot(x, y)); });
    }
  }
  return out;
}

const lat = (f: Form, id: number): number => (f.at.get(id) as Place).lat;

/** Everyone's place this tick, worked out once a tick for the whole block. */
function spots(fid: number, f: Form): Map<number, Spot> {
  if (f.layT !== G.gameT || !f.lay) { f.lay = layout(f, marching(fid).filter((u) => f.at.has(u.id))); f.layT = G.gameT; }
  return f.lay;
}

/** Is this unit in its place, or ahead of it with the place coming its way (so it should just wait)? */
function settled(f: Form, u: Ent, p: Spot): boolean {
  // the tail waiting its turn where the march began; not one left on the far side of a gate or a river
  if (p.hold) return unitLeg(f, u) === p.leg && Math.hypot(p.x - u.x, p.y - u.y) < ASTRAY * TS;
  if (unitLeg(f, u) !== p.leg) return false;
  const d = Math.hypot(p.x - u.x, p.y - u.y);
  if (d <= IN_PLACE * TS) return true;
  // standing further along the route than its place, and not off to one side of it: let the place
  // come to it. Never back to it (Alex, 2026-12-01: "the most awkward part of formations is units
  // moving away from target destination")
  const ahead = (u.x - p.x) * p.dx + (u.y - p.y) * p.dy, side = Math.abs((u.x - p.x) * -p.dy + (u.y - p.y) * p.dx);
  return ahead > 0 && side <= IN_PLACE * TS;
}

/** Members still marching: alive, and on this formation's move order (not off fighting something). */
const marching = (fid: number) => G.ents.filter((e) => !e.dead && e.order?.t === 'move' && e.order.fid === fid && !e.order.sub);

/** Move the centre on: at the pace, unless too much of the block is out of place. */
/** Members stopped to fight something on the way (Attack & Pursue): not a Medic seeing to someone. */
const fightingIn = (fid: number, f: Form): boolean => G.ents.some((e) => !e.dead && e.order?.t === 'move' && e.order.fid === fid && !!e.order.sub && f.at.has(e.id) && !!unitDef(e).weapon);

/** Is this unit's formation block halted while some of it fights? (its Medics go to the wounded meanwhile) */
export function blockFighting(u: Ent): boolean {
  const o = u.order;
  if (o?.t !== 'move' || o.fid == null) return false;
  const f = forms.get(o.fid);
  return !!f && f.at.has(u.id) && released.get(u) !== o.fid && fightingIn(o.fid, f);
}

function advance(fid: number, f: Form): void {
  const dt = G.gameT - f.t;
  f.t = G.gameT;
  if (dt <= 0) return;
  const us = marching(fid).filter((u) => f.at.has(u.id));
  // members stopped to fight something on the way (Attack & Pursue)
  const fighting = fightingIn(fid, f);
  if (!us.length && !fighting) { forms.delete(fid); return; }
  // some of it stopped to fight (Alex, 2026-12-01: "formations are still behaving oddly, especially when attacked")
  if (fighting) {
    f.lay = undefined;
    f.fought = true;
    // the rest of it on Attack & Pursue joins in: each takes on the nearest enemy that one of the block
    // is fighting, if it's near (so the whole block fights it, not one or two while the rest wait)
    // (any enemy near one it's fighting, the nearest first but spread out: not all on one that's being healed)
    const fought: Ent[] = [], on = new Map<number, number>();
    let team = us[0]?.team ?? -1;
    for (const e of G.ents) {
      const t = !e.dead && e.order?.t === 'move' && e.order.fid === fid && e.order.sub ? valid(e.order.sub) : null;
      if (!t) continue;
      team = e.team;
      on.set(t.id, (on.get(t.id) ?? 0) + 1);
      if (!fought.includes(t)) fought.push(t);
    }
    const foes = G.ents.filter((e) => !e.dead && e.kind === 'unit' && hostile(e.team, team) && fought.some((t) => Math.hypot(t.x - e.x, t.y - e.y) < NEAR_FIGHT * TS));
    for (const u of us) {
      if (u.stance !== 'engage' || !unitDef(u).weapon) continue;
      let best: Ent | null = null, bd = Infinity;
      for (const t of foes) {
        const d = Math.hypot(t.x - u.x, t.y - u.y);
        if (d > JOIN * TS || !canAttack(u, t)) continue;
        const score = d + (on.get(t.id) ?? 0) * SPREAD * TS;
        if (score < bd) { best = t; bd = score; }
      }
      if (best && u.order?.t === 'move') { u.order.sub = best.id; u.path = null; on.set(best.id, (on.get(best.id) ?? 0) + 1); }
    }
    // and the block marches on rather than halting: standing back, it left whoever was fighting up
    // ahead to fight alone, and it lost head-on battles it won with formation off (A/B test, 2026-12-01);
    // marching on, the ranks behind come within reach of the fight too
  }
  if (f.fought && !fighting) {
    // the fight's over: the block forms up again where nobody has to turn back for their place, the
    // same way it does setting off (whoever ended up furthest on along the way is level with theirs)
    f.fought = false; f.formed = false; f.t0 = G.gameT;
    const a = along(f, f.s), j = f.jump.findIndex((x, i) => x && f.cum[i] > f.s);
    let ds = 0;
    for (const u of us) if (unitLeg(f, u) === a.leg) ds = Math.max(ds, (u.x - a.x) * a.dx + (u.y - a.y) * a.dy + (f.at.get(u.id) as Place).back * TS);
    f.s = Math.min(f.s + Math.min(ds, REFORM_MAX * TS), j > 0 ? f.cum[j] : Infinity, f.cum[f.cum.length - 1]);
  }
  const lay = spots(fid, f);
  const out = us.filter((u) => { const p = lay.get(u.id); return p && !settled(f, u, p); }).length;
  f.lay = undefined;
  if (!f.formed && (out <= us.length * FORMED || G.gameT - f.t0 > FORM_MAX)) f.formed = true;
  const rate = !f.formed ? FORM_CREEP : out <= us.length * LAGGING ? 1 : CREEP;
  f.s = Math.min(f.s + f.pace * dt * rate, f.cum[f.cum.length - 1]);
}

const pathedAt = new WeakMap<Ent, number>();
/** When each member was last hurrying to its place (out of place and on its way there). */
const hurriedAt = new WeakMap<Ent, number>();

/**
 * Hurrying to its place in a formation block this tick (Alex, 2026-11-30: "units still don't hurry to
 * formation position"): the block's ranks make way for it (see separate in move.ts), so one whose place
 * is up front gets through the ranks behind it instead of being shoved along at the block's pace.
 */
export const hurrying = (u: Ent): boolean => hurriedAt.get(u) === G.gameT && inForm(u);
/** The formation each unit was last let go from at its goal (only that one: a later march is a new block). */
const released = new WeakMap<Ent, number>();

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
  // just sent to join the block's fight: it takes it on from next tick
  if (o.sub) return false;
  // the centre is at the goal: on to its spot in the final block
  if (f.s >= f.cum[f.cum.length - 1]) {
    if (released.get(u) !== o.fid) {
      released.set(u, o.fid);
      // the block draws up as far on past the goal as whoever is furthest beyond their spot (up to
      // SHIFT_MAX tiles), so nobody turns back to reach theirs: everyone else steps forward to theirs
      const dx = f.hx, dy = f.hy, l = 1;
      if (f.shift == null) {
        let sh = 0;
        for (const e of G.ents) {
          const eo = e.order;
          if (e.dead || eo?.t !== 'move' || eo.fid !== o.fid || isAir(e)) continue;
          sh = Math.max(sh, ((e.x - (eo.gx + 0.5) * TS) * dx + (e.y - (eo.gy + 0.5) * TS) * dy) / l);
        }
        // (in whole tiles: one a little past its spot is in place)
        f.shift = Math.min(Math.round(sh / TS), SHIFT_MAX) * TS;
      }
      if (f.shift > TS * 0.5) {
        let tx = tileOf((o.gx + 0.5) * TS + (dx / l) * f.shift), ty = tileOf((o.gy + 0.5) * TS + (dy / l) * f.shift);
        tx = Math.max(0, Math.min(MW - 1, tx)); ty = Math.max(0, Math.min(MH - 1, ty));
        // (only onto open ground it can walk straight to: a spot the block can't draw up on stays put)
        if (!G.blk[ty * MW + tx] && walkable(G.terr[ty * MW + tx]) && los(u.x, u.y, (tx + 0.5) * TS, (ty + 0.5) * TS, 4)) { o.gx = tx; o.gy = ty; }
      }
      u.goal = [o.gx, o.gy]; u.path = pathFor(u, o.gx, o.gy);
    }
    return null;
  }
  const sp = spots(o.fid, f).get(u.id);
  if (!sp) return null;
  if (settled(f, u, sp) && Math.hypot(sp.x - u.x, sp.y - u.y) > IN_PLACE * TS) {
    // its place is behind it, or the block's tail waiting its turn: stand still, facing the march
    u.moving = false; u.path = [[tileOf(u.x), tileOf(u.y)]];
    u.face = turnTo(u.face, Math.atan2(sp.dy, sp.dx), unitDef(u).turn * dt);
    return false;
  }
  // left behind somewhere the tail can't stand (over a river, through a gate): make for where the march began
  let [x, y] = sp.hold ? f.pts[0] : [sp.x, sp.y];
  if (!sp.hold && unitLeg(f, u) === sp.leg) {
    // never a step away from where it's going: a place behind it (the block narrowing for a gap, or
    // turned) it only steps across into line with, and waits there for it to come by
    const along = (x - u.x) * sp.dx + (y - u.y) * sp.dy;
    if (along < -0.25 * TS) {
      const lx = x - sp.dx * along, ly = y - sp.dy * along;
      if (Math.hypot(lx - u.x, ly - u.y) <= IN_PLACE * TS || !open(lx, ly) || !los(u.x, u.y, lx, ly, 4)) {
        u.moving = false;
        u.face = turnTo(u.face, Math.atan2(sp.dy, sp.dx), unitDef(u).turn * dt);
        return false;
      }
      [x, y] = [lx, ly];
    }
  }
  const d = Math.hypot(x - u.x, y - u.y);
  if (d > ASTRAY * TS || unitLeg(f, u) !== sp.leg || !los(u.x, u.y, x, y, 4)) {
    // well off: its own way there, worked out again now and then as the place moves
    if (!u.path?.length || G.gameT - (pathedAt.get(u) ?? -9) > 1) { u.path = pathFor(u, tileOf(x), tileOf(y)); pathedAt.set(u, G.gameT); }
    hurriedAt.set(u, G.gameT);
    return u.path.length ? null : false;
  }
  u.path = [[tileOf(x), tileOf(y)]];
  if (d > IN_PLACE * TS) hurriedAt.set(u, G.gameT);
  if (d > 2) steer(x, y, Math.min(step, d));
  else {
    // in its place, waiting for the block to move on: face the way the block is going
    u.moving = false;
    u.face = turnTo(u.face, Math.atan2(sp.dy, sp.dx), unitDef(u).turn * dt);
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

/** Is this unit in a formation block's tail, waiting its turn where the march began (at a bridge, a gap, a gate)? */
export function waitingTurn(u: Ent): boolean {
  const o = u.order;
  if (!inForm(u) || o?.t !== 'move' || o.fid == null) return false;
  const f = forms.get(o.fid);
  return !!f?.lay?.get(u.id)?.hold;
}

/** Is this unit marching in a formation block right now (its pace is the block's, not its own)? */
export const inForm = (u: Ent): boolean => {
  const o = u.order;
  return o?.t === 'move' && o.fid != null && !o.sub && !!forms.get(o.fid)?.at.has(u.id) && released.get(u) !== o.fid;
};
