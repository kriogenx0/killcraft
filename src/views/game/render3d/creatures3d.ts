// Procedural models for the creatures of Greek myth (data/creatures.ts). Like the other units they
// face +x and are about a tile tall. A wild creature wears no colours; once captured it carries its
// side's colour on a collar, sash or band. Named parts are animated by animateCreature below.
import * as THREE from 'three';
import { G, type Ent } from '../../../game/state.ts';
import type { UnitType } from '../../../data/unit.ts';
import { UNIT } from '../../../data/unit.ts';
import { WEAPON } from '../../../data/weapon.ts';
import { lerp } from '../../../util/math.ts';
import { group, limb, mesh, rod, rot, scl, type Mat, type Model, type Parts } from './model_kit.ts';
import { batWings, beastLeg, claws, featherWings, fourBeastLegs, horn, spike, spikeGeo, spines, tube, type V3 } from './beast_kit.ts';
import { M, box, cyl, mat, teamMat, torus } from './materials.ts';
import { cap, gem, loftX, plate, slab } from './shapes.ts';

const C = {
  bay: () => mat('#6e4526', { rough: 0.8 }),
  white: () => mat('#f2efe8', { rough: 0.7 }),
  feather: () => mat('#e8e4dc', { rough: 0.9 }),
  tawny: () => mat('#c08a40', { rough: 0.85 }),
  brownFeather: () => mat('#6a4a2a', { rough: 0.9 }),
  beak: () => mat('#e8b020', { rough: 0.5 }),
  bull: () => mat('#4a2c1a', { rough: 0.85 }),
  horn: () => mat('#e8dcc0', { rough: 0.5 }),
  giant: () => mat('#c89a74', { rough: 0.85 }),
  eye: () => mat('#fff6d8', { rough: 0.3 }),
  iris: () => mat('#3a7ac0', { rough: 0.3, emissive: '#1a4a90', emissiveIntensity: 0.4 }),
  scale: () => mat('#3e7a3a', { rough: 0.55, metal: 0.15 }),
  belly: () => mat('#b8c070', { rough: 0.7 }),
  hound: () => mat('#26201e', { rough: 0.8 }),
  fire: () => mat('#ff7a20', { rough: 0.5, emissive: '#ff4a00', emissiveIntensity: 1.6 }),
  harpyWing: () => mat('#4a3a4a', { rough: 0.9 }),
  talon: () => mat('#2a2420', { rough: 0.5 }),
  stone: () => mat('#7a746a', { rough: 0.95, flat: true }),
  gorgon: () => mat('#5f8a4a', { rough: 0.55, metal: 0.1 }),
  gorgonSkin: () => mat('#a8c094', { rough: 0.75 }),
  gaze: () => mat('#d0ff80', { rough: 0.3, emissive: '#90ff30', emissiveIntensity: 1.8 }),
  lionGold: () => mat('#d8a440', { rough: 0.4, metal: 0.45 }),
  mane: () => mat('#8a4a1a', { rough: 0.95 }),
  sand: () => mat('#d4b47a', { rough: 0.85 }),
  goat: () => mat('#7a5a3a', { rough: 0.95 }),
  ivy: () => mat('#4a7a2a', { rough: 0.9 }),
  reed: () => mat('#c8b070', { rough: 0.8 }),
  cone: () => mat('#7a4a22', { rough: 0.85 }),
  amber: () => mat('#d89a20', { rough: 0.25 }),
  flame: () => mat('#ff9020', { rough: 0.5, emissive: '#ff5000', emissiveIntensity: 1.4 }),
  blaze: () => mat('#ffd040', { rough: 0.4, emissive: '#ffa000', emissiveIntensity: 1.6 }),
  ember: () => mat('#d02a10', { rough: 0.6, emissive: '#a01000', emissiveIntensity: 0.9 }),
};

/** A wild creature's collar is plain leather; a captured one wears its side's colour. */
const colour = (team: number): Mat => (team < 0 ? M.leather() : teamMat(team));

/** A pair of glowing eyes either side of (x, y), `z` apart from the middle. */
function eyes(parent: THREE.Object3D, m: Mat, x: number, y: number, z: number, r: number): void {
  for (const s of [-1, 1]) parent.add(scl(mesh(gem(r), m, x, y, s * z), 0.8, 0.8, 1.1));
}

// ---------------------------------------------------------------- horses

/** A horse's barrel, chest and rump in one smooth sweep, its hair tail, and four jointed legs. */
function horseBody(root: THREE.Object3D, parts: Parts, coat: Mat, hair: Mat, hoof: Mat): void {
  root.add(mesh(tube([[-0.36, 0.52, 0], [-0.24, 0.55, 0], [-0.02, 0.5, 0], [0.18, 0.53, 0], [0.3, 0.6, 0]], [0.06, 0.13, 0.125, 0.13, 0.095], 9, 1.18), coat));
  root.add(mesh(tube([[-0.36, 0.56, 0], [-0.46, 0.54, 0], [-0.52, 0.42, 0.02], [-0.52, 0.26, -0.01]], [0.03, 0.055, 0.05, 0.004], 6, 1.2), hair)); // tail
  fourBeastLegs(root, parts, 0.2, 0.075, 0.46, 0.44, 0.04, coat, hoof, 'hoof', 0.24);
}

/** A horse's arched neck and long head, a spiky crest of mane down the neck; returns where the forehead is. */
function horseHead(root: THREE.Object3D, coat: Mat, hair: Mat, mane = true): V3 {
  root.add(mesh(tube([[0.22, 0.58, 0], [0.32, 0.72, 0], [0.38, 0.86, 0]], [0.095, 0.07, 0.058], 8, 1.3), coat));
  root.add(mesh(tube([[0.36, 0.92, 0], [0.44, 0.88, 0], [0.54, 0.8, 0], [0.61, 0.74, 0]], [0.055, 0.058, 0.045, 0.035], 7, 1.25), coat));
  root.add(mesh(gem(0.012, 1, 1, 1), M.dark(), 0.625, 0.75, 0.02));
  root.add(mesh(gem(0.012, 1, 1, 1), M.dark(), 0.625, 0.75, -0.02));
  for (const s of [-1, 1]) root.add(spike(coat, [0.38, 0.95, s * 0.03], [-0.3, 1, s * 0.25], 0.018, 0.07, 4)); // ears
  if (mane) spines(root, hair, [[0.38, 0.96, 0], [0.33, 0.84, 0], [0.25, 0.7, 0], [0.2, 0.64, 0]], 9, () => [-1, 0.55, 0], 0.024, 0.09, 0.02, 0.07, 0.3, 4);
  return [0.45, 0.93, 0];
}

function centaur(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, coat = C.bay(), hair = M.hair(), skin = M.skin(), spike_ = M.iron();
  horseBody(root, parts, coat, hair, M.dark());
  // the man rising from the horse's chest: a V of a torso, a sash, a spiked leather pauldron
  root.add(mesh(tube([[0.24, 0.62, 0], [0.25, 0.72, 0], [0.26, 0.82, 0], [0.26, 0.86, 0]], [0.075, 0.07, 0.095, 0.05], 8, 0.65), skin));
  root.add(rot(mesh(box(0.14, 0.035, 0.2), colour(team), 0.25, 0.75, 0), 0.6, 0, 0)); // sash
  root.add(mesh(cap(0.06, 6), M.leather(), 0.26, 0.84, 0.085));
  spines(root, spike_, [[0.25, 0.87, 0.07], [0.27, 0.86, 0.11]], 3, () => [0, 1, 0.5], 0.012, 0.05);
  root.add(scl(mesh(gem(0.058, 1, 1, 1, 1), skin, 0.27, 0.93, 0), 1, 1.1, 0.95));
  root.add(scl(mesh(gem(0.062, 1, 1, 1, 1), hair, 0.255, 0.955, 0), 1, 0.75, 1));
  spines(root, hair, [[0.22, 0.98, 0], [0.2, 0.92, 0]], 4, () => [-1, 0.2, 0], 0.02, 0.06, 0.016, 0.07); // a braided topknot of hair
  eyes(root, M.dark(), 0.322, 0.94, 0.02, 0.008);
  // quiver on the back, arrows bristling
  root.add(rot(mesh(cyl(0.03, 0.03, 0.2, 8), M.leather(), 0.17, 0.82, -0.09), 0, 0, 0.4));
  for (const dz of [-0.012, 0, 0.012]) root.add(spike(C.feather(), [0.12, 0.92, -0.09 + dz], [-0.4, 1, dz * 6], 0.012, 0.07, 3));
  // a recurved bow held out in front
  const bow = group(0.32, 0.82, 0.12,
    mesh(horn([[0, 0, 0], [-0.04, 0.1, 0], [0, 0.19, 0], [0.02, 0.21, 0]], 0.012, 5), M.darkWood()),
    mesh(horn([[0, 0, 0], [-0.04, -0.1, 0], [0, -0.19, 0], [0.02, -0.21, 0]], 0.012, 5), M.darkWood()),
    rod([0.02, 0.2, 0], [-0.08, 0, 0], 0.003, M.white(), 3), rod([-0.08, 0, 0], [0.02, -0.2, 0], 0.003, M.white(), 3));
  parts.gun = bow;
  root.add(bow);
  root.add(mesh(tube([[0.25, 0.83, 0.07], [0.29, 0.82, 0.1], [0.32, 0.82, 0.12]], [0.03, 0.025, 0.02], 6, 1, 1), skin));
  return { root, parts, height: 1.0 };
}

function pegasus(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, coat = C.white(), hair = mat('#d8e4f4', { rough: 0.8 });
  horseBody(root, parts, coat, hair, M.gold());
  horseHead(root, coat, hair);
  eyes(root, M.dark(), 0.45, 0.91, 0.05, 0.012);
  root.add(mesh(tube([[-0.06, 0.66, 0], [0.12, 0.66, 0]], [0.13, 0.13], 8, 0.25, 1), colour(team))); // saddle blanket
  root.add(rot(mesh(box(0.05, 0.02, 0.12), M.gold(), 0.53, 0.82, 0), 0, 0, -0.6)); // bridle
  featherWings(root, parts, 0.08, 0.64, 0.5, 0.2, C.feather(), mat('#c8d4e8', { rough: 0.9 }));
  return { root, parts, height: 0.95 };
}

// ---------------------------------------------------------------- lions, hounds and sphinx

/** A big cat's body: deep chest, tucked waist, haunches. */
function catBody(root: THREE.Object3D, hide: Mat, k = 1): void {
  root.add(mesh(tube([[-0.36 * k, 0.48, 0], [-0.26 * k, 0.5, 0], [-0.04 * k, 0.46, 0], [0.16 * k, 0.5, 0], [0.28 * k, 0.55, 0]], [0.07, 0.13, 0.11, 0.15, 0.11].map((r) => r * k), 9, 1.15), hide));
}

/** A cat's tail curling up, ending in a tuft of spikes. */
function catTail(root: THREE.Object3D, hide: Mat, tuft: Mat, x = -0.36): void {
  root.add(mesh(tube([[x, 0.5, 0], [x - 0.12, 0.46, 0], [x - 0.2, 0.55, 0], [x - 0.22, 0.66, 0]], [0.03, 0.022, 0.018, 0.016], 6, 1), hide));
  for (const d of [[0, 1, 0], [-0.6, 0.8, 0.3], [-0.6, 0.8, -0.3], [0.5, 0.8, 0.3], [0.5, 0.8, -0.3], [-0.2, 0.4, 0.9], [-0.2, 0.4, -0.9]] as V3[]) root.add(spike(tuft, [x - 0.22, 0.66, 0], d, 0.025, 0.09, 4));
}

