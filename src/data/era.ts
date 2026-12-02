// Ages of technology. Every side starts in the Medieval age. Oil is the way forward: an Oil Well
// on a well lets a side build the Engine Works, which lets it research the Industrial age at the
// Town Hall, and the Modern age is then researched there for oil alone. Each age unlocks newer units and
// structures, and older ones stay available.
// The Hospital researches faster healing for organic units, the Armory weapon and armor upgrades, the
// Arcane Temple the advanced spells (Shield, Freeze) that spellcasters can't cast until it has, and
// the Engine Works faster engines for machines and stronger gunpowder for defenses.
import type { BldType } from './building.ts';
import type { SpellType } from './spells.ts';

export interface EraDef {
  name: string;
  desc: string;
}

export const ERA: EraDef[] = [
  { name: 'Medieval', desc: 'Swords, crossbows, knights and catapults.' },
  { name: 'Industrial', desc: 'Riflemen, Machine Gunners, Scout Jeeps, Battle Tanks, the Gun Turret and Flak Cannon, and War Balloons and Biplanes from the Airfield.' },
  { name: 'Modern', desc: 'Harvesters take over the ore from Workers. Rocket Soldiers, Heavy Tanks, Attack Helicopters and Combat Drones.' },
];

export const START_ERA = 0;
export const LAST_ERA = ERA.length - 1;

export type TechType = 'age1' | 'age2' | 'heal1' | 'heal2' | 'heal3' | 'mech' | 'ward' | 'shield' | 'freeze' | 'chain'
  | 'infWeapon1' | 'infWeapon2' | 'infWeapon3' | 'infArmor1' | 'infArmor2' | 'infArmor3'
  | 'vehWeapon1' | 'vehWeapon2' | 'vehWeapon3' | 'vehArmor1' | 'vehArmor2' | 'vehArmor3'
  | 'engine1' | 'engine2' | 'engine3' | 'powder1' | 'powder2' | 'powder3';

/**
 * Armory upgrades come in four tracks: weapons and armor for troops on foot (infantry and knights),
 * and for machines (vehicles and aircraft). The Engine Works has two more: engines (machines move
 * faster) and gunpowder (towers, turrets and other defenses hit harder). Each track has a level per age.
 */
export type UpgradeTrack = 'infWeapon' | 'infArmor' | 'vehWeapon' | 'vehArmor' | 'engine' | 'powder';
export const UPGRADE_TRACKS: UpgradeTrack[] = ['infWeapon', 'infArmor', 'vehWeapon', 'vehArmor', 'engine', 'powder'];
/** Each weapons level adds this much damage; each armor level takes this much off damage received. */
export const WEAPON_BONUS = 0.1;
export const ARMOR_BONUS = 0.1;
/** Each engine level makes machines (vehicles, aircraft, ships, not creatures or cyborgs) this much faster. */
export const ENGINE_BONUS = 0.1;
/** Each gunpowder level adds this much damage to defenses (any building with a weapon). */
export const POWDER_BONUS = 0.1;

export interface TechDef {
  name: string;
  /** the age a team must be in to start this research */
  era: number;
  /** the age this research reaches (age research) */
  age?: number;
  /** the healing level this research reaches (see HEAL_RATE) */
  heal?: number;
  /** Field Mechanics: Medics also repair vehicles and cyborgs */
  mech?: boolean;
  /** the Aether Ward: buildings take less damage (see WARD_FACTOR) */
  ward?: boolean;
  /** an Armory upgrade: the track and the level it reaches */
  upg?: { track: UpgradeTrack; level: number };
  /** an advanced spell (Alex 2026-12-01): spellcasters that know it can't cast it until this is researched */
  spell?: SpellType;
  /** the building that researches it, if not the Town Hall */
  at?: 'hospital' | 'armory' | 'arcane' | 'works';
  /** ore */
  cost: number;
  wood?: number;
  oil?: number;
  /** Aether; research that needs it is hidden until the side first finds some */
  aether?: number;
  /** research time in seconds at full power */
  t: number;
  /** buildings that must exist before the research can start */
  requires: BldType[];
  /** buildings that must also be upgraded to the age the research starts in (`era`) first: one of each type is enough */
  upgraded?: BldType[];
  /** preferred hotkey letter; otherwise one is picked from the name (views/game/hotkeys.ts) */
  key?: string;
  /** the hotkey sub-menu it sits in at its producer (views/game/hotkeys.ts) */
  group?: string;
  desc: string;
}

/**
 * Organic units (infantry, knights) slowly heal on their own. Fraction of max health regained per
 * second at each healing level: level 0 takes over sixteen minutes to heal fully, level 3 about two.
 */
