// Choices for a new game against the computer (the setup screen), and what each computer difficulty
// means. Difficulty changes how the computer plays (how often it thinks, how many Workers it keeps,
// how fast it trains and builds, how big its army gets, and how early and how big it attacks). Easy
// and Normal also work slower than a player can (pace); Brutal works faster and gets a head start: half
// again as much starting ore and wood.
import type { UnitType } from './unit.ts';

export type Difficulty = 'easy' | 'normal' | 'hard' | 'brutal';

export interface AiLevel {
  name: string;
  desc: string;
  /** seconds between decisions: its reaction time to attacks, idle troops and an empty queue */
  think: number;
  /** army size of the first attack wave, and how much bigger each later wave gets */
  firstWave: number;
  waveStep: number;
  /** no attack waves before this many seconds (it still defends) */
  firstAttack: number;
  /** the same in a campaign mission, whose ramp stays gentle (the values before 2026-11-30) */
  campaignAttack: number;
  /** Workers on the ore per refinery, and the most Workers it keeps */
  workers: number;
  maxWorkers: number;
  /** Harvesters per refinery in the Modern age */
  harvesters: number;
  /** building sites it keeps going at once when the bank is deep */
  sites: number;
  /** troops it queues at the Barracks at once (two more with a deep bank) */
  queue: number;
  /** the most fighting units it keeps */
  armyCap: number;
  /** enemy units this close to its base (tiles) pull its army back to defend */
  defendRange: number;
  /** starting ore and wood, as a share of the normal amount */
  bonus: number;
  /** how fast its Barracks, factories, research and building sites work (1 = full speed) */
  pace: number;
  /**
   * Raids between the main waves (Alex, 2026-11-29: "Playing Hard, I expect more base attacks"; 2026-11-30:
   * "I'm not getting attacked by computer enough", so every level but Brutal raids now): a small party of
   * this many troops goes for the enemy's Workers and outlying buildings every `raidEvery` seconds from
   * the first attack time on (0 = no raids). Off in the campaign.
   */
  raidEvery: number;
  raidSize: number;
  /** after this many seconds without a wave out, the next goes with what it has (at least half the planned wave; 0 = waits for the full wave) */
  restless: number;
  /** below this many fighters, troops come before the structure it is saving for (0 = never) */
  minArmy: number;
}

export const AI_LEVEL: Record<Difficulty, AiLevel> = {
  easy: {
    name: 'Easy', desc: 'Slow to react and to build, a small economy and at most 8 troops. Leaves you alone for 9 minutes, then visits every few minutes in small groups.',
    think: 3, firstWave: 3, waveStep: 1, firstAttack: 540, campaignAttack: 720, workers: 2, maxWorkers: 6, harvesters: 1, sites: 1, queue: 1, armyCap: 8, defendRange: 9, bonus: 1, pace: 0.5, raidEvery: 210, raidSize: 2, restless: 300, minArmy: 0,
  },
  normal: {
    name: 'Normal', desc: 'A relaxed opponent. Builds slower than you can and keeps at most 25 troops. Gives you 6 minutes, then raids your Workers now and then and attacks every few minutes.',
    think: 2, firstWave: 5, waveStep: 1, firstAttack: 360, campaignAttack: 480, workers: 3, maxWorkers: 11, harvesters: 2, sites: 1, queue: 1, armyCap: 25, defendRange: 11, bonus: 1, pace: 0.7, raidEvery: 140, raidSize: 2, restless: 240, minArmy: 0,
  },
  hard: {
    name: 'Hard', desc: 'Reacts fast, runs a bigger economy, builds three sites at once, raids your Workers and outer buildings from 3½ minutes and attacks in larger waves every couple of minutes.',
    think: 1, firstWave: 6, waveStep: 2, firstAttack: 210, campaignAttack: 240, workers: 4, maxWorkers: 16, harvesters: 3, sites: 3, queue: 2, armyCap: 50, defendRange: 16, bonus: 1, pace: 0.75, raidEvery: 70, raidSize: 3, restless: 150, minArmy: 10,
  },
  brutal: {
    name: 'Brutal', desc: 'Plays like Hard but builds much faster, runs a bigger economy, starts with 50% more ore and wood, and attacks in bigger waves after 2 minutes.',
    think: 0.5, firstWave: 10, waveStep: 4, firstAttack: 120, campaignAttack: 120, workers: 5, maxWorkers: 26, harvesters: 4, sites: 4, queue: 3, armyCap: 80, defendRange: 18, bonus: 1.5, pace: 1.3, raidEvery: 0, raidSize: 0, restless: 0, minArmy: 0,
  },
};

