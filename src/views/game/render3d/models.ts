// Procedural 3D models for every unit, building and ore rock. Units face +x; buildings face +z
// (doors toward the default camera). Sizes are in tiles. Named parts are animated by entities3d.ts.
//
// Models are built from many small primitives for detail, then baked: inside each group, the meshes
// that never move on their own are merged into one mesh per material. Each type and team is built
// and baked once, and every entity gets a cheap clone that shares the merged buffers, so a detailed
// tank costs about a dozen draw calls no matter how many bolts it has.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNIT, type UnitType } from '../../../data/unit.ts';
import { isAetherBld, type AetherBld, type BldType } from '../../../data/building.ts';
import { aetherBuilding } from './aether3d.ts';
import { across, along, group, mesh, proportion, rod, rot, scl, type Mat, type Model, type Parts } from './model_kit.ts';
import { infirmary, medievalBuilding, smithy } from './medieval.ts';
import { bertha, missileTurret, pillbox, wallModel } from './defenses.ts';
import { oilRig, shipModel, shipyard } from './ships3d.ts';
import { airfield, balloon, biplane, carrier, drone, fighter, flak, helicopter, hornet, striker } from './aircraft.ts';
import { creatureModel } from './creatures3d.ts';
import { demonModel } from './demons3d.ts';
import { arcaneModel } from './arcane3d.ts';
import { giantModel } from './giant3d.ts';
import { chickenModel } from './chicken3d.ts';
import { mageTower } from './magetower3d.ts';
import { tube } from './beast_kit.ts';
import { XBOW } from './crossbow3d.ts';
import { GRENADE_GUN } from './grenadier3d.ts';
import { ball, cap, gem, loft, loftX, shoe, slab, taper, turned } from './shapes.ts';
import { addAll, emblem, emblemKey, flagEmblems, only } from './emblem3d.ts';
import { M, box, cone, cyl, dodeca, dome, lathe, mat, octa, prism, sph, teamMat, teamPaint, torus } from './materials.ts';

export type { Model } from './model_kit.ts';

// ---------------------------------------------------------------- baking

const templates = new Map<string, Model>();

/** Build a model once per key, bake it, and hand out clones that share its geometry. */
function cached(key: string, make: () => Model): Model {
  key += `|${emblemKey()}`; // built again under other emblems (data/emblem.ts)
  let t = templates.get(key);
  if (!t) {
    t = make();
    // every flag flies the side's emblem
    const [kind, , team] = key.split(/[:|]/);
    if (kind === 'b' || kind === 'u') flagEmblems(t.parts, Number(team));
    bake(t);
    templates.set(key, t);
  }
  const root = t.root.clone();
  const parts: Parts = {};
  for (const name of Object.keys(t.parts)) {
    const p = root.getObjectByName(name);
    if (p) parts[name] = p;
  }
  return { root, parts, height: t.height };
}

const ATTRS = ['position', 'normal', 'uv'];

/**
 * Baked geometry, by content: the same part of a model built for another team (or another model)
 * comes out the same, and sharing it lets them all be drawn together (instancer.ts).
 */
const bakedGeos = new Map<string, THREE.BufferGeometry>();
function shared(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let h = 2166136261;
  for (const a of ATTRS) {
    const arr = g.getAttribute(a)?.array as Float32Array | undefined;
    if (!arr) continue;
    const words = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 16777619);
  }
  const key = `${(h >>> 0).toString(36)}|${g.getAttribute('position').count}`;
  const had = bakedGeos.get(key);
  if (had && sameData(had, g)) { g.dispose(); return had; }
  if (!had) bakedGeos.set(key, g);
  return g;
}
function sameData(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  return ATTRS.every((n) => {
    const x = a.getAttribute(n)?.array, y = b.getAttribute(n)?.array;
    if (!x || !y) return x === y;
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  });
}

/** Merge the static meshes directly under each group into one mesh per material. */
function bake(m: Model): void {
  const keep = new Set<THREE.Object3D>();
  for (const [name, p] of Object.entries(m.parts)) { p.name = name; keep.add(p); }
  const groups: THREE.Object3D[] = [];
  m.root.traverse((o) => { if (!(o instanceof THREE.Mesh)) groups.push(o); });
  for (const g of groups) {
    const byMat = new Map<Mat, THREE.Mesh[]>();
    for (const c of g.children) {
      if (!(c instanceof THREE.Mesh) || keep.has(c) || c.children.length) continue;
      const list = byMat.get(c.material as Mat) ?? [];
      list.push(c);
      byMat.set(c.material as Mat, list);
    }
    for (const [material, list] of byMat) {
      if (list.length < 2) continue;
      const geos = list.map((me) => {
        me.updateMatrix();
        const src = me.geometry.index ? me.geometry.toNonIndexed() : me.geometry.clone();
        const out = new THREE.BufferGeometry();
        for (const a of ATTRS) {
          const attr = src.getAttribute(a);
          out.setAttribute(a, attr ?? new THREE.Float32BufferAttribute(new Float32Array(src.getAttribute('position').count * (a === 'uv' ? 2 : 3)), a === 'uv' ? 2 : 3));
        }
        return out.applyMatrix4(me.matrix);
      });
      const merged = mergeGeometries(geos);
      if (!merged) continue;
      g.remove(...list);
      g.add(mesh(shared(merged), material));
    }
  }
}

// ---------------------------------------------------------------- infantry

interface SoldierLook { torso: Mat; legs: Mat; arms: Mat; boots: Mat; hands?: Mat }

/** The soldier's torso, hips to neck: [height, depth (x), width (z)]. Chest out, waist in. */
const TORSO: [number, number, number][] = [
  [0.19, 0.11, 0.155], [0.235, 0.1, 0.148], [0.3, 0.124, 0.18], [0.37, 0.13, 0.2], [0.405, 0.112, 0.19], [0.428, 0.06, 0.1],
];
function torsoAt(y: number): [number, number] {
  for (let i = 1; i < TORSO.length; i++) {
    const [y1, x1, z1] = TORSO[i], [y0, x0, z0] = TORSO[i - 1];
    if (y <= y1 || i === TORSO.length - 1) {
      const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
      return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
    }
  }
  return [TORSO[0][1], TORSO[0][2]];
}
/** A layer worn over the torso from y0 to y1, `out` thick: vests, tabards, belts, sashes. */
function shell(y0: number, y1: number, out: number): THREE.BufferGeometry {
  const ys = [y0, ...TORSO.map(([y]) => y).filter((y) => y > y0 && y < y1), y1];
  return loft(ys.map((y) => { const [x, z] = torsoAt(y); return [+y.toFixed(4), +(x + out * 2).toFixed(4), +(z + out * 2).toFixed(4)]; }), 10, 2.2);
}
/** How far the front of the torso (or a layer `out` thick on it) stands at height y. */
const chest = (y: number, out = 0) => +(torsoAt(y)[0] / 2 + out).toFixed(4);
/** A skirt flaring from the waist down to y0. */
const skirt = (y0: number, y1: number, flare: number, out = 0.006) => {
  const [x, z] = torsoAt(y1);
  return loft([[y0, x + flare * 0.8, z + flare], [y1, x + out * 2, z + out * 2]], 10, 2.2);
};

/**
 * A soldier's leg hanging from the hip: [y, depth (x), width (z), x offset]. A full thigh narrowing
 * to the knee (a touch forward), the calf swelling out behind it, then a slim ankle into the boot.
 */
const LEG = loft([
  [-0.18, 0.046, 0.046, 0.002], [-0.15, 0.05, 0.05, -0.002], [-0.124, 0.066, 0.06, -0.007], [-0.097, 0.056, 0.052, 0.003],
  [-0.07, 0.068, 0.062, 0.002], [-0.032, 0.08, 0.072], [0, 0.078, 0.074],
], 12);

/** A soldier about 0.62 tall: legs and arms swing from hip and shoulder pivots. */
function soldier(look: SoldierLook): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const hands = look.hands ?? M.skin();
  for (const [name, side] of [['legL', -1], ['legR', 1]] as const) {
    const leg = group(0, 0.21, side * 0.05, mesh(LEG, look.legs));
    // a rounded boot: round heel and toe, oval shaft
    leg.add(mesh(shoe(0.116, 0.072, 0.05, 0.072), look.boots, 0, -0.222, 0));
    parts[name] = leg;
    root.add(leg);
  }
  root.add(mesh(loft(TORSO, 10, 2.2), look.torso));
  root.add(mesh(shell(0.222, 0.25, 0.006), M.leather())); // belt
  root.add(mesh(box(0.01, 0.024, 0.03), M.brass(), chest(0.236, 0.009), 0.236, 0)); // buckle
  root.add(mesh(loft([[0.41, 0.05, 0.05], [0.44, 0.045, 0.045]], 6), M.skin(), 0.004, 0, 0)); // neck
  root.add(mesh(loft([[0.425, 0.05, 0.05, 0.012], [0.445, 0.096, 0.086, 0.008], [0.47, 0.118, 0.11], [0.5, 0.118, 0.112, -0.004], [0.522, 0.092, 0.092, -0.006], [0.533, 0.04, 0.04, -0.006]], 8), M.skin()));
  root.add(mesh(slab([[0, 0.012], [0.018, -0.01], [0, -0.014]], 0.018), M.skin(), 0.056, 0.478, 0)); // nose
  for (const z of [-0.022, 0.022]) root.add(mesh(box(0.008, 0.01, 0.012), M.dark(), 0.057, 0.486, z)); // eyes
  for (const [name, side] of [['armL', -1], ['armR', 1]] as const) {
    const arm = group(0, 0.39, side * 0.118, mesh(taper(0.178, 0.056, 0.04, 8), look.arms));
    arm.add(mesh(gem(0.036, 1, 0.8, 1, 1), look.arms, 0, 0.002, 0)); // shoulder
    arm.add(mesh(gem(0.027, 1, 1.2, 0.85, 1), hands, 0, -0.19, 0));
    parts[name] = arm;
    root.add(arm);
  }
  return { root, parts, height: 0.62 };
}

/** A kite shield's outline, [z, y], point down. */
const KITE: [number, number][] = [[0, -0.2], [0.095, -0.03], [0.095, 0.1], [0.07, 0.125], [-0.07, 0.125], [-0.095, 0.1], [-0.095, -0.03]];

/** A heater shield's outline, [z, y]. */
const HEATER: [number, number][] = [[0, -0.12], [0.06, -0.06], [0.08, 0.02], [0.08, 0.1], [-0.08, 0.1], [-0.08, 0.02], [-0.06, -0.06]];

/** A rounded shoulder plate. */
const pauldron = () => turned([[0, 0], [0.062, 0], [0.058, 0.022], [0.04, 0.038], [0, 0.044]], 7);

/** An army helmet with a brim, crown at y + 0.08. */
function helmet(root: THREE.Object3D, m: Mat, y = 0.485): void {
  root.add(mesh(turned([[0, 0], [0.09, 0], [0.09, 0.008], [0.076, 0.014], [0.074, 0.04], [0.06, 0.064], [0.034, 0.077], [0, 0.081]], 10), m, -0.004, y, 0));
  root.add(mesh(box(0.01, 0.06, 0.13), M.leather(), 0.01, y - 0.03, 0)); // chin strap
}

/** The right arm's angle with the gun up at the shoulder, aimed (entities3d.ts animates from here). */
export const GUN_AIM = 1.45;

/**
 * Put a gun in the right hand, held by its grip (`grip`, in the gun's own frame) with the finger on the
 * trigger. The gun hangs off a wrist at the end of the arm, so the arm carries it: parts.wrist turns it
 * against the arm (level when aimed, muzzle down when lowered) and parts.gun recoils along its barrel.
 * Built aimed, so proportion() sees it up at the shoulder.
 */
function inRightHand(m: Model, gun: THREE.Group, grip: [number, number], aim = GUN_AIM, low = -0.55): void {
  const wrist = group(0, -0.19, 0);
  gun.position.set(-grip[0], -grip[1], 0);
  wrist.add(gun);
  wrist.userData.aim = aim; // the arm's angle aimed (a launcher sits higher, on the shoulder)
  wrist.userData.low = low; // the gun's pitch lowered
  m.parts.armR.add(wrist);
  m.parts.armR.rotation.z = aim;
  wrist.rotation.z = -aim;
  m.parts.armL.rotation.z = 0.5;
  m.parts.wrist = wrist;
  m.parts.gun = gun;
}

function rifleman(team: number): Model {
  const m = soldier({ torso: M.olive(), legs: M.olive(), arms: M.olive(), boots: M.rubber() });
  m.root.add(mesh(shell(0.295, 0.39, 0.008), teamMat(team))); // vest
  for (const z of [-0.05, 0.05]) m.root.add(mesh(box(0.024, 0.05, 0.045), M.khaki(), chest(0.33, 0.016), 0.33, z)); // chest pouches
  for (const z of [-0.055, 0, 0.055]) m.root.add(mesh(box(0.022, 0.035, 0.04), M.leather(), chest(0.245, 0.014), 0.25, z)); // belt pouches
  helmet(m.root, teamMat(team, 'd'));
  // pack with a bedroll
  m.root.add(mesh(box(0.07, 0.13, 0.15), mat('#565a3a'), -0.1, 0.33, 0));
  m.root.add(across(mesh(cyl(0.03, 0.03, 0.17, 8), M.khaki(), -0.1, 0.415, 0)));
  m.root.add(mesh(box(0.02, 0.06, 0.04), M.leather(), -0.07, 0.24, -0.08)); // canteen
  const gun = group(0, 0, 0,
    mesh(box(0.11, 0.05, 0.03), M.wood(), -0.135, -0.01, 0), // stock
    rot(mesh(box(0.024, 0.055, 0.022), M.wood(), -0.075, -0.04, 0), 0, 0, 0.3), // pistol grip
    mesh(box(0.035, 0.005, 0.016), M.gun(), -0.05, -0.04, 0), // trigger guard
    mesh(box(0.005, 0.018, 0.006), M.gun(), -0.055, -0.03, 0), // trigger
    mesh(box(0.12, 0.04, 0.034), M.gun(), -0.03, 0, 0), // receiver
    mesh(box(0.14, 0.032, 0.036), M.wood(), 0.09, 0, 0), // handguard
    along(mesh(cyl(0.009, 0.009, 0.12, 6), M.gun(), 0.21, 0.005, 0)), // barrel
    mesh(box(0.028, 0.06, 0.02), M.gun(), -0.01, -0.045, 0), // magazine
    mesh(box(0.05, 0.015, 0.012), M.gun(), -0.03, 0.026, 0), // sight
    mesh(box(0.01, 0.02, 0.008), M.gun(), 0.26, 0.018, 0)); // front sight
  inRightHand(m, gun, [-0.075, -0.045]);
  return m;
}

/** Industrial: a machine gunner in a peaked cap with an ammo belt, a belt-fed gun and its bipod. */
function gunner(team: number): Model {
  const m = soldier({ torso: M.khaki(), legs: M.olive(), arms: M.khaki(), boots: M.leather() });
  m.root.add(mesh(shell(0.295, 0.39, 0.008), teamMat(team))); // tunic front
  helmet(m.root, teamMat(team, 'd'));
  // bandolier across the chest and an ammo box on the back
  m.root.add(rot(mesh(box(0.012, 0.2, 0.035), M.brass(), chest(0.34, 0.012), 0.34, 0), 0.7, 0, 0));
  m.root.add(mesh(box(0.08, 0.1, 0.12), M.olive(), -0.1, 0.33, 0));
  const gun = group(0, 0, 0,
    mesh(box(0.1, 0.05, 0.03), M.wood(), -0.13, -0.01, 0), // stock
    rot(mesh(box(0.024, 0.055, 0.022), M.wood(), -0.075, -0.045, 0), 0, 0, 0.3), // pistol grip
    mesh(box(0.035, 0.005, 0.016), M.gun(), -0.05, -0.045, 0), // trigger guard
    mesh(box(0.005, 0.018, 0.006), M.gun(), -0.055, -0.035, 0), // trigger
    mesh(box(0.14, 0.06, 0.045), M.gun(), 0, 0, 0), // receiver
    along(mesh(cyl(0.024, 0.024, 0.2, 10), M.darkSteel(), 0.16, 0.005, 0)), // cooling jacket
    along(mesh(cyl(0.008, 0.008, 0.06, 6), M.gun(), 0.29, 0.005, 0)), // muzzle
    mesh(box(0.04, 0.05, 0.05), M.olive(), 0, -0.05, -0.04), // ammo pan
    rod([0.2, -0.01, 0.015], [0.24, -0.13, 0.05], 0.005, M.gun(), 4), // bipod legs
    rod([0.2, -0.01, -0.015], [0.24, -0.13, -0.05], 0.005, M.gun(), 4));
  inRightHand(m, gun, [-0.075, -0.05]);
  return m;
}

/**
 * Industrial: a flamethrower trooper in a heavy fire-proof coat and a gas mask, two fuel tanks strapped
 * to his back, a hose running down to the wand in his hands and a pilot light burning at its tip.
 */
function flamer(team: number): Model {
  const coat = mat('#5c5a48', { rough: 0.95, tex: 'canvas' });
  const m = soldier({ torso: coat, legs: M.olive(), arms: coat, boots: M.rubber(), hands: M.leather() });
  m.root.add(mesh(shell(0.27, 0.4, 0.01), teamMat(team))); // team apron over the coat
  m.root.add(mesh(shell(0.2, 0.235, 0.014), M.leather())); // belt
  helmet(m.root, teamMat(team, 'd'));
  // gas mask: round goggles and a snout with its filter can
  for (const z of [-0.035, 0.035]) m.root.add(along(mesh(cyl(0.02, 0.02, 0.012, 8), M.glass(), 0.112, 0.485, z)));
  m.root.add(along(mesh(cyl(0.022, 0.03, 0.04, 8), M.rubber(), 0.12, 0.445, 0)));
  m.root.add(along(mesh(cyl(0.025, 0.025, 0.03, 8), M.darkSteel(), 0.15, 0.44, 0)));
  // two fuel tanks with a pressure bottle between them, on a frame
  const tank = mat('#8c2a1c', { rough: 0.5, metal: 0.4 });
  for (const z of [-0.045, 0.045]) {
    m.root.add(mesh(cyl(0.04, 0.04, 0.2, 10), tank, -0.12, 0.34, z));
    m.root.add(mesh(cap(0.04, 10), tank, -0.12, 0.44, z));
    m.root.add(mesh(cyl(0.042, 0.042, 0.014, 10), M.darkSteel(), -0.12, 0.3, z)); // band
  }
  m.root.add(mesh(cyl(0.024, 0.024, 0.17, 8), M.steel(), -0.155, 0.33, 0)); // pressure bottle
  m.root.add(mesh(cyl(0.01, 0.01, 0.03, 6), M.brass(), -0.155, 0.43, 0)); // valve
  m.root.add(mesh(box(0.012, 0.03, 0.15), M.darkSteel(), -0.1, 0.235, 0)); // frame foot
  m.root.add(rod([-0.12, 0.25, 0.045], [0.02, 0.2, 0.09], 0.01, M.rubber(), 5)); // hose
  const gun = group(0, 0, 0,
    mesh(box(0.05, 0.04, 0.03), M.gun(), -0.05, 0, 0), // rear grip housing
    mesh(box(0.02, 0.05, 0.02), M.gun(), -0.06, -0.04, 0), // trigger grip
    along(mesh(cyl(0.022, 0.022, 0.1, 8), M.brass(), 0.02, 0.008, 0)), // fuel reservoir
    along(mesh(cyl(0.011, 0.011, 0.2, 6), M.darkSteel(), 0.12, 0, 0)), // wand
    mesh(box(0.02, 0.045, 0.02), M.gun(), 0.07, -0.035, 0), // front grip
    along(mesh(cyl(0.02, 0.016, 0.04, 8), M.darkSteel(), 0.22, 0, 0)), // nozzle
    mesh(ball(0.016), M.ember(), 0.25, -0.016, 0), // pilot light
    rod([-0.07, -0.005, 0], [-0.12, -0.07, -0.02], 0.01, M.rubber(), 5)); // the hose's end, off to the pack
  inRightHand(m, gun, [-0.06, -0.045]);
  return m;
}

/**
 * Industrial: the Grenadier. Khaki tunic under a team vest, a bandolier of grenade rounds across the
 * chest, a pouch of spares on the right hip and a canvas bag of them on the back. His launcher is a
 * stubby break-open gun: a short walnut stock, a squat steel breech and a fat barrel that hinges down to
 * load, with a wooden fore-grip under it and a flip-up ladder sight. grenadier3d.ts poses it in both
 * hands and runs the reload after every shot (its origin is the right hand's grip).
 */
function grenadier(team: number): Model {
  const m = soldier({ torso: M.khaki(), legs: M.olive(), arms: M.khaki(), boots: M.leather() });
  const r = m.root, round = mat('#4f5a2c', { rough: 0.6, metal: 0.2 });
  r.add(mesh(shell(0.27, 0.39, 0.008), teamMat(team))); // vest
  helmet(r, teamMat(team, 'd'));
  // bandolier over the left shoulder to the right hip, a row of rounds in its loops
  const tilt = 0.62, dy = Math.cos(tilt), dz = Math.sin(tilt);
  r.add(rot(mesh(box(0.012, 0.25, 0.03), M.leather(), chest(0.32, 0.013), 0.32, 0), tilt, 0, 0));
  for (const t of [-0.075, -0.04, -0.005, 0.03, 0.065]) {
    const y = 0.32 + t * dy, z = t * dz, x = chest(y, 0.022);
    r.add(along(mesh(cyl(0.011, 0.011, 0.02, 7), round, x, y, z)));
    r.add(along(mesh(cyl(0.0115, 0.0115, 0.008, 7), M.brass(), x - 0.012, y, z)));
  }
  r.add(mesh(box(0.03, 0.042, 0.046), M.leather(), chest(0.245, 0.016), 0.245, 0.07)); // hip pouch of spares
  r.add(mesh(box(0.008, 0.012, 0.048), M.brass(), chest(0.245, 0.032), 0.262, 0.07)); // its buckle
  r.add(mesh(box(0.07, 0.12, 0.13), mat('#6b6a4a', { rough: 0.95, tex: 'canvas' }), -0.1, 0.33, 0)); // bag of rounds
  r.add(mesh(box(0.074, 0.03, 0.134), M.leather(), -0.1, 0.36, 0)); // its flap
  // the launcher, x along the barrel, origin at the pistol grip
  const barrel = group(GRENADE_GUN.hinge[0], GRENADE_GUN.hinge[1], 0,
    along(mesh(cyl(0.021, 0.021, 0.15, 10), M.darkSteel(), 0.085, 0.016, 0)),
    along(mesh(cyl(0.024, 0.024, 0.014, 10), M.gun(), 0.155, 0.016, 0)), // muzzle ring
    along(mesh(cyl(0.015, 0.015, 0.003, 10), M.dark(), 0.163, 0.016, 0)), // the bore
    along(mesh(cyl(0.0235, 0.0235, 0.012, 10), M.gun(), 0.02, 0.016, 0)), // breech ring
    mesh(box(0.075, 0.02, 0.028), M.wood(), GRENADE_GUN.fore[0] - GRENADE_GUN.hinge[0], -0.009, 0), // fore-grip
    mesh(box(0.005, 0.03, 0.016), M.gun(), 0.04, 0.048, 0), // ladder sight
    mesh(box(0.012, 0.004, 0.016), M.gun(), 0.04, 0.063, 0),
    mesh(box(0.006, 0.012, 0.006), M.gun(), 0.15, 0.042, 0)); // front blade
  m.parts.barrel = barrel;
  const gun = group(0, 0, 0,
    rot(mesh(box(0.022, 0.05, 0.024), M.wood(), -0.004, -0.008, 0), 0, 0, 0.3), // pistol grip
    mesh(box(0.075, 0.036, 0.032), M.gun(), 0.008, 0.026, 0), // breech block
    mesh(slab([[-0.075, -0.012], [-0.075, 0.05], [-0.06, 0.054], [-0.02, 0.042], [-0.02, 0.012], [-0.04, 0.008]], 0.026, 0.004), M.wood()), // short stock
    mesh(box(0.008, 0.064, 0.03), M.rubber(), -0.079, 0.02, 0), // butt pad
    rod([0.012, 0.006, 0], [0.02, -0.022, 0], 0.003, M.gun(), 4), // trigger guard
    rod([-0.012, -0.024, 0], [0.02, -0.022, 0], 0.003, M.gun(), 4),
    barrel);
  m.parts.gun = gun;
  r.add(gun);
  // a fresh round, fetched from the hip pouch and pushed into the breech on each reload
  const fresh = group(0, 0, 0,
    along(mesh(cyl(0.017, 0.017, 0.03, 8), round, 0.012, 0, 0)),
    along(mesh(cyl(0.0175, 0.0175, 0.02, 8), M.brass(), -0.013, 0, 0)),
    rot(mesh(cap(0.017, 8), M.brass(), 0.027, 0, 0), 0, 0, -Math.PI / 2));
  fresh.visible = false;
  m.parts.round = fresh;
  r.add(fresh);
  return m;
}

/**
 * Unarmed: a white smock with red crosses, a satchel of bandages, and the field medic's white helmet:
 * the same helmet the riflemen wear, with a team-coloured band and a red cross on the front and sides.
 */
function medic(team: number): Model {
  const white = M.white(), red = mat('#c42a22', { rough: 0.7 });
  const m = soldier({ torso: white, legs: teamMat(team, 'd'), arms: white, boots: M.leather() });
  for (const s of [1, -1]) {
    // sunk into the smock so the bar's ends don't stand off the curve of the chest
    const x = s * chest(0.33, -0.003);
    m.root.add(mesh(box(0.012, 0.08, 0.024), red, x, 0.33, 0));
    m.root.add(mesh(box(0.012, 0.024, 0.07), red, x, 0.33, 0));
  }
  const y = 0.485;
  helmet(m.root, white);
  m.root.add(mesh(turned([[0.078, 0], [0.078, 0.012], [0.07, 0.012]], 10), teamMat(team), -0.004, y + 0.014, 0)); // team band
  // red crosses on the front and both sides of the dome, just above the band
  for (const [dx, dz] of [[1, 0], [0, 1], [0, -1]] as const) {
    const r = dx ? 0.0725 : 0.07, cx = -0.004 + dx * r, cz = dz * r, cy = y + 0.043;
    m.root.add(mesh(box(dx ? 0.004 : 0.012, 0.034, dx ? 0.012 : 0.004), red, cx, cy, cz)); // upright
    m.root.add(mesh(box(dx ? 0.004 : 0.034, 0.012, dx ? 0.034 : 0.004), red, cx, cy, cz)); // crossbar
  }
  m.root.add(mesh(box(0.06, 0.08, 0.1), M.leather(), -0.04, 0.25, -0.1)); // satchel
  m.root.add(rod([0.06, 0.4, 0.09], [-0.04, 0.27, -0.09], 0.008, M.leather(), 4)); // strap
  return m;
}

/** The Spy: a dark stealth suit and hood, night-vision goggles glowing green and a radio pack with a whip aerial. */
function spy(team: number): Model {
  const suit = mat('#2b3033', { rough: 0.85 }), patch = mat('#3c4440', { rough: 0.9 });
  const m = soldier({ torso: suit, legs: patch, arms: suit, boots: M.rubber(), hands: M.rubber() });
  // camouflage blotches on the suit
  for (const [y, z] of [[0.3, -0.06], [0.36, 0.05], [0.25, 0.03]] as const) m.root.add(mesh(box(0.008, 0.035, 0.05), patch, chest(y, 0.004), y, z));
  m.root.add(mesh(shell(0.222, 0.25, 0.008), teamMat(team, 'd'))); // a team-coloured belt, the only colour on it
  m.root.add(mesh(box(0.008, 0.03, 0.03), teamMat(team), chest(0.37, 0.004), 0.37, 0.05)); // shoulder patch
  // hood pulled over the head, leaving the goggles
  m.root.add(mesh(loft([[0.43, 0.07, 0.07], [0.45, 0.112, 0.1], [0.47, 0.132, 0.124], [0.5, 0.132, 0.126, -0.004], [0.525, 0.104, 0.104, -0.006], [0.542, 0.05, 0.05, -0.006]], 8), suit));
  const lens = mat('#3cff6a', { rough: 0.2, emissive: '#2aff55', emissiveIntensity: 1.6 });
  for (const z of [-0.024, 0.024]) {
    m.root.add(along(mesh(cyl(0.017, 0.019, 0.026, 8), M.gun(), 0.068, 0.49, z)));
    m.root.add(along(mesh(cyl(0.013, 0.013, 0.004, 8), lens, 0.082, 0.49, z)));
  }
  // radio pack and its aerial
  m.root.add(mesh(box(0.065, 0.12, 0.12), M.gun(), -0.095, 0.33, 0));
  m.root.add(mesh(box(0.01, 0.02, 0.05), lens, -0.13, 0.36, 0)); // a dim status light
  m.root.add(rod([-0.11, 0.39, 0.045], [-0.14, 0.74, 0.06], 0.004, M.gun(), 4));
  m.root.add(mesh(sph(0.009, 6, 4), M.gun(), -0.14, 0.745, 0.06));
  return m;
}

