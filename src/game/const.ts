// World geometry and simulation timing shared by the engine and the renderer.

/** Tile size in pixels. */
export const TS = 32;
/**
 * The map's size in tiles: 96 x 96, or bigger for the water maps (Alex: "much larger maps with lots
 * of water"). Set for each game by setMapSize (game/state.ts) before anything is placed; scratch grids
 * that outlive a game are made MAX_CELLS long so any size fits.
 */
export let MW = 96;
export let MH = 96;
/** The usual map's size, which the map layouts (data/map.ts) are drawn for. */
export const BASE_W = 96;
export const MAX_W = 160, MAX_H = 160, MAX_CELLS = MAX_W * MAX_H;
/** Change the map's size (only game/state.ts setMapSize calls this: it also remakes the grids). */
export function setDims(w: number, h: number): void { MW = Math.min(MAX_W, w); MH = Math.min(MAX_H, h); }
/** How close (px) a worker must be to a target's edge to use it. */
export const NEAR = 26;
/** Fixed simulation step in seconds. */
export const STEP = 1 / 60;

// terrain codes
export const GRASS = 0;
export const WATER = 1;
export const TREE = 2;
/** shallow water: ground units wade through it slowly */
export const SHALLOW = 3;
/** rock and cliffs: impassable, like deep water */
export const ROCK = 4;

/** Can ground units walk on this terrain (ignoring what's built on it)? */
export const walkable = (t: number): boolean => t === GRASS || t === SHALLOW;

/** Can ships sail on this terrain (deep or shallow water; game/naval.ts)? */
export const floatable = (t: number): boolean => t === WATER || t === SHALLOW;