export type StartResources = 'low' | 'standard' | 'high';
/** Starting ore and wood, as a share of the normal amount. */
export const START_RESOURCES: Record<StartResources, { name: string; share: number }> = {
  low: { name: 'Low', share: 0.5 },
  standard: { name: 'Standard', share: 1 },
  high: { name: 'High', share: 2 },
};

export type StartArmy = 'workers' | 'squad' | 'army';
/** What each side starts with beside its Town Hall. */
export const START_ARMY: Record<StartArmy, { name: string; desc: string; units: UnitType[] }> = {
  workers: { name: '2 Workers', desc: 'Two Workers and nothing else.', units: ['worker', 'worker'] },
  squad: { name: 'Squad', desc: 'Two Workers, two Footmen, a Crossbowman and a Knight.', units: ['worker', 'worker', 'swordsman', 'swordsman', 'crossbowman', 'knight'] },
  army: { name: 'Army', desc: 'Four Workers, two Footmen, two Crossbowmen and two Knights.', units: ['worker', 'worker', 'worker', 'worker', 'swordsman', 'swordsman', 'crossbowman', 'crossbowman', 'knight', 'knight'] },
};

/** How the sides line up: one against one, two teams of two (allies share sight and win together), or everyone for themselves. */
export type Mode = '1v1' | '2v2' | 'ffa';
export const MODES: Record<Mode, { name: string; short: string; desc: string; teams: number; ally: number[] }> = {
  '1v1': { name: 'One vs one', short: '1v1', desc: 'You against one computer.', teams: 2, ally: [0, 1] },
  '2v2': { name: 'Two vs two', short: '2v2', desc: 'Two teams of two. Allies share what they see, never fight each other and win together.', teams: 4, ally: [0, 1, 0, 1] },
  ffa: { name: 'Free-for-all', short: 'FFA', desc: 'Four sides, one base in each corner, everyone for themselves.', teams: 4, ally: [0, 1, 2, 3] },
};
export const isMode = (m: unknown): m is Mode => typeof m === 'string' && m in MODES;

/** Who sits in a seat: a computer at a difficulty, or nobody (the corner stays empty). */
export type SeatPick = Difficulty | 'closed';
export const isSeatPick = (v: unknown): v is SeatPick => v === 'closed' || (typeof v === 'string' && v in AI_LEVEL);

/**
 * Can a match be played with these seats closed? There must be at least two sides with someone on them.
 * `closed[t]` is true for an empty seat.
 */
export function playable(mode: Mode, closed: readonly boolean[]): boolean {
  const m = MODES[mode], sides = new Set<number>();
  for (let t = 0; t < m.teams; t++) if (!closed[t]) sides.add(m.ally[t]);
  return sides.size >= 2;
}

/** Seats in the order the setup screens list them: your side first, then the other side (2v2 pairs seats 0+2 and 1+3). */
export const seatOrder = (mode: Mode): number[] => (mode === '1v1' ? [0, 1] : mode === '2v2' ? [0, 2, 1, 3] : [0, 1, 2, 3]);

/**
 * Fog of war (Alex, 2026-11-25): Reveal (the default) keeps ground fully visible once explored, enemy
 * troops included; Regrow is the classic fog: explored ground stays mapped with the buildings on it,
 * but enemy troops show only while your side can see them; Off shows the whole map.
 */