function rocketeer(team: number): Model {
  const m = soldier({ torso: M.olive(), legs: M.olive(), arms: M.olive(), boots: M.rubber() });
  m.root.add(mesh(shell(0.295, 0.39, 0.008), teamMat(team)));
  helmet(m.root, teamMat(team, 'd'));
  // rocket pack with two spare rounds
  m.root.add(mesh(box(0.08, 0.16, 0.15), M.leather(), -0.1, 0.33, 0));
  for (const z of [-0.04, 0.04]) {
    m.root.add(mesh(cyl(0.022, 0.022, 0.16, 8), mat('#5a6232'), -0.11, 0.45, z));
    m.root.add(mesh(cone(0.022, 0.06, 8), M.darkSteel(), -0.11, 0.56, z));
  }
  const tube = mat('#5a6232');
  const gun = group(0, 0, 0,
    along(mesh(cyl(0.045, 0.045, 0.44, 10), tube, 0, 0, 0)),
    along(mesh(cyl(0.05, 0.06, 0.06, 10), M.darkSteel(), -0.24, 0, 0)), // rear flare
    along(mesh(cyl(0.05, 0.05, 0.03, 10), M.darkSteel(), 0.2, 0, 0)), // muzzle ring
    along(mesh(cyl(0.05, 0.05, 0.03, 10), M.darkSteel(), -0.06, 0, 0)), // band
    along(mesh(cone(0.04, 0.09, 10), M.darkSteel(), 0.26, 0, 0)), // warhead
    mesh(box(0.025, 0.07, 0.025), M.gun(), 0.04, -0.07, 0), // grip
    mesh(box(0.025, 0.07, 0.025), M.gun(), -0.08, -0.07, 0), // shoulder rest
    mesh(box(0.06, 0.035, 0.02), M.gun(), 0.02, 0.03, -0.05)); // sight
  // up on the shoulder beside the helmet to fire; at ease it hangs from the grip, nose tipped down
  inRightHand(m, gun, [0.04, -0.1], 1.75, -0.3);
  return m;
}

/** A closed great helm with a visor slit, breathing holes and a crest. */
function greatHelm(root: THREE.Object3D, team: number, x: number, y: number, plume = true): void {
  root.add(mesh(turned([[0, -0.062], [0.071, -0.062], [0.069, 0.02], [0.064, 0.05], [0.048, 0.08], [0.024, 0.096], [0, 0.1]], 10), M.steel(), x, y, 0));
  root.add(mesh(box(0.012, 0.014, 0.1), M.dark(), x + 0.066, y + 0.015, 0)); // eye slit
  root.add(mesh(box(0.01, 0.1, 0.012), M.darkSteel(), x + 0.07, y - 0.005, 0)); // nose ridge
  for (const dy of [-0.025, -0.045]) for (const z of [-0.03, 0.03]) root.add(mesh(box(0.006, 0.006, 0.012), M.dark(), x + 0.068, y + dy, z));
  root.add(mesh(turned([[0.07, -0.006], [0.075, -0.006], [0.075, 0.006], [0.07, 0.006]], 10), M.gold(), x, y - 0.054, 0)); // rim
  if (!plume) return;
  root.add(mesh(cyl(0.01, 0.01, 0.04, 6), M.gold(), x, y + 0.115, 0));
  for (let i = 0; i < 4; i++) root.add(rot(mesh(gem(0.03, 1.4, 0.6, 0.5), teamMat(team), x - 0.03 * i, y + 0.15 - i * 0.012, 0), 0, 0, 0.3 + i * 0.25));
}

function swordsman(team: number): Model {
  const m = soldier({ torso: M.steel(), legs: M.mail(), arms: M.mail(), boots: M.darkSteel(), hands: M.steel() });
  const r = m.root;
  // the tabard wraps the whole steel chest (narrower, the chest and belt stuck out through it as boxes)
  r.add(mesh(shell(0.205, 0.395, 0.008), teamMat(team))); // tabard
  r.add(mesh(shell(0.204, 0.224, 0.011), M.gold())); // tabard hem
  addAll(r, [emblem(team, 0.1, 'w', chest(0.315, 0.013), 0.315, 0, Math.PI / 2)]); // the side's emblem on the tabard
  r.add(mesh(shell(0.222, 0.248, 0.013), M.leather())); // sword belt cinching the tabard
  r.add(mesh(box(0.012, 0.024, 0.03), M.gold(), chest(0.235, 0.016), 0.235, 0)); // its buckle
  r.add(mesh(skirt(0.15, 0.205, 0.04), M.mail())); // mail skirt
  r.add(mesh(loft([[0.39, 0.115, 0.17], [0.43, 0.08, 0.12]], 8), M.steel())); // gorget
  for (const side of [-1, 1]) r.add(rot(mesh(pauldron(), M.steel(), 0, 0.385, side * 0.115), side * 0.35, 0, 0)); // pauldrons
  greatHelm(r, team, 0, 0.48);
  // kite shield with a boss and rim on the left arm
  const shield = group(0.07, -0.1, -0.02,
    rot(mesh(slab(KITE, 0.026, 0.008), M.gold(), -0.006, 0, 0), 0, Math.PI / 2, 0),
    rot(scl(mesh(slab(KITE, 0.026, 0.006), teamMat(team), 0.002, 0.006, 0), 0.88, 0.9, 1), 0, Math.PI / 2, 0),
    ...only(emblem(team, 0.15, 'w', 0.0175, 0.015, 0, Math.PI / 2))); // the side's emblem on its face
  m.parts.armL.add(shield);
  m.parts.armL.rotation.z = 0.9;
  // arming sword: pommel, grip, crossguard, blade with a fuller, point
  const sword = group(0, -0.16, 0,
    mesh(gem(0.018), M.gold(), 0, 0.045, 0),
    mesh(loft([[-0.03, 0.022, 0.022], [0.03, 0.026, 0.026]], 6), M.leather()),
    mesh(box(0.025, 0.02, 0.12), M.gold(), 0, -0.035, 0),
    mesh(slab([[-0.012, -0.045], [-0.011, -0.33], [0, -0.38], [0.011, -0.33], [0.012, -0.045]], 0.01, 0.0035), M.steel()));
  m.parts.armR.add(sword);
  // scabbard on the hip
  r.add(rot(mesh(box(0.02, 0.24, 0.03), M.leather(), -0.04, 0.16, -0.11), 0, 0, 0.5));
  return m;
}

/** A tower shield's outline, [z, y]: tall and square, the top corners clipped. */
const TOWER: [number, number][] = [[-0.08, -0.17], [0.08, -0.17], [0.088, 0.09], [0.064, 0.125], [-0.064, 0.125], [-0.088, 0.09]];

/** How much bigger than a foot soldier the Guardian stands. */
const GUARDIAN_SCALE = 1.85;

/**
 * The Guardian: a hulking foot soldier sealed in heavy plate, a tower shield on one arm and a great
 * giant axe in the other. Built as a soldier, armored over, then scaled up inside a wrapper (the renderer
 * sets the root's own scale).
 */
function guardian(team: number): Model {
  const m = soldier({ torso: M.darkSteel(), legs: M.steel(), arms: M.steel(), boots: M.darkSteel(), hands: M.darkSteel() });
  const r = m.root, tm = teamMat(team);
  // layered plate: breastplate, fauld bands, a team surcoat between them, a heavy gorget
  r.add(mesh(shell(0.255, 0.41, 0.014), M.steel())); // breastplate
  r.add(mesh(shell(0.3, 0.39, 0.02), tm)); // surcoat panel
  r.add(mesh(shell(0.295, 0.305, 0.024), M.gold())); // its hem
  r.add(mesh(box(0.005, 0.075, 0.022), M.gold(), chest(0.35, 0.021), 0.35, 0)); // a gold bar down the chest
  for (const [y, o] of [[0.236, 0.016], [0.214, 0.022], [0.192, 0.026]] as const) r.add(mesh(shell(y - 0.011, y + 0.011, o), M.darkSteel())); // fauld
  r.add(mesh(skirt(0.12, 0.19, 0.06), M.mail())); // mail skirt under the fauld
  r.add(mesh(loft([[0.38, 0.13, 0.2], [0.41, 0.125, 0.17], [0.45, 0.085, 0.12]], 8), M.steel())); // gorget
  // great stacked pauldrons, team-edged
  for (const side of [-1, 1]) {
    r.add(rot(scl(mesh(pauldron(), M.steel(), 0, 0.39, side * 0.125), 1.5, 1.3, 1.5), side * 0.4, 0, 0));
    r.add(rot(scl(mesh(pauldron(), tm, 0, 0.372, side * 0.13), 1.62, 0.5, 1.62), side * 0.4, 0, 0));
  }
  // closed helm with a team crest, cheek guards and breaths
  greatHelm(r, team, 0, 0.48, false);
  r.add(mesh(slab([[-0.07, 0], [0.05, 0], [0.07, 0.03], [0.04, 0.06], [-0.05, 0.065], [-0.08, 0.04]], 0.018, 0.004), tm, -0.005, 0.57, 0)); // crest
  for (const z of [-0.064, 0.064]) r.add(mesh(box(0.06, 0.05, 0.01), M.darkSteel(), 0.035, 0.445, z)); // cheek guards
  // knee cops and greaves ride on the legs
  for (const k of ['legL', 'legR']) {
    m.parts[k].add(mesh(gem(0.038, 1.1, 0.9, 1), M.steel(), 0.014, -0.09, 0));
    m.parts[k].add(mesh(taper(0.07, 0.076, 0.07, 6, 1.05), M.darkSteel(), 0.004, -0.11, 0));
  }
  // tower shield on the left arm: steel rim, team face, gold boss and a white bar
  const shield = group(0.075, -0.07, -0.02,
    rot(mesh(slab(TOWER, 0.03, 0.008), M.darkSteel(), -0.006, 0, 0), 0, Math.PI / 2, 0),
    rot(scl(mesh(slab(TOWER, 0.03, 0.006), tm, 0.003, 0.006, 0), 0.86, 0.9, 1), 0, Math.PI / 2, 0),
    ...only(emblem(team, 0.15, 'w', 0.0205, -0.01, 0, Math.PI / 2))); // the side's emblem on its face
  m.parts.armL.add(shield);
  m.parts.armL.rotation.z = 0.9;
  // giant double-bitted axe: a long haft, a broad crescent blade forward, a smaller one behind, a spike on top
  const BLADE: [number, number][] = [[0.01, -0.25], [0.07, -0.225], [0.15, -0.17], [0.18, -0.26], [0.17, -0.35], [0.14, -0.43], [0.07, -0.37], [0.01, -0.34]];
  const axe = group(0, -0.16, 0,
    mesh(taper(0.42, 0.024, 0.022, 6), M.darkWood(), 0, 0.08, 0),
    mesh(loft([[-0.04, 0.03, 0.03], [0.02, 0.032, 0.032]], 6), M.leather()), // grip
    mesh(loft([[-0.35, 0.04, 0.04], [-0.24, 0.04, 0.04]], 6), M.darkSteel()), // socket
    mesh(slab(BLADE, 0.016, 0.005), M.steel()),
    mesh(slab(BLADE.map(([x, y]) => [-x * 0.6, y * 0.92 - 0.02] as [number, number]), 0.016, 0.005), M.steel()),
    mesh(slab([[0.172, -0.17], [0.19, -0.26], [0.178, -0.35], [0.145, -0.435], [0.13, -0.42], [0.165, -0.26]], 0.008), M.white()), // bright honed edge
    rot(mesh(cone(0.016, 0.07, 5), M.steel(), 0, -0.375, 0), 0, 0, Math.PI), // spike past the head
    mesh(loft([[-0.31, 0.045, 0.045], [-0.29, 0.045, 0.045]], 6), M.gold(), 0, 0, 0)); // gold ring at the socket
  m.parts.armR.add(axe);
  m.parts.armR.rotation.z = 2.3; // carried on the shoulder (entities3d.ts GUARDIAN_REST)
  m.parts.body = r; // twists into each swing
  // scale the whole figure up inside a wrapper, so the renderer's own scale still applies on top
  const outer = new THREE.Group();
  r.scale.setScalar(GUARDIAN_SCALE);
  outer.add(r);
  return { root: outer, parts: m.parts, height: m.height * GUARDIAN_SCALE };
}

function crossbowman(team: number): Model {
  const m = soldier({ torso: M.khaki(), legs: M.leather(), arms: M.khaki(), boots: M.rubber() });
  const r = m.root;
  // quilted gambeson: stitch lines
  for (const y of [0.27, 0.31, 0.35]) r.add(mesh(shell(y - 0.003, y + 0.003, 0.003), mat('#8a7c56')));
  r.add(mesh(shell(0.37, 0.415, 0.008), teamMat(team))); // team collar
  r.add(mesh(skirt(0.135, 0.26, 0.05, 0.008), teamMat(team, 'd'))); // tunic skirt
  // kettle hat over a mail coif
  r.add(mesh(gem(0.066, 1, 1.05, 1.02, 1), M.mail(), -0.018, 0.47, 0));
  r.add(mesh(turned([[0, 0], [0.115, -0.006], [0.116, 0.004], [0.07, 0.012], [0.068, 0.035], [0.05, 0.058], [0, 0.068]], 10), M.steel(), 0, 0.5, 0));
  r.add(mesh(cyl(0.004, 0.004, 0.14, 4), M.darkSteel(), 0, 0.545, 0));
  // leather quiver of bolts slung on the back, its mouth up by the right shoulder (crossbow3d.ts QUIVER)
  const quiver = group(-0.1, 0.355, 0.035,
    mesh(loft([[-0.1, 0.034, 0.03], [0.06, 0.042, 0.036], [0.1, 0.046, 0.04]], 7), M.leather()),
    mesh(loft([[0.085, 0.05, 0.044], [0.1, 0.05, 0.044]], 7), M.darkWood()), // rim
    mesh(loft([[-0.105, 0.036, 0.032], [-0.085, 0.036, 0.032]], 7), M.darkWood())); // base
  for (const [x, z] of [[-0.008, -0.008], [0.008, 0.006], [0, 0.012], [-0.01, 0.01]] as const) {
    quiver.add(mesh(cyl(0.0035, 0.0035, 0.05, 4), M.wood(), x, 0.12, z));
    quiver.add(mesh(slab([[0, 0], [0.012, 0.012], [0.012, 0.03], [0, 0.026]], 0.002), M.white(), x, 0.125, z));
  }
  quiver.rotation.set(0.3, 0, 0.12);
  r.add(quiver);

  // the crossbow (crossbow3d.ts poses it in the left hand). Its origin is the grip; x runs along the stock
  // to the prod. A shaped walnut tiller, recurved steel prod lashed in iron, stirrup, nut, a long
  // trigger lever under the stock, and a bolt in the groove
  const bow = group(0, 0, 0,
    mesh(slab([[-0.16, -0.042], [-0.1, -0.03], [-0.045, -0.014], [0.03, -0.016], [0.165, -0.01], [0.18, 0.002], [0.18, 0.022], [-0.06, 0.022], [-0.11, 0.016], [-0.16, 0.008]], 0.032, 0.005), M.darkWood()),
    mesh(slab([[-0.163, -0.044], [-0.156, -0.044], [-0.156, 0.01], [-0.163, 0.01]], 0.036, 0.002), M.iron()), // butt plate
    mesh(box(0.22, 0.003, 0.007), M.dark(), 0.07, 0.0225, 0), // the groove
    mesh(loft([[0, 0.036, 0.04], [0.05, 0.04, 0.042]], 7), M.leather(), -0.025, -0.003, 0), // leather-wrapped grip
    mesh(tube([[XBOW.tip[0], 0.012, -XBOW.tip[2]], [0.13, 0.012, -0.12], [0.148, 0.012, -0.06], [0.152, 0.012, 0], [0.148, 0.012, 0.06], [0.13, 0.012, 0.12], [XBOW.tip[0], 0.012, XBOW.tip[2]]], [0.005, 0.008, 0.011, 0.012, 0.011, 0.008, 0.005], 6, 0.65), M.darkSteel()),
    mesh(box(0.034, 0.05, 0.04), M.iron(), 0.148, 0.004, 0), // the iron lashing that holds the prod
    mesh(loft([[0, 0.04, 0.034], [0.006, 0.04, 0.034]], 6), M.iron(), 0.12, 0.004, 0), // band behind it
    rot(mesh(cyl(0.009, 0.009, 0.024, 7), M.brass(), XBOW.nut[0], XBOW.nut[1], 0), Math.PI / 2, 0, 0), // the nut that catches the string
    rod([-0.02, -0.018, 0], [-0.13, -0.05, 0], 0.005, M.iron(), 4), // trigger lever
    rod([-0.02, -0.018, 0], [-0.005, -0.008, 0], 0.004, M.iron(), 4));
  // D-shaped iron stirrup out front, to stand in while spanning
  const stirrup = mesh(torus(0.028, 0.004, Math.PI * 1.25, 4, 9), M.iron(), 0.195, 0.004, 0);
  stirrup.rotation.set(Math.PI / 2, 0, -Math.PI * 0.625);
  bow.add(stirrup);
  // the string, in two halves posed each frame from the prod's tips to the nut (or straight across, loose)
  for (const k of ['strL', 'strR']) { const s = mesh(cyl(0.0022, 0.0022, 1, 3), M.rope()); m.parts[k] = s; bow.add(s); }
  const boltOf = (len: number) => group(0, 0, 0,
    along(mesh(cyl(0.0045, 0.0045, len, 5), M.wood(), 0, 0, 0)),
    rot(mesh(cone(0.009, 0.03, 4), M.steel(), len / 2 + 0.014, 0, 0), 0, 0, -Math.PI / 2), // bodkin head
    mesh(slab([[-len / 2, 0], [-len / 2 + 0.04, 0], [-len / 2 + 0.03, 0.014], [-len / 2 + 0.005, 0.016]], 0.002), M.white(), 0, 0.003, 0), // vanes
    rot(mesh(slab([[-len / 2, 0], [-len / 2 + 0.04, 0], [-len / 2 + 0.03, 0.014], [-len / 2 + 0.005, 0.016]], 0.002), teamMat(team), 0, 0.003, 0), Math.PI * 0.7, 0, 0),
    rot(mesh(slab([[-len / 2, 0], [-len / 2 + 0.04, 0], [-len / 2 + 0.03, 0.014], [-len / 2 + 0.005, 0.016]], 0.002), teamMat(team), 0, 0.003, 0), -Math.PI * 0.7, 0, 0));
  const bolt = boltOf(0.15);
  bolt.position.set(0.115, 0.03, 0);
  m.parts.bolt = bolt;
  bow.add(bolt);
  // the bolt fetched from the quiver, carried in the right hand along the forearm
  const handBolt = group(0, 0, 0, rot(boltOf(0.15), 0, 0, -Math.PI / 2));
  handBolt.visible = false;
  m.parts.handBolt = handBolt;
  r.add(handBolt);
  m.parts.gun = bow;
  r.add(bow);
  return m;
}

/**
 * A riding horse (the Knight's, and the Plague Witch's) facing +x, with a saddle at about y 0.62:
 * barrel, drape in `drape` with a `hem`, saddle and stirrups, neck, head, tail, and four legs on hip
 * pivots (`legFL`, `legFR`, `legBL`, `legBR`) for the gallop. `armored` adds the Knight's steel
 * chanfron and spike, and the heraldic lozenges on the drape.
 */
export function horse(root: THREE.Object3D, parts: Parts, drape: Mat, hem: Mat, armored: boolean, coat: Mat = M.horse()): void {
  const horse = coat, hair = M.hair(), tm = drape;
  // the horse: barrel, chest and rump
  root.add(mesh(loftX([[-0.35, 0.1, 0.08, 0.04], [-0.31, 0.24, 0.2, 0.01], [-0.2, 0.29, 0.26], [0, 0.26, 0.24, -0.015], [0.17, 0.29, 0.24, 0.01], [0.28, 0.25, 0.2, 0.03], [0.34, 0.12, 0.1, 0.06]], 8), horse, 0, 0.49, 0));
  // caparison: team drape with a gold hem down both flanks and over the rump
  root.add(mesh(loftX([[-0.33, 0.16, 0.2, 0.02], [-0.2, 0.23, 0.28], [0.05, 0.22, 0.265], [0.2, 0.23, 0.27]], 8, 2.4), tm, -0.04, 0.43, 0));
  root.add(mesh(loftX([[-0.33, 0.03, 0.21, -0.065], [-0.2, 0.03, 0.29, -0.09], [0.05, 0.03, 0.275, -0.09], [0.2, 0.03, 0.28, -0.09]], 8, 2.4), hem, -0.04, 0.43, 0));
  if (armored) for (const z of [-0.139, 0.139]) {
    root.add(mesh(box(0.08, 0.08, 0.004), M.gold(), -0.05, 0.46, z)); // heraldic lozenge
    root.add(rot(mesh(box(0.05, 0.05, 0.005), M.white(), -0.05, 0.46, z), 0, 0, 0.785));
  }
  // saddle, horn, cantle, stirrups
  root.add(mesh(box(0.2, 0.04, 0.22), M.leather(), -0.03, 0.6, 0));
  root.add(mesh(box(0.03, 0.06, 0.12), M.leather(), 0.07, 0.63, 0));
  root.add(mesh(box(0.03, 0.08, 0.16), M.leather(), -0.13, 0.64, 0));
  for (const z of [-0.14, 0.14]) {
    root.add(rod([-0.03, 0.58, z * 0.85], [-0.03, 0.36, z], 0.005, M.leather(), 3));
    root.add(mesh(box(0.05, 0.012, 0.035), M.iron(), -0.03, 0.35, z));
  }
  // neck, mane, head, muzzle, ears, chanfron and reins
  const neck = rot(mesh(loft([[-0.17, 0.17, 0.13], [0, 0.13, 0.11], [0.16, 0.1, 0.085]], 7), horse, 0.3, 0.64, 0), 0, 0, -0.55);
  const mane = rot(mesh(slab([[-0.03, -0.14], [0.02, -0.15], [0.03, 0.16], [-0.01, 0.17], [-0.035, 0.05]], 0.035, 0.008), hair, 0.25, 0.7, 0), 0, 0, -0.55);
  root.add(neck, mane);
  root.add(rot(mesh(loftX([[-0.11, 0.1, 0.1], [-0.02, 0.105, 0.095, -0.005], [0.07, 0.08, 0.075, -0.012], [0.14, 0.075, 0.07, -0.015], [0.155, 0.05, 0.05, -0.02]], 7), horse, 0.45, 0.76, 0), 0, 0, -0.3));
  root.add(mesh(box(0.02, 0.02, 0.07), M.dark(), 0.59, 0.72, 0)); // nostrils
  for (const z of [-0.035, 0.035]) {
    root.add(rot(mesh(cone(0.018, 0.06, 4), horse, 0.38, 0.86, z), 0, 0, -0.2));
    root.add(mesh(sph(0.012, 6, 4), M.dark(), 0.45, 0.79, z * 1.45));
  }
  if (armored) {
    root.add(rot(mesh(box(0.17, 0.02, 0.09), M.steel(), 0.46, 0.815, 0), 0, 0, -0.3)); // chanfron
    root.add(rot(mesh(cone(0.012, 0.07, 6), M.steel(), 0.44, 0.86, 0), 0, 0, -0.5)); // spike
  }
  for (const z of [-0.05, 0.05]) root.add(rod([0.53, 0.72, z], [0.12, 0.7, z * 1.2], 0.004, M.leather(), 3));
  // tail
  root.add(rot(mesh(loft([[-0.24, 0.02, 0.03], [-0.15, 0.06, 0.06], [0, 0.05, 0.05]], 6), hair, -0.35, 0.56, 0), 0, 0, -0.6));
  // legs with hooves and feathering
  for (const [name, x, z] of [['legFL', 0.22, 0.08], ['legFR', 0.22, -0.08], ['legBL', -0.22, 0.08], ['legBR', -0.22, -0.08]] as const) {
    const leg = group(x, 0.38, z, mesh(loft([[-0.34, 0.05, 0.045], [-0.2, 0.05, 0.045], [-0.12, 0.08, 0.06], [0, 0.1, 0.075]], 6), horse));
    leg.add(mesh(loft([[-0.335, 0.072, 0.07], [-0.29, 0.056, 0.052]], 6), M.cloth()));
    leg.add(mesh(loft([[-0.375, 0.078, 0.072, 0.006], [-0.335, 0.06, 0.058]], 6), M.dark()));
    parts[name] = leg;
    root.add(leg);
  }
}

function knight(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  horse(root, parts, tm, M.gold(), true);
  // the rider: legs astride, plate body, surcoat, pauldrons, great helm
  for (const z of [-0.12, 0.12]) {
    root.add(rot(mesh(loft([[-0.075, 0.06, 0.055], [0.075, 0.075, 0.065]], 6), M.steel(), 0.01, 0.6, z), 0, 0, -0.4));
    root.add(mesh(loft([[-0.065, 0.05, 0.05], [0.065, 0.06, 0.058]], 6), M.steel(), 0.03, 0.49, z * 1.05));
    root.add(mesh(slab([[-0.03, -0.018], [0.05, -0.018], [0.058, -0.004], [0.03, 0.016], [-0.03, 0.016]], 0.06, 0.006), M.darkSteel(), 0.03, 0.42, z * 1.05));
  }
  root.add(mesh(loft([[0.63, 0.11, 0.15], [0.7, 0.115, 0.155], [0.79, 0.13, 0.19], [0.845, 0.11, 0.17]], 8, 2.6), M.steel(), -0.03, 0, 0));
  root.add(mesh(loft([[0.62, 0.15, 0.2], [0.7, 0.13, 0.17], [0.79, 0.146, 0.2]], 8, 2.6), tm, -0.03, 0, 0));
  root.add(mesh(loft([[0.615, 0.156, 0.206], [0.635, 0.15, 0.2]], 8, 2.6), M.gold(), -0.03, 0, 0));
  root.add(mesh(loft([[0.83, 0.115, 0.17], [0.875, 0.08, 0.12]], 8), M.steel(), -0.03, 0, 0)); // gorget
  for (const z of [-0.1, 0.1]) root.add(rot(mesh(pauldron(), M.steel(), -0.03, 0.82, z), Math.sign(z) * 0.35, 0, 0));
  greatHelm(root, team, -0.03, 0.92);
  // heater shield on the left
  root.add(rot(mesh(slab(HEATER, 0.024, 0.007), M.gold(), -0.024, 0.7, -0.155), 0, Math.PI / 2, 0));
  root.add(rot(scl(mesh(slab(HEATER, 0.024, 0.005), tm, -0.018, 0.705, -0.155), 0.86, 0.88, 1), 0, Math.PI / 2, 0));
  addAll(root, [emblem(team, 0.12, 'w', -0.0055, 0.71, -0.155, Math.PI / 2)]); // the side's emblem
  // lance with a vamplate and a pennon
  const lance = group(0.05, 0.78, 0.12,
    along(mesh(cyl(0.016, 0.024, 1.05, 8), M.wood(), 0.45, 0, 0)),
    along(mesh(cone(0.016, 0.1, 6), M.steel(), 1.02, 0, 0)),
    along(mesh(cone(0.06, 0.1, 10), M.steel(), 0.08, 0, 0)),
    along(mesh(cyl(0.02, 0.02, 0.1, 6), M.leather(), -0.04, 0, 0)),
    mesh(box(0.14, 0.07, 0.006), tm, 0.85, 0.05, 0),
    mesh(box(0.06, 0.035, 0.006), tm, 0.75, 0.065, 0),
    mesh(box(0.14, 0.012, 0.007), M.gold(), 0.85, 0.075, 0));
  parts.lance = lance;
  root.add(lance);
  return { root, parts, height: 1.08 };
}

