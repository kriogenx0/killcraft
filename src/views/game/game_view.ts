// The game view: wires the engine, renderer, sidebar, HUD and input to the page and runs the
// frame loop. Solo and AI-vs-AI games simulate here; online games draw what the server sends.
// The main menu (views/menu) loads this module, and three.js with it, only once a game starts.
import { assignEmblems } from '../../data/emblem.ts';
import { myEmblem } from '../../components/emblem/emblem.ts';
import { G, allied, hooks, teamGame } from '../../game/state.ts';
import { MH, MW, STEP, TS } from '../../game/const.ts';
import { AI_LEVEL, DEFAULT_SETUP, START_ARMY, START_RESOURCES, isDayNightMode, isLandPick, isMode, isWeatherMode, landStart, mapPickOf, mapPlay, matchOf, seatTeams, type Difficulty, type GameSetup } from '../../data/setup.ts';
import { CAMPAIGN_DONE, ageLimit, bannedIn, campaignDone, markWon, missionById, missionWorld, nextMission } from '../../data/campaign.ts';
import { initSnow3d, updateSnow3d } from './render3d/snow3d.ts';
import { updateSnowCover } from './render3d/snowcover3d.ts';
import { updateSeasons } from './render3d/seasons3d.ts';
import { SEASON_LEN, SEASON_NAMES, SEASON_SAY, WINTER, seasonName } from '../../game/seasons.ts';
import type { LockedMap } from '../../game/map_lock.ts';
import { teamColors } from '../../data/team.ts';
import { LAST_ERA } from '../../data/era.ts';
import { GOAL_TEXT, SEA_BANS, foesLeft, initWorld, outReasons, update } from '../../game/world.ts';
import { aiLogText, ais, setAiLevel } from '../../game/ai.ts';
import { noUpgrades } from '../../game/upgrade.ts';
import { emptyProduction } from '../../game/production.ts';
import { mapLayout, rebuildBlk } from '../../game/map.ts';
import { updFog } from '../../game/fog.ts';
import { updFx } from '../../game/fx.ts';
import { updProjs } from '../../game/combat.ts';
import { applyWeatherSnap, dropStone, floodNow, formStorm, startSnow, updWeather } from '../../game/weather.ts';
import { FLOOD_RISE } from '../../data/weather.ts';
import { updWildfire } from '../../game/wildfire.ts';
import { regrowTrees } from '../../game/economy.ts';
import { applyCommand } from '../../game/command.ts';
import { net } from '../../net/client.ts';
import { sidesTitle, type ServerMsg, type SideStock, type SnapMsg } from '../../net/protocol.ts';
import { applySnapshot, decodeOre, interpolate, resetSnapshots } from '../../net/snapshot.ts';
import { closeModal, openModal } from '../../components/modal/modal.ts';
import { ctx2d } from '../../util/canvas.ts';
import { afterPaint } from '../../util/paint.ts';
import { copyText, setupCopyButton } from '../../components/copy_button/copy_button.ts';
import { hostedGame, storedName, type Lobby } from '../lobby/lobby_view.ts';
import { captureWorld, restoreWorld } from '../../game/save.ts';
import { enterGameUrl, forgetGame, gameIdFromUrl, leaveGameUrl, loadGame, onlineKey, openSaves, pruneGames, rememberCurrent, rememberOnline, saveGame, type SavedGame } from './resume.ts';
import { savedDayNight, type Setup } from '../setup/setup_view.ts';
import { mountFullscreenButton } from './fullscreen.ts';
import { shareGame } from './cast.ts';
import { BUILDING, type BldType } from '../../data/building.ts';
import { canPlaceType } from '../../game/building.ts';
import { addBuilding, addUnit } from '../../game/entity.ts';
import { UNIT, type UnitType } from '../../data/unit.ts';
import { initTerrain } from './render/terrain.ts';
import { makeIcons } from './render/icon.ts';
import { drawMinimap, initFog } from './render/minimap.ts';
import { moodFor } from './render3d/mood.ts';
import { initScene, setMood, renderScene, resizeScene, dayNightOn, startDayNight, updateCamera, updateDayNight, viewFootprint } from './render3d/scene.ts';
import { clockText, darkness, hourAt, pinnedHour } from './render3d/daynight.ts';
import { animateWater, initWorld3d, refreshFog, refreshOre } from './render3d/world3d.ts';
import { updateCows3d } from './render3d/cows3d.ts';
import { updateUnicorns3d } from './render3d/unicorns3d.ts';
import { updateSheep3d } from './render3d/sheep3d.ts';
import { resetEntities3d, syncEntities } from './render3d/entities3d.ts';
import { initFx3d, updateFx3d } from './render3d/fx3d.ts';
import { initBlood3d, updateBlood3d } from './render3d/blood3d.ts';
import { initShake, shakeOn, toggleShake } from './render3d/shake.ts';
import { initBurning, updateBurning } from './render3d/burn3d.ts';
import { initShells3d, updateShells3d } from './render3d/shells3d.ts';
import { animatePortals3d, initPortals3d } from './render3d/portals3d.ts';
import { animateHellGate3d, initHellGate3d } from './render3d/hellgate3d.ts';
import { initWeather3d, updateWeather3d } from './render3d/weather3d.ts';
import { updateFlood3d } from './render3d/flood3d.ts';
import { updateAetherBeams, updateAetherGlows } from './render3d/aetherbeam3d.ts';
import { drawOverlay } from './render3d/overlay.ts';
import { difficultyLine, levelFromName, renderEndStats } from './end_stats.ts';
import { achieve } from '../../desktop/desktop.ts';
import { achievementsFor } from '../../desktop/achievements.ts';
import { renderPauseInfo } from './pause_info.ts';
import { summarize, type SideSummary } from '../../game/stats.ts';
import { formatTime, initHud, refreshHud, setSelection } from './hud.ts';
import { initSidebar, refreshSidebar } from './sidebar.ts';
import { initInput, scrollCamera, updatePlacement } from './input.ts';
import { updateFollow } from './follow_cam.ts';
import { initTouchBar, refreshTouchBar } from './touch_bar.ts';
import { initGroupBar, refreshGroupBar } from './group_bar.ts';
import { clearAlerts, initAlerts, pushAlert } from './alerts.ts';
import { ageMarkers, centerCam, clampCam, toggleBlood, V } from './view_state.ts';
import { initPerfHud, perfEnd, perfHudOn, perfLap, perfStart, togglePerfHud } from './perf.ts';
import { initPerfReport } from './perf_report.ts';
import { initSound, setSoundOn, setVolume, sound, uiSound, updateSound } from './sound/sound.ts';
import { stageBattle } from '../../sim/stage.ts';

/** The top bar's season icons: a flower, a full tree, a falling leaf, a snowflake. */
const SEASON_ICONS: Record<string, string> = {
  Spring: '<svg class="topbar-season-icon" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="6.5" r="3.5"/><circle cx="17.2" cy="10.3" r="3.5"/><circle cx="15.2" cy="16.4" r="3.5"/><circle cx="8.8" cy="16.4" r="3.5"/><circle cx="6.8" cy="10.3" r="3.5"/></g><circle cx="12" cy="11.8" r="2.6" fill="#ffd84a"/></svg>',
  Summer: '<svg class="topbar-season-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a6 6 0 0 0-5.7 4.2A5 5 0 0 0 5 16h14a5 5 0 0 0-1.3-9.8A6 6 0 0 0 12 2z" fill="currentColor"/><path d="M12 9v13M12 14l-3-2.5M12 12l3-2.5" stroke="#7a4a1e" stroke-width="2" stroke-linecap="round" fill="none"/></svg>',
  Autumn: '<svg class="topbar-season-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 3C10 3 4 8.5 4 15c0 2 .6 3.6 1.6 4.8L3.5 22l1.3 1.1 2.2-2.4C8.3 21.5 9.8 22 11.5 22 17.5 22 21 15 20 3z" fill="currentColor"/><path d="M6 20.5C9 15 12.5 11 17 7.5" stroke="#fff6" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>',
  Winter: '<svg class="topbar-season-icon" viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9 4l3 2.5L15 4M9 20l3-2.5 3 2.5M4 10.5l3.7-.7L6.6 6.2M20 13.5l-3.7.7 1.1 3.6M4 13.5l3.7.7-1.1 3.6M20 10.5l-3.7-.7 1.1-3.6"/></g></svg>',
};


