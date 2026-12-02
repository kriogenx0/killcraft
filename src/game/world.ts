// Setting up a match and advancing the simulation by one fixed step.
import { defaultEmblems, isEmblem, type EmblemId } from '../data/emblem.ts';
import type { FogMode, MapKind, WeatherMode } from '../data/setup.ts';
import { isWall } from '../data/building.ts';
import { placeSeaCatch, waterBodies } from './sea_map.ts';
import { G, allied, hooks, isShip, isSpy, say, setMapSize, unitDef, withGrid, type Goal, type Rush, type Tile } from './state.ts';
import { markStartStock, resetStats, sampleStats } from './stats.ts';
import { GRASS, MW, MH, SHALLOW, TS, WATER, floatable } from './const.ts';
import { WATER_LEVEL } from '../data/map.ts';
import { type MapLayout, START_CREDITS, START_WOOD, START_OIL, START_UNITS, hasSea, mapSizeFor } from '../data/map.ts';
import { START_ERA } from '../data/era.ts';
import { generateMap, mapLayout, rebuildBlk } from './map.ts';
import { addBuilding, addSource, addUnit, kill } from './entity.ts';
import { refreshHealRates, updUnit } from './unit.ts';
import { updBld } from './building.ts';
import { updProjs } from './combat.ts';
import { separate } from './move.ts';
import { updFx } from './fx.ts';
import { updFog } from './fog.ts';
import { regrowOre } from './ore.ts';
import { collect, dropSalvage } from './economy.ts';
import { bankAether, drawAether, regrowAether, pickUpShards, placeAether, shrineHeal, syncWaygates } from './aether.ts';
import { initCows } from './cows.ts';
import { addBeast, beastDied, captureBeasts, placeCreatures, respawnBeasts, satyrSong } from './creatures.ts';
import { noUpgrades } from './upgrade.ts';
import { available, emptyProduction, updProduction } from './production.ts';
import { teamColors } from '../data/team.ts';
import { ais, aiThink, campAlarm, resetAi } from './ai.ts';
import { AI_LEVEL } from '../data/setup.ts';
import { UNIT, UNIT_TYPES, isUnitType, type UnitType } from '../data/unit.ts';
import { bankLoot, updLeader } from './bounty.ts';
import { powerAlarm } from './power_alarm.ts';
import { onGate, placeGate, updHell } from './hell.ts';
import { applyGround, applyThings, type LockedMap } from './map_lock.ts';
import { initWeather, updWeather } from './weather.ts';
import { initWildfire, updWildfire } from './wildfire.ts';
import { updWaypoints } from './waypoint.ts';

const FOG_INTERVAL = 0.2;
const ORE_INTERVAL = 1;

