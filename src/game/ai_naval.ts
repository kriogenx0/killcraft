// The computer at sea (game/naval.ts): a Shipyard by the base once there's something out on the water
// for it (sea shoals or oil slicks, or enemy ships), Work Boats to fish them, and a small fleet that
// guards the home waters and sails against the enemy's ships and coast in waves.
import { aiNote, ais } from './ai.ts';
import { G, hostile, isShip, tileOf, unitDef, type Ent, type Tile } from './state.ts';
import { MH, MW, TS } from './const.ts';
import { BUILDING, isWall } from '../data/building.ts';
import { UNIT, type UnitType } from '../data/unit.ts';
import { countOf } from './entity.ts';
import { canPlaceType } from './building.ts';
import { available, canAfford, costOf, enqueue, priceOf, sitesOf, startSite } from './production.ts';
import { orderMove } from './order.ts';
import { berth, orderBoard, orderLand, roomOn, seaCatchLeft, seaFree, seaOilAt, shipyardsOf } from './naval.ts';
import { oilLeft, seaOilNear } from './economy.ts';
import { withGrid } from './state.ts';
import { pathFor } from './path.ts';
import { cloakedFrom } from './aether.ts';

/** Seconds between looks for a Shipyard site (scanning the shore is not free). */
const SITE_LOOK = 20;
/** Work Boats a side keeps while there's catch out on the water. */
const BOATS = 2;
/** Warships kept per age reached, on top of a base few. */
const FLEET_BASE = 3, FLEET_PER_AGE = 2;
/** A fleet this big sails out against the enemy. */
const FLEET_WAVE = 4;
/** Enemy ships this close to home (tiles) are driven off by the whole fleet. */
const HOME_WATERS = 20;
/** Ore kept in the bank by the fleet's training, so the land army and buildings still get paid. */
const NAVY_KEEP = 300;
/** At most one warship for every this many fighters on land (plus the base few), unless enemy ships are about. */
const LAND_PER_SHIP = 3;

/** Transports a side keeps on the Islands map (one more from the Industrial age, when Landing Craft come). */
const TRANSPORTS = 2;
/** A landing party sets off with at least this many troops at home to send, */
const PARTY_MIN = 4;
/** and leaves once it is full or has waited this long (seconds) for the rest to come aboard. */
const LOAD_WAIT = 30;
/** Troops within this many tiles of the Town Hall count as at home, to be ferried. */
const HOME_R = 32;

/** Seconds a side keeps a Submarine it has seen in mind (where it was, and that the enemy has them). */
const SUB_MEMORY = 120;

const lookT: number[] = [];
/** Enemy Submarines each side has seen (or been torpedoed by): id -> where and when. */
const subsSeen: Map<number, { x: number; y: number; t: number }>[] = [];
/** When each transport (by id) started taking a party aboard. */
const loadT = new Map<number, number>();

const ownShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && isShip(e));
const warships = (team: number): Ent[] => ownShips(team).filter((e) => !!unitDef(e).weapon);
const foeShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.kind === 'unit' && isShip(e) && hostile(e.team, team));

/** Whether this side wants a Shipyard at all: something out on the water worth having, or ships to answer. */
function wantsYard(team: number): boolean {
  if (G.banned.includes('shipyard')) return false;
  // an enemy Shipyard means a navy is coming: a lost yard is put back up to answer it
  const foeYard = G.ents.some((e) => !e.dead && e.type === 'shipyard' && hostile(e.team, team));
  return cutOff() || seaCatchLeft('ore') || seaCatchLeft('oil') || foeShips(team).length > 0 || foeYard;
}

/** On the Islands map nobody walks to anyone: the army crosses by transport. */
const cutOff = (): boolean => G.map === 'islands' && !G.layout;

/** Farthest a Shipyard goes from the base (tiles): the nearest shore, not one by the enemy. */
const YARD_FAR = 30;

/** The spot for a Shipyard against the shore nearest the base, or null. */
function yardSite(team: number): Tile | null {
  const s = BUILDING.shipyard.size;
  const own = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'bld' && !isWall(e.type)).map((e) => [e.x / TS, e.y / TS]);
  if (!own.length) return null;
  let best: Tile | null = null, bestD = YARD_FAR;
  for (let ty = 0; ty + s <= MH; ty++) for (let tx = 0; tx + s <= MW; tx++) {
    if (!seaFree((ty + 1) * MW + tx + 1) && !seaFree(ty * MW + tx) && !seaFree((ty + s - 1) * MW + tx + s - 1)) continue;
    const cx = tx + s / 2, cy = ty + s / 2;
    let d = Infinity;
    for (const [x, y] of own) d = Math.min(d, Math.hypot(cx - x, cy - y));
    if (d < bestD && canPlaceType('shipyard', tx, ty, team)) { best = [tx, ty]; bestD = d; }
  }
  return best;
}

