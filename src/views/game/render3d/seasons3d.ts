// How the seasons look (game/seasons.ts): grass and leaves turn gold and red through autumn, stay
// brown under winter's snow (snowcover3d.ts whitens them), and come back a fresh green in spring.
// The ground shader reads one shared uniform; trees are recoloured when the look moves on a step.
import * as THREE from 'three';
import { G } from '../../../game/state.ts';
import { seasonLook } from '../../../game/seasons.ts';
import { refreshTrees } from './trees3d.ts';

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
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.9, 1.12, 0.82), leafy * uSeason.y * 0.55);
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
  if (s !== step) { step = s; refreshTrees(true); }
}

const AUTUMN_OAK = new THREE.Color('#c4541c'), AUTUMN_BIRCH = new THREE.Color('#e0a62a'), AUTUMN_PINE = new THREE.Color('#4a5a2a');
const FRESH = new THREE.Color('#7fcf4a');

/** A tree's leaves for the season: broadleaves turn orange (oaks) or yellow (birches), evergreens only dull a little. */
export function seasonLeaves(c: THREE.Color, kind: string, h: number): void {
  const { autumn, spring } = treeSeason();
  if (autumn > 0) {
    if (kind === 'oak') c.lerp(AUTUMN_OAK.clone().offsetHSL((h - 0.5) * 0.06, 0, (h - 0.5) * 0.08), autumn * 0.85);
    else if (kind === 'birch') c.lerp(AUTUMN_BIRCH, autumn * 0.85);
    else if (kind === 'pine' || kind === 'fir') c.lerp(AUTUMN_PINE, autumn * 0.25);
  }
  if (spring > 0 && (kind === 'oak' || kind === 'birch')) c.lerp(FRESH, spring * 0.35);
}