export interface StartOptions {
  /** starting ore and wood, as a share of the normal amount */
  share?: number;
  /** the units each side starts with beside its yard */
  units?: readonly UnitType[];
  /** each team's side (2v2: [0, 1, 0, 1]); every team is its own side if left out */
  ally?: readonly number[];
  /** teams whose slot is closed: their corner stays empty */
  absent?: readonly boolean[];
  /** fog of war; Off is G.reveal, which the caller sets */
  fog?: FogMode;
  /** each team's emblem (looks only); left out, one each in order */
  emblems?: readonly EmblemId[];
  /** rain and storms (default Storms) */
  weather?: WeatherMode;
  /** the latest age a side may research (default Modern, so every age); campaign missions cap it */
  maxEra?: number;
  /** units, buildings and research nobody may use (campaign missions) */
  ban?: readonly string[];
  /** a winter map (looks only) */
  snow?: boolean;
  /** a desert map: shapes the land (oases, fewer lakes, more mesas) as well as the look */
  desert?: boolean;
  /** a forest map: thick woods (game/map.ts) */
  forest?: boolean;
  /** spring, summer, autumn and winter pass (game/seasons.ts) */
  seasons?: boolean;
  /** the map's shape (default Classic) */
  map?: MapKind;
  /** false: no creature lairs (campaign missions before 8; cows, sheep and unicorns stay) */
  wild?: boolean;
  /** false: no Gate of Hell (campaign missions) */
  gate?: boolean;
  /** false: no Aether deposits (campaign missions before 8) */
  aether?: boolean;
  /** a small map: the land is a square this many tiles across (campaign missions) */
  small?: number;
  /** the map's layout (bases, ore, oil, woods), instead of the standard one (campaign missions) */
  layout?: MapLayout | null;
  /** each side on its own island (campaign mission 5) */
  islands?: boolean;
  /** the computers against the player raid early (G.raids), and each starts with these raiders as well */
  raiders?: readonly UnitType[];
  /** how those raids go (G.rush) */
  rush?: Rush;
  /** the player's own extra troops at the start */
  guard?: readonly UnitType[];
  /** computers hold their main attacks until this game time (G.calm) */
  calm?: number;
  /** scattered enemies stand in this many patches spread over the land, well away from the player (Alex: mission 1) */
  patches?: number;
  /** scattered enemy troops come to help from this many tiles away (G.camps) */
  camps?: number;
  /** no wood but the layout's forests (G.oneWood) */
  oneWood?: boolean;
  /** wild creatures standing guard around the middle of the map (the layout's first forest, else the centre) */
  guards?: readonly UnitType[];
  /**
   * Enemy sides get no town: just these units, in small groups across the map (campaign mission 1,
   * Alex: "Don't go against a town yet. Just random units"). The side is beaten when they're all gone.
   */
  scatter?: readonly UnitType[];
  /** goals the player must meet as well as destroying the enemy (campaign) */
  goals?: readonly Goal[];
  /** no Town Halls at all: the player starts with `units` only (campaign mission 6) */
  noTown?: boolean;
  /** no wading between islands: only ships (and flyers) cross (campaign sea missions, Alex) */
  cutOff?: boolean;
  /** the player's side starts with every weapon and armor upgrade researched (campaign: Fleet Command) */
  upgraded?: boolean;
  /** a campaign mission's saved map (game/map_lock.ts): used instead of what the generator makes */
  locked?: LockedMap | null;
}

/**
 * Deepen the shallows away from the beaches, so troops can't wade from one island to the next
 * (Alex: "Both ship missions should be a sea map that land units cant get to"). The strip of shallows
 * along each shore stays, for landings.
 */
function cutOff(): void {
  const deep: number[] = [];
  for (let i = 0; i < MW * MH; i++) {
    if (G.terr[i] !== SHALLOW) continue;
    const x = i % MW, y = (i / MW) | 0;
    let shore = false;
    for (let dy = -1; dy <= 1 && !shore; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && !floatable(G.terr[ny * MW + nx])) { shore = true; break; }
    }
    if (!shore) deep.push(i);
  }
  for (const i of deep) { G.terr[i] = WATER; G.elev[i] = Math.min(G.elev[i], WATER_LEVEL - 0.35); }
}

/** Everything for the sea: banned on maps with no sea to sail. */
export const SEA_BANS: readonly string[] = ['shipyard', 'oilrig', ...UNIT_TYPES.filter((t) => UNIT[t].sea)];

