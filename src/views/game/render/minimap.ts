// The radar minimap, the fog-of-war image it shares with the 3D view, and who-can-see-what.
import { FLOOD_RADIUS, STORM_FORM } from '../../../data/weather.ts';
import { G, hooks, tileOf, type Ent } from '../../../game/state.ts';
import { MW, MH, TS } from '../../../game/const.ts';
import { exploredAt, seenAt } from '../../../game/fog.ts';
import { teamColors } from '../../../data/team.ts';
import { PORTAL_COLORS } from '../../../data/map.ts';
import { GATE_SIZE, GATE_TILE } from '../../../data/hell.ts';
import { TAU } from '../../../util/math.ts';
import { ctx2d, mkCanvas } from '../../../util/canvas.ts';
import { MINI, terrain } from './terrain.ts';
import { PING_LIFE, V, spectating } from '../view_state.ts';
import { cloakedFrom } from '../../../game/aether.ts';
import { seasonLook } from '../../../game/seasons.ts';

const fog = { c: null as HTMLCanvasElement | null, img: null as ImageData | null, listeners: [] as (() => void)[] };

/** One-pixel-per-tile image of the fog: black, see-through where visible, half dark where explored. */
export const fogCanvas = (): HTMLCanvasElement => {
  if (!fog.c) throw new Error('initFog first');
  return fog.c;
};

function updateFogImage(): void {
  if (!fog.c || !fog.img) return;
  const d = fog.img.data;
  for (let i = 0; i < MW * MH; i++) {
    d[i * 4] = 0; d[i * 4 + 1] = 0; d[i * 4 + 2] = 0; // pure black, so unexplored ground matches the void past the map
    d[i * 4 + 3] = G.vis[i] === 2 ? 0 : G.vis[i] === 1 ? 120 : 255;
  }
  ctx2d(fog.c).putImageData(fog.img, 0, 0);
  for (const l of fog.listeners) l();
}

/** Create the fog image; `onChange` runs whenever the fog moves. */
export function initFog(onChange?: () => void): void {
  fog.c = mkCanvas(MW, MH);
  fog.img = ctx2d(fog.c).createImageData(MW, MH);
  if (onChange) fog.listeners = [onChange];
  hooks.fogUpdated = updateFogImage;
  updateFogImage();
}

/** Enemy units show only while seen (and not cloaked); buildings once explored. */
export function shownToPlayer(e: Ent): boolean {
  if (e.team === V.team) return true;
  if (!spectating() && cloakedFrom(e, V.team)) return false; // spectators see through cloaks
  return e.kind === 'unit' || e.type === 'shard' ? seenAt(e.x, e.y) : exploredAt(e.x, e.y);
}