// ---------------------------------------------------------------- vehicles

/** A rubber tyre with a steel hub, axle along z. */
function wheel(root: THREE.Object3D, x: number, z: number, r: number, w: number, hub: Mat = M.darkSteel()): void {
  root.add(across(mesh(cyl(r, r, w, 14), M.rubber(), x, r, z)));
  root.add(across(mesh(cyl(r * 0.55, r * 0.55, w + 0.008, 10), hub, x, r, z)));
  root.add(across(mesh(cyl(r * 0.18, r * 0.18, w + 0.02, 6), M.gun(), x, r, z)));
}

function jeep(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamPaint(team), td = teamPaint(team, 'd'), mark = teamMat(team);
  for (const [x, z] of [[0.2, 0.17], [0.2, -0.17], [-0.2, 0.17], [-0.2, -0.17]]) wheel(root, x, z, 0.1, 0.07);
  root.add(mesh(box(0.64, 0.05, 0.22), M.darkSteel(), 0, 0.12, 0)); // chassis
  root.add(mesh(slab([[-0.31, 0.15], [0.29, 0.15], [0.315, 0.2], [0.31, 0.25], [-0.3, 0.26], [-0.315, 0.2]], 0.3, 0.012), tm)); // tub
  for (const [x, z] of [[0.2, 0.175], [0.2, -0.175], [-0.2, 0.175], [-0.2, -0.175]]) root.add(mesh(box(0.25, 0.025, 0.09), td, x, 0.255, z)); // fenders
  root.add(mesh(slab([[0.11, 0.25], [0.31, 0.25], [0.31, 0.29], [0.11, 0.31]], 0.28, 0.01), td)); // hood
  for (let z = -0.09; z <= 0.091; z += 0.03) root.add(mesh(box(0.01, 0.08, 0.012), M.gun(), 0.315, 0.21, z)); // grille
  for (const z of [-0.11, 0.11]) root.add(along(mesh(cyl(0.025, 0.025, 0.02, 8), M.lamp(), 0.31, 0.23, z)));
  root.add(mesh(box(0.06, 0.04, 0.32), M.gun(), 0.33, 0.14, 0)); // bumper
  // team markings: a panel on the hood and a stripe down each side of the tub
  addAll(root, [rot(group(0.21, 0.305, 0, ...only(emblem(team, 0.12, 'm')).map((e) => rot(e, -Math.PI / 2, 0, Math.PI / 2))), 0, 0, 0.1)]); // the side's emblem on the hood
  for (const z of [-0.152, 0.152]) root.add(mesh(box(0.44, 0.026, 0.004), mark, -0.04, 0.215, z));
  // windshield frame and glass
  root.add(mesh(box(0.02, 0.11, 0.28), M.glass(), 0.09, 0.32, 0));
  root.add(mesh(box(0.024, 0.014, 0.3), td, 0.09, 0.38, 0));
  for (const z of [-0.145, 0.145]) root.add(mesh(box(0.024, 0.12, 0.014), td, 0.09, 0.32, z));
  // seats and roll bar
  for (const z of [-0.07, 0.07]) {
    root.add(mesh(box(0.08, 0.03, 0.09), M.leather(), 0, 0.27, z));
    root.add(mesh(box(0.02, 0.08, 0.09), M.leather(), -0.04, 0.31, z));
  }
  root.add(mesh(box(0.14, 0.05, 0.26), M.leather(), -0.12, 0.27, 0));
  for (const z of [-0.14, 0.14]) root.add(mesh(cyl(0.01, 0.01, 0.16, 6), M.gun(), -0.07, 0.34, z));
  root.add(across(mesh(cyl(0.01, 0.01, 0.28, 6), M.gun(), -0.07, 0.42, 0)));
  // spare wheel, jerrycan and whip antenna at the back
  root.add(along(mesh(cyl(0.08, 0.08, 0.05, 12), M.rubber(), -0.34, 0.22, 0)));
  root.add(along(mesh(cyl(0.045, 0.045, 0.054, 8), M.darkSteel(), -0.34, 0.22, 0)));
  root.add(mesh(box(0.05, 0.08, 0.07), mat('#4a5a2a'), -0.3, 0.3, 0.11));
  root.add(mesh(cyl(0.004, 0.004, 0.5, 4), M.gun(), -0.28, 0.5, -0.13));
  // pintle machine gun with a shield and an ammo box
  const barrel = group(0, 0.15, 0,
    mesh(box(0.14, 0.06, 0.05), M.darkSteel(), 0, 0, 0),
    along(mesh(cyl(0.022, 0.022, 0.16, 8), M.gun(), 0.13, 0, 0)), // cooling jacket
    along(mesh(cyl(0.01, 0.01, 0.12, 6), M.gun(), 0.25, 0, 0)),
    along(mesh(cone(0.016, 0.03, 6), M.gun(), 0.31, 0, 0)),
    mesh(box(0.06, 0.05, 0.05), mat('#4a5a2a'), -0.01, -0.02, 0.05),
    mesh(box(0.02, 0.1, 0.13), td, 0.08, 0.02, 0),
    mesh(box(0.04, 0.03, 0.02), M.gun(), -0.08, -0.02, 0));
  const turret = group(-0.14, 0.27, 0,
    mesh(cyl(0.025, 0.035, 0.14, 8), M.gun(), 0, 0.07, 0),
    barrel);
  parts.turret = turret;
  parts.barrel = barrel;
  root.add(turret);
  return { root, parts, height: 0.6 };
}

/** A track belt's side outline: a long run with rounded ends, from y = 0 to h. */
function beltProfile(len: number, h: number): [number, number][] {
  const r = h / 2, cx = len / 2 - r, pts: [number, number][] = [];
  for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + (i / 5) * Math.PI; pts.push([+(cx + Math.cos(a) * r).toFixed(4), +(r + Math.sin(a) * r).toFixed(4)]); }
  for (let i = 0; i <= 5; i++) { const a = Math.PI / 2 + (i / 5) * Math.PI; pts.push([+(-cx + Math.cos(a) * r).toFixed(4), +(r + Math.sin(a) * r).toFixed(4)]); }
  return pts;
}

/** A track run along x at z: belt, road wheels, sprocket, idler and a fender above. */
function track(root: THREE.Object3D, len: number, h: number, w: number, z: number, wheels: number, fender: Mat | null): void {
  const rr = h * 0.34;
  root.add(mesh(slab(beltProfile(len, h), w, 0.012), M.rubber(), 0, 0, z));
  for (let i = 0; i < wheels; i++) {
    const x = (i - (wheels - 1) / 2) * ((len - h * 1.4) / (wheels - 1));
    root.add(across(mesh(cyl(rr, rr, w + 0.012, 10), M.darkSteel(), x, rr + 0.012, z)));
    root.add(across(mesh(cyl(rr * 0.4, rr * 0.4, w + 0.03, 6), M.gun(), x, rr + 0.012, z)));
  }
  root.add(across(mesh(cyl(h * 0.36, h * 0.36, w + 0.016, 8), M.iron(), len / 2 - h * 0.3, h * 0.55, z))); // sprocket
  root.add(across(mesh(cyl(h * 0.3, h * 0.3, w + 0.016, 8), M.darkSteel(), -len / 2 + h * 0.3, h * 0.55, z))); // idler
  // tread blocks across the top run
  const n = Math.round(len / 0.07);
  for (let i = 0; i < n; i++) root.add(mesh(box(0.025, 0.012, w + 0.004), M.gun(), (i - (n - 1) / 2) * 0.07 * ((len - h) / len), h + 0.004, z));
  if (fender) root.add(mesh(box(len + 0.02, 0.02, w + 0.03), fender, 0, h + 0.03, z));
}

function tank(team: number, heavy: boolean): Model {
  const k = heavy ? 1.22 : 1, root = new THREE.Group(), parts: Parts = {};
  const tm = teamPaint(team), td = teamPaint(team, 'd'), tl = teamPaint(team, 'l'), mark = teamMat(team);
  const hull = new THREE.Group();
  for (const side of [-1, 1]) {
    track(hull, 0.9, 0.17, 0.14, side * 0.19, heavy ? 6 : 5, td);
    // tool box and a tow cable on the fenders
    hull.add(mesh(box(0.18, 0.05, 0.08), M.darkSteel(), -0.2, 0.225, side * 0.2));
    hull.add(along(mesh(cyl(0.012, 0.012, 0.3, 5), M.rope(), 0.16, 0.21, side * 0.215)));
    if (heavy) {
      // side skirts over the top of the tracks
      hull.add(mesh(box(0.82, 0.08, 0.015), td, 0, 0.15, side * 0.272));
      for (let i = -3; i <= 3; i++) hull.add(mesh(box(0.012, 0.012, 0.02), M.gun(), i * 0.11, 0.17, side * 0.278));
    }
  }
  hull.add(mesh(slab([[-0.34, 0.15], [0.3, 0.15], [0.42, 0.232], [0.43, 0.255], [0.31, 0.316], [-0.34, 0.316], [-0.41, 0.282], [-0.41, 0.2]], 0.34, 0.012), tm));
  hull.add(mesh(slab([[0.3, 0.15], [0.42, 0.232], [0.43, 0.255], [0.41, 0.258], [0.29, 0.17]], 0.345, 0.006), td)); // lower glacis plate
  hull.add(mesh(box(0.07, 0.03, 0.08), M.darkSteel(), 0.29, 0.31, -0.08)); // driver's hatch
  hull.add(mesh(box(0.012, 0.018, 0.05), M.glass(), 0.33, 0.3, -0.08)); // vision block
  for (const z of [-0.14, 0.14]) {
    hull.add(along(mesh(cyl(0.022, 0.026, 0.03, 8), M.gun(), 0.39, 0.28, z)));
    hull.add(along(mesh(cyl(0.018, 0.018, 0.006, 8), M.lamp(), 0.41, 0.28, z)));
  }
  // spare track links on the front plate
  for (const z of [-0.05, 0, 0.05]) hull.add(rot(mesh(box(0.03, 0.012, 0.045), M.gun(), 0.37, 0.29, z), 0, 0, -0.46));
  // engine deck: grilles, exhausts, jerrycans
  for (let i = 0; i < 5; i++) hull.add(mesh(box(0.016, 0.01, 0.22), M.gun(), -0.16 - i * 0.035, 0.318, 0));
  for (const z of [-0.1, 0.1]) {
    hull.add(along(mesh(cyl(0.025, 0.025, 0.05, 8), M.iron(), -0.39, 0.25, z)));
    hull.add(along(mesh(cyl(0.017, 0.017, 0.052, 8), M.dark(), -0.39, 0.25, z)));
  }
  hull.add(mesh(box(0.04, 0.07, 0.1), mat('#4a5a2a'), -0.42, 0.25, 0));
  hull.scale.setScalar(k);
  root.add(hull);
  // turret: cast body, mantlet, commander's cupola, periscope, smoke launchers, stowage, antenna
  const turret = group(-0.04 * k, 0.33 * k, 0);
  const tt = new THREE.Group();
  tt.add(mesh(loft([[-0.055, 0.36, 0.34, -0.02], [-0.01, 0.4, 0.37, -0.025], [0.045, 0.36, 0.32, -0.035], [0.07, 0.28, 0.25, -0.045]], 8, 2.3), tl)); // cast turret
  tt.add(mesh(slab([[0.13, -0.055], [0.2, -0.042], [0.215, 0], [0.2, 0.042], [0.13, 0.055]], 0.17, 0.01), tm)); // mantlet
  tt.add(mesh(loft([[0.003, 0.398, 0.366, -0.025], [0.03, 0.382, 0.344, -0.03]], 8, 2.3), mark)); // team band round the turret
  tt.add(mesh(turned([[0, 0], [0.056, 0], [0.05, 0.05], [0.054, 0.05], [0.054, 0.062], [0, 0.062]], 8), td, -0.06, 0.055, 0.07)); // cupola
  for (let a = 0; a < 5; a++) tt.add(mesh(box(0.012, 0.016, 0.018), M.glass(), -0.06 + Math.cos(a * 1.26) * 0.05, 0.09, 0.07 + Math.sin(a * 1.26) * 0.05));
  tt.add(mesh(box(0.03, 0.025, 0.03), M.darkSteel(), 0.04, 0.075, -0.07)); // periscope
  tt.add(mesh(box(0.05, 0.05, 0.2), M.darkSteel(), -0.25, 0.0, 0)); // bustle rack
  for (const side of [-1, 1]) addAll(tt, [emblem(team, heavy ? 0.075 : 0.12, 'm', heavy ? 0.01 : -0.07, 0.0, side * (heavy ? 0.2 : 0.184), side > 0 ? 0 : Math.PI)]); // the side's emblem on the turret's flanks (on the appliqué armour on a heavy)
  tt.add(mesh(loftX([[-0.04, 0.03, 0.2], [0, 0.045, 0.24], [0.04, 0.035, 0.2]], 6), M.tarp(), -0.24, 0.045, 0)); // stowage
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) tt.add(rot(mesh(cyl(0.012, 0.012, 0.05, 6), M.gun(), 0.06 + i * 0.02, 0.03, side * 0.17), side * 0.6, 0, -0.5));
  tt.add(mesh(cyl(0.004, 0.004, 0.45, 4), M.gun(), -0.14, 0.27, -0.1));
  tt.add(mesh(cyl(0.012, 0.016, 0.03, 6), M.gun(), -0.14, 0.055, -0.1));
  if (heavy) for (const side of [-1, 1]) tt.add(mesh(slab([[-0.08, -0.04], [0.1, -0.04], [0.12, 0.0], [0.08, 0.04], [-0.08, 0.04]], 0.02, 0.005), td, 0.0, 0.0, side * 0.19)); // appliqué armor
  tt.scale.setScalar(k);
  turret.add(tt);
  const barrel = group(0.12 * k, 0.01 * k, 0);
  const bb = new THREE.Group();
  for (const z of heavy ? [-0.07, 0.07] : [0]) {
    bb.add(mesh(loftX([[0, 0.064, 0.064], [0.5, 0.054, 0.054]], 8), M.gun(), 0, 0, z));
    bb.add(mesh(loftX([[0.22, 0.06, 0.06], [0.245, 0.082, 0.082], [0.315, 0.082, 0.082], [0.34, 0.06, 0.06]], 8), M.gun(), 0, 0, z)); // fume extractor
    bb.add(mesh(loftX([[0.465, 0.05, 0.07], [0.48, 0.056, 0.082], [0.535, 0.05, 0.08]], 6, 3), M.gun(), 0, 0, z)); // muzzle brake
    for (const s of [-1, 1]) bb.add(mesh(box(0.05, 0.03, 0.006), M.dark(), 0.5, 0, z + s * 0.038));
  }
  bb.scale.setScalar(k);
  barrel.add(bb);
  turret.add(barrel);
  parts.turret = turret;
  parts.barrel = barrel;
  root.add(turret);
  return { root, parts, height: 0.5 * k };
}

/**
 * The Artillery Tank: a self-propelled howitzer on a tank's tracks. A tall boxy gun house sits
 * toward the back with a long barrel; spades at the tail fold down when it digs in to fire (parts:
 * turret, elev (the barrel's elevation), barrel (recoil), spadeL/spadeR).
 */
function artillery(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamPaint(team), td = teamPaint(team, 'd'), tl = teamPaint(team, 'l');
  for (const side of [-1, 1]) {
    track(root, 0.94, 0.16, 0.13, side * 0.19, 6, td);
    root.add(mesh(box(0.14, 0.05, 0.07), M.darkSteel(), 0.22, 0.215, side * 0.2)); // tool box on the fender
  }
  // a low hull with a sloped nose: the driver sits up front beside the engine
  root.add(mesh(slab([[-0.41, 0.15], [0.33, 0.15], [0.44, 0.22], [0.42, 0.25], [0.32, 0.29], [-0.41, 0.29]], 0.34, 0.012), tm));
  root.add(mesh(slab([[0.33, 0.15], [0.44, 0.22], [0.42, 0.25], [0.41, 0.24], [0.31, 0.17]], 0.345, 0.006), td));
  root.add(mesh(box(0.08, 0.03, 0.08), M.darkSteel(), 0.28, 0.3, 0.09)); // driver's hatch
  root.add(mesh(box(0.012, 0.018, 0.05), M.glass(), 0.32, 0.3, 0.09));
  for (let i = 0; i < 4; i++) root.add(mesh(box(0.014, 0.01, 0.12), M.gun(), 0.12 + i * 0.035, 0.29, -0.09)); // engine grille
  root.add(along(mesh(cyl(0.02, 0.02, 0.05, 8), M.iron(), 0.27, 0.3, -0.14))); // exhaust
  for (const z of [-0.13, 0.13]) root.add(along(mesh(cyl(0.018, 0.022, 0.026, 8), M.lamp(), 0.42, 0.26, z)));
  // the travel lock the barrel rests in on the march
  root.add(mesh(box(0.025, 0.1, 0.025), M.darkSteel(), 0.36, 0.33, 0));
  root.add(mesh(box(0.03, 0.02, 0.06), M.darkSteel(), 0.36, 0.385, 0));
  // spades at the tail, folded up on the march, dug into the ground to fire
  for (const [k, z] of [['spadeL', -0.11], ['spadeR', 0.11]] as const) {
    const sp = group(-0.42, 0.22, z,
      mesh(box(0.03, 0.06, 0.03), M.iron(), 0, -0.02, 0),
      mesh(box(0.035, 0.2, 0.12), M.darkSteel(), 0, -0.12, 0),
      mesh(box(0.05, 0.03, 0.13), M.iron(), 0, -0.22, 0));
    sp.rotation.z = -2.6;
    parts[k] = sp;
    root.add(sp);
  }
  // the gun house: tall, boxy and set well back, team coloured, with a stripe, hatches and ammo racks
  const turret = group(-0.1, 0.29, 0);
  turret.add(mesh(loft([[0, 0.44, 0.32], [0.12, 0.44, 0.32], [0.19, 0.38, 0.28, -0.01]], 8, 4), tl));
  turret.add(mesh(loft([[0.18, 0.395, 0.29, -0.01], [0.205, 0.37, 0.27, -0.01]], 8, 4), td)); // roof edge
  turret.add(mesh(loft([[0.126, 0.444, 0.324, -0.002], [0.152, 0.426, 0.314, -0.004]], 8, 4), teamMat(team))); // team band
  for (const z of [-0.163, 0.163]) {
    turret.add(mesh(box(0.3, 0.035, 0.004), M.hazard(), -0.02, 0.12, z)); // stripe down each side
    turret.add(mesh(box(0.1, 0.08, 0.004), M.darkSteel(), -0.13, 0.08, z * 1.01)); // side door
    addAll(turret, [emblem(team, 0.09, 'm', 0.06, 0.065, z * 1.005, z > 0 ? 0 : Math.PI)]); // the side's emblem
  }
  turret.add(mesh(cyl(0.045, 0.05, 0.04, 10), td, -0.08, 0.22, 0.08)); // commander's cupola
  turret.add(mesh(box(0.03, 0.04, 0.03), M.darkSteel(), -0.08, 0.255, 0.08));
  turret.add(mesh(box(0.08, 0.025, 0.08), M.darkSteel(), -0.1, 0.205, -0.08)); // loader's hatch
  turret.add(mesh(box(0.05, 0.12, 0.27), M.darkSteel(), -0.245, 0.09, 0)); // bustle with ammo racks
  for (const z of [-0.09, -0.03, 0.03, 0.09]) turret.add(along(mesh(cyl(0.018, 0.018, 0.02, 8), M.brass(), -0.275, 0.09, z)));
  turret.add(mesh(cyl(0.004, 0.004, 0.42, 4), M.gun(), -0.18, 0.4, -0.12)); // antenna
  turret.add(mesh(slab([[0.19, 0.02], [0.25, 0.04], [0.265, 0.1], [0.25, 0.16], [0.19, 0.17]], 0.18, 0.01), td)); // mantlet
  // the howitzer: elevated to fire, lowered onto the travel lock to move
  const elev = group(0.24, 0.1, 0);
  const barrel = group(0, 0, 0,
    along(mesh(cyl(0.03, 0.034, 0.66, 10), M.gun(), 0.33, 0, 0)),
    along(mesh(cyl(0.045, 0.045, 0.14, 10), M.gun(), 0.07, 0, 0)), // recoil cylinders
    along(mesh(cyl(0.04, 0.04, 0.06, 10), M.gun(), 0.42, 0, 0)), // fume extractor
    mesh(box(0.09, 0.06, 0.08), M.gun(), 0.67, 0, 0)); // muzzle brake
  for (const z of [-0.042, 0.042]) barrel.add(mesh(box(0.06, 0.035, 0.006), M.dark(), 0.67, 0, z));
  elev.add(barrel);
  parts.elev = elev;
  parts.barrel = barrel;
  turret.add(elev);
  parts.turret = turret;
  root.add(turret);
  return { root, parts, height: 0.55 };
}

/**
 * A Worker, dressed for its side's age (Alex, 2026-12-02: the hard hat looked wrong in Medieval
 * times): Medieval a leather jerkin and a close team-coloured cap over a team tunic and hose; Industrial a flat cap,
 * waistcoat and neckerchief over a rolled-sleeve shirt; Modern a hard hat with a lamp, overalls
 * and gloves. All of them carry a pick (mining), a hammer (building and repairing: it hangs on the
 * belt until then), a pouch, and a wicker basket on the back that fills with what they gather.
 */
/** How Medieval Workers dress (Alex, 2026-12-02: not the hooded cowl): a straw hat, a leather jerkin and cap, or the Modern hard hat. */
const MEDIEVAL_LOOK = 'jerkin' as 'straw' | 'jerkin' | 'hardhat';
function worker(team: number, age = 0): Model {
  if (age === 0 && MEDIEVAL_LOOK === 'hardhat') age = 2;
  const tm = teamMat(team), td = teamMat(team, 'd');
  const linen = mat('#d9ccae', { rough: 0.95 }), shirt = mat('#cdb890', { rough: 0.95 });
  const m = age >= 2 ? soldier({ torso: shirt, legs: td, arms: M.skin(), boots: mat('#4a3020', { rough: 0.85 }), hands: mat('#8e6438', { rough: 0.9 }) })
    : age === 1 ? soldier({ torso: shirt, legs: mat('#4d4238', { rough: 0.95 }), arms: M.skin(), boots: mat('#2e2620', { rough: 0.8 }) })
      : soldier({ torso: td, legs: mat('#6b5a44', { rough: 0.95 }), arms: M.skin(), boots: mat('#5a3a22', { rough: 0.9 }) });
  const r = m.root;
  // sleeves rolled up to the elbow: the Medieval tunic's undyed linen shirt, otherwise the work shirt
  for (const k of ['armL', 'armR']) {
    const sl = age === 0 ? linen : shirt;
    m.parts[k].add(mesh(taper(0.085, 0.066, 0.06, 6), sl));
    m.parts[k].add(mesh(loft([[-0.096, 0.064, 0.064], [-0.078, 0.07, 0.07]], 6), sl));
    if (age >= 2) m.parts[k].add(mesh(gem(0.034, 1.1, 0.7, 1.1), mat('#8e6438', { rough: 0.9 }), 0, -0.165, 0)); // glove cuff
  }
  // a short beard
  r.add(mesh(loft([[0.43, 0.06, 0.06], [0.45, 0.098, 0.1], [0.47, 0.096, 0.104]], 8), M.hair(), 0.012, 0, 0));
  r.add(mesh(box(0.012, 0.01, 0.05), M.hair(), 0.058, 0.468, 0)); // moustache
  if (age === 0 && MEDIEVAL_LOOK === 'straw') {
    r.add(mesh(skirt(0.15, 0.24, 0.045, 0.008), td)); // tunic
    const straw = mat('#d8b860', { rough: 0.95 });
    r.add(mesh(turned([[0, 0], [0.15, 0], [0.15, 0.008], [0.07, 0.016], [0.066, 0.05], [0.05, 0.07], [0, 0.074]], 12), straw, -0.004, 0.495, 0)); // wide straw hat
    r.add(mesh(turned([[0.066, 0.016], [0.069, 0.016], [0.068, 0.032], [0.065, 0.032]], 12), td, -0.004, 0.495, 0)); // team band
  } else if (age === 0) {
    // a sleeveless leather jerkin laced over the tunic, and a close cloth cap
    r.add(mesh(skirt(0.15, 0.24, 0.045, 0.008), td)); // tunic
    const hide = mat('#7a4a26', { rough: 0.8 });
    r.add(mesh(shell(0.235, 0.4, 0.01), hide)); // sleeveless leather jerkin
    for (const y of [0.27, 0.31, 0.35]) r.add(mesh(box(0.006, 0.006, 0.03), mat('#3c2414'), chest(y, 0.022), y, 0)); // its laces
    r.add(mesh(loft([[0.445, 0.124, 0.12, -0.006], [0.48, 0.13, 0.126, -0.008], [0.51, 0.12, 0.118, -0.008], [0.53, 0.08, 0.08, -0.008], [0.538, 0.03, 0.03, -0.008]], 8), tm)); // close cloth cap
  } else if (age === 1) {
    // a team-coloured waistcoat with brass buttons, a neckerchief, and a flat cap
    r.add(mesh(shell(0.235, 0.405, 0.007), td));
    for (const y of [0.27, 0.31, 0.35]) r.add(mesh(gem(0.008), M.brass(), chest(y, 0.012), y, 0));
    r.add(mesh(loft([[0.41, 0.115, 0.12], [0.43, 0.075, 0.075]], 8), tm)); // neckerchief
    r.add(rot(mesh(slab([[-0.015, 0], [0.015, 0], [0, -0.045]], 0.014), tm, chest(0.4, 0.004), 0.405, 0), 0, -Math.PI / 2, 0)); // its knot
    r.add(mesh(loft([[0.5, 0.124, 0.122, 0.002], [0.52, 0.13, 0.126, 0.006], [0.545, 0.112, 0.11, 0.004], [0.556, 0.06, 0.06, 0]], 8), mat('#5b5048', { rough: 0.95 })));
    r.add(mesh(slab([[0.03, 0.502], [0.1, 0.502], [0.104, 0.51], [0.04, 0.522]], 0.11, 0.004), mat('#5b5048', { rough: 0.95 }))); // the cap's peak
    r.add(mesh(shell(0.222, 0.25, 0.008), td)); // a band of team colour on the belt line
  } else {
    // overalls: team-coloured trousers up to the waist and a bib on the chest, held by two straps
    r.add(mesh(shell(0.19, 0.27, 0.007), td));
    r.add(rot(mesh(slab([[-0.052, 0], [0.052, 0], [0.048, 0.1], [-0.048, 0.1]], 0.012, 0.003), td, chest(0.31, 0.004), 0.265, 0), 0, -Math.PI / 2, 0)); // bib
    r.add(mesh(box(0.006, 0.03, 0.04), tm, chest(0.34, 0.012), 0.33, 0.016)); // bib pocket
    for (const z of [-0.042, 0.042]) {
      r.add(rod([chest(0.36, 0.006), 0.36, z], [0.0, 0.415, z * 1.45], 0.007, td, 4)); // straps over the shoulders
      r.add(rod([0.0, 0.415, z * 1.45], [-chest(0.33, 0.006), 0.27, z * 0.5], 0.007, td, 4));
      r.add(mesh(gem(0.009), M.brass(), chest(0.36, 0.01), 0.36, z)); // strap buttons
    }
    // hard hat in team colour: a dome, a brim all round, a ridge over the crown and a lamp on the front
    r.add(mesh(turned([[0, 0], [0.098, 0], [0.098, 0.008], [0.076, 0.016], [0.074, 0.045], [0.06, 0.07], [0.034, 0.084], [0, 0.088]], 10), tm, -0.004, 0.488, 0));
    r.add(mesh(slab([[-0.07, 0.04], [-0.05, 0.07], [0, 0.088], [0.05, 0.07], [0.07, 0.04], [0.07, 0.05], [0.05, 0.078], [0, 0.098], [-0.05, 0.078], [-0.07, 0.05]], 0.022, 0.003), td, -0.004, 0.488, 0)); // ridge
    r.add(mesh(box(0.024, 0.03, 0.03), M.brass(), 0.078, 0.52, 0)); // lamp
    r.add(along(mesh(cyl(0.012, 0.012, 0.006, 8), M.lamp(), 0.092, 0.52, 0)));
  }
  // tool belt: a wide leather belt slung low, a pouch on the right hip and the hammer on the left
  if (age >= 1) r.add(mesh(shell(0.205, 0.235, 0.016), M.leather()));
  r.add(mesh(loft([[0.14, 0.05, 0.03], [0.21, 0.056, 0.036], [0.225, 0.05, 0.034]], 6, 2.4), M.leather(), 0.03, 0, 0.094)); // pouch
  const belted = group(-0.01, 0.17, -0.116,
    mesh(box(0.014, 0.12, 0.014), M.wood(), 0, 0, 0), // handle, head up
    mesh(box(0.05, 0.026, 0.026), M.iron(), 0, 0.068, 0)); // head
  m.parts.beltHammer = belted;
  r.add(belted);
  // wicker basket on the back with leather straps, heaped with ore as it fills
  r.add(mesh(turned([[0, 0], [0.055, 0], [0.07, 0.14], [0.064, 0.14], [0, 0.1]], 8), M.wattle(), -0.11, 0.29, 0));
  r.add(mesh(turned([[0.07, 0.13], [0.075, 0.13], [0.075, 0.145], [0.068, 0.145]], 8), M.leather(), -0.11, 0.29, 0)); // rim
  for (const z of [-0.05, 0.05]) r.add(rod([-0.06, 0.41, z], [-0.08, 0.31, z], 0.007, M.leather(), 4));
  const heap = mesh(gem(0.05, 1, 1, 1, 1), M.ore(), -0.11, 0.43, 0);
  m.parts.heap = heap;
  r.add(heap);
  // a pick held in the right fist: the haft runs through the hand (gripped near its butt) and
  // the iron head sits across its far end, so it moves with the arm when it swings
  m.parts.armR.rotation.z = 1.0;
  // the striking side (-y, it leads the downswing) curves to a long point; the back is a flat chisel
  const pick = group(0, -0.175, 0,
    mesh(loftX([[-0.07, 0.026, 0.026], [-0.055, 0.03, 0.03], [-0.04, 0.022, 0.022], [0.25, 0.02, 0.02]], 6), M.wood()), // haft
    mesh(loftX([[0.214, 0.03, 0.03], [0.258, 0.03, 0.03]], 6), M.iron()), // eye round the haft
    mesh(slab([[0.2, -0.15], [0.226, -0.07], [0.25, -0.02], [0.25, 0.02], [0.238, 0.06], [0.234, 0.1], [0.208, 0.1], [0.214, 0.06], [0.222, 0.02], [0.222, -0.02], [0.212, -0.07]], 0.022, 0.004), M.iron()),
    mesh(box(0.028, 0.008, 0.026), M.steel(), 0.221, 0.1, 0)); // the chisel's bright edge
  m.parts.gun = pick;
  m.parts.armR.add(pick);
  // the hammer, for building and repairing: a plain wooden handle and a small square iron head
  // across its end, the same both sides, so it reads as a hammer and not a second pick
  const hammer = group(0, -0.175, 0,
    mesh(loftX([[-0.05, 0.024, 0.024], [-0.036, 0.026, 0.026], [-0.02, 0.019, 0.019], [0.16, 0.017, 0.017]], 6), M.wood()), // handle
    mesh(box(0.03, 0.07, 0.03), M.iron(), 0.15, -0.004, 0), // head
    mesh(box(0.034, 0.008, 0.034), M.steel(), 0.15, -0.041, 0), // the striking face
    mesh(box(0.034, 0.008, 0.034), M.steel(), 0.15, 0.033, 0)); // and the other
  hammer.visible = false;
  m.parts.hammer = hammer;
  m.parts.armR.add(hammer);
  return m;
}

