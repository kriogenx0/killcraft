// Forest fires (Alex, 2026-11-27: "Woods can occasionally catch fire from accidental fire attacks next
// to the woods or from meteor showers"). A fire shot or blast that lands by the trees now and then
// sets one alight; a burning tree slowly burns down to a stump and may catch the trees touching it,
// but rarely enough that a fire dies out after a few trees rather than taking the whole wood. Rain
// puts it out. A burnt tree grows back at the usual (slow) rate, from a stump.
// Times are seconds, distances tiles.

/** Chance a fire attack (a dragon's breath, a fireball, a burning blade...) landing by the woods sets a tree alight. */
export const FIRE_CATCH = 0.12;
/** Weapons that fire faster than once in this many seconds (a Flamethrower) catch the woods less per shot, in step. */
export const FIRE_CATCH_CD = 2;
/** Chance a falling meteor-shower stone that lands by the woods sets a tree alight. */
export const STONE_CATCH = 0.3;
/** How far beyond a blast's edge (tiles) a tree can catch from it. */
export const CATCH_REACH = 0.6;
/** Seconds a tree burns, its wood going up in smoke as it does, before only a charred stump is left. */
export const TREE_BURN = 16;
/**
 * Chance per second that a burning tree catches each tree beside it (half that across a corner).
 * In the thick of a wood a fire takes a handful to a few dozen trees before it gutters out, rather than
 * sweeping the map (Alex, 2026-11-30: "More forest fires": was 0.013).
 */
export const TREE_SPREAD = 0.022;
/** A tree with less wood left than this (a stump) won't burn. */
export const TREE_FUEL = 30;
/** At most this many trees burn at once on the whole map: past it, fires don't spread. */
export const TREE_FIRE_CAP = 40;
/** Chance per second a soldier or creature standing against a burning tree catches fire. */
export const TREE_SINGE = 0.25;
/** How close (tiles, from the tree's middle) a unit must stand to be singed. */
export const SINGE_REACH = 0.95;
/** Any rain slows the spreading this much; rain heavy enough to douse burning units (RAIN_DOUSE) puts the trees out. */
export const RAIN_DAMP = 0.4;

/**
 * Fires that start by themselves (Alex, 2026-11-30: "More forest fires"): with weather on, lightning
 * now and then strikes the woods, every WILD_FIRE_GAP seconds or so; twice as often in a dry summer
 * (with seasons on). Never on snowy land, in winter or in the rain. The first comes after WILD_FIRE_FIRST.
 */
export const WILD_FIRE_FIRST: [number, number] = [240, 420];
export const WILD_FIRE_GAP: [number, number] = [240, 420];
/** In summer they come this many times as often. */
export const SUMMER_FIRES = 2;