/** A shaggy mane round the head: a ruff of long spikes fanning out from (x, y). */
function spikyMane(parent: THREE.Object3D, m: Mat, x: number, y: number, r: number, n = 14, len = 0.13): void {
  parent.add(scl(mesh(gem(r, 1, 1, 1, 1), m, x, y, 0), 0.8, 1.05, 1.15));
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + ring * 0.25, c = Math.cos(a), s = Math.sin(a);
    parent.add(spike(m, [x - 0.02 - ring * 0.04, y + c * r * 0.7, s * r * 0.8], [-0.7 - ring * 0.4, c, s * 1.1], 0.045, len * (ring ? 0.8 : 1) * (c < -0.5 ? 0.7 : 1), 4));
  }
}

/** A lion's head facing +x at (x, y): brow, muzzle, nose, fangs and burning eyes. */
function lionHead(parent: THREE.Object3D, hide: Mat, x: number, y: number, eye: Mat, k = 1): void {
  parent.add(scl(mesh(gem(0.095 * k, 1, 1, 1, 1), hide, x, y, 0), 1.1, 1, 0.95));
  parent.add(mesh(tube([[x + 0.04 * k, y - 0.01 * k, 0], [x + 0.13 * k, y - 0.04 * k, 0]], [0.06 * k, 0.045 * k], 7, 0.85, 1), hide)); // muzzle
  parent.add(mesh(gem(0.022 * k, 1.2, 0.8, 1.4), M.dark(), x + 0.13 * k, y - 0.01 * k, 0)); // nose
  for (const s of [-1, 1]) {
    parent.add(mesh(horn([[x + 0.11 * k, y - 0.055 * k, s * 0.022 * k], [x + 0.12 * k, y - 0.09 * k, s * 0.02 * k]], 0.009 * k, 4), M.white())); // fangs
    parent.add(rot(mesh(box(0.05 * k, 0.014 * k, 0.03 * k), hide, x + 0.06 * k, y + 0.05 * k, s * 0.04 * k), s * 0.3, 0, -0.35)); // a scowling brow
    parent.add(spike(hide, [x - 0.02 * k, y + 0.07 * k, s * 0.06 * k], [-0.2, 1, s * 0.5], 0.022 * k, 0.05 * k, 4)); // ears
  }
  eyes(parent, eye, x + 0.075 * k, y + 0.03 * k, 0.042 * k, 0.014 * k);
}

function nemean(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, hide = C.lionGold(), mane = C.mane();
  catBody(root, hide, 1.1);
  fourBeastLegs(root, parts, 0.22, 0.09, 0.4, 0.38, 0.05, hide, C.talon(), 'paw', 0.26);
  catTail(root, hide, mane, -0.38);
  // its side's colours: a broad blanket over the back with gold trim and hanging tassels
  const team_ = colour(team);
  root.add(mesh(tube([[-0.22, 0.6, 0], [0.04, 0.58, 0]], [0.155, 0.155], 10, 0.3, 1), team_));
  for (const z of [-1, 1]) {
    root.add(mesh(box(0.26, 0.15, 0.012), team_, -0.09, 0.5, z * 0.155));
    root.add(mesh(box(0.26, 0.02, 0.014), M.gold(), -0.09, 0.425, z * 0.156));
    for (const x of [-0.18, -0.09, 0]) root.add(rot(mesh(spikeGeo(0.012, 0.045, 5), M.gold(), x, 0.42, z * 0.157), Math.PI, 0, 0));
  }
  // great spiky golden mane round a broad, scowling head
  spikyMane(root, mane, 0.3, 0.62, 0.15, 14, 0.16);
  root.add(rot(mesh(torus(0.11, 0.025, Math.PI * 2, 6, 16), team_, 0.3, 0.52, 0), 0, Math.PI / 2, 0.5)); // collar
  root.add(mesh(gem(0.025), M.gold(), 0.38, 0.47, 0)); // its medallion
  lionHead(root, hide, 0.38, 0.62, mat('#ffd040', { emissive: '#c08000', emissiveIntensity: 0.7 }), 1.15);
  return { root, parts, height: 0.88 };
}

function cerberus(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, fur = C.hound(), fire = C.fire(), bone = C.horn();
  // a lean, deep-chested hound with a ridge of bristling spines down its back
  root.add(mesh(tube([[-0.34, 0.5, 0], [-0.24, 0.5, 0], [-0.04, 0.45, 0], [0.16, 0.5, 0], [0.26, 0.58, 0]], [0.06, 0.12, 0.1, 0.15, 0.12], 9, 1.2), fur));
  fourBeastLegs(root, parts, 0.2, 0.09, 0.42, 0.4, 0.045, fur, C.talon(), 'paw', 0.24);
  spines(root, fur, [[0.2, 0.66, 0], [0.02, 0.6, 0], [-0.24, 0.62, 0]], 9, () => [-0.6, 1, 0], 0.025, 0.12, 0.02, 0.06, 0.15);
  root.add(mesh(tube([[-0.34, 0.52, 0], [-0.46, 0.6, 0], [-0.52, 0.72, 0]], [0.028, 0.02, 0.012], 6, 1), fur)); // tail
  for (const d of [[0, 1, 0], [-0.5, 0.8, 0.4], [-0.5, 0.8, -0.4]] as V3[]) root.add(spike(fire, [-0.52, 0.72, 0], d, 0.03, 0.1, 4)); // a flame at its tip
  // spiked collar in the side's colour
  root.add(rot(mesh(cyl(0.15, 0.15, 0.05, 14), colour(team), 0.25, 0.6, 0), 0, 0, -0.6));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    root.add(spike(M.steel(), [0.25 + c * 0.09, 0.6 + c * 0.12, s * 0.15], [c * 0.6 + 0.4, c * 0.8, s], 0.014, 0.06, 4));
  }
  // three heads on three necks: long snouts, flaming maws, swept-back spiked ears, a crest of spines
  for (let i = 0; i < 3; i++) {
    const z = (i - 1) * 0.13, head = group(0.27, 0.64, z);
    head.rotation.x = -(i - 1) * 0.25;
    head.add(mesh(tube([[-0.02, -0.04, 0], [0.04, 0.06, 0], [0.1, 0.13, 0]], [0.07, 0.06, 0.055], 7, 1.1), fur));
    head.add(mesh(tube([[0.07, 0.14, 0], [0.16, 0.12, 0], [0.24, 0.09, 0]], [0.06, 0.045, 0.03], 7, 0.9), fur)); // skull and snout
    head.add(rot(mesh(tube([[0.1, 0.09, 0], [0.21, 0.05, 0]], [0.035, 0.022], 6, 0.6, 1), fur), 0, 0, 0)); // lower jaw, open
    head.add(rot(mesh(box(0.09, 0.02, 0.04), fire, 0.17, 0.08, 0), 0, 0, -0.15)); // glowing maw
    for (const s of [-1, 1]) {
      head.add(mesh(gem(0.012), fire, 0.15, 0.16, s * 0.032));
      head.add(spike(fur, [0.06, 0.19, s * 0.035], [-0.7, 1, s * 0.3], 0.024, 0.11, 4)); // ears
      for (const x of [0.2, 0.17]) {
        head.add(mesh(horn([[x, 0.1, s * 0.02], [x + 0.005, 0.06, s * 0.02]], 0.007, 4), bone)); // fangs
        head.add(mesh(horn([[x - 0.02, 0.07, s * 0.015], [x - 0.015, 0.1, s * 0.015]], 0.006, 4), bone));
      }
    }
    spines(head, fur, [[0.04, 0.17, 0], [-0.04, 0.08, 0], [-0.06, -0.02, 0]], 4, () => [-1, 0.6, 0], 0.016, 0.07);
    parts[`head${i}`] = head;
    root.add(head);
  }
  return { root, parts, height: 0.88 };
}

function sphinx(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, body = C.sand(), wing = C.tawny();
  catBody(root, body);
  fourBeastLegs(root, parts, 0.2, 0.09, 0.38, 0.36, 0.045, body, C.talon(), 'paw', 0.24);
  catTail(root, body, M.hair(), -0.36);
  // eagle's wings folded along her back (they don't flap: she walks), long pointed feathers
  for (const s of [-1, 1]) {
    const w = group(0.12, 0.6, s * 0.1);
    w.rotation.set(-s * 0.45, 0, 0.12);
    for (let i = 0; i < 7; i++) {
      const g = plate([[0, -0.03], [0.2, -0.04], [0.42 - i * 0.02, 0], [0.2, 0.04], [0, 0.03]], 0.012);
      w.add(rot(mesh(g, i % 2 ? C.brownFeather() : wing, 0, i * 0.008, s * i * 0.022), 0, Math.PI - s * (0.05 + i * 0.05), -0.12 - i * 0.04));
    }
    root.add(w);
  }
  // a woman's head and breast with a pharaoh's striped headdress, a band in the side's colour
  root.add(scl(mesh(gem(0.12, 1, 1, 1, 1), body, 0.2, 0.56, 0), 1, 1.15, 0.95));
  root.add(mesh(cyl(0.04, 0.05, 0.08, 8), M.skin(), 0.25, 0.7, 0));
  root.add(scl(mesh(gem(0.068, 1, 1, 1, 1), M.skin(), 0.27, 0.79, 0), 1, 1.1, 0.95));
  const cloth = mat('#2a4a9a', { rough: 0.7 });
  root.add(mesh(tube([[0.22, 0.87, 0], [0.24, 0.8, 0], [0.22, 0.68, 0]], [0.08, 0.09, 0.11], 8, 0.5, 2), cloth)); // headdress
  for (const s of [-1, 1]) root.add(mesh(tube([[0.24, 0.8, s * 0.07], [0.27, 0.7, s * 0.08], [0.28, 0.62, s * 0.07]], [0.03, 0.035, 0.03], 5, 0.5, 2), M.gold()));
  root.add(mesh(cyl(0.075, 0.075, 0.025, 12), colour(team), 0.25, 0.85, 0));
  root.add(spike(M.gold(), [0.32, 0.86, 0], [0.5, 1, 0], 0.015, 0.07, 4)); // the cobra at her brow
  eyes(root, mat('#40c0ff', { emissive: '#2090ff', emissiveIntensity: 1.2 }), 0.33, 0.8, 0.025, 0.011);
  return { root, parts, height: 0.92 };
}

