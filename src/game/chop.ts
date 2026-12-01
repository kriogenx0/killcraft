// Chopping wood. A Worker on a wood run walks to a tree, chops a load and carries it to the nearest
// Lumber Mill, Refinery, Resource Drop or Town Hall (see unit.ts for the trip home); nothing is banked
// until it's dropped off. Workers spread over the trees, one to a tree while there are enough.
import { G, valid, type Ent, type HarvestOrder, type Target } from './state.ts';
import { found } from './fog.ts';
import { GRASS, MH, MW, TREE, TS } from './const.ts';
import { approach, turnToward } from './move.ts';
import { dropAt, walkFrom } from './haul.ts';
import { pathTo } from './path.ts';
import { part } from './fx.ts';
import { threatenedSpot } from './evade.ts';
import { CHOP_KEEP, CHOP_RATE, CHOP_WORTH, MILL_RADIUS, WOOD_LOAD } from '../data/economy.ts';

/** Where a Worker drops off wood. */
export const WOOD_BANKS = ['mill', 'refinery', 'yard', 'camp'] as const;

/** How close (px, from the tree's edge) a Worker has to stand to chop: anywhere on a tile touching it, corners included. */
const CHOP_REACH = TS * 0.75;

/** Most wood a unit carries. */
export const woodLoad = (_u: Ent): number => WOOD_LOAD;

/** A tree tile as something to walk up to. */
const treeTarget = (i: number): Target => {
  const tx = i % MW, ty = (i / MW) | 0;
  return { tx, ty, w: 1, h: 1, x: (tx + 0.5) * TS, y: (ty + 0.5) * TS };
};

/** A tree a Worker can stand next to (not deep inside a wood). */
function reachable(i: number): boolean {
  const x = i % MW, y = (i / MW) | 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && !G.blk[ny * MW + nx]) return true;
  }
  return false;
}

/** Trees each Worker found it couldn't walk up to; forgotten once it chops. */
const cantReach = new WeakMap<Ent, Set<number>>();
function giveUpOn(u: Ent, i: number): void {
  let bad = cantReach.get(u);
  // a big wood can hide many trees behind others: remember plenty, so a Worker works through them
  // to one it can reach instead of trying the same few over and over
  if (!bad || bad.size > 256) cantReach.set(u, (bad = new Set()));
  bad.add(i);
}

/**
 * A walk that goes a long way round to reach a tree close by in a straight line (it's on the far
 * side of a building or rock): another tree will do, unless the Worker has already tried several.
 */
function roundabout(u: Ent, p: [number, number][], tree: Target): boolean {
  if ((cantReach.get(u)?.size ?? 0) >= 8) return false;
  let len = 0, x = u.x, y = u.y;
  for (const [tx, ty] of p) { const nx = (tx + 0.5) * TS, ny = (ty + 0.5) * TS; len += Math.hypot(nx - x, ny - y); x = nx; y = ny; }
  return len > 2 * Math.hypot(tree.x - u.x, tree.y - u.y) + 8 * TS;
}

/** How many of the team's other choppers are working this tree, heading for it, or taking a load home from it to come back. */
function choppersAt(i: number, u: Ent): number {
  let n = 0;
  for (const e of G.ents)
    if (e !== u && !e.dead && e.team === u.team && e.order?.t === 'harvest' && e.order.res === 'wood' && e.order.ty * MW + e.order.tx === i) n++;
  return n;
}

/** Tiles of walk from the drop-off to a spot beside the tree it can chop from (Infinity: none). */
function walkTo(walk: Float32Array | null, x: number, y: number): number {
  if (!walk) return 0;
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy;
    if ((dx || dy) && nx >= 0 && ny >= 0 && nx < MW && ny < MH) best = Math.min(best, walk[ny * MW + nx]);
  }
  return best;
}

/**
 * The tree with wood worth chopping within r tiles of (cx, cy) that is closest to `home` (a
 * drop-off, so trips stay short; (cx, cy) itself if none), preferring ones nobody else is on.
 */