const MAX_STEPS_PER_FRAME = 16;
const MESSAGE_TIME = 2600;
/** longest the loader waits for an online game's first snapshot before showing the map anyway */
const LOADER_MAX_MS = 10_000;
const FOG_INTERVAL = 0.2;
const RESIGN_CONFIRM = 3000;
const ORE_REFRESH = 0.5;
/** seconds between saves of a solo game (it's also saved when the page is hidden or closed) */
const SAVE_INTERVAL = 2;
/** seconds between tries at getting back into an online match after the connection drops: the computer
 * plays our side meanwhile, so keep trying (backing off to REJOIN_WAIT_MAX) for as long as the match runs */
const REJOIN_WAIT = 2;
const REJOIN_WAIT_MAX = 15;
/** tries at getting back to watching a game after the connection drops */
const REJOIN_TRIES = 6;
/**
 * After the server restarts (a deploy) or drops us mid-match, keep trying to get back into the game this
 * long: the new server picks a saved match up when its players return (it keeps them 15 minutes).
 */
const RESTART_WAIT_MS = 14 * 60_000;
/** the online game this tab is watching, so a refresh keeps watching it */
const WATCHING_KEY = 'killcraft.watching';

function watchedGame(): string | null {
  try { return sessionStorage.getItem(WATCHING_KEY); } catch { return null; }
}

function setWatchedGame(game: string | null): void {
  try { if (game) sessionStorage.setItem(WATCHING_KEY, game); else sessionStorage.removeItem(WATCHING_KEY); } catch { /* ignore */ }
}

