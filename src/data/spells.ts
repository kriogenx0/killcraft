// Mana, spells and elements. Spellcasters (UnitDef.magic) carry mana that refills on its own and
// cast their spells by themselves when a fight calls for it (game/spells.ts). Some weapons carry an
// element (WeaponDef.element) that leaves a lasting effect on whatever it hits, and the elements
// play off each other: water puts out fire and poison and washes off sludge, but leaves its target
// wet, and lightning hits wet things far harder.

export type Element = 'fire' | 'electric' | 'poison' | 'sludge' | 'water' | 'ice' | 'earth' | 'wind';
export type SpellType = 'bloodlust' | 'slow' | 'freeze' | 'douse' | 'shield' | 'chain' | 'wave';

export interface SpellDef {
  name: string;
  /** mana it takes */
  mana: number;
  /** tiles from the caster */
  range: number;
  /** seconds before the same caster casts it again */
  cd: number;
  /** seconds the effect lasts (0: at once) */
  dur: number;
  /** cast on its own side or on the enemy */
  on: 'ally' | 'enemy';
  /** flash colour where it lands */
  col: string;
  desc: string;
}

export const SPELL: Record<SpellType, SpellDef> = {
  bloodlust: { name: 'Bloodlust', mana: 30, range: 5, cd: 4, dur: 12, on: 'ally', col: '#ff4030', desc: 'a friendly unit in a fight attacks 40% faster and moves 25% faster' },
  slow: { name: 'Slow', mana: 35, range: 6, cd: 5, dur: 8, on: 'enemy', col: '#b890ff', desc: 'an enemy moves at half speed and attacks 25% slower' },
  freeze: { name: 'Freeze', mana: 90, range: 6, cd: 15, dur: 5, on: 'enemy', col: '#a8f0ff', desc: 'locks a strong enemy in ice: it can\'t move or fight' },
  shield: { name: 'Shield', mana: 40, range: 6, cd: 5, dur: 12, on: 'ally', col: '#ffd860', desc: 'wraps a friend under fire in a golden bubble that soaks up the next 90 damage (not burning or poison)' },
  chain: { name: 'Chain Lightning', mana: 70, range: 6, cd: 9, dur: 0, on: 'enemy', col: '#a8dcff', desc: 'a crackling bolt that leaps through up to 6 enemies packed together, a little weaker with each jump' },
  wave: { name: 'Call the Wave', mana: 60, range: 6, cd: 14, dur: 12, on: 'enemy', col: '#60b8ff', desc: 'a wall of seawater rises beside the Queen and crashes through her foes for 12 seconds, soaking them' },
  douse: { name: 'Douse', mana: 10, range: 5, cd: 1.5, dur: 0, on: 'ally', col: '#60b8ff', desc: 'puts out a burning or poisoned friend' },
};

/** Mana a caster regains each second. */
export const MANA_REGEN = 1.5;
/** A new caster starts with this share of its mana. */
export const MANA_START = 0.5;

/** Bloodlust: attacks come this much faster, and the unit moves this much faster. */
export const LUST_ATTACK = 1.4;
export const LUST_SPEED = 1.25;
/** Slow (the spell): reloads take this much longer, on top of moving at half speed. */
export const SLOW_ATTACK = 0.75;
/** A unit worth freezing: one that costs at least this much ore, or has this much health. */
export const FREEZE_WORTH = 400;
export const FREEZE_HP = 300;

/**
 * Chain Lightning (the spell; data/weapon.ts `chainspell`): only worth its mana on a crowd, so a caster
 * waits until the bolt would reach at least this many enemies (the first one counted).
 */
export const CHAIN_SPELL_MIN = 3;

/** Raise the Dead (the Warlock): a Skeleton lasts this long, a Warlock keeps at most this many up at once, and raises one at most this often. */
export const RAISE_LIFE = 25;
export const RAISE_MAX = 4;
export const RAISE_EVERY = 3;

/** Shield: how much damage the bubble soaks up before it bursts. */
export const SHIELD_HP = 90;

/**
 * Burning: a slow burn. Damage per second, and how long it lasts. Sludge-coated targets burn twice as
 * hot and half again as long. Water, Douse, Freeze or a Medic's care puts it out.
 */
