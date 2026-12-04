/**
 * The ground shakes under heavy blasts (Alex 2026-12-04: "Some explosions should shake the ground.
 * Catapult or artillery"): a catapult stone, an artillery or Big Bertha shell, a falling meteor or a
 * big building coming down jolts the camera, hardest right on screen and fading out with distance.
 *
 * Shakes add up to a cap, so a whole battery of guns firing feels heavier without turning into a
 * blur, and they die away within about half a second. Off on this device (pause menu), or when the
 * system asks for reduced motion.
 */
import { G, hooks, tileOf } from '../../../game/state.ts';
import { MW, TS } from '../../../game/const.ts';
import { V } from '../view_state.ts';

const KEY = 'killcraft.shake';
/** how much shake is stored (0..1), and how fast it dies away per second */
const CAP = 1, DECAY = 1.8;
/** the biggest jolt, as a share of the camera's distance, so it looks the same zoomed in or out */
const AMP = 0.022;

let on = load(), trauma = 0, lastT = 0;

function load(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const shakeOn = (): boolean => on;

/** Turn screen shake on or off, and remember it on this device. */
export function toggleShake(): void {
  on = !on;
  if (!on) trauma = 0;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode: it just isn't remembered */ }
}

/** A heavy blast of `power` (about 0.3 a Titan's club, 1 a Big Bertha shell) at a spot (px). */
export function shakeAt(x: number, y: number, power: number): void {
  if (!on || G.headless || power <= 0) return;
  if (G.vis[tileOf(y) * MW + tileOf(x)] !== 2) return; // nothing felt from under the fog
  // full strength across what's on screen around the middle, fading out a little past its edge
  const reach = V.cam.dist * TS * 1.4, d = Math.hypot(x - V.cam.x, y - V.cam.y);
  const k = Math.max(0, 1 - d / reach);
  if (k <= 0) return;
  trauma = Math.min(CAP, trauma + power * k * k * 0.8);
}

export function initShake(): void {
  hooks.shake = shakeAt;
}

/**
 * How far to nudge the camera this frame (scene units: x east, y up, z south). Squaring the stored
 * shake makes small blasts a faint tremble and big ones a real jolt.
 */
export function shakeOffset(): [number, number, number] {
  const now = performance.now() / 1000, dt = Math.min(0.1, now - (lastT || now));
  lastT = now;
  trauma = Math.max(0, trauma - DECAY * dt);
  if (trauma <= 0 || reduced()) return [0, 0, 0];
  const a = trauma * trauma * AMP * V.cam.dist, t = now * 38;
  // a few out-of-step sines read as a rumble rather than a wobble
  return [
    a * (Math.sin(t * 1.0) * 0.6 + Math.sin(t * 2.3 + 1.7) * 0.4),
    a * 0.8 * (Math.sin(t * 1.3 + 0.5) * 0.6 + Math.sin(t * 2.9 + 2.2) * 0.4),
    a * (Math.sin(t * 1.1 + 3.1) * 0.6 + Math.sin(t * 2.6 + 0.9) * 0.4),
  ];
}