/** Start a match on a seeded map. `teams` is 2 (one against one) or 4 (one base per corner: a free-for-all, or two sides of two with `ally`). */
export function initWorld(seed: number, teams = 2, start: StartOptions = {}): void {
  const share = start.share ?? 1, units = start.units ?? START_UNITS;
  const n = teams > 2 ? 4 : 2, each = <T>(f: () => T): T[] => Array.from({ length: n }, f);
  // the water maps are bigger (data/map.ts): every grid is remade at the size before anything goes on it
  setMapSize(mapSizeFor(start.map ?? 'classic', start.small ?? 0, !!start.layout));
  // ships only where there's a sea to sail (Alex: "some maps simply don't need sea buildings and units")
  const dry = !hasSea(start.map ?? 'classic') || !!start.layout || !!start.small;
  Object.assign(G, {
    ents: [], projs: [], fx: [], decals: [], nextId: 1, gameT: 0, over: false, winner: -1, outLog: [], aiLog: [],
    alertT: each(() => -99), powerT: each(() => -99), lastAlert: null, fog: start.fog ?? 'reveal', emblems: Array.from({ length: n }, (_, t) => (isEmblem(start.emblems?.[t]) ? start.emblems[t] : defaultEmblems(n)[t])), maxEra: start.maxEra ?? 2, banned: [...(start.ban ?? []), ...(dry ? SEA_BANS : [])], snow: !!start.snow && !start.desert, desert: !!start.desert, forest: !!start.forest && !start.snow && !start.desert, seasons: !!start.seasons && !start.snow && !start.desert, map: start.map ?? 'classic', small: start.small ?? 0, layout: start.layout ?? null, islands: !!start.islands, cutOff: !!start.cutOff, raids: !!start.raiders, rush: start.rush ?? null, calm: start.calm ?? 0, camps: start.camps ?? 0, oneWood: !!start.oneWood, goals: [...(start.goals ?? [])], goalsDone: [], wild: start.wild ?? true, mission: null, leader: -1, fogT: 0, aiT: 0, endT: 0, oreT: 0, teams: n,
    ally: Array.from({ length: n }, (_, t) => start.ally?.[t] ?? t), absent: Array.from({ length: n }, (_, t) => !!start.absent?.[t]),
    credits: each(() => Math.round(START_CREDITS * share)), wood: each(() => Math.round(START_WOOD * share)), oil: each(() => START_OIL), era: each(() => START_ERA), heal: each(() => 0), rally: each(() => null), upg: each(noUpgrades), prod: each(emptyProduction),
  });
  while (G.sight.length < n) G.sight.push(new Uint8Array(MW * MH));
  G.sight.length = n;
  G.byId.clear();
  resetStats();
  for (const s of G.sight) s.fill(0);
  resetAi(n);
  hadTown.clear();
  generateMap(seed);
  if (start.cutOff) cutOff();
  const locked = start.locked && applyGround(start.locked) ? start.locked : null;
  // no Gate of Hell on the Islands map: its demons could never reach anyone
  const wild = start.wild ?? true, gate = start.gate ?? (wild && G.map !== 'islands' && G.map !== 'inland');
  if (gate) placeGate();
  else G.hell = { gate: false, spawnT: 0, raidT: Infinity, archT: Infinity, prey: -1, burst: 0, burstT: 0, stay: 0, stir: false };
  const { yards, ore } = mapLayout();
  for (const [x, y] of ore) if (!gate || !onGate(x, y)) addSource(x, y); // the Gate of Hell stands in for the middle field's rock
  // sea shoals and oil slicks for Work Boats, on skirmish maps with a big sea (game/sea_map.ts)
  if (!start.layout && !start.small) for (const [x, y] of placeSeaCatch(G.seed, !!start.cutOff)) addSource(x, y);
  const scattered = (team: number) => !!start.scatter?.length && G.ally[team] !== G.ally[0];
  yards.forEach(([x, y], team) => {
    if (G.absent[team]) return;
    if (scattered(team)) { scatterUnits(team, start.scatter ?? [], start.patches ? patchSpots(start.patches, yards[0], seaFleet(start.scatter ?? [])) : [[x + 1, y + 1], ...ore.slice(2)]); return; }
    if (!start.noTown) addBuilding('yard', team, x, y, false);
    // the starting Workers face the middle of the map (an army with no town stands where the Town Hall would, five abreast)
    const face = Math.atan2(MH / 2 - y, MW / 2 - x), cols = start.noTown ? 5 : 2, x0 = start.noTown ? x - 1 : x + 3.5;
    // a fleet (campaign: Fleet Command) floats on the open sea nearest the base instead
    const fleet = start.noTown && seaFleet(units) ? fleetSpots([x + 1, y + 1], units.length) : null;
    units.forEach((type, i) => {
      const [ux, uy] = fleet?.[i] ?? [x0 + (i % cols), y + 1 + Math.floor(i / cols)];
      const u = addUnit(type, team, ux * TS, uy * TS);
      u.face = u.tface = face;
    });
    if (team === 0) (start.guard ?? []).forEach((type, i) => {
      const u = addUnit(type, team, (x + 3.5 + (i % 2)) * TS, (y + 3 + Math.floor(i / 2)) * TS);
      u.face = u.tface = face;
    });
    if (G.ally[team] !== G.ally[0]) (start.raiders ?? []).forEach((type, i) => {
      const u = addUnit(type, team, (x + 3.5 + (i % 2)) * TS, (y + 3 + Math.floor(i / 2)) * TS);
      u.face = u.tface = face;
    });
  });
  // a fully upgraded side (campaign: Fleet Command): every weapon and armor track at its top level
  if (start.upgraded) G.upg[0] = { infWeapon: 3, infArmor: 3, vehWeapon: 3, vehArmor: 3, engine: 3, powder: 3 };
  rebuildBlk();
  placeAether(G.seed, start.aether ?? true);
  rebuildBlk();
  if (wild) placeCreatures(G.seed);
  else G.respawns = [];
  // creatures guarding the middle (campaign, The Last Grove): in a ring around it, each on open ground
  if (start.guards?.length) {
    const [cx, cy] = mapLayout().forests[0] ?? [MW / 2, MH / 2];
    start.guards.forEach((type, k) => {
      const a = (k / start.guards!.length) * Math.PI * 2 + 0.4;
      for (let r = 5; r < 10; r++) {
        const x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * r);
        if (G.terr[y * MW + x] !== GRASS || G.blk[y * MW + x] || G.ore[y * MW + x]) continue;
        const u = addBeast(type, (x + 0.5) * TS, (y + 0.5) * TS);
        u.face = u.tface = a + Math.PI;
        break;
      }
    });
  }
  if (locked) {
    // the saved map as it was locked, whatever the placement code does today
    applyGround(locked);
    applyThings(locked, Array.from({ length: n }, (_, t) => t).filter((t) => !G.absent[t] && scattered(t)));
    // the offshore oil is the saved map's, so its slicks (what the renderer draws) are found from it
    G.slicks = lockedSlicks();
  }
  // a mission's guards can't be captured (Alex): they fight to the death
  if (start.guards?.length) for (const e of G.ents) if (e.wild && start.guards.includes(e.type as UnitType)) e.wild.guard = true;
  rebuildBlk();
  initCows();
  initWeather(start.weather ?? 'storms');
  initWildfire();
  if (start.cutOff) chartHomeOil();
  updFog();
}