/** Put up a Shipyard once the base is going (a Refinery and a Barracks) and there's ore to spare. */
function yardBuild(team: number): void {
  if (countOf(team, 'shipyard') > 0 || sitesOf(team, 'shipyard').length) return;
  if (!available(team, 'structure').includes('shipyard') || !wantsYard(team)) return;
  if (countOf(team, 'refinery') < 1 || countOf(team, 'barracks') < 1) return;
  if (!canAfford(team, 'shipyard') || G.credits[team] - costOf('shipyard') < 400) return;
  if (G.gameT < (lookT[team] ?? 0)) return;
  lookT[team] = G.gameT + SITE_LOOK;
  const site = yardSite(team);
  if (site) startSite(team, 'shipyard', site[0], site[1]);
}

/** Big warships (Ironclads, Cruisers), the Submarine's prey. */
const BIG: readonly UnitType[] = ['ironclad', 'cruiser'];
/** Ships whose depth charges find and sink Submarines. */
const HUNTERS: readonly UnitType[] = ['speedboat', 'destroyer'];
/** Small, fast warships (Longships, Speed Boats, Destroyers), the big warships' prey. */
const LIGHT: readonly UnitType[] = ['longship', 'speedboat', 'destroyer'];
const isType = (e: Ent, ts: readonly UnitType[]): boolean => ts.includes(e.type as UnitType);

/**
 * Note the enemy Submarines this side can see right now (close to a ship that spots them, or showing
 * themselves as they fire), and forget old sightings. Nobody knows about a Submarine it never saw.
 */
function watchSubs(team: number): Map<number, { x: number; y: number; t: number }> {
  const seen = (subsSeen[team] ??= new Map());
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || !unitDef(e).submerged || !hostile(e.team, team)) continue;
    if (!cloakedFrom(e, team)) seen.set(e.id, { x: e.x, y: e.y, t: G.gameT });
  }
  for (const [id, s] of seen) {
    const e = G.ents.find((o) => o.id === id);
    if (!e || e.dead || G.gameT - s.t > SUB_MEMORY) seen.delete(id);
  }
  return seen;
}

/**
 * A warship to train, by the sea's counters: Submarines against the enemy's Ironclads and Cruisers,
 * Destroyers and Speed Boats against its Submarines, Ironclads and Cruisers against its Destroyers,
 * Speed Boats and Longships. With nothing to answer, an even fleet that always has a ship or two
 * able to find Submarines once the Industrial age brings them.
 */
export function pickWarship(team: number, can: readonly string[]): UnitType | null {
  const foe = foeShips(team).filter((e) => !!unitDef(e).weapon && !unitDef(e).submerged);
  const subs = watchSubs(team).size, big = foe.filter((e) => isType(e, BIG)).length, light = foe.filter((e) => isType(e, LIGHT)).length;
  const own = warships(team), hunters = own.filter((e) => isType(e, HUNTERS)).length, mySubs = own.filter((e) => unitDef(e).submerged).length;
  const rich = G.credits[team] > 3000;
  const opts: [UnitType, number][] = [
    ['longship', 3],
    ['speedboat', 1.5 + 3 * subs],
    ['destroyer', 2 + 5 * subs + light],
    ['ironclad', 2.5 + 1.5 * light],
    ['cruiser', (rich ? 2 : 0.5) + light],
    // Submarines only pay against big warships: one for every big ship the enemy floats, a spare few otherwise
    ['submarine', big ? 4 * Math.max(0, big - mySubs) + 1 : mySubs < 1 ? 0.6 : 0.2],
  ];
  // choose among what the yard can build, not only what's affordable right now, so the dearer ships
  // the counters call for are saved up for instead of always buying another cheap one
  const ok = opts.filter(([t, w]) => w > 0 && can.includes(t));
  if (!ok.length) return null;
  // older ships drop out once the yard builds better ones
  const top = Math.max(...ok.map(([t]) => UNIT[t].era ?? 0));
  let fresh = ok.filter(([t]) => (UNIT[t].era ?? 0) >= top - 1);
  // the enemy has Submarines and nothing here can find them: a hunter first; and from the Industrial
  // age, one hunter for every four warships so a Submarine never catches the fleet blind
  const needHunter = (subs > 0 && hunters < Math.ceil(subs * 0.75)) || (own.length >= 3 && hunters * 4 < own.length);
  const pickHunters = fresh.filter(([t]) => HUNTERS.includes(t));
  if (needHunter && pickHunters.length) fresh = pickHunters;
  let r = Math.random() * fresh.reduce((s, [, w]) => s + w, 0);
  for (const [t, w] of fresh) if ((r -= w) < 0) return t;
  return fresh[0]?.[0] ?? null;
}

