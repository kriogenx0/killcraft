// Floods (Alex, 2026-11-30: "Floods can happen. If deep enough kills units and buildings"). A flood
// starts from a stretch of water (a lake, river or the sea) with land close by: after a warning the
// water rises over the low ground round it, out to FLOOD_RADIUS tiles, holds, and falls back. Where it
// stands it's G.flood[tile] deep (tiles of height): shallow floodwater slows ground troops, deep water
// drowns them and wrecks buildings. Ships and aircraft don't mind. Tuning in data/weather.ts.
// Everything follows from the flood's tile and start time, so online clients work the water out
// themselves from those (game/weather.ts snapshot).
import { G, hooks, isAir, say, tileOf, unitDef, type Ent } from './state.ts';
import { MW, MH, TS, WATER, SHALLOW, ROCK } from './const.ts';
import { WATER_LEVEL } from '../data/map.ts';
import { FLOOD_DEEP, FLOOD_DROWN, FLOOD_FALL, FLOOD_HEIGHT, FLOOD_HOLD, FLOOD_RADIUS, FLOOD_RISE, FLOOD_WARN, FLOOD_WRECK } from '../data/weather.ts';
import { dealDamage } from './combat.ts';
import { nearestFree } from './path.ts';
import { orderMove } from './order.ts';
import { ais } from './ai.ts';
import { mapLayout } from './map.ts';

const smooth = (t: number): number => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** How high the flood stands, 0 (its usual line) to 1 (FLOOD_HEIGHT above it), at game time t. */
export function floodRise(t = G.gameT): number {
  const f = G.weather?.flood;
  if (!f) return 0;
  const p = t - f.at;
  if (p <= 0) return 0;
  if (p < FLOOD_RISE) return smooth(p / FLOOD_RISE);
  if (p < FLOOD_RISE + FLOOD_HOLD) return 1;
  return 1 - smooth((p - FLOOD_RISE - FLOOD_HOLD) / FLOOD_FALL);
}
/** The water line the flood has reached. */
export const floodLevel = (): number => WATER_LEVEL + FLOOD_HEIGHT * floodRise();
/** Is a flood warned of or under way? */
export const flooding = (): boolean => !!G.weather?.flood;
/** Is it over (the water back down)? */
const floodDone = (t = G.gameT): boolean => { const f = G.weather?.flood; return !!f && t - f.at > FLOOD_RISE + FLOOD_HOLD + FLOOD_FALL; };

/** the tiles last flooded, so they're cleared quickly */
let wet: number[] = [];
let lastLevel = -99;

/** Work out G.flood for the flood's present height: low ground joined to the flooding water and within its reach. */
export function spreadFlood(): void {
  const f = G.weather?.flood, level = floodLevel();
  if (Math.abs(level - lastLevel) < 0.004 && (f || !wet.length)) return;
  // first time round (a new match, or a game loaded from a save): start from dry ground
  if (lastLevel === -99) G.flood.fill(0);
  lastLevel = level;
  for (const i of wet) G.flood[i] = 0;
  wet = [];
  if (!f || level <= WATER_LEVEL + 0.01) return;
  const R = FLOOD_RADIUS, seen = new Uint8Array(MW * MH), q: number[] = [];
  const inReach = (x: number, y: number) => x >= 0 && y >= 0 && x < MW && y < MH && (x - f.x) ** 2 + (y - f.y) ** 2 <= R * R;
  for (let y = f.y - R; y <= f.y + R; y++) for (let x = f.x - R; x <= f.x + R; x++) {
    if (!inReach(x, y)) continue;
    const i = y * MW + x;
    if (G.terr[i] === WATER || G.terr[i] === SHALLOW) { seen[i] = 1; q.push(i); }
  }
  while (q.length) {
    const i = q.pop() as number, x = i % MW, y = (i / MW) | 0;
    const d = level - Math.max(G.elev[i], WATER_LEVEL);
    if (G.terr[i] !== WATER && d > 0) { G.flood[i] = d; wet.push(i); }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inReach(nx, ny)) continue;
      const ni = ny * MW + nx;
      if (seen[ni] || G.terr[ni] === ROCK || G.elev[ni] >= level) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
}

/** How deep the floodwater is where an entity stands (a building: the deepest under it). */
export function floodAt(e: Ent): number {
  if (!wet.length) return 0;
  if (e.kind !== 'bld') return G.flood[tileOf(e.y) * MW + tileOf(e.x)] ?? 0;
  let d = 0;
  for (let y = e.ty; y < e.ty + e.h; y++) for (let x = e.tx; x < e.tx + e.w; x++) if (x >= 0 && y >= 0 && x < MW && y < MH) d = Math.max(d, G.flood[y * MW + x]);
  return d;
}

/** Can floodwater hurt this? Ships, aircraft and what stands in the water anyway can't drown. */
const floodable = (e: Ent): boolean =>
  !e.dead && (e.kind === 'unit' ? !isAir(e) && !unitDef(e).sea : e.kind === 'bld' && e.type !== 'shipyard');

