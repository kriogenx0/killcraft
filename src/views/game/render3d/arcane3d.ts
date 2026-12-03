// Procedural models for the spellcasters and the cyborgs (data/unit.ts: `magic` and `cyborg`).
// Like every unit they face +x; sizes are in tiles before the shared unit scale. Spellcasters are
// built on the soldier's frame with a robe over the legs and a staff in the right hand; cyborgs are
// two-legged giants whose torso (the `turret` part) twists to aim. Named parts are animated by
// animateArcane below.
import * as THREE from 'three';
import { G, type Ent } from '../../../game/state.ts';
import type { UnitType } from '../../../data/unit.ts';
import { lerp } from '../../../util/math.ts';
import { along, group, limb, mesh, proportion, rod, rot, scl, type Mat, type Model, type Parts } from './model_kit.ts';
import { M, box, cone, cyl, dome, lathe, mat, octa, sph, teamMat, torus } from './materials.ts';
import { gem, loft, shoe, slab, turned } from './shapes.ts';
import { horse } from './models.ts';
import { FRAME } from './model_kit.ts';

const C = {
  ember: () => mat('#ffd080', { rough: 0.2, emissive: '#ff7a10', emissiveIntensity: 2.2 }),
  spark: () => mat('#e8f6ff', { rough: 0.2, emissive: '#60b8ff', emissiveIntensity: 2.4 }),
  star: () => mat('#fff6d0', { rough: 0.15, emissive: '#ffc040', emissiveIntensity: 2.6 }),
  rune: () => mat('#ffe0a0', { rough: 0.3, emissive: '#ffb030', emissiveIntensity: 1.8 }),
  robe: () => mat('#3a2a4a', { rough: 0.9, tex: 'canvas' }),
  coat: () => mat('#3c4450', { rough: 0.85, tex: 'canvas' }),
  ivory: () => mat('#ece4d0', { rough: 0.8, tex: 'canvas' }),
  beard: () => mat('#d8d4cc', { rough: 0.95 }),
  copper: () => mat('#b86a38', { rough: 0.35, metal: 0.85 }),
  lens: () => mat('#ffb040', { rough: 0.2, emissive: '#ff8a00', emissiveIntensity: 0.8 }),
  // the cyborgs: gunmetal plate, black joints, pale skin where the man still shows, a red machine eye
  plate: () => mat('#5a6068', { rough: 0.4, metal: 0.75, tex: 'metal' }),
  joint: () => mat('#1e2024', { rough: 0.5, metal: 0.6 }),
  piston: () => mat('#d8dce2', { rough: 0.2, metal: 0.9 }),
  flesh: () => mat('#c89a80', { rough: 0.75 }),
  eye: () => mat('#ff3020', { rough: 0.2, emissive: '#ff1000', emissiveIntensity: 2.5 }),
  cable: () => mat('#2a2a2e', { rough: 0.8 }),
  core: () => mat('#8af0ff', { rough: 0.2, emissive: '#20c0ff', emissiveIntensity: 2 }),
  // the elemental casters: sea and shell, poison gas, black sludge
  sea: () => mat('#1e4a6a', { rough: 0.85, tex: 'canvas' }),
  foam: () => mat('#d8f0ff', { rough: 0.6 }),
  water: () => mat('#9ad8ff', { rough: 0.1, emissive: '#2090ff', emissiveIntensity: 1.8 }),
  shell: () => mat('#f0d8c0', { rough: 0.5 }),
  rag: () => mat('#4a5038', { rough: 0.95, tex: 'canvas' }),
  gas: () => mat('#c8ff90', { rough: 0.2, emissive: '#60ff20', emissiveIntensity: 1.8 }),
  mask: () => mat('#3a3e34', { rough: 0.7 }),
  nag: () => mat('#4a4642', { rough: 0.85 }),
  oilskin: () => mat('#1c1a18', { rough: 0.35, metal: 0.2 }),
  tar: () => mat('#2a2018', { rough: 0.15, metal: 0.3, emissive: '#a06010', emissiveIntensity: 0.6 }),
};

// ---------------------------------------------------------------- spellcasters

interface CasterLook { robe: Mat; trim: Mat; skin?: Mat }

/**
 * A caster's body: arms that swing from the shoulders, legs hidden under a long robe that flares
 * to the ground, a head and a belt. Returns the model with `armL`, `armR`, `legL`, `legR`.
 */
