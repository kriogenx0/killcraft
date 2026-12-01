// Sidebar production: structures are placed first and then build on site (any number at once, see
// startSite and building.ts); queues of research (an age or the Aether Ward at the Town Hall, healing
// and Field Mechanics at the Hospital, weapons and armor at the Armory), researched one at a time in
// order, where the next level of an upgrade can queue behind the one before it; and queues of infantry and vehicles. Every Barracks (War Factory, Airfield) trains the next order on its
// line at the same time as the others, so a second one doubles the pace (updProduction). What can be built depends on the team's age (data/era.ts).
// The whole price (ore, wood, oil, Aether) is paid when an order starts. A player's order the side
// can't afford yet waits (in the queue, or as a placed site) and starts on its own once the side can
// pay; cancelling refunds what was paid, so a waiting order costs nothing to call off. The computer
// only orders what it can pay for now. Production runs at half speed on low power.
import { autoGather } from './autogather.ts';
import { aiPace, leaderHandicap } from './ai.ts';
import { ARMY_SLOW_FROM, ARMY_SLOW_STEP, LEADER_SPEED } from '../data/economy.ts';
import { raiseTo, refitBonus } from './refit.ts';
import { G, say, type Ent, type Production, type ProductionItem, type ProductionLine } from './state.ts';
import { noteTrained } from './stats.ts';
import { TS } from './const.ts';
import { UNIT, UNIT_TYPES, isUnitType, type UnitType } from '../data/unit.ts';
import { BUILDING, BLD_TYPES, NO_UPGRADE, isWall, type BldType } from '../data/building.ts';
import { ERA, LAST_ERA, MAX_HEAL, TECH, TECH_TYPES, UPGRADE_TRACKS, isTechType, type TechType, type UpgradeTrack } from '../data/era.ts';
import { SPELL } from '../data/spells.ts';
import { knowsSpell } from './spells.ts';
import { noUpgrades, upgradeOf } from './upgrade.ts';
import { addUnit, bldLevel, countOf, hasBuilding, lowPower } from './entity.ts';
import { MAX_WAYGATES } from '../data/aether.ts';
import { cancelSite, canPlaceType, exitTile, placeBuilding, wallLine } from './building.ts';
import { orderFix, orderHarvest, orderMove } from './order.ts';
import { onSeaGrid, tileOf, withGrid } from './state.ts';
import { autoTrawl } from './naval.ts';
import { keepResume } from './autogather.ts';
import { hatch } from './mystery.ts';

export type Buildable = UnitType | BldType | TechType;

/** Most units a production line (Barracks, War Factory, Airfield...) can have queued at once, all types together. */
export const QUEUE_MAX = 40;
const PRODUCER: Record<ProductionLine, BldType> = { structure: 'yard', infantry: 'barracks', vehicle: 'factory', air: 'airfield', naval: 'shipyard', tech: 'yard', hospital: 'hospital', armory: 'armory', arcane: 'magetower', works: 'works' };
const LINES: ProductionLine[] = ['structure', 'infantry', 'vehicle', 'air', 'naval', 'tech', 'hospital', 'armory', 'arcane', 'works'];
const FUNDS_NOTICE = 6;
const SHORT_MSG = { ore: 'Not enough ore', wood: 'Not enough wood', oil: 'Not enough oil', aether: 'Not enough Aether' };
const RES_NAME = { ore: 'ore', wood: 'wood', oil: 'oil', aether: 'Aether' };
const lastFundsNotice: number[] = [];

export const emptyProduction = (): Production => ({ structure: [], infantry: [], vehicle: [], air: [], naval: [], tech: [], hospital: [], armory: [], arcane: [], works: [] });
export const lineOf = (t: Buildable): ProductionLine => (isUnitType(t) ? UNIT[t].producer : isTechType(t) ? TECH[t].at ?? 'tech' : 'structure');
const defOf = (t: Buildable) => (isUnitType(t) ? UNIT[t] : isTechType(t) ? TECH[t] : BUILDING[t]);
/** Ore price. */
export const costOf = (t: Buildable): number => defOf(t).cost;
export interface Price { ore: number; wood: number; oil: number; aether: number }
export const priceOf = (t: Buildable): Price => { const d = defOf(t); return { ore: d.cost, wood: d.wood ?? 0, oil: d.oil ?? 0, aether: 'aether' in d ? d.aether ?? 0 : 0 }; };
/** Does the team have enough of every resource for the whole price? */
export const canAfford = (team: number, t: Buildable): boolean => { if (freeWorker(team, t)) return true; const p = priceOf(t); return G.credits[team] >= p.ore && G.wood[team] >= p.wood && G.oil[team] >= p.oil && (G.aether[team] ?? 0) >= p.aether; };
/**
 * Things that cost Aether stay hidden until the side first finds some. Creatures of myth only show
 * once the side has captured one of their kind (data/creatures.ts).
 */