/** Which way, from the flood's middle, a spot lies (as players read the map). */
function where(x: number, y: number): string {
  const dx = x - MW / 2, dy = y - MH / 2;
  if (Math.hypot(dx, dy) < MW * 0.15) return 'middle of the map';
  const ns = dy < -MW * 0.15 ? 'north' : dy > MW * 0.15 ? 'south' : '', ew = dx < -MW * 0.15 ? 'west' : dx > MW * 0.15 ? 'east' : '';
  return `${ns}${ew} of the map`;
}

/**
 * Pick where a flood starts: a stretch of water with dry land close by, not near the map's edge; null
 * when the map has none (Open Plains, say). `rnd` is the weather's own dice.
 */
export function startFlood(rnd: () => number): boolean {
  const spots: number[] = [];
  // not right by where a side started: a flood shouldn't wash a whole base away
  const homes = mapLayout().yards.map(([x, y]) => [x + 1, y + 1]);
  for (let y = 6; y < MH - 6; y++) for (let x = 6; x < MW - 6; x++) {
    const i = y * MW + x;
    if (G.terr[i] !== WATER && G.terr[i] !== SHALLOW) continue;
    if (homes.some(([hx, hy]) => Math.hypot(hx - x, hy - y) < FLOOD_RADIUS)) continue;
    // a shore: dry ground within 3 tiles
    let land = false;
    for (let dy = -3; dy <= 3 && !land; dy++) for (let dx = -3; dx <= 3; dx++) { const t = G.terr[(y + dy) * MW + x + dx]; if (t !== WATER && t !== SHALLOW) { land = true; break; } }
    if (land) spots.push(i);
  }
  if (!spots.length) return false;
  const i = spots[Math.floor(rnd() * spots.length)], x = i % MW, y = (i / MW) | 0;
  G.weather.flood = { x, y, at: G.gameT + FLOOD_WARN };
  lastLevel = -99;
  const kind = G.terr[i] === SHALLOW ? 'river' : 'water';
  for (let t = 0; t < G.teams; t++) {
    if (G.absent?.[t]) continue;
    say(t, `Flood! The ${kind} in the ${where(x, y)} is rising in ${FLOOD_WARN} seconds. Get troops and Workers onto high ground: deep floodwater drowns them and wrecks buildings.`);
    hooks.alert(t, x * TS + TS / 2, y * TS + TS / 2, -1, 'flood');
  }
  return true;
}

/** Seconds between the computer checking its troops against the flood. */
const DODGE_EVERY = 0.5;
let dodgeT = 0, tickT = 0;

/**
 * Advance a flood by one step: the water's reach, the harm it does (in quarter-second ticks), and the
 * computer moving its troops out. True once it has fallen back (the caller schedules the next one).
 */
export function updFlood(dt: number): boolean {
  if (!G.weather?.flood) return false;
  spreadFlood();
  if (floodDone()) { G.weather.flood = null; spreadFlood(); return true; }
  if (G.visualOnly) return false;
  tickT += dt;
  if (tickT >= 0.25 && wet.length) {
    const step = tickT;
    tickT = 0;
    for (const e of G.ents) {
      if (!floodable(e)) continue;
      const d = floodAt(e);
      if (d < FLOOD_DEEP) continue;
      // deeper water does its harm faster
      const k = Math.min(2, d / FLOOD_DEEP);
      dealDamage(e, e.maxhp * (e.kind === 'unit' ? FLOOD_DROWN : FLOOD_WRECK) * k * step, null, true, true);
    }
  } else if (!wet.length) tickT = 0;
  dodgeFlood(dt);
  return false;
}

/** The computer gets its ground troops out of the flood's reach, from the warning until the water falls. */
function dodgeFlood(dt: number): void {
  dodgeT -= dt;
  if (dodgeT > 0) return;
  dodgeT = DODGE_EVERY;
  const f = G.weather.flood;
  if (!f) return;
  const peak = WATER_LEVEL + FLOOD_HEIGHT, R = FLOOD_RADIUS;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || e.team < 0 || !ais[e.team]?.on || G.human[e.team] || !floodable(e)) continue;
    if ((e.dodgeT ?? 0) > G.gameT) continue;
    const tx = tileOf(e.x), ty = tileOf(e.y), i = ty * MW + tx;
    // only what stands low enough to be flooded, within the water's reach
    if (Math.hypot(tx - f.x, ty - f.y) > R + 1 || G.elev[i] >= peak - 0.05) continue;
    const dx = tx - f.x, dy = ty - f.y, l = Math.hypot(dx, dy) || 1, need = R + 4 - l;
    const gx = Math.max(0, Math.min(MW - 1, Math.round(tx + (dx / l) * need))), gy = Math.max(0, Math.min(MH - 1, Math.round(ty + (dy / l) * need)));
    const to = G.blk[gy * MW + gx] ? nearestFree(gx, gy, 5) : [gx, gy];
    if (!to) continue;
    orderMove(e, to[0], to[1]);
    if (e.order?.t === 'move') e.order.flee = true;
    e.dodgeT = G.gameT + need / (unitDef(e).spd || 1) + 2;
  }
}

/** A new match: no flood. */
export function resetFlood(): void {
  wet = [];
  lastLevel = -99;
  G.flood.fill(0);
}