function chimera(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, lion = C.tawny(), goat = C.goat(), sc = C.scale(), horn_ = C.horn();
  catBody(root, lion, 1.1);
  fourBeastLegs(root, parts, 0.22, 0.09, 0.4, 0.38, 0.05, lion, C.talon(), 'paw', 0.26);
  root.add(mesh(cyl(0.14, 0.15, 0.05, 14), colour(team), 0.18, 0.56, 0)); // collar
  spines(root, sc, [[0.06, 0.64, 0], [-0.3, 0.6, 0]], 7, () => [-0.5, 1, 0], 0.024, 0.1, 0.018, 0.06); // scaled spines down the back
  // the lion's head at the front, a spiky mane and a fiery maw
  const head = group(0.28, 0.62, 0);
  spikyMane(head, C.mane(), -0.02, 0, 0.13, 12, 0.13);
  lionHead(head, lion, 0.06, 0, C.fire(), 1);
  head.add(rot(mesh(box(0.05, 0.02, 0.05), C.fire(), 0.17, -0.06, 0), 0, 0, -0.2));
  parts.head0 = head;
  root.add(head);
  // a goat's head rising from the middle of its back, with long ridged horns curling back
  const gh = group(0.0, 0.62, 0.05);
  gh.add(mesh(tube([[0, 0, 0], [0.03, 0.1, 0], [0.05, 0.17, 0]], [0.045, 0.035, 0.03], 6, 1), goat));
  gh.add(mesh(tube([[0.03, 0.2, 0], [0.09, 0.18, 0], [0.13, 0.14, 0]], [0.045, 0.035, 0.02], 6, 1.1), goat));
  gh.add(mesh(horn([[0.11, 0.13, 0], [0.11, 0.08, 0]], 0.012, 4), goat)); // beard
  for (const z of [-1, 1]) {
    gh.add(mesh(horn([[0.04, 0.24, z * 0.025], [-0.02, 0.32, z * 0.05], [-0.1, 0.3, z * 0.07], [-0.12, 0.22, z * 0.06]], 0.018, 5), horn_));
    gh.add(mesh(gem(0.009), mat('#ffd040', { emissive: '#c08000', emissiveIntensity: 0.6 }), 0.08, 0.21, z * 0.03));
  }
  parts.head1 = gh;
  root.add(gh);
  // a serpent for a tail, its fanged head reared and watching behind
  const tail = group(-0.36, 0.5, 0);
  tail.add(mesh(tube([[0, 0, 0], [-0.14, 0.04, 0], [-0.22, 0.16, 0], [-0.2, 0.28, 0]], [0.035, 0.03, 0.025, 0.022], 6, 1), sc));
  tail.add(mesh(tube([[-0.21, 0.29, 0], [-0.15, 0.32, 0], [-0.1, 0.31, 0]], [0.03, 0.03, 0.012], 6, 0.75), sc));
  spines(tail, horn_, [[-0.02, 0.03, 0], [-0.14, 0.07, 0], [-0.2, 0.2, 0]], 5, () => [-0.3, 1, 0], 0.012, 0.045);
  eyes(tail, mat('#ffd020', { emissive: '#c09000', emissiveIntensity: 0.8 }), -0.14, 0.33, 0.02, 0.008);
  tail.add(mesh(horn([[-0.11, 0.3, 0.01], [-0.1, 0.27, 0.01]], 0.005, 3), M.white()));
  parts.head2 = tail;
  root.add(tail);
  return { root, parts, height: 0.92 };
}

// ---------------------------------------------------------------- birds and winged things

function griffin(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, lion = C.tawny(), plume = C.feather(), brown = C.brownFeather();
  catBody(root, lion);
  // the front half is eagle: a feathered breast layered with pointed feathers, and taloned forelegs
  root.add(scl(mesh(gem(0.15, 1, 1, 1, 1), plume, 0.18, 0.54, 0), 1, 1.1, 0.88));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
    const a = ((i - 2.5) / 6) * 2.2;
    root.add(spike(plume, [0.24 - r * 0.04, 0.6 - r * 0.07, Math.sin(a) * 0.1], [0.3, -1, Math.sin(a) * 0.4], 0.03, 0.09, 3));
  }
  for (const [name, z] of [['legFL', 0.08], ['legFR', -0.08]] as const) beastLeg(root, parts, name, 0.2, 0.38, z, 0.36, 0.04, C.beak(), C.talon(), 'talon', false);
  for (const [name, z] of [['legBL', 0.08], ['legBR', -0.08]] as const) beastLeg(root, parts, name, -0.24, 0.4, z, 0.38, 0.045, lion, C.talon(), 'paw', true);
  catTail(root, lion, brown, -0.36);
  // eagle's head: white, golden hooked beak, fierce brow, team collar, swept crest of spiky feathers
  root.add(mesh(cyl(0.07, 0.09, 0.05, 10), colour(team), 0.26, 0.64, 0));
  root.add(scl(mesh(gem(0.09, 1, 1, 1, 1), plume, 0.32, 0.74, 0), 1.25, 1, 0.9));
  root.add(mesh(horn([[0.39, 0.76, 0], [0.47, 0.74, 0], [0.5, 0.68, 0], [0.48, 0.64, 0]], 0.04, 6), C.beak()));
  for (const s of [-1, 1]) {
    root.add(mesh(gem(0.014), M.dark(), 0.38, 0.77, s * 0.05));
    root.add(rot(mesh(box(0.06, 0.014, 0.03), plume, 0.38, 0.8, s * 0.045), s * 0.3, 0, -0.35)); // brow
  }
  spines(root, plume, [[0.32, 0.82, 0], [0.24, 0.78, 0], [0.18, 0.72, 0]], 6, () => [-1, 0.35, 0], 0.022, 0.11, 0.02, 0.08);
  for (const s of [-1, 1]) root.add(spike(plume, [0.27, 0.8, s * 0.04], [-1, 0.5, s * 0.4], 0.018, 0.11, 3)); // ear tufts
  featherWings(root, parts, 0.06, 0.62, 0.46, 0.22, brown, lion);
  return { root, parts, height: 0.85 };
}

function harpy(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, wing = C.harpyWing(), dark = mat('#2a1e2a', { rough: 0.9 }), hairM = mat('#3a2030', { rough: 0.9 });
  // a feathered bird's body, ragged feathers bristling down it
  root.add(mesh(tube([[0, 0.36, 0], [0, 0.42, 0], [0.01, 0.5, 0]], [0.06, 0.1, 0.075], 8, 0.85), wing));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r * 0.4;
    root.add(spike(r % 2 ? dark : wing, [Math.cos(a) * 0.07, 0.46 - r * 0.05, Math.sin(a) * 0.08], [Math.cos(a) * 0.6, -1, Math.sin(a) * 0.6], 0.025, 0.08, 3));
  }
  // a woman's torso, head and wild spiky hair
  root.add(mesh(tube([[0.01, 0.5, 0], [0.01, 0.56, 0], [0.02, 0.61, 0]], [0.05, 0.06, 0.035], 7, 0.7), M.skin()));
  root.add(mesh(box(0.08, 0.03, 0.12), colour(team), 0.01, 0.52, 0)); // band
  root.add(scl(mesh(gem(0.05, 1, 1, 1, 1), M.skin(), 0.025, 0.66, 0), 1, 1.1, 0.95));
  root.add(scl(mesh(gem(0.056, 1, 1, 1, 1), hairM, 0.005, 0.68, 0), 1, 0.95, 1.05));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 1.6 - 0.8;
    root.add(spike(hairM, [-0.01, 0.68 + Math.cos(a) * 0.03, Math.sin(a) * 0.04], [-1, Math.cos(a) * 0.9, Math.sin(a) * 1.2], 0.02, 0.1 + (i % 3) * 0.02, 3));
  }
  eyes(root, mat('#ff3020', { emissive: '#ff2000', emissiveIntensity: 1 }), 0.07, 0.67, 0.018, 0.01);
  for (const [name, s] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.36, s * 0.04);
    leg.add(mesh(tube([[0, 0, 0], [0.02, -0.08, 0], [-0.01, -0.17, 0]], [0.03, 0.018, 0.014], 5, 1, 2), C.talon()));
    claws(leg, C.talon(), [0, -0.17, 0], 0.035, 3, 0.6);
    parts[name] = leg;
    root.add(leg);
  }
  for (let i = 0; i < 5; i++) root.add(rot(mesh(plate([[0, -0.02], [0.14, -0.03], [0.2, 0], [0.14, 0.03], [0, 0.02]], 0.01), i % 2 ? dark : wing, -0.04, 0.38, 0), 0, Math.PI + (i - 2) * 0.22, 0.4)); // tail feathers
  featherWings(root, parts, 0, 0.58, 0.4, 0.16, wing, dark, 6);
  return { root, parts, height: 0.72 };
}

function phoenix(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, red = C.ember(), fire = C.flame(), gold = C.blaze();
  root.add(mesh(tube([[-0.14, 0.44, 0], [0, 0.45, 0], [0.12, 0.5, 0], [0.18, 0.57, 0]], [0.04, 0.09, 0.075, 0.05], 8, 1), red));
  root.add(scl(mesh(gem(0.075, 1, 1, 1, 1), fire, 0.08, 0.46, 0), 1, 1, 0.9)); // glowing breast
  root.add(mesh(cyl(0.06, 0.07, 0.03, 10), colour(team), 0.13, 0.53, 0)); // band
  root.add(scl(mesh(gem(0.055, 1, 1, 1, 1), red, 0.2, 0.6, 0), 1.2, 1, 0.9));
  root.add(mesh(horn([[0.24, 0.6, 0], [0.3, 0.59, 0], [0.32, 0.55, 0]], 0.022, 5), M.gold()));
  eyes(root, gold, 0.24, 0.62, 0.032, 0.01);
  // a crown of flame feathers sweeping back off the head
  for (let i = 0; i < 6; i++) root.add(spike(i % 2 ? fire : gold, [0.19 - i * 0.012, 0.64, (i % 3 - 1) * 0.015], [-1, 0.9 - i * 0.1, (i % 3 - 1) * 0.3], 0.018, 0.14 - i * 0.008, 3));
  // flame-tipped spikes flickering down its back
  spines(root, fire, [[0.08, 0.53, 0], [-0.12, 0.5, 0]], 5, () => [-0.8, 1, 0], 0.02, 0.08);
  // long streaming tail of flame: pointed plumes trailing behind
  const tail = group(-0.14, 0.44, 0);
  for (let i = 0; i < 7; i++) {
    const len = 0.42 - Math.abs(i - 3) * 0.06;
    tail.add(rot(mesh(plate([[0, -0.02], [len * 0.5, -0.04], [len, 0], [len * 0.5, 0.04], [0, 0.02]], 0.012), i % 2 ? gold : fire, 0, -0.01, (i - 3) * 0.02), 0, Math.PI + (i - 3) * 0.16, 0.2));
  }
  parts.tail = tail;
  root.add(tail);
  featherWings(root, parts, 0.04, 0.5, 0.5, 0.2, fire, gold);
  return { root, parts, height: 0.72 };
}

