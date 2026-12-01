// Ships and the sea (Alex, 2026-11-30: "water levels and ships. Need to build Shipyard on the sea.
// Boats can fetch ore and oil in the sea. There are worker boats, transport boats, speed boats,
// warships").
//
// Ships sail on a grid of their own (G.sblk: open water, deep or shallow, with nothing built on it).
// During a ship's turn that grid stands in for G.blk (withGrid in state.ts), so pathing, steering and
// bumping work for ships exactly as they do for troops on land.
//
// - The Shipyard goes out on the water against the shore, in reach of the base; Workers build it
//   from the beach. It trains ships and takes the ore and oil Work Boats bring in.
// - Work Boats build Oil Rigs on offshore oil (oil on water tiles) and carry the rigs' oil to the
//   nearest Shipyard. Like everything else, it counts only once it's unloaded there.
// - Transports (Galley, Landing Craft) take troops aboard on the shore and land them on another one.
//   Passengers are off the field while aboard (marked dead and kept on the ship, `aboard`); if the
//   transport sinks, they go down with it.
import { G, LAND_BLK, SEA_BLK, allied, bldDef, hooks, isShip, say, tileOf, unitDef, valid, withGrid, type BoardOrder, type Ent, type HarvestOrder, type HealOrder, type Tile } from './state.ts';
import { GRASS, MH, MW, NEAR, TS, floatable, walkable } from './const.ts';
import { UNIT, WORKER_BUILD, WORKER_REPAIR } from '../data/unit.ts';
import { UNLOAD_RATE } from '../data/ore.ts';
import { advanceSite, mend } from './building.ts';
import { lowPower } from './entity.ts';
import { approach, followPath, turnToward } from './move.ts';
import { pathFor } from './path.ts';
import { beastDied } from './creatures.ts';
import { groupMove, orderFix, orderMove, setOrder } from './order.ts';
import { noteGathered } from './stats.ts';
import { part } from './fx.ts';
import { terrVer } from './map.ts';
import { waterBodies } from './sea_map.ts';
import { SEA_BODY_MIN } from '../data/naval.ts';

/** How close (px) a soldier must get to a transport to climb aboard. */
export const BOARD_REACH = 2.2 * TS;
/** How close (px) a transport must be to land for its troops to wade ashore. */
export const LAND_REACH = 2.5 * TS;
/** Seconds an idle Work Boat waits before it goes fishing on its own. */
const IDLE_FISH = 2;

// ---------------------------------------------------------------- the Shipyard and the shore

/** Water a ship can be on (deep or shallow), nothing built there. */
export const seaFree = (i: number): boolean => floatable(G.terr[i]) && !SEA_BLK[i];
/** Dry, open land a soldier can stand on. */
const landFree = (i: number): boolean => walkable(G.terr[i]) && !LAND_BLK[i];

/** Land tiles touching a footprint that Workers could stand on to build it. */
function shoreTiles(tx: number, ty: number, s: number): number {
  let n = 0;
  for (let y = ty - 1; y <= ty + s; y++)
    for (let x = tx - 1; x <= tx + s; x++) {
      if ((x >= tx && x < tx + s && y >= ty && y < ty + s) || x < 0 || y < 0 || x >= MW || y >= MH) continue;
      const i = y * MW + x;
      if (G.terr[i] === GRASS && !LAND_BLK[i]) n++;
    }
  return n;
}

/** Open water touching a footprint, for its ships to sail out onto. */
function waterExits(tx: number, ty: number, s: number): number {
  let n = 0;
  for (let y = ty - 1; y <= ty + s; y++)
    for (let x = tx - 1; x <= tx + s; x++) {
      if ((x >= tx && x < tx + s && y >= ty && y < ty + s) || x < 0 || y < 0 || x >= MW || y >= MH) continue;
      if (seaFree(y * MW + x)) n++;
    }
  return n;
}

