// Procedural models for the demons of the Gate of Hell (data/hell.ts): the Imp, the Hell Fiend and
// the giant Archfiend. Like every unit they face +x; the Archfiend stands nearly as tall as the Titan.
// They belong to nobody, so they wear no colours: red hide, black horns, burning eyes.
import * as THREE from 'three';
import { G, type Ent } from '../../../game/state.ts';
import { lerp } from '../../../util/math.ts';
import type { UnitType } from '../../../data/unit.ts';
import { group, mesh, rot, scl, type Mat, type Model, type Parts } from './model_kit.ts';
import { batWings, horn, spike, spikeGeo, spines, tube, type V3 } from './beast_kit.ts';
import { box, cyl, mat } from './materials.ts';
import { gem, slab } from './shapes.ts';

const C = {
  hide: () => mat('#9a1e14', { rough: 0.75 }),
  darkHide: () => mat('#5a0e0a', { rough: 0.8 }),
  ash: () => mat('#2a1a18', { rough: 0.9 }),
  horn: () => mat('#1a1414', { rough: 0.4, metal: 0.2 }),
  claw: () => mat('#e8dcc0', { rough: 0.4 }),
  eye: () => mat('#ffd040', { rough: 0.3, emissive: '#ffb000', emissiveIntensity: 2.2 }),
  fire: () => mat('#ff7a20', { rough: 0.5, emissive: '#ff4a00', emissiveIntensity: 1.8 }),
  lava: () => mat('#ff5010', { rough: 0.6, emissive: '#e02800', emissiveIntensity: 1.2 }),
  iron: () => mat('#2a2626', { rough: 0.5, metal: 0.6 }),
};

/**
 * A demon's frame, `k` times the size of a man: goat-jointed legs (legL, legR) on cloven hooves, a
 * hunched barrel chest, long clawed arms (armL, armR) with spiked elbows, a ridge of spines down the
 * back, a horned head with burning eyes, and a whip of a tail ending in a barb. Returns the head height.
 */