function caster(look: CasterLook): Model {
  const root = new THREE.Group(), parts: Parts = {}, skin = look.skin ?? M.skin();
  for (const [name, side] of [['legL', -1], ['legR', 1]] as const) {
    const leg = limb(0, 0.21, side * 0.05, 0.19, 0.07, look.robe);
    leg.add(mesh(shoe(0.11, 0.07, 0.045, 0.042), M.leather(), 0, -0.222, 0));
    parts[name] = leg;
    root.add(leg);
  }
  // the robe: a flared skirt to the ankles, a body, a sash in the trim colour
  root.add(mesh(turned([[0, 0.03], [0.15, 0.03], [0.13, 0.1], [0.1, 0.2], [0.085, 0.28], [0, 0.29]], 10), look.robe, 0, 0, 0));
  root.add(mesh(turned([[0.148, 0.028], [0.156, 0.028], [0.153, 0.053], [0.145, 0.053]], 10), look.trim, 0, 0, 0)); // hem
  root.add(mesh(loft([[0.255, 0.115, 0.16], [0.33, 0.125, 0.17], [0.41, 0.13, 0.19], [0.44, 0.105, 0.17], [0.46, 0.06, 0.1]], 8, 2.6), look.robe));
  root.add(mesh(box(0.14, 0.035, 0.19), look.trim, 0, 0.27, 0)); // sash
  root.add(mesh(box(0.012, 0.16, 0.03), look.trim, 0.068, 0.36, 0)); // collar to waist
  root.add(mesh(cyl(0.028, 0.032, 0.04, 8), skin, 0, 0.455, 0)); // neck
  root.add(mesh(loft([[0.455, 0.05, 0.05, 0.012], [0.475, 0.094, 0.084, 0.008], [0.5, 0.116, 0.108], [0.528, 0.116, 0.11, -0.004], [0.55, 0.09, 0.09, -0.006], [0.561, 0.04, 0.04, -0.006]], 8), skin));
  root.add(mesh(slab([[0, 0.012], [0.018, -0.01], [0, -0.014]], 0.018), skin, 0.055, 0.505, 0)); // nose
  for (const z of [-0.022, 0.022]) root.add(mesh(box(0.008, 0.01, 0.012), M.dark(), 0.056, 0.51, z));
  for (const [name, side] of [['armL', -1], ['armR', 1]] as const) {
    const arm = limb(0, 0.42, side * 0.115, 0.17, 0.06, look.robe);
    arm.add(mesh(loft([[-0.18, 0.09, 0.09], [-0.12, 0.07, 0.07]], 7), look.trim)); // wide cuff
    arm.add(mesh(gem(0.03, 1, 1.15, 0.9), skin, 0, -0.19, 0));
    parts[name] = arm;
    root.add(arm);
    arm.add(mesh(gem(0.045, 1, 0.8, 1), look.robe, 0, 0.004, 0)); // shoulder
  }
  return { root, parts, height: 0.66 };
}

/** A staff in the right hand, held upright whatever the arm does (see animateArcane), with a head on top. */
function staff(m: Model, len: number, wood: Mat, head: THREE.Object3D): void {
  const s = group(0, -0.19, 0.02, mesh(cyl(0.012, 0.014, len, 6), wood, 0, len * 0.35, 0));
  head.position.y += len * 0.85;
  s.add(head);
  m.parts.staff = s;
  m.parts.orb = head;
  m.parts.armR.add(s);
}

/** Medieval: a hooded mage in the side's colour, with a fire-orb staff and a satchel of scrolls. */
function mage(team: number): Model {
  const m = caster({ robe: teamMat(team, 'd'), trim: M.gold() });
  const R = m.root;
  // wide-brimmed pointed hat, bent at the tip
  R.add(mesh(cyl(0.12, 0.12, 0.012, 16), M.dark(), 0, 0.545, 0));
  R.add(mesh(cone(0.065, 0.14, 12), M.dark(), -0.005, 0.62, 0));
  R.add(rot(mesh(cone(0.03, 0.08, 8), M.dark(), -0.03, 0.71, 0), 0, 0, 0.6));
  R.add(mesh(cyl(0.068, 0.068, 0.02, 12), teamMat(team), 0, 0.56, 0)); // hatband
  R.add(mesh(box(0.06, 0.09, 0.11), M.leather(), -0.09, 0.33, 0.05)); // satchel
  for (const z of [0.02, 0.06]) R.add(mesh(cyl(0.012, 0.012, 0.07, 6), M.cloth(), -0.09, 0.4, z)); // scrolls
  const orb = group(0, 0, 0,
    mesh(sph(0.04, 12, 8), C.ember(), 0, 0.03, 0),
    ...[0, 1, 2].map((i) => rot(mesh(cone(0.012, 0.05, 4), M.darkWood(), Math.cos(i * 2.1) * 0.03, 0, Math.sin(i * 2.1) * 0.03), Math.sin(i * 2.1) * 0.4, 0, -Math.cos(i * 2.1) * 0.4)));
  staff(m, 0.5, M.darkWood(), orb);
  m.parts.armL.rotation.z = 0.25;
  return { ...m, height: 0.78 };
}

/** Modern: a bearded archmage in ivory and gold, a ring of runes turning around them, a star on the staff. */
function archmage(team: number): Model {
  const m = caster({ robe: C.ivory(), trim: M.gold() });
  const R = m.root;
  R.add(mesh(lathe([[0.1, 0.38], [0.125, 0.4], [0.11, 0.445], [0.0, 0.45]], 14), teamMat(team), 0, 0.0, 0)); // short mantle
  for (const z of [-0.06, 0.06]) R.add(mesh(box(0.012, 0.3, 0.035), teamMat(team), 0.07, 0.25, z)); // stole
  R.add(scl(mesh(sph(0.05, 10, 8), C.beard(), 0.04, 0.46, 0), 0.7, 1.4, 1)); // beard
  // tall hat with a gold band and a star on the front
  R.add(mesh(cone(0.07, 0.24, 12), teamMat(team, 'd'), 0, 0.66, 0));
  R.add(mesh(cyl(0.072, 0.075, 0.03, 12), M.gold(), 0, 0.555, 0));
  R.add(scl(mesh(octa(0.02), C.star(), 0.07, 0.6, 0), 0.5, 1, 1));
  // the rune ring: a band of gold and glowing glyphs that turns slowly around the waist
  const ring = group(0, 0.3, 0, rot(mesh(torus(0.24, 0.012, Math.PI * 2, 6, 32), C.rune(), 0, 0, 0), Math.PI / 2, 0, 0));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ring.add(rot(mesh(box(0.05, 0.05, 0.008), C.rune(), Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24), 0, -a + Math.PI / 2, Math.PI / 4)); }
  m.parts.ring = ring;
  R.add(ring);
  const star = group(0, 0, 0, scl(mesh(octa(0.05), C.star(), 0, 0.05, 0), 0.8, 1.3, 0.8), rot(mesh(torus(0.05, 0.006, Math.PI * 2, 6, 14), M.gold(), 0, 0.05, 0), Math.PI / 2, 0, 0));
  staff(m, 0.62, M.gold(), star);
  m.parts.armL.rotation.z = 0.3;
  return { ...m, height: 0.95 };
}

