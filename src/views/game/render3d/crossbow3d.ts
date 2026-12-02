// The Crossbowman's hands and crossbow (Alex, 2026-12-02: "the crossbow should be on one arm while the
// other reloads and fires"). The bow rides in the left hand; the right hand works it. After every
// shot it runs one cycle over the weapon's cooldown: the bow kicks up and comes up on end, the right hand
// draws the string back onto the nut, reaches over the shoulder for a bolt from the quiver, lays it
// in the groove, and goes back to the trigger as the bow comes up to aim for the next shot.
import * as THREE from 'three';
import type { Parts } from './model_kit.ts';

/** Where each shoulder sits on the soldier rig (models.ts soldier()), and how long an arm is to the hand. */
const SHOULDER_L = new THREE.Vector3(0, 0.39, -0.118), SHOULDER_R = new THREE.Vector3(0, 0.39, 0.118), ARM = 0.19;
/** On the bow (its origin is the grip, x along the stock toward the prod): */
export const XBOW = {
  /** the ends of the steel prod, where the string is tied */
  tip: [0.105, 0.012, 0.15] as const,
  /** the string at rest, straight across between the tips, and pulled back onto the nut */
  loose: [0.105, 0.016] as const,
  nut: [0.045, 0.024] as const,
  /** the long trigger lever under the back of the stock */
  trigger: [-0.085, -0.03] as const,
  /** the groove the bolt lies in */
  groove: [0.08, 0.032] as const,
};
/** The quiver's mouth, over the right shoulder (root space). */
const QUIVER = new THREE.Vector3(-0.08, 0.49, 0.07);

/** A pose: the grip (left hand) in root space, the bow's pitch (+ nose up), and where the right hand goes. */
interface Pose { g: [number, number, number]; pitch: number; hand: THREE.Vector3 }

const AIM = { g: [0.188, 0.37, -0.055] as [number, number, number], pitch: 0.02 };
const KICK = { g: [0.172, 0.375, -0.055] as [number, number, number], pitch: 0.3 };
const SPAN = { g: [0.16, 0.265, -0.02] as [number, number, number], pitch: 1.15 };
const LOAD = { g: [0.175, 0.33, -0.045] as [number, number, number], pitch: 0.3 };
const EASE = { g: [0.07, 0.215, -0.13] as [number, number, number], pitch: -1.05 };

const up = new THREE.Vector3(0, -1, 0), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** A point on the bow (x, y in its local frame) in root space, for a bow whose grip is at g pitched by p. */
function onBow(g: readonly number[], p: number, x: number, y: number, z = 0): THREE.Vector3 {
  const c = Math.cos(p), s = Math.sin(p);
  const [bx, by, bz] = bowAt(g, p);
  return new THREE.Vector3(bx + x * c - y * s, by + x * s + y * c, bz + z);
}
/** The bow's origin: just above the grip, so the hand closes under the stock. */
function bowAt(g: readonly number[], p: number): [number, number, number] {
  return [g[0] - Math.sin(p) * 0.03, g[1] + Math.cos(p) * 0.03, g[2]];
}

/** Point an arm from its shoulder at a spot, reaching it (stretched or shortened a little when it can't quite). */
function reach(arm: THREE.Object3D | undefined, from: THREE.Vector3, to: THREE.Vector3): void {
  if (!arm) return;
  tmp.copy(to).sub(from);
  const d = tmp.length();
  arm.quaternion.setFromUnitVectors(up, tmp.normalize());
  arm.scale.set(1, Math.min(1.3, Math.max(0.8, d / ARM)), 1);
}

/** Lay the two halves of the string from the prod's tips to (x, y) on the bow. */
function string(P: Parts, x: number, y: number): void {
  for (const [part, side] of [['strL', -1], ['strR', 1]] as const) {
    const s = P[part];
    if (!s) continue;
    tmp.set(XBOW.tip[0], XBOW.tip[1], XBOW.tip[2] * side);
    tmp2.set(x, y, 0);
    s.position.copy(tmp).add(tmp2).multiplyScalar(0.5);
    const len = tmp.distanceTo(tmp2);
    s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmp2.sub(tmp).normalize());
    s.scale.set(1, len, 1);
  }
}

function blend(a: { g: number[]; pitch: number }, b: { g: number[]; pitch: number }, t: number): { g: [number, number, number]; pitch: number } {
  return { g: [lerp(a.g[0], b.g[0], t), lerp(a.g[1], b.g[1], t), lerp(a.g[2], b.g[2], t)], pitch: lerp(a.pitch, b.pitch, t) };
}