/** Seconds the yard saves up for the warship it picked before it settles for something cheaper. */
const SAVE_FOR = 60;
/** The warship each side is saving for, and since when. */
const wanted: ({ t: UnitType; since: number } | undefined)[] = [];

/** The warship to train next, saving up for the one picked (for a while) when it costs more than the bank holds. */
function nextWarship(team: number, can: readonly string[]): UnitType | null {
  let w = wanted[team];
  if (!w || !can.includes(w.t)) w = wanted[team] = (() => { const t = pickWarship(team, can); return t ? { t, since: G.gameT } : undefined; })();
  if (!w) return null;
  const affordable = (t: UnitType) => canAfford(team, t) && (priceOf(t).oil <= 0 || G.oil[team] >= priceOf(t).oil) && G.credits[team] - costOf(t) >= NAVY_KEEP + (ais[team].reserve ?? 0);
  if (affordable(w.t)) { wanted[team] = undefined; return w.t; }
  if (G.gameT - w.since > SAVE_FOR) wanted[team] = undefined; // waited long enough: pick again next time
  return null;
}

/** Work Boats while there's catch, then warships up to the fleet size for this age. */
function yardTrain(team: number): void {
  if (!shipyardsOf(team).length) return;
  const prod = G.prod[team].naval, can = available(team, 'naval');
  if (prod.length) return;
  const boats = countOf(team, 'workboat');
  if (boats < BOATS && (seaCatchLeft('ore') || seaCatchLeft('oil')) && can.includes('workboat') && canAfford(team, 'workboat')) { enqueue(team, 'workboat'); return; }
  // cut off on an island: transports to carry the army across (the newest kind on offer)
  if (cutOff()) {
    const kind: UnitType | null = can.includes('landing') ? 'landing' : can.includes('galley') ? 'galley' : null;
    const have = ownShips(team).filter((e) => !!unitDef(e).hold).length;
    if (kind && have < (G.era[team] >= 1 ? TRANSPORTS + 1 : TRANSPORTS) && canAfford(team, kind) && G.credits[team] - costOf(kind) >= NAVY_KEEP) { enqueue(team, kind); return; }
  }
  // ships from an age gone by count half, so a yard full of Longships still makes room for the new age's warships
  const fleet = warships(team).reduce((n, e) => n + ((UNIT[e.type as UnitType].era ?? 0) < G.era[team] ? 0.5 : 1), 0), foes = foeShips(team).length, cap = FLEET_BASE + FLEET_PER_AGE * G.era[team] + Math.min(4, foes);
  const land = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && !isShip(e) && !!unitDef(e).weapon && e.type !== 'worker').length;
  if (fleet >= cap || (!foes && !cutOff() && fleet > 1 && fleet * LAND_PER_SHIP > land)) return;
  const t = nextWarship(team, can);
  if (t) enqueue(team, t);
}

/** Whether a ship can sail to (somewhere next to) this spot. */
const sailable = (u: Ent, tx: number, ty: number): boolean => withGrid(true, () => !!pathFor(u, tx, ty));

/** A seen enemy Submarine this far (tiles) from the fleet or home is worth sending the hunters after. */
const HUNT_R = 28;

/**
 * Drive off ships in home waters; a big enough fleet sails against the enemy's ships, then its coast.
 * Each kind goes where it counts: Submarines after the enemy's big warships (they can't hit land, so
 * they keep the home waters while the fleet shells the coast), and the Destroyers and Speed Boats
 * after any Submarine that has shown itself.
 */