/**
 * Medieval: the Queen of sea and storm (Alex 2026-12-03: the Tide Caller and Storm Caller merged), in
 * a sea-blue gown with a foam collar, a gold crown set with shells and storm-blue gems,
 * long hair, and a trident with a ball of water crackling with lightning between its prongs.
 */
function tidecaller(team: number): Model {
  const m = caster({ robe: C.sea(), trim: teamMat(team) });
  const R = m.root;
  R.add(mesh(lathe([[0.1, 0.38], [0.13, 0.41], [0.11, 0.445], [0.0, 0.45]], 14), C.foam(), 0, 0.0, 0)); // foam collar
  // long hair down the back, under the crown
  R.add(scl(mesh(sph(0.065, 10, 8), M.hair(), -0.02, 0.51, 0), 1, 1, 1));
  R.add(mesh(slab([[-0.02, 0.53], [-0.07, 0.52], [-0.08, 0.36], [-0.03, 0.38]], 0.1, 0.01), M.hair()));
  // the crown: a gold band, points tipped with shells, storm-blue gems in front
  R.add(mesh(cyl(0.062, 0.06, 0.03, 14), M.gold(), 0, 0.565, 0));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    R.add(mesh(cone(0.012, 0.05, 4), M.gold(), Math.cos(a) * 0.058, 0.6, Math.sin(a) * 0.058));
    R.add(mesh(sph(0.009, 6, 4), i % 2 ? C.shell() : C.spark(), Math.cos(a) * 0.058, 0.628, Math.sin(a) * 0.058));
  }
  R.add(scl(mesh(octa(0.018), C.spark(), 0.062, 0.57, 0), 0.5, 1, 1));
  // trident: three gold prongs round a ball of water with a crackle of lightning inside
  const head = group(0, 0, 0,
    mesh(sph(0.04, 12, 8), C.water(), 0, 0.06, 0),
    scl(mesh(octa(0.03), C.spark(), 0, 0.06, 0), 0.5, 1.4, 0.5),
    mesh(cyl(0.05, 0.02, 0.02, 8), M.gold(), 0, 0.0, 0),
    mesh(cone(0.01, 0.13, 5), M.gold(), 0, 0.09, 0),
    ...[-1, 1].map((sd) => rot(mesh(cone(0.01, 0.11, 5), M.gold(), 0, 0.07, sd * 0.05), sd * 0.18, 0, 0)));
  staff(m, 0.56, M.gold(), head);
  m.parts.armL.rotation.z = 0.25;
  return { ...m, height: 0.82 };
}

/** Industrial: a plague witch in ragged greens and a gas mask, swinging a smoking censer of poison. */
function plaguewitch(team: number): Model {
  const m = caster({ robe: C.rag(), trim: teamMat(team, 'd') });
  const R = m.root;
  // hood and gas mask: round eyepieces and a filter can
  R.add(scl(mesh(sph(0.075, 12, 8), C.rag(), -0.01, 0.52, 0), 1, 1.1, 1));
  R.add(mesh(box(0.03, 0.05, 0.08), C.mask(), 0.055, 0.49, 0));
  for (const z of [-0.025, 0.025]) R.add(along(mesh(cyl(0.017, 0.017, 0.015, 8), C.gas(), 0.065, 0.515, z)));
  R.add(along(mesh(cyl(0.022, 0.022, 0.04, 8), M.darkSteel(), 0.085, 0.47, 0)));
  R.add(mesh(box(0.05, 0.12, 0.12), M.leather(), -0.09, 0.34, 0)); // pack of flasks
  for (const z of [-0.03, 0.03]) R.add(mesh(cyl(0.018, 0.018, 0.05, 8), C.gas(), -0.09, 0.42, z));
  const head = group(0, 0, 0,
    mesh(sph(0.04, 10, 8), C.gas(), 0, 0.0, 0),
    mesh(cyl(0.045, 0.03, 0.03, 8), M.brass(), 0, -0.03, 0),
    mesh(cone(0.03, 0.04, 8), M.brass(), 0, 0.04, 0));
  staff(m, 0.5, M.darkWood(), head);
  m.parts.armL.rotation.z = 0.2;
  return { ...m, height: 0.76 };
}

