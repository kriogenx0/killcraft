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

const lookT: number[] = [];
/** When each transport (by id) started taking a party aboard. */
const loadT = new Map<number, number>();

const ownShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && isShip(e));
const warships = (team: number): Ent[] => ownShips(team).filter((e) => !!unitDef(e).weapon);
const foeShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.kind === 'unit' && isShip(e) && hostile(e.team, team));

/** Whether this side wants a Shipyard at all: something out on the water worth having, or ships to answer. */
function wantsYard(team: number): boolean {
  if (G.banned.includes('shipyard')) return false;
  return cutOff() || seaCatchLeft('ore') || seaCatchLeft('oil') || foeShips(team).length > 0;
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

/** A warship to train, weighted by what's on offer in this age and what the enemy has at sea. */
function pickWarship(team: number, can: readonly string[]): UnitType | null {
  const foe = foeShips(team), subs = foe.filter((e) => unitDef(e).submerged).length;
  const opts: [UnitType, number][] = [['longship', 3], ['speedboat', 2], ['ironclad', 3], ['submarine', foe.length ? 2 : 0.5], ['destroyer', subs ? 5 : 3], ['cruiser', G.credits[team] > 3000 ? 2 : 0.5]];
  const ok = opts.filter(([t, w]) => w > 0 && can.includes(t) && canAfford(team, t) && (priceOf(t).oil <= 0 || G.oil[team] >= priceOf(t).oil));
  // older ships drop out once the yard builds better ones
  const top = Math.max(...ok.map(([t]) => UNIT[t].era ?? 0));
  const fresh = ok.filter(([t]) => (UNIT[t].era ?? 0) >= top - 1);
  let r = Math.random() * fresh.reduce((s, [, w]) => s + w, 0);
  for (const [t, w] of fresh) if ((r -= w) < 0) return t;
  return fresh[0]?.[0] ?? null;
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
  const fleet = warships(team).length, foes = foeShips(team).length, cap = FLEET_BASE + FLEET_PER_AGE * G.era[team] + Math.min(4, foes);
  const land = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && !isShip(e) && !!unitDef(e).weapon && e.type !== 'worker').length;
  if (fleet >= cap || (!foes && !cutOff() && fleet > 1 && fleet * LAND_PER_SHIP > land)) return;
  const t = pickWarship(team, can);
  if (t && G.credits[team] - costOf(t) >= NAVY_KEEP + (ais[team].reserve ?? 0)) enqueue(team, t);
}

/** Whether a ship can sail to (somewhere next to) this spot. */
const sailable = (u: Ent, tx: number, ty: number): boolean => withGrid(true, () => !!pathFor(u, tx, ty));

/** Drive off ships in home waters; a big enough fleet sails against the enemy's ships, then its coast. */
function fleetOrders(team: number): void {
  const ships = warships(team).filter((e) => !unitDef(e).hold);
  if (!ships.length) return;
  const home = shipyardsOf(team)[0] ?? G.ents.find((e) => !e.dead && e.team === team && e.type === 'yard');
  if (!home) return;
  const foes = foeShips(team).filter((e) => !unitDef(e).submerged || ships.some((s) => (unitDef(s).detect ?? 0) > 0));
  const near = (e: Ent, r: number) => Math.hypot(e.x - home.x, e.y - home.y) < r * TS;
  const raider = foes.find((e) => near(e, HOME_WATERS));
  let to: Ent | undefined = raider;
  if (!to && ships.length >= FLEET_WAVE) {
    const lead = ships[0];
    // the nearest enemy ship, or else an enemy building by the water
    to = foes.sort((a, b) => Math.hypot(a.x - lead.x, a.y - lead.y) - Math.hypot(b.x - lead.x, b.y - lead.y)).find((e) => sailable(lead, tileOf(e.x), tileOf(e.y)));
    if (!to) {
      const coast = G.ents.filter((e) => !e.dead && e.kind === 'bld' && hostile(e.team, team) && byWater(e));
      coast.sort((a, b) => Math.hypot(a.x - lead.x, a.y - lead.y) - Math.hypot(b.x - lead.x, b.y - lead.y));
      to = coast.find((e) => sailable(lead, tileOf(e.x), tileOf(e.y)));
    }
  }
  if (!to) {
    // nothing to do: back to the Shipyard, out of the way
    for (const s of ships) if (!s.order && Math.hypot(s.x - home.x, s.y - home.y) > 8 * TS) orderMove(s, tileOf(home.x), tileOf(home.y));
    return;
  }
  const tx = tileOf(to.x), ty = tileOf(to.y);
  for (const s of ships) {
    const o = s.order;
    if (o?.t === 'move' && Math.max(Math.abs(o.gx - tx), Math.abs(o.gy - ty)) <= 3) continue;
    if (o && o.t !== 'move') continue; // already fighting something
    orderMove(s, tx, ty);
  }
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
  const foeBlds = G.ents.filter((e) => !e.dead && e.kind === 'bld' && (A.foe >= 0 ? e.team === A.foe : hostile(e.team, team)) && !isWall(e.type));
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
  lookT.length = 0;
  rigLookT.length = 0;
  loadT.clear();
}

/** The computer's orders to its fleet and transports (from aiThink). */
export function aiNaval(team: number): void {
  fleetOrders(team);
  ferry(team);
}