const revealed = (team: number, t: Buildable): boolean => G.banned.includes(t) ? false :
  isUnitType(t) && UNIT[t].demon ? false : isUnitType(t) && UNIT[t].beast ? !!G.tamed[team]?.includes(t) : priceOf(t).aether <= 0 || !!G.aetherFound[team];
/** base seconds to train, build (with one Worker) or research it, before power, upgrades or army size */
export const timeOf = (t: Buildable): number => defOf(t).t;
/** "Train 3s", "Build 1m 30s", "Research 40s" */
export function timeText(t: Buildable): string {
  const s = Math.round(timeOf(t)), m = Math.floor(s / 60);
  const verb = isUnitType(t) ? 'Train' : isTechType(t) ? 'Research' : 'Build';
  return `${verb} ${m ? `${m}m${s % 60 ? ` ${s % 60}s` : ''}` : `${s}s`}`;
}
export const nameOf = (t: Buildable): string => defOf(t).name;
export const descOf = (t: Buildable): string => defOf(t).desc;

/**
 * A structure that opens the next age is built once: not after its age, and not while one stands or
 * rises. One that also researches (the Engine Works) stays on offer after its age, one at a time.
 */
const spentAdvance = (team: number, t: BldType): boolean => {
  const to = BUILDING[t].opens;
  if (to == null) return false;
  if (countOf(team, t) > 0 || to > G.maxEra) return true;
  return !BUILDING[t].produces && eraOf(team) >= to;
};

/** The team's current age (index into ERA). */
export const eraOf = (team: number): number => G.era[team] ?? 0;

/** The team's healing level (index into HEAL_RATE). */
export const healOf = (team: number): number => G.heal[team] ?? 0;

/** Research a team has queued (on any line), so the next level can queue behind it. */
const queuedTech = (team: number): TechType[] =>
  ([] as TechType[]).concat(...(['tech', 'hospital', 'armory', 'arcane', 'works'] as const).map((l) => (G.prod[team]?.[l] ?? []).map((it) => it.type).filter(isTechType)));

/** A team's healing level once everything queued is done. */
const plannedHeal = (team: number): number => Math.max(healOf(team), ...queuedTech(team).map((t) => TECH[t].heal ?? 0));

/** A team's level on an Armory track once everything queued is done. */
const plannedUpgrade = (team: number, track: UpgradeTrack): number =>
  Math.max(upgradeOf(team, track), ...queuedTech(team).map((t) => (TECH[t].upg?.track === track ? TECH[t].upg!.level : 0)));

/** The research that would take a team into its next age, if there is one (and it isn't queued already). */
export function nextTech(team: number): TechType | null {
  const t = TECH_TYPES.find((x) => TECH[x].age === eraOf(team) + 1) ?? null;
  // a campaign mission can hold every side in an age
  return t && TECH[t].age! <= G.maxEra && !queuedTech(team).includes(t) ? t : null;
}

/**
 * Each building's own upgrade (game/refit.ts) opens the next round of what it offers (Alex,
 * 2026-11-28): the second level of the Armory's and Hospital's research needs that building
 * upgraded once, the third level twice. The building that gates a research, if any.
 */
export const techGate = (t: TechType): BldType | null => { const at = TECH[t].at; return TECH[t].era > 0 && at && !NO_UPGRADE.includes(PRODUCER[at]) ? PRODUCER[at] : null; };

/** Is a research held back only because its building hasn't been upgraded far enough? */
const techOpen = (team: number, t: TechType): boolean => { const b = techGate(t); return !b || bldLevel(team, b) >= TECH[t].era; };

/** An advanced spell the side hasn't learned or queued, once its age allows it. */
const spellNext = (team: number, t: TechType): boolean => { const s = TECH[t].spell; return !!s && !knowsSpell(team, s) && TECH[t].era <= eraOf(team) && !queuedTech(team).includes(t); };

/** Is a research the next level (after any queued) of its line, as far as the team's age allows? */
const techNext = (team: number, t: TechType): boolean => {
  const { upg, heal, era } = TECH[t];
  if (era > eraOf(team)) return false;
  return upg ? upg.level === plannedUpgrade(team, upg.track) + 1 : heal != null && heal === plannedHeal(team) + 1;
};

/** The next healing research, after any queued, once the team's age and its Hospital's upgrades allow it. */
export function nextHeal(team: number): TechType | null {
  return TECH_TYPES.find((t) => TECH[t].heal != null && techNext(team, t) && techOpen(team, t)) ?? null;
}

/** The Aether Ward, once the side has found Aether and until it's researched (or queued). */
export function nextWard(team: number): TechType | null {
  return G.ward[team] ? null : TECH_TYPES.find((t) => TECH[t].ward && TECH[t].era <= eraOf(team) && !queuedTech(team).includes(t)) ?? null;
}

/** Field Mechanics, until it's researched (or queued). */
export function nextMech(team: number): TechType | null {
  return G.mech[team] ? null : TECH_TYPES.find((t) => TECH[t].mech && TECH[t].era <= eraOf(team) && !queuedTech(team).includes(t)) ?? null;
}