function fiendFrame(root: THREE.Object3D, parts: Parts, k: number, skin: Mat, dark: Mat): number {
  const hornM = C.horn(), claw = C.claw();
  for (const [name, s] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.36 * k, s * 0.09 * k);
    // thigh forward, shin back, then a long goat's foot down to the hoof
    leg.add(mesh(tube([[0, 0.03 * k, 0], [0.07 * k, -0.14 * k, 0], [-0.03 * k, -0.26 * k, 0], [0.01 * k, -0.33 * k, 0]], [0.065 * k, 0.045 * k, 0.03 * k, 0.03 * k], 7, 1, 2), skin));
    leg.add(mesh(tube([[0.015 * k, -0.32 * k, 0], [0.03 * k, -0.36 * k, 0]], [0.03 * k, 0.045 * k], 6, 1, 1), hornM)); // hoof
    leg.add(spike(hornM, [0.08 * k, -0.14 * k, 0], [1, 0.3, 0], 0.014 * k, 0.06 * k, 4)); // knee spike
    leg.add(spike(hornM, [-0.03 * k, -0.25 * k, 0], [-1, 0.2, 0], 0.01 * k, 0.04 * k, 4)); // a spur at the hock
    parts[name] = leg;
    root.add(leg);
  }
  root.add(mesh(tube([[0, 0.34 * k, 0], [0, 0.38 * k, 0], [0, 0.43 * k, 0]], [0.1 * k, 0.12 * k, 0.1 * k], 8, 0.85, 1), dark)); // loins
  root.add(mesh(tube([[0, 0.38 * k, 0], [0.02 * k, 0.48 * k, 0], [0.03 * k, 0.6 * k, 0], [0.02 * k, 0.7 * k, 0], [0.04 * k, 0.76 * k, 0]], [0.1 * k, 0.11 * k, 0.16 * k, 0.18 * k, 0.07 * k], 9, 0.72), skin)); // a hunched barrel of a chest
  for (let i = 0; i < 3; i++) root.add(scl(mesh(gem(0.03 * k, 1, 1, 1), dark, 0.1 * k, (0.44 + i * 0.05) * k, 0), 0.5, 0.7, 2)); // ribs of a belly
  // spines down the back, tallest between the shoulders
  spines(root, hornM, [[-0.06 * k, 0.78 * k, 0], [-0.1 * k, 0.62 * k, 0], [-0.08 * k, 0.44 * k, 0]], 7, () => [-1, 0.6, 0], 0.025 * k, 0.12 * k, 0.015 * k, 0.05 * k, 0.15);
  for (const [name, s] of [['armL', -1], ['armR', 1]] as const) {
    const arm = group(0.02 * k, 0.7 * k, s * 0.22 * k);
    arm.add(scl(mesh(gem(0.075 * k, 1, 1, 1), skin), 1, 0.9, 1)); // shoulder
    spines(arm, hornM, [[-0.02 * k, 0.04 * k, s * 0.02 * k], [0.03 * k, 0.04 * k, s * 0.04 * k]], 3, () => [0, 1, s * 0.6], 0.018 * k, 0.1 * k, 0.012 * k, 0.05 * k); // shoulder spikes
    arm.add(mesh(tube([[0, 0, 0], [-0.01 * k, -0.18 * k, 0], [0.03 * k, -0.34 * k, 0]], [0.058 * k, 0.04 * k, 0.034 * k], 7, 1, 2), skin));
    arm.add(spike(hornM, [-0.03 * k, -0.18 * k, 0], [-1, -0.4, 0], 0.016 * k, 0.07 * k, 4)); // elbow spike
    arm.add(scl(mesh(gem(0.05 * k, 1, 1, 1), dark, 0.03 * k, -0.37 * k, 0), 1, 1.1, 1));
    for (let i = -1; i <= 1; i++) arm.add(mesh(horn([[0.04 * k, -0.38 * k, i * 0.025 * k], [0.08 * k, -0.42 * k, i * 0.03 * k], [0.08 * k, -0.48 * k, i * 0.03 * k]], 0.014 * k, 4), claw));
    parts[name] = arm;
    root.add(arm);
  }
  const top = 0.8 * k, head = group(0.06 * k, top, 0);
  head.add(scl(mesh(gem(0.085 * k, 1, 1, 1, 1), skin, 0, 0.04 * k, 0), 1.15, 1, 0.95));
  head.add(mesh(tube([[0.03 * k, 0.01 * k, 0], [0.1 * k, -0.01 * k, 0]], [0.055 * k, 0.04 * k], 7, 0.8, 1), dark)); // jaw
  for (let i = -1; i <= 1; i += 2) {
    head.add(scl(mesh(gem(0.016 * k), C.eye(), 0.085 * k, 0.06 * k, i * 0.035 * k), 0.8, 0.7, 1.2));
    head.add(rot(mesh(box(0.06 * k, 0.015 * k, 0.035 * k), dark, 0.075 * k, 0.08 * k, i * 0.036 * k), i * 0.3, 0, -0.45)); // a scowling brow
    // great ridged horns curling up, back and out
    head.add(mesh(horn([[0.01 * k, 0.09 * k, i * 0.045 * k], [-0.02 * k, 0.17 * k, i * 0.09 * k], [-0.08 * k, 0.24 * k, i * 0.13 * k], [-0.16 * k, 0.26 * k, i * 0.14 * k], [-0.2 * k, 0.22 * k, i * 0.13 * k]], 0.03 * k, 6), hornM));
    head.add(spike(hornM, [-0.05 * k, 0.07 * k, i * 0.06 * k], [-0.6, 0.3, i], 0.012 * k, 0.06 * k, 4)); // cheek spikes
    head.add(mesh(horn([[0.1 * k, 0.0, i * 0.025 * k], [0.11 * k, -0.04 * k, i * 0.024 * k]], 0.009 * k, 4), claw)); // fangs
    head.add(mesh(horn([[0.06 * k, -0.02 * k, i * 0.045 * k], [0.09 * k, 0.03 * k, i * 0.055 * k]], 0.008 * k, 4), claw)); // tusks
  }
  parts.head = head;
  root.add(head);
  // the tail, spined, ending in a barb
  const tail = group(-0.1 * k, 0.4 * k, 0);
  tail.add(mesh(tube([[0, 0, 0], [-0.18 * k, -0.14 * k, 0], [-0.34 * k, -0.12 * k, 0.04 * k], [-0.42 * k, -0.06 * k, 0.05 * k]], [0.03 * k, 0.022 * k, 0.015 * k, 0.012 * k], 6, 1), skin));
  spines(tail, hornM, [[-0.04 * k, 0.0, 0], [-0.2 * k, -0.12 * k, 0], [-0.34 * k, -0.09 * k, 0.04 * k]], 4, () => [-0.3, 1, 0], 0.01 * k, 0.04 * k);
  tail.add(rot(mesh(slab([[0, 0], [0.05, 0.035], [0.11, 0], [0.05, -0.035]].map(([x, y]) => [x * k, y * k] as [number, number]), 0.012 * k), hornM, -0.42 * k, -0.06 * k, 0.05 * k), 0, Math.PI, -0.6));
  parts.tail = tail;
  root.add(tail);
  return top;
}