function fleetOrders(team: number): void {
  const ships = warships(team).filter((e) => !unitDef(e).hold);
  if (!ships.length) return;
  const home = shipyardsOf(team)[0] ?? G.ents.find((e) => !e.dead && e.team === team && e.type === 'yard');
  if (!home) return;
  const seen = watchSubs(team);
  const foes = foeShips(team).filter((e) => !unitDef(e).submerged);
  const near = (e: { x: number; y: number }, r: number) => Math.hypot(e.x - home.x, e.y - home.y) < r * TS;
  const subs = ships.filter((e) => unitDef(e).submerged), hunters = ships.filter((e) => isType(e, HUNTERS));
  const rest = ships.filter((e) => !subs.includes(e) && !hunters.includes(e));
  const send = (group: Ent[], tx: number, ty: number) => {
    for (const s of group) {
      const o = s.order;
      if (o?.t === 'move' && Math.max(Math.abs(o.gx - tx), Math.abs(o.gy - ty)) <= 3) continue;
      if (o && o.t !== 'move') continue; // already fighting something
      orderMove(s, tx, ty);
    }
  };
  const goHome = (group: Ent[]) => { for (const s of group) if (!s.order && Math.hypot(s.x - home.x, s.y - home.y) > 8 * TS) orderMove(s, tileOf(home.x), tileOf(home.y)); };
  const byDist = <T extends { x: number; y: number }>(list: T[], from: Ent): T[] => list.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));

  // Submarine hunt: the nearest one seen by home or by the fleet, while it's fresh in mind
  const hunted = hunters.length ? byDist([...seen.values()], hunters[0]).find((s) => near(s, HOME_WATERS + 6) || hunters.some((h) => Math.hypot(h.x - s.x, h.y - s.y) < HUNT_R * TS)) : undefined;
  const raider = foes.find((e) => near(e, HOME_WATERS));
  const wave = ships.length >= FLEET_WAVE;
  const lead = rest[0] ?? hunters[0] ?? subs[0];
  // the enemy's ships to go after: a raider by home, or (with a wave) the nearest one that can be reached
  const ship = raider ?? (wave ? byDist(foes, lead).find((e) => sailable(lead, tileOf(e.x), tileOf(e.y))) : undefined);
  // with no ships to fight, a wave shells an enemy building by the water
  let coast: Ent | undefined;
  if (!ship && wave) coast = byDist(G.ents.filter((e) => !e.dead && e.kind === 'bld' && hostile(e.team, team) && byWater(e)), lead).find((e) => sailable(lead, tileOf(e.x), tileOf(e.y)));
  const to = ship ?? coast;

  if (hunted) send(hunters, tileOf(hunted.x), tileOf(hunted.y));
  else if (to) send(hunters, tileOf(to.x), tileOf(to.y));
  else goHome(hunters);
  if (to) send(rest, tileOf(to.x), tileOf(to.y)); else goHome(rest);
  // Submarines go for the big warships first, then any ship; never the coast
  const prey = ship && subs.length ? byDist(foes.filter((e) => isType(e, BIG) && (near(e, HOME_WATERS) || wave)), subs[0])[0] ?? ship : undefined;
  if (prey) send(subs, tileOf(prey.x), tileOf(prey.y)); else goHome(subs);
}

/** A building with open water within a few tiles of it, so warships can shell it from the sea. */
function byWater(b: Ent): boolean {
  const s = BUILDING[b.type as keyof typeof BUILDING].size, x0 = tileOf(b.x - (s * TS) / 2), y0 = tileOf(b.y - (s * TS) / 2);
  for (let y = y0 - 3; y < y0 + s + 3; y++) for (let x = x0 - 3; x < x0 + s + 3; x++) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
    if (seaFree(y * MW + x)) return true;
  }
  return false;
}

/**
 * Ferry the army across (Islands): an empty transport by home takes idle troops aboard, sails once
 * it's full or has waited long enough, and puts them ashore by the enemy's nearest building, where
 * the army's usual attack orders take over. Then it comes home for more.
 */