/** The advanced spells the Arcane Temple can research now: not learned or queued, and the age allows. */
export function nextSpells(team: number): TechType[] {
  return TECH_TYPES.filter((t) => { const s = TECH[t].spell; return !!s && !knowsSpell(team, s) && TECH[t].era <= eraOf(team) && techOpen(team, t) && !queuedTech(team).includes(t); });
}

/** The next level on each Armory (or Engine Works) track, after any queued, that the team's age and its building's upgrades allow. */
export function nextUpgrades(team: number, at: 'armory' | 'works' = 'armory'): TechType[] {
  return UPGRADE_TRACKS.flatMap((track) => TECH_TYPES.filter((t) => TECH[t].at === at && TECH[t].upg?.track === track && techNext(team, t) && techOpen(team, t)));
}

/**
 * Research the side's age allows next but its building isn't upgraded far enough for (shown greyed
 * in the sidebar with what it's waiting for). Only where that building stands.
 */
export function lockedResearch(team: number): TechType[] {
  const levels = TECH_TYPES.filter((t) => { const b = techGate(t); return !!b && hasBuilding(team, b) && (techNext(team, t) || spellNext(team, t)) && !techOpen(team, t) && revealed(team, t); });
  // the next age, once what it requires stands, while it waits on building upgrades
  const age = nextTech(team);
  if (age && revealed(team, age) && TECH[age].requires.every((r) => hasBuilding(team, r)) && ageNeeds(team, age).length) levels.push(age);
  return levels;
}

/**
 * Buildings a research waits on being upgraded to the age it starts in (Alex, 2026-11-30: Modern
 * needs a Barracks, War Factory and Armory upgraded to Industrial), in data order. One of each type
 * is enough; one not built yet counts as missing too.
 */
export function ageNeeds(team: number, t: TechType): BldType[] {
  return (TECH[t].upgraded ?? []).filter((b) => bldLevel(team, b) < TECH[t].era);
}

/** The building a greyed research is waiting on: its own building's upgrade, or the first one an age needs upgraded. */
export const researchGate = (team: number, t: TechType): BldType | null => techGate(t) ?? ageNeeds(team, t)[0] ?? null;

/** The level a research builds on (Surgeons on Field Dressing, Rifled Barrels on Tempered Steel), if any. */
function prevLevel(t: TechType): TechType | null {
  const { upg, heal } = TECH[t];
  if (upg) return upg.level > 1 ? TECH_TYPES.find((x) => TECH[x].upg?.track === upg.track && TECH[x].upg?.level === upg.level - 1) ?? null : null;
  if (heal) return heal > 1 ? TECH_TYPES.find((x) => TECH[x].heal === heal - 1) ?? null : null;
  return null;
}

/** Has the team finished this research? */
function researched(team: number, t: TechType): boolean {
  const { upg, heal, age, ward, mech, spell } = TECH[t];
  if (spell) return knowsSpell(team, spell);
  return upg ? upgradeOf(team, upg.track) >= upg.level : heal != null ? healOf(team) >= heal : age != null ? eraOf(team) >= age : ward ? !!G.ward[team] : mech ? !!G.mech[team] : false;
}

/** A queued research can start once the level it builds on is done. */
const canResearch = (team: number, t: Buildable): boolean => { const p = isTechType(t) ? prevLevel(t) : null; return !p || researched(team, p); };

/** Infantry the Town Hall trains while the side has no Barracks, so it can always get Workers back. */
const YARD_INFANTRY: readonly UnitType[] = ['worker'];

export function producerOf(team: number, line: ProductionLine): Ent | null {
  return producersOf(team, line)[0] ?? null;
}

/** Every finished building that trains on a line (Town Halls stand in for Barracks only while there are none). */
export function producersOf(team: number, line: ProductionLine): Ent[] {
  const own = (type: BldType) => G.ents.filter((e) => !e.dead && e.team === team && e.type === type && e.done);
  const at = own(PRODUCER[line]);
  return at.length || line !== 'infantry' ? at : own('yard');
}

export const isResearch = (line: ProductionLine): boolean => line === 'tech' || line === 'hospital' || line === 'armory' || line === 'arcane' || line === 'works';

/** What can be added to a research line now: the next level of each upgrade, after any already queued. */
function researchable(team: number, line: ProductionLine): TechType[] {
  if (!producerOf(team, line)) return [];
  if (line === 'armory' || line === 'works') return nextUpgrades(team, line).filter((t) => revealed(team, t));
  if (line === 'arcane') return nextSpells(team).filter((t) => revealed(team, t));
  if (line === 'hospital') return [nextHeal(team), nextMech(team)].filter((t): t is TechType => !!t);
  return [nextTech(team), nextWard(team)].filter((t): t is TechType => !!t && revealed(team, t) && TECH[t].requires.every((r) => hasBuilding(team, r)) && !ageNeeds(team, t).length);
}