/** Modern: a sludge warlock in a black oilskin coat and respirator, with a dripping drum of tar for a staff head. */
function sludgewarlock(team: number): Model {
  const m = caster({ robe: C.oilskin(), trim: teamMat(team) });
  const R = m.root;
  R.add(mesh(box(0.14, 0.04, 0.2), M.hazard(), 0, 0.3, 0)); // hazard sash
  // wide-brimmed oilskin hat and respirator
  R.add(mesh(cyl(0.11, 0.115, 0.012, 16), C.oilskin(), 0, 0.55, 0));
  R.add(mesh(cyl(0.06, 0.066, 0.06, 12), C.oilskin(), 0, 0.58, 0));
  R.add(mesh(box(0.035, 0.04, 0.07), M.darkSteel(), 0.055, 0.48, 0));
  for (const z of [-0.035, 0.035]) R.add(along(mesh(cyl(0.016, 0.016, 0.02, 8), M.darkSteel(), 0.06, 0.47, z)));
  R.add(mesh(cyl(0.05, 0.05, 0.13, 10), M.hazard(), -0.1, 0.36, 0)); // a drum of sludge on the back
  const head = group(0, 0, 0,
    mesh(cyl(0.04, 0.04, 0.06, 10), M.darkSteel(), 0, 0.02, 0),
    scl(mesh(sph(0.042, 10, 8), C.tar(), 0, 0.06, 0), 1, 0.7, 1),
    mesh(cone(0.012, 0.05, 6), C.tar(), 0.03, -0.03, 0).rotateZ(Math.PI));
  staff(m, 0.56, M.darkSteel(), head);
  m.parts.armL.rotation.z = 0.3;
  return { ...m, height: 0.82 };
}

// ---------------------------------------------------------------- cyborgs

/**
 * A cyborg's legs and hips: two armoured legs on hip pivots (legL, legR), each with a knee group
 * (kneeL, kneeR) and a big splayed foot. `k` scales the whole frame; returns the hip height.
 */
function walkerLegs(root: THREE.Object3D, parts: Parts, k: number, plate: Mat, accent: Mat): number {
  const hip = 0.5 * k, thigh = 0.24 * k, shin = 0.26 * k;
  for (const [name, side] of [['L', -1], ['R', 1]] as const) {
    const leg = group(0, hip, side * 0.13 * k);
    leg.add(mesh(sph(0.06 * k, 10, 8), C.joint(), 0, 0, 0)); // hip ball
    leg.add(mesh(box(0.13 * k, thigh, 0.11 * k), plate, 0, -thigh / 2, 0));
    leg.add(mesh(box(0.012 * k, thigh * 0.8, 0.115 * k), accent, 0.066 * k, -thigh / 2, 0)); // stripe
    leg.add(rod([-0.05 * k, -0.02 * k, 0], [-0.05 * k, -thigh, 0], 0.015 * k, C.piston(), 6)); // hydraulic
    const knee = group(0, -thigh, 0);
    knee.add(mesh(sph(0.055 * k, 10, 8), C.joint(), 0, 0, 0));
    knee.add(mesh(box(0.08 * k, 0.07 * k, 0.1 * k), plate, 0.05 * k, 0.01 * k, 0)); // knee guard
    knee.add(mesh(box(0.1 * k, shin, 0.09 * k), plate, -0.01 * k, -shin / 2, 0));
    knee.add(mesh(box(0.22 * k, 0.05 * k, 0.15 * k), C.joint(), 0.03 * k, -shin, 0)); // foot
    knee.add(mesh(box(0.06 * k, 0.04 * k, 0.16 * k), plate, 0.12 * k, -shin + 0.005 * k, 0)); // toe
    knee.add(mesh(box(0.05 * k, 0.04 * k, 0.12 * k), plate, -0.08 * k, -shin + 0.005 * k, 0)); // heel
    leg.add(knee);
    parts[`leg${name}`] = leg;
    parts[`knee${name}`] = knee;
    root.add(leg);
  }
  root.add(mesh(box(0.2 * k, 0.12 * k, 0.32 * k), C.joint(), 0, hip + 0.02 * k, 0)); // pelvis
  root.add(mesh(box(0.22 * k, 0.05 * k, 0.34 * k), plate, 0, hip + 0.08 * k, 0));
  return hip + 0.08 * k;
}

/**
 * The upper body that twists to aim: an armoured chest, the man's own face behind a cracked visor
 * with one red machine eye, power core, shoulder plates, and the given arms. Returns the torso group.
 */
