// Ore economy tuning.

/** Most ore (in credits) a single tile can hold. Alex, 2026-11-30: "most games are resource struggles": 500 -> 650, so every field starts 30% bigger. */
export const ORE_TILE_MAX = 650;
/** Radius in tiles of the field seeded around each crystal rock at the start. */
export const ORE_FIELD_RADIUS = 5;
/** Every second each crystal rock adds this much ore to each of ORE_REGROW_TILES tiles near it (Alex, 2026-11-25: grow back faster, twice what it was). */
export const ORE_REGROW = 10; // Alex, 2026-11-30: "most games are resource struggles": 8 -> 10
export const ORE_REGROW_TILES = 2;
export const ORE_REGROW_RADIUS = 5;
/**
 * Alex, 2026-11-29: "most games are ending with lack of resources". Sims showed the map never ran dry
 * (far fields piled up to 1.5-1.8x their start) while the fields by each base were mined bare in the
 * first 5 minutes and then only dripped. So a field grows back faster the more of it has been dug up,
 * up to 1 + ORE_REGROW_BARE times as fast when bare, and stops growing once it holds ORE_FIELD_FULL
 * (about what a fresh field starts with) within ORE_REGROW_RADIUS + 1 tiles of its rock.
 */
export const ORE_FIELD_FULL = 18000; // 14000 -> 18000 with the bigger fields (2026-11-30)
export const ORE_REGROW_BARE = 1.5;
/**
 * Ore a tile needs before a gatherer bothers walking to it while richer ground exists anywhere:
 * a mined-out field is speckled with crumbs of regrowth that aren't worth a trip each.
 */
export const ORE_WORTH = 60;

/** Ore a harvester can carry (Workers carry less: see each unit's `haul`). */
export const HARVESTER_CAPACITY = 600;
/** Ore per second a harvester scoops while on ore (see each unit's `scoop`). */
export const HARVEST_RATE = 160;
/** Credits per second unloaded at a refinery. */
export const UNLOAD_RATE = 300;
