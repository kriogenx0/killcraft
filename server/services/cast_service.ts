// Games a player's own browser runs (against the computer, or computers only), shared so anyone can
// watch them. The server runs nothing here: the player's browser sends a snapshot of the whole map
// while someone is watching, and the server hands it on, just like a server match's spectator snapshot.
import { isEmblem, type EmblemId } from '../../src/data/emblem.ts';
import { MAX_NAME, cleanName, sidesTitle, type LiveGame, type MatchShape, type ServerMsg, type SharedGame, type SnapMsg, type SoloWorld } from '../../src/net/protocol.ts';
import type { SideSummary } from '../../src/game/stats.ts';
import { isFogMode, isMapKind, isWeatherMode } from '../../src/data/setup.ts';
import { missionById } from '../../src/data/campaign.ts';

export interface CastEvents {
  send: (playerId: string, msg: ServerMsg) => void;
  sendRaw: (playerId: string, json: string) => void;
  /** a watcher's game ended (they return to the lobby) */
  finished: (playerId: string) => void;
  /** the name someone connected under */
  nameOf?: (playerId: string) => string;
}

/** How many shared games the server lists at once. */
const MAX_CASTS = 300;
/** How many people can watch one shared game. */
const MAX_WATCHERS = 20;
/**
 * A player whose connection drops (a refresh, a deploy, a phone that slept) gets this long to come back
 * with the game's key before the people watching are told the game is over.
 */
export const CAST_GRACE = 90_000;
const GAME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Cast {
  id: string;
  key: string;
  /** the player whose browser runs it, while connected */
  host: string | null;
  names: string[];
  seed: number;
  shape: MatchShape & SoloWorld;
  /** when it started (ms, from the game time the browser last reported) */
  started: number;
  watchers: Set<string>;
  /** the host's connection dropped: the game ends for its watchers when this runs */
  gone: NodeJS.Timeout | null;
  /** the latest snapshot, so someone who starts watching sees the map at once */
  last: string | null;
  /** the sharing player's team (-1: computers only) */
  you: number;
}

/** "Ann vs Computer (Hard)": the sharing player's side first. */
function castTitle(c: Cast): string {
  const ally = c.shape.ally ?? c.names.map((_, t) => t), mine = c.you >= 0 ? ally[c.you] : -1;
  const order = c.names.map((_, t) => t).sort((a, b) => Number(ally[b] === mine) - Number(ally[a] === mine) || a - b);
  return sidesTitle(order.map((t) => c.names[t]), order.map((t) => ally[t]));
}

/** Only the fields a spectator needs to build the map, checked. */
function cleanShape(raw: unknown, teams: number): MatchShape & SoloWorld {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bools = (v: unknown) => Array.isArray(v) && v.length === teams ? v.map(Boolean) : undefined;
  const ally = Array.isArray(s.ally) && s.ally.length === teams ? s.ally.map((a) => Math.max(0, Math.min(teams - 1, Math.floor(Number(a) || 0)))) : undefined;
  return {
    teams,
    ...(ally ? { ally } : {}),
    ...(bools(s.absent) ? { absent: bools(s.absent) } : {}),
    ...(isFogMode(s.fog) ? { fog: s.fog } : {}),
    ...(isWeatherMode(s.weather) ? { weather: s.weather } : {}),
    ...(isMapKind(s.map) ? { map: s.map } : {}),
    ...(s.seasons ? { seasons: true } : {}),
    ...(Array.isArray(s.emblems) && s.emblems.length === teams && s.emblems.every(isEmblem) ? { emblems: s.emblems as EmblemId[] } : {}),
    ...(s.snow ? { snow: true } : {}),
    ...(s.desert ? { desert: true } : {}),
    ...(s.forest ? { forest: true } : {}),
    ...(typeof s.mission === 'string' && /^[a-z0-9-]{1,40}$/.test(s.mission) ? { mission: s.mission } : {}),
    solo: true,
  };
}

export class CastService {
  private casts = new Map<string, Cast>();
  private byHost = new Map<string, Cast>();
  private byWatcher = new Map<string, Cast>();
  private events: CastEvents;
  private grace: number;

  constructor(events: CastEvents, grace = CAST_GRACE) {
    this.events = events;
    this.grace = grace;
  }

  has(game: string): boolean {
    return this.casts.has(game);
  }

  /** This player's browser is sharing a game. */
  isHost(playerId: string): boolean {
    return this.byHost.has(playerId);
  }