/** A unit with a `limit` (the Titan) can't be trained while that many are alive or in training. */
const underLimit = (team: number, t: UnitType): boolean => {
  const n = UNIT[t].limit;
  return n == null || countOf(team, t) + G.prod[team][UNIT[t].producer].filter((x) => x.type === t).length < n;
};
export const atLimit = (team: number, t: Buildable): boolean => isUnitType(t) && !underLimit(team, t);

/**
 * A side whose Town Hall has fallen (none standing, none going up) but that still has a Worker to
 * build one: the Town Hall is all it can lay out, until a new one stands.
 */
const lostHall = (team: number): boolean =>
  countOf(team, 'yard') === 0 && revealed(team, 'yard') && G.ents.some((e) => !e.dead && e.team === team && e.type === 'worker');

/** What a team can build right now on a production line. */
export function available(team: number, line: ProductionLine): Buildable[] {
  if (line === 'structure' && !producerOf(team, line)) return lostHall(team) ? ['yard'] : [];
  if (!producerOf(team, line)) return [];
  const era = eraOf(team);
  if (line === 'structure') {
    // one Town Hall a side (Alex, 2026-11-28): it's only on offer once the side has none (lostHall)
    return BLD_TYPES.filter((t) => t !== 'yard' && BUILDING[t].era <= era && revealed(team, t) && BUILDING[t].requires.every((r) => hasBuilding(team, r)) && !spentAdvance(team, t) &&
      (t !== 'waygate' || countOf(team, 'waygate') < MAX_WAYGATES));
  }
  // research: what's queued (so it can be watched and called off) and what can queue next, in data order
  if (isResearch(line)) {
    const queued = G.prod[team][line].map((it) => it.type).filter(isTechType);
    return TECH_TYPES.filter((t) => queued.includes(t) || researchable(team, line).includes(t));
  }
  const yardOnly = line === 'infantry' && producerOf(team, line)?.type === 'yard';
  return UNIT_TYPES.filter((t) => UNIT[t].producer === line && !UNIT[t].hatched && (!yardOnly || YARD_INFANTRY.includes(t)) && UNIT[t].era <= era && era < (UNIT[t].until ?? Infinity) && revealed(team, t) && (UNIT[t].requires ?? []).every((r) => hasBuilding(team, r)) && unitGates(t).every((b) => bldLevel(team, b) >= UNIT[t].era));
}

/**
 * Every unit the side's current age offers, in a fixed order for the sidebar: Barracks, then War
 * Factory, then air; the Worker first, the Harvester right after it; captured creatures after the
 * regular units, and everything that costs Aether together at the end of its building's list; then
 * by age and in data order. Units it can't train yet (no Barracks, no Hospital) are
 * included, so the list never shuffles as buildings go up or fall.
 */
export function unitSlots(team: number): UnitType[] {
  const era = eraOf(team), LINES: ProductionLine[] = ['infantry', 'vehicle', 'air', 'naval'];
  // Aether units last, all together (captured creatures that cost Aether too); other captured creatures just before them
  const secret = (t: UnitType) => (priceOf(t).aether > 0 ? 2 : UNIT[t].beast ? 1 : 0);
  // the Harvester (the Worker's Modern replacement at the ore) sits right after the Worker
  const key = (t: UnitType) => t === 'harvester' ? [0, 0.5, 0, 0, 0] : [LINES.indexOf(UNIT[t].producer), t === 'worker' ? 0 : 1, secret(t), UNIT[t].era, UNIT_TYPES.indexOf(t)];
  return UNIT_TYPES.filter((t) => LINES.includes(UNIT[t].producer) && !UNIT[t].hatched && UNIT[t].era <= era && era < (UNIT[t].until ?? Infinity) && revealed(team, t))
    .sort((a, b) => { const ka = key(a), kb = key(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]; return 0; });
}

/**
 * Buildings whose upgrades open a unit (Alex, 2026-11-28: upgrading a Barracks, War Factory,
 * Airfield or Arcane Temple unlocks its next round): a unit of a later age needs the building that
 * trains it, and any it requires, upgraded to that age. The Harvester, the Modern ore gatherer,
 * is exempt so the economy never waits on a War Factory.
 */
const unitGates = (t: UnitType): BldType[] =>
  UNIT[t].era > 0 && t !== 'harvester' ? [PRODUCER[UNIT[t].producer], ...(UNIT[t].requires ?? [])] : [];

/** The building a unit is waiting on an upgrade of (it stands, but hasn't been upgraded to the unit's age), if any. */
export function unitUpgradeNeeds(team: number, t: UnitType): BldType | null {
  return unitGates(t).find((b) => hasBuilding(team, b) && bldLevel(team, b) < UNIT[t].era) ?? null;
}

/** What a unit the side can't train yet is waiting for: the building that trains it, or one it requires. */
export function unitNeeds(team: number, t: UnitType): BldType | null {
  const line = UNIT[t].producer, at = producerOf(team, line);
  const trainer = (BLD_TYPES.find((b) => BUILDING[b].produces === line) ?? null) as BldType | null;
  if (!at || (at.type === 'yard' && line === 'infantry' && !YARD_INFANTRY.includes(t))) return trainer;
  return (UNIT[t].requires ?? []).find((r) => !hasBuilding(team, r)) ?? null;
}