export type FogMode = 'reveal' | 'regrow' | 'off';
export const FOG_MODES: Record<FogMode, { name: string; desc: string }> = {
  reveal: { name: 'Reveal', desc: 'Once you have explored ground it stays visible, enemy troops and all.' },
  regrow: { name: 'Regrow', desc: 'Explored ground stays mapped, but fog grows back over it: enemy troops show only while you can see them.' },
  off: { name: 'Off', desc: 'No fog: see the whole map.' },
};
export const isFogMode = (v: unknown): v is FogMode => typeof v === 'string' && v in FOG_MODES;

/**
 * Weather (Alex, 2026-11-27, data/weather.ts): Storms (the default) brings passing rain and, rarely, a
 * hailstorm or meteor shower that sweeps across the map; Rain keeps only the harmless rain; Off is clear skies.
 */
export type WeatherMode = 'storms' | 'rain' | 'off';
export const WEATHER_MODES: Record<WeatherMode, { name: string; desc: string }> = {
  storms: { name: 'Storms', desc: 'Passing rain, and now and then a hailstorm or meteor shower that sweeps across the map and hurts everything under it.' },
  rain: { name: 'Rain', desc: 'Passing rain only: it looks good and puts fires out, and never does harm.' },
  off: { name: 'Off', desc: 'Clear skies all game.' },
};
export const isWeatherMode = (v: unknown): v is WeatherMode => typeof v === 'string' && v in WEATHER_MODES;

/**
 * Day and night (Alex, 2026-11-27, views/game/render3d/daynight.ts): Cycle runs dawn, day, dusk and
 * night with the sun moving across the sky; Day keeps the map's own fixed light. Only changes the look.
 */
export type DayNightMode = 'cycle' | 'day';
export const DAYNIGHT_MODES: Record<DayNightMode, { name: string; desc: string }> = {
  cycle: { name: 'Cycle', desc: 'Dawn, day, dusk and night come round every 20 minutes, and the sun moves so shadows move with it. Only the look changes.' },
  day: { name: 'Always day', desc: 'A fixed daylight all game.' },
};
export const isDayNightMode = (v: unknown): v is DayNightMode => typeof v === 'string' && v in DAYNIGHT_MODES;

/**
 * Map shapes (Alex, 2026-11-30: "More maps"): every map keeps the bases in the corners and the usual
 * ore, oil and woods (data/map.ts), and its ground is drawn from the map number in its own shape
 * (game/map.ts). Players pick a named map (MAPS below), which is one shape in one land.
 */
export type MapKind = 'classic' | 'canyons' | 'lake' | 'rivers' | 'highlands' | 'plains' | 'coast' | 'islands' | 'strait' | 'inland' | 'swamp';
export const SHAPES: Record<MapKind, { name: string; desc: string }> = {
  classic: { name: 'Classic', desc: 'Rolling hills with lakes, a river or a sea now and then, and cliffs to climb.' },
  canyons: { name: 'Canyons', desc: 'Long walls of rock across the middle, crossed only by a few narrow passes.' },
  lake: { name: 'Great Lake', desc: 'A lake rings the middle of the map; the island in it, rich in ore and oil, is reached by shallow fords.' },
  rivers: { name: 'Twin Rivers', desc: 'Two rivers between the bases, waded at a handful of fords.' },
  highlands: { name: 'Highlands', desc: 'Broken high ground: many cliffs and plateaus, climbed by ramps.' },
  plains: { name: 'Open Plains', desc: 'Flat and open with few trees and no water in the way: armies meet fast.' },
  coast: { name: 'Coastline', desc: 'A big map: one broad land between the bases with open ocean beyond its coasts, oil offshore for a Shipyard\'s Work Boats, and room for warships.' },
  islands: { name: 'Islands', desc: 'A big map: every base on its own island, a rich island in the middle and ore on islets between: troops cross by transport, or fly. No Gate of Hell.' },
  strait: { name: 'Strait', desc: 'A big map: a sea strait splits the sides, crossed on foot only at one narrow neck of land in the middle. Ships rule the water.' },
  inland: { name: 'Inland Sea', desc: 'A big map: a wide sea fills the middle, ringed by land, with rich islands out in it. No Gate of Hell.' },
  swamp: { name: 'Swamp', desc: 'A big, flat, watery map: wide shallows to wade, deep channels for boats, palm hummocks, and the sea beyond.' },
};
export const MAP_KINDS = Object.keys(SHAPES) as MapKind[];
/** The shapes with a sea for ships (bigger maps, with Shipyards). */
export const SEA_SHAPES: readonly MapKind[] = ['coast', 'islands', 'strait', 'inland', 'swamp'];
export const isMapKind = (v: unknown): v is MapKind => typeof v === 'string' && v in SHAPES;
/**
 * Terrain (Alex, 2026-11-30: "Add desert terrain option"): Grassland is the green land; Snow is the
 * campaign's winter look; Desert is sand and dunes, with palms and cacti for wood, oases, mesas, and
 * blowing sand in place of rain.
 */