  /**
   * List (or list again, after a refresh or a dropped connection) a game this player's browser runs.
   * Returns how the lobby lists the player (playing whom, or watching the computers), or null if it can't be listed.
   */
  share(playerId: string, msg: Partial<SharedGame>): { playing: boolean; with: string } | null {
    const id = String(msg.game ?? ''), key = String(msg.key ?? '');
    if (!GAME_ID.test(id) || key.length < 16 || key.length > 64) return null;
    const teams = Array.isArray(msg.players) && (msg.players.length === 2 || msg.players.length === 4) ? msg.players.length : 0;
    if (!teams) return null;
    // a person's name, or "Computer (Hard)"
    const names = (msg.players as unknown[]).map((n) => (typeof n === 'string' && n ? n.replace(/[^\p{L}\p{N} _.()-]/gu, '').trim().slice(0, MAX_NAME + 4) || cleanName(n) : ''));
    const secs = Math.max(0, Number(msg.secs) || 0), seed = Math.floor(Number(msg.seed));
    if (!Number.isFinite(seed)) return null;
    let c = this.casts.get(id);
    if (c && c.key !== key) return null;
    const mine = this.byHost.get(playerId);
    if (mine && mine !== c) this.end(mine, 'left');
    if (!c) {
      if (this.casts.size >= MAX_CASTS) return null;
      c = { id, key, host: null, names, seed, shape: cleanShape(msg.shape, teams), started: Date.now() - secs * 1000, watchers: new Set(), gone: null, last: null, you: -1 };
      this.casts.set(id, c);
    }
    if (c.gone) { clearTimeout(c.gone); c.gone = null; }
    if (c.host && c.host !== playerId) this.byHost.delete(c.host);
    c.host = playerId;
    c.started = Date.now() - secs * 1000;
    this.byHost.set(playerId, c);
    if (c.watchers.size) this.tellWatchers(c);
    const you = Math.floor(Number(msg.you));
    c.you = you >= 0 && you < teams ? you : -1;
    if (you >= 0 && you < teams) return { playing: true, with: names.filter((n, t) => n && t !== you).join(' & ') || 'the computer' };
    return { playing: false, with: sidesTitle(names, c.shape.ally) };
  }

  /** The host's snapshot for the people watching. */
  cast(playerId: string, snap: unknown): void {
    const c = this.byHost.get(playerId);
    if (!c || !c.watchers.size || !snap || typeof snap !== 'object' || (snap as SnapMsg).k !== 'snap' || !Array.isArray((snap as SnapMsg).ents)) return;
    const json = JSON.stringify(snap);
    c.last = json;
    for (const w of c.watchers) this.events.sendRaw(w, json);
  }

  /** The host's game is over: tell the people watching who won. */
  over(playerId: string, winner: unknown, detail?: unknown, stats?: unknown): void {
    const c = this.byHost.get(playerId);
    if (!c) return;
    const lines = Array.isArray(detail) ? detail.filter((d): d is string => typeof d === 'string').slice(0, 8).map((d) => d.slice(0, 200)) : undefined;
    this.end(c, 'destroyed', Math.floor(Number(winner)), lines, Array.isArray(stats) ? stats.slice(0, 4) as SideSummary[] : undefined);
  }

  /** The host stopped sharing (they started an online match, say). */
  unshare(playerId: string): boolean {
    const c = this.byHost.get(playerId);
    if (!c) return false;
    this.end(c, 'left');
    return true;
  }

  /** The host's connection dropped: give them a while to come back before the game ends for its watchers. */
  hostGone(playerId: string): void {
    const c = this.byHost.get(playerId);
    if (!c) return;
    this.byHost.delete(playerId);
    if (c.host !== playerId) return;
    c.host = null;
    c.gone = setTimeout(() => this.end(c, 'left'), this.grace);
  }

  private end(c: Cast, reason: 'destroyed' | 'left', winner = -1, detail?: string[], stats?: SideSummary[]): void {
    if (this.casts.get(c.id) !== c) return;
    this.casts.delete(c.id);
    if (c.gone) clearTimeout(c.gone);
    if (c.host && this.byHost.get(c.host) === c) this.byHost.delete(c.host);
    const who = c.names.find((n) => n && !n.startsWith('Computer')) || 'The player';
    const msg: ServerMsg = { k: 'end', winner: Number.isFinite(winner) ? winner : -1, reason, detail: detail?.length ? detail : reason === 'left' ? [`${who} left the game.`] : undefined, ...(stats ? { stats } : {}) };
    for (const w of c.watchers) {
      this.byWatcher.delete(w);
      this.events.send(w, msg);
      this.events.finished(w);
    }
    c.watchers.clear();
  }

  /** Start watching a shared game. Returns its players' names, or null. */
  watch(playerId: string, game: string): string[] | null {
    const c = this.casts.get(game);
    if (!c || c.host === playerId || this.byHost.get(playerId) === c) return null;
    if (c.watchers.size >= MAX_WATCHERS && !c.watchers.has(playerId)) return null;
    this.unwatch(playerId);
    c.watchers.add(playerId);
    this.byWatcher.set(playerId, c);
    this.events.send(playerId, { k: 'spectate', game: c.id, seed: c.seed, players: c.names, ...c.shape });
    if (c.last) this.events.sendRaw(playerId, c.last);
    this.tellWatchers(c);
    return c.names;
  }

  unwatch(playerId: string): boolean {
    const c = this.byWatcher.get(playerId);
    if (!c) return false;
    this.byWatcher.delete(playerId);
    c.watchers.delete(playerId);
    this.tellWatchers(c);
    return true;
  }

  /** Tell the player and everyone watching who is watching. */
  private tellWatchers(c: Cast): void {
    const names = [...c.watchers].map((w) => this.events.nameOf?.(w) ?? 'Someone');
    const msg: ServerMsg = { k: 'watchers', n: names.length, names };
    if (c.host) this.events.send(c.host, msg);
    for (const w of c.watchers) this.events.send(w, msg);
  }

  /** Shared games, newest first, for the lobby's list of games to watch. */
  live(): LiveGame[] {
    const now = Date.now();
    return [...this.casts.values()].sort((a, b) => b.started - a.started).map((c) => ({
      id: c.id, players: c.names, title: c.shape.mission ? `${c.names.find((n) => n && !n.startsWith('Computer')) || 'Someone'}: ${missionById(c.shape.mission)?.name ?? 'Campaign'}` : castTitle(c),
      secs: Math.floor((now - c.started) / 1000), watchers: c.watchers.size, solo: true,
    }));
  }
}