function dragon(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, sc = mat('#7a1e18', { rough: 0.5, metal: 0.2 }), belly = mat('#d8a050', { rough: 0.7 });
  const horn_ = C.horn(), fire = C.flame(), talon = C.talon();
  // a long armored body, a pale plated belly, a ridge of tall spines and rows of flank spikes
  root.add(mesh(tube([[-0.3, 0.46, 0], [-0.1, 0.45, 0], [0.1, 0.47, 0], [0.26, 0.52, 0]], [0.08, 0.13, 0.13, 0.08], 9, 0.85), sc));
  root.add(mesh(tube([[-0.22, 0.42, 0], [0.18, 0.42, 0]], [0.09, 0.08], 8, 0.6, 1), belly));
  spines(root, horn_, [[0.24, 0.57, 0], [0, 0.56, 0], [-0.28, 0.53, 0]], 10, () => [-0.5, 1, 0], 0.03, 0.15, 0.025, 0.1, 0.35);
  for (const s of [-1, 1]) spines(root, horn_, [[0.16, 0.5, s * 0.1], [-0.22, 0.48, s * 0.09]], 6, () => [-0.6, 0.6, s], 0.014, 0.06);
  root.add(mesh(cyl(0.085, 0.1, 0.04, 12), colour(team), 0.27, 0.53, 0)); // collar where the neck meets the body
  // a snaking spined neck, and a big horned head: heavy brows over burning eyes, a snarling maw full of fangs
  const head = group(0.26, 0.52, 0);
  head.add(mesh(tube([[0, 0, 0], [0.08, 0.08, 0], [0.14, 0.15, 0], [0.2, 0.18, 0]], [0.065, 0.055, 0.05, 0.05], 8, 1), sc));
  spines(head, horn_, [[0.03, 0.07, 0], [0.1, 0.17, 0], [0.18, 0.24, 0]], 5, () => [-0.8, 1, 0], 0.016, 0.07);
  head.add(mesh(tube([[0.2, 0.2, 0], [0.28, 0.2, 0], [0.37, 0.18, 0], [0.43, 0.17, 0]], [0.065, 0.06, 0.042, 0.03], 7, 0.75), sc)); // skull and snout
  head.add(rot(mesh(tube([[0.24, 0.15, 0], [0.33, 0.12, 0], [0.41, 0.1, 0]], [0.04, 0.03, 0.018], 6, 0.55), sc), 0, 0, 0)); // lower jaw, hanging open
  head.add(rot(mesh(box(0.11, 0.022, 0.06), fire, 0.33, 0.145, 0), 0, 0, -0.15)); // fire in the throat
  for (const z of [-0.035, -0.012, 0.012, 0.035]) {
    head.add(mesh(horn([[0.39 + Math.abs(z) * 0.3, 0.165, z], [0.4 + Math.abs(z) * 0.3, 0.13, z * 0.9]], 0.007, 4), C.white())); // upper fangs
    head.add(mesh(horn([[0.37, 0.115, z * 0.9], [0.375, 0.145, z * 0.85]], 0.006, 4), C.white())); // lower fangs
  }
  for (const z of [-1, 1]) {
    head.add(mesh(gem(0.016), mat('#ffe060', { emissive: '#ff8000', emissiveIntensity: 2 }), 0.33, 0.215, z * 0.042)); // eyes
    head.add(rot(mesh(box(0.08, 0.022, 0.03), sc, 0.33, 0.24, z * 0.045), z * 0.25, 0, -0.45)); // a scowling brow, low at the front
    head.add(mesh(horn([[0.26, 0.24, z * 0.04], [0.18, 0.3, z * 0.07], [0.08, 0.32, z * 0.1], [0.02, 0.29, z * 0.11]], 0.024, 5), horn_)); // swept-back horns
    head.add(mesh(horn([[0.24, 0.2, z * 0.055], [0.16, 0.22, z * 0.11], [0.1, 0.2, z * 0.15]], 0.014, 4), horn_));
    spines(head, horn_, [[0.32, 0.15, z * 0.04], [0.22, 0.16, z * 0.06]], 4, () => [-0.6, 0.2, z], 0.01, 0.05); // cheek spikes
    head.add(spike(horn_, [0.41, 0.2, z * 0.018], [0.4, 1, z * 0.2], 0.008, 0.04, 4)); // nose horns
  }
  head.scale.setScalar(1.3);
  parts.head0 = head;
  root.add(head);
  // a long spined tail ending in a spade of bone
  const tail = group(-0.3, 0.46, 0);
  tail.add(mesh(tube([[0, 0, 0], [-0.16, -0.02, 0], [-0.34, 0.02, 0], [-0.5, 0.1, 0]], [0.07, 0.045, 0.028, 0.015], 7, 0.85), sc));
  spines(tail, horn_, [[-0.02, 0.06, 0], [-0.18, 0.03, 0], [-0.44, 0.11, 0]], 7, () => [-0.6, 1, 0], 0.02, 0.08, 0.012, 0.04);
  tail.add(rot(mesh(plate([[0, 0], [-0.06, 0.05], [-0.14, 0], [-0.06, -0.05]], 0.02), horn_, -0.49, 0.1, 0), 0, 0, -0.3)); // the spade
  parts.tail = tail;
  root.add(tail);
  // clawed feet tucked up under the belly in flight (no hanging legs: they read as a slab from above)
  for (const [x, z] of [[0.14, 0.07], [0.14, -0.07], [-0.16, 0.08], [-0.16, -0.08]]) {
    root.add(mesh(tube([[x - 0.02, 0.4, z], [x + 0.02, 0.35, z * 1.1], [x + 0.06, 0.34, z * 1.1]], [0.04, 0.028, 0.022], 6, 1), sc));
    claws(root, talon, [x + 0.06, 0.34, z * 1.1], 0.035, 3, 0.5);
  }
  // great bat wings of red membrane on spars of bone, claws at the wrists and finger tips
  batWings(root, parts, 0.06, 0.56, 0.82, '#5a1812', sc, horn_, 0.08, 0);
  return { root, parts, height: 0.8 };
}

// ---------------------------------------------------------------- giants and men

/**
 * A muscled giant's frame: jointed legs, a V of a torso, arms (armL, armR) with big fists and a
 * thick neck; returns the head height. `foot` hooves (goat, bull) or bare feet.
 */
function brute(root: THREE.Object3D, parts: Parts, k: number, skin: Mat, cloth: Mat, hoof?: Mat): number {
  for (const [name, s] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.3 * k, s * 0.08 * k);
    leg.add(mesh(tube([[0, 0.03 * k, 0], [0.03 * k, -0.12 * k, 0], [0, -0.26 * k, 0]], [0.072 * k, 0.05 * k, 0.04 * k], 7, 1, 2), skin));
    if (hoof) leg.add(mesh(tube([[0.005 * k, -0.25 * k, 0], [0.01 * k, -0.3 * k, 0]], [0.038 * k, 0.05 * k], 7, 1, 1), hoof));
    else leg.add(scl(mesh(gem(0.045 * k, 1, 1, 1), skin, 0.03 * k, -0.28 * k, 0), 1.6, 0.55, 1));
    parts[name] = leg;
    root.add(leg);
  }
  root.add(mesh(tube([[0, 0.27 * k, 0], [0, 0.31 * k, 0], [0, 0.36 * k, 0]], [0.1 * k, 0.12 * k, 0.11 * k], 9, 0.85, 1), cloth)); // loincloth
  root.add(mesh(tube([[0, 0.33 * k, 0], [0.01 * k, 0.43 * k, 0], [0.02 * k, 0.55 * k, 0], [0.01 * k, 0.63 * k, 0], [0, 0.69 * k, 0]], [0.1 * k, 0.11 * k, 0.15 * k, 0.17 * k, 0.07 * k], 9, 0.68), skin));
  root.add(scl(mesh(gem(0.06 * k, 1, 1, 1), skin, 0.06 * k, 0.56 * k, 0), 0.6, 1, 1.9)); // pecs
  for (const [name, s] of [['armL', -1], ['armR', 1]] as const) {
    const arm = group(0, 0.62 * k, s * 0.2 * k);
    arm.add(mesh(gem(0.07 * k, 1, 1, 1), skin)); // shoulder
    arm.add(mesh(tube([[0, 0, 0], [0.01 * k, -0.14 * k, 0], [0.03 * k, -0.27 * k, 0]], [0.058 * k, 0.045 * k, 0.04 * k], 7, 1, 2), skin));
    arm.add(scl(mesh(gem(0.055 * k, 1, 1, 1), skin, 0.03 * k, -0.3 * k, 0), 1, 1.1, 0.9)); // fist
    parts[name] = arm;
    root.add(arm);
  }
  root.add(mesh(cyl(0.05 * k, 0.065 * k, 0.07 * k, 8), skin, 0, 0.7 * k, 0));
  return 0.74 * k;
}

/** A spiked pauldron on a brute's shoulder (inside its arm pivot so it swings with it). */
function pauldron(arm: THREE.Object3D, k: number, s: number, plateM: Mat, spikeM: Mat, n = 3): void {
  arm.add(scl(mesh(cap(0.08 * k, 7), plateM, 0, 0.015 * k, 0), 1.1, 0.9, 1.1));
  for (let i = 0; i < n; i++) {
    const a = ((i - (n - 1) / 2) / n) * 2;
    arm.add(spike(spikeM, [Math.sin(a) * 0.04 * k, 0.07 * k, s * 0.03 * k], [Math.sin(a) * 0.5, 1, s * 0.5], 0.018 * k, 0.09 * k, 4));
  }
}

function minotaur(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, hide = C.bull(), k = 1.1, horn_ = C.horn(), iron = M.iron();
  const top = brute(root, parts, k, hide, colour(team), M.dark());
  // shaggy hide bristling over the shoulders and down the spine, spiked iron on the shoulders and wrists
  spines(root, mat('#2e1a10', { rough: 0.95 }), [[-0.05 * k, 0.74 * k, 0], [-0.08 * k, 0.6 * k, 0], [-0.07 * k, 0.45 * k, 0]], 6, () => [-1, 0.5, 0], 0.025, 0.08, 0.018, 0.05);
  for (const [name, s] of [['armL', -1], ['armR', 1]] as const) {
    pauldron(parts[name], k, s, iron, M.steel());
    parts[name].add(mesh(cyl(0.05 * k, 0.05 * k, 0.06 * k, 8), iron, 0.025 * k, -0.22 * k, 0));
    for (const d of [[1, 0, 0], [0, 0, s], [-1, 0, 0]] as V3[]) parts[name].add(spike(M.steel(), [0.025 * k + d[0] * 0.05 * k, -0.22 * k, d[2] * 0.05 * k], d, 0.012 * k, 0.045 * k, 4));
  }
  // bull's head: broad skull, muzzle, nose ring, great curved horns, glowing eyes
  root.add(scl(mesh(gem(0.09, 1, 1, 1, 1), hide, 0.04, top + 0.07, 0), 1.1, 1, 1));
  root.add(mesh(tube([[0.08, top + 0.06, 0], [0.18, top + 0.01, 0]], [0.06, 0.05], 7, 0.9, 1), mat('#3a2216', { rough: 0.8 })));
  root.add(rot(mesh(torus(0.025, 0.006, Math.PI * 2, 6, 12), M.gold(), 0.19, top - 0.02, 0), 0, Math.PI / 2, 0));
  for (const z of [-1, 1]) {
    root.add(mesh(gem(0.014), mat('#ff5030', { emissive: '#c02000', emissiveIntensity: 0.8 }), 0.11, top + 0.1, z * 0.045));
    root.add(mesh(horn([[0.03, top + 0.13, z * 0.07], [0.04, top + 0.15, z * 0.17], [0.08, top + 0.22, z * 0.24], [0.14, top + 0.3, z * 0.22], [0.17, top + 0.33, z * 0.18]], 0.03, 6), horn_));
    root.add(spike(hide, [0.0, top + 0.1, z * 0.08], [0, 0.3, z], 0.02, 0.05, 4)); // ears
  }
  // great double axe gripped at the foot of its haft in the right fist: two crescent blades and a
  // spike at the far end. `axe` is the wrist: animateCreature turns it against the arm so the head
  // swings wide of the body (see minotaurChop)
  const blade = slab([[0, -0.08], [0.06, -0.1], [0.12, -0.12], [0.1, -0.04], [0.09, 0], [0.1, 0.04], [0.12, 0.12], [0.06, 0.1], [0, 0.08]], 0.02, 0.004);
  const head = 0.5;
  const axe = group(0.03 * k, -0.3 * k, 0,
    mesh(cyl(0.018, 0.02, 0.64, 6), M.darkWood(), 0, 0.25, 0),
    mesh(gem(0.026), iron, 0, -0.075, 0), // pommel
    rot(mesh(box(0.034, 0.09, 0.034), M.leather(), 0, 0.0, 0), 0, 0.4, 0), // grip wrap under the fist
    scl(mesh(blade, M.steel(), 0.015, head, 0), 1.15, 1.15, 1),
    rot(scl(mesh(blade, M.steel(), -0.015, head, 0), 1.15, 1.15, 1), 0, Math.PI, 0),
    mesh(spikeGeo(0.02, 0.1, 4), iron, 0, head + 0.06, 0),
    mesh(box(0.04, 0.1, 0.03), iron, 0, head, 0));
  parts.axe = axe;
  parts.armR.add(axe);
  minotaurChop(parts, 0, 0, false);
  return { root, parts, height: top + 0.3 };
}

const ease = (t: number): number => t * t * (3 - 2 * t);
/** how far through its swing the Minotaur's blow lands: halfway, like every slow melee swing (combat.ts) */
const MINOTAUR_LAND = 0.5;

/**
 * The Minotaur's chop, `p` 0..1 through the swing (0 at rest). Arm and wrist angles are about z, in
 * the arm's plane: arm 0 hangs straight down, pi points straight up; wrist 0 folds the haft back
 * along the arm, -pi holds it straight out past the fist. It hefts the axe high over its head with
 * the blades hanging down its back and leans back (to 45%), then whips it over and down in front as
 * it leans in, the haft snapping out in line with its arm as the blow lands (MINOTAUR_LAND), bites
 * into the ground and hauls the axe back up to the ready.
 */