function cyborgTorso(team: number, k: number, y: number): THREE.Group {
  const plate = C.plate(), tm = teamMat(team, 'm', 0.5), td = teamMat(team, 'd', 0.5);
  const t = group(0, y, 0);
  t.add(mesh(box(0.26 * k, 0.1 * k, 0.3 * k), C.joint(), 0, 0.05 * k, 0)); // waist
  t.add(mesh(box(0.3 * k, 0.26 * k, 0.44 * k), plate, 0, 0.22 * k, 0)); // chest
  t.add(rot(mesh(box(0.12 * k, 0.2 * k, 0.4 * k), tm, 0.13 * k, 0.24 * k, 0), 0, 0, -0.25)); // breastplate
  t.add(mesh(cyl(0.05 * k, 0.05 * k, 0.03 * k, 12), C.core(), 0.19 * k, 0.24 * k, 0).rotateZ(Math.PI / 2)); // power core
  t.add(mesh(torus(0.055 * k, 0.01 * k, Math.PI * 2, 6, 14), C.joint(), 0.2 * k, 0.24 * k, 0).rotateY(Math.PI / 2));
  // backpack reactor with exhaust stacks
  t.add(mesh(box(0.14 * k, 0.22 * k, 0.3 * k), td, -0.2 * k, 0.26 * k, 0));
  for (const z of [-0.09, 0.09]) {
    t.add(mesh(cyl(0.03 * k, 0.035 * k, 0.16 * k, 8), C.joint(), -0.25 * k, 0.42 * k, z * k));
    t.add(mesh(cyl(0.022 * k, 0.022 * k, 0.005 * k, 8), M.ember(), -0.25 * k, 0.5 * k, z * k));
  }
  for (let i = 0; i < 3; i++) t.add(rod([-0.27 * k, 0.2 * k, (-0.1 + i * 0.1) * k], [-0.12 * k, 0.06 * k, (-0.12 + i * 0.12) * k], 0.01 * k, C.cable(), 4));
  // head: a human face half-covered by steel, one red machine eye
  t.add(mesh(cyl(0.04 * k, 0.05 * k, 0.05 * k, 8), C.joint(), 0.02 * k, 0.37 * k, 0)); // neck
  t.add(mesh(sph(0.075 * k, 12, 10), C.flesh(), 0.03 * k, 0.44 * k, 0));
  t.add(scl(mesh(sph(0.08 * k, 12, 10, ), plate, 0.02 * k, 0.455 * k, -0.012 * k), 1, 1, 0.9)); // steel skull plate
  t.add(mesh(box(0.03 * k, 0.03 * k, 0.05 * k), C.flesh(), 0.09 * k, 0.43 * k, 0.025 * k)); // the human side of the face
  t.add(mesh(box(0.01 * k, 0.01 * k, 0.015 * k), M.dark(), 0.105 * k, 0.45 * k, 0.03 * k)); // the human eye
  t.add(mesh(sph(0.02 * k, 8, 6), C.eye(), 0.095 * k, 0.45 * k, -0.03 * k)); // the machine eye
  t.add(mesh(box(0.06 * k, 0.02 * k, 0.09 * k), C.joint(), 0.08 * k, 0.4 * k, 0)); // jaw guard
  t.add(mesh(cyl(0.004 * k, 0.004 * k, 0.16 * k, 4), C.joint(), -0.03 * k, 0.56 * k, -0.06 * k)); // antenna
  t.add(mesh(sph(0.01 * k, 6, 4), M.redLamp(), -0.03 * k, 0.64 * k, -0.06 * k));
  // shoulder plates in the side's colour
  for (const s of [-1, 1]) {
    t.add(scl(mesh(sph(0.1 * k, 12, 8), tm, 0, 0.33 * k, s * 0.26 * k), 1.1, 0.7, 0.9));
    t.add(mesh(box(0.2 * k, 0.02 * k, 0.02 * k), M.hazard(), 0, 0.36 * k, s * 0.33 * k));
  }
  return t;
}

/** A big cyborg arm on a shoulder pivot, its weapon in place of a hand. */
function cyborgArm(k: number, side: number, plate: Mat): THREE.Group {
  const a = group(0, 0.3 * k, side * 0.29 * k);
  a.add(mesh(sph(0.065 * k, 10, 8), C.joint(), 0, 0, 0));
  a.add(mesh(box(0.11 * k, 0.2 * k, 0.1 * k), plate, 0, -0.1 * k, 0));
  a.add(rod([0.05 * k, -0.02 * k, 0], [0.05 * k, -0.18 * k, 0], 0.012 * k, C.piston(), 6));
  a.add(mesh(sph(0.05 * k, 10, 8), C.joint(), 0, -0.21 * k, 0)); // elbow
  return a;
}

/** Cyborg Juggernaut: a hulking walker with a six-barrel rotary cannon for a right arm and an ammo drum on its back. */
function juggernaut(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 1.05, plate = C.plate();
  const top = walkerLegs(root, parts, k, plate, teamMat(team));
  const torso = cyborgTorso(team, k, top);
  // right arm: the forearm runs forward from the elbow into the rotary cannon
  const armR = cyborgArm(k, 1, plate);
  armR.add(mesh(box(0.28 * k, 0.11 * k, 0.11 * k), plate, 0.12 * k, -0.22 * k, 0));
  armR.add(mesh(cyl(0.07 * k, 0.07 * k, 0.08 * k, 12), C.joint(), 0.29 * k, -0.22 * k, 0).rotateZ(Math.PI / 2));
  const spin = group(0.3 * k, -0.22 * k, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; spin.add(along(mesh(cyl(0.013 * k, 0.013 * k, 0.32 * k, 6), M.gun(), 0.18 * k, Math.cos(a) * 0.04 * k, Math.sin(a) * 0.04 * k))); }
  spin.add(along(mesh(cyl(0.055 * k, 0.055 * k, 0.03 * k, 12), M.gun(), 0.3 * k, 0, 0)));
  spin.add(along(mesh(cyl(0.055 * k, 0.055 * k, 0.03 * k, 12), M.gun(), 0.08 * k, 0, 0)));
  armR.add(spin);
  parts.spin = spin;
  // ammo feed from the drum on its back to the cannon
  torso.add(along(mesh(cyl(0.11 * k, 0.11 * k, 0.12 * k, 14), M.olive(), -0.2 * k, 0.12 * k, 0.2 * k)).rotateX(Math.PI / 2));
  torso.add(rod([-0.15 * k, 0.12 * k, 0.28 * k], [0.12 * k, 0.1 * k, 0.32 * k], 0.022 * k, M.brass(), 6));
  // left arm: a massive steel fist
  const armL = cyborgArm(k, -1, plate);
  armL.add(mesh(box(0.1 * k, 0.18 * k, 0.1 * k), plate, 0.02 * k, -0.32 * k, 0));
  armL.add(mesh(box(0.13 * k, 0.11 * k, 0.12 * k), C.joint(), 0.03 * k, -0.45 * k, 0));
  for (let i = 0; i < 3; i++) armL.add(mesh(box(0.03 * k, 0.03 * k, 0.03 * k), plate, 0.1 * k, -0.43 * k, (i - 1) * 0.035 * k));
  armL.rotation.z = 0.15;
  armR.rotation.z = 0.1; // upper arm hangs, the cannon juts forward from the elbow
  torso.add(armL, armR);
  parts.armL = armL;
  parts.armR = armR;
  parts.turret = torso;
  root.add(torso);
  return { root, parts, height: top + 0.62 * k };
}