/**
 * Most Shipyard tiles that may be on dry land (Alex, 2026-12-01: "Shipyards should be built mostly
 * in water, touching shore"): the rest of its 3x3 footprint is out on the open sea.
 */
const MAX_LAND = 2;

/** The open sea's tiles (bodies of water of SEA_BODY_MIN tiles or more), redone when the terrain is. */
let sea: { ver: number; mw: number; open: Uint8Array } | null = null;
export function openSeaAt(i: number): boolean {
  if (!sea || sea.ver !== terrVer || sea.mw !== MW * MH) {
    const { label, size } = waterBodies(), open = new Uint8Array(MW * MH);
    for (let k = 0; k < MW * MH; k++) open[k] = label[k] && size[label[k]] >= SEA_BODY_MIN ? 1 : 0;
    sea = { ver: terrVer, mw: MW * MH, open };
  }
  return !!sea.open[i];
}

/**
 * Can a Shipyard's footprint go here (apart from the reach and explored-ground checks)? It stands out
 * on the water against the shore: all or nearly all of it on open sea, nothing in the way, with the
 * beach beside it for Workers to build from and open water beside it for ships to sail out on.
 */
export function shipyardFits(tx: number, ty: number, s: number): boolean {
  let land = 0, water = 0;
  for (let y = ty; y < ty + s; y++)
    for (let x = tx; x < tx + s; x++) {
      const i = y * MW + x;
      if (seaFree(i) && openSeaAt(i)) water++; // the sea, not a pond
      else if (G.terr[i] === GRASS && !LAND_BLK[i]) land++;
      else return false;
    }
  return land <= MAX_LAND && water >= s * s - MAX_LAND && shoreTiles(tx, ty, s) >= 2 && waterExits(tx, ty, s) >= 2;
}

/** A side's finished Shipyards. */
export const shipyardsOf = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.type === 'shipyard' && e.done);

// ---------------------------------------------------------------- sea ore and oil

/** Ore lying out on the water (a sea shoal), which only Work Boats can reach. */
export const seaOreAt = (i: number): boolean => G.ore[i] > 0 && floatable(G.terr[i]);
/** Oil out on the water (an offshore slick). */
export const seaOilAt = (i: number): boolean => G.oilField[i] > 0 && floatable(G.terr[i]);

// ---------------------------------------------------------------- Oil Rigs
// Offshore oil is pumped by an Oil Rig (Alex, 2026-11-30: "for worker boats to capture oil, they need
// an oil rig built on the oil"), as Oil Derricks pump wells on land (game/economy.ts fills its tank).
// Work Boats build the rig, then carry its oil home to the Shipyard.

/** A side's finished Oil Rigs. */
export const rigsOf = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.type === 'oilrig' && e.done);

/** Work Boats hauling from a rig, so they spread over a side's rigs. */
function boatsOn(rig: Ent, not: Ent): number {
  let n = 0;
  for (const e of G.ents) if (e !== not && !e.dead && e.order?.t === 'harvest' && unitDef(e)?.trawl && e.order.tx === rig.tx && e.order.ty === rig.ty) n++;
  return n;
}

/** The side's rig at a tile (any tile of its footprint). */
function rigAt(team: number, tx: number, ty: number): Ent | null {
  return rigsOf(team).find((r) => tx >= r.tx && tx < r.tx + r.w && ty >= r.ty && ty < r.ty + r.h) ?? null;
}

/**
 * The best rig for a boat to haul from: the nearest, weighted toward its Shipyard, toward a full tank
 * and away from rigs other boats already work. Null if the side has none.
 */
