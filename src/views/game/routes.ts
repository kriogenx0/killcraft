// What this screen remembers of the moves it queued, to draw the way ahead as a line of waypoints.
// It's kept from the orders given here (online, the server never sends orders back), and each stop
// is dropped once most of the group has got there.
import { G, unitDef, type Ent } from '../../game/state.ts';
import { TS } from '../../game/const.ts';
import type { Command } from '../../game/command.ts';
import { MAX_WAYPOINTS } from '../../game/waypoint.ts';
import { V } from './view_state.ts';

const center = (t: number): number => (t + 0.5) * TS;

/** Note an order given to units: a move starts a route, a queued move adds a stop, anything else ends theirs. */
export function noteRoute(cmd: Command): void {
  if (!('ids' in cmd) || cmd.c === 'stance' || cmd.c === 'react' || cmd.c === 'aether' || cmd.c === 'tend') return;
  const ids = new Set(cmd.ids);
  const prev = cmd.c === 'move' && cmd.queue ? V.routes.find((r) => r.ids.some((id) => ids.has(id))) : undefined;
  for (const r of V.routes) r.ids = r.ids.filter((id) => !ids.has(id));
  V.routes = V.routes.filter((r) => r.ids.length);
  if (cmd.c !== 'move') return;
  const pts = [...(prev?.pts ?? []), { x: center(cmd.tx), y: center(cmd.ty) }].slice(0, MAX_WAYPOINTS + 1);
  V.routes.push({ ids: [...cmd.ids], pts, ...(prev && cmd.queue ? { queued: true } : {}) });
}

/** The living units of a route. */
export function routeUnits(ids: number[]): Ent[] {
  return ids.map((id) => G.byId.get(id)).filter((e): e is Ent => !!e && !e.dead);
}

/** Drop the stops a group has reached, and the routes whose units are gone or done. Call once per frame. */
export function ageRoutes(): void {
  V.routes = V.routes.filter((r) => {
    const us = routeUnits(r.ids);
    if (!us.length) return false;
    // the group stands spread round its stop: wider the more of them there are
    const near = 1.5 + Math.sqrt(us.length) * 0.8;
    while (r.pts.length) {
      const p = r.pts[0];
      const there = us.filter((u) => Math.hypot(u.x - p.x, u.y - p.y) < (near + unitDef(u).radius / TS) * TS).length;
      if (there * 2 < us.length) break;
      r.pts.shift();
    }
    return r.pts.length > 0;
  });
}