function minotaurChop(P: Parts, p: number, walk: number, moving: boolean): number {
  // at the ready: arm a little forward, the axe slanting up in front of it
  const rest = [0.35 + (moving ? Math.sin(walk) * 0.18 : 0), -0.85];
  const keys: [number, number, number, number][] = [ // p, arm, wrist, lean
    [0, rest[0], rest[1], 0], [0.42, 3.05, -0.3, 0.12], [MINOTAUR_LAND, 1.35, -3.35, -0.1], [0.64, 1.2, -3.35, -0.12], [1, rest[0], rest[1], 0]];
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1][0]) i++;
  const [p0, a0, w0, l0] = keys[i], [p1, a1, w1, l1] = keys[i + 1];
  const u = Math.min(1, Math.max(0, (p - p0) / (p1 - p0)));
  // the heave up eases out, the chop accelerates into the blow, the rest ease in and out
  const k = i === 0 ? Math.sin(u * Math.PI / 2) : i === 1 ? u * u : ease(u);
  P.armR.rotation.set(-0.18, 0, lerp(a0, a1, k)); // splayed a little out from the horns
  P.axe.rotation.z = lerp(w0, w1, k);
  // the off arm swings up for balance as it heaves, and back as it chops
  P.armL.rotation.z = p > 0 ? (p < 0.42 ? lerp(0.2, 0.9, k) : p < 0.64 ? lerp(0.9, -0.4, Math.min(1, (p - 0.42) / 0.08)) : lerp(-0.4, 0.2, k)) : (moving ? Math.sin(walk) * 0.5 : 0.2);
  return lerp(l0, l1, k);
}

/**
 * The Cyclops: a hulking, hunched giant. Short bowed legs and big bare feet, a heavy gut, huge
 * shoulders and long arms that hang to its knees, a thick neck thrust forward and a low head with
 * one great eye under a craggy brow, a wide underbit jaw with tusks. It wears a wolf pelt over one
 * shoulder, a hide kilt held by a belt in its side's colour, leather wraps on its forearms, and
 * carries a boulder to throw.
 */
function cyclops(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, skin = mat('#b08a6a', { rough: 0.8 }), dark = mat('#8a6a50', { rough: 0.85 });
  const bone = C.horn(), fur = mat('#6a6460', { rough: 0.95 }), hide = mat('#7a5a3a', { rough: 0.9 }), wrap = M.leather();
  // legs: thick thighs, bowed knees, heavy calves, broad feet with stubby toes
  for (const [name, s] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.42, s * 0.13);
    leg.add(mesh(tube([[0, 0.04, 0], [0.05, -0.14, s * 0.02], [0.01, -0.28, s * 0.01], [0.02, -0.37, 0]], [0.1, 0.085, 0.068, 0.05], 8, 1, 2), skin));
    leg.add(scl(mesh(gem(0.05, 1, 1, 1), skin, 0.07, -0.15, s * 0.02), 0.8, 1, 1)); // kneecap
    leg.add(mesh(tube([[-0.02, -0.37, 0], [0.06, -0.4, 0], [0.13, -0.405, 0]], [0.055, 0.055, 0.045], 7, 0.55, 1), skin)); // foot
    for (let t = -1; t <= 1; t++) leg.add(scl(mesh(gem(0.018), dark, 0.145, -0.405, t * 0.025), 1.2, 0.8, 1)); // toes
    parts[name] = leg;
    root.add(leg);
  }
  // a hide kilt, ragged at the hem, belted in the side's colour
  root.add(mesh(tube([[0, 0.34, 0], [0, 0.42, 0], [0, 0.52, 0]], [0.2, 0.19, 0.17], 10, 0.85, 1), hide));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
    root.add(spike(hide, [c * 0.17, 0.36, d * 0.19], [c * 0.3, -1, d * 0.3], 0.04, 0.08 + (i % 3) * 0.02, 3));
  }
  root.add(mesh(tube([[0, 0.5, 0], [0, 0.54, 0]], [0.2, 0.2], 12, 0.85, 1), colour(team)));
  root.add(mesh(gem(0.035, 1, 1, 1), M.iron(), 0.17, 0.52, 0)); // buckle
  // the body: a heavy gut, a broad barrel chest, hunched shoulders thrust forward
  root.add(mesh(tube([[0, 0.48, 0], [0.04, 0.6, 0], [0.05, 0.72, 0], [0.02, 0.86, 0], [-0.01, 0.97, 0], [0.03, 1.03, 0]], [0.17, 0.2, 0.21, 0.23, 0.2, 0.09], 10, 0.78), skin));
  root.add(scl(mesh(gem(0.12, 1, 1, 1, 1), skin, 0.1, 0.64, 0), 0.8, 1, 1.35)); // gut
  for (const s of [-1, 1]) root.add(scl(mesh(gem(0.09, 1, 1, 1, 1), skin, 0.1, 0.86, s * 0.08), 0.6, 0.75, 1)); // pecs
  root.add(scl(mesh(gem(0.12, 1, 1, 1, 1), skin, -0.04, 0.98, 0), 0.9, 0.7, 2.2)); // hunched trapezius
  for (let i = 0; i < 3; i++) root.add(rot(mesh(box(0.008, 0.1, 0.008), mat('#d8a890', { rough: 0.8 }), 0.17 - i * 0.01, 0.76 + i * 0.03, -0.05 + i * 0.05), 0.4, 0, 0.1)); // old claw scars
  // a wolf pelt slung over its left shoulder and down across the chest, the head on the shoulder
  root.add(mesh(tube([[-0.06, 1.0, -0.22], [0.12, 0.86, -0.1], [0.17, 0.68, 0.06], [0.1, 0.54, 0.16]], [0.12, 0.11, 0.1, 0.08], 7, 0.35, 2), fur));
  for (let i = 0; i < 9; i++) {
    const u = i / 8, x = lerp(0.0, 0.14, u), y = lerp(0.98, 0.58, u), z = lerp(-0.2, 0.13, u);
    root.add(spike(fur, [x + 0.05, y, z + 0.06], [0.5, -0.4, 0.5], 0.03, 0.08, 3));
    root.add(spike(fur, [x + 0.05, y, z - 0.07], [0.5, -0.5, -0.5], 0.028, 0.07, 3));
  }
  root.add(scl(mesh(gem(0.075, 1, 1, 1, 1), fur, -0.02, 1.08, -0.25), 1.3, 0.85, 0.9)); // the wolf's head
  for (const dz of [-0.03, 0.03]) root.add(mesh(gem(0.01), mat('#e0c040', { emissive: '#806010', emissiveIntensity: 0.4 }), 0.07, 1.1, -0.25 + dz)); // its dead glass eyes
  root.add(mesh(tube([[0.03, 1.06, -0.25], [0.1, 1.04, -0.26]], [0.045, 0.022], 6, 0.8, 1), fur));
  root.add(mesh(horn([[0.1, 1.03, -0.26], [0.11, 1.0, -0.26]], 0.008, 3), bone));
  for (const dz of [-0.03, 0.03]) root.add(spike(fur, [-0.03, 1.11, -0.25 + dz], [-0.2, 1, dz * 8], 0.015, 0.05, 3));
  // a necklace of fangs
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 7) * 2.2;
    root.add(mesh(horn([[0.07 + Math.cos(a) * 0.06, 1.0, Math.sin(a) * 0.12], [0.1 + Math.cos(a) * 0.06, 0.95, Math.sin(a) * 0.12]], 0.012, 4), bone));
  }
  // long, heavy arms: big shoulders, thick forearms bound in leather, huge hands
  for (const [name, s] of [['armL', -1], ['armR', 1]] as const) {
    const arm = group(0, 0.94, s * 0.27);
    arm.add(scl(mesh(gem(0.1, 1, 1, 1, 1), skin), 1, 0.9, 1)); // shoulder
    arm.add(mesh(tube([[0, 0, 0], [-0.01, -0.18, s * 0.02], [0.02, -0.34, s * 0.01]], [0.085, 0.072, 0.06], 8, 1, 2), skin)); // upper arm
    arm.add(mesh(tube([[0.02, -0.34, s * 0.01], [0.05, -0.48, 0], [0.06, -0.6, 0]], [0.068, 0.066, 0.048], 8, 1, 2), skin)); // forearm
    arm.add(mesh(tube([[0.045, -0.44, 0], [0.06, -0.57, 0]], [0.072, 0.056], 8, 1, 1), wrap)); // leather wrap
    arm.add(scl(mesh(gem(0.065, 1, 1, 1, 1), skin, 0.07, -0.66, 0), 1, 1.1, 0.85)); // hand
    claws(arm, dark, [0.11, -0.66, 0], 0.045, 4, 0.45); // thick fingers
    parts[name] = arm;
    root.add(arm);
  }
  // the neck thrust forward, and a low, broad head
  root.add(mesh(tube([[0.0, 0.98, 0], [0.08, 1.06, 0]], [0.1, 0.085], 8, 1, 1), skin));
  const hx = 0.13, hy = 1.11;
  root.add(scl(mesh(gem(0.11, 1, 1, 1, 1), skin, hx, hy + 0.02, 0), 1, 1.05, 0.95)); // skull
  root.add(mesh(tube([[hx - 0.03, hy - 0.06, 0], [hx + 0.08, hy - 0.07, 0]], [0.095, 0.08], 9, 0.65, 1), skin)); // a wide underbit jaw
  root.add(mesh(box(0.012, 0.012, 0.11), mat('#3a1a14', { rough: 0.8 }), hx + 0.105, hy - 0.05, 0)); // mouth
  for (const s of [-1, 1]) {
    root.add(mesh(horn([[hx + 0.09, hy - 0.07, s * 0.045], [hx + 0.11, hy - 0.02, s * 0.05], [hx + 0.1, hy + 0.01, s * 0.055]], 0.016, 5), bone)); // tusks
    root.add(scl(mesh(gem(0.03, 1, 1, 1), skin, hx - 0.02, hy + 0.01, s * 0.105), 0.6, 1, 0.5)); // ears
  }
  // the one great eye, sunk deep under a craggy brow, and a broad flat nose below it
  root.add(scl(mesh(gem(0.055, 1, 1, 1, 1), mat('#4a2a20', { rough: 0.9 }), hx + 0.08, hy + 0.04, 0), 0.6, 0.9, 1.2)); // the socket
  root.add(scl(mesh(gem(0.045, 1, 1, 1, 1), C.eye(), hx + 0.09, hy + 0.04, 0), 0.8, 0.95, 1.1));
  root.add(mesh(gem(0.024, 1, 1, 1), C.iris(), hx + 0.125, hy + 0.04, 0));
  root.add(mesh(gem(0.011), M.dark(), hx + 0.143, hy + 0.04, 0));
  root.add(mesh(tube([[hx + 0.08, hy + 0.1, -0.09], [hx + 0.12, hy + 0.09, -0.04], [hx + 0.13, hy + 0.1, 0], [hx + 0.12, hy + 0.09, 0.04], [hx + 0.08, hy + 0.1, 0.09]], [0.025, 0.03, 0.034, 0.03, 0.025], 6, 1, 2), skin)); // brow
  root.add(mesh(tube([[hx + 0.12, hy, 0], [hx + 0.14, hy - 0.025, 0]], [0.02, 0.028], 6, 0.8, 1), skin)); // nose
  // bald and scarred, a tied-back knot of coarse hair at the back of the head
  root.add(scl(mesh(gem(0.035, 1, 1, 1), M.hair(), hx - 0.1, hy + 0.08, 0), 1, 1, 0.9));
  for (const d of [[-1, 0.5, 0], [-1, 0.1, 0.4], [-1, 0.1, -0.4], [-0.8, -0.4, 0]] as V3[]) root.add(spike(M.hair(), [hx - 0.12, hy + 0.08, 0], d, 0.022, 0.1, 4));
  root.add(rot(mesh(box(0.008, 0.07, 0.008), mat('#d8a890', { rough: 0.8 }), hx + 0.04, hy + 0.11, 0.05), 0.6, 0, 0)); // a scar over the crown
  // a boulder in the right hand, ready to throw
  const rock = mesh(gem(0.13, 1, 1, 1, 1), C.stone(), 0.07, -0.78, 0);
  rock.name = 'rock';
  parts.rock = rock;
  parts.armR.add(rock);
  parts.armR.rotation.z = 0.5;
  return { root, parts, height: 1.35 };
}