export function pickRig(u: Ent): Ent | null {
  const home = nearestShipyard(u);
  const hx = home ? home.x : u.x, hy = home ? home.y : u.y;
  let best: Ent | null = null, bd = Infinity;
  for (const r of rigsOf(u.team)) {
    const d = Math.hypot(r.x - u.x, r.y - u.y) + Math.hypot(r.x - hx, r.y - hy) * 0.7 + boatsOn(r, u) * 8 * TS - r.carry * 0.1 * TS;
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}

/** Is there any offshore oil left anywhere (for a rig)? Sea ore is gone (Alex: no ore at sea). */
export function seaCatchLeft(res: 'ore' | 'oil'): boolean {
  if (res === 'ore') return false;
  for (let i = 0; i < MW * MH; i++) if (seaOilAt(i)) return true;
  return false;
}

export function nearestShipyard(u: Ent): Ent | null {
  let best: Ent | null = null, bd = Infinity;
  for (const e of shipyardsOf(u.team)) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < bd) { bd = d; best = e; } }
  return best;
}

const haul = (u: Ent, r: Ent, auto = false): void => setOrder(u, { t: 'harvest', st: 'go', tx: r.tx, ty: r.ty, wait: 0, res: 'oil', auto: auto || undefined });

/** Send a Work Boat to haul from the rig at a tile (or the best rig, if there's none there). */
export function orderTrawl(u: Ent, tx: number, ty: number): boolean {
  const r = rigAt(u.team, tx, ty) ?? pickRig(u);
  if (!r) return false;
  haul(u, r);
  return true;
}

/** An idle Work Boat builds an Oil Rig going up, or hauls from one, if its side has any. */
export function autoTrawl(u: Ent): boolean {
  const site = G.ents.find((e) => !e.dead && e.team === u.team && e.type === 'oilrig' && !e.done && !e.unpaid);
  if (site) { orderFix(u, site); return true; }
  const r = pickRig(u);
  if (!r) return false;
  haul(u, r, true);
  return true;
}

const idleSince = new WeakMap<Ent, number>();

/**
 * A Work Boat's turn (called in a ship's turn, on the sea grid). Handles its hauling and rig
 * building and, while it's idle, sends it out on its own. Returns true when it has dealt with the
 * boat's turn.
 */
export function updBoat(u: Ent, dt: number): boolean {
  const o = u.order;
  if (!o) {
    const since = idleSince.get(u) ?? G.gameT;
    idleSince.set(u, since);
    if (G.gameT - since >= IDLE_FISH) { idleSince.delete(u); if (u.carry > 0) setOrder(u, { t: 'harvest', st: 'ret', tx: tileOf(u.x), ty: tileOf(u.y), wait: 0, res: 'oil' }); else autoTrawl(u); }
    return true;
  }
  idleSince.delete(u);
  if (o.t === 'heal') { buildRig(u, o, dt); return true; }
  if (o.t !== 'harvest') return false;
  trawl(u, o, dt);
  return true;
}

/** A Work Boat putting up (or patching up) its side's Oil Rig. */
function buildRig(u: Ent, o: HealOrder, dt: number): void {
  const t = valid(o.tgt);
  if (!t || t.kind !== 'bld' || t.type !== 'oilrig' || !allied(t.team, u.team) || (t.done && t.hp >= t.maxhp)) {
    setOrder(u, null);
    if (t?.done && t.type === 'oilrig') haul(u, t, true); // built: straight to hauling from it
    return;
  }
  const r = approach(u, t, NEAR + TS, dt);
  if (r === null) { setOrder(u, null); return; }
  if (!r) return;
  u.face = turnToward(u.face, Math.atan2(t.y - u.y, t.x - u.x), unitDef(u).turn * dt);
  if (t.unpaid) return;
  u.atkT = 0.25;
  if (!t.done) advanceSite(t, ((lowPower(t.team) ? 0.5 : 1) * WORKER_BUILD * dt) / bldDef(t).t);
  else if (!mend(t, WORKER_REPAIR * dt)) setOrder(u, null);
}

