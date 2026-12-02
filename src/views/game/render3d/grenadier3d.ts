// The Grenadier's hands and launcher (Alex, 2026-12-02: "I want a troop that shoots grenades"). Both
// hands stay on the gun: the right on the pistol grip, the left under the fore-grip. After every shot he
// runs one reload over the weapon's cooldown: the launcher kicks up, comes down to the waist and the
// barrel breaks open on its hinge; the right hand fetches a fresh round from the hip pouch, pushes it into
// the breech, snaps the barrel shut and goes back to the grip as the gun comes up to aim again.
import * as THREE from 'three';
import { FRAME, type Parts } from './model_kit.ts';

/** On the launcher (models.ts grenadier(); origin at the pistol grip, x along the barrel): */
export const GRENADE_GUN = {
  /** the barrel's hinge, under the front of the breech block */
  hinge: [0.03, 0.01] as const,
  /** the fore-grip under the barrel, where the left hand holds it */
  fore: [0.085, -0.03] as const,
  /** the right hand round the pistol grip */
  grip: [-0.004, -0.012] as const,
};
/** The hip pouch the spare rounds come out of (root space, short frame). */
const POUCH = new THREE.Vector3(0.1, 0.245, 0.085);
/** where a round sits pushed home in the bore (closed-gun coordinates) */
const BORE = [0.056, 0.026] as const;
/** how far an arm reaches, shoulder to hand */
const ARM = 0.19;
/** how far the barrel drops open to load (radians) */
const BREAK = 0.8;

/** A pose: the grip (right hand) in root space on the short frame, and the launcher's pitch (+ muzzle up). */
interface Pose { g: [number, number, number]; pitch: number }
const AIM: Pose = { g: [0.13, 0.372, 0.035], pitch: 0.32 };
const KICK: Pose = { g: [0.112, 0.385, 0.035], pitch: 0.62 };
const LOAD: Pose = { g: [0.125, 0.31, 0.025], pitch: -0.12 };
const EASE: Pose = { g: [0.105, 0.29, 0.05], pitch: -0.4 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
const blend = (a: Pose, b: Pose, t: number): Pose => ({ g: [lerp(a.g[0], b.g[0], t), lerp(a.g[1], b.g[1], t), lerp(a.g[2], b.g[2], t)], pitch: lerp(a.pitch, b.pitch, t) });

const down = new THREE.Vector3(0, -1, 0), tmp = new THREE.Vector3();

/** A point (x, y) on the launcher in root space; on the barrel when `open` is given (its angle on the hinge). */
function onGun(pose: Pose, x: number, y: number, open?: number): THREE.Vector3 {
  if (open != null) {
    const [hx, hy] = GRENADE_GUN.hinge, c = Math.cos(-open), s = Math.sin(-open), bx = x - hx, by = y - hy;
    x = hx + bx * c - by * s;
    y = hy + bx * s + by * c;
  }
  const c = Math.cos(pose.pitch), s = Math.sin(pose.pitch);
  return new THREE.Vector3(pose.g[0] + x * c - y * s, pose.g[1] + x * s + y * c + FRAME.lift, pose.g[2]);
}

/** Point an arm from its shoulder at a spot, reaching it (stretched or shortened a little when it can't quite). */
function reach(arm: THREE.Object3D | undefined, to: THREE.Vector3): void {
  if (!arm) return;
  tmp.copy(to).sub(arm.position);
  const d = tmp.length();
  arm.quaternion.setFromUnitVectors(down, tmp.normalize());
  arm.scale.set(1, Math.min(1.3, Math.max(0.8, d / ARM)), 1);
}

/**
 * Pose the Grenadier. `since`: seconds since his last shot (Infinity if none lately); `cd`: the reload
 * time; `ready` 0..1: at ease (launcher held low) to aiming; `swing`: the walk's sway.
 */
export function grenadierPose(P: Parts, since: number, ready: number, swing: number, cd = 2.4): void {
  const gun = P.gun, barrel = P.barrel, round = P.round;
  if (!gun) return;
  const k = since / cd, pouch = tmp.copy(POUCH).setY(POUCH.y + FRAME.lift).clone();
  let pose: Pose, open = 0, hand: THREE.Vector3 | null = null, held = false;
  if (k < 0.06) pose = blend(AIM, KICK, smooth(k / 0.06)); // the shot: the launcher bucks up
  else if (k < 0.2) { // down to the waist, and the barrel drops open
    pose = blend(KICK, LOAD, smooth((k - 0.06) / 0.14));
    open = BREAK * smooth((k - 0.12) / 0.08);
  } else if (k < 0.66) {
    pose = LOAD; open = BREAK;
    const breech = (d: number) => onGun(LOAD, BORE[0] - d, BORE[1], BREAK);
    if (k < 0.36) hand = onGun(LOAD, ...GRENADE_GUN.grip).lerp(pouch, smooth((k - 0.2) / 0.16)); // to the pouch
    else if (k < 0.56) { hand = pouch.lerp(breech(0.05), smooth((k - 0.36) / 0.2)); held = k > 0.4; } // out with a round
    else { hand = breech(0.05).lerp(breech(0), smooth((k - 0.56) / 0.1)); held = true; } // push it home
  } else if (k < 0.76) { // snap the barrel shut, hand back to the grip
    pose = LOAD; open = BREAK * (1 - smooth((k - 0.66) / 0.06));
    hand = onGun(LOAD, ...BORE, open).lerp(onGun(LOAD, ...GRENADE_GUN.grip), smooth((k - 0.68) / 0.08));
  } else { // up to aim for the next shot, or held low at ease
    const t = k < 1 ? smooth((k - 0.76) / 0.2) : 1, r = k < 1 ? 1 : smooth(ready);
    pose = blend(EASE, blend(LOAD, AIM, t), r);
    pose.g[1] += (1 - r) * swing * 0.008;
  }
  gun.position.set(pose.g[0], pose.g[1] + FRAME.lift, pose.g[2]);
  gun.rotation.set(0, 0, pose.pitch);
  if (barrel) barrel.rotation.z = -open;
  const right = hand ?? onGun(pose, ...GRENADE_GUN.grip);
  reach(P.armR, right);
  reach(P.armL, onGun(pose, ...GRENADE_GUN.fore, open));
  if (round) {
    round.visible = held;
    if (held) { round.position.copy(right); round.rotation.set(0, 0, pose.pitch - open); }
  }
}