export function nearestTree(u: Ent, cx: number, cy: number, r: number, home?: Ent | null, alone = false, maxWalk = Infinity): number | null {
  let best: number | null = null, bd = Infinity;
  const bad = cantReach.get(u), walk = home ? walkFrom(home) : null;
  // a gatherer on Evade passes over trees with an enemy at them (a creature by its lair, say): it'd
  // only walk up, run off and come back to the same tree over and over
  const risky = threatenedSpot(u, true);
  for (let y = Math.max(0, cy - r); y <= Math.min(MH - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(MW - 1, cx + r); x++) {
      const i = y * MW + x;
      if (G.terr[i] !== TREE || G.treeWood[i] < CHOP_WORTH || G.treeFire[i] > 0 || !found(u.team, i) || !reachable(i) || bad?.has(i)) continue;
      // a stump with less than the Worker still has room for counts as further off: it'd soon be on the move again
      const thin = Math.max(0, 1 - G.treeWood[i] / Math.max(1, woodLoad(u) - u.carry)) * THIN;
      const crowd = choppersAt(i, u);
      if (alone && crowd) continue;
      // one the Workers already at it will have stripped before this one gets there isn't worth the walk
      if (crowd && G.treeWood[i] - (crowd * WOOD_LOAD) / CHOP_KEEP < CHOP_WORTH) continue;
      // from a drop-off, measured by the walk to the tree (round woods, rock and buildings): one
      // with no way to it is skipped outright
      const reach = home ? walkTo(walk, x, y) : Math.hypot(x - cx, y - cy);
      if (reach === Infinity || reach > maxWalk || risky(x, y)) continue;
      const d = reach + crowd * CROWD + thin;
      if (d < bd) { bd = d; best = i; }
    }
  return best;
}

/** Longest walk (tiles) from the drop-off to a tree of its own before a Worker would rather share a nearer one. */
const TREE_WALK = 24;

/** How many tiles further a Worker will walk for a tree with a whole load on it rather than a bare stump. */
const THIN = 8;

/** How many tiles further a Worker will walk for a tree of its own rather than share one: one to a tree while there are enough. */
const CROWD = 40;

/**
 * Pick the next tree: the closest to the Worker's mill if it has one, else to its nearest drop-off
 * (Lumber Mill, Refinery, Resource Drop or Town Hall), so the walk home stays short; anywhere as a last resort.
 */
function nextTree(u: Ent, o: HarvestOrder): number | null {
  const home = valid(o.src) ?? dropAt(u, WOOD_BANKS);
  if (!home) return nearestTree(u, Math.floor(u.x / TS), Math.floor(u.y / TS), 14) ?? nearestTree(u, Math.floor(u.x / TS), Math.floor(u.y / TS), MW);
  const cx = home.tx + (home.w >> 1), cy = home.ty + (home.h >> 1);
  // a tree of its own near the drop-off, then further out (but not one a long way round woods or
  // rock: walk is counted in half tiles), and only then one shared with another
  return nearestTree(u, cx, cy, MILL_RADIUS + 2, home, true) ?? nearestTree(u, cx, cy, 16, home, true, 2 * TREE_WALK) ?? nearestTree(u, cx, cy, MW, home);
}

/**
 * After a tree turned out to be out of reach, chop one right where the Worker ended up if there is
 * one (it walked all that way), rather than one beside the first that may be just as far round.
 */
/** A tree within reach of the Worker's wood drop-off that it hasn't found it can't walk up to. */
export function treeFor(u: Ent): boolean {
  const home = dropAt(u, WOOD_BANKS);
  if (!home) return false;
  return nearestTree(u, home.tx + (home.w >> 1), home.ty + (home.h >> 1), 18, home) !== null;
}

/** A fresh tree for a wood job, clear of enemies (as nextTree picks it), or null. */
export const freshTree = (u: Ent, o: HarvestOrder): number | null => nextTree(u, o);

function pickAnother(u: Ent, o: HarvestOrder): void {
  const t = nearestTree(u, Math.floor(u.x / TS), Math.floor(u.y / TS), 2, null, true) ?? nextTree(u, o);
  u.path = null;
  // no other tree it can get to: take any load home, else let it go and find other work, rather
  // than keep trying the same tree it just found it can't reach
  if (t === null) { if (u.carry > 0) o.st = 'ret'; else u.order = null; return; }
  o.tx = t % MW; o.ty = (t / MW) | 0;
  if (u.carry > woodLoad(u) * 0.5 && Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS) > 5 * TS) o.st = 'ret';
}