/**
 * Pose the Crossbowman. `since`: seconds since its last shot (Infinity if none lately); `cd`: its
 * reload time; `ready` 0..1: at ease (bow carried low) to aiming; `swing`: the walk's arm swing.
 */
export function crossbowPose(P: Parts, since: number, ready: number, swing: number, cd = 1.6): void {
  const bow = P.gun;
  if (!bow) return;
  // the cycle's beats, as fractions of the reload
  const k = since / cd;
  let pose: Pose, str = 0, bolt = true, held = false;
  if (k < 0.08) { // the shot: string snaps forward, the bolt is gone, the bow kicks
    const b = blend(AIM, KICK, smooth(k / 0.08));
    pose = { ...b, hand: onBow(b.g, b.pitch, XBOW.trigger[0], XBOW.trigger[1] - 0.01) };
    str = 1; bolt = false;
  } else if (k < 0.24) { // stand the bow up on end; the right hand goes to the string
    const t = smooth((k - 0.08) / 0.16), b = blend(KICK, SPAN, t);
    const from = onBow(b.g, b.pitch, XBOW.trigger[0], XBOW.trigger[1] - 0.01), to = onBow(b.g, b.pitch, XBOW.loose[0], XBOW.loose[1] + 0.012);
    pose = { ...b, hand: from.lerp(to, t) };
    str = 1; bolt = false;
  } else if (k < 0.52) { // draw the string back onto the nut
    const t = smooth((k - 0.24) / 0.28);
    str = 1 - t; bolt = false;
    const sx = lerp(XBOW.nut[0], XBOW.loose[0], str), sy = lerp(XBOW.nut[1], XBOW.loose[1], str);
    pose = { ...SPAN, hand: onBow(SPAN.g, SPAN.pitch, sx, sy + 0.012) };
  } else if (k < 0.7) { // over the shoulder for a bolt
    const t = (k - 0.52) / 0.18, out = smooth(Math.min(1, t * 1.6)), back = smooth((t - 0.62) / 0.38);
    const nut = onBow(SPAN.g, SPAN.pitch, XBOW.nut[0], XBOW.nut[1] + 0.012);
    const b = blend(SPAN, LOAD, back);
    pose = { ...b, hand: nut.lerp(QUIVER, out - back * 0.4) };
    bolt = false; held = t > 0.5;
  } else if (k < 0.86) { // lay it in the groove
    const t = smooth((k - 0.7) / 0.16), b = LOAD;
    const from = tmp2.copy(QUIVER).lerp(onBow(SPAN.g, SPAN.pitch, XBOW.nut[0], XBOW.nut[1]), 0.6);
    pose = { ...b, hand: from.clone().lerp(onBow(b.g, b.pitch, XBOW.groove[0], XBOW.groove[1] + 0.02), t) };
    held = t < 0.85; bolt = !held;
  } else { // hand back to the trigger as the bow comes up; then aim, or carry it at ease
    const t = k < 1 ? smooth((k - 0.86) / 0.14) : 1, r = k < 1 ? 1 : smooth(ready);
    const aim = blend(LOAD, AIM, t), b = blend(EASE, aim, r);
    const trig = onBow(b.g, b.pitch, XBOW.trigger[0], XBOW.trigger[1] - 0.01);
    const groove = onBow(b.g, b.pitch, XBOW.groove[0], XBOW.groove[1] + 0.02);
    const sw = 0.15 - swing * 0.35;
    const hang = new THREE.Vector3(SHOULDER_R.x + Math.sin(sw) * ARM, SHOULDER_R.y - Math.cos(sw) * ARM, SHOULDER_R.z + 0.01);
    pose = { ...b, hand: hang.lerp(groove.lerp(trig, t), r) };
  }
  const [bx, by, bz] = bowAt(pose.g, pose.pitch);
  bow.position.set(bx, by, bz);
  bow.rotation.set(0, 0, pose.pitch);
  string(P, lerp(XBOW.nut[0], XBOW.loose[0], str), lerp(XBOW.nut[1], XBOW.loose[1], str));
  if (P.bolt) P.bolt.visible = bolt;
  reach(P.armL, SHOULDER_L, new THREE.Vector3(...pose.g));
  reach(P.armR, SHOULDER_R, pose.hand);
  // the bolt fetched from the quiver, in the right hand, pointing along the forearm
  const hb = P.handBolt;
  if (hb) {
    hb.visible = held;
    if (held && P.armR) {
      // where the hand actually is (the arm may fall a little short of its target)
      hb.position.set(0, -ARM * P.armR.scale.y, 0).applyQuaternion(P.armR.quaternion).add(SHOULDER_R);
      hb.quaternion.copy(P.armR.quaternion);
    }
  }
}