function trawl(u: Ent, o: HarvestOrder, dt: number): void {
  const load = unitDef(u).trawl ?? 0;
  if (o.wait > 0) { o.wait -= dt; return; }
  if (o.st === 'go' && u.carry >= load - 0.5) { o.st = 'ret'; u.path = null; }
  if (o.st === 'go' || o.st === 'gather') {
    let rig = rigAt(u.team, o.tx, o.ty);
    if (!rig) {
      rig = pickRig(u);
      if (!rig) { if (u.carry > 0) o.st = 'ret'; else setOrder(u, null); return; }
      [o.tx, o.ty] = [rig.tx, rig.ty];
      o.st = 'go';
      u.path = null;
    }
    if (o.st === 'go') {
      const r = approach(u, rig, NEAR, dt);
      if (r === null) { o.wait = 1; return; }
      if (r) o.st = 'gather';
      return;
    }
    // alongside the rig: take on oil from its tank
    const got = Math.min((unitDef(u).trawlRate ?? 30) * dt, load - u.carry, rig.carry);
    rig.carry -= got;
    u.carry += got;
    u.cargo = 'oil';
    if (got > 0) { u.atkT = 0.2; if (Math.random() < dt * 3) part('ore', u.x, u.y, { vz: 25, vx: (Math.random() - 0.5) * 16, max: 0.5, size: 2, col: '#2a2418' }); }
    if (u.carry >= load - 0.5) { o.st = 'ret'; return; }
    // the tank's run dry: take home what's aboard if it's worth the trip, else wait for the pump
    if (rig.carry < 1) {
      const other = pickRig(u);
      if (u.carry >= load * 0.5) o.st = 'ret';
      else if (other && other !== rig && other.carry > load * 0.5) { [o.tx, o.ty] = [other.tx, other.ty]; o.st = 'go'; u.path = null; }
      else o.wait = 1;
    }
    return;
  }
  const yard = nearestShipyard(u);
  if (!yard) { o.wait = 2; return; }
  if (o.st === 'ret') {
    const r = approach(u, yard, NEAR, dt);
    if (r === null) { o.wait = 1; return; }
    if (r) o.st = 'unload';
    return;
  }
  // unloading at the Shipyard
  const a = Math.min(UNLOAD_RATE * dt, u.carry);
  u.carry -= a;
  G.oil[u.team] += a;
  hooks.gain(u.team, u.x, u.y, 'oil', a, u.id);
  noteGathered(u.team, 'oil', a);
  if (u.carry <= 0.01) {
    u.carry = 0;
    const r = rigAt(u.team, o.tx, o.ty) ?? pickRig(u);
    if (r) { o.st = 'go'; [o.tx, o.ty] = [r.tx, r.ty]; u.path = null; }
    else setOrder(u, null);
  }
}

// ---------------------------------------------------------------- transports

/** Places a unit takes aboard a transport (0: it can't board). */
export function berth(e: Ent): number {
  if (e.kind !== 'unit') return 0;
  const d = unitDef(e);
  if (d.sea || d.cls === 'air' || d.giant || d.summoned || e.wild || e.demon) return 0;
  if (d.cls === 'vehicle') return 3;
  return d.radius > 9 ? 2 : 1;
}

/** Places taken aboard a transport. */
export const used = (t: Ent): number => (t.aboard ?? []).reduce((n, e) => n + berth(e), 0);
/** Room left aboard. */
export const roomOn = (t: Ent): number => (unitDef(t).hold ?? 0) - used(t);
export const isTransport = (e: Ent): boolean => e.kind === 'unit' && !e.dead && !!unitDef(e).hold;

/** Units walking down to board a transport. */
const boarders = (t: Ent): Ent[] => G.ents.filter((e) => !e.dead && e.order?.t === 'board' && e.order.tgt === t.id);

/** Send troops to board a transport: as many as there's room for, the rest are told so. */
export function orderBoard(us: Ent[], t: Ent): number {
  let room = roomOn(t) - boarders(t).reduce((n, e) => n + berth(e), 0), sent = 0;
  for (const u of us) {
    const b = berth(u);
    if (!b || u === t || b > room) continue;
    room -= b;
    sent++;
    setOrder(u, { t: 'board', tgt: t.id });
  }
  if (sent < us.filter((u) => berth(u) > 0).length && us[0]) say(us[0].team, `No room aboard the ${unitDef(t).name} for everyone`);
  return sent;
}