/** How long (s) a Worker whose path ended short of its tree keeps edging in before trying another. */
const SHORT_WAIT = 1.5;
const shortT = new WeakMap<Ent, number>();

/** Walk to a tree and chop it until the load is full; the caller takes it home once `o.st` is 'ret'. */
export function updChop(u: Ent, o: HarvestOrder, dt: number): void {
  let i = o.ty * MW + o.tx;
  const good = G.terr[i] === TREE && G.treeWood[i] >= Math.min(CHOP_WORTH, 1) && !(G.treeFire[i] > 0) && reachable(i);
  if (!good || (o.st === 'go' && G.treeWood[i] < CHOP_WORTH)) {
    // on the way to a tree someone else has stripped: one right here, or by that one, will do (even
    // one another Worker is on: sharing beats walking all the way back across the woods)
    const close = Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS) < 4 * TS;
    const t = (close ? nearestTree(u, Math.floor(u.x / TS), Math.floor(u.y / TS), 2, null, true) : null) ?? (o.st === 'go' && u.path ? nearestTree(u, o.tx, o.ty, 3, null, true) ?? nearestTree(u, o.tx, o.ty, 4) : null) ?? nextTree(u, o);
    // no tree it can walk up to: take any load home, else let it go and find other work (Auto)
    if (t === null) { u.path = null; if (u.carry > 0) o.st = 'ret'; else u.order = null; return; }
    i = t;
    o.tx = i % MW; o.ty = (i / MW) | 0;
    u.path = null;
    // most of a load and the next tree is a walk away: bank it first, then set out afresh
    if (u.carry > woodLoad(u) * 0.5 && Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS) > 5 * TS) { o.st = 'ret'; return; }
    // only a tree someone else is already on, a walk away: bank what it has rather than race them for it
    if (u.carry > 0 && choppersAt(i, u) && Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS) > 3 * TS) { o.st = 'ret'; return; }
    o.st = 'go';
  }
  const tree = treeTarget(i);
  if (o.st === 'go') {
    if (!u.path) {
      // check there's a way all the way up to the tree before setting off, not after the walk
      const p = pathTo(u, tree), end = p?.[p.length - 1] ?? [Math.floor(u.x / TS), Math.floor(u.y / TS)];
      if (!p || Math.max(Math.abs(end[0] - tree.tx), Math.abs(end[1] - tree.ty)) > 1 || roundabout(u, p, tree)) { giveUpOn(u, i); o.wait = 0.2; pickAnother(u, o); return; }
      u.path = p;
      u.rep = 0.5;
    }
    const r = approach(u, tree, CHOP_REACH, dt);
    // the path ran out short of it (in a crowd, say): step straight in for a moment before giving up
    const short = !r && u.path?.length === 0;
    if (short) shortT.set(u, (shortT.get(u) ?? 0) + dt); else shortT.delete(u);
    // no way there, or still short of it after that: try another tree
    if (r === null || (shortT.get(u) ?? 0) > SHORT_WAIT) { shortT.delete(u); giveUpOn(u, i); o.wait = 0.5; pickAnother(u, o); return; }
    if (r) o.st = 'gather';
    return;
  }
  // chopping
  cantReach.delete(u);
  // more comes off the tree than the Worker keeps: the rest is chips and waste
  const cut = Math.min(CHOP_RATE * dt, (woodLoad(u) - u.carry) / CHOP_KEEP, G.treeWood[i]);
  G.treeWood[i] -= cut;
  u.carry += cut * CHOP_KEEP;
  u.cargo = 'wood';
  u.atkT = 0.2; // swing the axe
  u.face = turnToward(u.face, Math.atan2(tree.y - u.y, tree.x - u.x), 8 * dt);
  if (Math.random() < dt * 4) part('chip', tree.x + (Math.random() - 0.5) * 10, tree.y, { vz: 50, vx: (Math.random() - 0.5) * 40, max: 0.5, size: 2, col: '#c89a5a' });
  if (u.carry >= woodLoad(u) - 0.01) { o.st = 'ret'; u.path = null; }
  else if (G.treeWood[i] < 1) { o.st = 'go'; u.path = null; } // this one's bare: on to the next
}