function harvester(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamPaint(team), td = teamPaint(team, 'd'), mark = teamMat(team);
  for (const side of [-1, 1]) track(root, 0.94, 0.17, 0.14, side * 0.22, 5, null);
  root.add(mesh(slab([[-0.43, 0.15], [0.4, 0.15], [0.43, 0.2], [0.43, 0.27], [-0.43, 0.27]], 0.42, 0.01), M.darkSteel()));
  root.add(mesh(box(0.86, 0.04, 0.43), td, 0, 0.28, 0));
  for (let i = -3; i <= 3; i++) root.add(mesh(box(0.04, 0.04, 0.44), M.hazard(), i * 0.12, 0.26, 0)); // hazard stripes on the deck edge
  // cab: windows all round, roof beacon, light bar, mirror
  root.add(mesh(slab([[0.155, 0.27], [0.405, 0.27], [0.405, 0.38], [0.375, 0.51], [0.155, 0.51]], 0.38, 0.012), tm));
  root.add(mesh(slab([[0.145, 0.505], [0.4, 0.505], [0.41, 0.52], [0.4, 0.535], [0.145, 0.535]], 0.4, 0.008), td));
  root.add(rot(mesh(box(0.012, 0.1, 0.32), M.glass(), 0.397, 0.445, 0), 0, 0, -0.23));
  for (const z of [-0.191, 0.191]) root.add(mesh(box(0.16, 0.09, 0.004), M.glass(), 0.3, 0.44, z));
  for (const z of [-0.192, 0.192]) addAll(root, [emblem(team, 0.1, 'm', 0.235, 0.335, z, z > 0 ? 0 : Math.PI)]); // the side's emblem on the cab
  root.add(mesh(cyl(0.025, 0.025, 0.04, 8), M.beacon(), 0.22, 0.555, 0.12));
  root.add(mesh(box(0.03, 0.025, 0.28), M.gun(), 0.39, 0.545, 0));
  for (const z of [-0.09, -0.03, 0.03, 0.09]) root.add(mesh(box(0.006, 0.016, 0.04), M.lamp(), 0.406, 0.545, z));
  // exhaust stack and an air filter
  root.add(mesh(cyl(0.022, 0.022, 0.32, 8), M.iron(), 0.12, 0.5, -0.17));
  root.add(mesh(cyl(0.03, 0.03, 0.03, 8), M.iron(), 0.12, 0.67, -0.17));
  root.add(mesh(cyl(0.04, 0.04, 0.1, 10), M.darkSteel(), 0.12, 0.37, 0.15));
  // ladder up the cab
  for (const y of [0.24, 0.3, 0.36]) root.add(mesh(box(0.06, 0.008, 0.008), M.steel(), 0.3, y, 0.215));
  // ore bin with ribs
  root.add(mesh(slab([[-0.39, 0.27], [0.09, 0.27], [0.1, 0.47], [-0.4, 0.47]], 0.4, 0.008), M.metalRoof()));
  for (const x of [-0.36, -0.24, -0.12, 0, 0.08]) root.add(mesh(box(0.025, 0.21, 0.41), M.darkSteel(), x, 0.37, 0));
  root.add(mesh(box(0.51, 0.025, 0.41), td, -0.15, 0.48, 0));
  root.add(mesh(box(0.12, 0.06, 0.003), mark, -0.15, 0.37, 0.206));
  root.add(mesh(box(0.12, 0.06, 0.003), mark, -0.15, 0.37, -0.206));
  const heap = mesh(gem(0.21, 1, 1, 1, 1), M.ore(), -0.15, 0.47, 0);
  heap.scale.set(1.05, 0.5, 0.85);
  parts.heap = heap;
  root.add(heap);
  // front scoop: blade, teeth, side plates and rams
  const scoop = group(0.47, 0.13, 0,
    mesh(box(0.06, 0.14, 0.44), M.darkSteel(), 0, 0, 0),
    mesh(box(0.065, 0.028, 0.444), M.hazard(), 0, 0.05, 0),
    mesh(box(0.1, 0.12, 0.02), M.darkSteel(), 0.03, 0, 0.22),
    mesh(box(0.1, 0.12, 0.02), M.darkSteel(), 0.03, 0, -0.22));
  for (let z = -0.18; z <= 0.18; z += 0.09) scoop.add(rot(mesh(cone(0.018, 0.06, 4), M.steel(), 0.07, -0.05, z), 0, 0, -Math.PI / 2));
  for (const z of [-0.12, 0.12]) scoop.add(rot(mesh(cyl(0.012, 0.012, 0.14, 6), M.steel(), -0.06, 0.07, z), 0, 0, 1.1));
  parts.scoop = scoop;
  root.add(scoop);
  return { root, parts, height: 0.62 };
}

/** A wooden cartwheel with spokes and an iron tyre; axle along z. */
function spokedWheel(root: THREE.Object3D, x: number, z: number, r: number): void {
  root.add(mesh(torus(r - 0.015, 0.022, Math.PI * 2, 5, 16), M.darkWood(), x, r, z));
  root.add(mesh(torus(r - 0.002, 0.01, Math.PI * 2, 4, 16), M.iron(), x, r, z));
  for (let i = 0; i < 4; i++) root.add(rot(mesh(box(0.016, r * 2 - 0.03, 0.016), M.wood(), x, r, z), 0, 0, (i * Math.PI) / 4));
  root.add(across(mesh(cyl(0.03, 0.03, 0.06, 8), M.iron(), x, r, z)));
}

function catapult(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const wood = M.wood(), dw = M.darkWood(), iron = M.iron(), tm = teamMat(team);
  for (const [x, z] of [[0.24, 0.23], [0.24, -0.23], [-0.24, 0.23], [-0.24, -0.23]]) spokedWheel(root, x, z, 0.12);
  for (const x of [-0.24, 0.24]) root.add(across(mesh(cyl(0.02, 0.02, 0.48, 6), iron, x, 0.12, 0)));
  // base frame with iron corner plates
  for (const z of [-0.18, 0.18]) {
    root.add(mesh(box(0.74, 0.07, 0.06), wood, 0, 0.2, z));
    for (const x of [-0.33, 0.33]) root.add(mesh(box(0.05, 0.075, 0.065), iron, x, 0.2, z));
    // uprights with diagonal braces
    root.add(mesh(box(0.06, 0.34, 0.06), wood, 0, 0.38, z));
    root.add(rod([0.22, 0.23, z], [0.02, 0.48, z], 0.018, dw, 5));
    root.add(rod([-0.22, 0.23, z], [-0.02, 0.48, z], 0.018, dw, 5));
    root.add(mesh(box(0.07, 0.04, 0.07), iron, 0, 0.53, z));
  }
  for (const x of [-0.3, 0.3, -0.1]) root.add(mesh(box(0.06, 0.06, 0.42), wood, x, 0.2, 0));
  // stop bar the arm slams into, padded with leather
  for (const z of [-0.18, 0.18]) root.add(rod([0.22, 0.23, z], [0.16, 0.66, z], 0.02, wood, 5));
  root.add(mesh(box(0.06, 0.06, 0.42), wood, 0.16, 0.66, 0));
  root.add(mesh(box(0.07, 0.07, 0.14), M.leather(), 0.15, 0.66, 0));
  // axle wound with twisted rope (the torsion bundle)
  root.add(across(mesh(cyl(0.025, 0.025, 0.42, 8), iron, 0, 0.52, 0)));
  for (const z of [-0.11, 0.11]) root.add(across(mesh(cyl(0.05, 0.05, 0.1, 10), M.rope(), 0, 0.52, z)));
  // windlass at the back
  root.add(across(mesh(cyl(0.03, 0.03, 0.38, 8), dw, -0.32, 0.27, 0)));
  for (const z of [-0.14, 0.14]) root.add(mesh(box(0.012, 0.12, 0.012), dw, -0.32, 0.27, z));
  // team banners on the sides and a pennant at the front
  for (const z of [0.215, -0.215]) {
    root.add(mesh(box(0.2, 0.12, 0.012), tm, -0.22, 0.31, z));
    root.add(mesh(box(0.2, 0.02, 0.014), M.gold(), -0.22, 0.37, z));
    addAll(root, [emblem(team, 0.1, 'l', -0.22, 0.305, z + Math.sign(z) * 0.0075, z > 0 ? 0 : Math.PI)]);
  }
  root.add(mesh(cyl(0.008, 0.008, 0.3, 4), dw, 0.34, 0.38, 0.19));
  root.add(mesh(box(0.1, 0.06, 0.005), tm, 0.4, 0.5, 0.19));
  // throwing arm on the axle: the bucket end rests low at the back and whips forward to fire
  const arm = group(0, 0.52, 0,
    mesh(box(0.72, 0.05, 0.05), wood, -0.26, 0, 0),
    mesh(box(0.025, 0.06, 0.06), iron, -0.1, 0, 0),
    mesh(box(0.025, 0.06, 0.06), iron, -0.35, 0, 0),
    mesh(box(0.12, 0.14, 0.14), iron, 0.12, -0.07, 0),
    rot(mesh(torus(0.065, 0.012, Math.PI * 2, 4, 12), iron, -0.6, 0.04, 0), Math.PI / 2, 0, 0),
    scl(mesh(dome(0.065), dw, -0.6, 0.0, 0), 1, 0.7, 1),
    rot(mesh(dome(0.065), dw, -0.6, 0.06, 0), Math.PI, 0, 0));
  parts.stone = mesh(dodeca(0.06), M.rock(), -0.6, 0.09, 0);
  arm.add(parts.stone);
  parts.arm = arm;
  root.add(arm);
  return { root, parts, height: 0.75 };
}

/** The same surface touched by Aether: tinted violet and faintly glowing. */
const aetherMats = new Map<Mat, Mat>();
function aetherTouched(m: Mat): Mat {
  let a = aetherMats.get(m);
  if (!a) {
    a = m.clone();
    if (a instanceof THREE.MeshStandardMaterial) {
      a.color.lerp(new THREE.Color('#8a50c0'), 0.35);
      a.emissive = new THREE.Color('#7a30e0');
      a.emissiveIntensity = 0.45;
    }
    aetherMats.set(m, a);
  }
  return a;
}

/** A hidden unit: its regular unit's model, steeped in Aether, with a shard floating above. */
function aetherUnit(type: UnitType, team: number): Model {
  const look = UNIT[type].look ?? 'rifleman', m = makeUnit(look, team);
  m.root.traverse((o) => { if (o instanceof THREE.Mesh) o.material = aetherTouched(o.material as Mat); });
  const shard = mesh(octa(0.07), M.aether(), 0, m.height + 0.12, 0);
  shard.scale.set(0.7, 1.4, 0.7);
  m.root.add(shard);
  return m;
}

/** Units built on soldier(): they get realistic proportions once dressed (model_kit.ts FRAME). */
export const FOOT_SOLDIERS = new Set<UnitType>(['rifleman', 'gunner', 'rocket', 'flamer', 'grenadier', 'medic', 'spy', 'swordsman', 'guardian', 'crossbowman', 'worker']);

function makeUnit(type: UnitType, team: number, age = 0): Model {
  const m = buildUnit(type, team, age);
  if (FOOT_SOLDIERS.has(type)) {
    const body = type === 'guardian' ? m.parts.body : m.root, k = body === m.root ? 1 : GUARDIAN_SCALE;
    m.height += proportion(body, [m.parts.legL, m.parts.legR]) * k;
  }
  return m;
}

function buildUnit(type: UnitType, team: number, age = 0): Model {
  if (UNIT[type].beast) return creatureModel(type, team) ?? rifleman(team);
  if (UNIT[type].demon) return demonModel(type) ?? rifleman(team);
  if (UNIT[type].magic || UNIT[type].cyborg || type === 'wave' || type === 'skeleton') return arcaneModel(type, team) ?? rifleman(team);
  if (UNIT[type].giant) return giantModel(team);
  if (type === 'chicken' || UNIT[type].hatches) return chickenModel(team, !!UNIT[type].hatches);
  if (UNIT[type].look) return aetherUnit(type, team);
  if (UNIT[type].sea) return shipModel(type, team) ?? rifleman(team);
  switch (type) {
    case 'rifleman': return rifleman(team);
    case 'gunner': return gunner(team);
    case 'rocket': return rocketeer(team);
    case 'swordsman': return swordsman(team);
    case 'guardian': return guardian(team);
    case 'flamer': return flamer(team);
    case 'grenadier': return grenadier(team);
    case 'crossbowman': return crossbowman(team);
    case 'knight': return knight(team);
    case 'medic': return medic(team);
    case 'spy': return spy(team);
    case 'jeep': return jeep(team);
    case 'tank': return tank(team, false);
    case 'heavy': return tank(team, true);
    case 'harvester': return harvester(team);
    case 'worker': return worker(team, age);
    case 'catapult': return catapult(team);
    case 'artillery': return artillery(team);
    case 'balloon': return balloon(team);
    case 'biplane': return biplane(team);
    case 'helicopter': return helicopter(team);
    case 'drone': return drone(team);
    case 'fighter': return fighter(team);
    case 'striker': return striker(team);
    case 'carrier': return carrier(team);
    case 'hornet': return hornet(team);
    default: return rifleman(team);
  }
}

/** A unit's model; `age` (the side's age) only changes how a Worker is dressed. */
export function unitModel(type: UnitType, team: number, age = 0): Model {
  const a = type === 'worker' ? age : 0;
  return cached(`u:${type}:${team}:${a}`, () => makeUnit(type, team, a));
}

// ---------------------------------------------------------------- buildings

function pad(s: number): THREE.Mesh {
  const p = mesh(box(s - 0.06, 0.06, s - 0.06), M.concrete(), 0, 0.03, 0);
  p.name = 'pad';
  return p;
}

/** A kerb around a pad's edge, so the slab reads as poured concrete. */
function kerb(root: THREE.Object3D, s: number): void {
  const e = s / 2 - 0.05;
  for (const side of [-1, 1]) {
    root.add(mesh(box(s - 0.04, 0.08, 0.04), M.lightConcrete(), 0, 0.04, side * e));
    root.add(mesh(box(0.04, 0.08, s - 0.04), M.lightConcrete(), side * e, 0.04, 0));
  }
}

/** A row of lit windows with sills on a wall facing +z (or -z with dir -1). */
function windows(root: THREE.Object3D, x0: number, x1: number, n: number, y: number, z: number, w = 0.14, h = 0.12): void {
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1);
    root.add(mesh(box(w, h, 0.02), M.window(), x, y, z));
    root.add(mesh(box(w + 0.04, 0.02, 0.05), M.lightConcrete(), x, y - h / 2 - 0.01, z));
    root.add(mesh(box(0.012, h, 0.024), M.darkSteel(), x, y, z));
  }
}

/** Rooftop clutter: vents and an air conditioner. */
function roofKit(root: THREE.Object3D, x: number, y: number, z: number): void {
  root.add(mesh(box(0.22, 0.1, 0.16), M.metalRoof(), x, y + 0.05, z));
  for (let i = 0; i < 3; i++) root.add(mesh(box(0.012, 0.08, 0.17), M.darkSteel(), x - 0.07 + i * 0.07, y + 0.05, z));
  root.add(mesh(cyl(0.04, 0.04, 0.1, 8), M.steel(), x + 0.22, y + 0.05, z - 0.05));
  root.add(mesh(cone(0.06, 0.05, 8), M.darkSteel(), x + 0.22, y + 0.125, z - 0.05));
}

function yard(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamMat(team);
  root.add(pad(3));
  kerb(root, 3);
  // main block
  root.add(mesh(box(1.9, 0.9, 1.5), M.lightConcrete(), -0.35, 0.51, -0.3));
  root.add(mesh(box(1.96, 0.06, 1.56), M.metalRoof(), -0.35, 0.99, -0.3));
  root.add(mesh(box(1.92, 0.1, 1.52), tm, -0.35, 0.82, -0.3));
  for (const x of [-1.29, 0.59]) for (const z of [-1.04, 0.44]) root.add(mesh(box(0.08, 0.92, 0.08), M.concrete(), x, 0.52, z)); // corner piers
  windows(root, -1.05, 0.35, 5, 0.62, 0.46);
  // big doors with a frame and a hazard lintel
  root.add(mesh(box(0.6, 0.42, 0.02), M.darkSteel(), -0.35, 0.27, 0.46));
  for (let i = 0; i < 6; i++) root.add(mesh(box(0.58, 0.012, 0.024), M.gun(), -0.35, 0.1 + i * 0.06, 0.465));
  root.add(mesh(box(0.7, 0.05, 0.05), M.hazard(), -0.35, 0.5, 0.47));
  // second storey control room with antennas
  root.add(mesh(box(0.7, 0.36, 0.6), M.lightConcrete(), -0.8, 1.2, -0.55));
  root.add(mesh(box(0.74, 0.04, 0.64), M.metalRoof(), -0.8, 1.4, -0.55));
  root.add(mesh(box(0.6, 0.14, 0.02), M.window(), -0.8, 1.24, -0.24));
  root.add(mesh(cyl(0.008, 0.008, 0.6, 4), M.gun(), -0.55, 1.7, -0.75));
  root.add(mesh(sph(0.025, 6, 4), M.redLamp(), -0.55, 2.0, -0.75));
  roofKit(root, 0.05, 1.02, -0.6);
  roofKit(root, -0.3, 1.02, 0.15);
  // crane: lattice mast, jib, counterweight, cab, hook
  const mast = new THREE.Group();
  mast.position.set(1.05, 0, 0.85);
  for (const [x, z] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) mast.add(mesh(box(0.025, 2.1, 0.025), M.hazard(), x, 1.1, z));
  for (let i = 0; i < 9; i++) {
    const y = 0.15 + i * 0.22;
    mast.add(rod([-0.06, y, 0.065], [0.06, y + 0.22, 0.065], 0.007, M.hazard(), 4));
    mast.add(rod([0.065, y, -0.06], [0.065, y + 0.22, 0.06], 0.007, M.hazard(), 4));
    mast.add(mesh(box(0.14, 0.015, 0.14), M.hazard(), 0, y, 0));
  }
  mast.add(mesh(box(0.3, 0.06, 0.3), M.concrete(), 0, 0.09, 0));
  root.add(mast);
  const crane = group(1.05, 2.18, 0.85,
    mesh(box(2.1, 0.09, 0.09), M.hazard(), -0.65, 0, 0),
    mesh(box(1.8, 0.02, 0.06), M.darkSteel(), -0.75, 0.07, 0),
    mesh(box(0.3, 0.22, 0.22), M.darkSteel(), 0.4, -0.05, 0), // counterweight
    mesh(box(0.14, 0.14, 0.14), M.hazard(), 0.05, -0.12, 0.1), // cab
    mesh(box(0.004, 0.08, 0.1), M.glass(), 0.12, -0.12, 0.1),
    mesh(cone(0.04, 0.3, 4), M.hazard(), 0, 0.19, 0), // peak
    rod([0, 0.33, 0], [-1.5, 0.04, 0], 0.005, M.gun(), 3),
    rod([0, 0.33, 0], [0.5, 0.04, 0], 0.005, M.gun(), 3),
    mesh(box(0.08, 0.04, 0.08), M.darkSteel(), -1.4, -0.04, 0),
    mesh(cyl(0.01, 0.01, 0.6, 4), M.gun(), -1.4, -0.35, 0),
    mesh(box(0.12, 0.08, 0.12), M.darkSteel(), -1.4, -0.68, 0),
    mesh(torus(0.03, 0.008, Math.PI * 1.4, 3, 8), M.steel(), -1.4, -0.75, 0),
    mesh(sph(0.025, 6, 4), M.redLamp(), -1.7, 0.06, 0));
  parts.crane = crane;
  root.add(crane);
  // radar dish on a tower
  for (const [x, z] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) root.add(mesh(box(0.02, 0.42, 0.02), M.gun(), -1.0 + x, 1.2, -0.75 + z));
  const dish = rot(mesh(lathe([[0, 0], [0.12, 0.02], [0.22, 0.06], [0.28, 0.11], [0.27, 0.115], [0.21, 0.07], [0.12, 0.035], [0, 0.015]], 16), M.white(), 0.06, 0, 0), 0, 0, -1.1);
  const radar = group(-1.0, 1.42, -0.75, dish,
    rot(mesh(cyl(0.008, 0.008, 0.2, 4), M.gun(), 0.12, 0.04, 0), 0, 0, -1.1),
    mesh(box(0.06, 0.06, 0.06), M.darkSteel(), 0, 0, 0));
  parts.radar = radar;
  root.add(radar);
  // yard clutter: crates, barrels, a team flag
  for (const [x, z, s] of [[0.6, 1.15, 0.16], [0.78, 1.15, 0.14], [0.68, 1.15, 0.12]]) root.add(mesh(box(s, s, s), M.wood(), x, 0.06 + s / 2 + (s === 0.12 ? 0.15 : 0), z));
  for (const [x, z] of [[-1.25, 1.1], [-1.13, 1.18], [-1.22, 0.96]]) {
    root.add(mesh(cyl(0.055, 0.055, 0.15, 10), mat('#3c5a7a', { rough: 0.6, metal: 0.4 }), x, 0.135, z));
    root.add(mesh(cyl(0.057, 0.057, 0.015, 10), M.darkSteel(), x, 0.17, z));
  }
  root.add(mesh(cyl(0.012, 0.012, 1.2, 6), M.steel(), 1.32, 0.66, -1.3));
  const flag = group(1.32, 1.14, -1.3, mesh(box(0.34, 0.2, 0.01), tm, 0.17, 0, 0)); // hinged on the pole so it waves like the others
  parts.flag = flag;
  root.add(flag);
  return { root, parts, height: 2.3 };
}

function powerPlant(team: number): Model {
  const root = new THREE.Group();
  const tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  // hyperbolic cooling towers with rims, stripes and ladders
  const tower: [number, number][] = [[0.42, 0], [0.36, 0.4], [0.3, 0.85], [0.29, 1.05], [0.31, 1.3]];
  const parts: Parts = {};
  for (const x of [-0.45, 0.45]) {
    // where the steam rises from (see burn3d.ts)
    const vent = new THREE.Object3D();
    vent.position.set(x, 1.36, -0.2);
    root.add(vent);
    parts[`vent${x < 0 ? 0 : 1}`] = vent;
    root.add(mesh(lathe(tower, 20), M.lightConcrete(), x, 0.06, -0.2));
    root.add(mesh(torus(0.31, 0.018, Math.PI * 2, 4, 20), M.concrete(), x, 1.36, -0.2).rotateX(Math.PI / 2));
    root.add(mesh(cyl(0.29, 0.29, 0.02, 20), M.dark(), x, 1.3, -0.2));
    root.add(mesh(lathe([[0.336, 0], [0.326, 0.08]], 20), tm, x, 0.92, -0.2));
    root.add(mesh(lathe([[0.4, 0], [0.38, 0.06]], 20), M.concrete(), x, 0.06, -0.2));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      root.add(rot(mesh(box(0.04, 0.12, 0.06), M.concrete(), x + Math.cos(a) * 0.42, 0.1, -0.2 + Math.sin(a) * 0.42), 0, -a, 0));
    }
  }
  // generator hall with a stepped roof, vents and a door
  root.add(mesh(box(0.8, 0.36, 0.42), M.concrete(), 0, 0.24, 0.5));
  root.add(mesh(box(0.82, 0.08, 0.44), tm, 0, 0.38, 0.5));
  root.add(mesh(box(0.84, 0.03, 0.46), M.metalRoof(), 0, 0.435, 0.5));
  windows(root, -0.25, 0.25, 3, 0.25, 0.715, 0.12, 0.08);
  root.add(mesh(box(0.14, 0.2, 0.02), M.darkSteel(), 0.32, 0.16, 0.715));
  for (const x of [-0.2, 0.15]) {
    root.add(mesh(cyl(0.05, 0.05, 0.08, 10), M.steel(), x, 0.49, 0.5));
    root.add(mesh(cyl(0.055, 0.055, 0.015, 10), M.darkSteel(), x, 0.535, 0.5));
  }
  // pipes from the hall into each tower
  for (const x of [-0.45, 0.45]) root.add(rod([x * 0.4, 0.3, 0.3], [x * 0.85, 0.3, 0.05], 0.035, M.steel(), 8));
  // transformer with insulators and a warning sign
  root.add(mesh(box(0.22, 0.2, 0.18), M.darkSteel(), 0.72, 0.16, 0.65));
  for (let i = 0; i < 4; i++) root.add(mesh(box(0.005, 0.18, 0.19), M.gun(), 0.63 + i * 0.06, 0.16, 0.65));
  for (const z of [0.6, 0.65, 0.7]) for (let j = 0; j < 3; j++) root.add(mesh(cyl(0.018 - j * 0.002, 0.018 - j * 0.002, 0.025, 8), mat('#6a8a6a', { rough: 0.3 }), 0.72, 0.28 + j * 0.03, z));
  root.add(mesh(box(0.004, 0.06, 0.06), M.hazard(), 0.832, 0.16, 0.65));
  // chain-link fence posts along the front
  for (let i = 0; i < 6; i++) root.add(mesh(cyl(0.01, 0.01, 0.2, 4), M.steel(), -0.85 + i * 0.12, 0.15, 0.9));
  root.add(mesh(box(0.62, 0.006, 0.006), M.steel(), -0.55, 0.24, 0.9));
  return { root, parts, height: 1.45 };
}