export const HEAL_RATE = [0.001, 0.002, 0.004, 0.008];
export const MAX_HEAL = HEAL_RATE.length - 1;
/** Having a Hospital makes organic units heal this much faster. */
export const HOSPITAL_HEAL = 1.25;
const fullIn = (lvl: number) => `${Math.round(1 / HEAL_RATE[lvl])}s`;

/** What the Modern age waits on: a Barracks, War Factory and Armory each upgraded to Industrial. */
export const AGE2_UPGRADED: BldType[] = ['barracks', 'factory', 'armory'];

export const TECH: Record<TechType, TechDef> = {
  age1: { name: 'Industrial Age', era: 0, age: 1, cost: 1000, wood: 150, t: 60, requires: ['works'], desc: `Advance to the Industrial age, upgrading your Town Hall with it. Needs the Engine Works. Unlocks ${ERA[1].desc}` },
  // Alex (2026-11-30): ages take longer and cost more, they upgrade the Town Hall too, and Modern needs the army's buildings upgraded to Industrial first
  age2: { name: 'Modern Age', era: 1, age: 2, cost: 0, oil: 1200, t: 120, requires: [], upgraded: AGE2_UPGRADED, desc: `Advance to the Modern age, upgrading your Town Hall with it. Paid for in oil alone. Needs a Barracks, War Factory and Armory upgraded to the Industrial age. Unlocks ${ERA[2].desc}` },
  heal1: { name: 'Field Dressing', era: 0, heal: 1, at: 'hospital', cost: 400, t: 25, requires: ['hospital'], desc: `Infantry and knights heal twice as fast (full health in ${fullIn(1)}).` },
  heal2: { name: 'Surgeons', era: 1, heal: 2, at: 'hospital', cost: 800, t: 35, requires: ['hospital'], desc: `Infantry and knights heal twice as fast again (full health in ${fullIn(2)}).` },
  heal3: { name: 'Antibiotics', era: 2, heal: 3, at: 'hospital', cost: 1200, t: 45, requires: ['hospital'], desc: `Infantry and knights heal twice as fast again (full health in ${fullIn(3)}).` },
  mech: { name: 'Field Mechanics', era: 0, mech: true, at: 'hospital', cost: 500, wood: 150, t: 30, requires: ['hospital'], key: 'M', desc: 'Medics learn to repair machines: they patch up tanks, siege engines, cyborgs and every other vehicle, on Patrol too.' },
  // Armory upgrades, priced by what they're made of: wood and iron early, oil-hungry later
  infWeapon1: { name: 'Tempered Steel', era: 0, upg: { track: 'infWeapon', level: 1 }, at: 'armory', cost: 300, wood: 100, t: 25, requires: ['armory'], desc: 'Infantry and knights deal 10% more damage.' },
  infWeapon2: { name: 'Rifled Barrels', era: 1, upg: { track: 'infWeapon', level: 2 }, at: 'armory', cost: 700, wood: 100, t: 35, requires: ['armory'], desc: 'Infantry and knights deal 10% more damage again (+20%).' },
  infWeapon3: { name: 'Smart Optics', era: 2, upg: { track: 'infWeapon', level: 3 }, at: 'armory', cost: 1200, oil: 200, t: 45, requires: ['armory'], desc: 'Infantry and knights deal 10% more damage again (+30%).' },
  infArmor1: { name: 'Chainmail', era: 0, upg: { track: 'infArmor', level: 1 }, at: 'armory', cost: 300, wood: 50, t: 25, requires: ['armory'], desc: 'Soldiers, knights and Guardians take 10% less damage and wear spikes.' },
  infArmor2: { name: 'Steel Helmets', era: 1, upg: { track: 'infArmor', level: 2 }, at: 'armory', cost: 700, t: 35, requires: ['armory'], desc: 'Soldiers, knights and Guardians take 10% less damage again (-20%), with more spikes.' },
  infArmor3: { name: 'Kevlar Vests', era: 2, upg: { track: 'infArmor', level: 3 }, at: 'armory', cost: 1200, oil: 200, t: 45, requires: ['armory'], desc: 'Soldiers, knights and Guardians take 10% less damage again (-30%), with more spikes.' },
  vehWeapon1: { name: 'Siege Engineering', era: 0, upg: { track: 'vehWeapon', level: 1 }, at: 'armory', cost: 250, wood: 300, t: 25, requires: ['armory'], desc: 'Vehicles and aircraft deal 10% more damage.' },
  vehWeapon2: { name: 'High-Explosive Shells', era: 1, upg: { track: 'vehWeapon', level: 2 }, at: 'armory', cost: 800, oil: 150, t: 40, requires: ['armory'], desc: 'Vehicles and aircraft deal 10% more damage again (+20%).' },
  vehWeapon3: { name: 'Guided Munitions', era: 2, upg: { track: 'vehWeapon', level: 3 }, at: 'armory', cost: 1400, oil: 300, t: 50, requires: ['armory'], desc: 'Vehicles and aircraft deal 10% more damage again (+30%).' },
  vehArmor1: { name: 'Iron Banding', era: 0, upg: { track: 'vehArmor', level: 1 }, at: 'armory', cost: 350, wood: 200, t: 25, requires: ['armory'], desc: 'Tanks, jeeps, siege engines and Harvesters take 10% less damage and wear spikes.' },
  vehArmor2: { name: 'Riveted Plate', era: 1, upg: { track: 'vehArmor', level: 2 }, at: 'armory', cost: 800, oil: 150, t: 40, requires: ['armory'], desc: 'Tanks, jeeps, siege engines and Harvesters take 10% less damage again (-20%), with more spikes.' },
  vehArmor3: { name: 'Composite Armor', era: 2, upg: { track: 'vehArmor', level: 3 }, at: 'armory', cost: 1400, oil: 300, t: 50, requires: ['armory'], desc: 'Tanks, jeeps, siege engines and Harvesters take 10% less damage again (-30%), with more spikes.' },
  // Engine Works (Alex, 2026-12-01: give it a real use): one level per age, paid mostly in oil after the Medieval level, gated by the side's age only (the Engine Works isn't upgraded)
  engine1: { name: 'Greased Axles', era: 0, upg: { track: 'engine', level: 1 }, at: 'works', cost: 250, wood: 150, t: 25, requires: ['works'], desc: 'Machines move 10% faster: vehicles, siege engines, Harvesters, aircraft and ships.' },
  engine2: { name: 'Combustion Engines', era: 1, upg: { track: 'engine', level: 2 }, at: 'works', cost: 400, oil: 250, t: 35, requires: ['works'], desc: 'Machines move 10% faster again (+20%): vehicles, Harvesters, aircraft and ships.' },
  engine3: { name: 'Turbines', era: 2, upg: { track: 'engine', level: 3 }, at: 'works', cost: 600, oil: 400, t: 45, requires: ['works'], desc: 'Machines move 10% faster again (+30%): vehicles, Harvesters, aircraft and ships.' },
  powder1: { name: 'Black Powder', era: 0, upg: { track: 'powder', level: 1 }, at: 'works', cost: 300, wood: 150, t: 25, requires: ['works'], desc: 'Towers, turrets and every other defense deal 10% more damage.' },
  powder2: { name: 'Cordite', era: 1, upg: { track: 'powder', level: 2 }, at: 'works', cost: 500, oil: 250, t: 35, requires: ['works'], desc: 'Towers, turrets and every other defense deal 10% more damage again (+20%).' },
  powder3: { name: 'Thermobaric Charges', era: 2, upg: { track: 'powder', level: 3 }, at: 'works', cost: 700, oil: 400, t: 45, requires: ['works'], desc: 'Towers, turrets and every other defense deal 10% more damage again (+30%).' },
  // advanced spells, at the Arcane Temple (Alex 2026-12-01: "Advanced spells require research"). Bloodlust,
  // Slow and Douse are basic and always known; Freeze and Chain Lightning need the Temple upgraded to Industrial
  shield: { name: 'Warding Runes', era: 0, spell: 'shield', at: 'arcane', cost: 350, wood: 120, t: 30, requires: ['magetower'], desc: 'Teaches the Shield spell: Tide Callers and Archmages wrap friends under fire in a golden bubble that soaks up damage.' },
  freeze: { name: 'Frost Lore', era: 1, spell: 'freeze', at: 'arcane', cost: 700, wood: 150, t: 45, requires: ['magetower'], desc: 'Teaches the Freeze spell: Tide Callers and Archmages lock a strong enemy in ice, so it can\'t move or fight. Needs the Arcane Temple upgraded to the Industrial age.' },
  chain: { name: 'Storm Lore', era: 1, spell: 'chain', at: 'arcane', cost: 600, wood: 150, t: 40, requires: ['magetower'], desc: 'Teaches Chain Lightning: Storm Callers hurl a bolt that leaps through up to six enemies packed together, weaker with each jump. Needs the Arcane Temple upgraded to the Industrial age.' },
  ward: { name: 'Aether Ward', era: 0, ward: true, group: 'Aether', cost: 500, aether: 100, t: 40, requires: [], desc: 'Aether woven into the walls: your buildings take 10% less damage.' },
};

export const TECH_TYPES = Object.keys(TECH) as TechType[];

/** Spells a caster can only cast once its side has researched them (the rest are always known). */
export const ADVANCED_SPELLS = TECH_TYPES.flatMap((t) => (TECH[t].spell ? [TECH[t].spell!] : []));

export const isTechType = (t: string): t is TechType => t in TECH;

/** The level a weapon, armor or healing research reaches (1–3), or null for other research. */
export const techLevel = (t: string): number | null => (isTechType(t) ? TECH[t].upg?.level ?? TECH[t].heal ?? null : null);