/** The heart of each patch of oil out on the water: its richest tile. */
function lockedSlicks(): Tile[] {
  const out: Tile[] = [], seen = new Uint8Array(MW * MH);
  for (let s = 0; s < MW * MH; s++) {
    if (seen[s] || G.oilField[s] <= 0 || !floatable(G.terr[s])) continue;
    let best = s;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop() as number;
      if (G.oilField[i] > G.oilField[best]) best = i;
      for (const j of [i + 1, i - 1, i + MW, i - MW]) if (j >= 0 && j < MW * MH && !seen[j] && G.oilField[j] > 0 && floatable(G.terr[j])) { seen[j] = 1; stack.push(j); }
    }
    out.push([best % MW, (best / MW) | 0]);
  }
  return out;
}

/**
 * Each side knows where the oil off its own shore is (Alex couldn't find the sea oil on Shipwrights):
 * the nearest offshore oil starts explored, so it shows through the fog and on the minimap.
 */
function chartHomeOil(): void {
  mapLayout().yards.forEach(([yx, yy], team) => {
    const sight = G.sight[team];
    if (!sight) return;
    let best = -1, bd = Infinity;
    for (let i = 0; i < MW * MH; i++) {
      if (G.oilField[i] <= 0 || !floatable(G.terr[i])) continue;
      const d = Math.hypot(i % MW - yx - 1, ((i / MW) | 0) - yy - 1);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    const bx = best % MW, by = (best / MW) | 0;
    for (let y = by - 5; y <= by + 5; y++) for (let x = bx - 5; x <= bx + 5; x++)
      if (x >= 0 && y >= 0 && x < MW && y < MH && Math.hypot(x - bx, y - by) <= 5 && !sight[y * MW + x]) sight[y * MW + x] = 1;
  });
}

/** Put a side's units in small groups at these spots (round-robin), each on open ground by its spot. */
/** Tiles from the player's start that no patch of scattered enemies stands within. */
const PATCH_CLEAR = 16;
/** The same out at sea (the water maps are bigger and ships see and shoot farther) */
const SEA_PATCH_CLEAR = 32;

/**
 * `n` spots spread as far apart as the land allows, none within PATCH_CLEAR of the player's start:
 * each the open grass farthest from the start and every spot already picked.
 */
function patchSpots(n: number, yard: Tile, sea = false): Tile[] {
  // at sea, clear of where the player's fleet floats (the open water nearest the base)
  const [px, py] = sea ? fleetSpots([yard[0] + 1, yard[1] + 1], 1).map(([x, y]): Tile => [x - 1, y - 1])[0] ?? yard : yard;
  const spots: Tile[] = [[px + 1, py + 1]], out: Tile[] = [], open = sea ? mainSea() : null;
  for (let k = 0; k < n; k++) {
    let best: Tile | null = null, bd = -1;
    for (let y = 2; y < MH - 2; y += 2)
      for (let x = 2; x < MW - 2; x += 2) {
        if (!(open ? open(y * MW + x) && Math.min(x, y, MW - x, MH - y) > 10 : G.terr[y * MW + x] === GRASS) || Math.hypot(x - px - 1, y - py - 1) < (sea ? SEA_PATCH_CLEAR : PATCH_CLEAR)) continue;
        const d = Math.min(...spots.map(([a, b]) => Math.hypot(a - x, b - y)));
        if (d > bd) { bd = d; best = [x, y]; }
      }
    if (!best) break;
    spots.push(best);
    out.push(best);
  }
  return out.length ? out : [[px + 1, py + 1]];
}

/** Are these all ships (a fleet)? */
const seaFleet = (units: readonly UnitType[]): boolean => units.length > 0 && units.every((t) => !!UNIT[t].sea);

/**
 * The biggest body of water on the map: where a mission's fleets float, so every ship can reach every
 * other. Tiles a ship can't sit on (shallows by the beach) and the edge of the map are left out.
 */
function mainSea(): (i: number) => boolean {
  const { label, size } = waterBodies();
  let big = 0;
  size.forEach((n, id) => { if (n > (size[big] ?? 0)) big = id; });
  return (i: number) => {
    const x = i % MW, y = (i / MW) | 0;
    if (label[i] !== big || G.terr[i] !== WATER || x < 3 || y < 3 || x >= MW - 3 || y >= MH - 3) return false;
    // a ship's berth: open deep water all round
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (G.terr[i + dy * MW + dx] !== WATER) return false;
    return true;
  };
}

/** `n` berths on the open sea nearest a spot (tile centres), two tiles apart. */
function fleetSpots([sx, sy]: Tile, n: number): Tile[] {
  const open = mainSea(), all: [number, number, number][] = [];
  for (let y = 2; y < MH - 2; y += 2) for (let x = 2; x < MW - 2; x += 2) if (open(y * MW + x)) all.push([x, y, Math.hypot(x - sx, y - sy)]);
  all.sort((a, b) => a[2] - b[2]);
  return all.slice(0, n).map(([x, y]) => [x + 0.5, y + 0.5]);
}

function scatterUnits(team: number, units: readonly UnitType[], spots: Tile[]): void {
  const taken = new Set<number>(), open = seaFleet(units) ? mainSea() : null;
  units.forEach((type, k) => {
    const [sx, sy] = spots[k % spots.length];
    let best = -1, bd = Infinity;
    // the nearest open grass to the spot that nobody stands on, a little away from ore rocks
    const R = open ? 12 : 8; // ships need more room
    for (let y = Math.max(1, sy - R); y < Math.min(MH - 1, sy + R + 1); y++)
      for (let x = Math.max(1, sx - R); x < Math.min(MW - 1, sx + R + 1); x++) {
        const i = y * MW + x, d = Math.hypot(x - sx, y - sy);
        if (d < 2 || taken.has(i) || !(open ? open(i) : G.terr[i] === GRASS)) continue;
        if (d < bd) { bd = d; best = i; }
      }
    if (best < 0) return;
    taken.add(best);
    // a ship takes the tiles round it too
    if (open) for (const d of [1, -1, MW, -MW, MW + 1, MW - 1, -MW + 1, -MW - 1]) taken.add(best + d);
    const u = addUnit(type, team, (best % MW + 0.5) * TS, (Math.floor(best / MW) + 0.5) * TS);
    u.face = u.tface = Math.random() * Math.PI * 2;
  });
}

/**
 * A campaign enemy down to its cloaked units (no buildings, nothing else armed) can't hide them
 * (Shipwrights sims stalled for an hour on one lone enemy Submarine nobody could find).
 */
const hadTown = new Set<number>();
function surfaceStragglers(): void {
  if (!G.mission) return;
  // sides with a building or an armed unit out in the open aren't down to their hidden ones
  const open = new Set<number>();
  for (const e of G.ents) {
    if (!e.dead && ((e.kind === 'bld' && !isWall(e.type)) || (e.kind === 'unit' && !!unitDef(e).weapon && !unitDef(e).cloak))) open.add(e.team);
    if (!e.dead && e.type === 'yard') hadTown.add(e.team);
  }
  // with a town gone, its last hidden Submarines have no port to come back to: they're scuttled
  // (a scattered fleet that never had a town, Fleet Command, only has them surface)
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || e.team < 0 || allied(e.team, 0) || open.has(e.team) || !unitDef(e).cloak) continue;
    if (hadTown.has(e.team) && unitDef(e).sea) kill(e);
    else e.shownT = G.gameT + 3;
  }
}