/**
 * A side with no Worker left (none alive, none paid for in training) gets its next one free (Alex,
 * 2026-11-27), from any building that trains Workers. It still has to be trained, so losing every
 * Worker, or the ore to buy one, never leaves a side unable to gather again. One at a time.
 */
export function freeWorker(team: number, t: Buildable): boolean {
  if (t !== 'worker') return false;
  if (G.ents.some((e) => !e.dead && e.team === team && e.type === 'worker')) return false;
  return !Object.values(G.prod[team] ?? {}).some((line) => line.some((it) => it.paid && it.type === 'worker'));
}

/** The first resource the team lacks for the whole price, or null if it can pay. */
export function shortOf(team: number, t: Buildable): keyof typeof SHORT_MSG | null {
  if (freeWorker(team, t)) return null;
  const p = priceOf(t);
  return G.credits[team] < p.ore ? 'ore' : G.wood[team] < p.wood ? 'wood' : G.oil[team] < p.oil ? 'oil' : (G.aether[team] ?? 0) < p.aether ? 'aether' : null;
}

function fundsNotice(team: number, short: keyof typeof SHORT_MSG, waiting = false): void {
  if (G.gameT - (lastFundsNotice[team] ?? -99) > FUNDS_NOTICE) {
    lastFundsNotice[team] = G.gameT;
    say(team, waiting ? `${SHORT_MSG[short]}: it starts when you have it` : SHORT_MSG[short]);
  }
}

/** The resource a waiting order is short of, as the player reads it ("ore", "Aether"), or null. */
export const waitingFor = (team: number, t: Buildable): string | null => { const s = shortOf(team, t); return s && RES_NAME[s]; };

/** Pay for an order; returns true if it came free (see freeWorker). */
function pay(team: number, type: Buildable): boolean {
  if (freeWorker(team, type)) { say(team, 'Out of Workers: the next one trains for free'); return true; }
  const p = priceOf(type);
  G.credits[team] -= p.ore;
  G.wood[team] -= p.wood;
  G.oil[team] -= p.oil;
  if (p.aether) G.aether[team] -= p.aether;
  return false;
}

/**
 * Queue an order. It starts (and is paid for in full) once it reaches the front of its line and the
 * side can pay. With `wait` (a player's order) one the side can't afford yet still queues and waits;
 * without it (the computer) it's turned down, and paid for up front. Returns false if it wasn't queued.
 * Structures don't queue: they start when placed (startSite), so for one this only reports a shortfall.
 */
export function enqueue(team: number, type: Buildable, wait = false): boolean {
  const line = lineOf(type), q = G.prod[team][line], research = isResearch(line);
  if (research && q.some((it) => it.type === type)) { say(team, 'Already queued'); return false; }
  if (!(research ? researchable(team, line) : available(team, line)).includes(type)) return false;
  if (atLimit(team, type)) { say(team, `Only ${UNIT[type as UnitType].limit} ${nameOf(type)} at a time`); return false; }
  const short = shortOf(team, type);
  if (line === 'structure') { if (short) fundsNotice(team, short); return false; }
  if (!research && q.length >= QUEUE_MAX) { say(team, `Queue full: ${QUEUE_MAX} units at most`); return false; }
  if (short && !wait) { fundsNotice(team, short); return false; }
  const it: ProductionItem = { type, prog: 0, spent: 0, ready: false, hold: false, paid: false };
  q.push(it);
  // the computer pays up front for everything it queues, so it never counts the same ore twice
  if (!wait) { it.free = pay(team, type); it.paid = true; it.spent = it.free ? 0 : priceOf(type).ore; }
  else payWaiting(team);
  if (!it.paid && q[0] === it && short) fundsNotice(team, short, true);
  return true;
}

/**
 * Start whatever is waiting for funds that the side can now pay for: the front order of each line,
 * then sites placed before they could be paid for, oldest first. A cheaper order can start while a
 * dearer one on another line still waits.
 */
export function payWaiting(team: number): void {
  // sites first, in the order they went down: the first one the side can't pay for yet holds back the
  // ones placed after it. Once paid, a Worker leaves what it was gathering to go and build it.
  for (const b of pendingSites(team)) {
    if (shortOf(team, b.type as BldType)) break;
    pay(team, b.type as BldType);
    b.unpaid = false;
    if (!builderNear(b)) sendBuilder(team, b);
  }
  for (const line of LINES) {
    // in queue order: the first unpaid order that can't be paid for yet holds back the ones behind it
    for (const it of G.prod[team][line]) {
      if (it.paid || it.hold) continue;
      if (shortOf(team, it.type)) break;
      it.free = pay(team, it.type);
      it.paid = true;
      it.spent = it.free ? 0 : priceOf(it.type).ore;
    }
  }
}

/** A team's sites placed before it could pay for them, oldest first: they wait, unbuilt, in this order. */
export function pendingSites(team: number): Ent[] {
  return G.ents.filter((e) => e.unpaid && !e.dead && e.team === team && e.kind === 'bld');
}

