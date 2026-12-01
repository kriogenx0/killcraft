// Weather (Alex, 2026-11-27: "occasional rain and sometimes a meteor shower or hail; does damage to a
// large area and moves across the map"). Rain passes now and then and is only for show, apart from
// putting fires out. Rarely, a storm forms at the edge of the map and sweeps across it: a hailstorm
// pelts everything under it, a meteor shower rains burning stones on the ground below. Both are slow
// enough to walk out of, and show on the minimap and the ground before they bite. The computer moves
// its troops out of the way; buildings just have to take it.
// Times are seconds, distances tiles.

/** Seconds until the first rain, then between showers, and how long a shower lasts (each at random within the range). */
export const RAIN_FIRST: [number, number] = [90, 240];
export const RAIN_GAP: [number, number] = [180, 360];
export const RAIN_LEN: [number, number] = [50, 110];
/** How fast rain comes on and eases off (intensity per second, 0..1). */
export const RAIN_FADE = 0.12;
/** Rain at least this heavy puts out burning units. */
export const RAIN_DOUSE = 0.5;

/** Seconds until the first storm, then between storms (Alex, 2026-12-01: more often; was 7-10 min, then 6-9). A long game sees five or six. */
export const STORM_FIRST: [number, number] = [240, 360];
export const STORM_GAP: [number, number] = [180, 300];
/** Share of storms that are meteor showers (the rest are hail). */
export const METEOR_SHARE = 0.45;
/** Seconds a new storm spends gathering at the edge of the map before it does any harm. */
export const STORM_FORM = 10;
/** Storm radius (tiles; Alex, 2026-12-01: bigger, was 7 and 6) and speed (tiles per second): about 18 s to pass over one spot, and slower than any unit. */
export const STORM_RADIUS: Record<StormKind, number> = { hail: 10, meteor: 9 };
export const STORM_SPEED = 1.1;
/** A storm aims at a point this far (tiles) from the middle of the map, so most cross the middle ground but none quite the same way. */
export const STORM_AIM = 18;

export type StormKind = 'hail' | 'meteor';

/** Hail: damage per second to whatever stands under it, by kind (before Armory armour). */
export const HAIL_DPS = { infantry: 6, vehicle: 3, air: 6, building: 3 };
/** Seconds between hail ticks. */
export const HAIL_TICK = 0.5;

/** Meteor shower: stones per second that fall somewhere under it (scaled with its area, so any one spot is hit as often as before), and each one's blast. */
export const METEOR_RATE = 4.5;
export const METEOR_DMG = 60;
/** blast radius, px */
export const METEOR_SPLASH = 38;
/** damage by armour (aircraft fly over the falling stones) */
export const METEOR_VS = { none: 1, light: 1, heavy: 0.8, building: 1.2, air: 0 };
/** Seconds a stone takes to fall. */
export const METEOR_FALL = 1.1;

/** The computer moves its units out when a storm is this close (tiles beyond its edge), or will be within DODGE_AHEAD seconds. */
export const DODGE_MARGIN = 2;
export const DODGE_AHEAD = 5;
/** How far beyond a storm's edge (tiles) a dodging unit heads. */
export const DODGE_CLEAR = 3;

// Snow (Alex, 2026-11-30: "it would be cool if it snowed and everything was covered, then it thawed").
// Now and then snow sets in: flakes fall for a minute or two and the ground, trees, buildings and the
// tops of troops slowly turn white. Once it stops the cover lies a while, then thaws away in patches.
// Not on a winter map (it's white already) or in the desert.
/** Seconds until the first snowfall, then from one thaw to the next snowfall. Rare: a long game sees one or two. */
export const SNOW_FIRST: [number, number] = [300, 540];
export const SNOW_GAP: [number, number] = [600, 900];
/** How long the snow keeps falling. */
export const SNOW_LEN: [number, number] = [80, 120];
/** Cover gained per second of full snowfall (0..1): white all over after about 55 s. */
export const SNOW_BUILD = 1 / 55;
/** How long the cover lies after the snow stops, before the thaw. */
export const SNOW_HOLD: [number, number] = [45, 75];
/** Cover lost per second while thawing (about 100 s from white to green); rain washes it away twice as fast. */
export const SNOW_MELT = 1 / 100;
/** How fast flakes come on and ease off (per second, 0..1). */
export const SNOW_FADE = 0.15;
/** Troops on the ground lose up to this share of their speed in deep snow (aircraft fly over it). */
export const SNOW_SLOW = 0.12;

// Floods (Alex, 2026-11-30: "Floods can happen. If deep enough kills units and buildings"). Now and
// then, with Storms on, a lake, river or the sea nearby rises over the low ground round it, holds, and
// falls back. Every side is warned first. Shallow floodwater slows troops on foot and wheels; where
// it's deep, ground troops drown and buildings are wrecked unless they get out. Ships and aircraft
// don't mind. Not on snowy land (it's frozen) nor in a winter of the seasons.
/** Seconds until the first flood, then between floods. */
export const FLOOD_FIRST: [number, number] = [540, 840];
export const FLOOD_GAP: [number, number] = [720, 1080];
/** Seconds of warning before the water starts to rise, then rising, at its highest, and falling back. */
export const FLOOD_WARN = 20;
export const FLOOD_RISE = 40;
export const FLOOD_HOLD = 35;
export const FLOOD_FALL = 50;
/** How far the water rises above its usual line at the flood's height (tiles of height). */
export const FLOOD_HEIGHT = 0.5;
/** How far (tiles) from where it starts the water can spread. */
export const FLOOD_RADIUS = 12;
/** Floodwater at least this deep (tiles of height) slows troops like a ford… */
export const FLOOD_WADE = 0.08;
/** …and this deep drowns them and wrecks buildings. */
export const FLOOD_DEEP = 0.3;
/** Share of a ground unit's health lost each second in deep floodwater (so about 12 s to drown). */
export const FLOOD_DROWN = 0.085;
/** Share of a building's health lost each second while deep water stands round it (so about 70 s to wreck it, faster where it is deeper). */
export const FLOOD_WRECK = 0.014;
