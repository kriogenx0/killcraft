// Wood, oil and salvage tuning. Ore comes from harvesters (see data/ore.ts).
// Prices follow what a thing is made of and runs on: steel and stone cost ore, timber costs wood,
// and anything with an engine or rocket costs oil. Nothing that runs on oil exists before the Industrial age.
// Ore and wood grow back; oil does not.

/** Trees within this many tiles of a Lumber Mill count as its woods (for placing it, and where its choppers look first). */
export const MILL_RADIUS = 5;
/**
 * Wood a full-grown tree holds, and how fast a cut tree grows back (per second).
 * Alex, 2026-11-26: wood grows back slower. Halved twice that day (0.1, then 0.05): a chopped-out tree took about 100 min to refill.
 * Alex, 2026-11-28: wood runs out faster: 150 -> 120, then ("always a surplus of wood") 80 a tree. 1v1 sims: average wood in store 619 -> 358; a stump refills in ~53 min.
 */
export const TREE_WOOD = 80;
export const TREE_REGROW = 0.025;

/**
 * Workers chop wood at trees themselves and carry it to a Lumber Mill (or a Refinery or the
 * Town Hall); nothing is banked until it's dropped off. A Worker chops this much wood per
 * second, carries at most WOOD_LOAD, and skips trees with less than CHOP_WORTH left.
 * Alex, 2026-12-01: "wood should get chopped faster": 5 -> 7.5 a second (+50%), so a load takes ~7s, not 10.
 * Alex, same day later: "more wood should be taken, and the player should get less wood". CHOP_RATE is now
 * what comes off the tree (10 a second) and a Worker keeps CHOP_KEEP (60%) of it: 6 a second into its load,
 * so a load takes ~8s and strips ~83 wood, about a whole tree.
 */
export const CHOP_RATE = 10;
export const CHOP_KEEP = 0.6;
export const WOOD_LOAD = 50;
export const CHOP_WORTH = 10;
/** Alex, 2026-11-28: wood unloaded at a Lumber Mill banks this much extra (+15%); at a Refinery or Town Hall it doesn't. */
export const MILL_BONUS = 0.15;
/** Choppers the computer keeps at each Lumber Mill. */
export const CHOPPERS_PER_MILL = 2;

/**
 * An Oil Derrick fills its own store, up to this much, and stops when it's full; Workers carry it
 * to a Town Hall or a Refinery.
 */
export const DERRICK_STORE = 300;

/** Oil per second an Oil Derrick pumps into its tank while its well has oil. */
export const OIL_PER_DERRICK = 4; // Alex, 2026-11-30: "most games are resource struggles": 3 -> 4
/**
 * Oil per second a Derrick on a dry well still seeps into its tank. Wells never refill; this keeps a
 * late game from grinding to a halt for want of oil (Alex, 2026-11-29: games ending for lack of
 * resources; sims had oil income down to ~50/min a side after 15 min). Was 0.3.
 */
export const OIL_TRICKLE = 1;
/** A derrick pumps from oil tiles under its footprint and this many tiles around it. */
export const DERRICK_REACH = 1;
/** Oil in a pool tile at the middle of a well; pools are this many tiles across from the middle. */
export const OIL_TILE_MAX = 900; // 700 -> 900 (2026-11-30): wells last as long at the faster pump
export const OIL_WELL_RADIUS = 2;

/** Share of a unit's or building's ore price left behind as ore when it's destroyed. */
export const SALVAGE_SHARE = 0.3;

/**
 * Catch-up for a runaway leader. The side whose army and buildings are worth this many times the
 * runner-up's is "in the lead", and whoever destroys its units or buildings is paid this share of
 * their ore price.
 */
export const BOUNTY_LEAD = 1.3;
export const BOUNTY_SHARE = 0.5;
/** The leader's Power Plants make this share of their power, so it needs more of them (and goes short when they fall). */
export const LEADER_PLANTS = 0.5;
/**
 * A big army trains slower (Alex's rule): above ARMY_SLOW_FROM fighting units (Workers, Harvesters and
 * Medics don't count), each one more adds ARMY_SLOW_STEP to the time a new fighter takes.
 */
export const ARMY_SLOW_FROM = 50;
export const ARMY_SLOW_STEP = 0.02;
/** The leader's factories, Barracks, research and building sites work at this speed. */
export const LEADER_SPEED = 0.75;
