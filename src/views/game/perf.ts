// Frame timing for performance work. Each frame's time spent in the simulation, the scene
// updates, the 3D draw and the 2D interface is measured, with the draw calls and triangles:
// - ?perf keeps every frame's record on window.__perf for a test (or the console) to read;
// - the pause menu's "Performance" button shows a small live readout in the corner (remembered on
//   this device), so a slow game on a phone can be screenshotted and the numbers sent along.
import { S, qualityLevel } from './render3d/scene.ts';
import { STEP } from '../../game/const.ts';

export interface FrameSample { sim: number; scene: number; draw: number; ui: number; steps: number; calls: number; tris: number }

const record = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf');
const HUD_KEY = 'killcraft.perfHud';
let hudOn = false;
try { hudOn = localStorage.getItem(HUD_KEY) === '1'; } catch { /* private mode */ }
const frames: FrameSample[] = [];
let mark = 0, cur: FrameSample = { sim: 0, scene: 0, draw: 0, ui: 0, steps: 0, calls: 0, tris: 0 };

if (record) (globalThis as unknown as Record<string, unknown>).__perf = { frames, reset: () => { frames.length = 0; } };

const timing = (): boolean => record || hudOn;

/** Start timing a frame. */
export function perfStart(): void {
  if (!timing()) return;
  cur = { sim: 0, scene: 0, draw: 0, ui: 0, steps: 0, calls: 0, tris: 0 };
  // count every pass of the frame (shadows, ambient occlusion), not just the last
  if (S.renderer) { S.renderer.info.autoReset = false; S.renderer.info.reset(); }
  mark = performance.now();
}

/** Charge the time since the last mark to one part of the frame. */
export function perfLap(part: 'sim' | 'scene' | 'draw' | 'ui', steps = 0): void {
  if (!timing()) return;
  const now = performance.now();
  cur[part] += now - mark;
  cur.steps += steps;
  mark = now;
}

/** Finish the frame's record. `running` is whether this screen runs the game itself (solo, unpaused), at `speed`. */
export function perfEnd(running = false, speed = 1): void {
  if (!timing()) return;
  const info = S.renderer?.info.render;
  cur.calls = info?.calls ?? 0;
  cur.tris = info?.triangles ?? 0;
  if (record) {
    frames.push(cur);
    if (frames.length > 2000) frames.shift();
  }
  if (hudOn) hudFrame(cur, running, speed);
}

// ---- the on-screen readout ----

let hud: HTMLElement | null = null, host: HTMLElement | null = null, gpu = '';
/** Sums over the frames since the readout last changed (it changes twice a second). */
let n = 0, since = 0, lastAt = 0, sum = { sim: 0, scene: 0, draw: 0, ui: 0, steps: 0, calls: 0, tris: 0, worst: 0 }, runFor = 0, wasRunning = false;

/** Where the readout goes (the game's root element). */
export function initPerfHud(root: HTMLElement): void {
  host = root;
  showHud();
}

/** Whether the readout is showing. */
export const perfHudOn = (): boolean => hudOn;

/** Show or hide the readout, and remember it on this device. */
export function togglePerfHud(): void {
  hudOn = !hudOn;
  try { localStorage.setItem(HUD_KEY, hudOn ? '1' : '0'); } catch { /* private mode: it just isn't remembered */ }
  showHud();
}

function showHud(): void {
  if (!host) return;
  if (!hud) {
    hud = document.createElement('div');
    hud.className = 'game-perf';
    hud.setAttribute('aria-live', 'off');
    host.appendChild(hud);
  }
  hud.hidden = !hudOn;
  if (hudOn && !gpu) gpu = gpuName();
  n = 0; since = performance.now();
}

/** The graphics chip's name, where the browser tells it (it helps to know which phone is slow). */
function gpuName(): string {
  try {
    const gl = S.renderer?.getContext();
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    // "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)" -> "Apple M1"
    return name.replace(/^ANGLE \((.*)\)$/, '$1').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/,\s*(Unspecified Version|OpenGL[^,]*|Direct3D[^,]*|D3D\d+[^,]*|vs_\S+)/gi, '')
      .replace(/^[^,]+,\s*/, '').replace(/^ANGLE \w+ Renderer:\s*/, '').slice(0, 48);
  } catch { return ''; }
}

function hudFrame(f: FrameSample, running: boolean, speed: number): void {
  if (!hud) return;
  const now = performance.now();
  if (!n) { sum = { sim: 0, scene: 0, draw: 0, ui: 0, steps: 0, calls: 0, tris: 0, worst: 0 }; runFor = 0; }
  n++;
  sum.sim += f.sim; sum.scene += f.scene; sum.draw += f.draw; sum.ui += f.ui; sum.steps += f.steps; sum.calls += f.calls; sum.tris += f.tris;
  const frameMs = lastAt ? Math.min(1000, now - lastAt) : 16;
  sum.worst = Math.max(sum.worst, frameMs);
  if (running && wasRunning) runFor += frameMs / 1000;
  wasRunning = running;
  lastAt = now;
  const span = now - since;
  if (span < 500) return;
  const fps = (n * 1000) / span, ms = (k: 'sim' | 'scene' | 'draw' | 'ui') => (sum[k] / n).toFixed(1);
  // how much of real time the game keeps up with (a slow screen can't fit every step in, so the game slows)
  const pace = runFor > 0.25 ? Math.min(100, Math.round((sum.steps * STEP * 100) / (runFor * speed))) : null;
  const dpr = S.renderer?.getPixelRatio() ?? 1;
  hud.textContent = [
    `${Math.round(fps)} fps · slowest ${Math.round(sum.worst)} ms${pace !== null ? ` · speed ${pace}%` : ''}`,
    `ms: game ${ms('sim')} scene ${ms('scene')} draw ${ms('draw')} ui ${ms('ui')}`,
    `${Math.round(sum.calls / n)} calls · ${(sum.tris / n / 1e6).toFixed(2)}M tris · q${qualityLevel()}`,
    `${window.innerWidth}×${window.innerHeight} @${dpr.toFixed(2)}x${gpu ? ` · ${gpu}` : ''}`,
  ].join('\n');
  n = 0; since = now;
}
