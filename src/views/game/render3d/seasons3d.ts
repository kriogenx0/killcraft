// How the seasons look (game/seasons.ts): grass and leaves turn gold and red through autumn, stay
// brown under winter's snow (snowcover3d.ts whitens them), and come back in spring bright green, with
// blossom on the broadleaves and wildflowers in the grass (Alex, 2026-11-30: "Spring should be more
// lively, bright colors, flowers?"). The ground shader reads one shared uniform; trees and flowers are
// redrawn when the look moves on a step.
import * as THREE from 'three';
import { G } from '../../../game/state.ts';
import { MW, MH, GRASS } from '../../../game/const.ts';
import { seasonLook } from '../../../game/seasons.ts';
import { hash } from '../../../util/math.ts';
import { refreshTrees } from './trees3d.ts';
import { heightAt } from './heights.ts';

/** x: autumn 0..1, y: spring 0..1 */
const uSeason = { value: new THREE.Vector2() };
/** the look in steps, so trees are only recoloured when it visibly moves */
const STEPS = 24;
let step = -1;

/** The look trees are coloured for (quantised). */
export const treeSeason = (): { autumn: number; spring: number } => {
  const l = seasonLook();
  return { autumn: Math.round(l.autumn * STEPS) / STEPS, spring: Math.round(l.spring * STEPS) / STEPS };
};

/** Turn the ground's green (only the green: rock, sand and water stay as they are) for the season; call after map_fragment. */
export function addSeason(shader: { uniforms: Record<string, unknown>; fragmentShader: string }): void {
  shader.uniforms.uSeason = uSeason;
  shader.fragmentShader = 'uniform vec2 uSeason;\n' + shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    if (uSeason.x + uSeason.y > 0.0) {
      float leafy = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 9.0, 0.0, 1.0);
      float lum = dot(diffuseColor.rgb, vec3(0.4, 0.45, 0.15));
      diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(2.05, 1.5, 0.45), leafy * uSeason.x * 0.7);
      // spring: a vivid young green
      vec3 young = vec3(lum * 0.75, lum * 1.65 + 0.03, lum * 0.45);
      diffuseColor.rgb = mix(diffuseColor.rgb, young, leafy * uSeason.y * 0.75);
    }`);
}

/** Each frame: move the ground on, and recolour the trees when the look has moved a step. */
export function updateSeasons(): void {
  if (!G.seasons) {
    if (step !== -1) { step = -1; uSeason.value.set(0, 0); refreshTrees(true); }
    return;
  }
  const l = seasonLook();
  uSeason.value.set(l.autumn, l.spring);
  const { autumn, spring } = treeSeason(), s = Math.round(autumn * STEPS) * (STEPS + 1) + Math.round(spring * STEPS);
  if (s !== step) { step = s; refreshTrees(true); placeFlowers(spring); }
}

// ---- wildflowers ----
// spring's flowers lean blue, purple and pink (Alex, 2026-11-30: "less orange more blue and purple and pink")
const FLOWER_COLORS = ['#ff6fae', '#f7a8d8', '#b36bff', '#8a5cff', '#5f8dff', '#7fc4ff', '#d9b8ff', '#ffffff'].map((c) => new THREE.Color(c));
let flowers: THREE.InstancedMesh | null = null;
/** where flowers grow: grassy tiles, a few to a patch, in clumps */
let spots: [number, number, number][] = [];

/** Set up the wildflowers for a new map (shown only in spring, with seasons on). */
export function initFlowers(parent: THREE.Object3D): void {
  flowers?.removeFromParent();
  flowers = null;
  spots = [];
  if (!G.seasons) return;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (G.terr[y * MW + x] !== GRASS || G.ore[y * MW + x] || G.oilField[y * MW + x]) continue;
    // meadows: clumps where a slow noise is high
    const meadow = (Math.sin(x * 0.31 + 1.7) * Math.sin(y * 0.27 - 0.6) + 1) / 2;
    const n = meadow > 0.55 ? 4 : meadow > 0.35 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const h = hash(x * 3.1 + k * 7.7, y * 1.9 - k * 3.3);
      if (h < 0.35) continue;
      spots.push([x + hash(x + k, y * 2.3 + k), y + hash(y + k * 1.3, x * 1.7 - k), Math.floor(hash(x * 0.7 + 11, y * 0.9 + 13) * FLOWER_COLORS.length)]);
    }
  }
  // a little four-petalled cross of quads on a stalk-free head, facing up and out
  const petal = new THREE.PlaneGeometry(0.11, 0.11);
  const head = new THREE.BufferGeometry().copy(petal).rotateX(-Math.PI / 2).translate(0, 0.07, 0);
  const side = new THREE.BufferGeometry().copy(petal).translate(0, 0.05, 0);
  const geo = new THREE.BufferGeometry();
  const parts = [head, side, side.clone().rotateY(Math.PI / 2)];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  let base = 0;
  for (const p of parts) {
    const pi = p.index!.array, pp = p.attributes.position.array, pn = p.attributes.normal.array;
    pos.push(...pp); nrm.push(...pn); idx.push(...Array.from(pi, (i) => i + base));
    base += p.attributes.position.count;
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, userData: { noSnow: true } });
  flowers = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  flowers.frustumCulled = false;
  flowers.count = 0;
  parent.add(flowers);
  step = -1;
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();

/** Grow the flowers to the spring's height (none outside spring). */
function placeFlowers(spring: number): void {
  if (!flowers) return;
  if (spring <= 0.02) { flowers.count = 0; return; }
  let n = 0;
  for (const [x, z, c] of spots) {
    const i = Math.floor(z) * MW + Math.floor(x);
    if (G.terr[i] !== GRASS) continue;
    const s = spring * (0.7 + hash(x * 5.1, z * 3.7) * 0.6);
    q.setFromAxisAngle(up, hash(z, x) * Math.PI);
    flowers.setMatrixAt(n, m4.compose(v.set(x, heightAt(x, z), z), q, sc.set(s, s, s)));
    flowers.setColorAt(n, FLOWER_COLORS[c]);
    n++;
  }
  flowers.count = n;
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
}

const AUTUMN_OAK = new THREE.Color('#c4541c'), AUTUMN_BIRCH = new THREE.Color('#e0a62a'), AUTUMN_PINE = new THREE.Color('#4a5a2a');
const FRESH = new THREE.Color('#8ee04a'), BLOSSOM = new THREE.Color('#f7a8cc'), BLOSSOM_WHITE = new THREE.Color('#fbf3f0');

/** A tree's leaves for the season: broadleaves turn orange (oaks) or yellow (birches), evergreens only dull a little. */
export function seasonLeaves(c: THREE.Color, kind: string, h: number): void {
  const { autumn, spring } = treeSeason();
  if (autumn > 0) {
    if (kind === 'oak') c.lerp(AUTUMN_OAK.clone().offsetHSL((h - 0.5) * 0.06, 0, (h - 0.5) * 0.08), autumn * 0.85);
    else if (kind === 'birch') c.lerp(AUTUMN_BIRCH, autumn * 0.85);
    else if (kind === 'pine' || kind === 'fir') c.lerp(AUTUMN_PINE, autumn * 0.25);
  }
  if (spring > 0 && (kind === 'oak' || kind === 'birch')) {
    // blossom: some broadleaves flower pink or white, the rest come out a bright fresh green
    if (h > 0.62) c.lerp(h > 0.82 ? BLOSSOM_WHITE : BLOSSOM, spring * 0.75);
    else c.lerp(FRESH, spring * 0.6);
  } else if (spring > 0) c.lerp(FRESH, spring * 0.2);
}