function ferry(team: number): void {
  if (!cutOff()) return;
  const A = ais[team], home = G.ents.find((e) => !e.dead && e.team === team && e.type === 'yard');
  const dock = shipyardsOf(team)[0];
  if (!home || !dock) return;
  const foeAll = G.ents.filter((e) => !e.dead && e.kind === 'bld' && (A.foe >= 0 ? e.team === A.foe : hostile(e.team, team)) && !isWall(e.type) && e.type !== 'oilrig');
  // land by the enemy's town, not by an outlying Oil Well on an islet (on the mostly-water sea missions
  // those lie nearer than the town, and the parties kept landing there)
  const foeHalls = foeAll.filter((e) => e.type === 'yard');
  const inTown = foeAll.filter((e) => foeHalls.some((h) => Math.hypot(e.x - h.x, e.y - h.y) < HOME_R * TS));
  const foeBlds = inTown.length ? inTown : foeAll;
  const boarding = (t: Ent) => G.ents.filter((e) => !e.dead && e.order?.t === 'board' && e.order.tgt === t.id);
  for (const t of ownShips(team).filter((e) => !!unitDef(e).hold)) {
    if (t.order) continue;
    const aboard = t.aboard?.length ?? 0, pending = boarding(t);
    if (aboard) {
      const waited = G.gameT - (loadT.get(t.id) ?? G.gameT);
      if (roomOn(t) >= 2 && pending.length && waited < LOAD_WAIT) continue;
      // put them ashore by the enemy's nearest building that a transport can reach
      foeBlds.sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y));
      const to = foeBlds.slice(0, 6).find((b) => orderLand(t, tileOf(b.x), tileOf(b.y)));
      aiNote(team, to ? `landing party of ${aboard} sails for the enemy's ${BUILDING[to.type as keyof typeof BUILDING].name}` : 'nowhere to land the party');
      loadT.delete(t.id);
      continue;
    }
    if (pending.length) continue;
    // empty: back to the Shipyard, then take the next party aboard
    if (Math.hypot(t.x - dock.x, t.y - dock.y) > 10 * TS) { orderMove(t, tileOf(dock.x), tileOf(dock.y)); continue; }
    if (!foeBlds.length) continue;
    const idle = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && !isShip(e) && !!unitDef(e).weapon && berth(e) > 0 &&
      e.type !== 'worker' && !A.guards.has(e.id) && !A.hunters.has(e.id) && (!e.order || e.order.t === 'move') && Math.hypot(e.x - home.x, e.y - home.y) < HOME_R * TS);
    if (idle.length < Math.min(PARTY_MIN, roomOn(t))) continue;
    idle.sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y));
    if (orderBoard(idle, t)) { loadT.set(t.id, G.gameT); aiNote(team, `troops boarding the ${unitDef(t).name}`); }
  }
}

/** The computer's naval building and training (from aiThink, before the land army spends the bank). */
export function aiNavalBuild(team: number): void {
  yardBuild(team);
  rigBuild(team);
  yardTrain(team);
}

/** Oil Rigs a side keeps going (more once it needs oil for the later ages). */
const RIGS = 1, RIGS_LATER = 2;
const rigLookT: number[] = [];

/**
 * The Oil Rig spot nearest the side's Shipyard that reaches the most offshore oil, and lies nearer
 * home than any enemy Town Hall, or null.
 */
function rigSite(team: number): Tile | null {
  const yard = shipyardsOf(team)[0];
  if (!yard) return null;
  const s = BUILDING.oilrig.size, foes = G.ents.filter((e) => !e.dead && e.type === 'yard' && hostile(e.team, team));
  const yx = yard.x / TS, yy = yard.y / TS;
  let best: Tile | null = null, score = -Infinity;
  for (let i = 0; i < MW * MH; i++) {
    if (!seaOilAt(i)) continue;
    const ox = i % MW, oy = (i / MW) | 0;
    for (let ty = oy - s; ty <= oy + 1; ty++) for (let tx = ox - s; tx <= ox + 1; tx++) {
      const cx = tx + s / 2, cy = ty + s / 2, d = Math.hypot(cx - yx, cy - yy);
      if (foes.some((f) => Math.hypot(cx - f.x / TS, cy - f.y / TS) < d)) continue;
      const sc = seaOilNear(tx, ty, s) / 100 - d;
      if (sc > score && canPlaceType('oilrig', tx, ty, team)) { score = sc; best = [tx, ty]; }
    }
  }
  return best;
}

/** With a Shipyard up and oil out at sea, an Oil Rig or two for its Work Boats. */
function rigBuild(team: number): void {
  if (!shipyardsOf(team).length || !available(team, 'structure').includes('oilrig')) return;
  const want = G.era[team] >= 1 ? RIGS_LATER : RIGS;
  const have = G.ents.filter((e) => !e.dead && e.team === team && e.type === 'oilrig' && (!e.done || oilLeft(e) > 0)).length;
  if (have >= want || !canAfford(team, 'oilrig') || G.credits[team] - costOf('oilrig') < 300) return;
  if (G.gameT < (rigLookT[team] ?? 0)) return;
  rigLookT[team] = G.gameT + SITE_LOOK;
  const site = rigSite(team);
  if (site) { startSite(team, 'oilrig', site[0], site[1]); aiNote(team, `Oil Rig at ${site[0]},${site[1]}`); }
}

/** Forget the last game's timers (from resetAi). */
export function resetNaval(): void {
  subsSeen.length = 0;
  wanted.length = 0;
  lookT.length = 0;
  rigLookT.length = 0;
  loadT.clear();
}

/** The computer's orders to its fleet and transports (from aiThink). */
export function aiNaval(team: number): void {
  fleetOrders(team);
  ferry(team);
}
