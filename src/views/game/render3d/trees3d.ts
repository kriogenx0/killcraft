// Woods and rocks: four kinds of tree that sway in the wind (and shrink to stumps as they're cut,
// growing back with the wood), plus boulders on cliff tops and scattered over the fields.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { G } from '../../../game/state.ts';
import { MW, MH, TREE, ROCK, GRASS } from '../../../game/const.ts';
import { TREE_WOOD } from '../../../data/economy.ts';
import { TREE_BURN } from '../../../data/wildfire.ts';
import { hash } from '../../../util/math.ts';
import { heightAt, slopeAt } from './heights.ts';
import { desertKind } from '../../../game/map.ts';
import { M, lumpy, mat } from './materials.ts';
import { addSnow } from './snowcover3d.ts';
import { seasonLeaves } from './seasons3d.ts';

type Kind = 'pine' | 'fir' | 'oak' | 'birch' | 'palm' | 'cactus';
const KINDS: Kind[] = ['pine', 'fir', 'oak', 'birch', 'palm', 'cactus'];

/** The palm's trunk leans this far over (x) at the crown, which sits this high. */
const PALM_LEAN = 0.16, PALM_TOP = 1.32;

/** One palm frond: a long flat leaf arching out from the crown and drooping at the tip. */
function frond(a: number, droop: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 8, 4);
  const pos = g.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) * 0.42, z = pos.getZ(k) * 0.09 * (1 - Math.abs(pos.getX(k)) * 0.5), t = (x + 0.42) / 0.84;
    pos.setXYZ(k, x + 0.4, pos.getY(k) * 0.025 - t * t * droop, z);
  }
  g.computeVertexNormals();
  return g.rotateY(a).translate(PALM_LEAN, PALM_TOP, 0);
}

/** Shade a geometry darker toward its base (cheap ambient occlusion), as vertex colours. */
function shaded(g: THREE.BufferGeometry, lo: number, hi: number, dark = 0.55): THREE.BufferGeometry {
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const t = Math.min(1, Math.max(0, (pos.getY(k) - lo) / (hi - lo))), c = dark + (1 - dark) * t;
    col.set([c, c, c], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return solid(mergeGeometries(parts.map((p) => p.toNonIndexed())) ?? parts[0].toNonIndexed());
}

/**
 * Drop the triangles with no area (a cone's side comes with one squashed flat at the tip per
 * segment): they draw nothing but are still worked through in every pass, for every tree.
 */
function solid(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.attributes.position, keep: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12) keep.push(t);
  }
  if (keep.length * 3 === pos.count) return g;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const n = attr.itemSize, src = attr.array, arr = new (src.constructor as Float32ArrayConstructor)(keep.length * 3 * n);
    keep.forEach((t, k) => arr.set(src.subarray(t * n, (t + 3) * n), k * 3 * n));
    out.setAttribute(name, new THREE.BufferAttribute(arr, n, attr.normalized));
  }
  return out;
}

/** A layer of a conifer (its base shows as the dark ridge under the tier above, and casts the shadow). */
const tier = (r: number, h: number, seg: number, y: number): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, seg).translate(0, y, 0);

/** Lumpy blob for a broadleaf crown. */
function blob(r: number, x: number, y: number, z: number, seed: number): THREE.BufferGeometry {
  return lumpy(r, seed, 0.85, 1).translate(x, y, z);
}