/**
 * What the side still lacks before each waiting site can start, counting the sites ahead of it
 * ("120 wood, 40 ore"), or '' for the one that can be paid for now.
 */
export function pendingNeeds(team: number): Map<Ent, string> {
  const out = new Map<Ent, string>(), sum: Price = { ore: 0, wood: 0, oil: 0, aether: 0 };
  const have: Price = { ore: G.credits[team] ?? 0, wood: G.wood[team] ?? 0, oil: G.oil[team] ?? 0, aether: G.aether[team] ?? 0 };
  for (const b of pendingSites(team)) {
    const p = priceOf(b.type as BldType), parts: string[] = [];
    for (const k of ['ore', 'wood', 'oil', 'aether'] as const) {
      sum[k] += p[k];
      const miss = Math.ceil(sum[k] - have[k]);
      if (miss > 0) parts.push(`${miss} ${RES_NAME[k]}`);
    }
    out.set(b, parts.join(', '));
  }
  return out;
}

/** Is a Worker already building a site close to this one (the next wall segment: it moves on to this after)? */
function builderNear(b: Ent): boolean {
  for (const w of G.ents) {
    if (w.dead || w.team !== b.team || w.type !== builderType(b) || w.order?.t !== 'heal') continue;
    const t = G.byId.get(w.order.tgt);
    if (t === b || (t && !t.dead && t.kind === 'bld' && !t.done && !t.unpaid && Math.hypot(t.x - b.x, t.y - b.y) <= 3 * TS)) return true;
  }
  return false;
}

/** Can the team lay out this structure here right now (available, affordable, and a free spot)? */
export function canStartSite(team: number, type: BldType, tx: number, ty: number): boolean {
  return available(team, 'structure').includes(type) && canAfford(team, type) && canPlaceType(type, tx, ty, team);
}

/**
 * Place a structure: pay its whole price and lay out a site for Workers to build. A wall can be laid
 * as a line to (ex, ey): every segment is its own site, paid in full as it goes down (segments where
 * something is in the way are skipped). With `wait` (a player's order) a site the side can't pay for
 * yet is still laid out and waits, unbuilt, until it can (payWaiting), while Workers keep gathering;
 * only then does one go to build it. Without `wait` (the computer)
 * placing stops where the money runs out.
 */
export function startSite(team: number, type: BldType, tx: number, ty: number, ex = tx, ey = ty, wait = false): Ent | null {
  if (!available(team, 'structure').includes(type)) return null;
  const line = isWall(type) ? wallLine(tx, ty, ex, ey) : [[tx, ty] as const];
  let first: Ent | null = null, n = 0, waiting: keyof typeof SHORT_MSG | null = null;
  for (const [x, y] of line) {
    // once one segment waits, the rest wait behind it so they're paid for in the order they went down
    const short: keyof typeof SHORT_MSG | null = waiting ?? shortOf(team, type);
    if (short && !wait) { fundsNotice(team, short); break; }
    const b = placeBuilding(team, type, x, y, line.length > 1);
    if (!b) continue;
    if (short) { b.unpaid = true; waiting = short; }
    else pay(team, type);
    first ??= b;
    n++;
  }
  if (waiting) say(team, `${SHORT_MSG[shortOf(team, type) ?? waiting]}: Workers keep gathering, then build it`);
  if (!first && line.length > 1) say(team, 'Cannot place there');
  if (n > 1) say(team, `${n} wall segments placed`);
  // a site that waits for funds keeps Workers at what they're doing: one goes once it's paid (payWaiting)
  if (first && !first.unpaid) sendBuilder(team, first);
  return first;
}

/** A Worker free to build: idle, or digging ore (not hauling from a mill or derrick, nor building already). */
const freeToBuild = (w: Ent): boolean => !w.order || (w.order.t === 'harvest' && !w.order.res) || w.order.t === 'move';

/** Who builds a site: Work Boats put up an Oil Rig out at sea, Workers everything else. */
export const builderType = (site: Ent): 'worker' | 'workboat' => (site.type === 'oilrig' ? 'workboat' : 'worker');

/** Sites only go up while Workers build them: send the nearest free Worker to a new one. */
export function sendBuilder(team: number, site: Ent): Ent | null {
  const boat = builderType(site) === 'workboat';
  const workers = G.ents.filter((e) => !e.dead && e.team === team && e.type === builderType(site));
  if (!workers.length) { say(team, boat ? 'Needs a Work Boat to build it' : 'Needs a Worker to build it'); return null; }
  // building comes before chopping wood: with nobody else free, take a chopper
  let free = workers.filter((w) => freeToBuild(w) || (boat && w.order?.t === 'harvest')); // a Work Boat leaves its hauling for it
  if (!free.length) free = workers.filter((w) => w.order?.t === 'harvest' && w.order.res === 'wood');
  // nearest first, but rather not one on its way home with a load (it'd carry it about the site)
  const cost = (w: Ent) => Math.hypot(w.x - site.x, w.y - site.y) + (w.carry > 0 && w.order?.t === 'harvest' && w.order.st === 'ret' ? 4 * TS : 0);
  const w = free.sort((a, c) => cost(a) - cost(c))[0];
  if (w) {
    if (w.order?.t === 'harvest') keepResume(w, { ...w.order }); // back to it once the site is up
    orderFix(w, site);
  }
  else say(team, boat ? 'No Work Boat free: right-click the site with Work Boats selected' : 'No Worker free: right-click the site with Workers selected');
  return w ?? null;
}