export const BURN_DPS = 2.5;
export const BURN_TIME = 9;
/**
 * Every burn ends: more fire on a unit already alight doesn't make it burn longer, and once its
 * flames die it's scorched and can't catch fire again for this many seconds (a flamer, a forest fire
 * or a packed crowd can't keep it alight for good).
 */
export const BURN_REST = 4;
/**
 * Nothing burns for good (Alex 2026-11-30): however often it's set alight again, a unit's fire goes
 * out for good this many seconds after it first caught, and then it can't catch again for BURN_COOL.
 * Burns that follow within BURN_COOL of the last one count as the same fire. Wrecked vehicles are
 * the exception: they burn down until repaired.
 */
export const BURN_MAX = 30;
export const BURN_COOL = 15;
/** Seconds of a Medic's care it takes to beat out a unit's flames. */
export const MEDIC_DOUSE = 5;
/**
 * Fire spreads: a soldier or creature freshly alight (in the first half of its burn) can set a foot
 * soldier or creature touching it alight, this likely each tick, for half as long. Caught fire
 * doesn't spread again, so a packed crowd doesn't burn forever.
 */
export const BURN_SPREAD = 0.12;
/** How close (tiles) another unit must be to catch fire from a burning one. */
export const BURN_REACH = 0.55;
/** A ground vehicle below this share of its health is on fire, and slowly burns down until repaired. */
export const WRECK_BURN_AT = 0.25;
/** Poison: damage per second and duration. It only harms living things (not vehicles, machines or cyborgs) and goes through armor. */
export const POISON_DPS = 8;
export const POISON_TIME = 6;
/** Sludge: how long a coat lasts, and the speed it leaves its target. */
export const SLUDGE_TIME = 6;
export const SLUDGE_SPEED = 0.65;
/** Sludge is oily: fire on a sludged target does this much more damage, and burns hotter (above). */
export const SLUDGE_FIRE = 1.25;
/** Sludge gums up weapons too: reloads take this much longer. */
export const SLUDGE_RELOAD = 0.75;
/** Water hits anything that fights with fire this much harder (Mages, Cerberus, the Phoenix...). */
export const WATER_VS_FIRE = 1.8;
/** Water: how long a target stays wet, and how much harder lightning hits it. */
export const WET_TIME = 8;
export const WET_SHOCK = 1.6;
/**
 * Ice (Alex 2026-12-03, more elements): chills its target to half speed for ICE_CHILL seconds, and a
 * wet target freezes solid for ICE_LOCK seconds (no more often than ICE_LOCK_REST).
 */
export const ICE_CHILL = 2;
export const ICE_LOCK = 1.5;
export const ICE_LOCK_REST = 6;
/** Earth: the ground heaves under its target, staggering it (half speed) this long, and shakes off the wet. */
export const EARTH_STAGGER = 1;
/** Wind: blows its target back this many tiles (vehicles a third as far; giants, ships and buildings not at all). */
export const WIND_PUSH = 0.6;

/** Damage over time is dealt in ticks this many seconds apart. */
export const DOT_TICK = 0.5;

export const ELEMENT_NAME: Record<Element, string> = { fire: 'Fire', electric: 'Lightning', poison: 'Poison', sludge: 'Sludge', water: 'Water', ice: 'Ice', earth: 'Earth', wind: 'Wind' };
/** What each element does, for the unit card. */
export const ELEMENT_DESC: Record<Element, string> = {
  fire: 'sets its target slowly burning; a burning soldier can set the troops packed around it alight',
  electric: `hits wet targets ${Math.round((WET_SHOCK - 1) * 100)}% harder`,
  poison: 'poisons living things, straight through armor',
  sludge: 'coats its target in sludge: it moves and reloads slower, and burns hotter',
  ice: `chills its target to half speed for ${ICE_CHILL}s; a wet target freezes solid for ${ICE_LOCK}s`,
  earth: `staggers its target to half speed for ${EARTH_STAGGER}s and shakes the water off it`,
  wind: 'blows its target back, breaking up a charge or a formation (vehicles less, giants not at all)',
  water: `hits fire-wielders ${Math.round((WATER_VS_FIRE - 1) * 100)}% harder; puts out fire and poison and washes off sludge, but leaves its target wet (lightning hits it harder)`,
};