export type TerrainMode = 'grass' | 'forest' | 'snow' | 'desert';
export const TERRAINS: Record<TerrainMode, { name: string; desc: string }> = {
  grass: { name: 'Grassland', desc: 'Green fields and woods.' },
  forest: { name: 'Forest', desc: 'Thick woods everywhere: plenty of wood, and armies wind their way between the trees.' },
  snow: { name: 'Snow', desc: 'A winter land under snow, with snow falling.' },
  desert: { name: 'Desert', desc: 'Sand and dunes, palms and cacti for wood, oases and mesas. Sand blows in place of rain, and sandstorms in place of hail.' },
};
export const isTerrainMode = (v: unknown): v is TerrainMode => typeof v === 'string' && v in TERRAINS;
/**
 * Land (Alex, 2026-11-30: "any map could be snow, desert, forest"): play a named map in its own land,
 * or in any other.
 */
export type LandPick = 'map' | TerrainMode;
export const LANDS: Record<LandPick, { name: string; desc: string }> = { map: { name: "Map's own", desc: 'The land the map comes in.' }, ...TERRAINS };
export const isLandPick = (v: unknown): v is LandPick => v === 'map' || isTerrainMode(v);
/**
 * Seasons (Alex, 2026-11-30: "Could even go through seasons slowly"): spring, summer, autumn and winter
 * pass over a long game. Leaves turn in autumn, snow lies all winter and thaws in spring
 * (game/seasons.ts). Only on green land: a snowy or desert map stays as it is.
 */
export type SeasonsMode = 'off' | 'on';
export const SEASONS_MODES: Record<SeasonsMode, { name: string; desc: string }> = {
  off: { name: 'Off', desc: 'The land stays in its season all game.' },
  on: { name: 'On', desc: 'Spring, summer, autumn and winter pass, 8 minutes each: leaves turn in autumn, snow lies all winter and slows troops, and thaws in spring. Green land only.' },
};
export const isSeasonsMode = (v: unknown): v is SeasonsMode => v === 'off' || v === 'on';


/**
 * The maps to pick from (Alex, 2026-11-30: "Lets make an actual list of maps the user can select, each
 * with names"). Each is one shape in one land with its own map number, so a named map is the same
 * map every time (a typed map number makes a variant of it). Random is any shape and land, new each game.
 */