export const GOAL_TEXT: Record<Goal, string> = { derrick: 'Build an Oil Well', industrial: 'Upgrade the Town Hall to the Industrial age', shipyard: 'Build a Shipyard on the shore', oilrig: 'Build an Oil Rig out on the sea' };
const goalMet = (g: Goal): boolean => g === 'industrial' ? G.era[0] >= 1 : G.ents.some((e) => !e.dead && e.team === 0 && e.type === g && e.done);

/** How many of the enemy's buildings and fighting units are left (for the mission goals). */
export const foesLeft = (): number => G.ents.filter((e) => !e.dead && e.team >= 0 && !allied(e.team, 0) && ((e.kind === 'bld' && !isWall(e.type)) || (e.kind === 'unit' && !!unitDef(e).weapon))).length;

/** A side is still in the game while it has a building (walls don't count) or an armed unit. */
export const alive = (team: number) => G.ents.some((e) => !e.dead && e.team === team && ((e.kind === 'bld' && !isWall(e.type)) || (e.kind === 'unit' && !!unitDef(e).weapon)));

/** Seconds the last buildings burn before the match is called. */
const FALL_SECONDS = 2.5;

/**
 * A side that has lost (Alex's rule): it has no Town Hall, no units at all (counting units it has paid
 * for and is training), and nothing left that trains Workers. A side with no Worker gets its next one
 * free (freeWorker in production.ts), so having no ore never puts it out of the game.
 */