const LEAVES: Record<Kind, () => THREE.BufferGeometry> = {
  pine: () => shaded(merged([
    tier(0.46, 0.55, 18, 0.5),
    tier(0.38, 0.5, 18, 0.78),
    tier(0.29, 0.45, 16, 1.03),
    tier(0.18, 0.4, 14, 1.27),
  ]), 0.25, 1.4),
  fir: () => shaded(merged([
    tier(0.34, 0.6, 16, 0.55),
    tier(0.28, 0.55, 16, 0.9),
    tier(0.2, 0.5, 14, 1.22),
    tier(0.11, 0.42, 12, 1.5),
  ]), 0.3, 1.7),
  oak: () => shaded(merged([
    blob(0.38, 0, 0.82, 0, 1), blob(0.28, 0.24, 0.7, 0.1, 2), blob(0.29, -0.22, 0.68, -0.08, 3),
    blob(0.26, 0.04, 1.02, -0.12, 4), blob(0.24, -0.05, 0.72, 0.26, 5),
  ]), 0.4, 1.2, 0.5),
  birch: () => shaded(merged([blob(0.24, 0, 0.98, 0, 6), blob(0.19, 0.12, 0.82, 0.06, 7), blob(0.18, -0.1, 1.16, -0.04, 8)]), 0.65, 1.3, 0.6),
  palm: () => shaded(merged([
    ...Array.from({ length: 8 }, (_, k) => frond(k * 0.785 + (k % 2) * 0.3, 0.32 + (k % 3) * 0.08)),
    new THREE.SphereGeometry(0.07, 8, 6).translate(PALM_LEAN, PALM_TOP - 0.03, 0), // the crown's heart
  ]), PALM_TOP - 0.45, PALM_TOP, 0.55),
  // a saguaro: a ribbed column with two arms; it's all "leaves", so a felled one leaves only its stump
  cactus: () => shaded(merged([
    new THREE.CylinderGeometry(0.1, 0.11, 0.95, 10).translate(0, 0.52, 0), new THREE.SphereGeometry(0.1, 10, 6).translate(0, 1.0, 0),
    new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8).rotateZ(Math.PI / 2).translate(0.16, 0.5, 0), new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8).translate(0.25, 0.65, 0), new THREE.SphereGeometry(0.06, 8, 5).translate(0.25, 0.8, 0),
    new THREE.CylinderGeometry(0.055, 0.055, 0.17, 8).rotateZ(Math.PI / 2).translate(-0.14, 0.38, 0), new THREE.CylinderGeometry(0.055, 0.055, 0.24, 8).translate(-0.22, 0.5, 0), new THREE.SphereGeometry(0.055, 8, 5).translate(-0.22, 0.62, 0),
  ]), 0.05, 1.1, 0.6),
};

const TRUNKS: Record<Kind, () => THREE.BufferGeometry> = {
  pine: () => new THREE.CylinderGeometry(0.05, 0.09, 0.42, 10).translate(0, 0.2, 0),
  fir: () => new THREE.CylinderGeometry(0.04, 0.08, 0.45, 10).translate(0, 0.22, 0),
  oak: () => merged([
    new THREE.CylinderGeometry(0.07, 0.12, 0.6, 12).translate(0, 0.3, 0),
    new THREE.CylinderGeometry(0.03, 0.05, 0.35, 5).rotateZ(-0.7).translate(0.13, 0.6, 0),
    new THREE.CylinderGeometry(0.03, 0.05, 0.32, 5).rotateZ(0.8).translate(-0.12, 0.58, 0),
  ]),
  birch: () => new THREE.CylinderGeometry(0.035, 0.05, 1.0, 10).translate(0, 0.5, 0),
  // a palm's ringed trunk, curving over toward the crown
  palm: () => merged(Array.from({ length: 6 }, (_, k) => {
    const t0 = k / 6, t1 = (k + 1) / 6, y0 = t0 * PALM_TOP, y1 = t1 * PALM_TOP, x0 = PALM_LEAN * t0 * t0, x1 = PALM_LEAN * t1 * t1;
    const seg = new THREE.CylinderGeometry(0.05 - t1 * 0.012, 0.062 - t0 * 0.012, Math.hypot(y1 - y0, x1 - x0) + 0.01, 8);
    return seg.rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  })),
  cactus: () => new THREE.CylinderGeometry(0.1, 0.12, 0.12, 10).translate(0, 0.06, 0),
};

/** Leaf colour per kind: hue, saturation, lightness (instances vary around it). */
const SNOW = new THREE.Color('#eef3fa');
const TINT: Record<Kind, [number, number, number]> = { pine: [0.34, 0.5, 0.17], fir: [0.38, 0.45, 0.14], oak: [0.26, 0.55, 0.22], birch: [0.2, 0.6, 0.3], palm: [0.22, 0.5, 0.3], cactus: [0.29, 0.36, 0.3] };

const wind = { value: 0 };

/** Leaves sway with the wind, more toward the top; each tree on its own beat. */
function swaying(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.71 + instanceMatrix[3].z * 0.53;
        float bend = max(0.0, position.y - 0.35);
        transformed.x += sin(uWind * 1.4 + ph) * 0.035 * bend + sin(uWind * 3.7 + ph * 2.0) * 0.008 * bend;
        transformed.z += cos(uWind * 1.1 + ph) * 0.025 * bend;
      #endif`);
    addSnow(shader);
  };
  m.customProgramCacheKey = () => 'sway';
  return m;
}

interface Tree { i: number; kind: Kind; set: string }
interface TreeSet { leaves: THREE.InstancedMesh; trunk: THREE.InstancedMesh; n: number }

/**
 * Woods are drawn in square patches this many tiles across, one batch per patch and kind, so
 * patches off screen are skipped (the whole map's trees in every pass cost too many triangles).
 */
const PATCH = 24;
const patchOf = (x: number, y: number): number => Math.floor(y / PATCH) * Math.ceil(MW / PATCH) + Math.floor(x / PATCH);

