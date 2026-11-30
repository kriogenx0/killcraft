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
// - Work Boats fish ore from sea shoals (ore tiles out on the water, round a sea rock) and oil from
//   offshore slicks (oil on water tiles), and carry it to the nearest Shipyard. Like everything else,
//   it counts only once it's unloaded there.
// - Transports (Galley, Landing Craft) take troops aboard on the shore and land them on another one.
//   Passengers are off the field while aboard (marked dead and kept on the ship, `aboard`); if the
//   transport sinks, they go down with it.
import { G, LAND_BLK, SEA_BLK, hooks, isShip, say, tileOf, unitDef, valid, withGrid, type BoardOrder, type Ent, type HarvestOrder, type Tile } from './state.ts';
import { GRASS, MH, MW, NEAR, TS, floatable, walkable } from './const.ts';
import { UNIT } from '../data/unit.ts';
import { UNLOAD_RATE } from '../data/ore.ts';
import { takeOre } from './ore.ts';
import { approach, followPath, turnToward } from './move.ts';
import { pathFor } from './path.ts';
import { beastDied } from './creatures.ts';
import { groupMove, orderMove, setOrder } from './order.ts';
import { noteGathered } from './stats.ts';
import { part } from './fx.ts';
import { terrVer } from './map.ts';
import { waterBodies } from './sea_map.ts';
import { SEA_BODY_MIN } from '../data/naval.ts';

/** How close (px) a soldier must get to a transport to climb aboard. */
export const BOARD_REACH = 2.2 * TS;
/** How close (px) a transport must be to land for its troops to wade ashore. */
export const LAND_REACH = 2.5 * TS;
/** A Work Boat fishes a tile from this close (px). */
const TRAWL_REACH = TS * 1.2;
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

/** Shipyard tiles that must be on dry land, and on the water (Alex: "Shipyards must be built on the shore"). */
const ON_LAND = 3, ON_WATER = 3;

/**
 * Can a Shipyard's footprint go here (apart from the reach and explored-ground checks)? It stands on
 * the shore: some of it on open beach and some out on the water, nothing in the way, with the beach
 * beside it for Workers to build from and open water beside it for ships to sail out on.
 */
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

export function shipyardFits(tx: number, ty: number, s: number): boolean {
  let land = 0, water = 0;
  for (let y = ty; y < ty + s; y++)
    for (let x = tx; x < tx + s; x++) {
      const i = y * MW + x;
      if (seaFree(i) && openSeaAt(i)) water++; // the sea, not a pond
      else if (G.terr[i] === GRASS && !LAND_BLK[i]) land++;
      else return false;
    }
  return land >= ON_LAND && water >= ON_WATER && shoreTiles(tx, ty, s) >= 2 && waterExits(tx, ty, s) >= 2;
}

/** A side's finished Shipyards. */
export const shipyardsOf = (team: number): Ent[] => G.ents.filter((e) => !e.dead && e.team === team && e.type === 'shipyard' && e.done);

// ---------------------------------------------------------------- sea ore and oil

/** Ore lying out on the water (a sea shoal), which only Work Boats can reach. */
export const seaOreAt = (i: number): boolean => G.ore[i] > 0 && floatable(G.terr[i]);
/** Oil out on the water (an offshore slick). */
export const seaOilAt = (i: number): boolean => G.oilField[i] > 0 && floatable(G.terr[i]);

/** Work Boats working each tile, so two don't fish the same one. */
function boatsOn(i: number, not: Ent): number {
  let n = 0;
  for (const e of G.ents) if (e !== not && !e.dead && e.order?.t === 'harvest' && unitDef(e)?.trawl && e.order.ty * MW + e.order.tx === i) n++;
  return n;
}

/**
 * The nearest tile of sea ore (or oil) to a boat, weighted toward its Shipyard, that no other boat
 * is fishing. Null if there's none on the map.
 */
export function pickCatch(u: Ent, res: 'ore' | 'oil'): Tile | null {
  const home = nearestShipyard(u);
  const hx = home ? home.x : u.x, hy = home ? home.y : u.y;
  const has = res === 'oil' ? seaOilAt : seaOreAt;
  let best: Tile | null = null, bd = Infinity;
  for (let i = 0; i < MW * MH; i++) {
    if (!has(i) || SEA_BLK[i]) continue;
    const x = i % MW, y = (i / MW) | 0, px = (x + 0.5) * TS, py = (y + 0.5) * TS;
    const d = Math.hypot(px - u.x, py - u.y) + Math.hypot(px - hx, py - hy) * 0.7 + boatsOn(i, u) * 6 * TS;
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

/** Is there any sea ore or oil left anywhere? */
export function seaCatchLeft(res: 'ore' | 'oil'): boolean {
  const has = res === 'oil' ? seaOilAt : seaOreAt;
  for (let i = 0; i < MW * MH; i++) if (has(i)) return true;
  return false;
}

export function nearestShipyard(u: Ent): Ent | null {
  let best: Ent | null = null, bd = Infinity;
  for (const e of shipyardsOf(u.team)) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < bd) { bd = d; best = e; } }
  return best;
}

/** Send a Work Boat to fish a tile (or the nearest catch of what's there). */
export function orderTrawl(u: Ent, tx: number, ty: number): boolean {
  const i = ty * MW + tx;
  const res: 'ore' | 'oil' = seaOreAt(i) ? 'ore' : 'oil'; // the sea holds only oil now (Alex: no ore at sea)
  const t = seaOreAt(i) || seaOilAt(i) ? [tx, ty] as Tile : pickCatch(u, res);
  if (!t) return false;
  setOrder(u, { t: 'harvest', st: 'go', tx: t[0], ty: t[1], wait: 0, res: res === 'oil' ? 'oil' : undefined });
  return true;
}

