// The computer at sea (game/naval.ts): a Shipyard by the base once there's something out on the water
// for it (sea shoals or oil slicks, or enemy ships), Work Boats to fish them, and a small fleet that
// guards the home waters and sails against the enemy's ships and coast in waves.
import { ais } from './ai.ts';
import { G, hostile, isShip, tileOf, unitDef, type Ent, type Tile } from './state.ts';
import { MH, MW, TS } from './const.ts';
import { BUILDING } from '../data/building.ts';
import { UNIT, type UnitType } from '../data/unit.ts';
import { countOf } from './entity.ts';
import { canPlaceType } from './building.ts';
import { available, canAfford, costOf, enqueue, priceOf, sitesOf, startSite } from './production.ts';
import { orderMove } from './order.ts';
import { seaCatchLeft, seaFree, shipyardsOf } from './naval.ts';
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

const lookT: number[] = [];

const ownShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && isShip(e));
const warships = (team: number): Ent[] => ownShips(team).filter((e) => !!unitDef(e).weapon);
const foeShips = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.kind === 'unit' && isShip(e) && hostile(e.team, team));

/** Whether this side wants a Shipyard at all: something out on the water worth having, or ships to answer. */
function wantsYard(team: number): boolean {
  if (G.banned.includes('shipyard')) return false;
  return seaCatchLeft('ore') || seaCatchLeft('oil') || foeShips(team).length > 0;
}

/** A spot for a Shipyard against the shore by one of this side's buildings, or null. */
function yardSite(team: number): Tile | null {
  const s = BUILDING.shipyard.size;
  const own = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'bld' && e.done);
  const home = own.find((e) => e.type === 'yard') ?? own[0];
  if (!home) return null;
  let best: Tile | null = null, bestD = Infinity;
  for (const b of own) {
    const bx = tileOf(b.x), by = tileOf(b.y), r = BUILDING[b.type as keyof typeof BUILDING].size + 5;
    for (let ty = by - r; ty <= by + r; ty++) for (let tx = bx - r; tx <= bx + r; tx++) {
      if (tx < 0 || ty < 0 || tx + s > MW || ty + s > MH || !seaFree(ty * MW + tx)) continue;
      const d = Math.hypot(tx + s / 2 - home.x / TS, ty + s / 2 - home.y / TS);
      if (d < bestD && canPlaceType('shipyard', tx, ty, team)) { best = [tx, ty]; bestD = d; }
    }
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
  const fleet = warships(team).length, foes = foeShips(team).length, cap = FLEET_BASE + FLEET_PER_AGE * G.era[team] + Math.min(4, foes);
  const land = G.ents.filter((e) => !e.dead && e.team === team && e.kind === 'unit' && !isShip(e) && !!unitDef(e).weapon && e.type !== 'worker').length;
  if (fleet >= cap || (!foes && fleet > 1 && fleet * LAND_PER_SHIP > land)) return;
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

/** The computer's naval building and training (from aiThink, before the land army spends the bank). */
export function aiNavalBuild(team: number): void {
  yardBuild(team);
  yardTrain(team);
}

/** The computer's orders to its fleet (from aiThink). */
export const aiNaval = fleetOrders;