function satyr(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, fur = C.goat(), horn_ = C.horn();
  // shaggy goat legs bent backward, ending in cloven hooves
  for (const [name, s] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.32, s * 0.05);
    leg.add(mesh(tube([[0, 0.02, 0], [0.04, -0.1, 0], [-0.03, -0.2, 0], [-0.01, -0.29, 0]], [0.05, 0.04, 0.022, 0.022], 6, 1, 2), fur));
    leg.add(mesh(tube([[-0.005, -0.28, 0], [0, -0.32, 0]], [0.022, 0.03], 6, 1, 1), M.dark()));
    for (let i = 0; i < 4; i++) leg.add(spike(fur, [0.02, -0.04 - i * 0.04, s * 0.02], [-0.5, -0.6, s], 0.02, 0.06, 3)); // shaggy fur
    parts[name] = leg;
    root.add(leg);
  }
  root.add(scl(mesh(gem(0.07, 1, 1, 1, 1), fur, 0, 0.33, 0), 1, 0.8, 1.2));
  // a man's chest, a sash and a wreath of ivy
  root.add(mesh(tube([[0, 0.34, 0], [0.005, 0.42, 0], [0, 0.49, 0]], [0.06, 0.07, 0.04], 8, 0.7), M.skin()));
  root.add(rot(mesh(box(0.1, 0.035, 0.16), colour(team), 0, 0.42, 0), 0.6, 0, 0));
  root.add(scl(mesh(gem(0.052, 1, 1, 1, 1), M.skin(), 0.01, 0.55, 0), 1, 1.1, 0.95));
  root.add(mesh(horn([[0.04, 0.52, 0], [0.06, 0.47, 0], [0.05, 0.43, 0]], 0.02, 5), fur)); // pointed beard
  root.add(scl(mesh(gem(0.055, 1, 1, 1, 1), M.hair(), -0.005, 0.575, 0), 1, 0.75, 1.05));
  root.add(rot(mesh(torus(0.05, 0.012, Math.PI * 2, 6, 12), C.ivy(), 0, 0.59, 0), Math.PI / 2, 0, 0)); // wreath
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; root.add(spike(C.ivy(), [Math.cos(a) * 0.05, 0.59, Math.sin(a) * 0.05], [Math.cos(a), 0.5, Math.sin(a)], 0.012, 0.03, 3)); }
  for (const z of [-1, 1]) {
    root.add(mesh(horn([[0, 0.6, z * 0.03], [-0.03, 0.67, z * 0.05], [-0.09, 0.66, z * 0.07], [-0.09, 0.6, z * 0.08], [-0.05, 0.58, z * 0.08]], 0.017, 5), horn_)); // curled ram's horns
    root.add(spike(M.skin(), [-0.01, 0.57, z * 0.05], [-0.3, 0.4, z], 0.012, 0.04, 3)); // pointed ears
  }
  // a goat's eyes: whites, amber irises with a goat's sideways pupils, and heavy brows; a snub nose
  for (const z of [-1, 1]) {
    root.add(scl(mesh(gem(0.013, 1, 1, 1, 1), C.white(), 0.054, 0.562, z * 0.021), 0.55, 0.85, 1.15));
    root.add(scl(mesh(gem(0.0085, 1, 1, 1, 1), C.amber(), 0.0615, 0.562, z * 0.021), 0.5, 1, 1));
    root.add(mesh(box(0.003, 0.0035, 0.011), M.dark(), 0.0655, 0.562, z * 0.021)); // sideways pupil
    root.add(mesh(horn([[0.058, 0.571, z * 0.008], [0.06, 0.577, z * 0.022], [0.054, 0.576, z * 0.036]], 0.006, 4), M.hair())); // brow
  }
  root.add(scl(mesh(gem(0.012, 1, 1, 1, 1), M.skin(), 0.063, 0.545, 0), 1, 0.9, 1.1)); // nose
  // round shoulders so the arms grow out of the chest
  for (const z of [-1, 1]) root.add(mesh(gem(0.032, 1, 1, 1, 1), M.skin(), 0, 0.472, z * 0.066));
  // left arm: elbow out, hand holding the panpipes to his lips (bobs as he plays)
  const pipeArm = group(0, 0, 0);
  pipeArm.add(mesh(tube([[0, 0.472, -0.07], [0.03, 0.405, -0.105], [0.072, 0.5, -0.04]], [0.028, 0.022, 0.019], 7, 1, 3), M.skin()));
  pipeArm.add(scl(mesh(gem(0.02, 1, 1, 1, 1), M.skin(), 0.076, 0.505, -0.034), 1.1, 1, 0.8)); // hand
  for (let i = 0; i < 3; i++) pipeArm.add(mesh(tube([[0.074, 0.515, -0.03], [0.088, 0.512 - i * 0.012, -0.025], [0.09, 0.505 - i * 0.012, -0.015]], [0.006, 0.006, 0.005], 4, 1, 1), M.skin())); // fingers
  const pipes = group(0.078, 0.535, 0);
  for (let i = 0; i < 5; i++) { const len = 0.1 - i * 0.012; pipes.add(mesh(cyl(0.008, 0.008, len, 6), C.reed(), 0, -len / 2, (i - 2) * 0.016 - 0.008)); }
  pipes.add(mesh(box(0.02, 0.012, 0.085), M.leather(), 0, -0.022, -0.008)); // binding
  pipeArm.add(pipes);
  parts.armL = pipeArm;
  parts.gun = pipes;
  root.add(pipeArm);
  // right arm: a thyrsus, the fennel staff tipped with a pine cone and wound with ivy, his club in a fight
  const staffArm = group(0, 0.472, 0.07);
  staffArm.add(mesh(tube([[0, 0, 0], [0.012, -0.08, 0.035], [0.075, -0.1, 0.03]], [0.028, 0.022, 0.019], 7, 1, 3), M.skin()));
  staffArm.add(scl(mesh(gem(0.021, 1, 1, 1, 1), M.skin(), 0.085, -0.1, 0.03), 1, 1.1, 0.95)); // fist
  const staff = group(0.088, -0.1, 0.03);
  staff.add(mesh(cyl(0.008, 0.01, 0.46, 6), C.reed(), 0, 0.05, 0));
  staff.add(scl(mesh(gem(0.026, 1, 1, 1, 1), C.cone(), 0, 0.3, 0), 1, 1.5, 1)); // pine cone
  for (let i = 0; i < 6; i++) staff.add(spike(C.cone(), [0, 0.28 + (i % 3) * 0.018, 0], [Math.cos(i * 2.1), 0.6, Math.sin(i * 2.1)], 0.008, 0.02, 3)); // its scales
  for (let i = 0; i < 6; i++) { const a = i * 1.9, y = 0.25 - i * 0.045; staff.add(spike(C.ivy(), [Math.cos(a) * 0.01, y, Math.sin(a) * 0.01], [Math.cos(a), 0.3, Math.sin(a)], 0.009, 0.025, 3)); } // ivy leaves
  staff.add(rot(mesh(torus(0.012, 0.004, Math.PI * 2, 4, 8), colour(team), 0, 0.22, 0), Math.PI / 2, 0, 0)); // ribbon
  staffArm.add(staff);
  parts.armR = staffArm;
  root.add(staffArm);
  return { root, parts, height: 0.68 };
}

// ---------------------------------------------------------------- serpents

/**
 * A serpent's body through these points, tapering from r0 to r1, its belly pale and a ridge of
 * spines down its back (`spineM`). Returns the group it built.
 */
function serpent(pts: V3[], r0: number, r1: number, sc: Mat, belly: Mat, spineM?: Mat, spineLen = 0): THREE.Group {
  const g = new THREE.Group(), n = pts.length - 1, radii = pts.map((_, i) => lerp(r0, r1, i / n));
  g.add(mesh(tube(pts, radii, 8, 0.85), sc));
  g.add(mesh(tube(pts.map(([x, y, z]) => [x, y - r0 * 0.28, z] as V3), radii.map((r) => r * 0.82), 7, 0.6), belly)); // belly scales
  if (spineM && spineLen) spines(g, spineM, pts.map(([x, y, z], i) => [x, y + radii[i] * 0.75, z] as V3), n * 2, () => [-0.5, 1, 0], r0 * 0.35, spineLen, r1 * 0.5, spineLen * 0.4);
  return g;
}

/** A serpent's head at the end of a neck: a flat wedge, an open jaw with fangs, golden eyes, horns curving back. */
function serpentHead(parent: THREE.Object3D, at: V3, k: number, sc: Mat, belly: Mat, eye: Mat, hornM: Mat): void {
  const [x, y, z] = at;
  parent.add(mesh(tube([[x - 0.02 * k, y, z], [x + 0.05 * k, y + 0.005 * k, z], [x + 0.12 * k, y - 0.01 * k, z]], [0.045 * k, 0.045 * k, 0.022 * k], 7, 0.6, 2), sc));
  parent.add(mesh(tube([[x, y - 0.03 * k, z], [x + 0.1 * k, y - 0.05 * k, z]], [0.03 * k, 0.014 * k], 6, 0.5, 1), belly)); // lower jaw
  parent.add(mesh(box(0.06 * k, 0.01 * k, 0.04 * k), mat('#a02020', { rough: 0.6 }), x + 0.06 * k, y - 0.025 * k, z)); // mouth
  for (const s of [-1, 1]) {
    parent.add(mesh(gem(0.012 * k), eye, x + 0.05 * k, y + 0.022 * k, z + s * 0.03 * k));
    parent.add(mesh(horn([[x + 0.09 * k, y - 0.012 * k, z + s * 0.015 * k], [x + 0.095 * k, y - 0.045 * k, z + s * 0.014 * k]], 0.006 * k, 3), M.white())); // fangs
    parent.add(mesh(horn([[x + 0.03 * k, y + 0.025 * k, z + s * 0.025 * k], [x - 0.04 * k, y + 0.05 * k, z + s * 0.04 * k], [x - 0.1 * k, y + 0.04 * k, z + s * 0.05 * k]], 0.012 * k, 4), hornM)); // horns
  }
  spines(parent, hornM, [[x + 0.02 * k, y + 0.03 * k, z], [x - 0.05 * k, y + 0.02 * k, z]], 3, () => [-1, 0.8, 0], 0.01 * k, 0.05 * k);
}