const group = new THREE.Group();
let trees: Tree[] = [];
let sets: Map<string, TreeSet> | null = null;
let shown = new Uint8Array(0);
let boulders: THREE.InstancedMesh | null = null;

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();

/** Which kind grows on a tile: conifers on high ground, broadleaves low down, birches here and there. */
function kindAt(x: number, y: number): Kind {
  if (G.desert) return desertKind(x, y);
  const h = hash(x, y), e = G.elev[y * MW + x];
  // a swamp: palms, with broadleaves among them (and the odd cypress-like fir)
  if (G.map === 'swamp' && !G.snow) return h < 0.55 ? 'palm' : h < 0.85 ? 'oak' : 'fir';
  if (h < 0.12) return 'birch';
  const conifer = 0.42 + e * 0.18;
  return h < conifer ? (hash(y * 1.7, x * 0.3) < 0.4 ? 'fir' : 'pine') : 'oak';
}

/** Build the woods and rocks for the current map. */
export function initTrees(parent: THREE.Object3D): void {
  group.clear();
  trees = [];
  const counts = new Map<string, number>();
  for (let i = 0; i < MW * MH; i++)
    if (G.terr[i] === TREE) {
      const x = i % MW, y = (i / MW) | 0, kind = kindAt(x, y), set = `${kind}:${patchOf(x, y)}`;
      trees.push({ i, kind, set });
      counts.set(set, (counts.get(set) ?? 0) + 1);
    }
  const bark = M.darkWood(), birchBark = mat('#e6e0d2', { rough: 0.8 }), palmBark = mat('#8a6a46', { rough: 0.9 }), cactusBase = mat('#5c6a3a', { rough: 0.85 });
  const leafGeo = Object.fromEntries(KINDS.map((k) => [k, LEAVES[k]()])) as Record<Kind, THREE.BufferGeometry>;
  const trunkGeo = Object.fromEntries(KINDS.map((k) => [k, TRUNKS[k]()])) as Record<Kind, THREE.BufferGeometry>;
  // a cactus stands stiff in the wind
  const leafMat = Object.fromEntries(KINDS.map((k) => { const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, vertexColors: true, envMapIntensity: 0.35, side: k === 'palm' ? THREE.DoubleSide : THREE.FrontSide }); return [k, k === 'cactus' ? m : swaying(m)]; })) as unknown as Record<Kind, THREE.Material>;
  const cols = Math.ceil(MW / PATCH);
  sets = new Map();
  for (const [key, n] of counts) {
    const [k, p] = key.split(':') as [Kind, string], px = (Number(p) % cols) * PATCH, py = Math.floor(Number(p) / cols) * PATCH;
    // a fixed sphere round the patch (trees regrow and fall, so three's own would go stale)
    const bounds = new THREE.Sphere(new THREE.Vector3(px + PATCH / 2, 1, py + PATCH / 2), PATCH * 0.75 + 2);
    const leaves = new THREE.InstancedMesh(leafGeo[k], leafMat[k], n);
    const trunk = new THREE.InstancedMesh(trunkGeo[k], k === 'birch' ? birchBark : k === 'palm' ? palmBark : k === 'cactus' ? cactusBase : bark, n);
    for (const im of [leaves, trunk]) { im.boundingSphere = bounds; im.castShadow = true; im.receiveShadow = true; im.count = 0; group.add(im); }
    sets.set(key, { leaves, trunk, n: 0 });
  }
  shown = new Uint8Array(trees.length);
  placeBoulders();
  parent.add(group);
  refreshTrees(true);
}

/** Boulders: crags along cliff tops, and a few stones out in the fields. Static once placed. */
function placeBoulders(): void {
  const spots: [number, number, number][] = [];
  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const t = G.terr[y * MW + x], h = hash(x * 1.3 + 5, y * 0.7 - 3);
      if (t === ROCK && h < 0.7) spots.push([x + 0.2 + hash(x, y * 3) * 0.6, y + 0.2 + hash(y * 7, x) * 0.6, 0.12 + hash(x * 2.1, y + 1) * 0.16]);
      else if (t === GRASS && h < (G.desert ? 0.035 : 0.025) && !G.ore[y * MW + x] && !G.oilField[y * MW + x]) spots.push([x + 0.5, y + 0.5, 0.1 + h * 4]);
    }
  const g = lumpy(1, 3, 0.7);
  boulders = new THREE.InstancedMesh(g, mat('#ffffff', { rough: 0.95, tex: 'stone' }), Math.max(1, spots.length));
  boulders.castShadow = boulders.receiveShadow = true;
  boulders.frustumCulled = false; // spread over the whole map; a stale bounding sphere would hide them at some views
  const color = new THREE.Color();
  spots.forEach(([x, z, s], k) => {
    q.setFromAxisAngle(up, hash(x, z) * 6.3);
    m4.compose(v.set(x, heightAt(x, z) + s * 0.25, z), q, sc.set(s * (1 + hash(z, x) * 0.5), s, s));
    boulders?.setMatrixAt(k, m4);
    // desert stones: red-brown sandstone
    boulders?.setColorAt(k, G.desert ? color.setHSL(0.05, 0.32, 0.34 + hash(x * 2, z) * 0.12) : color.setHSL(0.08, 0.07, 0.3 + hash(x * 2, z) * 0.14));
  });
  group.add(boulders);
}