/** A team's structures still going up, oldest first (optionally of one type). */
export function sitesOf(team: number, type?: BldType): Ent[] {
  return G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'bld' && !e.done && (!type || e.type === type));
}

/** Cancel the newest queued item of a type (or the newest site of a structure, or the given item) and refund what was paid for it. */
export function cancel(team: number, type: Buildable, item?: ProductionItem): boolean {
  if (lineOf(type) === 'structure') {
    const site = sitesOf(team, type as BldType).pop();
    if (site) cancelSite(site);
    return !!site;
  }
  const q = G.prod[team][lineOf(type)];
  for (let i = q.length - 1; i >= 0; i--)
    if (item ? q[i] === item : q[i].type === type) {
      refund(team, q[i]);
      q.splice(i, 1);
      // a level queued on top of the one called off goes too (Rifled Barrels needs Tempered Steel)
      if (isResearch(lineOf(type))) dropOrphans(team, q);
      return true;
    }
  return false;
}

/** Give back what was paid for an order (nothing if it's still waiting for funds, or came free). */
function refund(team: number, it: ProductionItem): void {
  if (!it.paid || it.free) return;
  const p = priceOf(it.type);
  G.credits[team] += p.ore;
  G.wood[team] += p.wood;
  G.oil[team] += p.oil;
  G.aether[team] = (G.aether[team] ?? 0) + p.aether;
}

/** Call off (and refund) queued research whose lower level is neither done nor queued ahead of it. */
function dropOrphans(team: number, q: ProductionItem[]): void {
  const ahead = new Set<Buildable>();
  for (const it of [...q]) {
    const p = isTechType(it.type) ? prevLevel(it.type) : null;
    if (p && !researched(team, p) && !ahead.has(p)) { refund(team, it); q.splice(q.indexOf(it), 1); }
    else ahead.add(it.type);
  }
}

export function toggleHold(team: number, type: Buildable): void {
  const it = G.prod[team][lineOf(type)].find((x) => x.type === type);
  if (it && !it.ready) it.hold = !it.hold;
}

export function itemsOf(team: number, type: Buildable): ProductionItem[] {
  return G.prod[team][lineOf(type)].filter((x) => x.type === type);
}

function deliver(team: number, type: UnitType, b: Ent): void {
  // a Mystery Egg hatches into something special (game/mystery.ts)
  if (UNIT[type].hatches) {
    const out = hatch(team, eraOf(team));
    say(team, out === 'chicken' ? 'The Mystery Egg hatched... a Titan Chicken!' : `The Mystery Egg hatched a ${UNIT[out].name}!`);
    deliverUnit(team, out, b, false);
    return;
  }
  deliverUnit(team, type, b, true);
}

function deliverUnit(team: number, type: UnitType, b: Ent, announce: boolean): void {
  // a ship comes out onto the water beside its Shipyard, and paths on the sea from there
  if (UNIT[type].sea && !onSeaGrid()) { withGrid(true, () => deliverUnit(team, type, b, announce)); return; }
  // Workers and harvesters ignore rally points: they come out the usual side and go to work. A Spy
  // isn't an attack unit, so it doesn't march to the army rally point (a building's own still sends it)
  const muster = G.rally?.[team], spy = !UNIT[type].weapon && !!UNIT[type].cloak;
  const haul = !!UNIT[type].haul, rally = haul || (spy && muster && b.rally && b.rally.x === muster.x && b.rally.y === muster.y) ? null : b.rally;
  const [x, y] = exitTile(b, rally ?? undefined), u = addUnit(type, team, (x + 0.5) * TS, (y + 0.5) * TS);
  u.face = u.tface = Math.PI / 2;
  noteTrained(team, type);
  if (announce) say(team, `${UNIT[type].name} ready`);
  // a new Worker starts on Auto: off to whatever the side has least of
  if (type === 'worker') { if (!autoGather(u)) orderHarvest(u, x, y); }
  else if (haul) orderHarvest(u, x, y);
  else if (UNIT[type].trawl) autoTrawl(u); // a Work Boat goes straight out fishing
  else if (rally) orderMove(u, tileOf(rally.x), tileOf(rally.y));
}

