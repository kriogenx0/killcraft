// Dance Party Games (danceparty.games): the hub lists every game and everyone online. It frames
// Killcraft on its play page and tells it what the player came to do through the address
// (?dpg=play|join|watch|host, dpg_room, dpg_name). Killcraft tells the hub which room or match the player
// is in, so others in the hub's lobby can Join a game room or Watch a match.
// The hub's side: docs/features/game_integration.md in kriogenx0/danceparty.games.
import { net } from './client.ts';

/** the hub's address; a local hub (http://localhost:<port>) works too, for development */
export const DPG_ORIGIN = 'https://danceparty.games';

/** host: the player is challenging someone, so open a new game room to set up and invite them to */
export type DpgMode = 'play' | 'join' | 'watch' | 'host';

/** What the hub asked for when it opened Killcraft. */
export interface DpgLaunch {
  mode: DpgMode;
  /** the room or match to join or watch */
  room: string | null;
  /** the player's name on the hub */
  name: string | null;
}

/** room and match ids are UUIDs (or short invite ids): anything else isn't ours */
const ROOM_ID = /^[\w-]{1,64}$/;

/** What the address asks for, if the hub opened this page. */
export function dpgLaunch(search: string = location.search): DpgLaunch | null {
  const q = new URLSearchParams(search);
  const mode = q.get('dpg');
  if (mode !== 'play' && mode !== 'join' && mode !== 'watch' && mode !== 'host') return null;
  const room = q.get('dpg_room');
  const name = q.get('dpg_name')?.trim();
  return { mode, room: room && ROOM_ID.test(room) ? room : null, name: name || null };
}

/** The hub's origin when this page is framed by it; null otherwise (nothing is sent then). */
export function hubOrigin(ancestor: string | null = frameParent()): string | null {
  if (!ancestor) return null;
  if (ancestor === DPG_ORIGIN) return ancestor;
  try {
    const u = new URL(ancestor);
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin;
  } catch { /* not an address */ }
  return null;
}

/** the origin of the page framing this one, if any */
function frameParent(): string | null {
  if (typeof window === 'undefined' || window.parent === window) return null;
  const anc = (location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  if (anc?.length) return anc[0];
  try { return document.referrer ? new URL(document.referrer).origin : null; } catch { return null; }
}

/** what the hub last heard, so nothing is sent twice */
let last = '';
/** the game this browser shares for watching (against the computer), while there is one */
let casting: string | null = null;

/** Tell the hub which room or match the player is in (null: none), and whether others may join or watch it. */
export function dpgReport(room: string | null, joinable = false, watchable = false): void {
  const origin = hubOrigin();
  if (!origin) return;
  const msg = { type: 'dpg:room' as const, room, joinable: !!room && joinable, watchable: !!room && watchable };
  const key = JSON.stringify(msg);
  if (key === last) return;
  last = key;
  try { window.parent.postMessage(msg, origin); } catch { /* the hub went away */ }
}

/** A game this browser runs is shared for watching (see views/game/cast.ts), or stopped being (null). */
export function dpgCasting(game: string | null): void {
  casting = game;
  dpgReport(game, false, !!game);
}

let installed = false;

/** Follow the server's messages and keep the hub told where the player is. */
export function installDpg(): void {
  if (installed || !hubOrigin()) return;
  installed = true;
  dpgReport(null);
  net.onMessage((m) => {
    if (m.k === 'lobby') {
      if (m.room) dpgReport(m.room.id, m.room.seats.some((s) => s.kind === 'open'), false);
      else if (m.hosting) dpgReport(m.hosting, true, false);
      else if (!casting) dpgReport(null);
    }
    else if (m.k === 'start') dpgReport(m.game ?? null, false, true);
    else if (m.k === 'spectate' || m.k === 'end' || m.k === 'nogame') { if (!casting) dpgReport(null); }
  });
  net.onClose(() => { if (!casting) dpgReport(null); });
}