/** A random UUID (crypto.randomUUID needs a secure context, so fall back to random bytes). */
function newGameId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function must<T extends Element>(root: Element, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

/** What the main menu hands the game: the lobby and new-game screens it already made. */
export interface GameDeps {
  lobby: Lobby;
  setup: Setup;
}

/**
 * What to do on mounting with no game picked from the menu: `resume` the game in the address
 * (a refresh), or `test` run the URL test options (see applyTestOptions).
 */
export type GameBoot = 'resume' | 'test' | null;

export interface GameView {
  /** a solo game or AI-vs-AI match from the new game screen */
  newSolo: (s: GameSetup, watch: boolean) => void;
  startOnline: (m: Extract<ServerMsg, { k: 'start' }>) => void;
  startSpectate: (m: Extract<ServerMsg, { k: 'spectate' }>) => void;
  /** server messages that came in while this module was loading */
  feed: (m: ServerMsg) => void;
  /** a solo game is under way (paused behind a menu, say) */
  playingSolo: () => boolean;
}

export function mountGameView(root: HTMLElement, deps: GameDeps, boot: GameBoot = null): GameView {
  const { lobby, setup } = deps;
  const setupEl = must<HTMLElement>(root, '.view-setup');
  root.classList.add('view-game--loaded');
  // ---- the loader ----
  // While a game is being set up only a loader shows (menu.scss), never the map it's replacing or the HUD.
  // `starting`: no game set up yet; `shownFrom`: when one was (online, it also waits for the first snapshot).
  let starting = boot === 'resume' || root.classList.contains('view-game--loading'), shownFrom = 0, snapSeen = false;
  if (starting) root.classList.add('view-game--loading');
  /** put the loader up until the next game is set up and drawn */
  const hold = () => { starting = true; shownFrom = 0; root.classList.add('view-game--loading'); };
  /** the game is set up: the loader goes after its first frame (online, once the server's first snapshot is in) */
  const ready = () => { starting = false; shownFrom = performance.now(); snapSeen = false; };
  /** after a frame is drawn: take the loader down if that frame showed the game, or a screen (a modal) took its place */
  const releaseLoader = () => {
    if (!root.classList.contains('view-game--loading')) return;
    const shown = !starting && V.started && (!V.online || snapSeen || performance.now() - shownFrom > LOADER_MAX_MS);
    if (!shown && !root.querySelector('.ui-modal--open')) return;
    starting = false;
    root.classList.remove('view-game--loading');
  };
  const canvas = must<HTMLCanvasElement>(root, '.game-canvas'), overlay = must<HTMLCanvasElement>(root, '.game-overlay'), og = ctx2d(overlay);
  const minimap = must<HTMLCanvasElement>(root, '.sidebar-minimap'), mg = ctx2d(minimap);
  const sidebar = must<HTMLElement>(root, '.sidebar'), topbar = must<HTMLElement>(root, '.topbar');
  const message = must<HTMLElement>(root, '.game-message');
  const goalsEl = must<HTMLElement>(root, '.game-goals');
  let goalsText = '';
  /** A campaign mission's goals: destroy the enemy (how much is left), plus its own (an Oil Well on Black Gold). */
  const showGoals = () => {
    const on = !!G.mission && !V.online && !G.demo && V.started;
    let html = '';
    if (on) {
      const n = foesLeft(), row = (done: boolean, text: string) => `<li class="game-goal${done ? ' game-goal--done' : ''}">${done ? '✓' : '○'} ${text}</li>`;
      html = [...G.goals.map((g) => row(G.goalsDone.includes(g), GOAL_TEXT[g])), row(n === 0, n === 0 ? 'Destroy the enemy' : `Destroy the enemy (${n} left)`)].join('');
    }
    if (html === goalsText) return;
    goalsText = html;
    goalsEl.innerHTML = html;
    goalsEl.hidden = !html;
  };
  /** "Disconnected", in the corner while our connection to an online game is down */
  const offline = must<HTMLElement>(root, '.game-offline');
  const setOffline = (on: boolean) => { offline.hidden = !on; };
  const startModal = must<HTMLElement>(root, '.game-start'), endModal = must<HTMLElement>(root, '.game-end');
  const speedBtn = must<HTMLButtonElement>(root, '.topbar-speed'), pauseBtn = must<HTMLButtonElement>(root, '.topbar-pause');
  const resignBtn = must<HTMLButtonElement>(root, '.topbar-resign'), againBtn = must<HTMLButtonElement>(root, '.game-end-again');
  const q = new URLSearchParams(location.search);
  const tod = pinnedHour(q.get('tod'));

  let errors = 0, messageTimer = 0, endReason = '', shownEnd = false, quitting = false;
  /** each side's record from the server, when an online game ends */
  let endStats: SideSummary[] | null = null;
  /** the server said it's restarting, or dropped us mid-match: if the game is then lost, say so rather than "Game over" */
  let serverRestarting = false, droppedMidGame = false, restartEnd = false, lostAt = 0;
  const pausedBox = must<HTMLElement>(root, '.game-paused'), timeEl = must<HTMLElement>(root, '.topbar-time');
  const clockEl = must<HTMLElement>(root, '.topbar-clock'), clockTextEl = must<HTMLElement>(root, '.topbar-clock-text');
  /** The time of day in the top bar, while day and night is on (touch the sun or moon on a phone to see the hour). */
  const showClock = (hour: number) => {
    const on = dayNightOn();
    if (clockEl.hidden === on) clockEl.hidden = !on;
    if (!on) return;
    const text = clockText(hour), night = darkness(hour) > 0.5;
    if (clockTextEl.textContent !== text) { clockTextEl.textContent = text; clockEl.title = `Time of day: ${text}`; }
    clockEl.classList.toggle('topbar-clock--night', night);
  };
  clockEl.addEventListener('click', () => show(`Time of day: ${clockTextEl.textContent}`));
  const seasonEl = must<HTMLElement>(root, '.topbar-season');
  /** The season in the top bar, while seasons pass. */
  const showSeason = () => {
    const name = seasonName();
    if (seasonEl.hidden === !!name) seasonEl.hidden = !name;
    if (name && seasonEl.dataset.season !== name) {
      // an icon and the name; phones show the icon alone (Alex, 2026-11-30), tap it for the name
      seasonEl.innerHTML = `${SEASON_ICONS[name]}<span class="topbar-season-text">${name}</span>`;
      seasonEl.dataset.season = name;
      seasonEl.title = `Season: ${name}. Seasons change every ${SEASON_LEN / 60} minutes.`;
      seasonEl.setAttribute('aria-label', `Season: ${name}`);
    }
  };
  seasonEl.addEventListener('click', () => { const name = seasonName(); if (name) show(SEASON_SAY[name]); });
  /** Every game gets a UUID when it starts (online games use the server's match id). */
  const setGameId = (id: string) => {
    root.dataset.gameId = id;
    for (const el of root.querySelectorAll<HTMLElement>('.game-id-text')) el.textContent = `Game ID ${id}`;
    timeEl.title = `Game ID ${id}`;
  };
  for (const b of root.querySelectorAll<HTMLButtonElement>('.game-id-copy')) setupCopyButton(b, () => root.dataset.gameId ?? '', 'Copy game ID');
  const show = (msg: string) => {
    message.textContent = msg;
    clearTimeout(messageTimer);
    messageTimer = window.setTimeout(() => { message.textContent = ''; }, MESSAGE_TIME);
  };
  hooks.notify = (team, msg) => { if (team === V.team && !G.demo) show(msg); };
  hooks.alert = (team, x, y, id, what) => { if (team === V.team) { V.pings.push({ x, y, t: 0 }); if (!G.demo) pushAlert(x, y, id, what); } };
  hooks.error = (err) => { console.error(err); root.dataset.errors = String(++errors); };
  initSound(); // after the hooks above: it listens alongside them
  initShake();

  /** Build everything drawn for the current map: terrain art, fog, and the 3D layers. */
  const setupWorldView = (daynight = isDayNightMode(q.get('daynight')) ? q.get('daynight') as 'cycle' | 'day' : savedDayNight()) => {
    initTerrain(G.seed);
    const mood = q.get('mood');
    setMood(moodFor(G.seed, mood ?? (G.snow ? 'winter' : G.desert ? 'desert' : null)));
    // day and night follows the game clock; a light picked with ?mood= stays put
    if (daynight === 'cycle' && !mood) startDayNight(G.snow ? 'snow' : G.desert ? 'desert' : null);
    initFog(refreshFog);
    initWorld3d();
    initPortals3d();
    initHellGate3d();
    initWeather3d();
    resetEntities3d();
    clearAlerts();
    initFx3d();
    initBlood3d();
    initBurning();
    initShells3d();
    initSnow3d();
  };

  G.reveal = q.has('reveal');
  initScene(canvas);
  initPerfReport();
  initWorld(q.has('seed') ? Number(q.get('seed')) : Math.floor(Math.random() * 1e6));
  // a game picked from the menu builds its own map right away; a refresh or test shows this one meanwhile
  if (boot) setupWorldView();
  makeIcons(V.team);
  initHud({
    credits: must(root, '.topbar-credits'), wood: must(root, '.topbar-wood'), oil: must(root, '.topbar-oil'), aether: must(root, '.topbar-aether'), power: must(root, '.topbar-power'), units: must(root, '.topbar-units'), time: must(root, '.topbar-time'),
    speed: speedBtn, pause: pauseBtn,
    details: must(root, '.selection-details'), commands: must(root, '.selection-commands'), tooltip: must(root, '.game-tooltip'), army: must(root, '.army-bar'), team: must(root, '.topbar-team'),
  });
  initSidebar(must(root, '.build-list--structure'), must(root, '.build-list--unit'), must(root, '.game-tooltip'));
  initInput(canvas, minimap);
  initTouchBar(root);
  initGroupBar(root);
  initAlerts(root);

  // phones: the radar floats over the map, so it lives outside the scrolling bottom panel (a fixed
  // element inside a scroller isn't drawn reliably on iOS); on wide screens it heads the sidebar
  const placeRadar = () => {
    const float = matchMedia('(max-width: 760px)').matches;
    if (float && minimap.parentElement !== root) root.insertBefore(minimap, sidebar);
    else if (!float && minimap.parentElement !== sidebar) sidebar.prepend(minimap);
    minimap.classList.toggle('sidebar-minimap--float', float);
  };
  const resize = () => {
    placeRadar();
    V.vw = window.innerWidth;
    V.vh = window.innerHeight;
    V.topH = topbar.offsetHeight;
    // the sidebar docks right on wide screens and at the bottom on narrow ones
    // (a spectator with nothing selected has no panel on phones: the map takes the whole screen)
    const r = sidebar.getBoundingClientRect(), gone = r.width === 0 && r.height === 0, right = !gone && r.left > V.vw / 2;
    V.viewW = Math.max(1, Math.round(right ? r.left : V.vw));
    V.viewH = Math.max(1, Math.round(right || gone ? V.vh : r.top));
    if (V.viewW === overlay.width && V.viewH === overlay.height) return;
    resizeScene(V.viewW, V.viewH);
    overlay.width = V.viewW;
    overlay.height = V.viewH;
    clampCam();
    // resizing clears the canvas, so draw again now rather than show a blank frame
    try { updateCamera(); renderScene(); drawOverlay(og); } catch (err) { hooks.error(err); }
  };
  window.addEventListener('resize', resize);
  new ResizeObserver(resize).observe(sidebar);
  resize();
  /** The winning side's names: one team, or every team allied with it ("Blue and Green"). */
  const winners = (team: number): string => Array.from({ length: G.teams }, (_, t) => t)
    .filter((t) => !G.absent?.[t] && allied(t, team)).map((t) => watchingNames?.[t] || onlineNames?.[t] || teamColors(t).name).join(' and ');
  const home = (team: number) => {
    // no Town Hall (an army mission): look at the army, which may float off the shore (Fleet Command)
    const own = G.ents.some((e) => !e.dead && e.team === team && e.kind === 'bld') ? [] : G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit');
    if (own.length) { centerCam(own.reduce((a, e) => a + e.x, 0) / own.length, own.reduce((a, e) => a + e.y, 0) / own.length); return; }
    const [x, y] = mapLayout().yards[team];
    centerCam((x + 1.5) * TS, (y + 1.5) * TS);
  };
  home(V.team);

  // ---- solo and AI vs AI ----
  /** Start a game against the computer (or, with `demo`, a computer-only match to watch) with these settings. */
  const startSolo = (demo: boolean, s: GameSetup = DEFAULT_SETUP, locked: LockedMap | null = null) => {
    hold();
    setOffline(false);
    closeModal(startModal);
    const mission = demo ? null : missionById(s.mission);
    // against the computer you get a random colour and corner each game (a campaign mission keeps its own)
    const teamOf = demo || mission ? undefined : seatTeams(s.mode, s.side);
    const me = teamOf?.[0] ?? 0;
    const { teams, ally, absent, levels } = matchOf(s, demo, teamOf);
    // the named map picked on the New game screen gives the shape, land and map number (a campaign mission has its own)
    const play = mission ? null : mapPlay(s.map, s.seed, s.land);
    const land = play ? { map: play.map, ...landStart(play.terrain, s.seasons === 'on') } : {};
    // your emblem on your side; each computer one nobody else has
    const emblems = assignEmblems(Array.from({ length: teams }, (_, t) => (t === me && !demo ? myEmblem() : null)));
    initWorld(play?.seed ?? s.seed ?? Math.floor(Math.random() * 1e6), teams, { share: START_RESOURCES[s.resources].share, units: START_ARMY[s.army].units, ally, absent, fog: s.fog, weather: s.weather, emblems, ...land, ...(mission ? missionWorld(mission) : {}), locked });
    G.mission = mission?.id ?? null;
    // spectators see the whole map, so they can follow and inspect every side
    Object.assign(G, { demo, visualOnly: false, viewer: me, human: Array.from({ length: teams }, (_, t) => t === me && !demo), reveal: q.has('reveal') || demo || s.fog === 'off' });
    ais.forEach((a, t) => {
      const level = levels[t];
      // a mission's scattered enemies have no town to run: they just stand their ground
      a.on = t < teams && !G.human[t] && !!level && !mission?.scatter;
      if (!a.on || !level) return;
      setAiLevel(level, t);
      const bonus = AI_LEVEL[level].bonus;
      if (bonus !== 1) { G.credits[t] = Math.round(G.credits[t] * bonus); G.wood[t] = Math.round(G.wood[t] * bonus); }
    });
    updFog();
    resetWatchers();
    setGameId(newGameId());
    enterGameUrl(root.dataset.gameId ?? '');
    if (boot !== 'test') rememberCurrent(root.dataset.gameId ?? '');
    // a campaign mission keeps the player's own choice from the New game screen
    setupWorldView(mission ? savedDayNight() : s.daynight);
    makeIcons(me);
    Object.assign(V, { team: me, online: false, sel: [], mode: null, markers: [], pings: [], paused: false, speed: s.speed, started: true });
    (document.activeElement as HTMLElement | null)?.blur?.(); // keys go to the game, not a closed dialog's field
    home(me);
    setSelection([]);
    ready();
    saveNow();
    share();
    void pruneGames().catch(() => {});
    if (mission) show(`${mission.name}: ${ageLimit(mission)}`);
  };

  /** List the game this screen runs so anyone can watch it (not the test options' games). */
  const share = () => { if (boot !== 'test' && root.dataset.gameId) shareGame(root.dataset.gameId); };

  /** Save the solo game in progress, so a refresh comes back to it. */
  const saveNow = () => {
    const id = root.dataset.gameId;
    if (!id || !V.started || V.online || G.over || quitting) return;
    const g: SavedGame = { id, savedAt: Date.now(), world: captureWorld(), view: { team: V.team, speed: V.speed, paused: V.paused, cam: { ...V.cam } } };
    saveGame(g).catch((err) => console.warn('Could not save the game', err));
  };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

  /** Pick a saved solo game back up. */
  const resumeSolo = (g: SavedGame) => {
    closeModal(startModal);
    const w = g.world.g as { seed: number; teams: number };
    initWorld(w.seed, w.teams);
    if (!restoreWorld(g.world)) return false;
    // a campaign game saved under older rules plays on under the mission's rules now
    const mission = missionById(G.mission);
    if (mission) {
      G.banned = [...bannedIn(mission), ...(mission.sea ? [] : SEA_BANS)];
      G.wild = !!mission.wild;
      // and anything the mission doesn't allow yet goes (a game from before the unlock rules)
      const banned = G.ents.filter((e) => G.banned.includes(e.type));
      for (const e of banned) G.byId.delete(e.id);
      G.ents = G.ents.filter((e) => !banned.includes(e));
      for (const e of G.ents) if (e.wild && mission.guards?.includes(e.type as UnitType)) e.wild.guard = true;
      if (!mission.wild) {
        const gone = G.ents.filter((e) => e.type === 'aether' || (!!e.wild && !mission.guards?.includes(e.type as UnitType)));
        for (const e of gone) G.byId.delete(e.id);
        G.ents = G.ents.filter((e) => !gone.includes(e));
        G.respawns = [];
      }
    }
    rebuildBlk();
    updFog();
    resetWatchers();
    setGameId(g.id);
    rememberCurrent(g.id);
    setupWorldView();
    makeIcons(g.view.team);
    Object.assign(V, { team: g.view.team, online: false, sel: [], mode: null, markers: [], pings: [], paused: g.view.paused, speed: g.view.speed, started: true });
    Object.assign(V.cam, g.view.cam);
    clampCam();
    setSelection([]);
    ready();
    share();
    return true;
  };

  // ---- online ----
  /** the players' names while watching an online match (team order), else null */
  let watchingNames: string[] | null = null;
  /** every side's player in an online team game (names, or "Computer (Hard)"), else null */
  let onlineNames: string[] | null = null;
  const setStock = (team: number, s: SideStock) => {
    G.credits[team] = s.credits;
    G.wood[team] = s.wood ?? 0;
    G.oil[team] = s.oil ?? 0;
    G.aether[team] = s.aether ?? 0;
    G.aetherFound[team] = !!s.aetherFound;
    G.ward[team] = !!s.ward;
    G.mech[team] = !!s.mech;
    G.spells[team] = s.spells ?? [];
    G.rally[team] = s.rally ?? null;
    G.era[team] = s.era ?? 0;
    G.heal[team] = s.heal ?? 0;
    G.upg[team] = { ...noUpgrades(), ...s.upg };
    G.prod[team] = { ...emptyProduction(), ...s.prod };
  };
  const onSnapshot = (s: SnapMsg) => {
    G.gameT = s.t;
    // someone watching gets every side's stock; a player only their own
    if (s.sides) s.sides.forEach((side, team) => { if (team < G.teams) setStock(team, side); });
    else setStock(V.team, s);
    snapSeen = true;
    if (s.ore) decodeOre(s.ore);
    applyWeatherSnap(s.wx);
    applySnapshot(s.ents, s.ev, (ev) => {
      if (ev[0] === 'm') show(ev[1]);
      else if (ev[0] === 's') { const st = G.weather.storms.find((w) => Math.hypot(w.x - ev[1], w.y - ev[2]) <= w.r + TS); dropStone(ev[1], ev[2], st); }
      else if (ev[0] === 'a') { V.pings.push({ x: ev[1], y: ev[2], t: 0 }); G.lastAlert = { x: ev[1], y: ev[2] }; pushAlert(ev[1], ev[2], ev[3], ev[4]); }
    });
  };

  // ---- who is watching (their names, shown in the top bar) ----
  const watchersBtn = must<HTMLButtonElement>(root, '.topbar-watchers'), watchersCount = must<HTMLElement>(root, '.topbar-watchers-count');
  /** who's watching now, and whether we've heard the first list since this game started (a spectator's first list includes themselves) */
  let watcherList: string[] = [], watcherHeard = false;
  const watchersText = () => (watcherList.length ? `Watching: ${watcherList.join(', ')}` : 'Nobody is watching');
  const showWatchers = () => {
    watchersBtn.hidden = !watcherList.length;
    watchersCount.textContent = String(watcherList.length);
    watchersBtn.title = watchersText();
  };
  watchersBtn.addEventListener('click', () => show(watchersText()));
  const resetWatchers = () => { watcherList = []; watcherHeard = false; showWatchers(); };
  const onWatchers = (names: string[]) => {
    const left = [...watcherList], came: string[] = [];
    for (const n of names) { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1); else came.push(n); }
    const first = !watcherHeard;
    watcherList = names.slice();
    watcherHeard = true;
    showWatchers();
    if (first && watchingNames) return; // our own arrival
    const who = (a: string[]) => (a.length > 2 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a.join(' and '));
    if (came.length) show(`${who(came)} ${came.length === 1 ? 'is' : 'are'} watching${watchingNames ? '' : ' your game'}`);
    else if (left.length) show(`${who(left)} stopped watching`);
  };

  const onGameMessage = (m: ServerMsg) => {
    if (m.k === 'watchers') { onWatchers(m.names ?? []); return; } // a game run here (shared) or online
    setOffline(false); // hearing from the server: we're connected
    if (m.k === 'restarting') { serverRestarting = true; lostAt = Date.now(); if (V.online && V.started && !G.over) show('The server is restarting for an update. Reconnecting…'); return; }
    if (m.k === 'nogame') { rejoinFailed('That game has ended.'); return; }
    if (!V.online) return;
    if (m.k === 'notice' && V.started) show(m.msg);
    if (m.k === 'snap') onSnapshot(m);
    else if (m.k === 'end' && !G.over) {
      G.over = true;
      G.winner = m.winner;
      endStats = m.stats ?? null;
      setWatchedGame(null);
      const loser = watchingNames?.[1 - m.winner] ?? 'A player', won = m.winner >= 0 && allied(m.winner, V.team);
      if (watchingNames) endReason = m.reason === 'left' ? `${loser} left the game.` : m.reason === 'resigned' ? `${loser} surrendered.` : '';
      else endReason = m.reason === 'left' ? (won ? 'Your opponent left the game.' : 'You left the game.')
        : m.reason === 'resigned' ? (won ? 'Your opponent surrendered.' : 'You surrendered.') : '';
      if (m.detail?.length) endReason = m.detail.join(' '); // the server knows best why it ended
    }
  };
  net.onMessage(onGameMessage);
  net.onClose(() => {
    // a game the server loses after dropping us mid-match went down with a server restart (a deploy)
    if (V.online && V.started && !G.over) { setOffline(true); if (!droppedMidGame) lostAt = Date.now(); droppedMidGame = true; }
    // the computer plays our side on the server until we're back: keep trying to get back in
    // (a failed reconnect closes too: that try already lined up the next)
    if (V.online && V.started && !G.over && !rejoinPending) {
      if (watchingNames) rewatch(root.dataset.gameId ?? '', REJOIN_TRIES);
      else rejoin(root.dataset.gameId ?? '', 0);
    }
  });

  /** Lost the connection while watching: connect again and carry on watching. */
  const rewatch = (id: string, tries: number) => {
    show('Connection lost. Reconnecting…');
    const attempt = rejoining = window.setTimeout(() => {
      net.connect(storedName()).then(() => net.send({ k: 'watch', game: id }), () => {
        if (attempt !== rejoining) return;
        if (tries > 1) rewatch(id, tries - 1);
        else rejoinFailed('Lost connection to the game server.');
      });
    }, REJOIN_WAIT * 1000);
  };

  /**
   * Get back into an online match (after a refresh or a dropped connection) with the key the server gave
   * us. A refresh tries once (`tries` 1); a drop mid-game keeps trying (`tries` 0) until the server answers.
   */
  let rejoining = 0, rejoinPending = false;
  const rejoin = (id: string, tries: number, wait = REJOIN_WAIT) => {
    const key = onlineKey(id);
    if (!key) { rejoinFailed('Lost connection to the game server.'); return; }
    show(V.started ? 'Connection lost. The computer is playing for you while we reconnect…' : 'Rejoining your game…');
    rejoinPending = true;
    const attempt = rejoining = window.setTimeout(() => {
      net.connect(storedName()).then(() => { rejoinPending = false; net.send({ k: 'rejoin', game: id, key }); }, () => {
        if (attempt !== rejoining || G.over) { rejoinPending = false; return; }
        if (tries !== 1) rejoin(id, Math.max(0, tries - 1), Math.min(REJOIN_WAIT_MAX, wait * 1.5));
        else rejoinFailed('Lost connection to the game server.');
      });
    }, V.started ? wait * 1000 : 0);
  };
  const rejoinFailed = (why: string) => {
    clearTimeout(rejoining);
    rejoinPending = false;
    const id = root.dataset.gameId ?? gameIdFromUrl();
    // a restart or a dropped connection never ends the game here: keep trying to get back in
    if (V.online && V.started && !G.over && !watchingNames && (serverRestarting || droppedMidGame) && Date.now() - lostAt < RESTART_WAIT_MS) {
      show('The server is restarting. Reconnecting to your game…');
      rejoin(id ?? '', 0, REJOIN_WAIT_MAX);
      return;
    }
    setOffline(false);
    const restarted = V.online && V.started && !G.over && !watchingNames && (serverRestarting || droppedMidGame);
    if (id && !restarted) void forgetGame(id).catch(() => {}); // keep the key, so Reconnect can try again
    if (V.online && V.started && !G.over) {
      G.over = true;
      G.winner = -1;
      restartEnd = serverRestarting || droppedMidGame;
      endReason = restartEnd ? 'The game server restarted for an update and could not get this game back. Reconnect to try again.' : why;
      if (restartEnd) againBtn.textContent = 'Reconnect';
      return;
    }
    leaveGameUrl();
    openModal(startModal);
    show(why);
  };

  const startOnline = (m: Extract<ServerMsg, { k: 'start' }>) => {
    // back in after a dropped connection: carry on in view (a refresh or a new match waits behind the loader)
    if (!(V.started && V.online && m.game && root.dataset.gameId === m.game)) hold();
    closeModal(startModal);
    serverRestarting = droppedMidGame = restartEnd = false; // in (or back in) a running match
    if (root.dataset.gameId !== m.game) resetWatchers();
    watchingNames = null;
    setWatchedGame(null);
    V.online = true;
    V.team = m.team;
    initWorld(m.seed, m.teams ?? 2, { ally: m.ally, absent: m.absent, fog: m.fog, weather: m.weather, map: m.map, emblems: m.emblems, ...landStart(m.terrain, !!m.seasons) });
    for (const a of ais) a.on = false;
    G.reveal = q.has('reveal') || m.fog === 'off'; // not left over from a match watched before
    onlineNames = m.names ?? null;
    setGameId(m.game ?? newGameId());
    if (m.game) {
      if (m.key) { rememberOnline(m.game, m.key); rememberCurrent(m.game); }
      enterGameUrl(m.game);
    }
    // the server owns every unit and building: start empty and fill in from snapshots
    Object.assign(G, { ents: [], projs: [], fx: [], decals: [], demo: false, visualOnly: true, viewer: m.team, human: Array.from({ length: G.teams }, (_, t) => t === m.team) });
    G.byId.clear();
    rebuildBlk();
    resetSnapshots();
    setupWorldView();
    makeIcons(m.team);
    Object.assign(V, { sel: [], mode: null, markers: [], pings: [], paused: false, speed: 1, started: true });
    (document.activeElement as HTMLElement | null)?.blur?.(); // the lobby's name box would swallow every key
    root.classList.add('view-game--online');
    resignBtn.hidden = false;
    speedBtn.hidden = true;
    pauseBtn.hidden = false; // opens the game menu (online games never pause)
    V.menu = false;
    againBtn.textContent = 'Back to lobby';
    home(m.team);
    setSelection([]);
    ready();
    const mates = (m.names ?? []).filter((n, t) => n && t !== m.team && allied(t, m.team));
    const you = mates.length ? `you & ${mates.join(' & ')}` : 'you';
    show(m.resumed ? `Back in your game: ${you} vs ${m.opponent}` : `Match found: ${you} vs ${m.opponent}`);
  };

  /** Watch an online match under way: the whole map, every side's stock, and nothing to order. */
  const startSpectate = (m: Extract<ServerMsg, { k: 'spectate' }>) => {
    const again = V.online && V.started && watchingNames && root.dataset.gameId === m.game;
    watchingNames = m.players;
    setWatchedGame(m.game);
    if (again) { show('Back to watching'); return; } // reconnected: snapshots carry on
    resetWatchers();
    hold();
    closeModal(startModal);
    // a campaign mission someone plays in their browser: its map comes from the mission's saved map
    const mission = m.solo ? missionById(m.mission) : null;
    if (!mission) { watchWorld(m, null); return; }
    fetch(`/campaign/${mission.id}.json`).then((r) => (r.ok ? r.json() as Promise<LockedMap> : null)).catch(() => null)
      .then((locked) => { if (watchingNames === m.players) watchWorld(m, locked); });
  };
  const watchWorld = (m: Extract<ServerMsg, { k: 'spectate' }>, locked: LockedMap | null) => {
    V.online = true;
    V.team = 0;
    const mission = m.solo ? missionById(m.mission) : null;
    // a game from someone's browser names its land itself; a server match by its terrain
    const land = m.solo ? { snow: !!m.snow, desert: !!m.desert, forest: !!m.forest, seasons: !!m.seasons } : landStart(m.terrain, !!m.seasons);
    initWorld(m.seed, m.teams ?? 2, { ally: m.ally, absent: m.absent, weather: m.weather, map: m.map, emblems: m.emblems, ...land, ...(mission ? { ...missionWorld(mission), locked } : {}) });
    for (const a of ais) a.on = false;
    setGameId(m.game);
    enterGameUrl(m.game);
    Object.assign(G, { ents: [], projs: [], fx: [], decals: [], demo: true, reveal: true, visualOnly: true, viewer: 0, human: Array.from({ length: G.teams }, () => false) });
    G.byId.clear();
    rebuildBlk();
    resetSnapshots();
    updFog();
    setupWorldView();
    makeIcons(0);
    Object.assign(V, { sel: [], mode: null, markers: [], pings: [], paused: false, speed: 1, started: true });
    (document.activeElement as HTMLElement | null)?.blur?.();
    root.classList.add('view-game--online', 'view-game--watching');
    resignBtn.hidden = false;
    resignBtn.textContent = 'Leave';
    resignBtn.title = 'Stop watching and go back to the lobby';
    speedBtn.hidden = true;
    pauseBtn.hidden = false; // opens the game menu (online games never pause)
    V.menu = false;
    againBtn.textContent = 'Back to lobby';
    // between the two bases, pulled back
    const [a, b] = mapLayout().yards;
    centerCam(((a[0] + b[0]) / 2 + 1.5) * TS, ((a[1] + b[1]) / 2 + 1.5) * TS);
    setSelection([]);
    ready();
    show(`Watching ${sidesTitle(m.players.map((p, t) => (p ? `${p} (${teamColors(t).name})` : '')), m.ally)}`);
  };

  /** A game from the new game screen. */
  const newSolo = (s: GameSetup, watch: boolean) => {
    // a new game from the pause menu replaces the paused one: drop its save and its address
    if (V.started && !V.online) {
      const old = root.dataset.gameId;
      if (old) void forgetGame(old).catch(() => {});
      delete root.dataset.gameId;
      leaveGameUrl();
    }
    const mission = watch ? null : missionById(s.mission);
    hold(); // and let it paint before setting the game up blocks the page (a mission also waits for its map)
    if (!mission) { afterPaint(() => startSolo(watch, s)); return; }
    // a campaign mission plays its saved map (game/map_lock.ts); without it, the map from its seed
    fetch(`/campaign/${mission.id}.json`).then((r) => (r.ok ? r.json() as Promise<LockedMap> : null)).catch(() => null)
      .then((locked) => startSolo(false, s, locked));
  };
  const pausedTitle = must<HTMLElement>(root, '.game-paused-title'), pausedNote = must<HTMLElement>(root, '.game-paused-note');
  const pausedNew = must<HTMLButtonElement>(root, '.game-paused-new'), pausedResume = must<HTMLButtonElement>(root, '.game-paused-resume');
  const pauseInfo = must<HTMLElement>(root, '.pause-info');
  /** each computer's difficulty: an online match names its computers "Computer (Hard)", a solo game asks the AI */
  const levelOf = (t: number): Difficulty | null => {
    const names = watchingNames ?? onlineNames;
    return G.absent?.[t] ? null : names ? levelFromName(names[t]) : ais[t]?.on && !G.human[t] ? ais[t].level : null;
  };
  must(root, '.game-paused-resume').addEventListener('click', () => { V.paused = false; V.menu = false; });
  // what each computer player decided and why (Alex: logs to see why things happen); online, the computers run on the server
  const computerLog = () => [`Killcraft ${__APP_COMMIT__} · Game ID ${root.dataset.gameId ?? '?'} · ${Math.round(G.gameT)}s in`, V.online ? '(online game: the computer players run on the server, so their log is not here)' : '', aiLogText((t) => teamColors(t).name)].filter(Boolean).join('\n');
  (window as unknown as { killcraftLog: () => string }).killcraftLog = computerLog;
  const logBtn = must<HTMLButtonElement>(root, '.game-paused-log');
  logBtn.addEventListener('click', async () => { show(await copyText(computerLog()) ? 'Computer log copied' : "Couldn't copy the log"); });
  // Blood on or off, remembered on this device (Alex 2026-11-30: lots of blood, with a way to disable it)
  const bloodBtn = must<HTMLButtonElement>(root, '.game-paused-blood');
  const showBlood = () => { bloodBtn.textContent = V.blood ? 'Blood: On' : 'Blood: Off'; bloodBtn.setAttribute('aria-pressed', String(V.blood)); };
  showBlood();
  bloodBtn.addEventListener('click', () => { toggleBlood(); showBlood(); });
  // heavy blasts shake the view, unless this device turned it off
  const shakeBtn = must<HTMLButtonElement>(root, '.game-paused-shake');
  const showShake = () => { shakeBtn.textContent = shakeOn() ? 'Screen shake: On' : 'Screen shake: Off'; shakeBtn.setAttribute('aria-pressed', String(shakeOn())); };
  showShake();
  shakeBtn.addEventListener('click', () => { toggleShake(); showShake(); });
  // a live readout of frame rate, game speed and what each frame costs, remembered on this device
  // (to screenshot when a game runs slowly, so the numbers can be sent along)
  const perfBtn = must<HTMLButtonElement>(root, '.game-paused-perf');
  const showPerf = () => { perfBtn.textContent = perfHudOn() ? 'Performance: On' : 'Performance: Off'; perfBtn.setAttribute('aria-pressed', String(perfHudOn())); };
  initPerfHud(root);
  showPerf();
  perfBtn.addEventListener('click', () => { togglePerfHud(); showPerf(); });
  // Sound on or off and how loud, remembered on this device
  const soundBtn = must<HTMLButtonElement>(root, '.game-paused-sound'), volume = must<HTMLInputElement>(root, '.game-paused-volume');
  const showSound = () => { soundBtn.textContent = sound.on ? 'Sound: On' : 'Sound: Off'; soundBtn.setAttribute('aria-pressed', String(sound.on)); volume.disabled = !sound.on; };
  volume.value = String(Math.round(sound.volume * 100));
  showSound();
  soundBtn.addEventListener('click', () => { setSoundOn(!sound.on); showSound(); });
  volume.addEventListener('input', () => setVolume(Number(volume.value) / 100));
  volume.addEventListener('change', () => uiSound('select', 1)); // a click at the new loudness
  must(root, '.game-paused-new').addEventListener('click', () => { V.paused = true; setup.open(false); });
  // End Game: a second tap confirms, then the game is dropped (save and address) for the main menu
  const quitBtn = must<HTMLButtonElement>(root, '.game-paused-quit');
  let quitArmed = 0;
  quitBtn.addEventListener('click', () => {
    if (Date.now() - quitArmed >= RESIGN_CONFIRM) {
      quitArmed = Date.now();
      quitBtn.textContent = 'Tap again to end';
      setTimeout(() => { quitBtn.textContent = 'End Game'; }, RESIGN_CONFIRM);
      return;
    }
    const id = root.dataset.gameId;
    quitting = true; // no autosave brings it back on the way out
    const leave = () => { location.href = '/'; };
    if (id) forgetGame(id).then(leave, leave); else leave();
  });

  /** A game's address with nothing of ours behind it: a game we were hosting (refreshed), or a friend's invite link. */
  const openGameLink = (id: string) => {
    delete root.dataset.gameId;
    lobby.open(hostedGame() === id ? { host: id } : { join: id });
  };
  // after a restart, reloading the game's page tries to rejoin it once more
  againBtn.addEventListener('click', () => { if (restartEnd) location.reload(); else location.href = V.online ? '/?online' : G.mission && !G.demo ? '/?campaign' : '/'; });
  // Back from a game's address leaves the game for the start screen (a solo game stays saved there)
  window.addEventListener('popstate', () => { if (V.started && gameIdFromUrl() !== root.dataset.gameId) location.reload(); });
  pauseBtn.addEventListener('click', () => { if (V.online) V.menu = !V.menu; else V.paused = !V.paused; });
  mountFullscreenButton(must<HTMLButtonElement>(root, '.topbar-fullscreen'));
  speedBtn.addEventListener('click', () => { V.speed = V.speed >= 4 ? 0.5 : V.speed * 2; });
  let resignArmed = 0;
  resignBtn.addEventListener('click', () => {
    if (watchingNames) { net.send({ k: 'unwatch' }); setWatchedGame(null); location.href = '/?online'; return; }
    // two clicks so a stray tap doesn't end the game
    if (Date.now() - resignArmed < RESIGN_CONFIRM) { net.send({ k: 'resign' }); return; }
    resignArmed = Date.now();
    resignBtn.textContent = 'Confirm?';
    setTimeout(() => { resignBtn.textContent = 'Surrender'; }, RESIGN_CONFIRM);
  });

  openSaves();
  const resumeId = boot === 'resume' ? gameIdFromUrl() : null;
  if (resumeId) {
    // a refresh of a game's address: rejoin the online match, or load the saved solo game
    closeModal(startModal);
    root.dataset.gameId = resumeId;
    if (onlineKey(resumeId)) rejoin(resumeId, 1);
    else if (watchedGame() === resumeId) lobby.open({ watch: resumeId, named: true });
    else {
      loadGame(resumeId).then(
        (g) => { if (!g) openGameLink(resumeId); else if (!resumeSolo(g)) rejoinFailed('That game has ended.'); },
        () => openGameLink(resumeId),
      );
    }
  } else if (boot === 'test') applyTestOptions(q, startSolo);

  let last = performance.now(), acc = 0, fogT = 0, oreT = 0, savedAt = performance.now();
  const frame = (t: number) => {
    requestAnimationFrame(frame);
    perfStart();
    const dt = Math.min(0.1, (t - last) / 1000 || 0);
    last = t;
    if (V.online) {
      if (V.started && !G.over) {
        interpolate(dt);
        updWeather(dt);
        updWildfire(dt);
        updProjs(dt);
        updFx(dt);
        ageMarkers(dt);
        fogT -= dt;
        if (fogT <= 0) { fogT = FOG_INTERVAL; updFog(); regrowTrees(FOG_INTERVAL); }
      }
    } else if (V.started && !V.paused && !G.over) {
      acc += dt * V.speed;
      let n = 0;
      while (acc >= STEP && n < MAX_STEPS_PER_FRAME) { update(STEP); acc -= STEP; n++; }
      if (n >= MAX_STEPS_PER_FRAME) acc = 0;
      ageMarkers(dt * V.speed);
      perfLap('sim', n);
    }
    const showPaused = V.started && (V.online ? V.menu : V.paused) && !G.over && !setupEl.classList.contains('ui-modal--open');
    if (pausedBox.hidden === showPaused) {
      pausedBox.hidden = !showPaused;
      // online the game runs on: the same menu, as game info, without New Game or End Game (Surrender is in the top bar)
      pausedTitle.textContent = V.online ? 'Game info' : 'Paused';
      pausedNote.hidden = !V.online;
      pausedNew.hidden = quitBtn.hidden = V.online;
      pausedResume.textContent = V.online ? 'Close' : 'Resume';
    }
    if (showPaused) {
      const names = watchingNames ?? onlineNames;
      renderPauseInfo(pauseInfo, { me: V.team, watching: G.demo || !!watchingNames, online: V.online, names, level: levelOf, dayNight: dayNightOn(), speed: V.speed });
    }
    if (!V.online && V.started && !G.over) {
      // real time, not game time: a slow machine still saves every few seconds
      if (t - savedAt >= SAVE_INTERVAL * 1000) { savedAt = t; saveNow(); }
    }
    if (G.over && !shownEnd) {
      shownEnd = true;
      if (!G.demo && !watchingNames && G.winner >= 0) uiSound(allied(G.winner, V.team) ? 'victory' : 'defeat', 0.9);
      // a game this screen ran: say who was knocked out, when and why
      if (!endReason && !V.online) endReason = outReasons((t) => `${watchingNames?.[t] ?? teamColors(t).name}${t === V.team && !G.demo ? ' (you)' : ''}`).join(' ');
      if (root.dataset.gameId && !restartEnd) void forgetGame(root.dataset.gameId).catch(() => {});
      must(root, '.game-result').textContent = G.demo ? (G.winner < 0 ? 'Draw' : `${winners(G.winner)} ${teamGame() ? 'win' : 'wins'}`) : G.winner >= 0 && allied(G.winner, V.team) ? 'Victory' : G.winner < 0 ? (restartEnd ? 'Restarting Server' : 'Game over') : 'Defeat';
      // a campaign mission: a win opens the next one, and Play again goes back to the mission list
      const mission = !V.online && !G.demo ? missionById(G.mission) : null;
      let missionNote = '';
      if (mission) {
        const won = G.winner >= 0 && allied(G.winner, V.team), next = nextMission(mission.id);
        if (won) markWon(mission.id);
        missionNote = won ? (next ? `Mission complete. ${next.name} is unlocked.` : 'Mission complete. That was the last mission!') : 'Mission failed. Try it again from the campaign.';
        againBtn.textContent = 'Campaign';
        // the last mission won with every other one: the whole campaign is done (Alex: a congratulations)
        if (won && !next && campaignDone()) must(root, '.game-result').textContent = 'Campaign complete!';
      }
      const congrats = must<HTMLElement>(root, '.game-end-congrats');
      congrats.hidden = !(mission && !nextMission(mission.id) && G.winner >= 0 && allied(G.winner, V.team) && campaignDone());
      congrats.textContent = congrats.hidden ? '' : CAMPAIGN_DONE;
      must(root, '.game-end-time').textContent = [missionNote, endReason, `Time ${formatTime(G.gameT)}`].filter(Boolean).join(' ');
      // each computer's difficulty: an online match names its computers "Computer (Hard)", a solo game asks the AI
      const names = watchingNames ?? onlineNames;
      const vs = must<HTMLElement>(root, '.game-end-vs');
      vs.textContent = difficultyLine(G.teams, levelOf, V.team, G.demo || !!watchingNames, allied);
      vs.hidden = !vs.textContent;
      const sideName = (t: number) => `${names?.[t] || teamColors(t).name}${t === V.team && !G.demo && !watchingNames ? ' (you)' : ''}`;
      // under each computer's name, its difficulty (an online computer's name "Computer (Hard)" already says it)
      const sideLevel = (t: number) => { const l = levelOf(t); return l && !levelFromName(names?.[t]) ? AI_LEVEL[l].name : ''; };
      renderEndStats(must(root, '.game-end-stats'), V.online ? endStats : summarize(), sideName, G.winner, sideLevel);
      // the desktop (Steam) build unlocks achievements; in a browser this does nothing
      if (!G.demo && !watchingNames) {
        const foes = Array.from({ length: G.teams }, (_, t) => t).filter((t) => !allied(t, V.team)).map(levelOf).filter((l): l is Difficulty => !!l);
        for (const id of achievementsFor({ won: G.winner >= 0 && allied(G.winner, V.team), online: !!V.online, mission: mission?.id, campaignDone: !!mission && campaignDone(), foes, time: G.gameT })) achieve(id);
      }
      resignBtn.hidden = true;
      openModal(endModal);
    }
    scrollCamera(dt);
    clampCam();
    updateFollow(dt);
    updatePlacement((tx, ty) => V.mode?.t === 'place' && canPlaceType(V.mode.type, tx, ty, V.team), (t) => BUILDING[t as BldType].size);
    canvas.classList.toggle('game-canvas--targeting', !!V.mode);
    oreT -= dt;
    if (oreT <= 0) { oreT = ORE_REFRESH; refreshOre(); showGoals(); }
    try {
      const hour = tod ?? hourAt(G.gameT);
      updateDayNight(hour);
      showClock(hour);
      showSeason();
      updateCamera();
      syncEntities(dt);
      updateCows3d();
      updateUnicorns3d();
      updateSheep3d();
      updateFx3d();
      updateBlood3d();
      updateSnow3d(V.paused ? 0 : dt);
      updateSnowCover();
      updateSeasons();
      updateShells3d(V.paused ? 0 : dt);
      updateBurning(V.paused ? 0 : dt);
      animatePortals3d(dt);
      animateHellGate3d(dt);
      updateWeather3d(V.paused ? 0 : dt);
      updateSound(dt);
      updateFlood3d();
      updateAetherBeams();
      updateAetherGlows();
      animateWater(dt);
      perfLap('scene');
      renderScene();
      perfLap('draw');
      drawOverlay(og);
      drawMinimap(mg, viewFootprint());
      refreshHud();
      refreshSidebar();
      refreshTouchBar();
      refreshGroupBar();
      perfLap('ui');
    } catch (err) {
      hooks.error(err);
    }
    releaseLoader();
    perfEnd(!V.online && V.started && !V.paused && !G.over, V.speed);
  };
  requestAnimationFrame(frame);

  return { newSolo, startOnline, startSpectate, feed: onGameMessage, playingSolo: () => V.started && !V.online && !G.over };
}