export interface NamedMap { name: string; desc: string; kind: MapKind; terrain: TerrainMode; seed: number }
export const MAPS = {
  greenvale: { name: 'Greenvale', kind: 'classic', terrain: 'grass', seed: 1201, desc: 'Rolling green hills with woods, lakes and a few cliffs. The all-round map.' },
  frostfield: { name: 'Frostfield', kind: 'classic', terrain: 'snow', seed: 3307, desc: 'Rolling hills under deep snow, with frozen woods and lakes.' },
  dustbasin: { name: 'Dust Basin', kind: 'classic', terrain: 'desert', seed: 5150, desc: 'Sandy hills and mesas with palm-ringed oases. Sandstorms blow through.' },
  brokenridge: { name: 'Broken Ridge', kind: 'canyons', terrain: 'grass', seed: 2718, desc: 'Long rock walls across green country, crossed only at a few narrow passes.' },
  redgorge: { name: 'Red Gorge', kind: 'canyons', terrain: 'desert', seed: 4096, desc: 'Red sandstone canyons split the desert. Hold the passes.' },
  mirrorlake: { name: 'Mirror Lake', kind: 'lake', terrain: 'grass', seed: 1618, desc: 'A lake rings the middle. Its island is rich in ore and oil and reached by shallow fords.' },
  oasiscrown: { name: 'Oasis Crown', kind: 'lake', terrain: 'desert', seed: 7777, desc: 'A great oasis in the desert, with a rich island at its heart reached by fords.' },
  icebound: { name: 'Icebound Lake', kind: 'lake', terrain: 'snow', seed: 9001, desc: 'A frozen country around a ringed lake, with a rich island in the middle.' },
  twinfords: { name: 'Twin Fords', kind: 'rivers', terrain: 'grass', seed: 1414, desc: 'Two rivers between the bases, waded at a handful of fords.' },
  deltasands: { name: 'Delta Sands', kind: 'rivers', terrain: 'desert', seed: 6022, desc: 'Two rivers wind through the sand. Palms line the banks; cross at the fords.' },
  crags: { name: 'Highland Crags', kind: 'highlands', terrain: 'grass', seed: 8128, desc: 'Broken high ground: many cliffs and plateaus, climbed by ramps.' },
  frozenpeaks: { name: 'Frozen Peaks', kind: 'highlands', terrain: 'snow', seed: 2047, desc: 'Snowy cliffs and plateaus. Hold the high ground and the ramps up to it.' },
  steppe: { name: 'Open Steppe', kind: 'plains', terrain: 'grass', seed: 3141, desc: 'Flat and open grassland with few trees and no water in the way: armies meet fast.' },
  saltflats: { name: 'Salt Flats', kind: 'plains', terrain: 'desert', seed: 5772, desc: 'Flat open desert with nowhere to hide. Short, fierce games.' },
  deepwood: { name: 'Deepwood', kind: 'classic', terrain: 'forest', seed: 6174, desc: 'Rolling hills under thick forest. Wood for everyone, and few open fields to fight in.' },
  wildfords: { name: 'Wildwood Fords', kind: 'rivers', terrain: 'forest', seed: 2357, desc: 'Two rivers through deep woods, crossed at a handful of fords.' },
  harbor: { name: 'Harbor Coast', kind: 'coast', terrain: 'grass', seed: 4242, desc: 'A big coastal map: one broad land between the bases, open ocean beyond, oil offshore for a Shipyard, and room for warships.' },
  florida: { name: 'Florida', kind: 'swamp', terrain: 'grass', seed: 3050, desc: 'Swamp country: palms and hummocks among wide shallows that slow troops, deep channels for boats, and the open sea on the coasts. Lots of water.' },
  narrows: { name: 'The Narrows', kind: 'strait', terrain: 'grass', seed: 1588, desc: 'A sea strait between the sides, crossed on foot only at one narrow neck of land. Hold the neck, or land troops by sea.' },
  frozenstrait: { name: 'Frozen Strait', kind: 'strait', terrain: 'snow', seed: 7071, desc: 'A cold strait between snowy shores, crossed on foot at one neck of land.' },
  inlandsea: { name: 'Inland Sea', kind: 'inland', terrain: 'grass', seed: 2925, desc: 'A wide sea in the middle with rich islands out in it, and the bases round its shores.' },
  sunkensea: { name: 'Sunken Sea', kind: 'inland', terrain: 'desert', seed: 8086, desc: 'A sea in the desert: sandy shores round a wide blue middle with rich islands to take by boat.' },
  pirateisles: { name: 'Pirate Isles', kind: 'islands', terrain: 'desert', seed: 6502, desc: 'Sandy islands with palms, every base on its own. Cross by transport, or fly.' },
  archipelago: { name: 'Archipelago', kind: 'islands', terrain: 'grass', seed: 1066, desc: 'A big map of islands: every base on its own, a rich one in the middle and ore on islets between. Cross by transport, or fly. No Gate of Hell.' },
} satisfies Record<string, NamedMap>;
export type MapId = keyof typeof MAPS;
export const MAP_IDS = Object.keys(MAPS) as MapId[];
export const isMapId = (v: unknown): v is MapId => typeof v === 'string' && v in MAPS;
/** A setup's map choice: a named map, or 'random'. */
export type MapPick = MapId | 'random';
export const RANDOM_MAP = { name: 'Random', desc: 'Any shape and land, with a new layout every game.' };
/** A saved or linked map choice, taking a shape's id (from before maps had names) as its first named map. */
export function mapPickOf(v: unknown): MapPick | null {
  if (v === 'random' || isMapId(v)) return v;
  if (isMapKind(v)) return MAP_IDS.find((id) => MAPS[id].kind === v) ?? null;
  return null;
}
export const isMapPick = (v: unknown): v is MapPick => v === 'random' || isMapId(v);
/**
 * Play styles (Alex, 2026-11-30: "Since any map can be any terrain, lets not organize the maps by
 * terrain, but rather play styles"): the map picker's groups, by what each shape makes the game about.
 */