/** Seconds it takes a Worker to cut a tree down to clear a way out. */
const FELL_TIME = 4;
/** How far (tiles) a shut-in Worker looks for a way out through the trees. */
const FELL_SEARCH = 30;

/** The tree each shut-in Worker is cutting down, and how long it has been at it. */
const felling = new WeakMap<Ent, { i: number; t: number }>();
const lastLook = new WeakMap<Ent, number>();

/**
 * The first tree in the way on the shortest walk to `goal` that goes through as few trees as
 * possible; null when there's an open way (or no way at all, trees or not).
 */
function treeInWay(u: Ent, goal: Target): number | null {
  const sx = Math.floor(u.x / TS), sy = Math.floor(u.y / TS);
  const x0 = Math.max(0, sx - FELL_SEARCH), y0 = Math.max(0, sy - FELL_SEARCH), x1 = Math.min(MW - 1, sx + FELL_SEARCH), y1 = Math.min(MH - 1, sy + FELL_SEARCH);
  const atGoal = (x: number, y: number) => x >= goal.tx - 1 && x <= goal.tx + goal.w && y >= goal.ty - 1 && y <= goal.ty + goal.h;
  const cost = new Map<number, number>(), from = new Map<number, number>();
  // 0-1 search: open ground is free, each tree costs one
  const dq: number[] = [sy * MW + sx];
  cost.set(dq[0], 0);
  while (dq.length) {
    const i = dq.shift() as number, x = i % MW, y = (i / MW) | 0, c = cost.get(i) as number;
    if (atGoal(x, y) && !G.blk[i]) {
      if (c === 0) return null;
      // walk back to the first tree on the way
      let first = -1;
      for (let k: number | undefined = i; k !== undefined; k = from.get(k)) if (G.terr[k] === TREE) first = k;
      return first;
    }
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
      const ni = ny * MW + nx, tree = G.terr[ni] === TREE;
      if (G.blk[ni] && !tree) continue;
      const nc = c + (tree ? 1 : 0);
      if (nc >= (cost.get(ni) ?? Infinity)) continue;
      cost.set(ni, nc);
      from.set(ni, i);
      if (tree) dq.push(ni); else dq.unshift(ni);
    }
  }
  return null;
}

/** Cut a tree down for good: the tile becomes open ground. */
function fell(i: number): void {
  G.terr[i] = GRASS;
  G.treeWood[i] = 0;
  G.blk[i] = G.ents.some((e) => !e.dead && e.kind === 'bld' && i % MW >= e.tx && i % MW < e.tx + e.w && ((i / MW) | 0) >= e.ty && ((i / MW) | 0) < e.ty + e.h) ? 1 : 0;
}

/**
 * A Worker shut in by trees (say, a structure went up across the only gap) cuts its way out toward
 * `goal`. Returns true while it's doing so, false when there's no tree to cut that would help.
 */
export function chopOut(u: Ent, goal: Target, dt: number): boolean {
  if (u.type !== 'worker') return false;
  let f = felling.get(u);
  if (!f || G.terr[f.i] !== TREE) {
    // looking for a way out is a wide search: at most once a second
    if (G.gameT < (lastLook.get(u) ?? -Infinity) + 1) return false;
    lastLook.set(u, G.gameT);
    const i = treeInWay(u, goal);
    if (i === null || i < 0) { felling.delete(u); return false; }
    felling.set(u, (f = { i, t: 0 }));
    u.path = null;
  }
  const tree = treeTarget(f.i);
  const r = approach(u, tree, CHOP_REACH, dt);
  if (r === null) { felling.delete(u); return false; }
  if (!r) return true;
  f.t += dt;
  u.atkT = 0.2; // swing the axe
  u.face = turnToward(u.face, Math.atan2(tree.y - u.y, tree.x - u.x), 8 * dt);
  if (Math.random() < dt * 4) part('chip', tree.x + (Math.random() - 0.5) * 10, tree.y, { vz: 50, vx: (Math.random() - 0.5) * 40, max: 0.5, size: 2, col: '#c89a5a' });
  if (f.t >= FELL_TIME) { fell(f.i); felling.delete(u); u.path = null; }
  return true;
}

/** Whether a Worker is part-way through cutting its way out. */
export const fellingOut = (u: Ent): boolean => felling.has(u);
