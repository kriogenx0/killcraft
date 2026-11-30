// Seasons (Alex, 2026-11-30: "any map could be snow, desert, forest. Could even go through seasons
// slowly"). With Seasons on, a green map goes through spring, summer, autumn and winter, SEASON_LEN
// seconds each, from the game clock (so online players all see the same season). Leaves turn in
// autumn (render3d/seasons3d.ts), snow falls as winter sets in and lies until spring
// (game/weather.ts), slowing troops like any snow.
import { G } from './state.ts';

const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** seconds in each season */
export const SEASON_LEN = 480;
export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export type SeasonName = (typeof SEASON_NAMES)[number];
export const WINTER = 3;
/** what each player is told as each season comes */
export const SEASON_SAY: Record<SeasonName, string> = {
  Spring: 'Spring: the snow is thawing and the land greens again.',
  Summer: 'Summer: long green days.',
  Autumn: 'Autumn: the leaves are turning. Winter comes next, with snow that slows troops.',
  Winter: 'Winter: snow is settling in and will lie until spring. Deep snow slows troops on foot and wheels a little.',
};

/** Which season it is (0 spring … 3 winter) and how far through it (0..1). */
export function seasonAt(t = G.gameT + (G.seasonShift ?? 0)): { i: number; f: number } {
  const p = Math.max(0, t) / SEASON_LEN;
  return { i: Math.floor(p) % 4, f: p % 1 };
}

/** The season's name, or null when seasons don't pass on this map. */
export const seasonName = (): SeasonName | null => (G.seasons ? SEASON_NAMES[seasonAt().i] : null);

/**
 * How the green looks now: `autumn` 0..1 is how far the leaves and grass have turned (it comes on
 * through early autumn, stays brown through winter and greens back in early spring); `spring` 0..1
 * is the fresh green of late spring.
 */
export function seasonLook(t?: number): { autumn: number; spring: number } {
  if (!G.seasons) return { autumn: 0, spring: 0 };
  const { i, f } = seasonAt(t);
  const autumn = i === 2 ? smooth(0, 0.4, f) : i === 3 ? 1 : i === 0 ? 1 - smooth(0.05, 0.4, f) : 0;
  const spring = i === 0 ? smooth(0.15, 0.45, f) : i === 1 ? 1 - smooth(0, 0.5, f) : 0;
  return { autumn, spring };
}

/** Is snow falling now? At the start of winter, and once more halfway through. */
export function seasonSnowing(t?: number): boolean {
  const { i, f } = seasonAt(t);
  return i === WINTER && (f < 0.22 || (f > 0.5 && f < 0.6));
}