export const MAP_STYLES: { name: string; desc: string; kinds: MapKind[] }[] = [
  { name: 'All-round', desc: 'A bit of everything: woods, lakes, hills and open ground.', kinds: ['classic'] },
  { name: 'Open battle', desc: 'Flat and open: armies meet fast, short fierce games.', kinds: ['plains'] },
  { name: 'Chokepoints', desc: 'Walls, rivers or a strait between the sides, crossed at a few passes. Hold them.', kinds: ['canyons', 'rivers', 'strait'] },
  { name: 'King of the hill', desc: 'Rich ground or high ground in the middle to take and hold.', kinds: ['lake', 'highlands'] },
  { name: 'Naval', desc: 'Lots of water: Shipyards, boats and landings decide it.', kinds: ['coast', 'swamp', 'inland', 'islands'] },
];
/** The named maps by play style (the map picker's groups). */
export function mapGroups(): [string, MapId[]][] {
  return MAP_STYLES.map((g): [string, MapId[]] => [g.name, MAP_IDS.filter((id) => g.kinds.includes(MAPS[id].kind))]).filter(([, ids]) => ids.length);
}
/** The Map list's options: Random, then the named maps by play style. */
export function mapOptions(): string {
  const opt = (v: string, m: { name: string; desc: string }) => `<option value="${v}" title="${m.desc}">${m.name}</option>`;
  return opt('random', RANDOM_MAP) + mapGroups().map(([label, ids]) => `<optgroup label="${label}">${ids.map((id) => opt(id, MAPS[id])).join('')}</optgroup>`).join('');
}
/** What a map choice plays: its shape, land and map number (a typed number replaces a named map's own; a land other than the map's own replaces its land). */
export function mapPlay(pick: MapPick | undefined, seed: number | null = null, land: LandPick = 'map', rnd: () => number = Math.random): { map: MapKind; terrain: TerrainMode; seed: number } {
  const m: NamedMap = isMapId(pick) ? MAPS[pick] : MAPS[MAP_IDS[Math.floor(rnd() * MAP_IDS.length)]];
  return { map: m.kind, terrain: land === 'map' ? m.terrain : land, seed: seed ?? (isMapId(pick) ? m.seed : Math.floor(rnd() * 1e6)) };
}
/** initWorld's options for a land, with or without seasons. */
export const landStart = (terrain: TerrainMode | undefined, seasons = false) =>
  ({ desert: terrain === 'desert', snow: terrain === 'snow', forest: terrain === 'forest', seasons: seasons && (terrain === 'grass' || terrain === 'forest' || !terrain) });