/** A soldier on its way to board: walk to the shore by the transport and step aboard once it's close. */
export function updBoard(u: Ent, o: BoardOrder, dt: number): void {
  const t = valid(o.tgt);
  if (!t || t.team !== u.team || !isTransport(t) || roomOn(t) < berth(u)) { setOrder(u, null); return; }
  if (Math.hypot(u.x - t.x, u.y - t.y) <= BOARD_REACH + unitDef(t).radius) { embark(u, t); return; }
  // re-path now and then: the transport may be coming in to meet us
  u.rep -= dt;
  if (!u.path || u.rep <= 0) { u.rep = 1; u.path = pathFor(u, tileOf(t.x), tileOf(t.y)); }
  if (u.path.length) followPath(u, dt);
}

/** Take a unit off the field and aboard. */
function embark(u: Ent, t: Ent): void {
  setOrder(u, null);
  u.moving = false;
  u.carry = u.type === 'worker' ? u.carry : 0;
  (t.aboard ??= []).push(u);
  u.dead = true; // off the field: dropped from G.ents at the end of this step, kept on the ship
  u.afloat = t.id;
  u.shot = null;
  u.foe = null;
}

/**
 * Where a transport goes to land troops at a spot on land: the open water nearest to that spot
 * that lies within LAND_REACH of dry land.
 */
export function landingSpot(tx: number, ty: number): Tile | null {
  let best: Tile | null = null, bd = Infinity;
  const R = 24;
  for (let y = Math.max(0, ty - R); y <= Math.min(MH - 1, ty + R); y++)
    for (let x = Math.max(0, tx - R); x <= Math.min(MW - 1, tx + R); x++) {
      if (!seaFree(y * MW + x)) continue;
      const d = Math.hypot(x - tx, y - ty);
      if (d >= bd || !nearLand(x, y, 1)) continue;
      bd = d;
      best = [x, y];
    }
  return best;
}

/** Is there dry, open land within r tiles of a tile? */
function nearLand(x: number, y: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && G.terr[ny * MW + nx] === GRASS && !LAND_BLK[ny * MW + nx]) return true;
    }
  return false;
}

/** Send a transport to land its troops by a spot on land; they march on to the spot. */
export function orderLand(t: Ent, tx: number, ty: number): boolean {
  const at = landingSpot(tx, ty);
  if (!at) return false;
  orderMove(t, at[0], at[1]);
  if (t.order?.t === 'move') t.order.land = [tx, ty];
  return true;
}

/** Free land tiles near a point, nearest first (px), for troops coming ashore. */
function beachTiles(x: number, y: number, n: number): Tile[] {
  const cx = tileOf(x), cy = tileOf(y), out: [Tile, number][] = [];
  const R = 4;
  for (let ty = Math.max(0, cy - R); ty <= Math.min(MH - 1, cy + R); ty++)
    for (let tx = Math.max(0, cx - R); tx <= Math.min(MW - 1, cx + R); tx++) {
      if (!landFree(ty * MW + tx)) continue;
      out.push([[tx, ty], Math.hypot((tx + 0.5) * TS - x, (ty + 0.5) * TS - y)]);
    }
  return out.sort((a, b) => a[1] - b[1]).slice(0, Math.max(n, 1)).map((o) => o[0]);
}

/** Can a transport put troops ashore from where it is? */
export const canLandHere = (t: Ent): boolean => beachTiles(t.x, t.y, 1).some(([x, y]) => Math.hypot((x + 0.5) * TS - t.x, (y + 0.5) * TS - t.y) <= LAND_REACH + unitDef(t).radius);