/** Cyborg Colossus: the biggest walker, a rail cannon on each arm and a missile pod over one shoulder. */
function titan(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, k = 2.3, plate = C.plate();
  const top = walkerLegs(root, parts, k, plate, teamMat(team));
  const torso = cyborgTorso(team, k, top);
  // the rail cannons: long twin rails with copper coils, glowing at the breech; they recoil together
  const barrel = group(0, 0, 0);
  for (const s of [-1, 1]) {
    const arm = cyborgArm(k, s, plate);
    arm.rotation.z = 0.25;
    torso.add(arm);
    parts[s < 0 ? 'armL' : 'armR'] = arm;
    const z = s * 0.36 * k, y = 0.1 * k;
    barrel.add(mesh(box(0.22 * k, 0.12 * k, 0.12 * k), C.joint(), 0.2 * k, y, z)); // breech
    barrel.add(mesh(box(0.06 * k, 0.04 * k, 0.07 * k), C.core(), 0.08 * k, y + 0.07 * k, z));
    for (const dy of [-0.025, 0.025]) barrel.add(mesh(box(0.55 * k, 0.025 * k, 0.05 * k), M.darkSteel(), 0.55 * k, y + dy * k, z));
    for (let i = 0; i < 4; i++) barrel.add(along(mesh(cyl(0.05 * k, 0.05 * k, 0.03 * k, 10), C.copper(), (0.38 + i * 0.1) * k, y, z)));
    barrel.add(mesh(box(0.04 * k, 0.09 * k, 0.08 * k), M.darkSteel(), 0.82 * k, y, z)); // muzzle
  }
  torso.add(barrel);
  parts.barrel = barrel;
  // missile pod over the left shoulder
  torso.add(mesh(box(0.2 * k, 0.12 * k, 0.14 * k), teamMat(team, 'd', 0.5), -0.02 * k, 0.48 * k, -0.24 * k));
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) torso.add(along(mesh(cyl(0.016 * k, 0.016 * k, 0.01 * k, 8), M.redLamp(), 0.085 * k, (0.45 + r * 0.05) * k, (-0.28 + c * 0.04) * k)));
  // armoured collar around the head
  torso.add(mesh(dome(0.12 * k), plate, -0.02 * k, 0.38 * k, 0).rotateZ(0.5));
  parts.turret = torso;
  root.add(torso);
  return { root, parts, height: top + 0.7 * k };
}

/** A spellcaster's or cyborg's model, or null if the type is neither. */
/** The casters, built on caster() and given realistic proportions (model_kit.ts FRAME). */
const CASTERS = new Set<UnitType>(['mage', 'archmage', 'tidecaller', 'plaguewitch', 'sludgewarlock']);
export function arcaneModel(type: UnitType, team: number): Model | null {
  const m = arcaneBody(type, team);
  if (m && CASTERS.has(type)) m.height += proportion(m.root, [m.parts.legL, m.parts.legR], 0.455);
  if (m && type === 'plaguewitch') return mounted(m, team);
  return m;
}

/** Where the rider's hips sit: on the saddle (models.ts horse). */
const SADDLE = 0.63;

/**
 * Puts a caster on horseback (Alex 2026-12-03: "I definitely want the plague witch to be on a horse"):
 * drops its legs and the skirt of its robe, sets the rest on a dark nag in a ragged drape, and gives
 * it legs astride and a robe falling over the horse's flanks. The horse's legs (legFL...) gallop like
 * the Knight's (entities3d.ts).
 */
