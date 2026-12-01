// Flat things drawn over the 3D view: health bars and the drag-select box.
import { G, allied, loadOf, isHarvester, unitDef, type Ent } from '../../../game/state.ts';
import { TARGET_LIFE, V, spectating } from '../view_state.ts';
import { standLift } from './heights.ts';
import { shownToPlayer } from '../render/minimap.ts';
import { clamp } from '../../../util/math.ts';
import { TS } from '../../../game/const.ts';
import { S, worldToScreen } from './scene.ts';
import { modelHeight } from './entities3d.ts';
import { fallenCreature } from './aura3d.ts';
import { drawFloatText } from './float_text.ts';
import { maxMana } from '../../../game/spells.ts';
import { pendingNeeds } from '../../../game/production.ts';

/**
 * The one quiet bar for work under way on a building (going up, or upgrading): thin and gold over a
 * faint track, centered on (cx, y).
 */
function workBar(g: CanvasRenderingContext2D, cx: number, y: number, bw: number, f: number): void {
  const x = cx - bw / 2;
  g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x - 1, y - 1, bw + 2, 4);
  g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y, bw, 2);
  g.fillStyle = 'rgba(240,200,90,.9)'; g.fillRect(x, y, bw * clamp(f, 0, 1), 2);
}

/**
 * A site placed before the side could pay for it: a dashed amber outline on the ground and what it
 * still needs, so it reads as reserved and waiting (Workers keep gathering until it's paid for).
 */
function drawPending(g: CanvasRenderingContext2D, e: Ent, need: string, ox: number, oy: number): void {
  const z = standLift(e) + 0.05, x0 = e.tx * TS, y0 = e.ty * TS, x1 = (e.tx + e.w) * TS, y1 = (e.ty + e.h) * TS;
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => worldToScreen(x, y, z));
  if (pts.some((p) => !p.front)) return;
  const pulse = 0.65 + 0.35 * Math.sin(G.gameT * 4);
  g.save();
  g.setLineDash([6, 4]); g.lineDashOffset = -G.gameT * 12;
  g.lineWidth = 2; g.strokeStyle = `rgba(255,190,60,${pulse})`; g.fillStyle = 'rgba(255,190,60,.10)';
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.sx - ox, p.sy - oy) : g.moveTo(p.sx - ox, p.sy - oy)));
  g.closePath(); g.fill(); g.stroke();
  g.restore();
  const c = worldToScreen(e.x, e.y, z + modelHeight(e) * 0.15 + 0.3);
  if (!c.front) return;
  const text = need ? `Waiting: ${need}` : 'Paying...';
  g.font = '600 11px system-ui, sans-serif';
  const tw = g.measureText(text).width, cx = c.sx - ox, cy = c.sy - oy;
  g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(cx - tw / 2 - 5, cy - 8, tw + 10, 16);
  g.fillStyle = '#ffd27a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, cx, cy + 0.5);
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
}

/** A box around each building just given as a target, from its footprint up to its roof; it blinks, then fades. */
function drawTargets(g: CanvasRenderingContext2D, ox: number, oy: number): void {
  for (const m of V.targets) {
    const e = G.ents.find((x) => x.id === m.id);
    if (!e || e.dead) continue;
    // a building's footprint, or a square around a unit
    const r = e.w ? 0 : unitDef(e).radius + 4;
    const x0 = e.w ? e.tx * TS : e.x - r, y0 = e.w ? e.ty * TS : e.y - r, x1 = e.w ? (e.tx + e.w) * TS : e.x + r, y1 = e.w ? (e.ty + e.h) * TS : e.y + r, top = modelHeight(e);
    let l = Infinity, t = Infinity, rr = -Infinity, b = -Infinity, front = false;
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) for (const z of [0, top]) {
      const p = worldToScreen(x, y, z);
      if (!p.front) continue;
      front = true;
      l = Math.min(l, p.sx); rr = Math.max(rr, p.sx); t = Math.min(t, p.sy); b = Math.max(b, p.sy);
    }
    if (!front) continue;
    const k = m.t / TARGET_LIFE, pad = 4 + 6 * (1 - Math.min(1, k * 3));
    g.globalAlpha = k < 0.5 ? (Math.floor(m.t * 8) % 2 ? 0.55 : 1) : 2 * (1 - k);
    g.strokeStyle = m.color; g.lineWidth = 2.5;
    g.strokeRect(l - ox - pad, t - oy - pad, rr - l + 2 * pad, b - t + 2 * pad);
    g.globalAlpha = 1;
  }
}

/** An enemy unit: another side's (not an ally's), or a demon. Wild creatures and spectating get none. */
const enemyUnit = (e: Ent): boolean => e.kind === 'unit' && !spectating() && (e.team >= 0 ? !allied(e.team, V.team) : !!unitDef(e).demon);