function advance(team: number, type: TechType): void {
  const { age, heal, ward, mech, upg, spell, name } = TECH[type];
  if (spell) {
    G.spells[team] ??= [];
    if (!G.spells[team].includes(spell)) G.spells[team].push(spell);
    say(team, `${name} researched: spellcasters can cast ${SPELL[spell].name}`);
    return;
  }
  if (upg) {
    G.upg[team] ??= noUpgrades();
    G.upg[team][upg.track] = Math.max(G.upg[team][upg.track], upg.level);
    say(team, `${name} researched`);
    return;
  }
  if (mech) {
    G.mech[team] = true;
    say(team, `${name} researched: Medics now repair vehicles`);
    return;
  }
  if (ward) {
    G.ward[team] = true;
    say(team, `${name} researched`);
    return;
  }
  if (heal != null) {
    G.heal[team] = Math.min(MAX_HEAL, Math.max(healOf(team), heal));
    say(team, `${name} researched`);
    return;
  }
  G.era[team] = Math.min(LAST_ERA, Math.max(eraOf(team), age ?? 0));
  // the age's research upgrades the side's Town Halls with it: no separate upgrade to pay for
  for (const e of G.ents) if (!e.dead && e.team === team && e.type === 'yard' && e.done) raiseTo(e, G.era[team]);
  say(team, `${ERA[G.era[team]].name} age reached: Town Hall upgraded`);
}

/** A unit that fights (not a Worker, Harvester or Medic): these count toward the army and train slower as it grows. */
export const isFighter = (t: UnitType): boolean => !!UNIT[t].weapon && t !== 'worker' && !UNIT[t].haul;

/** Fighting units a side has on the field. */
export const armySize = (team: number): number => G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && isFighter(e.type as UnitType)).length;

/** How many times longer a new fighter takes to train for this side (1 up to ARMY_SLOW_FROM fighters). */
export function armySlow(team: number, size = armySize(team)): number {
  return 1 + Math.max(0, size - ARMY_SLOW_FROM) * ARMY_SLOW_STEP;
}

/** Can this building train this order? (a Town Hall standing in for the Barracks trains only Workers) */
const canTrain = (b: Ent, t: Buildable): boolean => b.type !== 'yard' || lineOf(t) !== 'infantry' || YARD_INFANTRY.includes(t as UnitType);

/**
 * Each producing building takes the next order on its line that nobody is training yet, so the line's
 * queue runs through every Barracks (War Factory, Airfield) at once. Research stays one at a time.
 * An order whose building falls keeps its progress and moves to the next free one; with none left
 * that can train it, it's refunded.
 */
export function updProduction(team: number, dt: number): void {
  const speed = (lowPower(team) ? 0.5 : 1) * (leaderHandicap(team) ? LEADER_SPEED : 1) * aiPace(team);
  let slow = 0; // worked out only when a fighter is in training
  payWaiting(team);
  for (const line of LINES) {
    const q = G.prod[team][line];
    if (!q.length) continue;
    const research = isResearch(line);
    const all = producersOf(team, line), at = research ? all.slice(0, 1) : all;
    // gone, or only a yard left, which trains nothing but Workers: refunded
    for (const it of [...q]) if (!it.ready && !at.some((b) => canTrain(b, it.type))) cancel(team, it.type, it);
    // keep each order on the building already training it; free the ones held or left without one
    const busy = new Set<number>();
    for (const it of q) {
      if (it.at == null) continue;
      if (it.hold || !it.paid || it.ready || !at.some((b) => b.id === it.at)) it.at = undefined;
      else busy.add(it.at);
    }
    // free buildings pick up the next orders in the queue
    for (const it of q) {
      if (busy.size >= at.length) break;
      if (it.at != null || it.hold || !it.paid || it.ready) continue;
      // a higher level waits for the one below it, even if that one is on hold
      if (research && !canResearch(team, it.type)) continue;
      const b = at.find((e) => !busy.has(e.id) && canTrain(e, it.type));
      if (!b) continue;
      it.at = b.id;
      busy.add(b.id);
    }
    for (const it of [...q]) {
      const b = it.at != null ? at.find((e) => e.id === it.at) : undefined;
      if (!b) continue;
      const big = isUnitType(it.type) && isFighter(it.type) ? (slow ||= armySlow(team)) : 1;
      it.prog += Math.min((speed * refitBonus(b) * dt) / (timeOf(it.type) * big), 1 - it.prog);
      if (it.prog < 1 - 1e-9) continue;
      q.splice(q.indexOf(it), 1);
      if (research) advance(team, it.type as TechType);
      else deliver(team, it.type as UnitType, b);
    }
  }
}

/**
 * What upgrading a building to an age opens (shown on its Upgrade button): the units of that age it
 * trains or that require it, and its research of that age. Hidden ones (Aether, captured creatures) are left out.
 */
export function unlocksAt(team: number, type: BldType, lvl: number): string[] {
  const units = UNIT_TYPES.filter((t) => UNIT[t].era === lvl && !UNIT[t].hatched && unitGates(t).includes(type) && revealed(team, t) && lvl < (UNIT[t].until ?? Infinity));
  const techs = TECH_TYPES.filter((t) => TECH[t].era === lvl && techGate(t) === type && revealed(team, t));
  return [...units, ...techs].map(nameOf);
}