function hydra(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, sc = C.scale(), belly = C.belly(), dark = mat('#2e5a2a', { rough: 0.55, metal: 0.15 });
  const eye = mat('#ffd020', { emissive: '#c09000', emissiveIntensity: 0.8 }), horn_ = C.horn();
  // a great serpent's body lying on the ground: a thick chest where the necks rise, and a long
  // spined tail snaking away behind
  root.add(mesh(tube([[-0.24, 0.13, 0], [-0.08, 0.17, 0], [0.1, 0.18, 0], [0.2, 0.15, 0]], [0.13, 0.17, 0.16, 0.1], 9, 0.8), sc));
  root.add(mesh(tube([[-0.2, 0.08, 0], [0.16, 0.1, 0]], [0.12, 0.1], 8, 0.45, 1), belly));
  spines(root, dark, [[0.06, 0.32, 0], [-0.24, 0.26, 0]], 6, () => [-0.6, 1, 0], 0.03, 0.12, 0.025, 0.08);
  root.add(rot(mesh(torus(0.15, 0.025, Math.PI * 2, 6, 18), colour(team), 0.02, 0.2, 0), Math.PI / 2, 0, -0.25)); // band
  const tail = serpent([[-0.2, 0.13, 0], [-0.36, 0.09, 0.1], [-0.52, 0.07, 0.04], [-0.64, 0.05, -0.1], [-0.78, 0.04, -0.06], [-0.9, 0.035, 0.06]], 0.13, 0.015, sc, belly, dark, 0.08);
  parts.tail = tail;
  root.add(tail);
  // five long spined necks fanning out of its chest, each curving up to a horned, fanged head (the middle one biggest)
  const HEADS = 5;
  for (let i = 0; i < HEADS; i++) {
    const f = i - (HEADS - 1) / 2, neck = group(0.1, 0.22, f * 0.07);
    neck.rotation.x = -f * 0.32;
    neck.scale.setScalar(f === 0 ? 1.2 : 1 - Math.abs(f) * 0.06);
    neck.add(serpent([[0, 0, 0], [0.08, 0.16, 0], [0.06, 0.32, 0], [0.13, 0.46, 0], [0.2, 0.5, 0]], 0.06, 0.038, sc, belly, dark, 0.06));
    serpentHead(neck, [0.24, 0.5, 0], 1.15, sc, belly, eye, horn_);
    parts[`head${i}`] = neck;
    root.add(neck);
  }
  return { root, parts, height: 1.0 };
}

function medusa(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, sc = C.gorgon(), skin = C.gorgonSkin(), belly = C.belly(), dark = mat('#3e6a32', { rough: 0.55 });
  // from the waist down she is all serpent: a thick scaled body that bends to the ground and
  // trails out behind her in a long, swaying S with a fin of spines down it
  root.add(serpent([[0.03, 0.36, 0], [0.06, 0.2, 0.02], [0.02, 0.09, 0.05], [-0.1, 0.06, 0.07]], 0.075, 0.064, sc, belly));
  const tail = serpent([[-0.1, 0.06, 0.07], [-0.24, 0.05, 0.01], [-0.36, 0.04, -0.08], [-0.5, 0.035, -0.06], [-0.6, 0.03, 0.04], [-0.7, 0.025, 0.08], [-0.8, 0.02, 0.03]], 0.064, 0.008, sc, belly, dark, 0.05);
  parts.tail = tail;
  root.add(tail);
  // a woman's body above: slim waist, a chiton in the side's colour held by a gold belt, bare arms
  root.add(mesh(tube([[0.035, 0.36, 0], [0.04, 0.44, 0], [0.04, 0.52, 0], [0.04, 0.57, 0]], [0.06, 0.055, 0.075, 0.04], 8, 0.75), colour(team)));
  root.add(mesh(cyl(0.06, 0.062, 0.02, 12), M.gold(), 0.035, 0.42, 0)); // belt
  root.add(scl(mesh(gem(0.06, 1, 1, 1), skin, 0.04, 0.55, 0), 0.9, 0.6, 1.5)); // shoulders
  for (const s2 of [-1, 1]) root.add(spike(M.gold(), [0.04, 0.565, s2 * 0.07], [0, 1, s2 * 0.6], 0.014, 0.05, 4)); // spiked gold shoulder clasps
  for (const [name, s2] of [['armL', -1], ['armR', 1]] as const) {
    const arm = limb(0.04, 0.56, s2 * 0.085, 0.17, 0.032, skin);
    arm.add(mesh(cyl(0.022, 0.022, 0.015, 8), M.gold(), 0, -0.06, 0)); // armlet
    claws(arm, sc, [0.0, -0.17, 0], 0.03, 3, 0.4); // clawed fingers
    arm.rotation.x = s2 * 0.3;
    parts[name] = arm;
    root.add(arm);
  }
  root.add(mesh(cyl(0.025, 0.03, 0.04, 8), skin, 0.045, 0.6, 0)); // neck
  root.add(scl(mesh(gem(0.055, 1, 1, 1, 1), skin, 0.055, 0.66, 0), 1.05, 1.1, 0.95));
  eyes(root, C.gaze(), 0.103, 0.672, 0.02, 0.012); // the deadly eyes
  root.add(mesh(box(0.006, 0.006, 0.03), mat('#5a2030', { rough: 0.6 }), 0.106, 0.635, 0)); // a thin, cold mouth
  // a crown of living snakes: each one a tapering, S-curved body rising from her scalp, with a
  // flat wedge of a head, glowing eyes and a forked red tongue, all writhing (see animateCreature)
  const hair = group(0.05, 0.68, 0), tongue = mat('#d02020', { rough: 0.6 }), eye = C.gaze();
  const SNAKES = 11;
  for (let i = 0; i < SNAKES; i++) {
    const a = (i / SNAKES) * Math.PI * 2 + 0.3, snake = group(Math.cos(a) * 0.045, 0.01, Math.sin(a) * 0.045);
    snake.rotation.y = -a; // its local +x points away from her head
    const len = (i % 3 === 0 ? 1.15 : i % 3 === 1 ? 1 : 0.85) * 1.25;
    // an S-curve out and up, thinning toward the head
    const pts: V3[] = ([[0, 0, 0], [0.035, 0.02, 0.01], [0.065, 0.05, -0.01], [0.08, 0.085, 0.008], [0.075, 0.115, -0.004]] as V3[])
      .map(([x, y, z]) => [x * len, y * len, z * len]);
    snake.add(mesh(tube(pts, [0.017, 0.015, 0.012, 0.01, 0.011], 5, 1, 2), i % 2 ? sc : dark));
    // the head: a flattened wedge looking outward, eyes either side, tongue flicking out
    const [hx, hy, hz] = pts[pts.length - 1], head = group(hx, hy, hz);
    head.add(mesh(tube([[-0.005, 0, 0], [0.015, 0.002, 0], [0.034, -0.002, 0]], [0.014, 0.017, 0.007], 5, 0.6, 1), sc));
    for (const z of [-0.009, 0.009]) head.add(mesh(gem(0.0045), eye, 0.02, 0.006, z));
    for (const z of [-0.003, 0.003]) head.add(rot(mesh(box(0.016, 0.002, 0.002), tongue, 0.042, -0.003, z), 0, z * 60, 0));
    head.rotation.z = -0.25;
    snake.add(head);
    parts[`snake${i}`] = snake;
    hair.add(snake);
  }
  parts.hair = hair;
  root.add(hair);
  return { root, parts, height: 0.82 };
}

// ---------------------------------------------------------------- bees

/** Bee wings: thin and glassy, catching the light. One material, shared. */
let glassWing: THREE.MeshStandardMaterial | null = null;
const beeWing = (): THREE.MeshStandardMaterial =>
  (glassWing ??= new THREE.MeshStandardMaterial({ color: '#dfeefa', roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, flatShading: true }));
const BEE = {
  gold: () => mat('#e8a820', { rough: 0.6 }),
  black: () => mat('#1e1812', { rough: 0.7 }),
  fuzz: () => mat('#b07818', { rough: 0.95 }),
  eye: () => mat('#2a1a10', { rough: 0.15, metal: 0.3 }),
};

/** A bee's body along +x: bristling thorax, head with big eyes and feelers, and a striped abdomen tapering to a sting. `k` scales it. */
function beeBody(root: THREE.Object3D, parts: Parts, k: number, y: number, detail: boolean): void {
  const gold = BEE.gold(), black = BEE.black(), fuzz = BEE.fuzz();
  // the abdomen: rings of gold and black, swelling then tapering back to a long barbed sting
  const abdomen = group(0, 0, 0);
  const ring = (x0: number, x1: number, r0: number, r1: number, m: Mat) =>
    abdomen.add(mesh(loftX([[x0 * k, r0 * k * 0.92, r0 * k], [((x0 + x1) / 2) * k, ((r0 + r1) / 2 + 0.012) * k * 0.92, ((r0 + r1) / 2 + 0.012) * k], [x1 * k, r1 * k * 0.92, r1 * k]], 8), m, 0, y - 0.02 * k, 0));
  const R = [0.07, 0.13, 0.16, 0.165, 0.15, 0.12, 0.08, 0.035];
  for (let i = 0; i < R.length - 1; i++) {
    const x0 = -0.08 - i * 0.07, x1 = x0 - 0.07;
    ring(x1, x0, R[i + 1], R[i], i % 2 ? black : gold);
    // a fringe of short spikes round the back edge of each black band
    if (detail && i % 2) for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2 + 0.2;
      abdomen.add(spike(black, [x1 * k, y - 0.02 * k + Math.cos(a) * R[i + 1] * k * 0.9, Math.sin(a) * R[i + 1] * k], [-0.8, Math.cos(a), Math.sin(a)], 0.012 * k, 0.05 * k, 3));
    }
  }
  abdomen.add(mesh(horn([[-0.56 * k, y - 0.03 * k, 0], [-0.64 * k, y - 0.05 * k, 0], [-0.72 * k, y - 0.09 * k, 0]], 0.022 * k, 5), black)); // the sting
  if (detail) for (const s of [-1, 1]) abdomen.add(spike(black, [-0.64 * k, y - 0.05 * k, 0], [0.5, 0.2, s], 0.006 * k, 0.025 * k, 3)); // its barbs
  parts.tail = abdomen;
  root.add(abdomen);
  // thorax, a ball of fuzz bristling with hairs
  root.add(scl(mesh(gem(0.1 * k, 1, 1, 1, 1), fuzz, 0, y, 0), 1.2, 1, 1));
  if (detail) for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, b = (i % 3) * 0.6 - 0.3, d: V3 = [Math.cos(a) * 0.9, Math.sin(a) * 0.8 + 0.4, b + Math.sin(a * 2) * 0.3];
    const n = Math.hypot(...d);
    root.add(spike(fuzz, [d[0] / n * 0.1 * k, y + d[1] / n * 0.09 * k, d[2] / n * 0.1 * k], d, 0.02 * k, 0.05 * k, 3));
  }
  // head: round, with two great dark eyes, feelers and hooked mandibles
  root.add(scl(mesh(gem(0.07 * k, 1, 1, 1, 1), black, 0.13 * k, y + 0.01 * k, 0), 0.9, 1, 1.15));
  for (const z of [-1, 1]) {
    root.add(scl(mesh(gem(0.045 * k, 1, 1, 1, 1), BEE.eye(), 0.15 * k, y + 0.02 * k, z * 0.05 * k), 0.8, 1.25, 0.7));
    root.add(mesh(tube([[0.18 * k, y + 0.05 * k, z * 0.02 * k], [0.24 * k, y + 0.13 * k, z * 0.06 * k], [0.3 * k, y + 0.14 * k, z * 0.08 * k]], [0.007 * k, 0.006 * k, 0.009 * k], 4, 1, 2), black));
    root.add(mesh(horn([[0.19 * k, y - 0.03 * k, z * 0.025 * k], [0.24 * k, y - 0.06 * k, z * 0.015 * k], [0.24 * k, y - 0.09 * k, -z * 0.005 * k]], 0.012 * k, 4), black)); // mandibles
  }
  // six jointed, barbed legs folded under her in flight
  for (const x of [0.05, 0, -0.05]) for (const z of [-1, 1]) {
    const a: V3 = [x * k, y - 0.06 * k, z * 0.05 * k], b: V3 = [(x + 0.03) * k, y - 0.13 * k, z * 0.11 * k], c: V3 = [(x - 0.04) * k, y - 0.21 * k, z * 0.1 * k];
    root.add(mesh(tube([a, b, c], [0.012 * k, 0.01 * k, 0.005 * k], 4, 1, 1), black));
    if (detail) root.add(spike(black, b, [0.3, -0.3, z], 0.005 * k, 0.03 * k, 3));
  }
  // two pairs of glassy wings on the thorax, veined dark at the root
  for (const [name, s] of [['wingL', -1], ['wingR', 1]] as const) {
    const w = group(0, y + 0.08 * k, s * 0.04 * k);
    w.add(rot(mesh(gem(0.17 * k, 0.5, 0.05, 1), beeWing(), -0.07 * k, 0, s * 0.16 * k), 0, s * 0.45, 0)); // forewing
    w.add(rot(mesh(gem(0.11 * k, 0.5, 0.05, 1), beeWing(), -0.13 * k, -0.005 * k, s * 0.1 * k), 0, s * 1.0, 0)); // hindwing
    w.add(rod([0, 0, 0], [-0.08 * k, 0, s * 0.27 * k], 0.004 * k, black, 3));
    w.add(rod([-0.02 * k, 0, s * 0.03 * k], [-0.17 * k, 0, s * 0.22 * k], 0.003 * k, black, 3));
    parts[name] = w;
    root.add(w);
  }
}