/** Put everyone aboard ashore beside the transport; they head on to `to` if given. Returns how many landed. */
export function disembark(t: Ent, to?: Tile): number {
  const list = t.aboard ?? [];
  if (!list.length) return 0;
  const spots = beachTiles(t.x, t.y, list.length).filter(([x, y]) => Math.hypot((x + 0.5) * TS - t.x, (y + 0.5) * TS - t.y) <= LAND_REACH + unitDef(t).radius + TS);
  if (!spots.length) return 0;
  const landed: Ent[] = [];
  list.forEach((u, k) => {
    const [x, y] = spots[k % spots.length];
    u.dead = false;
    u.afloat = undefined;
    u.x = (x + 0.3 + Math.random() * 0.4) * TS;
    u.y = (y + 0.3 + Math.random() * 0.4) * TS;
    u.px = u.x; u.py = u.y;
    u.face = u.tface = Math.atan2(u.y - t.y, u.x - t.x);
    u.order = null; u.path = null; u.goal = null;
    if (!G.byId.has(u.id)) { G.ents.push(u); G.byId.set(u.id, u); }
    landed.push(u);
  });
  t.aboard = [];
  if (to) withGrid(false, () => groupMove(landed, to[0], to[1]));
  return landed.length;
}

/** The troops aboard a sinking transport go down with it. */
export function drown(t: Ent): void {
  const n = t.aboard?.length ?? 0;
  if (!n) return;
  if (G.visualOnly) { t.aboard = []; return; } // an online client only knew the count
  for (const u of t.aboard ?? []) { u.dead = true; u.hp = 0; u.afloat = undefined; beastDied(u); }
  t.aboard = [];
  if (t.team >= 0) say(t.team, `${unitDef(t).name} sunk with ${n} aboard`);
}

/**
 * A transport's turn (on the sea grid): land its troops when it reaches the shore it was sent to,
 * and come in to the shore for troops waiting to board.
 */
export function updTransport(u: Ent, dt: number): void {
  const o = u.order;
  if (o?.t === 'move' && o.land && u.aboard?.length) {
    const near = Math.hypot(u.x - (o.gx + 0.5) * TS, u.y - (o.gy + 0.5) * TS) < TS * 1.5;
    if ((near || !u.path?.length) && canLandHere(u)) { const to = o.land; setOrder(u, null); disembark(u, to); return; }
  }
  if (o) return;
  // idle with troops coming to board who can't reach us: go in to the shore nearest them
  const b = boarders(u);
  if (!b.length || (u.rep -= dt) > 0) return;
  u.rep = 2;
  const far = b.filter((e) => Math.hypot(e.x - u.x, e.y - u.y) > BOARD_REACH + unitDef(u).radius + TS);
  if (!far.length) return;
  const cx = far.reduce((s, e) => s + e.x, 0) / far.length, cy = far.reduce((s, e) => s + e.y, 0) / far.length;
  const spot = landingSpot(tileOf(cx), tileOf(cy));
  if (spot && Math.hypot((spot[0] + 0.5) * TS - u.x, (spot[1] + 0.5) * TS - u.y) > TS) orderMove(u, spot[0], spot[1]);
}

// ---------------------------------------------------------------- moving ships

/** Move ships as a group on the water (their own grid), troops by land: what a move order does with both selected. */
export function moveMixed(us: Ent[], tx: number, ty: number, groupMoveFn: (us: Ent[], tx: number, ty: number) => void): void {
  const ships = us.filter(isShip), rest = us.filter((u) => !isShip(u));
  // a loaded transport sent onto land goes to the shore there and lands its troops
  const onLand = walkable(G.terr[ty * MW + tx]) && G.terr[ty * MW + tx] === GRASS;
  const landers = onLand ? ships.filter((s) => s.aboard?.length) : [];
  for (const s of landers) orderLand(s, tx, ty);
  const sail = ships.filter((s) => !landers.includes(s));
  if (sail.length) withGrid(true, () => groupMoveFn(sail, tx, ty));
  if (rest.length) groupMoveFn(rest, tx, ty);
}

/** Ship types, in data order. */
export const SHIP_TYPES = Object.keys(UNIT).filter((t) => UNIT[t as keyof typeof UNIT].sea);