/** Radar: terrain, ore, units and buildings, fog, alerts, and the ground the camera sees. */
export function drawMinimap(m: CanvasRenderingContext2D, footprint: [number, number][]): void {
  if (!terrain.mini) return; // no map drawn yet (a campaign mission's map is still coming in)
  const k = MINI / MW;
  m.imageSmoothingEnabled = true;
  m.drawImage(terrain.mini, 0, 0);
  // snow lying on the ground (game/weather.ts) whitens the map too
  const snow = G.snow ? 0 : (G.weather?.snow ?? 0);
  // the seasons turn the green gold in autumn (game/seasons.ts)
  const autumn = seasonLook().autumn;
  if (autumn > 0.02) { m.fillStyle = `rgba(200,130,40,${(autumn * 0.22).toFixed(2)})`; m.fillRect(0, 0, MINI, MINI); }
  if (snow > 0.02) { m.fillStyle = `rgba(232,238,246,${(snow * 0.75).toFixed(2)})`; m.fillRect(0, 0, MINI, MINI); }
  m.fillStyle = '#e0b030';
  for (let i = 0; i < MW * MH; i++) if (G.ore[i] > 0 && G.vis[i]) m.fillRect((i % MW) * k, ((i / MW) | 0) * k, k, k);
  // offshore oil, once found: a dark drop ringed in white, so it stands out on the blue (Alex couldn't find the sea oil)
  for (const [x, y] of G.slicks ?? []) {
    if (!G.vis[y * MW + x] || G.oilField[y * MW + x] <= 0) continue;
    m.fillStyle = '#111'; m.strokeStyle = '#f0e6c8'; m.lineWidth = 1;
    m.beginPath(); m.arc((x + 0.5) * k, (y + 0.5) * k, 3, 0, TAU); m.fill(); m.stroke();
  }
  G.portals.forEach((p, n) => {
    m.fillStyle = PORTAL_COLORS[n % PORTAL_COLORS.length];
    for (const [x, y] of [p.a, p.b]) {
      if (!G.vis[y * MW + x]) continue;
      m.beginPath(); m.arc((x + 0.5) * k, (y + 0.5) * k, 3, 0, TAU); m.fill();
    }
  });
  // the Gate of Hell, once explored
  if (G.hell?.gate && G.vis[(GATE_TILE[1] + 1) * MW + GATE_TILE[0] + 1]) {
    m.fillStyle = '#2a0806'; m.fillRect(GATE_TILE[0] * k, GATE_TILE[1] * k, GATE_SIZE * k, GATE_SIZE * k);
    m.fillStyle = '#ff4a10'; m.beginPath(); m.arc((GATE_TILE[0] + GATE_SIZE / 2) * k, (GATE_TILE[1] + GATE_SIZE / 2) * k, 2, 0, TAU); m.fill();
  }
  for (const e of G.ents) {
    if (e.dead) continue;
    if (e.type === 'aether') continue; // drawn over the fog below
    if (e.type === 'shard') { if (G.vis[tileOf(e.y) * MW + tileOf(e.x)] === 2) { m.fillStyle = '#d8a0ff'; m.fillRect((e.x / TS) * k - 1, (e.y / TS) * k - 1, 2, 2); } continue; }
    if (!spectating() && cloakedFrom(e, V.team)) continue;
    if (e.team !== V.team && G.vis[tileOf(e.y) * MW + tileOf(e.x)] < (e.kind === 'unit' ? 2 : 1)) continue;
    m.fillStyle = e.demon ? '#ff3a1a' : e.team < 0 ? '#fff0a0' : teamColors(e.team).l;
    const s = e.w ? e.w * k : 3, x = (e.x / TS) * k - s / 2, y = (e.y / TS) * k - s / 2;
    m.fillRect(x, y, s, s);
    if (e.w) { m.strokeStyle = 'rgba(0,0,0,.6)'; m.lineWidth = 1; m.strokeRect(x, y, s, s); }
  }
  if (fog.c) m.drawImage(fog.c, 0, 0, MINI, MINI);
  // Aether deposits glow on the radar even under fog: everyone saw where the stars fell
  for (const e of G.ents) {
    if (e.dead || e.type !== 'aether') continue;
    const x = (e.x / TS) * k, y = (e.y / TS) * k, r = 2 + Math.sin(G.gameT * 3) * 0.6;
    m.fillStyle = 'rgba(200,110,255,.35)'; m.beginPath(); m.arc(x, y, r + 2.5, 0, TAU); m.fill();
    m.fillStyle = '#e8b8ff'; m.beginPath(); m.arc(x, y, r, 0, TAU); m.fill();
  }
  // a flood shows over the fog too: everyone was warned where the water is rising
  const fl = G.weather?.flood;
  if (fl) {
    m.fillStyle = 'rgba(60,120,200,0.85)';
    for (let y = Math.max(0, fl.y - FLOOD_RADIUS); y <= Math.min(MH - 1, fl.y + FLOOD_RADIUS); y++)
      for (let x = Math.max(0, fl.x - FLOOD_RADIUS); x <= Math.min(MW - 1, fl.x + FLOOD_RADIUS); x++) if (G.flood[y * MW + x] > 0) m.fillRect(x * k, y * k, k + 0.5, k + 0.5);
    const pulse = 0.5 + 0.5 * Math.sin(G.gameT * 5);
    m.strokeStyle = `rgba(120,180,255,${(0.5 + 0.4 * pulse).toFixed(2)})`; m.lineWidth = 1.5;
    m.setLineDash([3, 2]); m.beginPath(); m.arc((fl.x + 0.5) * k, (fl.y + 0.5) * k, FLOOD_RADIUS * k, 0, TAU); m.stroke(); m.setLineDash([]);
  }
  // storms show over the fog: everyone can see the sky
  for (const st of G.weather?.storms ?? []) {
    const x = (st.x / TS) * k, y = (st.y / TS) * k, r = (st.r / TS) * k, hail = st.kind === 'hail';
    const gathering = st.age < STORM_FORM, pulse = gathering ? 0.5 + 0.5 * Math.sin(G.gameT * 6) : 1;
    // a desert's hailstorm is a sandstorm
    m.fillStyle = hail ? (G.desert ? `rgba(230,190,120,${0.18 + 0.12 * pulse})` : `rgba(200,225,255,${0.16 + 0.12 * pulse})`) : `rgba(255,90,30,${0.16 + 0.12 * pulse})`;
    m.beginPath(); m.arc(x, y, r, 0, TAU); m.fill();
    m.strokeStyle = hail ? (G.desert ? '#f4d8a0' : '#e6f2ff') : '#ff7a3a'; m.lineWidth = 1.5;
    m.setLineDash([3, 2]); m.stroke(); m.setLineDash([]);
    // which way it's heading
    const sp = Math.hypot(st.vx, st.vy) || 1, ux = st.vx / sp, uy = st.vy / sp, tip = r + 5;
    m.beginPath(); m.moveTo(x + ux * r, y + uy * r); m.lineTo(x + ux * tip, y + uy * tip); m.stroke();
    m.beginPath(); m.moveTo(x + ux * tip, y + uy * tip); m.lineTo(x + ux * (tip - 3) - uy * 2.5, y + uy * (tip - 3) + ux * 2.5); m.lineTo(x + ux * (tip - 3) + uy * 2.5, y + uy * (tip - 3) - ux * 2.5); m.closePath();
    m.fillStyle = m.strokeStyle; m.fill();
  }
  for (const p of V.pings) {
    m.strokeStyle = `rgba(255,60,60,${1 - p.t / PING_LIFE})`; m.lineWidth = 2;
    m.beginPath(); m.arc((p.x / TS) * k, (p.y / TS) * k, 4 + ((p.t * 20) % 14), 0, TAU); m.stroke();
  }
  m.strokeStyle = '#fff'; m.lineWidth = 1;
  m.beginPath();
  footprint.forEach(([x, y], i) => (i ? m.lineTo((x / TS) * k, (y / TS) * k) : m.moveTo((x / TS) * k, (y / TS) * k)));
  m.closePath();
  m.stroke();
}