/**
 * Lay out one of every structure (and a row of every unit) for your side near the middle of the
 * map, to look at the models: ?showcase, or ?showcase=units / ?showcase=buildings.
 */
function showcase(what: string): void {
  ais.forEach((a) => { a.on = false; });
  const free = (tx: number, ty: number, s: number) => {
    for (let y = ty - 1; y <= ty + s; y++) for (let x = tx - 1; x <= tx + s; x++) if (x < 0 || y < 0 || x >= MW || y >= MH || G.blk[y * MW + x] || G.terr[y * MW + x] !== 0) return false;
    return true;
  };
  let tx = 16, ty = 22;
  if (what !== 'units')
    for (const type of Object.keys(BUILDING) as BldType[]) {
      const s = BUILDING[type].size;
      for (let tries = 0; tries < 400 && !free(tx, ty, s); tries++) { tx += 1; if (tx > 48) { tx = 16; ty += 1; } }
      if (!free(tx, ty, s)) continue;
      addBuilding(type, V.team, tx, ty, false);
      tx += s + 1;
      if (tx > 46) { tx = 16; ty += 4; }
    }
  if (what === 'buildings') return;
  ty += 4;
  (Object.keys(UNIT) as UnitType[]).forEach((type, i) => {
    const u = addUnit(type, V.team, (18 + (i % 12) * 1.5) * TS, (ty + Math.floor(i / 12) * 1.5) * TS);
    u.face = u.tface = Math.PI / 2;
  });
}