export function stranded(team: number): boolean {
  // a lone Spy can't rebuild, and nobody can find it to finish the side off, so it doesn't count
  if (G.ents.some((e) => !e.dead && e.team === team && ((e.kind === 'unit' && !isSpy(e)) || (e.type === 'yard' && e.done)))) return false;
  if (Object.values(G.prod[team]).some((line) => line.some((it) => it.paid && isUnitType(it.type)))) return false;
  return !available(team, 'infantry').includes('worker');
}

/** Every building a stranded side still has blows up, and the side is out of the game. */
function fall(team: number): boolean {
  const left = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'bld');
  if (!left.length) return false;
  const why = 'no Town Hall, no units and nothing that trains Workers';
  knockOut(team, `its base blew up: ${why}`);
  for (const e of left) { kill(e); dropSalvage(e); }
  for (let t = 0; t < G.teams; t++) say(t, t === team ? `Your base is lost: ${why}` : `${teamColors(team).name}'s base has fallen: ${why}`);
  return true;
}

/** A side in a team game that can't rebuild but has a teammate who can: say so once. */
function down(team: number): void {
  if (G.outLog?.some((o) => o.team === team)) return;
  knockOut(team, 'no Town Hall, no units and no way to train a Worker');
  const who = teamColors(team).name;
  for (let t = 0; t < G.teams; t++) {
    if (t === team) say(t, 'You are down: no Town Hall and no units. A teammate can revive you from their Town Hall');
    else if (allied(t, team)) say(t, `${who} is down: select your Town Hall and press Revive ${who}`);
    else say(t, `${who} is down`);
  }
}

/** A player gave up: everything their side has is destroyed and it's out of the game. */
export function surrender(team: number): void {
  knockOut(team, 'surrendered');
  for (const e of G.ents) if (!e.dead && e.team === team) kill(e);
  for (let t = 0; t < G.teams; t++) if (t !== team) say(t, `${teamColors(team).name} surrendered.`);
}

