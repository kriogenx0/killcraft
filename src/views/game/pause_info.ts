// The game's details on the pause menu (Alex 2026-12-01: "Pausing should show game information. Such as
// computer difficulty, team colors, time elapsed. Map."): the map or mission, the time, every side with its
// colour and who plays it, and the settings the game was started with.
import { G, allied } from '../../game/state.ts';
import { AI_LEVEL, DAYNIGHT_MODES, FOG_MODES, MAPS, SHAPES, WEATHER_MODES, type Difficulty, type NamedMap } from '../../data/setup.ts';
import { MISSIONS, missionById } from '../../data/campaign.ts';
import { teamColors } from '../../data/team.ts';
import { formatTime } from './hud.ts';

export interface InfoContext {
  /** the side this screen plays (ignored while watching) */
  me: number;
  /** watching a game (AI vs AI, or someone else's online match) */
  watching: boolean;
  online: boolean;
  /** each side's player name (online), else null */
  names: (string | null | undefined)[] | null;
  /** a computer side's difficulty, null for a person or a computer without a town to run */
  level: (team: number) => Difficulty | null;
  dayNight: boolean;
  speed: number;
}

/** A side in the game: its colour, who plays it and how it's doing. */
export interface SideInfo { team: number; color: string; colorName: string; who: string; you: boolean; out: boolean }

export interface GameInfo {
  /** "Mirror Lake", or a campaign mission's name */
  title: string;
  /** what kind of game: "Campaign · Mission 3", "2v2 · Great Lake, snow" */
  sub: string;
  time: string;
  /** sides grouped by alliance, the player's own first */
  groups: SideInfo[][];
  /** "Fog: Reveal", "Weather: Storms"… */
  settings: string[];
}

const LAND_NAME = (): string | null => (G.snow ? 'snow' : G.desert ? 'desert' : G.forest ? 'forest' : null);

/** The map's name: a named map plays its own seed; anything else is its shape and map number. */
export function mapName(kind = G.map, seed = G.seed): string {
  const named = (Object.values(MAPS) as NamedMap[]).find((m) => m.kind === kind && m.seed === seed);
  return named ? named.name : `${SHAPES[kind]?.name ?? 'Classic'} #${seed}`;
}

/** Who plays a side, as a short label. */
const whoOf = (t: number, c: InfoContext): string => {
  const level = c.level(t), name = c.names?.[t];
  if (level) return `${AI_LEVEL[level].name} computer`;
  if (name) return name;
  if (t === c.me && !c.watching) return 'You';
  // a mission's scattered enemies have no town or computer player behind them
  if (missionById(G.mission)?.scatter && !G.human[t]) return 'Enemy camps';
  return G.human[t] ? 'Player' : 'Computer';
};

export function gameInfo(c: InfoContext): GameInfo {
  const sides = Array.from({ length: G.teams }, (_, t) => t).filter((t) => !G.absent?.[t]);
  const out = new Set((G.outLog ?? []).map((o) => o.team));
  const groups: SideInfo[][] = [];
  for (const t of sides) {
    const colors = teamColors(t);
    const side: SideInfo = { team: t, color: colors.m, colorName: colors.name, who: whoOf(t, c), you: t === c.me && !c.watching, out: out.has(t) };
    const g = groups.find((x) => allied(x[0].team, t));
    if (g) g.push(side); else groups.push([side]);
  }
  // the player's own side leads
  if (!c.watching) groups.sort((a, b) => Number(b.some((s) => s.you)) - Number(a.some((s) => s.you)));

  const mission = missionById(G.mission);
  const land = LAND_NAME();
  const shape = `${SHAPES[G.map]?.name ?? 'Classic'}${land ? `, ${land}` : ''}`;
  const format = groups.every((g) => g.length === 1) ? (groups.length === 2 ? '1v1' : `${groups.length}-way free-for-all`) : groups.map((g) => g.length).join('v');
  const kind = c.watching ? 'Watching' : c.online ? 'Online' : '';
  const title = mission ? mission.name : mapName();
  const sub = mission
    ? `Campaign · Mission ${MISSIONS.indexOf(mission) + 1}`
    : [kind, format, title.includes('#') ? (land ? land[0].toUpperCase() + land.slice(1) : '') : shape].filter(Boolean).join(' · ');

  const settings = [
    `Fog: ${FOG_MODES[G.fog]?.name ?? G.fog}`,
    `Weather: ${WEATHER_MODES[G.weather.mode]?.name ?? G.weather.mode}`,
    `Day & night: ${DAYNIGHT_MODES[c.dayNight ? 'cycle' : 'day'].name}`,
  ];
  if (G.seasons) settings.push('Seasons: On');
  if (!c.online && c.speed !== 1) settings.push(`Speed: ${c.speed}x`);
  return { title, sub, time: formatTime(G.gameT), groups, settings };
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] ?? ch));

/** Fill the pause menu's info box (only touches the page when something changed). */
export function renderPauseInfo(el: HTMLElement, c: InfoContext): void {
  const info = gameInfo(c);
  const side = (s: SideInfo) => `<li class="pause-info-side${s.out ? ' pause-info-side--out' : ''}${s.you ? ' pause-info-side--you' : ''}">`
    + `<i class="pause-info-swatch" style="background:${s.color}"></i>`
    + `<span class="pause-info-color">${esc(s.colorName)}</span>`
    + `<span class="pause-info-who">${esc(s.who)}${s.out ? ' <em>(out)</em>' : ''}</span></li>`;
  const html = `<div class="pause-info-head"><span class="pause-info-title">${esc(info.title)}</span><span class="pause-info-time" title="Time played"><small>Time</small> ${info.time}</span></div>`
    + `<div class="pause-info-sub">${esc(info.sub)}</div>`
    + `<div class="pause-info-sides">${info.groups.map((g) => `<ul>${g.map(side).join('')}</ul>`).join('<span class="pause-info-vs">vs</span>')}</div>`
    + `<div class="pause-info-settings">${info.settings.map((s) => `<span>${esc(s)}</span>`).join('')}</div>`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