/**
 * URL options for testing: ?seed=N map seed, ?auto start a solo game, ?demo AI vs AI, ?online open
 * the lobby (?online=quick also joins quick match), ?join=ID open the lobby and join that game (invite links), ?sim=S simulate S seconds before the first frame, ?stress=N give every side N more last-age troops marching on the middle, ?perf record frame timings on window.__perf, ?quality=0..3 hold the graphics at one level (0 best) instead of adapting, ?reveal no fog, ?cam=x,y center on a
 * tile, ?view=yaw,pitch,dist camera angle in degrees and distance in tiles, ?sel=type select up to six
 * of your units of that type, ?queue=a,b start building these, ?era=N start your side in age N,
 * ?showcase put one of everything near the middle, ?mood=morning|midday|afternoon|evening the light, ?armor=N
 * your Armory armour upgrades at level N, ?damage=0.5,0.3,0.1 your buildings' health in turn (fires).
 * New game settings for ?auto and ?demo: ?ai=easy|normal|hard|brutal, ?foes=3 (free-for-all), ?mode=1v1|2v2|ffa, ?res=low|high, ?army=squad|army,
 * ?map=random or a named map (data/setup.ts MAPS, e.g. redgorge) or shape (canyons), ?terrain=grass|forest|snow|desert plays it in that land, ?seasons seasons pass (and ?season=spring|summer|autumn|winter[,0..1] jumps to that point in the year), ?fog=reveal|regrow|off, ?weather=storms|rain|off, ?daynight=cycle|day, ?tod=dawn|morning|noon|afternoon|evening|dusk|night|0..1 hold the hour of the day, ?speed=2, ?side=0..3|random which team you play (default 0), ?storm=hail|meteor a storm forms right away, ?flood a flood is warned of (?flood=peak: at its height) (and ?rain pours now, ?snow starts snowing, ?snowcover=0..1 lays that much snow).
 */