/**
 * A small red pip over an enemy's head (Alex 2026-12-01: "a subtle indicator that a unit is an
 * enemy"), so a foe reads at a glance even in snow or a mixed crowd, without hiding anything.
 */
function enemyPip(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.beginPath();
  g.moveTo(x - 4.5, y - 5); g.lineTo(x + 4.5, y - 5); g.lineTo(x, y);
  g.closePath();
  g.fillStyle = 'rgba(255,60,50,.85)'; g.fill();
  g.lineWidth = 1; g.strokeStyle = 'rgba(40,0,0,.55)'; g.stroke();
}

export function drawOverlay(g: CanvasRenderingContext2D): void {
  const w = g.canvas.width, h = g.canvas.height, r = S.canvas.getBoundingClientRect();
  g.clearRect(0, 0, w, h);
  const needs = G.ents.some((e) => e.unpaid && e.team === V.team) ? pendingNeeds(V.team) : null;
  for (const e of G.ents) {
    if (e.dead || e.kind === 'source' || !shownToPlayer(e)) continue;
    // a construction site: a thin progress bar instead of a health bar (its health is in the panel)
    if (e.kind === 'bld' && !e.done) {
      if (e.unpaid && e.team === V.team) { drawPending(g, e, needs?.get(e) ?? '', r.left, r.top); continue; }
      const s = worldToScreen(e.x, e.y, standLift(e) + modelHeight(e) * Math.max(0.15, e.prog) + 0.2);
      if (s.front) workBar(g, s.sx - r.left, s.sy - r.top, e.w * 16, e.prog);
      continue;
    }
    // a fallen creature shows its aura instead, and no health bar until it's up again (aura3d.ts)
    if (fallenCreature(e)) continue;
    const hurt = e.hp < e.maxhp || V.sel.includes(e), foe = enemyUnit(e);
    if (!hurt && e.upT == null && !foe) continue;
    const p = worldToScreen(e.x, e.y, standLift(e) + modelHeight(e) + 0.15);
    if (!p.front) continue;
    const x0 = p.sx - r.left, y0 = p.sy - r.top;
    if (x0 < -40 || y0 < -20 || x0 > w + 40 || y0 > h + 20) continue;
    if (foe) enemyPip(g, x0, hurt ? y0 - 3 : y0 + 3);
    const bw = e.w ? e.w * 18 : e.kind === 'unit' && unitDef(e).radius > 8 ? 30 : 22, f = clamp(e.hp / e.maxhp, 0, 1);
    const x = x0 - bw / 2;
    // an upgrade under way: the work bar, just under the health bar when that shows
    if (e.upT != null) workBar(g, x0, hurt ? y0 + 7 : y0, e.w * 16, e.upT);
    if (!hurt) continue;
    g.fillStyle = 'rgba(0,0,0,.8)'; g.fillRect(x - 1, y0 - 1, bw + 2, 6);
    g.fillStyle = f > 0.6 ? '#3d3' : f > 0.3 ? '#ec3' : '#e33'; g.fillRect(x, y0, bw * f, 4);
    if (isHarvester(e) && e.team === V.team) { g.fillStyle = '#f0c040'; g.fillRect(x, y0 + 5, bw * Math.min(1, e.carry / loadOf(e)), 2); }
    // a caster's mana, in blue under its health
    const mm = e.team === V.team ? maxMana(e) : 0;
    if (mm) { g.fillStyle = 'rgba(0,0,0,.8)'; g.fillRect(x - 1, y0 + 4, bw + 2, 4); g.fillStyle = '#4a9cff'; g.fillRect(x, y0 + 5, bw * clamp((e.mana ?? 0) / mm, 0, 1), 2); }
  }
  drawFloatText(g, r.left, r.top);
  drawTargets(g, r.left, r.top);
  if (V.mouse.down && V.mouse.drag) {
    const { sx, sy, x: mx, y: my } = V.mouse, x = Math.min(sx, mx) - r.left, y = Math.min(sy, my) - r.top, bw = Math.abs(mx - sx), bh = Math.abs(my - sy);
    g.fillStyle = 'rgba(80,255,80,.08)'; g.fillRect(x, y, bw, bh);
    g.strokeStyle = '#5f5'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, bw, bh);
  }
  // a finger held long enough to draw a box: a ring under it says so
  if (V.mouse.down && V.mouse.hold) {
    g.strokeStyle = '#5f5'; g.lineWidth = 2;
    g.beginPath(); g.arc(V.mouse.x - r.left, V.mouse.y - r.top, 28, 0, Math.PI * 2); g.stroke();
  }
  if (V.paused) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, w, h); }
}
