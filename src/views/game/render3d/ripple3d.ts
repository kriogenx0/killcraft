/**
 * Heavy blasts send a ripple through the ground (Alex 2026-12-04: "Don't shake the screen. Create a
 * ripple in the ground for up to 8 squares"): a catapult stone, an artillery or Big Bertha shell, a
 * meteor or a big building coming down sends a ring of waves rolling out across the terrain, up to
 * 8 tiles for the biggest blasts, settling as it spreads.
 *
 * The ground (and the fog sheet over it) is bent in its vertex shader, so it costs nothing on the
 * CPU beyond a few uniforms a frame. At most RIPPLES run at once; a new one replaces the oldest.
 * Off when the system asks for reduced motion.
 */
import * as THREE from 'three';
import { G, hooks, tileOf } from '../../../game/state.ts';
import { MW, TS } from '../../../game/const.ts';

const RIPPLES = 8;
/** how far the biggest blast's ripple reaches (tiles), how fast the ring rolls out (tiles/s) */
const REACH = 8, SPEED = 11;
/** crest height (tiles) of a power-1 blast right where it lands */
const HEIGHT = 0.9;

/** x, z (tiles), seconds since it landed, power (0 = none) */
const rips = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 99, 0));
const born = new Float64Array(RIPPLES);
let next = 0;

/** Shared by every material that bends with the ground. */
const uniforms = { uRip: { value: rips } };

const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A heavy blast of `power` (about 0.3 a Titan's club, 1 a Big Bertha shell) at a spot (px). */
export function rippleAt(x: number, y: number, power: number): void {
  if (G.headless || power <= 0 || reduced()) return;
  if (G.vis[tileOf(y) * MW + tileOf(x)] !== 2) return; // nothing seen under the fog
  const r = rips[next];
  r.set(x / TS, y / TS, 0, Math.min(1, power));
  born[next] = performance.now() / 1000;
  next = (next + 1) % RIPPLES;
}

export function initRipples(): void {
  hooks.shake = rippleAt;
  for (const r of rips) r.set(0, 0, 99, 0);
}

/** Age the ripples (each frame). */
export function updateRipples(): void {
  const now = performance.now() / 1000;
  for (let i = 0; i < RIPPLES; i++) {
    const r = rips[i];
    if (r.w <= 0) continue;
    r.z = now - born[i];
    if (r.z > REACH / SPEED + 0.6) r.w = 0; // rolled out and settled
  }
}

/**
 * GLSL: how far the ground rises at a spot `p` (x, z tiles), and its slope (d/dx, d/dz) for lighting.
 * Each ripple is a ring of a few waves behind a front rolling out at SPEED, fading toward its reach
 * (3 tiles + 5 per unit of power, so up to 8) and dying away over time.
 */
const RIPPLE_GLSL = `
uniform vec4 uRip[${RIPPLES}];
vec3 groundRipple(vec2 p) {
  vec3 o = vec3(0.0);
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRip[i];
    if (r.w <= 0.0) continue;
    vec2 dv = p - r.xy;
    float d = length(dv), reach = 3.0 + 5.0 * r.w, behind = r.z * ${SPEED.toFixed(1)} - d;
    if (d > reach || behind < 0.0) continue;
    float env = r.w * ${HEIGHT.toFixed(2)} * (1.0 - d / reach) * exp(-behind * 0.35) * smoothstep(0.0, 0.6, behind) * max(0.0, 1.0 - r.z / (reach / ${SPEED.toFixed(1)} + 0.5));
    float ph = behind * 3.2;
    o.x += env * sin(ph);
    vec2 dir = dv / max(d, 0.001);
    o.yz -= dir * env * 3.2 * cos(ph); // the ring's slope, for the light to catch its crests
  }
  return o;
}
`;

/** Bend a material's ground with the ripples (call from its onBeforeCompile). Its mesh must sit unmoved at the origin. */
export function addRipple(shader: THREE.WebGLProgramParametersWithUniforms, normals: boolean): void {
  shader.uniforms.uRip = uniforms.uRip;
  shader.vertexShader = RIPPLE_GLSL + shader.vertexShader;
  if (normals && shader.vertexShader.includes('#include <beginnormal_vertex>')) {
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      vec3 rip = groundRipple(position.xz);
      objectNormal = normalize(objectNormal + vec3(-rip.y, 0.0, -rip.z));`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += rip.x;`);
  } else {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += groundRipple(position.xz).x;`);
  }
}