/** The Bee Queen: a bee as big as a horse, crowned in gold, with her side's colour on a sash round her middle. */
function beeQueen(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 1.3, y = 0.5;
  beeBody(root, parts, k, y, true);
  root.add(rot(mesh(cyl(0.1 * k, 0.1 * k, 0.035 * k, 10), colour(team), -0.07 * k, y - 0.005 * k, 0), 0, 0, Math.PI / 2)); // sash where thorax meets abdomen
  // a golden crown on her head: a band with tall points and a red gem at the front
  const crown = group(0.12 * k, y + 0.085 * k, 0);
  crown.add(mesh(cyl(0.045 * k, 0.04 * k, 0.03 * k, 8), M.gold(), 0, 0, 0));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; crown.add(spike(M.gold(), [Math.cos(a) * 0.042 * k, 0.012 * k, Math.sin(a) * 0.042 * k], [Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], 0.012 * k, (i % 2 ? 0.05 : 0.08) * k, 4)); }
  crown.add(mesh(gem(0.012 * k), mat('#d02040', { rough: 0.2, metal: 0.3, emissive: '#600010', emissiveIntensity: 0.5 }), 0.046 * k, 0.005 * k, 0));
  crown.rotation.z = -0.2;
  root.add(crown);
  return { root, parts, height: 0.95 };
}

/** One of her Bees: small, quick, no colours. */
function bee(): Model {
  const root = new THREE.Group(), parts: Parts = {};
  beeBody(root, parts, 0.35, 0.3, false);
  return { root, parts, height: 0.4 };
}

/** The colours of the rainbow (same hues as the unicorns' rainbows, unicorns3d.ts), red on the outside, glowing a little so they read at any hour. */
export const RAINBOW = ['#ff4a4a', '#ff9a30', '#ffe040', '#50d860', '#40a0ff', '#9a60ff'].map((c) => mat(c, { rough: 0.5, emissive: c, emissiveIntensity: 0.45 }));

/** A unicorn: harmless scenery that wanders the meadows under its own rainbow (unicorns3d.ts). */
export function unicornModel(): Model {
  const root = new THREE.Group(), parts: Parts = {}, coat = C.white(), pink = mat('#ffb0d8', { rough: 0.6 });
  // a white horse with a rainbow mane, a rainbow tail and a spiral golden horn
  root.add(mesh(tube([[-0.36, 0.52, 0], [-0.24, 0.55, 0], [-0.02, 0.5, 0], [0.18, 0.53, 0], [0.3, 0.6, 0]], [0.06, 0.13, 0.125, 0.13, 0.095], 9, 1.18), coat));
  fourBeastLegs(root, parts, 0.2, 0.075, 0.46, 0.44, 0.04, coat, M.gold(), 'hoof', 0.24);
  horseHead(root, coat, coat, false);
  RAINBOW.forEach((m, i) => {
    const u = i / 5;
    root.add(spike(m, [0.38 - u * 0.15, 0.95 - u * 0.27, 0], [-1, 0.5, (i % 2 ? 1 : -1) * 0.4], 0.03, 0.1, 4)); // mane locks down the neck
    root.add(mesh(horn([[-0.36, 0.55, (i - 2.5) * 0.012], [-0.46, 0.52 - i * 0.012, (i - 2.5) * 0.025], [-0.5, 0.4 - i * 0.02, (i - 2.5) * 0.035]], 0.024, 5), m)); // tail
  });
  const horn_ = group(0.46, 0.97, 0);
  horn_.rotation.z = -0.75;
  horn_.add(mesh(spikeGeo(0.022, 0.2, 8), M.gold(), 0, 0, 0));
  for (let k = 0; k < 4; k++) horn_.add(rot(mesh(torus(0.017 - k * 0.0035, 0.004, Math.PI * 2, 4, 10), M.gold(), 0, 0.03 + k * 0.04, 0), Math.PI / 2 + 0.3, 0, 0));
  root.add(horn_);
  // a happy face: big shiny eyes, pink cheeks and a smile
  for (const z of [-0.05, 0.05]) {
    root.add(mesh(gem(0.018, 1, 1, 1, 1), M.dark(), 0.46, 0.9, z));
    root.add(mesh(gem(0.006), M.white(), 0.474, 0.907, z * 1.08));
    root.add(mesh(gem(0.014, 1, 1, 1, 1), pink, 0.53, 0.82, z * 0.85));
  }
  root.add(rot(mesh(torus(0.022, 0.004, Math.PI, 4, 8), M.dark(), 0.625, 0.715, 0), 0, Math.PI / 2, Math.PI)); // smile
  return { root, parts, height: 1.0 };
}

/** A creature's model, or null if the type isn't one. */
export function creatureModel(type: UnitType, team: number): Model | null {
  switch (type) {
    case 'centaur': return centaur(team);
    case 'pegasus': return pegasus(team);
    case 'griffin': return griffin(team);
    case 'harpy': return harpy(team);
    case 'minotaur': return minotaur(team);
    case 'cyclops': return cyclops(team);
    case 'hydra': return hydra(team);
    case 'cerberus': return cerberus(team);
    case 'medusa': return medusa(team);
    case 'nemean': return nemean(team);
    case 'sphinx': return sphinx(team);
    case 'satyr': return satyr(team);
    case 'chimera': return chimera(team);
    case 'phoenix': return phoenix(team);
    case 'dragon': return dragon(team);
    case 'beequeen': return beeQueen(team);
    case 'bee': return bee();
    default: return null;
  }
}

/**
 * Walk, flap, strike and kneel. `w` is the walk cycle in radians and `atk` 0..1 through a strike.
 * Runs after the shared unit animation, so it can override height for kneeling flyers.
 */
export function animateCreature(m: Model, e: Ent, w: number, atk: number): void {
  const P = m.parts, t = G.gameT + e.id;
  const gait = e.moving ? Math.sin(w * 1.3) * 0.7 : 0;
  for (const [k, s] of [['legFL', 1], ['legBR', 1], ['legFR', -1], ['legBL', -1]] as const) if (P[k]) P[k].rotation.z = gait * s;
  const strike = atk > 0 ? Math.sin(atk * Math.PI) : 0;
  let lean = 0;
  switch (e.type) {
    case 'minotaur': {
      const sw = WEAPON.axe.swing ?? 0.25;
      lean = minotaurChop(P, e.atkT > 0 ? 1 - Math.min(1, e.atkT / sw) : 0, w, e.moving);
      break;
    }
    case 'cyclops':
      P.armR.rotation.z = atk > 0 ? lerp(2.8, -0.4, atk) : 0.5;
      P.armL.rotation.z = e.moving ? Math.sin(w) * 0.4 : 0.1;
      if (P.rock) P.rock.visible = e.atkT <= 0;
      break;
    case 'hydra':
    case 'cerberus':
    case 'chimera':
      for (let i = 0; P[`head${i}`]; i++) P[`head${i}`].rotation.z = Math.sin(t * 2 + i * 2.1) * 0.12 - strike * (i % 2 ? 0.3 : 0.5);
      if (e.type === 'hydra' && P.tail) P.tail.rotation.y = Math.sin(t * 1.3) * 0.2;
      break;
    case 'medusa':
      if (P.tail) P.tail.rotation.y = Math.sin(t * 1.6) * 0.35;
      if (P.hair) P.hair.rotation.y = Math.sin(t * 3) * 0.15;
      // each snake writhes on its own rhythm, and they all rear up as she gazes
      for (let i = 0; P[`snake${i}`]; i++) {
        const sn = P[`snake${i}`];
        sn.rotation.x = Math.sin(t * 4.5 + i * 1.7) * 0.25;
        sn.rotation.z = Math.sin(t * 3.1 + i * 2.3) * 0.18 + strike * 0.5;
      }
      // she lifts her head and fixes her stare as she gazes
      m.root.position.y += strike * 0.04;
      if (P.armR) P.armR.rotation.z = strike * 1.4;
      break;
    case 'nemean':
    case 'sphinx':
      // a pounce: the forelegs reach out as the claws strike
      if (strike) for (const k of ['legFL', 'legFR']) if (P[k]) P[k].rotation.z = strike * 1.1;
      break;
    case 'satyr': {
      // he plays as he walks; the pipes bob, and he sways to his own tune. In a fight he draws the
      // thyrsus back over his shoulder and brings it down hard
      if (P.armL) P.armL.position.y = Math.sin(t * 6) * 0.006;
      if (P.armR) P.armR.rotation.z = atk > 0 ? (atk < 0.35 ? lerp(0, 0.9, atk / 0.35) : lerp(0.9, -1.3, Math.min(1, (atk - 0.35) / 0.25))) : e.moving ? Math.sin(w) * 0.3 : Math.sin(t * 3) * 0.08;
      m.root.rotation.x = Math.sin(t * 3) * 0.05;
      break;
    }
    case 'phoenix':
      if (P.tail) P.tail.rotation.y = Math.sin(t * 4) * 0.2;
      break;
    case 'dragon':
      // the tail sways slowly; the head rears back, then lunges as it breathes fire
      if (P.tail) P.tail.rotation.y = Math.sin(t * 1.5) * 0.3;
      if (P.head0) P.head0.rotation.z = Math.sin(t * 1.2) * 0.08 + (atk > 0 ? lerp(0.35, -0.45, atk) : 0);
      break;
    case 'beequeen':
    case 'bee':
      // the abdomen pumps, and curls under to sting
      if (P.tail) P.tail.rotation.z = Math.sin(t * 3) * 0.04 + strike * 0.35;
      m.root.position.y += Math.sin(t * 6) * 0.015;
      break;
    case 'centaur': {
      const rest = P.gun?.userData.rest as THREE.Vector3 | undefined;
      if (P.gun && rest) P.gun.position.x = rest.x - strike * 0.03;
      break;
    }
  }
  const alt = UNIT[e.type as UnitType].alt;
  if (P.wingL && P.wingR) {
    const buzz = e.type === 'bee' || e.type === 'beequeen';
    const flap = e.wild?.down ? -0.2 : buzz ? Math.sin(t * 40) * 0.5 : Math.sin(t * (e.moving ? 9 : 5)) * 0.55 + 0.15;
    P.wingL.rotation.x = flap;
    P.wingR.rotation.x = -flap;
  }
  if (P.legL && P.legR && !alt) { const s = e.moving ? Math.sin(w) * 0.5 : 0; P.legL.rotation.z = s; P.legR.rotation.z = -s; }
  // beaten down: it sinks to the ground and bows its head, waiting to be captured
  if (e.wild?.down) {
    m.root.position.y = alt ? 0.05 : -0.08;
    m.root.rotation.z = -0.25;
    for (const k of ['legFL', 'legFR', 'legBL', 'legBR']) if (P[k]) P[k].rotation.z = k.includes('F') ? 1.2 : -1.2;
  } else m.root.rotation.z = lean;
}
