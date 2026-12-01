// Share the game this browser runs (against the computer, a campaign mission, or computers only) so
// anyone can watch it from the main menu or the lobby. The game itself stays here: while somebody is
// watching, a snapshot of the whole map goes to the server about ten times a second, and the server
// hands it on to them, as it does for an online match. Offline, or with no game server, nothing happens.
import { G, hooks } from '../../game/state.ts';
import { ais } from '../../game/ai.ts';
import { outReasons } from '../../game/world.ts';
import { summarize } from '../../game/stats.ts';
import { net } from '../../net/client.ts';
import { cleanName, computerName, type ServerMsg, type SharedGame } from '../../net/protocol.ts';
import { encodeOre, watchSnapshot, weaponIndex, type FxEvent } from '../../net/snapshot.ts';
import { storedName } from '../lobby/lobby_view.ts';
import { V } from './view_state.ts';

/** ms between snapshots while someone watches */
const SNAP_MS = 100;
/** snapshots between the ore map going along */
const ORE_EVERY = 10;
/** don't pile snapshots up behind a slow upload: skip one while this much is still waiting to go */
const MAX_BACKLOG = 256 * 1024;
/** waits between tries at reaching the server (ms) */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
const KEY_PREFIX = 'killcraft.cast.';

let game: string | null = null, key = '', watchers = 0, snaps = 0, tries = 0, retry = 0, ticking = 0, installed = false;
/** game time of the last snapshot sent (a paused game sends nothing new), and someone new needs one anyway */
let sentT = -1, fresh = false;
/** shots, deaths and falling stones since the last snapshot, for the people watching */
const watched: FxEvent[] = [];
let show: (msg: string) => void = () => {};

function keyFor(id: string): string {
  try {
    const old = sessionStorage.getItem(KEY_PREFIX + id);
    if (old) return old;
  } catch { /* private mode */ }
  const k = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(KEY_PREFIX + id, k); } catch { /* private mode: a refresh just lists it as a new game */ }
  return k;
}

/** Every side's player, team order: you, "Computer (Hard)", or '' for a closed seat. */
function players(): string[] {
  const me = cleanName(storedName());
  return Array.from({ length: G.teams }, (_, t) => (G.absent[t] ? '' : G.human[t] && !G.demo ? me : computerName(ais[t]?.level ?? 'normal')));
}

function shared(): SharedGame | null {
  if (!game) return null;
  const you = G.demo ? -1 : G.human.findIndex(Boolean);
  return {
    game, key, seed: G.seed, players: players(), secs: Math.floor(G.gameT), you,
    shape: {
      teams: G.teams, ally: [...G.ally], absent: [...G.absent], fog: G.fog, weather: G.weather.mode, map: G.map,
      ...(G.seasons ? { seasons: true } : {}), ...(G.snow ? { snow: true } : {}), ...(G.desert ? { desert: true } : {}), ...(G.forest ? { forest: true } : {}),
      ...(G.mission ? { mission: G.mission } : {}),
    },
  };
}

function announce(): void {
  const s = shared();
  if (s && net.connected) net.send({ k: 'share', ...s });
}

function connect(): void {
  clearTimeout(retry);
  if (!game) return;
  if (net.connected) { tries = 0; announce(); return; }
  if (!navigator.onLine) return; // the 'online' event tries again
  net.connect(storedName()).then(() => { tries = 0; announce(); }, () => later());
}

function later(): void {
  clearTimeout(retry);
  if (!game) return;
  retry = window.setTimeout(connect, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
}

function stop(): void {
  game = null;
  watchers = 0;
  watched.length = 0;
  clearTimeout(retry);
  clearInterval(ticking);
  ticking = 0;
}

function tick(): void {
  if (!game) return;
  // an online match took over this screen: the game here is gone
  if (V.online) { net.send({ k: 'unshare' }); stop(); return; }
  if (G.over) {
    const names = players();
    net.send({ k: 'castEnd', winner: G.winner, detail: outReasons((t) => names[t] || `Side ${t + 1}`), stats: summarize() });
    stop();
    return;
  }
  if (!watchers || !net.connected || net.backlog > MAX_BACKLOG) return;
  if (G.gameT === sentT && !fresh) return;
  sentT = G.gameT;
  fresh = false;
  const ore = snaps++ % ORE_EVERY === 0 ? encodeOre() : undefined;
  net.send({ k: 'cast', snap: watchSnapshot(watched.splice(0), ore) });
}

function install(): void {
  if (installed) return;
  installed = true;
  const fired = hooks.fired, skyfall = hooks.skyfall, killed = hooks.killed;
  hooks.fired = (s, w, t) => { fired(s, w, t); if (watchers && game) watched.push(['f', s.id, t.id, weaponIndex(w)]); };
  hooks.skyfall = (x, y) => { skyfall(x, y); if (watchers && game) watched.push(['s', Math.round(x), Math.round(y)]); };
  hooks.killed = (e) => { killed(e); if (watchers && game) watched.push(['d', e.id]); };
  net.onMessage((m: ServerMsg) => {
    if (m.k !== 'watchers' || !game) return;
    const more = m.n > watchers;
    if (more) { fresh = true; snaps = 0; } // with the ore map
    watchers = Math.max(0, m.n);
    if (!watchers) watched.length = 0;
    if (more && !G.demo) show(watchers === 1 ? 'Someone is watching your game' : `${watchers} people are watching your game`);
  });
  net.onClose(() => { watchers = 0; later(); });
  window.addEventListener('online', () => { if (game && !net.connected) connect(); });
}

/** List the game this browser just started (or picked back up) for others to watch. */
export function shareGame(id: string, say: (msg: string) => void): void {
  install();
  show = say;
  stop();
  game = id;
  key = keyFor(id);
  snaps = 0;
  tries = 0;
  sentT = -1;
  ticking = window.setInterval(tick, SNAP_MS);
  connect();
}