/**
 * Power Plant, Modern: a solar and wind farm. Rows of tilted blue solar panels, a white wind turbine
 * whose blades turn (the `sails` part), a glass-fronted control centre, a bank of battery containers
 * and a substation. No smoke, no cooling towers: nothing like the Industrial coal plant.
 */
function solarPlant(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  const cell = mat('#1c3368', { rough: 0.2, metal: 0.6 }), frame = M.steel();
  // three rows of solar panels on steel legs, tilted to the sun
  for (const z of [0.12, 0.44, 0.76]) {
    for (const x of [-0.6, -0.08, 0.44]) {
      root.add(rot(group(x + 0.2, 0.2, z,
        mesh(box(0.48, 0.025, 0.24), frame, 0, 0, 0),
        mesh(box(0.46, 0.03, 0.22), cell, 0, 0.003, 0),
        mesh(box(0.006, 0.034, 0.22), frame, -0.115, 0.004, 0),
        mesh(box(0.006, 0.034, 0.22), frame, 0, 0.004, 0),
        mesh(box(0.006, 0.034, 0.22), frame, 0.115, 0.004, 0),
        mesh(box(0.46, 0.034, 0.006), frame, 0, 0.004, 0)), 0.45, 0, 0));
      for (const dx of [-0.15, 0.15]) root.add(mesh(box(0.02, 0.17, 0.02), M.darkSteel(), x + 0.2 + dx, 0.12, z - 0.04));
    }
  }
  // the wind turbine: a tall white tapered mast, a nacelle with a team band, three turning blades
  const tx = -0.62, tz = -0.6, hub = 1.38;
  root.add(mesh(cyl(0.1, 0.13, 0.08, 12), M.lightConcrete(), tx, 0.1, tz));
  root.add(mesh(cyl(0.035, 0.065, hub - 0.1, 10), M.white(), tx, 0.1 + (hub - 0.1) / 2, tz));
  root.add(mesh(box(0.12, 0.12, 0.28), M.white(), tx, hub, tz - 0.06));
  root.add(mesh(box(0.125, 0.03, 0.285), tm, tx, hub - 0.03, tz - 0.06));
  const rotor = new THREE.Group();
  rotor.position.set(tx, hub, tz + 0.1);
  rotor.add(rot(mesh(cone(0.05, 0.1, 10), M.white(), 0, 0, 0.03), Math.PI / 2, 0, 0));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const blade = mesh(box(0.06, 0.52, 0.015), M.white(), 0, 0.28, 0);
    const arm = new THREE.Group();
    arm.rotation.z = a;
    arm.add(blade);
    arm.add(mesh(box(0.062, 0.06, 0.017), tm, 0, 0.5, 0)); // team-coloured tips
    rotor.add(arm);
  }
  root.add(rotor);
  parts.sails = rotor;
  // the control centre: white walls, a glass front, a team band and a rooftop dish
  const cx = 0.35, cz = -0.5;
  root.add(mesh(box(0.86, 0.4, 0.5), M.white(), cx, 0.26, cz));
  root.add(mesh(box(0.82, 0.3, 0.02), M.glass(), cx, 0.25, cz + 0.255));
  for (let i = 0; i < 5; i++) root.add(mesh(box(0.015, 0.32, 0.025), M.steel(), cx - 0.4 + i * 0.2, 0.25, cz + 0.26));
  root.add(mesh(box(0.9, 0.05, 0.54), tm, cx, 0.48, cz));
  root.add(mesh(box(0.88, 0.02, 0.52), M.metalRoof(), cx, 0.515, cz));
  root.add(mesh(box(0.2, 0.06, 0.14), M.steel(), cx + 0.2, 0.555, cz - 0.08));
  // battery containers along the back, green charge lights on each
  const charge = mat('#5cff8a', { emissive: '#3dff6a', emissiveIntensity: 1.2 });
  for (const x of [-0.25, 0.05]) {
    root.add(mesh(box(0.26, 0.2, 0.14), M.lightConcrete(), x, 0.16, -0.86));
    root.add(mesh(box(0.265, 0.03, 0.145), tm, x, 0.2, -0.86));
    root.add(mesh(box(0.03, 0.03, 0.01), charge, x + 0.08, 0.13, -0.785));
  }
  // substation: transformer and insulators
  root.add(mesh(box(0.18, 0.18, 0.16), M.darkSteel(), 0.82, 0.15, -0.84));
  for (const x of [0.77, 0.82, 0.87]) for (let j = 0; j < 3; j++) root.add(mesh(cyl(0.014, 0.014, 0.02, 8), mat('#6a8a6a', { rough: 0.3 }), x, 0.26 + j * 0.025, -0.84));
  return { root, parts, height: 1.8 };
}

function refinery(team: number): Model {
  const root = new THREE.Group();
  const tm = teamMat(team);
  root.add(pad(3));
  kerb(root, 3);
  // harvester dock with a hazard border and guide lights
  root.add(mesh(box(1.6, 0.03, 0.78), M.hazard(), 0, 0.075, 1.05));
  root.add(mesh(box(1.2, 0.04, 0.5), M.darkSteel(), 0, 0.1, 1.05));
  for (let i = 0; i < 8; i++) root.add(mesh(box(0.06, 0.042, 0.5), M.gun(), -0.52 + i * 0.15, 0.1, 1.05)); // grating
  for (const x of [-0.75, 0.75]) for (const z of [0.72, 1.38]) root.add(mesh(cyl(0.025, 0.025, 0.04, 8), M.beacon(), x, 0.11, z));
  // processing hall
  root.add(mesh(box(1.5, 0.8, 1.3), M.concrete(), -0.6, 0.47, -0.5));
  root.add(mesh(box(1.54, 0.05, 1.34), M.metalRoof(), -0.6, 0.89, -0.5));
  root.add(mesh(box(1.52, 0.1, 1.32), tm, -0.6, 0.75, -0.5));
  windows(root, -1.15, -0.05, 4, 0.55, 0.16);
  root.add(mesh(box(0.4, 0.3, 0.02), M.darkSteel(), -0.6, 0.22, 0.16));
  for (let i = 0; i < 5; i++) root.add(mesh(box(0.38, 0.01, 0.024), M.gun(), -0.6, 0.1 + i * 0.05, 0.165));
  roofKit(root, -0.9, 0.92, -0.7);
  // concrete smokestack with team bands
  root.add(mesh(cyl(0.1, 0.13, 1.1, 12), M.lightConcrete(), -1.15, 1.4, -0.95));
  for (const y of [1.6, 1.85]) root.add(mesh(cyl(0.105, 0.105, 0.06, 12), tm, -1.15, y, -0.95));
  root.add(mesh(cyl(0.12, 0.1, 0.05, 12), M.dark(), -1.15, 1.97, -0.95));
  const flue = new THREE.Object3D();
  flue.position.set(-1.15, 2.0, -0.95);
  root.add(flue);
  // storage silos with ladders and hoops
  root.add(mesh(cyl(0.33, 0.33, 1.15, 18), M.white(), 0.85, 0.64, -0.8));
  root.add(mesh(dome(0.33), M.white(), 0.85, 1.21, -0.8));
  root.add(mesh(cyl(0.28, 0.28, 0.85, 18), M.white(), 0.85, 0.49, 0.1));
  root.add(mesh(cyl(0.29, 0.29, 0.06, 18), tm, 0.85, 0.8, 0.1));
  for (const y of [0.3, 0.65, 1.0]) root.add(mesh(cyl(0.335, 0.335, 0.02, 18), M.darkSteel(), 0.85, y, -0.8));
  for (const y of [0.3, 0.6]) root.add(mesh(cyl(0.285, 0.285, 0.02, 18), M.darkSteel(), 0.85, y, 0.1));
  for (const dz of [-0.04, 0.04]) root.add(mesh(box(0.012, 1.2, 0.012), M.steel(), 1.19, 0.66, -0.8 + dz));
  for (let i = 0; i < 12; i++) root.add(mesh(box(0.01, 0.008, 0.09), M.steel(), 1.19, 0.12 + i * 0.1, -0.8));
  root.add(mesh(cyl(0.29, 0.29, 0.03, 18), M.steel(), 0.85, 0.94, 0.1)); // catwalk ring
  // pipework: hall to silos, a valve wheel, and an ore chute over the dock
  root.add(along(mesh(cyl(0.05, 0.05, 0.6, 8), M.darkSteel(), 0.4, 0.6, -0.6)));
  root.add(along(mesh(cyl(0.04, 0.04, 0.5, 8), M.steel(), 0.4, 0.35, 0.05)));
  root.add(mesh(torus(0.05, 0.008, Math.PI * 2, 3, 10), M.redLamp(), 0.4, 0.42, 0.05));
  for (const x of [0.25, 0.55]) root.add(along(mesh(cyl(0.06, 0.06, 0.03, 8), M.darkSteel(), x, 0.6, -0.6)));
  root.add(rot(mesh(box(0.2, 0.06, 0.4), M.darkSteel(), 0.05, 0.5, 0.45), 0.5, 0, 0));
  root.add(mesh(box(0.22, 0.02, 0.42), M.hazard(), 0.05, 0.535, 0.43).rotateX(0.5));
  return { root, parts: { flue0: flue }, height: 1.5 };
}

function barracks(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamMat(team), olive = M.olive();
  root.add(pad(2));
  kerb(root, 2);
  // Quonset hut with ribs, side windows and a front wall
  root.add(mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.4, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), olive, 0, 0.06, -0.12));
  root.add(mesh(new THREE.CircleGeometry(0.58, 16, 0, Math.PI), olive, 0, 0.06, 0.58));
  for (let i = 0; i < 6; i++) root.add(mesh(torus(0.585, 0.014, Math.PI, 3, 16), M.darkSteel(), 0, 0.06, -0.8 + i * 0.27));
  for (const side of [-1, 1]) for (const z of [-0.5, 0, 0.35]) root.add(rot(mesh(box(0.02, 0.1, 0.14), M.window(), side * 0.43, 0.45, z), 0, 0, side * 0.74));
  // door with a frame, canopy and steps
  root.add(mesh(box(0.3, 0.38, 0.03), M.darkWood(), 0, 0.25, 0.6));
  root.add(mesh(box(0.36, 0.03, 0.04), M.darkSteel(), 0, 0.45, 0.6));
  for (const x of [-0.165, 0.165]) root.add(mesh(box(0.03, 0.4, 0.04), M.darkSteel(), x, 0.26, 0.6));
  root.add(rot(mesh(box(0.44, 0.02, 0.16), tm, 0, 0.5, 0.67), 0.25, 0, 0));
  root.add(mesh(box(0.34, 0.04, 0.1), M.concrete(), 0, 0.08, 0.66));
  root.add(mesh(sph(0.02, 6, 4), M.lamp(), 0, 0.52, 0.62));
  for (const x of [-0.35, 0.35]) root.add(mesh(box(0.16, 0.12, 0.02), M.window(), x, 0.3, 0.59));
  root.add(mesh(box(1.18, 0.05, 0.03), tm, 0, 0.5, 0.59));
  // sandbag walls, two courses, staggered
  for (const z of [0.86, -0.88]) for (let i = 0; i < 7; i++) {
    root.add(mesh(box(0.16, 0.08, 0.1), M.sandbag(), -0.75 + i * 0.25, 0.1, z));
    if (i < 6) root.add(mesh(box(0.16, 0.07, 0.1), M.sandbag(), -0.625 + i * 0.25, 0.175, z));
  }
  // crates and a rifle rack
  for (const [x, z, s] of [[-0.78, 0.7, 0.14], [-0.62, 0.72, 0.12]]) {
    root.add(mesh(box(s, s, s), M.wood(), x, 0.06 + s / 2, z));
    root.add(mesh(box(s + 0.005, 0.015, s + 0.005), M.darkWood(), x, 0.06 + s / 2, z));
  }
  root.add(mesh(box(0.3, 0.04, 0.04), M.darkWood(), 0.6, 0.3, 0.68));
  for (let i = 0; i < 4; i++) root.add(rot(mesh(box(0.012, 0.26, 0.02), M.gun(), 0.48 + i * 0.08, 0.2, 0.7), 0.15, 0, 0));
  // flagpole with a finial
  root.add(mesh(cyl(0.015, 0.015, 1.3, 6), M.steel(), 0.85, 0.65, 0.75));
  root.add(mesh(sph(0.025, 8, 6), M.gold(), 0.85, 1.31, 0.75));
  root.add(mesh(box(0.1, 0.05, 0.1), M.concrete(), 0.85, 0.085, 0.75));
  const flag = group(0.85, 1.18, 0.75, mesh(box(0.32, 0.18, 0.01), tm, 0.16, 0, 0)); // hinged on the pole so it waves like the others
  parts.flag = flag;
  root.add(flag);
  return { root, parts, height: 1.3 };
}

function factory(team: number): Model {
  const root = new THREE.Group();
  const tm = teamMat(team);
  root.add(pad(3));
  kerb(root, 3);
  root.add(mesh(box(2.7, 1.0, 2.1), M.concrete(), 0, 0.56, -0.3));
  root.add(mesh(box(2.72, 0.14, 2.12), tm, 0, 0.92, -0.3));
  root.add(mesh(box(2.78, 0.04, 2.18), M.metalRoof(), 0, 1.01, -0.3));
  // sawtooth roof with north lights
  for (let i = 0; i < 4; i++) {
    const z = -1.1 + i * 0.5;
    root.add(rot(mesh(box(2.6, 0.03, 0.5), M.metalRoof(), 0, 1.15, z + 0.02), 0.5, 0, 0));
    root.add(mesh(box(2.6, 0.22, 0.02), M.glass(), 0, 1.13, z + 0.24));
  }
  // wall pilasters
  for (let i = 0; i < 6; i++) root.add(mesh(box(0.06, 0.98, 0.05), M.lightConcrete(), -1.33 + i * 0.532, 0.55, 0.76));
  // roller door with slats, frame and hazard lintel
  root.add(mesh(box(1.3, 0.72, 0.03), M.darkSteel(), 0, 0.42, 0.76));
  for (let i = 0; i < 12; i++) root.add(mesh(box(1.28, 0.012, 0.036), M.gun(), 0, 0.1 + i * 0.06, 0.77));
  root.add(mesh(box(1.3, 0.06, 0.04), M.hazard(), 0, 0.81, 0.76));
  addAll(root, [emblem(team, 0.5, 'm', 0, 0.44, 0.79)]); // the side's emblem painted big across the door
  for (const x of [-0.68, 0.68]) {
    root.add(mesh(box(0.06, 0.78, 0.06), M.hazard(), x, 0.45, 0.77));
    for (let i = 0; i < 5; i++) root.add(mesh(box(0.062, 0.06, 0.062), M.dark(), x, 0.15 + i * 0.15, 0.77));
  }
  for (const x of [-1.05, 1.05]) {
    windows(root, x, x, 1, 0.62, 0.76, 0.4, 0.12);
    root.add(mesh(sph(0.04), M.lamp(), x * 0.75, 0.88, 0.78));
    root.add(mesh(box(0.2, 0.25, 0.02), M.darkSteel(), x, 0.2, 0.77));
  }
  windows(root, -1.0, 1.0, 5, 0.62, -1.36, 0.22, 0.1);
  // chimneys and rooftop fans
  for (const [x, z] of [[-1.0, -1.0], [-0.7, -1.0]]) {
    root.add(mesh(cyl(0.08, 0.1, 0.8, 10), M.brick(), x, 1.4, z));
    root.add(mesh(cyl(0.09, 0.09, 0.05, 10), M.dark(), x, 1.8, z));
    root.add(mesh(cyl(0.085, 0.085, 0.05, 10), tm, x, 1.6, z));
  }
  for (const x of [0.4, 0.9]) {
    root.add(mesh(cyl(0.12, 0.12, 0.08, 12), M.steel(), x, 1.29, -0.95));
    root.add(mesh(box(0.2, 0.01, 0.03), M.dark(), x, 1.335, -0.95));
  }
  // loading ramp with chevrons
  root.add(mesh(box(1.3, 0.02, 0.9), M.hazard(), 0, 0.065, 1.15));
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) root.add(rot(mesh(box(0.06, 0.022, 0.34), M.dark(), s * 0.15, 0.067, 0.9 + i * 0.2), 0, s * 0.8, 0));
  return { root, parts: {}, height: 1.3 };
}

function turret(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamMat(team), tl = teamMat(team, 'l');
  // octagonal bunker, armored ring, sandbags and an ammo crate
  root.add(mesh(cyl(0.4, 0.46, 0.22, 8), M.concrete(), 0, 0.11, 0));
  root.add(mesh(cyl(0.41, 0.41, 0.03, 8), M.lightConcrete(), 0, 0.225, 0));
  root.add(mesh(cyl(0.3, 0.3, 0.04, 16), M.darkSteel(), 0, 0.24, 0));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    root.add(mesh(sph(0.012, 4, 3), M.steel(), Math.cos(a) * 0.27, 0.262, Math.sin(a) * 0.27));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    root.add(rot(mesh(box(0.06, 0.02, 0.19), tm, Math.cos(a) * 0.43, 0.1, Math.sin(a) * 0.43), 0, -a, 0));
  }
  root.add(mesh(box(0.12, 0.08, 0.08), mat('#4a5a2a'), -0.3, 0.27, 0.22));
  // gun house with a mantlet, sight and a vent
  const head = group(0, 0.33, 0,
    mesh(cyl(0.22, 0.25, 0.16, 16), tl, 0, 0, 0),
    mesh(cyl(0.2, 0.22, 0.03, 16), tm, 0, 0.095, 0),
    mesh(box(0.1, 0.13, 0.18), tm, 0.2, 0, 0),
    mesh(box(0.06, 0.05, 0.05), M.darkSteel(), 0.05, 0.11, 0.1),
    mesh(box(0.01, 0.025, 0.03), M.glass(), 0.08, 0.11, 0.1),
    mesh(cyl(0.04, 0.04, 0.04, 8), M.darkSteel(), -0.1, 0.11, -0.06),
    mesh(box(0.1, 0.08, 0.2), M.darkSteel(), -0.24, 0, 0));
  const barrel = group(0.14, 0.01, 0,
    along(mesh(cyl(0.035, 0.04, 0.55, 10), M.gun(), 0.27, 0, 0)),
    along(mesh(cyl(0.05, 0.05, 0.1, 10), M.gun(), 0.25, 0, 0)),
    mesh(box(0.08, 0.06, 0.08), M.gun(), 0.56, 0, 0),
    mesh(box(0.06, 0.035, 0.084), M.dark(), 0.56, 0, 0));
  head.add(barrel);
  parts.turret = head;
  parts.barrel = barrel;
  root.add(head);
  return { root, parts, height: 0.6 };
}

/** Engine Works: a sheet-roofed machine hall with two smokestacks, a fuel tank and a team banner. */
function engineWorks(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  // hall with a pitched sheet roof and big doors facing +z
  root.add(mesh(box(1.3, 0.55, 1.0), M.concrete(), -0.2, 0.33, -0.15));
  root.add(rot(mesh(box(1.34, 0.04, 0.58), M.metalRoof(), -0.2, 0.7, -0.38), 0.45, 0, 0));
  root.add(rot(mesh(box(1.34, 0.04, 0.58), M.metalRoof(), -0.2, 0.7, 0.08), -0.45, 0, 0));
  root.add(mesh(box(0.5, 0.4, 0.02), M.darkSteel(), -0.2, 0.26, 0.36));
  root.add(mesh(box(1.3, 0.08, 0.02), tm, -0.2, 0.52, 0.36));
  windows(root, -0.75, 0.35, 4, 0.45, 0.36);
  // smokestacks
  for (const x of [-0.65, -0.35]) {
    root.add(mesh(cyl(0.07, 0.09, 0.9, 12), M.lightConcrete(), x, 0.95, -0.5));
    root.add(mesh(cyl(0.08, 0.08, 0.05, 12), M.dark(), x, 1.41, -0.5));
    const flue = new THREE.Object3D();
    flue.position.set(x, 1.44, -0.5);
    root.add(flue);
    parts[`flue${x < -0.5 ? 0 : 1}`] = flue;
  }
  // fuel tank and pipe to the hall
  root.add(mesh(cyl(0.22, 0.22, 0.5, 16), M.steel(), 0.68, 0.31, -0.45));
  root.add(mesh(cyl(0.23, 0.23, 0.06, 16), tm, 0.68, 0.42, -0.45));
  root.add(rod([0.5, 0.15, -0.4], [0.45, 0.15, -0.2], 0.03, M.darkSteel(), 8));
  // crates of parts by the door
  for (const [x, z] of [[0.6, 0.45], [0.75, 0.3]]) root.add(mesh(box(0.16, 0.14, 0.16), M.wood(), x, 0.13, z));
  return { root, parts, height: 1.45 };
}

/**
 * Oil Well: a big pump jack that fills most of its pad and stands well above the buildings
 * around it. Its walking beam nods (the `pump` part) on a tall A-frame, with a heavy horse head
 * over the wellhead and a counterweight over the gearbox. A small storage tank sits at the back.
 */
function derrick(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  // storage tank with a team band and a ladder, tucked into the back corner
  root.add(mesh(cyl(0.24, 0.24, 0.6, 18), M.steel(), 0.66, 0.36, -0.66));
  root.add(mesh(cyl(0.25, 0.25, 0.07, 18), tm, 0.66, 0.48, -0.66));
  root.add(mesh(cyl(0.25, 0.23, 0.05, 18), M.darkSteel(), 0.66, 0.68, -0.66));
  root.add(mesh(box(0.05, 0.6, 0.02), M.darkSteel(), 0.66, 0.36, -0.41));
  // skid the jack stands on
  root.add(mesh(box(1.9, 0.08, 0.5), M.darkSteel(), -0.02, 0.1, 0.15));
  // samson post: a tall braced A-frame
  const px = -0.06, top = 1.42;
  for (const z of [-0.04, 0.34]) {
    root.add(rod([px - 0.38, 0.12, z], [px, top, 0.15], 0.045, M.darkSteel(), 6));
    root.add(rod([px + 0.38, 0.12, z], [px, top, 0.15], 0.045, M.darkSteel(), 6));
    root.add(rod([px - 0.26, 0.55, z], [px + 0.26, 0.55, z], 0.025, M.darkSteel(), 6));
  }
  root.add(mesh(box(0.14, 0.1, 0.46), M.darkSteel(), px, top, 0.15));
  // walking beam, horse head and counterweight, pivoting on the post
  const pump = group(px, top + 0.07, 0.15,
    mesh(box(1.66, 0.14, 0.13), M.hazard(), 0, 0, 0),
    mesh(box(0.2, 0.5, 0.18), M.hazard(), -0.78, -0.12, 0),
    mesh(box(0.08, 0.36, 0.18), M.hazard(), -0.9, -0.12, 0),
    mesh(cyl(0.22, 0.22, 0.09, 18), M.darkSteel(), 0.76, -0.22, 0).rotateX(Math.PI / 2),
    mesh(box(0.1, 0.1, 0.2), M.dark(), 0, 0, 0),
    mesh(box(0.05, 0.5, 0.05), M.darkSteel(), 0.76, -0.46, 0));
  parts.pump = pump;
  root.add(pump);
  // gearbox and motor under the counterweight
  root.add(mesh(box(0.36, 0.42, 0.34), M.darkSteel(), 0.7, 0.35, 0.15));
  root.add(mesh(cyl(0.12, 0.12, 0.38, 14), M.steel(), 0.7, 0.42, 0.15).rotateX(Math.PI / 2));
  root.add(mesh(box(0.26, 0.2, 0.24), tm, 0.7, 0.66, 0.15));
  // wellhead under the horse head, the polished rod, and the pipe to the tank
  root.add(mesh(cyl(0.08, 0.11, 0.24, 10), M.darkSteel(), -0.96, 0.18, 0.15));
  root.add(mesh(cyl(0.09, 0.09, 0.05, 10), tm, -0.96, 0.3, 0.15));
  root.add(mesh(cyl(0.016, 0.016, 0.8, 6), M.steel(), -0.96, 0.7, 0.15));
  root.add(rod([-0.96, 0.12, 0.15], [0.66, 0.12, -0.42], 0.035, M.darkSteel(), 8));
  return { root, parts, height: 1.75 };
}

/**
 * Oil Well, Modern: not a nodding pumpjack but a drilling site. A tall orange steel lattice derrick
 * on a raised drill floor, a crew doghouse, a wellhead "christmas tree" of valves out front, white
 * storage tanks with team bands, and a rack of drill pipe.
 */