function mounted(m: Model, team: number): Model {
  const root = new THREE.Group(), parts: Parts = { ...m.parts };
  delete parts.legL;
  delete parts.legR;
  horse(root, parts, C.rag(), teamMat(team, 'd'), false, C.nag());
  const rider = group(0, SADDLE - FRAME.hip - FRAME.lift, 0);
  const inv = new THREE.Matrix4(), bb = new THREE.Box3();
  m.root.updateMatrixWorld(true);
  inv.copy(m.root.matrixWorld).invert();
  for (const c of [...m.root.children]) {
    if (c === m.parts.legL || c === m.parts.legR) continue;
    bb.setFromObject(c).applyMatrix4(inv);
    if (bb.min.y < 0.06) continue; // the robe's skirt and hem: on horseback the drape below stands in for them
    rider.add(c);
  }
  root.add(rider);
  // legs astride in ragged hose, boots in the stirrups, and the robe hanging over both flanks
  for (const z of [-0.12, 0.12]) {
    root.add(rot(mesh(loft([[-0.075, 0.055, 0.05], [0.075, 0.065, 0.058]], 6), C.rag(), 0.01, 0.58, z), 0, 0, -0.4));
    root.add(mesh(loft([[-0.065, 0.045, 0.045], [0.065, 0.052, 0.05]], 6), C.rag(), 0.03, 0.47, z * 1.05));
    root.add(mesh(shoe(0.1, 0.06, 0.04, 0.05), M.leather(), 0.0, 0.36, z * 1.1));
    root.add(mesh(slab([[-0.1, 0.07], [0.08, 0.07], [0.06, -0.12], [0.0, -0.16], [-0.06, -0.11], [-0.12, -0.14]], 0.012, 0.004), C.rag(), -0.03, 0.6, z * 1.12));
  }
  return { root, parts, height: SADDLE + (m.height - FRAME.hip - FRAME.lift) };
}

/** Seawater, a little see-through, for the Queen's Wave. */
let seaWater: THREE.MeshStandardMaterial | null = null;
const waveWater = (): THREE.MeshStandardMaterial => (seaWater ??= new THREE.MeshStandardMaterial({ color: '#3a90d0', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.78, emissive: '#1060a0', emissiveIntensity: 0.4 }));

/**
 * The Queen's Wave: a curling wall of seawater as tall as a man, rolling forward (+x) with a foam
 * crest that curls over its front. `crest` rolls and `body` surges as it moves (animateArcane).
 */
function wave(): Model {
  const root = new THREE.Group(), parts: Parts = {}, water = waveWater(), foam = C.foam();
  const body = group(0, 0, 0);
  // the wall: three swells side by side, the middle one tallest, each a breaking wave leaning forward
  const PROFILE: [number, number][] = [[-0.3, 0], [0.22, 0], [0.18, 0.18], [0.08, 0.42], [-0.06, 0.55], [-0.2, 0.46], [-0.32, 0.2]];
  for (const [z, k, dx] of [[-0.17, 0.72, -0.06], [0, 1, 0], [0.17, 0.82, -0.03]] as const) {
    const swell = scl(mesh(slab(PROFILE, 0.2, 0.06), water, dx, 0, z - 0.1), 1, k, 1);
    body.add(swell);
    for (let i = 0; i < 3; i++) body.add(mesh(gem(0.04, 1.3, 0.6, 1), foam, dx + 0.02 - i * 0.04, 0.55 * k - 0.02 - i * 0.03, z - 0.06 + i * 0.06)); // foam on its lip
  }
  for (const z of [-0.2, -0.07, 0.07, 0.2]) body.add(mesh(gem(0.07, 1.4, 0.5, 1), foam, 0.2, 0.03, z)); // foam at its foot
  const crest = group(0.0, 0.5, 0);
  crest.add(mesh(slab([[-0.08, 0], [0.08, -0.02], [0.2, -0.08], [0.22, -0.16], [0.14, -0.1], [0.02, 0.06]], 0.16, 0.02), water, 0, 0, -0.08));
  for (let i = 0; i < 3; i++) crest.add(mesh(gem(0.045, 1.3, 0.6, 1), foam, 0.12 + i * 0.03, -0.02 - i * 0.04, -0.05 + i * 0.05));
  body.add(crest);
  // spray flung off the top
  for (let i = 0; i < 5; i++) body.add(mesh(sph(0.02, 6, 4), foam, 0.1 + (i % 2) * 0.05, 0.58 + (i % 3) * 0.04, -0.2 + i * 0.1));
  root.add(body);
  parts.body = body;
  parts.crest = crest;
  return { root, parts, height: 0.7 };
}