/** Bat wings raised behind a standing demon. */
function demonWings(root: THREE.Object3D, parts: Parts, k: number, y: number, span: number): void {
  batWings(root, parts, -0.1 * k, y, span, '#4a0e0c', C.darkHide(), C.horn(), 0.12 * k, 0.35, 1.0);
}

function imp(): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 0.55;
  const top = fiendFrame(root, parts, k, C.hide(), C.darkHide());
  demonWings(root, parts, k, 0.68 * k, 0.4);
  // a ball of fire cupped in its claw, which it spits
  const fire = mesh(gem(0.05, 1, 1, 1, 1), C.fire(), 0, -0.24, 0);
  parts.fire = fire;
  parts.armR.add(fire);
  parts.armR.rotation.z = 0.9;
  return { root, parts, height: top + 0.2 };
}

function fiend(): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 1.15;
  const top = fiendFrame(root, parts, k, C.hide(), C.ash());
  // cracks of lava down its chest, and spiked iron cuffs on its wrists
  for (let i = 0; i < 3; i++) root.add(rot(mesh(box(0.012, 0.12, 0.012), C.lava(), 0.19 * k - i * 0.004, (0.52 + i * 0.05) * k, (i - 1) * 0.05 * k), 0.2 * (i - 1), 0, 0.15));
  for (const [a, s] of [[parts.armL, -1], [parts.armR, 1]] as const) {
    a.add(mesh(cyl(0.05 * k, 0.05 * k, 0.07 * k, 8), C.iron(), 0.025 * k, -0.28 * k, 0));
    for (const d of [[1, 0, 0], [0, 0, s], [-1, 0, 0]] as V3[]) a.add(spike(C.claw(), [0.025 * k + d[0] * 0.045 * k, -0.28 * k, d[2] * 0.045 * k], d, 0.012 * k, 0.05 * k, 4));
  }
  return { root, parts, height: top + 0.3 };
}

