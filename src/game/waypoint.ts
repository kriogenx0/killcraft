// Queued moves (waypoints): Shift+right-click on desktop, or a long press on the ground on touch,
// sends the selected units on to another spot once they reach the one they're going to (Alex, 2026-11-29).
// The units ordered together leave each waypoint together, as one group (in formation if it was given in formation).
import { G, type Ent } from './state.ts';
import { groupMove } from './order.ts';

/** One stop still to come. `gid` ties together the units sent there by the same order. */
export interface Waypoint { tx: number; ty: number; form?: boolean; gid: number }

/** Most stops a unit keeps in line. */
export const MAX_WAYPOINTS = 16;
/** Seconds the group's first arrivals wait for the rest before setting off without them. */
const WAIT = 8;

const readyAt = new Map<number, number>();

/** Still on its way somewhere (a patrol goes on for ever, so it counts as free to take the next stop). */
const onTheWay = (u: Ent): boolean => u.order?.t === 'move' && !u.order.pat;

/** Drop a unit's queued stops (any order that isn't queued replaces them). */
export function clearWaypoints(u: Ent): void {
  u.wq = undefined;
}

/**
 * A queued move: units still on their way go on there after the stops they already have. If none of
 * them is going anywhere, it's an ordinary move.
 */
export function queueMove(us: Ent[], tx: number, ty: number, form = false): void {
  if (!us.length) return;
  if (!us.some((u) => onTheWay(u) || u.wq?.length)) { groupMove(us, tx, ty, false, form); return; }
  const gid = G.nextId++;
  for (const u of us) {
    const q = (u.wq ??= []);
    if (q.length < MAX_WAYPOINTS) q.push({ tx, ty, gid, ...(form ? { form: true } : {}) });
  }
}

/** Send on every group whose members have all reached their stop (or have waited long enough for the rest). */
export function updWaypoints(): void {
  const groups = new Map<number, { ready: Ent[]; waiting: number }>();
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || !e.wq?.length) continue;
    const gid = e.wq[0].gid;
    let g = groups.get(gid);
    if (!g) groups.set(gid, (g = { ready: [], waiting: 0 }));
    if (onTheWay(e)) g.waiting++;
    else g.ready.push(e);
  }
  for (const gid of readyAt.keys()) if (!groups.has(gid)) readyAt.delete(gid);
  for (const [gid, g] of groups) {
    if (!g.ready.length) continue;
    if (g.waiting) {
      const t0 = readyAt.get(gid);
      if (t0 == null) { readyAt.set(gid, G.gameT); continue; }
      if (G.gameT - t0 < WAIT) continue;
    }
    readyAt.delete(gid);
    const w = g.ready[0].wq![0];
    for (const u of g.ready) { u.wq!.shift(); if (!u.wq!.length) u.wq = undefined; }
    groupMove(g.ready, w.tx, w.ty, false, w.form);
  }
}