function modernDerrick(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const orange = mat('#e06a1c', { rough: 0.5, metal: 0.4 }), red = mat('#c42a22', { rough: 0.6 });
  root.add(pad(2));
  kerb(root, 2);
  // substructure and drill floor
  const dx = -0.3, dz = -0.25, floor = 0.38;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(mesh(box(0.06, floor - 0.06, 0.06), orange, dx + sx * 0.3, 0.06 + (floor - 0.06) / 2, dz + sz * 0.3));
  for (const s of [-1, 1]) root.add(rod([dx - 0.3, 0.08, dz + s * 0.3], [dx + 0.3, floor - 0.02, dz + s * 0.3], 0.015, orange, 4));
  root.add(mesh(box(0.72, 0.05, 0.72), M.darkSteel(), dx, floor, dz));
  for (const s of [-1, 1]) root.add(mesh(box(0.72, 0.012, 0.012), M.hazard(), dx, floor + 0.12, dz + s * 0.35));
  // stairs up to the floor
  root.add(rot(mesh(box(0.14, 0.02, 0.5), M.darkSteel(), dx + 0.45, floor / 2 + 0.04, dz + 0.5), 0.75, 0, 0));
  // the derrick: a tapering lattice tower
  const base = floor + 0.025, top = 2.15, wb = 0.28, wt = 0.06;
  const at = (t: number, sx: number, sz: number): [number, number, number] => {
    const w = wb + (wt - wb) * t;
    return [dx + sx * w, base + (top - base) * t, dz + sz * w];
  };
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) root.add(rod(at(0, sx, sz), at(1, sx, sz), 0.022, orange, 5));
  const LV = 7;
  for (let k = 0; k < LV; k++) {
    const t0 = k / LV, t1 = (k + 1) / LV;
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c], [bx, bz] = corners[(c + 1) % 4];
      root.add(rod(at(t1, ax, az), at(t1, bx, bz), 0.011, orange, 4));
      root.add(rod(at(t0, ax, az), at(t1, bx, bz), 0.008, orange, 4));
    }
  }
  root.add(mesh(box(0.2, 0.1, 0.2), M.darkSteel(), dx, top + 0.05, dz)); // crown block
  root.add(mesh(box(0.12, 0.14, 0.1), M.hazard(), dx, base + 0.85, dz)); // travelling block / top drive
  root.add(mesh(cyl(0.006, 0.006, top - base - 0.95, 4), M.dark(), dx, (top + base + 0.95) / 2, dz));
  root.add(mesh(cyl(0.02, 0.02, 0.75, 6), M.steel(), dx, base + 0.4, dz));
  root.add(mesh(sph(0.025, 6, 4), M.redLamp(), dx, top + 0.12, dz));
  // the doghouse: a steel crew cabin by the floor
  root.add(mesh(box(0.38, 0.26, 0.3), M.white(), dx + 0.15, 0.19, dz - 0.62));
  root.add(mesh(box(0.39, 0.03, 0.31), tm, dx + 0.15, 0.335, dz - 0.62));
  windows(root, dx + 0.05, dx + 0.25, 2, 0.22, dz - 0.465, 0.08, 0.07);
  // wellhead christmas tree out front
  const wx = -0.2, wz = 0.55;
  root.add(mesh(cyl(0.08, 0.1, 0.08, 10), M.darkSteel(), wx, 0.1, wz));
  for (let i = 0; i < 3; i++) {
    root.add(mesh(box(0.08, 0.08, 0.08), red, wx, 0.18 + i * 0.1, wz));
    root.add(rot(mesh(torus(0.04, 0.008, Math.PI * 2, 3, 10), M.darkSteel(), wx, 0.18 + i * 0.1, wz + 0.06), 0, 0, 0));
  }
  root.add(mesh(cyl(0.025, 0.025, 0.06, 8), M.darkSteel(), wx, 0.48, wz));
  root.add(along(mesh(cyl(0.022, 0.022, 0.5, 8), M.steel(), wx + 0.25, 0.28, wz)));
  root.add(rod([wx + 0.5, 0.28, wz], [0.55, 0.12, -0.1], 0.022, M.steel(), 6));
  // white storage tanks with team bands
  for (const [x, z] of [[0.62, -0.25], [0.62, -0.7]] as const) {
    root.add(mesh(cyl(0.2, 0.2, 0.52, 18), M.white(), x, 0.32, z));
    root.add(mesh(cyl(0.205, 0.205, 0.06, 18), tm, x, 0.44, z));
    root.add(mesh(cone(0.2, 0.06, 18), M.lightConcrete(), x, 0.61, z));
    root.add(mesh(box(0.03, 0.5, 0.012), M.darkSteel(), x - 0.2, 0.32, z));
  }
  // pipework: a manifold from the wellhead to both tanks, a line between the tanks, a standpipe up
  // the derrick and the mud line to it, each run on little supports
  const P = M.steel(), Y = M.hazard();
  const run = (a: [number, number, number], b: [number, number, number], r = 0.02, m: Mat = P) => root.add(rod(a, b, r, m, 8));
  run([0.25, 0.14, 0.12], [0.25, 0.14, -0.7], 0.022); // header along the tank fronts
  for (const z of [-0.25, -0.7]) run([0.25, 0.14, z], [0.42, 0.14, z], 0.02);
  run([0.25, 0.14, 0.12], [-0.2, 0.14, 0.12], 0.022); // from the wellhead side
  run([-0.2, 0.14, 0.12], [-0.2, 0.14, 0.42], 0.022);
  for (const [x, z] of [[0.25, -0.05], [0.25, -0.45], [0.05, 0.12]] as const) root.add(mesh(box(0.05, 0.08, 0.05), M.darkSteel(), x, 0.1, z));
  for (const z of [-0.25, -0.7]) root.add(mesh(cyl(0.035, 0.035, 0.05, 8).clone().rotateZ(Math.PI / 2), Y, 0.36, 0.14, z)); // valves
  run([0.55, 0.62, -0.25], [0.55, 0.62, -0.7], 0.015); // walkway line over the tanks
  run([dx + 0.26, floor + 0.02, dz + 0.26], [dx + 0.08, top - 0.4, dz + 0.08], 0.018); // standpipe
  run([dx + 0.26, floor + 0.02, dz + 0.26], [dx + 0.32, 0.1, dz + 0.55], 0.02);
  run([dx + 0.32, 0.1, dz + 0.55], [0.25, 0.1, 0.3], 0.025, M.rubber()); // mud hose
  // a flare stack in the corner
  root.add(mesh(cyl(0.025, 0.03, 0.9, 8), M.darkSteel(), -0.82, 0.5, 0.82));
  root.add(mesh(cyl(0.04, 0.03, 0.05, 8), M.darkSteel(), -0.82, 0.97, 0.82));
  root.add(mesh(cone(0.035, 0.12, 8), mat('#ff8a20', { rough: 1, emissive: '#ff6a10', emissiveIntensity: 1.6 }), -0.82, 1.05, 0.82));
  run([-0.82, 0.1, 0.82], [-0.2, 0.1, 0.55], 0.018);
  // a rack of drill pipe
  for (const s of [-1, 1]) root.add(mesh(box(0.05, 0.12, 0.3), M.darkSteel(), 0.25 + s * 0.3, 0.12, 0.62));
  for (let i = 0; i < 4; i++) root.add(along(mesh(cyl(0.025, 0.025, 0.8, 8), M.steel(), 0.25, 0.2, 0.52 + i * 0.065)));
  for (let i = 0; i < 3; i++) root.add(along(mesh(cyl(0.025, 0.025, 0.8, 8), M.steel(), 0.25, 0.245, 0.555 + i * 0.065)));
  // flag on the crown
  root.add(mesh(cyl(0.01, 0.01, 0.3, 5), M.darkSteel(), dx, top + 0.25, dz));
  const flag = group(dx, top + 0.33, dz, mesh(box(0.24, 0.13, 0.01), tm, 0.12, 0, 0));
  parts.flag = flag;
  root.add(flag);
  return { root, parts, height: 2.5 };
}

/** A Hospital is a barracks-sized ward with a red-cross sign out front. */
function hospital(m: Model): Model {
  const red = mat('#c42a22', { rough: 0.7 }), h = Math.max(0.7, m.height * 0.8);
  m.root.add(mesh(cyl(0.025, 0.03, h, 6), M.darkWood(), 0.78, h / 2, 0.82));
  m.root.add(group(0.78, h + 0.1, 0.82,
    mesh(box(0.3, 0.3, 0.03), M.white(), 0, 0, 0),
    mesh(box(0.07, 0.22, 0.04), red, 0, 0, 0),
    mesh(box(0.22, 0.07, 0.04), red, 0, 0, 0)));
  return m;
}

/**
 * Armory, Industrial and Modern: an arsenal. A flat-roofed, windowless magazine with a stepped
 * parapet, a tall square chimney from its foundry (the `flue0` part smokes), a roller door under the
 * team's crossed-swords crest, and a yard of shell pyramids, ammunition crates and a gun barrel on
 * trestles. Squared off and chimneyed, so it never reads as the Barracks' round hut.
 */
function arsenal(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  // the magazine: thick walls, a parapet, a team band, roof vents
  root.add(mesh(box(1.5, 0.62, 0.86), M.concrete(), 0, 0.37, -0.45));
  root.add(mesh(box(1.56, 0.08, 0.92), M.lightConcrete(), 0, 0.72, -0.45));
  root.add(mesh(box(1.52, 0.06, 0.88), tm, 0, 0.6, -0.45));
  root.add(mesh(box(0.7, 0.2, 0.6), M.concrete(), -0.3, 0.86, -0.5));
  root.add(mesh(box(0.74, 0.04, 0.64), M.metalRoof(), -0.3, 0.98, -0.5));
  for (const x of [0.25, 0.5]) {
    root.add(mesh(cyl(0.05, 0.05, 0.1, 10), M.steel(), x, 0.81, -0.6));
    root.add(mesh(cone(0.07, 0.05, 10), M.darkSteel(), x, 0.885, -0.6));
  }
  // buttresses along the front
  for (const x of [-0.72, -0.2, 0.2, 0.72]) root.add(rot(mesh(box(0.08, 0.5, 0.14), M.lightConcrete(), x, 0.27, -0.0), -0.18, 0, 0));
  // roller door with hazard stripes, and the crest over it
  root.add(mesh(box(0.5, 0.42, 0.02), M.darkSteel(), -0.0, 0.27, -0.01));
  for (let i = 0; i < 6; i++) root.add(mesh(box(0.5, 0.008, 0.024), M.gun(), 0, 0.1 + i * 0.065, -0.005));
  for (let i = 0; i < 6; i++) root.add(rot(mesh(box(0.05, 0.05, 0.022), i % 2 ? M.dark() : M.hazard(), -0.22 + i * 0.088, 0.075, 0.0), 0, 0, Math.PI / 4));
  root.add(group(0, 0.57, 0.0,
    mesh(box(0.24, 0.2, 0.03), tm, 0, 0.02, 0),
    rot(mesh(cone(0.12, 0.1, 4), tm, 0, -0.12, 0), Math.PI, Math.PI / 4, 0),
    ...only(emblem(team, 0.19, 'l', 0, 0.0, 0.017)))); // the side's emblem
  // foundry chimney at the back corner
  root.add(mesh(box(0.22, 1.5, 0.22), M.brick(), 0.62, 0.8, -0.72));
  for (const y of [1.2, 1.4]) root.add(mesh(box(0.235, 0.05, 0.235), tm, 0.62, y, -0.72));
  root.add(mesh(box(0.27, 0.05, 0.27), M.darkStone(), 0.62, 1.57, -0.72));
  const flue = new THREE.Object3D();
  flue.position.set(0.62, 1.6, -0.72);
  root.add(flue);
  parts.flue0 = flue;
  // the yard: a pyramid of shells, ammunition crates, a gun barrel on trestles
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 3 - row; i++) {
      const x = -0.75 + i * 0.09 + row * 0.045, y = 0.1 + row * 0.075;
      root.add(along(mesh(cyl(0.035, 0.035, 0.22, 8), M.brass(), x, y, 0.45)));
    }
  for (const [x, z, h] of [[-0.42, 0.62, 0], [-0.42, 0.62, 1], [-0.25, 0.65, 0]] as const) {
    root.add(mesh(box(0.16, 0.1, 0.12), M.olive(), x, 0.11 + h * 0.1, z));
    root.add(mesh(box(0.165, 0.02, 0.125), tm, x, 0.11 + h * 0.1, z));
  }
  for (const x of [0.3, 0.7]) root.add(mesh(box(0.05, 0.14, 0.2), M.darkWood(), x, 0.13, 0.55));
  root.add(along(mesh(cyl(0.05, 0.07, 0.7, 12), M.gun(), 0.5, 0.24, 0.55)));
  root.add(along(mesh(cyl(0.065, 0.065, 0.06, 12), M.darkSteel(), 0.2, 0.24, 0.55)));
  return { root, parts, height: 1.6 };
}

function makeBuilding(type: Exclude<BldType, 'shipyard' | 'oilrig' | 'airfield' | 'flak' | 'hospital' | 'armory' | 'magetower' | AetherBld | FixedLook>, team: number): Model {
  switch (type) {
    case 'yard': return yard(team);
    case 'power': return powerPlant(team);
    case 'refinery': return refinery(team);
    case 'barracks': return modernBarracks(team);
    case 'factory': return factory(team);
    case 'turret': return turret(team);
    case 'tower': return smoothTower(team);
    case 'mill': return modernSawmill(team);
    case 'camp': return modernDepot(team);
    case 'derrick': return modernDerrick(team);
    case 'works': return engineWorks(team);
  }
}

/** Walls and the newer defenses look the same in every age (each belongs to one). */
type FixedLook = 'palisade' | 'stonewall' | 'concretewall' | 'pillbox' | 'atturret' | 'bertha';
const FIXED_LOOK = new Set<BldType>(['palisade', 'stonewall', 'concretewall', 'pillbox', 'atturret', 'bertha']);
const isFixedLook = (t: BldType): t is FixedLook => FIXED_LOOK.has(t);

/** A flagpole with a waving team flag (the `flag` part). */
function hallFlag(root: THREE.Object3D, parts: Parts, team: number, x: number, y: number, z: number, h: number): void {
  root.add(mesh(cyl(0.012, 0.015, h, 6), M.steel(), x, y + h / 2, z));
  root.add(mesh(sph(0.022, 8, 6), M.gold(), x, y + h + 0.01, z));
  const flag = group(x, y + h - 0.1, z,
    mesh(box(0.3, 0.16, 0.01), teamMat(team), 0.15, 0, 0),
    mesh(box(0.1, 0.16, 0.012), teamMat(team, 'd'), 0.27, 0, 0));
  parts.flag = flag;
  root.add(flag);
}

/** A tall Victorian window on a wall facing +z: glazing, a glazing bar, a stone sill and an arched lintel. */
function hallWindow(root: THREE.Object3D, x: number, y: number, z: number, w = 0.12, h = 0.24): void {
  root.add(mesh(box(w, h, 0.02), M.window(), x, y, z));
  root.add(mesh(box(0.012, h, 0.026), M.darkWood(), x, y, z));
  root.add(mesh(box(w, 0.012, 0.026), M.darkWood(), x, y + h * 0.15, z));
  root.add(mesh(box(w + 0.05, 0.025, 0.05), M.dressedStone(), x, y - h / 2 - 0.012, z + 0.01));
  root.add(mesh(new THREE.CircleGeometry(w / 2 + 0.025, 8, 0, Math.PI), M.dressedStone(), x, y + h / 2, z + 0.004));
}

/** A row of tall windows on a wall facing +z. */
function hallWindows(root: THREE.Object3D, x0: number, x1: number, n: number, y: number, z: number, w?: number, h?: number): void {
  for (let i = 0; i < n; i++) hallWindow(root, n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1), y, z, w, h);
}

/** The same window turned to face +x (sign 1) or -x (sign -1). */
function sideWindow(root: THREE.Object3D, s: number, x: number, y: number, z: number): void {
  const g = new THREE.Group();
  hallWindow(g, 0, 0, 0, 0.1, 0.2);
  g.position.set(x, y, z);
  g.rotation.y = (s * Math.PI) / 2;
  root.add(g);
}

/** A cast-iron gas lamp with a lantern head (two heads when `pair`). */
function gasLamp(root: THREE.Object3D, x: number, z: number, pair = false): void {
  root.add(mesh(cyl(0.035, 0.045, 0.08, 8), M.iron(), x, 0.1, z));
  root.add(mesh(cyl(0.012, 0.016, 0.52, 6), M.iron(), x, 0.36, z));
  for (const dx of pair ? [-0.07, 0.07] : [0]) {
    if (pair) root.add(mesh(box(0.15, 0.012, 0.012), M.iron(), x, 0.6, z));
    root.add(mesh(cyl(0.03, 0.02, 0.07, 6), M.lamp(), x + dx, 0.63, z));
    root.add(mesh(cone(0.042, 0.04, 6), M.iron(), x + dx, 0.685, z));
  }
}

/**
 * The Town Hall in the Industrial age: a brick civic hall with mansard-roofed end pavilions, a columned
 * stone porch under a team frieze, dormers, and a clock tower with a belfry and spire. Out front:
 * iron railings, gas lamps, flower beds and a bronze statue. (The Medieval hall is a castle: see medieval.ts.)
 */
function townHallBrick(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const p = pad(3);
  p.material = M.darkStone();
  root.add(p);
  const hz = -0.4, front = hz + 0.55;
  // main range
  root.add(mesh(box(2.3, 0.12, 1.2), M.dressedStone(), 0, 0.12, hz)); // plinth
  root.add(mesh(box(1.5, 0.8, 1.1), M.brick(), 0, 0.56, hz));
  root.add(mesh(box(1.56, 0.06, 1.16), M.dressedStone(), 0, 0.98, hz)); // cornice
  root.add(mesh(box(1.52, 0.035, 1.12), M.dressedStone(), 0, 0.7, hz)); // string course
  root.add(mesh(prism(1.56, 1.14, 0.38), M.slate(), 0, 1.01, hz));
  root.add(mesh(box(1.6, 0.03, 0.03), M.iron(), 0, 1.4, hz)); // ridge cresting
  for (let i = 0; i < 9; i++) root.add(mesh(cone(0.015, 0.06, 4), M.iron(), -0.75 + i * 0.1875, 1.44, hz));
  hallWindows(root, -0.6, -0.42, 2, 0.45, front + 0.005);
  hallWindows(root, 0.42, 0.6, 2, 0.45, front + 0.005);
  hallWindows(root, -0.6, 0.6, 5, 0.84, front + 0.005, 0.1, 0.18);
  // dormers on the front slope
  for (const x of [-0.45, 0.45]) {
    root.add(mesh(box(0.2, 0.2, 0.24), M.brick(), x, 1.12, front - 0.2));
    root.add(rot(mesh(prism(0.24, 0.26, 0.12), M.slate(), x, 1.22, front - 0.2), 0, Math.PI / 2, 0));
    hallWindow(root, x, 1.12, front - 0.075, 0.08, 0.12);
  }
  // the back: two rows of windows
  const back = new THREE.Group();
  hallWindows(back, -0.6, 0.6, 5, 0.45, 0);
  hallWindows(back, -0.6, 0.6, 5, 0.84, 0, 0.1, 0.18);
  back.position.z = hz - 0.555;
  back.rotation.y = Math.PI;
  root.add(back);
  // end pavilions, a step forward and a storey taller, under mansard roofs
  for (const s of [-1, 1]) {
    const px = s * 0.93, pz = hz + 0.06, pw = 0.46, pd = 1.22, ph = 1.05;
    root.add(mesh(box(pw, ph, pd), M.brick(), px, 0.12 + ph / 2, pz));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(mesh(box(0.07, ph, 0.07), M.dressedStone(), px + sx * pw / 2, 0.12 + ph / 2, pz + sz * pd / 2)); // corner quoins
    root.add(mesh(box(pw + 0.08, 0.06, pd + 0.08), M.dressedStone(), px, 0.12 + ph, pz));
    // mansard: the 4-sided lathe already sits square (half-side 0.36·sin45°), so only scale it to the cornice
    const half = 0.36 * Math.SQRT1_2;
    root.add(scl(mesh(turned([[0.36, 0], [0.24, 0.32], [0.001, 0.33]], 4), M.slate(), px, 0.15 + ph, pz), (pw + 0.06) / 2 / half, 1, (pd + 0.06) / 2 / half));
    root.add(mesh(box(0.2, 0.04, 0.6), M.iron(), px, 0.49 + ph, pz)); // flat top with cresting
    for (let i = 0; i < 4; i++) root.add(mesh(cone(0.014, 0.06, 4), M.iron(), px, 0.53 + ph, pz - 0.24 + i * 0.16));
    const pf = pz + pd / 2 + 0.005;
    hallWindows(root, px - 0.1, px + 0.1, 2, 0.45, pf);
    hallWindow(root, px, 0.88, pf, 0.12, 0.2);
    root.add(rot(mesh(cyl(0.07, 0.07, 0.02, 12), M.dressedStone(), px, 1.08, pf + 0.03), Math.PI / 2, 0, 0)); // oculus
    root.add(rot(mesh(cyl(0.05, 0.05, 0.022, 12), tm, px, 1.08, pf + 0.035), Math.PI / 2, 0, 0));
    for (const z of [-0.3, 0.05, 0.4]) { sideWindow(root, s, px + s * (pw / 2 + 0.005), 0.45, pz + z); sideWindow(root, s, px + s * (pw / 2 + 0.005), 0.86, pz + z); }
    root.add(mesh(box(0.12, 0.36, 0.14), M.brick(), px, 1.62, pz - 0.35)); // chimney with pots
    for (const dz of [-0.03, 0.03]) root.add(mesh(cyl(0.022, 0.026, 0.08, 6), M.clay(), px, 1.84, pz - 0.35 + dz));
  }
  // columned porch with a team frieze under the pediment, and steps up to the doors
  for (const x of [-0.42, -0.14, 0.14, 0.42]) {
    root.add(mesh(box(0.11, 0.06, 0.11), M.dressedStone(), x, 0.2, front + 0.3));
    root.add(mesh(cyl(0.042, 0.05, 0.6, 10), M.dressedStone(), x, 0.52, front + 0.3));
    root.add(mesh(box(0.11, 0.05, 0.11), M.dressedStone(), x, 0.84, front + 0.3));
  }
  root.add(mesh(box(1.12, 0.08, 0.4), M.dressedStone(), 0, 0.9, front + 0.17));
  root.add(rot(mesh(prism(0.36, 1.12, 0.24), M.dressedStone(), 0, 0.94, front + 0.17), 0, Math.PI / 2, 0));
  root.add(mesh(box(1.0, 0.05, 0.02), tm, 0, 0.9, front + 0.375));
  root.add(rot(mesh(cyl(0.06, 0.06, 0.02, 12), M.gold(), 0, 1.03, front + 0.34), Math.PI / 2, 0, 0));
  for (let i = 0; i < 3; i++) root.add(mesh(box(1.1 - i * 0.08, 0.05, 0.14), M.dressedStone(), 0, 0.03 + i * 0.05, front + 0.55 - i * 0.1));
  root.add(mesh(box(0.3, 0.46, 0.02), M.darkWood(), 0, 0.4, front + 0.005));
  root.add(mesh(box(0.008, 0.44, 0.024), M.dark(), 0, 0.4, front + 0.006));
  root.add(mesh(new THREE.CircleGeometry(0.15, 8, 0, Math.PI), M.window(), 0, 0.63, front + 0.006)); // fanlight
  for (const x of [-0.27, 0.27]) {
    root.add(mesh(box(0.12, 0.3, 0.012), tm, x, 0.5, front + 0.012)); // banners
    addAll(root, [emblem(team, 0.1, 'l', x, 0.54, front + 0.02)]);
  }
  // clock tower rising from the ridge
  const tz = hz - 0.1;
  root.add(mesh(box(0.44, 1.25, 0.44), M.brick(), 0, 1.45, tz));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(mesh(box(0.05, 1.25, 0.05), M.dressedStone(), sx * 0.21, 1.45, tz + sz * 0.21));
  root.add(mesh(box(0.5, 0.06, 0.5), M.dressedStone(), 0, 2.1, tz));
  root.add(mesh(box(0.48, 0.04, 0.48), M.dressedStone(), 0, 1.62, tz));
  for (const [dx, dz, ry] of [[0, 0.225, 0], [0, -0.225, Math.PI], [0.225, 0, Math.PI / 2], [-0.225, 0, -Math.PI / 2]] as const) {
    const face = group(dx, 1.85, tz + dz,
      rot(mesh(cyl(0.14, 0.14, 0.02, 16), M.dressedStone(), 0, 0, 0), Math.PI / 2, 0, 0),
      rot(mesh(cyl(0.12, 0.12, 0.022, 16), M.white(), 0, 0, 0.002), Math.PI / 2, 0, 0),
      mesh(box(0.01, 0.09, 0.008), M.dark(), 0, 0.04, 0.016),
      rot(mesh(box(0.008, 0.07, 0.008), M.dark(), 0.025, 0.01, 0.016), 0, 0, -1.2));
    face.rotation.y = ry;
    face.add(mesh(box(0.05, 0.1, 0.02), M.window(), 0, -0.35, 0)); // a slit window under each face
    root.add(face);
  }
  // open belfry with corner pinnacles, a slate spire and a team pennant
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    root.add(mesh(box(0.06, 0.3, 0.06), M.dressedStone(), sx * 0.19, 2.28, tz + sz * 0.19));
    root.add(mesh(cone(0.04, 0.2, 4), M.slate(), sx * 0.22, 2.57, tz + sz * 0.22));
  }
  root.add(mesh(cyl(0.07, 0.09, 0.12, 10), M.bronze(), 0, 2.25, tz)); // bell
  root.add(mesh(box(0.48, 0.05, 0.48), M.dressedStone(), 0, 2.45, tz));
  root.add(rot(mesh(cone(0.3, 0.6, 4), M.slate(), 0, 2.77, tz), 0, Math.PI / 4, 0));
  root.add(mesh(sph(0.03, 8, 6), M.gold(), 0, 3.08, tz));
  root.add(mesh(cyl(0.006, 0.006, 0.25, 4), M.iron(), 0, 3.2, tz));
  root.add(mesh(prism(0.008, 0.06, 0.16), tm, 0.08, 3.27, tz).rotateZ(-Math.PI / 2));
  // forecourt: iron railings with a gate, flower beds, double gas lamps, a bronze statue, the flag
  const rz = 1.36;
  for (const s of [-1, 1]) {
    root.add(mesh(box(0.9, 0.02, 0.02), M.iron(), s * 0.85, 0.3, rz));
    root.add(mesh(box(0.9, 0.02, 0.02), M.iron(), s * 0.85, 0.12, rz));
    for (let i = 0; i <= 10; i++) root.add(mesh(cyl(0.006, 0.006, 0.28, 4), M.iron(), s * (0.4 + i * 0.09), 0.2, rz));
    root.add(mesh(box(0.07, 0.36, 0.07), M.dressedStone(), s * 0.37, 0.21, rz));
    root.add(mesh(sph(0.035, 8, 6), M.dressedStone(), s * 0.37, 0.42, rz));
    // flower bed along the front, edged in stone
    root.add(mesh(box(0.6, 0.06, 0.18), M.dressedStone(), s * 0.75, 0.08, front + 0.2));
    root.add(mesh(box(0.56, 0.05, 0.14), M.dirt(), s * 0.75, 0.1, front + 0.2));
    for (let i = 0; i < 6; i++) root.add(mesh(sph(0.035, 6, 4), i % 2 ? tm : mat('#4f7a32', { rough: 0.9 }), s * (0.52 + i * 0.09), 0.14, front + 0.2 + (i % 2 ? 0.02 : -0.02)));
    gasLamp(root, s * 0.37, 1.1, true);
  }
  // statue of the founder on a plinth
  root.add(mesh(box(0.2, 0.22, 0.2), M.dressedStone(), 0.85, 0.17, 0.95));
  root.add(mesh(box(0.24, 0.04, 0.24), M.dressedStone(), 0.85, 0.3, 0.95));
  root.add(mesh(cyl(0.04, 0.06, 0.18, 8), M.bronze(), 0.85, 0.41, 0.95));
  root.add(mesh(sph(0.035, 8, 6), M.bronze(), 0.85, 0.54, 0.95));
  root.add(rot(mesh(box(0.025, 0.14, 0.025), M.bronze(), 0.9, 0.52, 0.95), 0, 0, -0.6));
  hallFlag(root, parts, team, -0.95, 0, 0.95, 1.0);
  return { root, parts, height: 3.2 };
}

/** A small parked car facing +z. */
function parkedCar(root: THREE.Object3D, x: number, z: number, paint: Mat): void {
  root.add(mesh(box(0.2, 0.08, 0.4), paint, x, 0.1, z));
  root.add(mesh(box(0.18, 0.07, 0.2), M.glass(), x, 0.175, z - 0.03));
  root.add(mesh(box(0.17, 0.015, 0.19), paint, x, 0.215, z - 0.03));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(rot(mesh(cyl(0.04, 0.04, 0.03, 8), M.rubber(), x + sx * 0.1, 0.07, z + sz * 0.13), 0, 0, Math.PI / 2));
  for (const sx of [-1, 1]) root.add(mesh(box(0.04, 0.02, 0.01), M.lamp(), x + sx * 0.06, 0.11, z + 0.2));
}

/** A round concrete planter with a low-poly tree. */
function planterTree(root: THREE.Object3D, x: number, z: number, leaf: Mat): void {
  root.add(mesh(cyl(0.12, 0.11, 0.12, 8), M.lightConcrete(), x, 0.12, z));
  root.add(mesh(cyl(0.1, 0.1, 0.01, 8), M.dirt(), x, 0.18, z));
  root.add(mesh(cyl(0.015, 0.02, 0.25, 5), M.darkWood(), x, 0.3, z));
  root.add(mesh(gem(0.13, 1, 1.2, 1), leaf, x, 0.5, z));
}

/**
 * The Town Hall in the Modern age: a parliament. A long concrete chamber on a stepped podium, a deep
 * portico of tall square columns before a glass wall, a broad flight of steps, a team band along the
 * parapet, and a ribbed glass dome on a drum flying the flag. Out front: a reflecting pool, a row of
 * flags, planted trees and bollards.
 */