function archfiend(): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 2.9;
  const top = fiendFrame(root, parts, k, C.darkHide(), C.ash());
  demonWings(root, parts, k, 0.72 * k, 1.6);
  // lava veins and a crown of fire between the horns
  for (let i = 0; i < 5; i++) root.add(rot(mesh(box(0.03, 0.3, 0.03), C.lava(), 0.17 * k, (0.5 + i * 0.04) * k, (i - 2) * 0.07 * k), 0.25 * (i - 2), 0, 0.15));
  const crown = group(0.02 * k, 0.13 * k, 0);
  for (let i = 0; i < 5; i++) crown.add(spike(C.fire(), [0, 0, (i - 2) * 0.03 * k], [(i % 2) * 0.3, 1, (i - 2) * 0.25], 0.025 * k, (i % 2 ? 0.08 : 0.12) * k, 4));
  parts.head.add(crown);
  parts.crown = crown;
  // a great burning blade in its right hand, its edge jagged with teeth
  const edge: [number, number][] = [[-0.08, 0]];
  for (let i = 0; i < 7; i++) edge.push([0.07, 0.15 + i * 0.19], [0.1, 0.24 + i * 0.19]);
  edge.push([0, 1.6], [-0.08, 1.4]);
  const blade = group(0, -0.36 * k, 0,
    mesh(cyl(0.03, 0.03, 0.35, 6), C.iron(), 0, 0, 0),
    mesh(box(0.25, 0.05, 0.06), C.iron(), 0, 0.17, 0),
    mesh(slab(edge, 0.14, 0.02), C.fire(), 0, 0.2, 0),
    mesh(box(0.06, 1.3, 0.16), C.lava(), -0.02, 0.85, 0));
  for (const s of [-1, 1]) blade.children[1].add(spike(C.iron(), [s * 0.12, 0, 0], [s, 0.6, 0], 0.025, 0.12, 4)); // a spiked guard
  parts.blade = blade;
  parts.armR.add(blade);
  parts.armR.rotation.z = 0.5;
  return { root, parts, height: top + 0.5 };
}

/** The Hell Drake: a charred black wyrm with fire glowing through the cracks in its hide, on bat wings. */
function drake(): Model {
  const root = new THREE.Group(), parts: Parts = {}, hide = mat('#241614', { rough: 0.6, metal: 0.15 }), lava = C.lava(), hornM = C.horn();
  root.add(mesh(tube([[-0.28, 0.46, 0], [-0.08, 0.45, 0], [0.1, 0.47, 0], [0.24, 0.51, 0]], [0.07, 0.12, 0.12, 0.07], 9, 0.85), hide));
  for (let i = 0; i < 4; i++) root.add(rot(mesh(box(0.012, 0.1, 0.012), lava, 0.12 - i * 0.08, 0.43, (i % 2 ? 1 : -1) * 0.085), 0.5 * (i % 2 ? 1 : -1), 0, 0.3)); // cracks of fire down its flanks
  spines(root, hornM, [[0.22, 0.55, 0], [0, 0.56, 0], [-0.26, 0.52, 0]], 9, () => [-0.5, 1, 0], 0.028, 0.14, 0.022, 0.08, 0.35);
  for (const s of [-1, 1]) spines(root, lava, [[0.14, 0.49, s * 0.09], [-0.2, 0.47, s * 0.08]], 5, () => [-0.6, 0.6, s], 0.012, 0.05);
  const head = group(0.24, 0.5, 0);
  head.add(mesh(tube([[0, 0, 0], [0.08, 0.08, 0], [0.16, 0.14, 0]], [0.055, 0.048, 0.045], 7, 1), hide));
  spines(head, hornM, [[0.03, 0.07, 0], [0.13, 0.17, 0]], 3, () => [-0.8, 1, 0], 0.014, 0.06);
  head.add(mesh(tube([[0.14, 0.16, 0], [0.22, 0.16, 0], [0.31, 0.14, 0], [0.36, 0.13, 0]], [0.06, 0.055, 0.04, 0.028], 7, 0.75), hide));
  head.add(mesh(tube([[0.18, 0.11, 0], [0.26, 0.09, 0], [0.33, 0.07, 0]], [0.035, 0.028, 0.016], 6, 0.55), hide)); // lower jaw
  head.add(rot(mesh(box(0.1, 0.02, 0.06), C.fire(), 0.27, 0.105, 0), 0, 0, -0.2)); // fire in its open maw
  for (const z of [-1, 1]) {
    head.add(mesh(gem(0.014), C.eye(), 0.27, 0.18, z * 0.04));
    head.add(mesh(horn([[0.2, 0.2, z * 0.035], [0.12, 0.26, z * 0.06], [0.03, 0.28, z * 0.09], [-0.02, 0.25, z * 0.1]], 0.02, 5), hornM));
    spines(head, hornM, [[0.26, 0.12, z * 0.04], [0.17, 0.13, z * 0.05]], 3, () => [-0.6, 0.2, z], 0.008, 0.04);
    head.add(mesh(horn([[0.33, 0.12, z * 0.015], [0.335, 0.09, z * 0.014]], 0.006, 3), C.claw()));
  }
  head.scale.setScalar(1.25);
  parts.head = head;
  root.add(head);
  const tail = group(-0.28, 0.46, 0);
  tail.add(mesh(tube([[0, 0, 0], [-0.2, 0, 0], [-0.34, 0.04, 0], [-0.42, 0.08, 0]], [0.06, 0.035, 0.02, 0.014], 7, 0.85), hide));
  spines(tail, hornM, [[-0.02, 0.05, 0], [-0.36, 0.07, 0]], 5, () => [-0.6, 1, 0], 0.016, 0.06, 0.01, 0.03);
  tail.add(rot(mesh(spikeGeo(0.035, 0.09, 4), lava, -0.42, 0.08, 0), 0, 0, 1.2)); // a burning barb
  parts.tail = tail;
  root.add(tail);
  batWings(root, parts, 0.04, 0.54, 0.85, '#4a0e0c', C.darkHide(), hornM, 0.08, 0.1, 0.15);
  return { root, parts, height: 0.75 };
}