/** A Warlock's risen dead: bare bones, a skull with glowing eyes, a rusty blade and a broken shield. */
function skeleton(): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const bone = mat('#d8d0b8', { rough: 0.8 }), dark = M.dark(), glow = mat('#c8a0ff', { rough: 0.2, emissive: '#9a50ff', emissiveIntensity: 2.2 }), rust = mat('#7a5034', { rough: 0.6, metal: 0.5 });
  for (const [name, side] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.3, side * 0.05);
    leg.add(mesh(cyl(0.014, 0.012, 0.15, 5), bone, 0, -0.075, 0)); // thigh
    leg.add(mesh(gem(0.02, 1, 1, 1), bone, 0, -0.155, 0)); // knee
    leg.add(mesh(cyl(0.012, 0.01, 0.13, 5), bone, 0, -0.225, 0)); // shin
    leg.add(mesh(box(0.06, 0.015, 0.03), bone, 0.015, -0.29, 0)); // foot
    parts[name] = leg;
    root.add(leg);
  }
  root.add(mesh(loft([[0.3, 0.07, 0.12], [0.33, 0.05, 0.08]], 6), bone)); // pelvis
  root.add(mesh(cyl(0.012, 0.012, 0.16, 5), bone, -0.01, 0.4, 0)); // spine
  for (let i = 0; i < 4; i++) root.add(rot(mesh(torus(0.06 - i * 0.004, 0.008, Math.PI * 1.6, 4, 12), bone, 0, 0.4 + i * 0.03, 0), Math.PI / 2, 0, Math.PI * 0.2)); // ribs
  root.add(mesh(box(0.03, 0.02, 0.2), bone, -0.01, 0.51, 0)); // collarbones
  // skull, empty sockets, a jaw
  root.add(mesh(gem(0.055, 1, 1.05, 0.9), bone, 0.005, 0.585, 0));
  root.add(mesh(box(0.04, 0.02, 0.06), bone, 0.035, 0.545, 0));
  for (const z of [-0.02, 0.02]) {
    root.add(mesh(sph(0.014, 6, 4), dark, 0.045, 0.595, z));
    root.add(mesh(sph(0.008, 6, 4), glow, 0.052, 0.595, z));
  }
  for (const [name, side] of [['armL', -1], ['armR', 1]] as const) {
    const arm = group(0, 0.5, side * 0.1);
    arm.add(mesh(cyl(0.011, 0.01, 0.13, 5), bone, 0, -0.065, 0));
    arm.add(mesh(cyl(0.01, 0.009, 0.12, 5), bone, 0, -0.19, 0));
    arm.add(mesh(gem(0.016, 1, 1, 1), bone, 0, -0.255, 0)); // hand
    parts[name] = arm;
    root.add(arm);
  }
  // a notched, rusty blade in the right hand; a split round shield on the left arm
  parts.armR.add(rot(group(0, -0.26, 0, mesh(box(0.02, 0.2, 0.008), rust, 0, 0.1, 0), mesh(box(0.012, 0.012, 0.05), dark, 0, 0, 0)), 0, 0, -1.2));
  parts.armL.add(rot(mesh(cyl(0.07, 0.07, 0.012, 7), mat('#4a3a2a', { rough: 0.9 }), 0, -0.18, -0.02), Math.PI / 2, 0, 0));
  parts.armR.rotation.z = 0.3;
  return { root, parts, height: 0.66 };
}

function arcaneBody(type: UnitType, team: number): Model | null {
  switch (type) {
    case 'wave': return wave();
    case 'skeleton': return skeleton();
    case 'mage': return mage(team);
    case 'archmage': return archmage(team);
    case 'tidecaller': return tidecaller(team);
    case 'plaguewitch': return plaguewitch(team);
    case 'sludgewarlock': return sludgewarlock(team);
    case 'juggernaut': return juggernaut(team);
    case 'titan': return titan(team);
    default: return null;
  }
}

/**
 * Casting and striding. `w` is the walk cycle in radians and `atk` 0..1 through an attack. Runs
 * after the shared unit animation, so it overrides the legs and arms it sets.
 */
export function animateArcane(m: Model, e: Ent, w: number, atk: number): void {
  const P = m.parts, t = G.gameT + e.id * 0.7;
  if (P.staff) {
    // the staff swings up and thrusts forward to cast, then comes back down
    const cast = atk > 0 ? Math.sin(atk * Math.PI) : 0;
    const arm = e.moving ? 0.25 + Math.sin(w) * 0.25 : 0.45;
    P.armR.rotation.z = lerp(arm, 2.2, cast);
    P.staff.rotation.z = -P.armR.rotation.z + lerp(0.1, 1.1, cast); // held upright, tipped toward the foe as it casts
    if (P.orb) P.orb.scale.setScalar(1 + Math.sin(t * 5) * 0.12 + cast * 0.6);
    if (P.ring) { P.ring.rotation.y = t * 0.9; P.ring.position.y = (P.ring.userData.rest as THREE.Vector3 | undefined)?.y ?? 0.3; P.ring.position.y += Math.sin(t * 1.7) * 0.02; }
    return;
  }
  if (P.crest) {
    // the Wave surges and its crest curls over as it rolls on, and curls hard when it crashes on a foe
    const crash = atk > 0 ? Math.sin(atk * Math.PI) : 0;
    P.body.scale.set(1 + Math.sin(t * 6) * 0.05 + crash * 0.15, 1 + Math.sin(t * 4.3) * 0.06 - crash * 0.12, 1);
    P.crest.rotation.z = -0.2 - Math.sin(t * 3) * 0.15 - crash * 0.7;
    return;
  }
  if (e.type === 'skeleton') {
    // a jerky shamble; the blade chops down when it strikes
    P.armR.rotation.z = atk > 0 ? lerp(2.4, 0.2, atk) : 0.3 + Math.sin(w) * 0.3;
    P.armL.rotation.z = 0.5 - Math.sin(w) * 0.2;
    m.root.rotation.x = Math.sin(t * 7) * 0.04;
    return;
  }
  // cyborgs: a slow, heavy stride, knees bending on the forward swing; the body dips with each step
  if (P.kneeL && P.kneeR) {
    const g = w, s = e.moving ? Math.sin(g) * 0.45 : 0;
    P.legL.rotation.z = s;
    P.legR.rotation.z = -s;
    P.kneeL.rotation.z = e.moving ? -Math.max(0, Math.sin(g + 1.2)) * 0.6 : 0;
    P.kneeR.rotation.z = e.moving ? -Math.max(0, -Math.sin(g + 1.2)) * 0.6 : 0;
    m.root.position.y = e.moving ? -Math.abs(Math.cos(g)) * 0.03 : 0;
  }
  if (P.spin) P.spin.rotation.x = e.atkT > 0 ? t * 30 : t * 0.5; // the barrels whirl while it fires
}