function testSetup(q: URLSearchParams): GameSetup {
  // test pages play Greenvale (the classic grassland map) unless ?map=, ?terrain= or ?seasons ask for another
  const s: GameSetup = { ...DEFAULT_SETUP, seed: null, map: 'greenvale' };
  const map = mapPickOf(q.get('map')), terrain = q.get('terrain');
  if (map) s.map = map;
  if (isLandPick(terrain)) s.land = terrain;
  if (q.has('seasons')) s.seasons = 'on';
  const ai = q.get('ai'), res = q.get('res'), army = q.get('army');
  if (ai && ai in AI_LEVEL) s.seats = [0, 1, 2, 3].map(() => ai as Difficulty);
  if (res && res in START_RESOURCES) s.resources = res as GameSetup['resources'];
  if (army && army in START_ARMY) s.army = army as GameSetup['army'];
  if (q.get('foes') === '3') s.mode = 'ffa';
  const mode = q.get('mode');
  if (isMode(mode)) s.mode = mode;
  const fog = q.get('fog');
  if (fog === 'off' || fog === 'regrow' || fog === 'reveal') s.fog = fog;
  const weather = q.get('weather');
  if (isWeatherMode(weather)) s.weather = weather;
  const daynight = q.get('daynight');
  if (isDayNightMode(daynight)) s.daynight = daynight;
  if (q.has('speed')) s.speed = Number(q.get('speed')) || 1;
  if (q.has('seed')) s.seed = Number(q.get('seed')) || null;
  // test pages play as Blue in the first corner unless ?side=N (0..3) or ?side=random asks otherwise
  const side = q.get('side');
  s.side = side === 'random' ? undefined : Number(side) || 0;
  return s;
}