/** Do seasons pass on this land? */
export const seasonsFor = (seasons: SeasonsMode | undefined, terrain: TerrainMode): boolean => seasons === 'on' && (terrain === 'grass' || terrain === 'forest');

export interface GameSetup {
  mode: Mode;
  /** the computer in each seat (index = team); seat 0 is you, except in a match to watch */
  seats: SeatPick[];
  /** map number; null plays the named map's own (or a new one on Random) */
  seed: number | null;
  resources: StartResources;
  army: StartArmy;
  /** game speed at the start */
  speed: number;
  fog: FogMode;
  weather: WeatherMode;
  /** day and night cycle, or always day (only the look; each player's own choice online) */
  daynight: DayNightMode;
  /** a named map (MAPS), or Random */
  map: MapPick;
  /** the map's own land, or another */
  land: LandPick;
  /** spring, summer, autumn and winter pass (green land only) */
  seasons: SeasonsMode;
  /** a campaign mission (data/campaign.ts): caps the ages and records a win */
  mission?: string;
  /** the team (colour and corner) you play as; left out, a game against the computer picks one at random */
  side?: number;
}

export const DEFAULT_SETUP: GameSetup = { mode: '1v1', seats: ['normal', 'normal', 'normal', 'normal'], seed: null, resources: 'standard', army: 'workers', speed: 1, fog: 'reveal', weather: 'storms', daynight: 'cycle', map: 'random', land: 'map', seasons: 'off' };
export const SPEEDS = [0.5, 1, 2];

/**
 * Which team (colour and start corner) each setup seat plays as (Alex, 2026-11-28: games against the
 * computer pick your colour and corner at random). `side` pins your team; leave it out for a random one.
 * Seat 0 is you; in 2v2 seat 2 is your ally, so it always gets your partner's corner (same side of the map),
 * and the other two seats are shuffled between the other side's corners. In FFA every seat is shuffled.
 */
export function seatTeams(mode: Mode, side?: number, rnd: () => number = Math.random): number[] {
  const m = MODES[mode], pick = <T>(a: T[]): T => a.splice(Math.floor(rnd() * a.length), 1)[0];
  const free = Array.from({ length: m.teams }, (_, t) => t);
  const me = side !== undefined && side >= 0 && side < m.teams ? free.splice(side, 1)[0] : pick(free);
  if (mode === '2v2') {
    const partner = free.find((t) => m.ally[t] === m.ally[me])!;
    const foes = free.filter((t) => t !== partner);
    const a = pick(foes);
    return [me, a, partner, foes[0]];
  }
  const rest: number[] = [];
  while (free.length) rest.push(pick(free));
  return [me, ...rest];
}

/**
 * The match a setup makes: how many teams, each one's side, which seats are empty, and each computer's
 * difficulty, all by team. `teamOf[seat]` is the team a seat plays as (seatTeams); by default seat = team.
 */
export function matchOf(s: GameSetup, watch: boolean, teamOf?: readonly number[]): { teams: number; ally: number[]; absent: boolean[]; levels: (Difficulty | null)[] } {
  const m = MODES[s.mode];
  const seat = Array.from({ length: m.teams }, (_, t) => t);
  if (teamOf) teamOf.forEach((team, k) => { seat[team] = k; });
  const absent = Array.from({ length: m.teams }, (_, t) => (seat[t] > 0 || watch) && s.seats[seat[t]] === 'closed');
  const levels = Array.from({ length: m.teams }, (_, t): Difficulty | null => {
    const pick = s.seats[seat[t]];
    return (seat[t] === 0 && !watch) || absent[t] ? null : pick === 'closed' ? 'normal' : pick;
  });
  return { teams: m.teams, ally: [...m.ally], absent, levels };
}