function townHallModern(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const leaf = mat('#4f8a3a', { rough: 0.9, flat: true });
  root.add(pad(3));
  kerb(root, 3);
  const bz = -0.6, bw = 2.4, bd = 1.4, by = 0.18, bh = 1.1, front = bz + bd / 2;
  const wx = 1.0, ww = 0.5, wh = 0.8, wz1 = front + 0.65; // forward wings framing the forecourt
  /** A row of tall glass windows with steel mullions on a face; `ry` turns it to face ±x / -z. */
  const winRow = (x0: number, x1: number, n: number, y: number, h: number, x: number, z: number, ry: number) => {
    const g = group(x, 0, z);
    g.rotation.y = ry;
    for (let i = 0; i < n; i++) {
      const wx0 = x0 + ((i + 0.5) * (x1 - x0)) / n;
      g.add(mesh(box(0.07, h, 0.02), M.glass(), wx0, y, 0.005));
      g.add(mesh(box(0.09, 0.02, 0.03), M.lightConcrete(), wx0, y - h / 2 - 0.01, 0.01));
    }
    root.add(g);
  };
  // podium and the two-storey chamber
  root.add(mesh(box(2.75, 0.12, 2.3), M.lightConcrete(), 0, 0.12, (bz - bd / 2 + wz1) / 2 - 0.02));
  root.add(mesh(box(bw, bh, bd), M.concrete(), 0, by + bh / 2, bz));
  root.add(mesh(box(bw + 0.06, 0.08, bd + 0.06), M.lightConcrete(), 0, by + bh + 0.04, bz)); // cornice
  root.add(mesh(box(bw + 0.07, 0.04, bd + 0.07), tm, 0, by + bh - 0.02, bz));
  root.add(mesh(box(bw + 0.03, 0.03, bd + 0.03), M.lightConcrete(), 0, by + 0.55, bz)); // floor band
  for (const y of [by + 0.3, by + 0.8]) {
    winRow(-1.05, 1.05, 9, y, 0.36, 0, bz - bd / 2, Math.PI); // back
    for (const sd of [-1, 1]) winRow(-0.6, 0.6, 5, y, 0.36, sd * bw / 2, bz, sd * Math.PI / 2); // ends
  }
  // the wings: a storey lower, each with a team band, windows on every open face
  for (const sd of [-1, 1]) {
    const x = sd * wx, zc = (front + wz1) / 2, d = wz1 - front + 0.02;
    root.add(mesh(box(ww, wh, d), M.concrete(), x, by + wh / 2, zc));
    root.add(mesh(box(ww + 0.06, 0.07, d + 0.06), M.lightConcrete(), x, by + wh + 0.035, zc));
    root.add(mesh(box(ww + 0.07, 0.035, d + 0.07), tm, x, by + wh - 0.02, zc));
    for (const y of [by + 0.24, by + 0.58]) {
      winRow(-0.18, 0.18, 3, y, 0.26, x, wz1, 0); // front
      winRow(-0.27, 0.27, 4, y, 0.26, x - sd * ww / 2, zc, -sd * Math.PI / 2); // facing the forecourt
      winRow(-0.27, 0.27, 4, y, 0.26, x + sd * ww / 2, zc, sd * Math.PI / 2); // outside
    }
    roofKit(root, x - 0.08, by + wh + 0.07, zc);
  }
  // portico: a glass wall recessed behind tall columns, the roof slab and a team emblem over it
  const pw = 1.2, ch = bh - 0.14;
  root.add(mesh(box(pw, ch - 0.05, 0.02), M.glass(), 0, by + (ch - 0.05) / 2, front + 0.005));
  for (let i = 0; i <= 6; i++) root.add(mesh(box(0.015, ch - 0.05, 0.03), M.darkSteel(), -pw / 2 + (i * pw) / 6, by + (ch - 0.05) / 2, front + 0.01));
  for (let i = 0; i < 7; i++) root.add(mesh(box(0.09, ch, 0.09), M.lightConcrete(), -0.6 + i * 0.2, by + ch / 2, front + 0.26));
  root.add(mesh(box(1.38, 0.12, 0.4), M.lightConcrete(), 0, by + ch + 0.06, front + 0.17));
  root.add(mesh(box(1.4, 0.03, 0.41), tm, 0, by + ch - 0.005, front + 0.17));
  root.add(rot(mesh(cyl(0.11, 0.11, 0.02, 16), tm, 0, by + ch + 0.06, front + 0.375), Math.PI / 2, 0, 0));
  addAll(root, [emblem(team, 0.17, 'l', 0, by + ch + 0.06, front + 0.387)]);
  // a broad flight of steps between the wings
  for (let i = 0; i < 4; i++) root.add(mesh(box(1.36, 0.04, 0.1), M.lightConcrete(), 0, 0.08 + i * 0.03, front + 0.66 - i * 0.08));
  // the dome: a tall drum ringed with windows, a ribbed glass dome, a steel lantern and the flag
  const dy = by + bh + 0.08, dr = 0.56, drumH = 0.38, db = dy + drumH;
  root.add(mesh(cyl(dr + 0.1, dr + 0.12, 0.06, 24), M.lightConcrete(), 0, dy + 0.03, bz));
  root.add(mesh(cyl(dr + 0.04, dr + 0.06, drumH, 24), M.lightConcrete(), 0, dy + drumH / 2, bz));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, r = dr + 0.055;
    root.add(rot(mesh(box(0.07, drumH * 0.55, 0.02), M.glass(), Math.sin(a) * r, dy + drumH * 0.5, bz + Math.cos(a) * r), 0, a, 0));
  }
  root.add(mesh(cyl(dr + 0.06, dr + 0.06, 0.035, 24), tm, 0, db - 0.01, bz));
  root.add(mesh(dome(dr), M.glass(), 0, db, bz));
  for (let i = 0; i < 8; i++) root.add(rot(mesh(torus(dr + 0.005, 0.012, Math.PI, 3, 16), M.steel(), 0, db, bz), 0, (i / 8) * Math.PI, 0));
  root.add(mesh(torus(dr * 0.72, 0.01, Math.PI * 2, 3, 20).clone().rotateX(Math.PI / 2), M.steel(), 0, db + dr * 0.69, bz));
  root.add(mesh(cyl(0.07, 0.08, 0.14, 10), M.steel(), 0, db + dr + 0.05, bz));
  root.add(mesh(cone(0.09, 0.08, 10), M.darkSteel(), 0, db + dr + 0.16, bz));
  hallFlag(root, parts, team, 0, db + dr + 0.18, bz, 0.5);
  // rooftop plant hidden behind the cornice at each end
  for (const sd of [-1, 1]) roofKit(root, sd * 0.88, by + bh + 0.08, bz - 0.3);
  // reflecting pool, flags, trees, bollards
  root.add(mesh(box(1.0, 0.05, 0.22), M.lightConcrete(), 0, 0.085, 1.2));
  root.add(mesh(box(0.94, 0.01, 0.16), M.glass(), 0, 0.11, 1.2));
  for (let i = 0; i < 3; i++) {
    root.add(mesh(cyl(0.01, 0.012, 0.9, 6), M.steel(), -1.05 + i * 0.16, 0.5, 0.95));
    root.add(mesh(box(0.008, 0.12, 0.14), i === 1 ? M.white() : tm, -1.05 + i * 0.16, 0.88, 1.02));
  }
  for (const s of [-1, 1]) {
    root.add(mesh(cyl(0.01, 0.012, 0.9, 6), M.steel(), s * 0.98 + 0.07, 0.5, 0.95));
    root.add(mesh(box(0.008, 0.12, 0.14), tm, s * 0.98 + 0.07, 0.88, 1.02));
  }
  for (const [x, z] of [[-0.85, 1.25], [0.85, 1.25]] as const) planterTree(root, x, z, leaf);
  for (let i = 0; i < 6; i++) root.add(mesh(cyl(0.02, 0.02, 0.12, 6), M.darkSteel(), -0.62 + i * 0.25, 0.12, 1.42));
  return { root, parts, height: db + dr + 0.8 };
}

// ---------------------------------------------------------------- age-specific yards (Lumber Mill, Resource Drop, Barracks, Hospital)

/** An Industrial yard: a cobbled pad with a dressed-stone kerb. */
function cobbles(root: THREE.Object3D, s: number): void {
  const p = pad(s);
  p.material = M.darkStone();
  root.add(p);
  const e = s / 2 - 0.05;
  for (const side of [-1, 1]) {
    root.add(mesh(box(s - 0.04, 0.08, 0.04), M.dressedStone(), 0, 0.04, side * e));
    root.add(mesh(box(0.04, 0.08, s - 0.04), M.dressedStone(), side * e, 0.04, 0));
  }
}

/** A brick shed with a slate roof (ridge along x) and a team band under the eaves, front facing +z. */
function brickShed(root: THREE.Object3D, tm: Mat, x: number, z: number, w: number, h: number, d: number, roofH = 0.28): void {
  root.add(mesh(box(w, h, d), M.brick(), x, 0.06 + h / 2, z));
  root.add(mesh(box(w + 0.03, 0.05, d + 0.03), M.dressedStone(), x, 0.085, z)); // plinth
  root.add(mesh(box(w + 0.02, 0.04, 0.02), tm, x, 0.06 + h - 0.04, z + d / 2 + 0.005));
  const slope = Math.hypot(d / 2 + 0.06, roofH), ang = Math.atan2(roofH, d / 2 + 0.06);
  for (const s of [-1, 1]) root.add(rot(mesh(box(w + 0.1, 0.035, slope), M.slate(), x, 0.06 + h + roofH / 2, z + s * (d / 4 + 0.03)), s * ang, 0, 0));
  for (const s of [-1, 1]) root.add(mesh(prism(0.02, d, roofH), M.brick(), x + s * (w / 2 - 0.01), 0.06 + h, z));
}

/** Railway track along x: two iron rails on wooden sleepers. */
function rails(root: THREE.Object3D, x0: number, x1: number, z: number): void {
  for (const s of [-1, 1]) root.add(mesh(box(x1 - x0, 0.025, 0.02), M.iron(), (x0 + x1) / 2, 0.085, z + s * 0.07));
  const n = Math.round((x1 - x0) / 0.12);
  for (let i = 0; i <= n; i++) root.add(mesh(box(0.05, 0.02, 0.22), M.darkWood(), x0 + (i * (x1 - x0)) / n, 0.07, z));
}

/** A stack of cut logs along x, cut ends lighter, in tiers. */
function logStack(root: THREE.Object3D, x: number, z: number, len: number, rows: number, r = 0.065): void {
  const end = mat('#c8a070', { rough: 0.9 });
  for (let t = 0; t < rows; t++) for (let i = 0; i < rows - t; i++) {
    const zz = z + (i - (rows - t - 1) / 2) * r * 2, y = 0.06 + r + t * r * 1.7;
    root.add(along(mesh(cyl(r, r, len, 8), M.log(), x, y, zz)));
    for (const s of [-1, 1]) root.add(along(mesh(cyl(r * 0.85, r * 0.85, 0.01, 8), end, x + s * (len / 2 + 0.002), y, zz)));
  }
}

/** Sawn planks in a bundle with two team straps. */
function plankBundle(root: THREE.Object3D, tm: Mat, x: number, z: number, layers = 4): void {
  for (let i = 0; i < layers; i++) root.add(mesh(box(0.5, 0.04, 0.2), i % 2 ? M.wood() : mat('#b58a58', { rough: 0.9, tex: 'wood' }), x, 0.08 + i * 0.042, z));
  for (const dx of [-0.15, 0.15]) root.add(mesh(box(0.025, layers * 0.042 + 0.01, 0.21), tm, x + dx, 0.06 + (layers * 0.042) / 2, z));
}

/**
 * Lumber Mill, Industrial: a steam sawmill. A brick engine house with a tall round chimney (`flue0`)
 * and a spinning iron flywheel (`sails`) belted to a circular saw under an open lean-to, a log wagon
 * on rails, and bundles of planks.
 */
function steamSawmill(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  cobbles(root, 2);
  brickShed(root, tm, -0.4, -0.45, 0.95, 0.5, 0.65);
  root.add(mesh(box(0.3, 0.36, 0.02), M.darkWood(), -0.55, 0.24, -0.12));
  windows(root, -0.2, -0.1, 1, 0.38, -0.115, 0.12, 0.14);
  // the chimney
  root.add(mesh(cyl(0.1, 0.13, 1.45, 12), M.brick(), -0.75, 0.78, -0.65));
  root.add(mesh(cyl(0.12, 0.12, 0.06, 12), M.iron(), -0.75, 1.5, -0.65));
  const flue = new THREE.Object3D();
  flue.position.set(-0.75, 1.54, -0.65);
  root.add(flue);
  parts.flue0 = flue;
  // the flywheel against the engine house's side
  const fly = group(0.2, 0.42, -0.25);
  fly.rotation.y = Math.PI / 2;
  fly.add(mesh(torus(0.3, 0.035, Math.PI * 2, 4, 20), M.iron()));
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Group();
    spoke.rotation.z = (i / 6) * Math.PI * 2;
    spoke.add(mesh(box(0.03, 0.3, 0.025), M.iron(), 0, 0.15, 0));
    fly.add(spoke);
  }
  fly.add(mesh(cyl(0.06, 0.06, 0.06, 10).clone().rotateX(Math.PI / 2), tm));
  parts.sails = fly;
  root.add(fly);
  root.add(mesh(box(0.06, 0.42, 0.06), M.iron(), 0.28, 0.27, -0.25));
  root.add(along(mesh(cyl(0.025, 0.025, 0.22, 8), M.iron(), 0.175, 0.42, -0.25)));
  // the saw shed: an open lean-to on iron posts with a saw bench, the belt running out to it
  for (const [x, z, h] of [[0.35, -0.85, 0.75], [0.9, -0.85, 0.75], [0.35, -0.05, 0.55], [0.9, -0.05, 0.55]] as const) root.add(mesh(box(0.04, h, 0.04), M.iron(), x, 0.06 + h / 2, z));
  root.add(rot(mesh(box(0.66, 0.03, 0.95), M.slate(), 0.62, 0.74, -0.45), Math.atan2(0.2, 0.8), 0, 0));
  root.add(mesh(box(0.5, 0.06, 0.24), M.wood(), 0.62, 0.3, -0.45));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(mesh(box(0.04, 0.22, 0.04), M.darkWood(), 0.62 + sx * 0.2, 0.17, -0.45 + sz * 0.09));
  root.add(mesh(cyl(0.11, 0.11, 0.01, 16).clone().rotateX(Math.PI / 2), M.steel(), 0.62, 0.36, -0.45));
  root.add(along(mesh(cyl(0.05, 0.05, 0.4, 8), M.log(), 0.62, 0.38, -0.36)));
  root.add(rod([0.2, 0.62, -0.25], [0.6, 0.36, -0.5], 0.01, M.leather(), 4));
  root.add(rod([0.2, 0.22, -0.25], [0.6, 0.3, -0.5], 0.01, M.leather(), 4));
  // a log wagon on rails, logs waiting, sawn planks
  rails(root, -0.95, 0.95, 0.35);
  const wag = group(-0.35, 0, 0.35);
  wag.add(mesh(box(0.5, 0.05, 0.24), M.darkWood(), 0, 0.15, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wag.add(rot(mesh(cyl(0.045, 0.045, 0.02, 10), M.iron(), sx * 0.16, 0.12, sz * 0.08), Math.PI / 2, 0, 0));
  for (const sx of [-1, 1]) wag.add(mesh(box(0.025, 0.2, 0.025), M.iron(), sx * 0.22, 0.25, 0.12));
  for (const [y, z] of [[0.22, -0.06], [0.22, 0.06], [0.32, 0]] as const) wag.add(along(mesh(cyl(0.055, 0.055, 0.5, 8), M.log(), 0, y, z)));
  root.add(wag);
  logStack(root, -0.45, 0.72, 0.8, 3);
  plankBundle(root, tm, 0.55, 0.7);
  gasLamp(root, 0.88, 0.88);
  return { root, parts, height: 1.6 };
}

/**
 * Lumber Mill, Modern: a steel-clad sawmill shed with a roller door, a dust cyclone on the roof,
 * an infeed conveyor from the log deck, a yellow log loader, and strapped lumber bundles.
 */
function modernSawmill(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const clad = mat('#8f9ca6', { rough: 0.5, metal: 0.5, tex: 'metal' });
  root.add(pad(2));
  kerb(root, 2);
  // the shed: ribbed cladding, a shallow roof, a roller door under a team band
  const sx = -0.3, sz = -0.42, w = 1.15, h = 0.6, d = 0.8;
  root.add(mesh(box(w, h, d), clad, sx, 0.06 + h / 2, sz));
  for (let i = 0; i <= 10; i++) root.add(mesh(box(0.012, h, d + 0.012), M.steel(), sx - w / 2 + (i * w) / 10, 0.06 + h / 2, sz));
  for (const s of [-1, 1]) root.add(rot(mesh(box(w + 0.08, 0.035, d / 2 + 0.06), M.metalRoof(), sx, 0.06 + h + 0.06, sz + s * (d / 4 + 0.02)), s * 0.28, 0, 0));
  root.add(mesh(box(0.42, 0.42, 0.02), M.darkSteel(), sx - 0.2, 0.27, sz + d / 2 + 0.01));
  for (let i = 0; i < 7; i++) root.add(mesh(box(0.42, 0.008, 0.025), M.steel(), sx - 0.2, 0.08 + i * 0.06, sz + d / 2 + 0.012));
  root.add(mesh(box(w + 0.01, 0.06, 0.02), tm, sx, 0.06 + h - 0.06, sz + d / 2 + 0.01));
  windows(root, sx + 0.25, sx + 0.45, 2, 0.4, sz + d / 2 + 0.01, 0.12, 0.08);
  // the dust cyclone and its duct on the roof
  root.add(mesh(cyl(0.11, 0.11, 0.22, 12), M.steel(), sx + 0.35, h + 0.42, sz - 0.15));
  root.add(mesh(cone(0.11, 0.2, 12), M.steel(), sx + 0.35, h + 0.21, sz - 0.15).rotateX(Math.PI));
  root.add(mesh(cyl(0.03, 0.03, 0.18, 8), M.steel(), sx + 0.35, h + 0.62, sz - 0.15));
  for (const [x, z] of [[-0.09, -0.09], [0.09, -0.09], [-0.09, 0.09], [0.09, 0.09]]) root.add(mesh(box(0.02, 0.3, 0.02), M.darkSteel(), sx + 0.35 + x, h + 0.2, sz - 0.15 + z));
  root.add(rod([sx + 0.35, h + 0.5, sz - 0.04], [sx - 0.1, h + 0.14, sz + 0.05], 0.035, M.steel(), 8));
  // infeed conveyor from the log deck up into the shed's side
  root.add(rod([0.75, 0.16, 0.25], [0.3, 0.42, -0.3], 0.06, M.darkSteel(), 6));
  root.add(rod([0.78, 0.2, 0.25], [0.33, 0.46, -0.3], 0.012, M.hazard(), 4));
  for (const [x, z] of [[0.7, 0.18], [0.5, -0.06]]) root.add(mesh(box(0.04, 0.2, 0.04), M.darkSteel(), x, 0.15, z));
  // the log loader: tracked base, cab, boom and grapple
  const lx = 0.62, lz = -0.62;
  for (const s of [-1, 1]) root.add(mesh(box(0.34, 0.08, 0.08), M.rubber(), lx, 0.1, lz + s * 0.1));
  root.add(mesh(box(0.3, 0.12, 0.24), M.hazard(), lx, 0.2, lz));
  root.add(mesh(box(0.14, 0.14, 0.14), M.glass(), lx - 0.06, 0.33, lz + 0.04));
  root.add(mesh(box(0.15, 0.02, 0.15), M.hazard(), lx - 0.06, 0.41, lz + 0.04));
  root.add(rod([lx + 0.06, 0.3, lz - 0.05], [lx + 0.05, 0.72, lz + 0.35], 0.03, M.hazard(), 6));
  root.add(rod([lx + 0.05, 0.72, lz + 0.35], [lx + 0.05, 0.42, lz + 0.62], 0.022, M.hazard(), 6));
  for (const s of [-1, 1]) root.add(rot(mesh(box(0.02, 0.14, 0.02), M.darkSteel(), lx + 0.05 + s * 0.05, 0.34, lz + 0.62), 0, 0, s * 0.4));
  // the log deck and lumber bundles
  logStack(root, -0.4, 0.62, 1.0, 3, 0.06);
  plankBundle(root, tm, 0.55, 0.72, 5);
  root.add(mesh(box(0.5, 0.06, 0.2), M.wood(), 0.55, 0.07, 0.48));
  return { root, parts, height: 1.45 };
}

/**
 * Resource Drop, Industrial: a brick goods shed with a stone loading platform, an ore wagon on rails,
 * an iron jib crane, and ore and timber waiting to be carted off.
 */
function brickDepot(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  cobbles(root, 2);
  brickShed(root, tm, -0.2, -0.55, 1.2, 0.45, 0.55, 0.24);
  for (const x of [-0.5, 0.1]) {
    root.add(mesh(box(0.3, 0.32, 0.02), M.dark(), x, 0.26, -0.27));
    root.add(mesh(box(0.34, 0.03, 0.03), M.dressedStone(), x, 0.43, -0.265));
  }
  windows(root, -0.2, -0.2, 1, 0.33, -0.27, 0.1, 0.12);
  // loading platform along the front
  root.add(mesh(box(1.3, 0.14, 0.24), M.dressedStone(), -0.2, 0.13, -0.15));
  for (const [x, s] of [[-0.75, 0.13], [-0.6, 0.11]] as const) {
    root.add(mesh(box(s, s, s), M.wood(), x, 0.2 + s / 2, -0.17));
    root.add(mesh(box(s + 0.005, 0.015, s + 0.005), M.darkWood(), x, 0.2 + s / 2, -0.17));
  }
  for (const x of [0.25, 0.35]) root.add(mesh(lathe([[0, 0], [0.05, 0], [0.06, 0.06], [0.05, 0.12], [0, 0.12]], 10), M.wood(), x, 0.2, -0.15));
  // rails and an iron ore wagon
  rails(root, -0.95, 0.95, 0.2);
  const wag = group(-0.35, 0, 0.2);
  wag.add(mesh(lathe([[0.0, 0], [0.12, 0], [0.18, 0.18], [0.0, 0.18]], 4), M.iron(), 0, 0.12, 0).rotateY(Math.PI / 4));
  wag.add(scl(mesh(sph(0.15, 10, 6), M.ore(), 0, 0.3, 0), 1, 0.4, 0.8));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wag.add(rot(mesh(cyl(0.045, 0.045, 0.02, 10), M.iron(), sx * 0.12, 0.12, sz * 0.08), Math.PI / 2, 0, 0));
  wag.add(mesh(box(0.3, 0.03, 0.18), M.darkWood(), 0, 0.13, 0));
  root.add(wag);
  // jib crane: an iron post, a braced arm and a hook over the wagon
  root.add(mesh(cyl(0.035, 0.05, 1.0, 8), M.iron(), 0.55, 0.56, -0.05));
  root.add(rod([0.55, 1.0, -0.05], [0.12, 0.98, 0.2], 0.022, M.iron(), 5));
  root.add(rod([0.55, 0.7, -0.05], [0.25, 0.98, 0.15], 0.014, M.iron(), 4));
  root.add(mesh(cyl(0.004, 0.004, 0.42, 4), M.dark(), 0.15, 0.77, 0.2));
  root.add(mesh(box(0.04, 0.05, 0.04), M.darkSteel(), 0.15, 0.55, 0.2));
  root.add(rot(mesh(cyl(0.06, 0.06, 0.03, 10), M.darkSteel(), 0.55, 0.4, 0.0), Math.PI / 2, 0, 0));
  // ore heap and timber in the yard, a gas lamp
  root.add(scl(mesh(sph(0.24, 10, 6), M.ore(), 0.55, 0.06, 0.62), 1.2, 0.55, 1));
  root.add(scl(mesh(sph(0.12, 8, 6), M.ore(), 0.3, 0.05, 0.75), 1.2, 0.5, 1));
  logStack(root, -0.45, 0.68, 0.7, 2, 0.07);
  gasLamp(root, 0.85, 0.2);
  return { root, parts, height: 1.1 };
}

/**
 * Refinery, Industrial: an ironworks. A brick blast furnace bound in iron hoops on a stone base, with a
 * charging gallery on top reached by an inclined hoist, two riveted iron hot-blast stoves piped into it,
 * a glowing tap hole over a casting bed, a brick engine house and a tall chimney (`flue0` smokes).
 * Out front, where ore comes in: a railway siding with an ore wagon, an ore heap and stacked pig iron.
 */
function ironworks(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  cobbles(root, 3);
  // the blast furnace
  const fx = 0.35, fz = -0.45;
  root.add(mesh(box(0.8, 0.26, 0.8), M.dressedStone(), fx, 0.19, fz));
  root.add(mesh(turned([[0.001, 0], [0.36, 0], [0.34, 0.35], [0.26, 0.95], [0.001, 0.95]], 12), M.brick(), fx, 0.32, fz));
  for (const y of [0.1, 0.32, 0.54, 0.76]) root.add(mesh(torus(0.355 - y * 0.1, 0.014, Math.PI * 2, 3, 14), M.iron(), fx, 0.32 + y, fz).rotateX(Math.PI / 2));
  root.add(mesh(cyl(0.29, 0.29, 0.05, 12), tm, fx, 1.0, fz));
  // charging gallery on top: an iron deck with railings and the throat's cone
  root.add(mesh(box(0.72, 0.04, 0.72), M.iron(), fx, 1.29, fz));
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) root.add(mesh(box(0.035, 1.0, 0.035), M.iron(), fx + dx * 0.33, 0.8, fz + dz * 0.33));
  for (const s of [-1, 1]) {
    root.add(mesh(box(0.72, 0.02, 0.02), M.iron(), fx, 1.42, fz + s * 0.35));
    root.add(mesh(box(0.02, 0.02, 0.72), M.iron(), fx + s * 0.35, 1.42, fz));
  }
  root.add(mesh(cone(0.16, 0.22, 10), M.iron(), fx, 1.42, fz));
  root.add(mesh(cyl(0.05, 0.05, 0.25, 8), M.iron(), fx, 1.6, fz));
  // the tap hole glowing over a sand casting bed with ember runnels
  root.add(mesh(box(0.2, 0.14, 0.06), M.ember(), fx, 0.36, fz + 0.36));
  root.add(mesh(box(0.3, 0.05, 0.08), M.dressedStone(), fx, 0.46, fz + 0.37));
  root.add(mesh(box(0.55, 0.03, 0.45), M.dirt(), fx, 0.075, 0.1));
  root.add(mesh(box(0.05, 0.035, 0.42), M.ember(), fx, 0.08, 0.1));
  for (const z of [0.0, 0.12, 0.24]) root.add(mesh(box(0.44, 0.035, 0.035), M.ember(), fx, 0.08, z));
  // hot-blast stoves: riveted iron cylinders with domed tops, team bands, piped into the furnace
  for (const z of [-1.0, -0.45]) {
    const x = 1.1;
    root.add(mesh(cyl(0.18, 0.2, 0.08, 14), M.dressedStone(), x, 0.1, z));
    root.add(mesh(cyl(0.17, 0.17, 1.05, 14), M.iron(), x, 0.66, z));
    root.add(mesh(dome(0.17), M.iron(), x, 1.18, z));
    root.add(mesh(cyl(0.175, 0.175, 0.05, 14), tm, x, 0.95, z));
    for (const y of [0.35, 0.65]) root.add(mesh(cyl(0.176, 0.176, 0.015, 14), M.darkSteel(), x, y, z));
    root.add(rod([x - 0.17, 0.55, z], [fx + 0.3, 0.55, fz + (z - fz) * 0.3], 0.035, M.darkSteel(), 8));
  }
  root.add(rod([1.1, 1.3, -1.0], [1.1, 1.3, -0.45], 0.03, M.darkSteel(), 8));
  // inclined hoist: two iron rails from the yard up to the gallery, with a skip on them
  for (const s of [-1, 1]) root.add(rod([-0.5, 0.1, -0.1 + s * 0.08], [fx - 0.3, 1.3, fz + s * 0.08], 0.018, M.iron(), 5));
  for (let i = 1; i < 6; i++) {
    const t = i / 6, x = -0.5 + (fx - 0.3 + 0.5) * t, y = 0.1 + 1.2 * t, z = -0.1 + (fz + 0.1) * t;
    root.add(mesh(box(0.025, 0.025, 0.2), M.iron(), x, y, z));
    root.add(rod([x, y, z], [x, 0.06, z], 0.012, M.iron(), 4));
  }
  root.add(rot(mesh(box(0.14, 0.1, 0.14), M.darkSteel(), -0.2, 0.55, -0.22), 0, 0, Math.atan2(1.2, fx + 0.2)));
  // engine house and chimney
  brickShed(root, tm, -0.75, -0.95, 0.95, 0.55, 0.6);
  root.add(mesh(box(0.26, 0.34, 0.02), M.darkWood(), -0.95, 0.23, -0.645));
  windows(root, -0.6, -0.4, 2, 0.36, -0.64, 0.1, 0.14);
  root.add(mesh(cyl(0.1, 0.14, 1.85, 12), M.brick(), -1.2, 1.0, -1.2));
  root.add(mesh(cyl(0.145, 0.145, 0.1, 12), M.dressedStone(), -1.2, 0.12, -1.2));
  for (const y of [1.55, 1.75]) root.add(mesh(cyl(0.106, 0.106, 0.04, 12), M.iron(), -1.2, y, -1.2));
  root.add(mesh(cyl(0.125, 0.11, 0.06, 12), M.iron(), -1.2, 1.94, -1.2));
  const flue = new THREE.Object3D();
  flue.position.set(-1.2, 1.98, -1.2);
  root.add(flue);
  parts.flue0 = flue;
  // the siding out front: rails, an ore wagon, an ore heap, pig iron and a gas lamp
  rails(root, -1.35, 1.35, 0.95);
  const wag = group(-0.45, 0, 0.95);
  wag.add(mesh(lathe([[0.0, 0], [0.12, 0], [0.18, 0.18], [0.0, 0.18]], 4), M.iron(), 0, 0.12, 0).rotateY(Math.PI / 4));
  wag.add(scl(mesh(sph(0.15, 10, 6), M.ore(), 0, 0.3, 0), 1, 0.4, 0.8));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wag.add(rot(mesh(cyl(0.045, 0.045, 0.02, 10), M.iron(), sx * 0.12, 0.12, sz * 0.08), Math.PI / 2, 0, 0));
  wag.add(mesh(box(0.3, 0.03, 0.18), M.darkWood(), 0, 0.13, 0));
  root.add(wag);
  root.add(scl(mesh(sph(0.3, 10, 6), M.ore(), -0.85, 0.06, 0.4), 1.3, 0.5, 1));
  root.add(scl(mesh(sph(0.14, 8, 6), M.ore(), -0.45, 0.05, 0.45), 1.2, 0.5, 1));
  for (let t = 0; t < 3; t++) for (let i = 0; i < 3 - t; i++) root.add(mesh(box(0.26, 0.04, 0.06), M.darkSteel(), 0.95, 0.08 + t * 0.042, 0.35 + (i - (2 - t) / 2) * 0.08));
  gasLamp(root, 1.3, 0.6);
  return { root, parts, height: 1.6 };
}