function applyTestOptions(q: URLSearchParams, startSolo: (demo: boolean, s?: GameSetup) => void): void {
  if (q.has('demo') || q.has('auto')) startSolo(q.has('demo'), testSetup(q));
  if (q.has('era')) G.era[V.team] = Math.max(0, Math.min(LAST_ERA, Number(q.get('era')) || 0));
  if (q.has('showcase')) showcase(q.get('showcase') ?? '');
  const dmg = (q.get('damage') ?? '').split(',').map(Number).filter((f) => f > 0);
  if (dmg.length) G.ents.filter((e) => e.kind === 'bld' && e.team === V.team).forEach((e, i) => { e.hp = e.maxhp * dmg[i % dmg.length]; });
  const armor = Number(q.get('armor'));
  if (armor > 0 && G.upg[V.team]) G.upg[V.team].infArmor = G.upg[V.team].vehArmor = Math.min(3, armor);
  for (const type of (q.get('queue') ?? '').split(',').filter(Boolean)) applyCommand(V.team, { c: 'build', type: type as never });
  const storm = q.get('storm');
  if (storm === 'hail' || storm === 'meteor') formStorm(storm);
  // ?flood: a flood is warned of now (?flood=peak: already at its height)
  if (q.has('flood') && floodNow() && q.get('flood') === 'peak' && G.weather.flood) G.weather.flood.at = G.gameT - FLOOD_RISE;
  if (q.has('rain')) { G.weather.raining = true; G.weather.rain = 1; G.weather.rainT = G.gameT + 120; }
  if (q.has('snow')) startSnow();
  // ?season=autumn,0.5: jump the seasons to that point in the year (a winter one starts under snow)
  const [sn, sf] = (q.get('season') ?? '').split(',');
  const si = SEASON_NAMES.findIndex((n) => n.toLowerCase() === sn);
  if (si >= 0 && G.seasons) {
    G.seasonShift = (si + Math.min(0.99, Number(sf) || 0)) * SEASON_LEN - G.gameT;
    if (si === WINTER) G.weather.snow = 1;
  }
  const cover = Number(q.get('snowcover'));
  if (q.has('snowcover') && cover >= 0) G.weather.snow = Math.min(1, cover);
  const sim = Number(q.get('sim') ?? 0) / STEP;
  for (let i = 0; i < sim && !G.over; i++) update(STEP);
  // ?stress=N: every side gets N more troops in the last age, marching on the middle (performance tests)
  if (Number(q.get('stress')) > 0) stageBattle(Number(q.get('stress')));
  const cam = q.get('cam');
  if (cam) {
    const [x, y] = cam.split(',').map(Number);
    centerCam(x * TS, y * TS);
  }
  // camera angle: ?view=yawDegrees,pitchDegrees,distanceTiles
  const view = q.get('view');
  if (view) {
    const [yaw, pitch, dist] = view.split(',').map(Number);
    Object.assign(V.cam, { yaw: (yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180, dist });
    clampCam();
  }
  const sel = q.get('sel');
  if (sel) setSelection(G.ents.filter((e) => e.team === V.team && e.type === sel).slice(0, 6));
}
