// Armory upgrades: better weapons and armor for troops on foot, and for vehicles and aircraft.
// Engine Works upgrades: faster machines, and defenses that hit harder.
import { G, type Ent } from './state.ts';
import { refitBonus } from './refit.ts';
import { ARMOR_BONUS, ENGINE_BONUS, POWDER_BONUS, WEAPON_BONUS, type UpgradeTrack } from '../data/era.ts';
import { UNIT, type UnitType } from '../data/unit.ts';

export const noUpgrades = (): Record<UpgradeTrack, number> => ({ infWeapon: 0, infArmor: 0, vehWeapon: 0, vehArmor: 0, engine: 0, powder: 0 });

/** A team's level on one upgrade track. */
export const upgradeOf = (team: number, track: UpgradeTrack): number => G.upg[team]?.[track] ?? 0;

/** Which pair of tracks a unit uses: troops on foot, or machines. Buildings get no upgrades. */
const side = (e: Ent): 'inf' | 'veh' | null => (e.kind !== 'unit' ? null : UNIT[e.type as UnitType]?.cls === 'infantry' ? 'inf' : 'veh');

/** Damage multiplier for what this unit deals. */
export function weaponFactor(e: Ent | null): number {
  const s = e && side(e);
  // a building's guns hit a little harder with each age it's upgraded through (refit.ts)
  if (s) return 1 + WEAPON_BONUS * upgradeOf(e.team, `${s}Weapon`);
  // and with each gunpowder level from the Engine Works
  return refitBonus(e) * (e && e.kind === 'bld' ? 1 + POWDER_BONUS * upgradeOf(e.team, 'powder') : 1);
}

/** Does this unit run on an engine? Vehicles, aircraft and ships do; troops, creatures, demons, giants and cyborgs walk. */
export const engined = (type: UnitType): boolean => { const d = UNIT[type]; return !!d && d.cls !== 'infantry' && !d.beast && !d.demon && !d.cyborg && !d.giant; };

/** Speed multiplier from the side's engine research (Engine Works) for a unit type. */
export const engineFactor = (team: number, type: UnitType): number => (engined(type) ? 1 + ENGINE_BONUS * upgradeOf(team, 'engine') : 1);

/** A unit's top speed in tiles per second, with its side's engines. */
export const speedOf = (e: Ent): number => (UNIT[e.type as UnitType]?.spd ?? 0) * engineFactor(e.team, e.type as UnitType);

/**
 * The units the Armory's armour upgrades protect, by look: exactly the ones that show its spikes and
 * plates (render3d/armor3d.ts). Foot soldiers, knights and Guardians take infantry armour; ground
 * war machines take vehicle armour. Workers, Medics, Spies, mages, creatures, demons, giants,
 * cyborgs, aircraft and ships wear none and get no armour upgrades.
 */
const ARMOR_TRACK: Partial<Record<UnitType, 'infArmor' | 'vehArmor'>> = {
  swordsman: 'infArmor', crossbowman: 'infArmor', rifleman: 'infArmor', gunner: 'infArmor', rocket: 'infArmor', flamer: 'infArmor', knight: 'infArmor', guardian: 'infArmor',
  tank: 'vehArmor', heavy: 'vehArmor', artillery: 'vehArmor', jeep: 'vehArmor', harvester: 'vehArmor', catapult: 'vehArmor',
};

/** Which armour track protects a unit type, or null if armour upgrades don't touch it. */
export const armorTrack = (type: UnitType): 'infArmor' | 'vehArmor' | null => {
  const d = UNIT[type];
  return d ? ARMOR_TRACK[(d.look ?? type) as UnitType] ?? null : null;
};

/** A team's armour upgrade level on a unit type (0 when armour upgrades don't touch it). */
export const armorLevelOf = (team: number, type: UnitType): number => { const t = armorTrack(type); return t ? upgradeOf(team, t) : 0; };

/** Damage multiplier for what this unit takes. */
export function armorFactor(e: Ent): number {
  if (e.kind !== 'unit') return 1;
  return Math.max(0.1, 1 - ARMOR_BONUS * armorLevelOf(e.team, e.type as UnitType));
}
