// Tuning for the sea (game/naval.ts, game/sea_map.ts).

/** A body of water needs this many tiles before anything is placed on it for Work Boats. */
export const SEA_BODY_MIN = 220;
/** One sea shoal (ore round a rock in the sea) per side for every this many tiles of big water, and one oil slick per this many. */
export const SEA_ORE_PER = 700;
export const SEA_OIL_PER = 1100;
/** Most sea shoals, and most oil slicks, per side. */
export const SEA_SPOT_MAX = 3;