/** How grown a tree is (0 = stump), in eighths, so we only redraw when it visibly changes. */
const growth = (i: number): number => Math.round(Math.min(1, G.treeWood[i] / TREE_WOOD) * 8);

/** How charred a burning tree's crown is, in steps (0: not on fire). */
const CHAR_STEPS = 4;
const CHAR = new THREE.Color('#3a2c22');
const char = (i: number): number => (G.treeFire[i] > 0 ? 1 + Math.min(CHAR_STEPS - 1, Math.floor((1 - G.treeFire[i] / TREE_BURN) * CHAR_STEPS)) : 0);

/** Show trees once their tile has been explored, sized by the wood left on them. */
export function refreshTrees(force = false): void {
  if (!sets) return;
  let changed = force;
  for (let k = 0; k < trees.length; k++) {
    // a felled tree is gone; a burning one blackens as it burns (a few shades, on top of its size)
    const t = trees[k], s = G.vis[t.i] > 0 && G.terr[t.i] === TREE ? 1 + growth(t.i) + 9 * char(t.i) : 0;
    if (s !== shown[k]) { shown[k] = s; changed = true; }
  }
  if (!changed) return;
  for (const s of sets.values()) s.n = 0;
  const color = new THREE.Color();
  trees.forEach((t, k) => {
    if (!shown[k]) return;
    const set = sets?.get(t.set);
    if (!set) return;
    const x = t.i % MW, y = (t.i / MW) | 0, h = hash(x, y), h2 = hash(y + 3.3, x - 7.1), grown = ((shown[k] - 1) % 9) / 8, burnt = Math.floor((shown[k] - 1) / 9) / CHAR_STEPS;
    const s = (0.8 + h2 * 0.4) * (0.25 + 0.75 * grown), px = x + 0.5 + (h - 0.5) * 0.3, pz = y + 0.5 + (h2 - 0.5) * 0.3;
    // lean a little with the slope, and a little at random
    const [sx, sz] = slopeAt(px, pz);
    const lean = t.kind === 'cactus' ? 0.05 : 0.3; // a cactus grows straight up
    q2.setFromUnitVectors(up, nrm.set(-sx * lean + (h - 0.5) * 0.08 * lean / 0.3, 1, -sz * lean + (h2 - 0.5) * 0.08 * lean / 0.3).normalize());
    q.setFromAxisAngle(up, h * Math.PI * 2).premultiply(q2);
    m4.compose(v.set(px, heightAt(px, pz) - 0.03, pz), q, sc.set(s, s * (0.9 + h * 0.3), s));
    const [hue, sat, lit] = TINT[t.kind];
    color.setHSL(hue + (h - 0.5) * 0.05, sat, lit + (h2 - 0.5) * 0.08);
    // winter: needles and leaves dusted with snow
    if (G.snow) color.lerp(SNOW, 0.5 + h * 0.2);
    // the seasons: autumn colours, fresh spring green
    if (G.seasons) seasonLeaves(color, t.kind, h);
    // on fire: leaves scorch to black
    if (burnt) color.lerp(CHAR, 0.85 * burnt);
    // a stump keeps only a short trunk
    set.trunk.setMatrixAt(set.n, grown < 0.15 ? m4.compose(v, q, sc.set(1.1, 0.25, 1.1)) : m4);
    if (grown < 0.15) m4.compose(v, q, sc.set(0, 0, 0));
    set.leaves.setMatrixAt(set.n, m4);
    set.leaves.setColorAt(set.n, color);
    set.n++;
  });
  for (const s of sets.values()) {
    s.leaves.count = s.trunk.count = s.n;
    s.leaves.instanceMatrix.needsUpdate = s.trunk.instanceMatrix.needsUpdate = true;
    if (s.leaves.instanceColor) s.leaves.instanceColor.needsUpdate = true;
  }
}

export function animateTrees(dt: number): void {
  wind.value += dt;
}