/** Note the first time a side is out of the game, and why. */
function knockOut(team: number, why: string): void {
  if (!G.outLog) G.outLog = []; // a game saved before the log existed
  if (!G.outLog.some((o) => o.team === team)) G.outLog.push({ team, t: G.gameT, why });
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** How each side that went out of the game went out, in order: for the end screen and server logs. */
export const outReasons = (name: (team: number) => string = (t) => teamColors(t).name): string[] =>
  (G.outLog ?? []).map((o) => `${name(o.team)} was knocked out at ${clock(o.t)}: ${o.why}.`);

export function update(dt: number): void {
  if (G.gameT === 0) markStartStock();
  G.gameT += dt;
  refreshHealRates();
  for (const e of G.ents) {
    if (e.dead) continue;
    try {
      if (e.kind === 'unit') { if (isShip(e)) withGrid(true, () => updUnit(e, dt)); else updUnit(e, dt); }
      else if (e.kind === 'bld') updBld(e, dt);
    } catch (err) {
      hooks.error(err);
      e.order = null;
      e.path = null;
    }
  }
  updWaypoints();
  pickUpShards();
  for (let team = 0; team < G.teams; team++) updProduction(team, dt);
  updProjs(dt);
  updWeather(dt);
  updWildfire(dt);
  separate();
  updFx(dt);
  if (G.ents.some((e) => e.dead)) {
    G.ents = G.ents.filter((e) => {
      if (e.dead) { G.byId.delete(e.id); if (e.kind === 'unit' && e.afloat == null) beastDied(e); }
      return !e.dead;
    });
  }
  G.oreT -= dt;
  if (G.oreT <= 0) { G.oreT = ORE_INTERVAL; regrowOre(); updLeader(); sampleStats(); collect(ORE_INTERVAL); drawAether(ORE_INTERVAL); regrowAether(ORE_INTERVAL); bankAether(); bankLoot(); shrineHeal(ORE_INTERVAL); syncWaygates(); captureBeasts(ORE_INTERVAL); respawnBeasts(); satyrSong(ORE_INTERVAL); updHell(); campAlarm(); surfaceStragglers(); powerAlarm(); }
  G.fogT -= dt;
  if (G.fogT <= 0) { G.fogT = FOG_INTERVAL; updFog(); }
  // each computer player thinks as often as its difficulty allows
  ais.forEach((a, team) => {
    if (!a.on || team >= G.teams) return; // sides left over from a bigger match sit out
    a.thinkT -= dt;
    if (a.thinkT > 0) return;
    a.thinkT = AI_LEVEL[a.level].think;
    try { aiThink(team); } catch (err) { hooks.error(err); }
  });
  G.endT -= dt;
  if (G.endT <= 0 && G.gameT > 3 && !G.over) {
    G.endT = 1;
    // stranded sides go up in flames; give the explosions a moment before calling the match
    let fell = false;
    const playing = Array.from({ length: G.teams }, (_, t) => t).filter((t) => !G.absent?.[t]);
    const beaten = playing.filter(stranded);
    for (const t of beaten) {
      // a team loses only when none of it can rebuild: while a teammate still can, a beaten side
      // holds on (what's left of its base stands) and that teammate can revive it (revive.ts)
      if (playing.some((a) => !beaten.includes(a) && a !== t && allied(a, t))) down(t);
      else if (fall(t)) fell = true;
    }
    if (fell) { G.endT = FALL_SECONDS; return; }
    const left = playing.filter(alive);
    for (const t of playing) if (!left.includes(t)) knockOut(t, 'no buildings and no fighting units left');
    // a mission's goals, met once and kept
    for (const g of G.goals) if (!G.goalsDone.includes(g) && goalMet(g)) { G.goalsDone.push(g); say(0, `Goal done: ${GOAL_TEXT[g]}`); }
    // the match is over when one side is left (in a team game, allies win together); a mission isn't won until its goals are met too
    const playerWins = left.length > 0 && left.every((t) => allied(t, 0));
    if (playerWins && G.goals.some((g) => !G.goalsDone.includes(g))) return;
    if (left.every((t) => allied(t, left[0]))) { G.over = true; G.winner = left[0] ?? -1; }
  }
}
