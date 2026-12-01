// Snow cover (game/weather.ts G.weather.snow): one shared uniform whitens every lit surface that
// faces the sky, so the ground, trees, buildings and the tops of troops turn white together as the
// snow piles up, and green again as it thaws. The ground fills in and melts in patches (a little
// noise over the map); models whiten evenly. Steep faces (cliffs, walls, the sides of things) stay
// bare, like the winter maps. It is a few lines in each shader, so it costs next to nothing, and
// nothing at all to change from frame to frame.
import * as THREE from 'three';
import { G } from '../../../game/state.ts';

/** Shared by every patched shader: how white the world is (0..1). */
const cover = { value: 0 };

/** Lit materials get snow; glows, water, effects and anything see-through don't. */
const snowy = (m: THREE.Material): boolean =>
  !m.transparent && !m.userData.noSnow && (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial);

const NOISE = `
uniform float uSnow;
float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snowNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * Add the snow to a shader. Materials with their own onBeforeCompile (the ground, the trees) call
 * this from it; every other material gets it from the Material default below. `ground` lays it in patches.
 */
export function addSnow(shader: THREE.WebGLProgramParametersWithUniforms, ground = false): void {
  shader.uniforms.uSnow = cover;
  if (ground) {
    shader.vertexShader = 'varying vec2 vSnowW;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vSnowW = (modelMatrix * vec4(transformed, 1.0)).xz;`);
  }
  const amount = ground
    ? // the ground: patches fill in as it piles up, and the thinnest go first in the thaw
      `float sn = snowNoise(vSnowW * 0.33) * 0.65 + snowNoise(vSnowW * 1.7) * 0.35;
       float sc = smoothstep(sn - 0.07, sn + 0.07, uSnow * 1.3 - 0.15) * smoothstep(0.62, 0.86, sUp) * 0.92;
       vec3 white = mix(vec3(0.8, 0.85, 0.92), vec3(0.94, 0.95, 0.97), sn);`
    : // models: a light dusting on top only, so a side's colours always show (Alex 2026-12-01: less snow on units)
      `float sc = smoothstep(0.2, 0.9, uSnow) * smoothstep(0.55, 0.9, sUp) * 0.4;
       vec3 white = vec3(0.9, 0.93, 0.97);`;
  shader.fragmentShader = (ground ? 'varying vec2 vSnowW;\n' : '') + NOISE + shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    if (uSnow > 0.001) {
      float sUp = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
      ${amount}
      diffuseColor.rgb = mix(diffuseColor.rgb, white, sc);
      #ifdef STANDARD
        metalnessFactor *= 1.0 - sc;
        roughnessFactor = mix(roughnessFactor, 0.88, sc);
      #endif
    }`);
}

// Every material without its own onBeforeCompile gets the snow (Material's own is a no-op).
const proto = THREE.Material.prototype as THREE.Material & { __snow?: boolean };
if (!proto.__snow) {
  proto.__snow = true;
  proto.onBeforeCompile = function (this: THREE.Material, shader) { if (snowy(this)) addSnow(shader); };
  proto.customProgramCacheKey = function (this: THREE.Material) { return snowy(this) ? 'snow' : ''; };
}

/** Follow the weather's snow cover. Call once a frame. */
export function updateSnowCover(): void {
  cover.value = G.snow ? 0 : (G.weather?.snow ?? 0); // a winter map is painted white already
}

/** Draw something with no snow on it: the pictures of units and buildings (icon3d.ts) never show the weather. */
export function withoutSnow(draw: () => void): void {
  const was = cover.value;
  cover.value = 0;
  try { draw(); } finally { cover.value = was; }
}