/** An idle Work Boat goes fishing for whatever its side has less of (ore against oil), if the sea has any. */
export function autoTrawl(u: Ent): boolean {
  const oreLeft = seaCatchLeft('ore'), oilLeft = seaCatchLeft('oil');
  if (!oreLeft && !oilLeft) return false;
  const res = !oilLeft ? 'ore' : !oreLeft ? 'oil' : G.oil[u.team] * 2 < G.credits[u.team] ? 'oil' : 'ore';
  const t = pickCatch(u, res);
  if (!t) return false;
  setOrder(u, { t: 'harvest', st: 'go', tx: t[0], ty: t[1], wait: 0, res: res === 'oil' ? 'oil' : undefined, auto: true });
  return true;
}

const idleSince = new WeakMap<Ent, number>();

/**
 * A Work Boat's turn (called in a ship's turn, on the sea grid). Handles its fishing and, while it's
 * idle, sends it out on its own. Returns true when it has dealt with the boat's turn.
 */
export function updBoat(u: Ent, dt: number): boolean {
  const o = u.order;
  if (!o) {
    const since = idleSince.get(u) ?? G.gameT;
    idleSince.set(u, since);
    if (G.gameT - since >= IDLE_FISH) { idleSince.delete(u); if (u.carry > 0) setOrder(u, { t: 'harvest', st: 'ret', tx: tileOf(u.x), ty: tileOf(u.y), wait: 0, res: u.cargo === 'oil' ? 'oil' : undefined }); else autoTrawl(u); }
    return true;
  }
  idleSince.delete(u);
  if (o.t !== 'harvest') return false;
  trawl(u, o, dt);
  return true;
}

function trawl(u: Ent, o: HarvestOrder, dt: number): void {
  const d = unitDef(u), load = d.trawl ?? 0, res: 'ore' | 'oil' = o.res === 'oil' ? 'oil' : 'ore';
  if (o.wait > 0) { o.wait -= dt; return; }
  // carrying the other thing: bank it first
  if ((o.st === 'go' || o.st === 'gather') && u.carry > 0 && (u.cargo ?? 'ore') !== res) { o.st = 'ret'; u.path = null; }
  if (o.st === 'go' && u.carry >= load - 0.5) { o.st = 'ret'; u.path = null; }
  const has = res === 'oil' ? seaOilAt : seaOreAt;
  if (o.st === 'go') {
    if (!has(o.ty * MW + o.tx)) {
      const t = pickCatch(u, res);
      if (!t) { if (u.carry > 0) o.st = 'ret'; else setOrder(u, null); return; }
      [o.tx, o.ty] = t;
      u.path = null;
    }
    const dist = Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS);
    if (dist < TRAWL_REACH) { o.st = 'gather'; u.path = null; return; }
    if (!u.path) { u.goal = [o.tx, o.ty]; u.path = pathFor(u, o.tx, o.ty); }
    if (followPath(u, dt)) {
      u.path = null;
      if (Math.hypot(u.x - (o.tx + 0.5) * TS, u.y - (o.ty + 0.5) * TS) < TS * 1.8) o.st = 'gather';
      else { o.wait = 0.5; const t = pickCatch(u, res); if (t && (t[0] !== o.tx || t[1] !== o.ty)) [o.tx, o.ty] = t; else if (u.carry > 0) o.st = 'ret'; else setOrder(u, null); }
    }
    return;
  }
  if (o.st === 'gather') {
    const i = o.ty * MW + o.tx, want = Math.min((d.trawlRate ?? 30) * dt, load - u.carry);
    const got = res === 'oil' ? Math.min(want, G.oilField[i]) : takeOre(o.tx, o.ty, want);
    if (res === 'oil') G.oilField[i] -= got;
    if (got > 0) hooks.oreChanged();
    u.carry += got;
    u.cargo = res;
    u.atkT = 0.2;
    u.face = turnToward(u.face, u.face + 1, 0.25 * dt); // swinging round slowly on its nets
    if (Math.random() < dt * 4) part('ore', u.x + Math.cos(u.face + 1.6) * 12, u.y + Math.sin(u.face + 1.6) * 12, { vz: 30, vx: (Math.random() - 0.5) * 20, max: 0.5, size: 2, col: res === 'oil' ? '#2a2418' : '#f0c040' });
    if (u.carry >= load - 0.5) { o.st = 'ret'; return; }
    if (!has(i)) {
      const t = pickCatch(u, res);
      if (t) { [o.tx, o.ty] = t; o.st = 'go'; } else o.st = u.carry > 0 ? 'ret' : 'go';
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
  const a = Math.min(UNLOAD_RATE * dt, u.carry), cargo = u.cargo ?? 'ore';
  u.carry -= a;
  if (cargo === 'oil') G.oil[u.team] += a;
  else { G.credits[u.team] += a; hooks.income(u.team, a); }
  hooks.gain(u.team, u.x, u.y, cargo === 'oil' ? 'oil' : 'ore', a, u.id);
  noteGathered(u.team, cargo === 'oil' ? 'oil' : 'ore', a);
  if (u.carry <= 0.01) {
    u.carry = 0;
    const t = pickCatch(u, res);
    if (t) { o.st = 'go'; [o.tx, o.ty] = t; u.path = null; }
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