/** A demon's model, or null if the type isn't one. */
export function demonModel(type: UnitType): Model | null {
  switch (type) {
    case 'imp': return imp();
    case 'fiend': return fiend();
    case 'archfiend': return archfiend();
    case 'drake': return drake();
    default: return null;
  }
}

/** Walk, flap, swing and smoulder. `w` is the walk cycle in radians and `atk` 0..1 through a strike. */
export function animateDemon(m: Model, e: Ent, w: number, atk: number): void {
  const P = m.parts, t = G.gameT + e.id * 0.37;
  const stride = e.moving ? Math.sin(w) * 0.55 : 0;
  if (P.legL) P.legL.rotation.z = stride;
  if (P.legR) P.legR.rotation.z = -stride;
  if (P.tail) P.tail.rotation.y = Math.sin(t * 2.2) * 0.35;
  if (P.head) P.head.rotation.y = Math.sin(t * 0.9) * 0.2;
  if (P.wingL && P.wingR) {
    const flap = Math.sin(t * (e.type === 'imp' ? 9 : e.type === 'drake' ? 4 : 2.5)) * (e.type === 'imp' ? 0.5 : e.type === 'drake' ? 0.5 : 0.18);
    P.wingL.rotation.x = flap;
    P.wingR.rotation.x = -flap;
  }
  const swing = (rest: number, up: number, down: number) => (atk > 0 ? lerp(up, down, atk) : rest);
  switch (e.type) {
    case 'imp':
      // it hops as it scurries, and flings its fire overarm
      m.root.position.y += e.moving ? Math.abs(Math.sin(w * 1.3)) * 0.06 : Math.sin(t * 3) * 0.01;
      if (P.armR) P.armR.rotation.z = swing(0.9, 2.6, -0.4);
      if (P.armL) P.armL.rotation.z = e.moving ? -stride * 0.6 : 0.2;
      if (P.fire) { P.fire.visible = e.atkT <= 0; P.fire.scale.setScalar(0.85 + Math.sin(t * 11) * 0.15); }
      break;
    case 'fiend':
      // raking claws, one arm then the other
      if (P.armR) P.armR.rotation.z = swing(e.moving ? stride * 0.7 : 0.3, 2.2, -0.6);
      if (P.armL) P.armL.rotation.z = swing(e.moving ? -stride * 0.7 : 0.3, -0.3, 1.6);
      break;
    case 'archfiend':
      // a slow, heavy overhead cleave
      if (P.armR) P.armR.rotation.z = swing(0.5, 2.8, -0.5);
      if (P.armL) P.armL.rotation.z = e.moving ? -stride * 0.5 : 0.25;
      if (P.crown) P.crown.scale.y = 0.85 + Math.sin(t * 7) * 0.15;
      if (P.blade) P.blade.children[2].scale.x = 0.9 + Math.sin(t * 13) * 0.1;
      break;
  }
}