/** A shipping container along x: corrugated sides, doors at +x. */
function container(root: THREE.Object3D, paint: Mat, x: number, y: number, z: number, len = 0.6, a = 0): void {
  const g = group(x, y, z);
  g.rotation.y = a;
  g.add(mesh(box(len, 0.22, 0.22), paint, 0, 0.11, 0));
  for (let i = 0; i < Math.round(len / 0.05); i++) for (const s of [-1, 1]) g.add(mesh(box(0.012, 0.2, 0.01), paint, -len / 2 + 0.03 + i * 0.05, 0.11, s * 0.112));
  for (const s of [-1, 1]) g.add(mesh(box(0.01, 0.2, 0.01), M.darkSteel(), len / 2 + 0.003, 0.11, s * 0.04));
  for (const s of [-1, 1]) g.add(mesh(box(len + 0.01, 0.015, 0.225), M.darkSteel(), 0, 0.11 + s * 0.105, 0));
  root.add(g);
}

/**
 * Resource Drop, Modern: a steel portal canopy over a concrete ore bunker, stacked shipping containers,
 * a forklift with a pallet, and an ore heap.
 */
function modernDepot(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  // the canopy on four steel columns, a team fascia, and the ore bunker under it
  const cx = -0.3, cz = -0.35;
  for (const [x, z] of [[-0.55, -0.4], [0.55, -0.4], [-0.55, 0.4], [0.55, 0.4]]) root.add(mesh(box(0.05, 0.7, 0.05), M.darkSteel(), cx + x, 0.41, cz + z));
  root.add(rot(mesh(box(1.25, 0.04, 0.95), M.metalRoof(), cx, 0.78, cz), 0.06, 0, 0));
  root.add(mesh(box(1.25, 0.08, 0.02), tm, cx, 0.74, cz + 0.48));
  for (const s of [-1, 1]) root.add(mesh(box(0.02, 0.08, 0.95), tm, cx + s * 0.625, 0.76, cz));
  root.add(mesh(box(0.8, 0.22, 0.5), M.concrete(), cx, 0.17, cz - 0.05));
  root.add(mesh(box(0.7, 0.02, 0.4), M.dark(), cx, 0.285, cz - 0.05));
  root.add(scl(mesh(sph(0.22, 10, 6), M.ore(), cx, 0.27, cz - 0.05), 1.4, 0.4, 0.8));
  for (let i = 0; i < 6; i++) root.add(rot(mesh(box(0.1, 0.025, 0.012), i % 2 ? M.dark() : M.hazard(), cx - 0.28 + i * 0.11, 0.25, cz + 0.205), 0, 0, 0.6));
  // stacked containers along the right
  container(root, tm, 0.65, 0.06, -0.55, 0.6, Math.PI / 2);
  container(root, M.white(), 0.65, 0.28, -0.55, 0.6, Math.PI / 2);
  container(root, mat('#b0442c', { rough: 0.7, metal: 0.3 }), 0.4, 0.06, -0.55, 0.6, Math.PI / 2);
  // a forklift with a pallet of crates
  const fx = 0.2, fz = 0.45;
  root.add(mesh(box(0.22, 0.1, 0.16), M.hazard(), fx, 0.13, fz));
  root.add(mesh(box(0.1, 0.06, 0.15), M.darkSteel(), fx + 0.07, 0.21, fz));
  for (const s of [-1, 1]) root.add(mesh(box(0.012, 0.18, 0.012), M.dark(), fx - 0.02, 0.27, fz + s * 0.07));
  root.add(mesh(box(0.1, 0.012, 0.15), M.dark(), fx - 0.02, 0.36, fz));
  for (const s of [-1, 1]) root.add(mesh(box(0.02, 0.34, 0.02), M.darkSteel(), fx - 0.12, 0.25, fz + s * 0.05));
  for (const s of [-1, 1]) root.add(mesh(box(0.16, 0.012, 0.03), M.darkSteel(), fx - 0.21, 0.09, fz + s * 0.04));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(rot(mesh(cyl(0.035, 0.035, 0.025, 8), M.rubber(), fx + sx * 0.07, 0.095, fz + sz * 0.085), Math.PI / 2, 0, 0));
  root.add(mesh(box(0.2, 0.03, 0.2), M.wood(), fx - 0.24, 0.12, fz));
  for (const [dx, dz] of [[-0.04, -0.04], [0.04, -0.04], [0, 0.05]]) root.add(mesh(box(0.08, 0.08, 0.08), M.wood(), fx - 0.24 + dx, 0.175, fz + dz));
  // ore heap and a log bundle
  root.add(scl(mesh(sph(0.22, 10, 6), M.ore(), -0.55, 0.06, 0.55), 1.3, 0.55, 1));
  logStack(root, 0.6, 0.15, 0.55, 2, 0.06);
  return { root, parts, height: 1.0 };
}

/**
 * Barracks, Modern: a two-storey concrete barrack block with a glass entrance under a team canopy,
 * rooftop plant and a radio mast, a sentry box with a boom gate, jersey barriers and a flag.
 */
function modernBarracks(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  root.add(pad(2));
  kerb(root, 2);
  const bx = -0.15, bz = -0.42, w = 1.45, h = 0.78, d = 0.7, front = bz + d / 2 + 0.005;
  root.add(mesh(box(w, h, d), M.concrete(), bx, 0.06 + h / 2, bz));
  root.add(mesh(box(w + 0.04, 0.06, d + 0.04), M.lightConcrete(), bx, 0.06 + h + 0.03, bz)); // parapet
  root.add(mesh(box(w + 0.01, 0.03, d + 0.01), mat('#9a968c', { rough: 0.95, tex: 'concrete' }), bx, 0.06 + h * 0.5, bz)); // floor band
  for (const y of [0.25, 0.62]) {
    windows(root, bx - 0.55, bx - 0.15, 3, y, front, 0.1, 0.1);
    windows(root, bx + 0.25, bx + 0.6, 3, y, front, 0.1, 0.1);
  }
  // glass entrance with a team canopy
  root.add(mesh(box(0.24, 0.3, 0.02), M.glass(), bx + 0.05, 0.21, front + 0.005));
  root.add(mesh(box(0.012, 0.3, 0.03), M.darkSteel(), bx + 0.05, 0.21, front + 0.01));
  root.add(mesh(box(0.4, 0.035, 0.22), tm, bx + 0.05, 0.4, front + 0.11));
  for (const s of [-1, 1]) root.add(mesh(cyl(0.012, 0.012, 0.34, 6), M.steel(), bx + 0.05 + s * 0.17, 0.23, front + 0.2));
  root.add(mesh(box(0.3, 0.03, 0.12), M.lightConcrete(), bx + 0.05, 0.075, front + 0.06));
  root.add(rot(mesh(cyl(0.07, 0.07, 0.015, 12), tm, bx - 0.35, 0.62, front + 0.01), Math.PI / 2, 0, 0)); // crest on the upper floor... over the windows' gap
  addAll(root, [emblem(team, 0.11, 'l', bx - 0.35, 0.62, front + 0.019)]);
  // roof: plant, a stair hut, a radio mast
  roofKit(root, bx - 0.3, 0.06 + h + 0.06, bz - 0.1);
  root.add(mesh(box(0.25, 0.18, 0.22), M.lightConcrete(), bx + 0.45, 0.06 + h + 0.15, bz - 0.1));
  root.add(mesh(cyl(0.008, 0.012, 0.6, 5), M.steel(), bx + 0.45, 0.06 + h + 0.54, bz - 0.1));
  root.add(mesh(sph(0.02, 6, 4), M.redLamp(), bx + 0.45, 0.06 + h + 0.85, bz - 0.1));
  // sentry box and boom gate at the corner
  const gx = 0.7, gz = 0.55;
  root.add(mesh(box(0.2, 0.32, 0.2), M.lightConcrete(), gx, 0.22, gz));
  root.add(mesh(box(0.21, 0.1, 0.21), M.glass(), gx, 0.3, gz));
  root.add(mesh(box(0.25, 0.03, 0.25), M.darkSteel(), gx, 0.395, gz));
  root.add(mesh(box(0.05, 0.14, 0.05), M.darkSteel(), gx - 0.15, 0.13, gz + 0.12));
  for (let i = 0; i < 6; i++) root.add(mesh(box(0.1, 0.025, 0.025), i % 2 ? M.white() : mat('#c42a22', { rough: 0.7 }), gx - 0.2 - i * 0.1, 0.19, gz + 0.12));
  // jersey barriers and sandbags
  for (let i = 0; i < 4; i++) {
    root.add(mesh(box(0.22, 0.05, 0.1), M.lightConcrete(), -0.8 + i * 0.25, 0.085, 0.85));
    root.add(mesh(box(0.22, 0.08, 0.05), M.lightConcrete(), -0.8 + i * 0.25, 0.15, 0.85));
  }
  for (let i = 0; i < 3; i++) root.add(mesh(box(0.14, 0.07, 0.09), M.sandbag(), 0.62 + (i % 2) * 0.05, 0.1 + Math.floor(i / 2) * 0.07, 0.2 + (i % 2 ? 0 : 0.08)));
  parkedCar(root, -0.75, 0.38, M.olive());
  // flagpole
  root.add(mesh(cyl(0.015, 0.015, 1.3, 6), M.steel(), 0.85, 0.65, -0.05));
  root.add(mesh(sph(0.025, 8, 6), M.gold(), 0.85, 1.31, -0.05));
  root.add(mesh(box(0.1, 0.05, 0.1), M.concrete(), 0.85, 0.085, -0.05));
  const flag = group(0.85, 1.18, -0.05, mesh(box(0.32, 0.18, 0.01), tm, 0.16, 0, 0)); // hinged on the pole so it waves like the others
  parts.flag = flag;
  root.add(flag);
  return { root, parts, height: 1.3 };
}

/**
 * Hospital, Modern: a white clinic block with ribbon windows, a red cross on its face and a rooftop
 * helipad, a glass emergency entrance under a canopy, and an ambulance waiting out front.
 */
function modernHospital(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const red = mat('#c42a22', { rough: 0.7 }), leaf = mat('#4f8a3a', { rough: 0.9, flat: true });
  root.add(pad(2));
  kerb(root, 2);
  const bx = -0.15, bz = -0.4, w = 1.35, h = 0.82, d = 0.8, front = bz + d / 2 + 0.005;
  root.add(mesh(box(w, h, d), M.white(), bx, 0.06 + h / 2, bz));
  root.add(mesh(box(w + 0.03, 0.05, d + 0.03), M.lightConcrete(), bx, 0.06 + h + 0.025, bz));
  for (const y of [0.42, 0.68]) {
    root.add(mesh(box(w - 0.1, 0.1, 0.02), M.glass(), bx, y, front));
    root.add(mesh(box(0.02, 0.1, d - 0.1), M.glass(), bx + w / 2 + 0.005, y, bz));
  }
  root.add(mesh(box(w + 0.01, 0.03, 0.02), tm, bx, 0.3, front + 0.005));
  // red cross on the front, high up by the corner
  root.add(mesh(box(0.2, 0.2, 0.02), M.white(), bx - 0.48, 0.55, front + 0.015));
  root.add(mesh(box(0.05, 0.16, 0.025), red, bx - 0.48, 0.55, front + 0.02));
  root.add(mesh(box(0.16, 0.05, 0.025), red, bx - 0.48, 0.55, front + 0.02));
  // emergency entrance: glass doors under a red-edged canopy
  root.add(mesh(box(0.34, 0.2, 0.02), M.glass(), bx + 0.2, 0.16, front + 0.005));
  root.add(mesh(box(0.55, 0.035, 0.3), M.white(), bx + 0.2, 0.3, front + 0.15));
  root.add(mesh(box(0.56, 0.03, 0.31), red, bx + 0.2, 0.275, front + 0.15));
  for (const s of [-1, 1]) root.add(mesh(cyl(0.012, 0.012, 0.24, 6), M.steel(), bx + 0.2 + s * 0.25, 0.17, front + 0.28));
  // rooftop helipad
  const top = 0.06 + h + 0.05;
  root.add(mesh(cyl(0.32, 0.32, 0.03, 20), M.darkSteel(), bx - 0.05, top + 0.015, bz));
  root.add(mesh(torus(0.27, 0.012, Math.PI * 2, 3, 24).clone().rotateX(Math.PI / 2), M.white(), bx - 0.05, top + 0.032, bz));
  for (const s of [-1, 1]) root.add(mesh(box(0.035, 0.01, 0.2), M.white(), bx - 0.05 + s * 0.08, top + 0.033, bz));
  root.add(mesh(box(0.16, 0.01, 0.035), M.white(), bx - 0.05, top + 0.033, bz));
  root.add(mesh(box(0.14, 0.12, 0.14), M.lightConcrete(), bx + 0.5, top + 0.06, bz - 0.25));
  // ambulance: a white van with a red stripe and a light bar
  const ax = 0.6, az = 0.55;
  root.add(mesh(box(0.22, 0.2, 0.42), M.white(), ax, 0.18, az - 0.03));
  root.add(mesh(box(0.2, 0.1, 0.12), M.white(), ax, 0.13, az + 0.22));
  root.add(mesh(box(0.18, 0.07, 0.02), M.glass(), ax, 0.21, az + 0.18));
  for (const s of [-1, 1]) root.add(mesh(box(0.005, 0.04, 0.4), red, ax + s * 0.111, 0.16, az - 0.03));
  root.add(mesh(box(0.12, 0.03, 0.04), M.redLamp(), ax, 0.295, az + 0.12));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) root.add(rot(mesh(cyl(0.04, 0.04, 0.03, 8), M.rubber(), ax + sx * 0.1, 0.07, az + sz * 0.15), 0, 0, Math.PI / 2));
  // a red-cross sign by the road, and trees
  root.add(mesh(cyl(0.015, 0.015, 0.4, 6), M.steel(), 0.85, 0.26, 0.05));
  root.add(group(0.85, 0.5, 0.05,
    mesh(box(0.2, 0.2, 0.02), M.white(), 0, 0, 0),
    mesh(box(0.05, 0.15, 0.03), red, 0, 0, 0),
    mesh(box(0.15, 0.05, 0.03), red, 0, 0, 0)));
  for (const [x, z] of [[-0.75, 0.6], [-0.35, 0.75]] as const) planterTree(root, x, z, leaf);
  hallFlag(root, parts, team, -0.85, 0, 0.15, 1.0);
  return { root, parts, height: 1.3 };
}

/** The Modern Watchtower: the Industrial stone tower smoothed out, poured concrete with steel trim (the ballista stays timber). */
function smoothTower(team: number): Model {
  const m = medievalBuilding('tower', team, 'stone');
  const smooth = mat('#cfcbc2', { rough: 0.75 }), trim = mat('#a9a59c', { rough: 0.8 });
  const swap = new Map<THREE.Material, THREE.Material>([
    [M.dressedStone(), smooth], [M.stone(), smooth], [M.darkStone(), trim],
    [M.darkWood(), M.darkSteel()], [M.timber(), M.steel()], [M.iron(), M.darkSteel()], [M.dirt(), M.lightConcrete()],
  ]);
  const keep = new Set<THREE.Object3D>();
  m.parts.turret?.traverse((o) => keep.add(o));
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh && !keep.has(o)) o.material = swap.get(o.material as THREE.Material) ?? o.material;
  });
  // a top: a flat concrete roof over the parapet on four steel posts, with a team band, a light and a mast
  const y = 1.44, r = 0.27;
  for (const a of [0.4, 0.4 + Math.PI / 2, 0.4 + Math.PI, 0.4 + Math.PI * 1.5]) m.root.add(mesh(cyl(0.012, 0.012, 0.38, 6), M.steel(), Math.cos(a) * r, y + 0.19, Math.sin(a) * r));
  m.root.add(mesh(cyl(0.4, 0.38, 0.06, 20), smooth, 0, y + 0.41, 0));
  m.root.add(mesh(cyl(0.405, 0.405, 0.025, 20), teamMat(team), 0, y + 0.39, 0));
  m.root.add(mesh(cyl(0.22, 0.3, 0.07, 20), trim, 0, y + 0.475, 0));
  m.root.add(mesh(sph(0.025, 6, 4), M.redLamp(), 0.15, y + 0.53, 0.15));
  m.root.add(mesh(cyl(0.006, 0.008, 0.4, 4), M.steel(), -0.12, y + 0.7, -0.12));
  m.height = 2.2;
  return m;
}

/** Industrial-age surfaces: the modern layouts in brick, cast iron and slate, before concrete. */
function industrial(m: Model): Model {
  const swap = new Map<THREE.Material, THREE.Material>([
    [M.concrete(), M.brick()],
    [M.lightConcrete(), M.dressedStone()],
    [M.metalRoof(), M.slate()],
    [M.white(), mat('#8a8a80', { rough: 0.7, metal: 0.4 })],
    [M.hazard(), M.iron()],
  ]);
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = swap.get(o.material as THREE.Material) ?? o.material;
  });
  // cobbled yards, and no radar yet
  const pad = m.root.getObjectByName('pad');
  if (pad instanceof THREE.Mesh) pad.material = M.darkStone();
  if (m.parts.radar) m.parts.radar.visible = false;
  return m;
}

/**
 * Which look a structure has in an age. Each age rebuilds the base one step further:
 * 0 wood and thatch (Medieval), 2 brick and iron (Industrial), 3 concrete and steel (Modern).
 * The Flak Cannon is brick and iron until the
 * Modern age. The Oil Well and Engine Works start as timber (a hand-dug well, a tinker's boiler shop).
 */
const ERA_LOOK = [0, 2, 3] as const;

export function bldLook(type: BldType, era: number): 0 | 1 | 2 | 3 {
  const e = ERA_LOOK[Math.max(0, Math.min(ERA_LOOK.length - 1, era))];
  if (isFixedLook(type)) return 3;
  if (type === 'flak') return e < 2 ? 2 : e;
  if (type === 'turret' || type === 'airfield') return e < 1 ? 1 : e;
  return e;
}

/** A structure as its team builds it in their current age (see data/era.ts). */
export function buildingModel(type: BldType, team: number, era = ERA_LOOK.length - 1, wallMask = 0): Model {
  if (isFixedLook(type)) {
    if (type === 'palisade' || type === 'stonewall' || type === 'concretewall') return cached(`w:${type}:${team}:${wallMask}`, () => wallModel(type, team, wallMask));
    return cached(`b:${type}:${team}`, () => (type === 'pillbox' ? pillbox(team) : type === 'atturret' ? missileTurret(team) : bertha(team)));
  }
  const lk = bldLook(type, era);
  if (isAetherBld(type)) return cached(`b:${type}:${team}`, () => aetherBuilding(type, team)); // timeless: the same in every age
  if (type === 'shipyard') return cached(`b:${type}:${team}:${lk}`, () => shipyard(team, lk));
  if (type === 'oilrig') return cached(`b:${type}:${team}:${lk}`, () => oilRig(team, lk));
  if (type === 'airfield') return cached(`b:${type}:${team}:${lk}`, () => (lk === 1 ? airfield(team, 'field') : lk === 2 ? industrial(airfield(team, 'hangar')) : airfield(team, 'hangar')));
  if (type === 'armory') return cached(`b:${type}:${team}:${lk}`, () => (lk <= 1 ? smithy(team, lk === 1) : lk === 2 ? industrial(arsenal(team)) : arsenal(team)));
  if (type === 'magetower') return cached(`b:${type}:${team}:${lk}`, () => (lk === 2 ? industrial(mageTower(team, 3)) : mageTower(team, lk)));
  if (type === 'hospital') {
    // Medieval: its own infirmary chapel; later ages: a barracks-sized ward told apart by the red cross out front
    if (lk <= 1) return cached(`b:${type}:${team}:${lk}`, () => infirmary(team, lk === 1));
    return cached(`b:${type}:${team}:${lk}`, () => (lk === 2 ? hospital(industrial(barracks(team))) : modernHospital(team)));
  }
  // Industrial and Modern each have their own Lumber Mill, Resource Drop and Barracks (the Quonset hut is Industrial)
  // Industrial keeps the stone tower (Alex preferred it); Modern is that tower smoothed out in concrete and steel
  if (type === 'refinery' && lk === 2) return cached(`b:${type}:${team}:${lk}`, () => ironworks(team));
  if (type === 'derrick' && lk === 2) return cached(`b:${type}:${team}:${lk}`, () => industrial(derrick(team)));
  if (lk >= 2 && type === 'tower') return cached(`b:${type}:${team}:${lk}`, () => (lk === 3 ? smoothTower(team) : medievalBuilding('tower', team, 'stone')));
  if (lk >= 2 && (type === 'mill' || type === 'camp' || type === 'barracks')) {
    const make = { mill: [steamSawmill, modernSawmill], camp: [brickDepot, modernDepot], barracks: [(t: number) => industrial(barracks(t)), modernBarracks] }[type][lk - 2];
    return cached(`b:${type}:${team}:${lk}`, () => make(team));
  }
  // the Modern Power Plant is solar and wind, not the Industrial coal plant's cooling towers in concrete
  if (type === 'power' && lk === 3) return cached(`b:${type}:${team}:${lk}`, () => solarPlant(team));
  // the Town Hall is its own building in each age, not the Town Hall's block made over
  if (type === 'yard' && lk >= 2) return cached(`b:${type}:${team}:${lk}`, () => (lk === 2 ? townHallBrick(team) : townHallModern(team)));
  if (type === 'flak') return cached(`b:${type}:${team}:${lk}`, () => (lk === 2 ? industrial(flak(team)) : flak(team)));
  return cached(`b:${type}:${team}:${lk}`, () =>
    lk === 0 ? medievalBuilding(type, team, 'wood')
      : lk === 1 ? medievalBuilding(type, team, 'stone')
        : lk === 2 ? industrial(makeBuilding(type, team))
          : makeBuilding(type, team));
}

/** A dark rock studded with ore crystals, with loose shards around it. */
function makeSource(): Model {
  const root = new THREE.Group();
  const rock = mesh(dodeca(0.3), M.rock(), 0, 0.18, 0);
  rock.scale.set(1.2, 0.8, 1);
  root.add(rock);
  root.add(rot(scl(mesh(dodeca(0.16), M.rock(), 0.26, 0.08, -0.18), 1.1, 0.7, 1), 0.4, 0.8, 0));
  root.add(rot(scl(mesh(dodeca(0.12), M.rock(), -0.28, 0.06, 0.16), 1, 0.6, 1.2), 0.2, 0.3, 0.5));
  for (const [x, z, h, a] of [[0.05, 0, 0.5, 0], [-0.18, 0.1, 0.36, 0.4], [0.2, 0.12, 0.32, -0.4], [0.02, -0.2, 0.3, 0.3], [-0.12, -0.12, 0.28, -0.3], [0.14, -0.08, 0.22, -0.6], [-0.05, 0.18, 0.2, 0.7]]) {
    const c = mesh(octa(0.1), M.ore(), x, 0.35 + h * 0.3, z);
    c.scale.set(0.8, h * 4, 0.8);
    c.rotation.z = a;
    root.add(c);
  }
  for (const [x, z, s] of [[0.38, 0.1, 0.05], [-0.3, -0.25, 0.04], [0.1, 0.36, 0.045], [-0.4, 0.05, 0.035], [0.3, -0.3, 0.03]]) {
    root.add(rot(scl(mesh(octa(s), M.ore(), x, s, z), 1, 1.6, 1), 0.3, x * 5, z * 3));
  }
  return { root, parts: {}, height: 0.9 };
}

export function sourceModel(): Model {
  return cached('source', makeSource);
}

/** A fallen star: a scorched black stone split open by tall glowing violet shards. */
function makeAether(): Model {
  const root = new THREE.Group();
  root.add(scl(mesh(dodeca(0.28), M.starRock(), 0, 0.12, 0), 1.3, 0.55, 1.1));
  root.add(rot(scl(mesh(dodeca(0.14), M.starRock(), 0.3, 0.05, 0.2), 1, 0.6, 1), 0.3, 0.6, 0));
  root.add(rot(scl(mesh(dodeca(0.11), M.starRock(), -0.32, 0.04, -0.15), 1.2, 0.5, 1), 0.1, 0.2, 0.4));
  for (const [x, z, h, a, b] of [[0, 0, 0.75, 0, 0], [-0.14, 0.08, 0.5, 0.35, 0.2], [0.15, 0.1, 0.45, -0.4, 0.1], [0.05, -0.16, 0.42, 0.25, -0.35], [-0.1, -0.1, 0.32, -0.2, -0.3], [0.2, -0.05, 0.28, -0.6, 0.2]]) {
    const c = mesh(octa(0.1), M.aether(), x, 0.2 + h * 0.35, z);
    c.scale.set(0.7, h * 4.2, 0.7);
    c.rotation.set(b, 0, a);
    root.add(c);
  }
  for (const [x, z, s] of [[0.36, -0.2, 0.04], [-0.3, 0.3, 0.035], [0.08, 0.38, 0.03], [-0.42, -0.05, 0.03]]) {
    root.add(rot(scl(mesh(octa(s), M.aether(), x, s, z), 1, 1.8, 1), 0.2, x * 4, z * 3));
  }
  return { root, parts: {}, height: 1.1 };
}

export function aetherModel(): Model {
  return cached('aether', makeAether);
}

/** Aether dropped by a fallen carrier: a few loose glowing shards on the ground. */
function makeShard(): Model {
  const root = new THREE.Group();
  for (const [x, z, h, a] of [[0, 0, 0.22, 0.2], [0.09, 0.06, 0.15, -0.5], [-0.08, 0.05, 0.13, 0.6], [0.02, -0.09, 0.11, -0.3]]) {
    const c = mesh(octa(0.05), M.aether(), x, h * 0.35, z);
    c.scale.set(0.8, h * 7, 0.8);
    c.rotation.z = a;
    root.add(c);
  }
  return { root, parts: {}, height: 0.3 };
}

export function shardModel(): Model {
  return cached('shard', makeShard);
}
