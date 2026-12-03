// Blood (Alex 2026-11-30: "Add lots of blood. Allow disable"). Living things (soldiers, creatures,
// demons) spray blood when struck, harder the bigger the wound and the bigger the beast, and leave
// splats and spreading pools on the ground that dry darker and fade away. Machines (tanks, aircraft,
// ships, the cyborgs) never bleed (Alex 2026-12-01): they leak black oil instead.
//
// Purely for show: it watches the entities' health and the corpses and wrecks the game leaves, so it
// works the same in solo and online games and changes nothing in the game itself. Pooled and capped:
// one instanced draw for the flying drops and one for every stain on the ground. The pause menu's
// Blood button (V.blood, remembered per device) turns it all off.
import * as THREE from 'three';
import { G, isOrganic, unitDef, type Ent } from '../../../game/state.ts';
import { TS } from '../../../game/const.ts';
import { seenAt } from '../../../game/fog.ts';
import { mulberry32 } from '../../../util/math.ts';
import { mkCanvas, ctx2d } from '../../../util/canvas.ts';
import { S } from './scene.ts';
import { V } from '../view_state.ts';
import { shownToPlayer } from '../render/minimap.ts';
import { midHeight } from './entities3d.ts';
import { groundY, heightAt, slopeAt, standLift, surfaceY } from './heights.ts';

/** most drops in the air at once, and most stains on the ground (the oldest gives way) */
const DROPS = 1400, STAINS = 420;
/** how many of the oldest stain slots fade out ahead of being reused when the ring is full */
const RECYCLE_FADE = 90;
/** tiles per second squared */
const GRAVITY = 16;
/** stain kinds: 0 blood, 1 oil */
const BLOOD = 0, OIL = 1;

type Gore = 'blood' | 'oil' | 'both' | null;

/** What a unit bleeds: blood for living things, oil for everything mechanical (cyborgs included). */
export function goreOf(e: Ent): Gore {
  if (e.kind !== 'unit') return null;
  const d = unitDef(e);
  if (isOrganic(e) || d.beast || d.demon) return 'blood';
  return 'oil';
}

// ---- drops in flight -------------------------------------------------------------------------

const dx = new Float32Array(DROPS), dy = new Float32Array(DROPS), dz = new Float32Array(DROPS);
const vx = new Float32Array(DROPS), vy = new Float32Array(DROPS), vz = new Float32Array(DROPS);
const dSize = new Float32Array(DROPS), dKind = new Uint8Array(DROPS), dStain = new Float32Array(DROPS);
let nDrops = 0;

const dropMesh = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(1, 0),
  new THREE.MeshLambertMaterial({ color: '#fff' }),
  DROPS,
);
dropMesh.frustumCulled = false;
(dropMesh.material as THREE.Material).userData.noSnow = true; // drops in flight don't gather snow
dropMesh.count = 0;
dropMesh.renderOrder = 4;
dropMesh.setColorAt(0, new THREE.Color());

/** Throw one drop: from (x, y, z) in tiles, y up, with a velocity in tiles a second. */
function drop(kind: number, x: number, y: number, z: number, ux: number, uy: number, uz: number, size: number, stain: number): void {
  if (nDrops >= DROPS) return;
  const i = nDrops++;
  dx[i] = x; dy[i] = y; dz[i] = z; vx[i] = ux; vy[i] = uy; vz[i] = uz;
  dSize[i] = size; dKind[i] = kind; dStain[i] = stain;
}

// ---- stains on the ground --------------------------------------------------------------------

const sX = new Float32Array(STAINS), sZ = new Float32Array(STAINS), sR = new Float32Array(STAINS), sRot = new Float32Array(STAINS);
const sBorn = new Float32Array(STAINS), sLife = new Float32Array(STAINS), sGrow = new Float32Array(STAINS);
const sKind = new Uint8Array(STAINS), sVar = new Uint8Array(STAINS), sY = new Float32Array(STAINS);
const sTilt = new Float32Array(STAINS * 4);
let nStains = 0, nextStain = 0;

/**
 * Four splat shapes in a 2x2 sheet, white on black: a round pool with a ragged edge, a splash with a
 * spray of droplets, a streak flung one way, and a scatter of spots.
 */
function splatTexture(): THREE.CanvasTexture {
  const N = 256, H = N / 2, c = mkCanvas(N, N), g = ctx2d(c), rnd = mulberry32(1337);
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  g.fillStyle = '#fff';
  const blob = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * H + H / 2, oy = Math.floor(v / 2) * H + H / 2;
    g.save();
    g.beginPath();
    g.rect(ox - H / 2, oy - H / 2, H, H);
    g.clip();
    g.filter = 'blur(1.2px)';
    if (v === 0) {
      // pool: overlapping lobes, a few runnels
      for (let i = 0; i < 14; i++) { const a = rnd() * 6.28, d = rnd() * 22; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 14 + rnd() * 16); }
      for (let i = 0; i < 6; i++) { const a = rnd() * 6.28, d = 38 + rnd() * 14; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 3 + rnd() * 4); }
    } else if (v === 1) {
      // splash: a core and droplets flung all round
      for (let i = 0; i < 6; i++) { const a = rnd() * 6.28, d = rnd() * 12; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 9 + rnd() * 10); }
      for (let i = 0; i < 30; i++) { const a = rnd() * 6.28, d = 20 + rnd() * 38; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 1.2 + rnd() * 3.6 * (1 - d / 70)); }
    } else if (v === 2) {
      // streak: flung one way (+x), thinning out
      for (let i = 0; i < 26; i++) { const t = i / 26, w = 16 * (1 - t) + 2; blob(ox - 40 + t * 90, oy + (rnd() - 0.5) * 10 * t, w * (0.7 + rnd() * 0.5)); }
      for (let i = 0; i < 14; i++) blob(ox + 10 + rnd() * 48, oy + (rnd() - 0.5) * 50, 1 + rnd() * 3);
    } else {
      // spots: a scatter of drips
      for (let i = 0; i < 22; i++) { const a = rnd() * 6.28, d = rnd() * 50; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 2 + rnd() * 7); }
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true;
  return t;
}

// A 2x multiply onto whatever is under it (out = 2 * stain * ground; mid grey leaves the ground as it
// is), so a stain reddens and darkens the ground as it's lit, in shadow, day or night, without glowing.
// instanceColor is the stain's colour already faded toward that grey.
const stainMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null as THREE.Texture | null }, uSnow: { value: 0 }, uWinter: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute float aVar;
    attribute vec3 aSnowCol;
    varying vec2 vUv;
    varying vec3 vCol;
    varying vec3 vSnowCol;
    varying vec2 vW;
    void main() {
      vUv = uv * 0.5 + vec2(mod(aVar, 2.0), floor(aVar / 2.0)) * 0.5;
      vCol = instanceColor;
      vSnowCol = aSnowCol;
      vW = (instanceMatrix * vec4(position, 1.0)).xz;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D map;
    varying vec2 vUv;
    uniform float uSnow;
    uniform float uWinter;
    varying vec3 vCol;
    varying vec3 vSnowCol;
    varying vec2 vW;
    float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float snowNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    void main() {
      float m = texture2D(map, vec2(vUv.x, 1.0 - vUv.y)).r;
      // on snow, a darker wine red (Alex 2026-12-01): the same patches as the ground's snow cover (snowcover3d.ts)
      float sn = snowNoise(vW * 0.33) * 0.65 + snowNoise(vW * 1.7) * 0.35;
      float sc = max(uWinter, smoothstep(sn - 0.07, sn + 0.07, uSnow * 1.3 - 0.15));
      gl_FragColor = vec4(mix(vec3(0.5), mix(vCol, vSnowCol, sc), m), 1.0);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.DstColorFactor,
  blendDst: THREE.SrcColorFactor,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});

const stainGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const aVar = new THREE.InstancedBufferAttribute(new Float32Array(STAINS), 1);
stainGeo.setAttribute('aVar', aVar);
const aSnowCol = new THREE.InstancedBufferAttribute(new Float32Array(STAINS * 3), 3);
stainGeo.setAttribute('aSnowCol', aSnowCol);
const stainMesh = new THREE.InstancedMesh(stainGeo, stainMat, STAINS);
stainMesh.frustumCulled = false;
stainMesh.count = 0;
// over the ground and the water, under the fog-of-war sheet (2)
stainMesh.renderOrder = 1.5;
stainMesh.setColorAt(0, new THREE.Color());

const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
const FRESH = new THREE.Color(0.42, 0.0, 0.0), OILC = new THREE.Color(0.06, 0.06, 0.07);
/** stain colours for the 2x multiply: fresh blood reddens, dried goes brown, oil blackens */
// Alex 2026-12-03 "blood is too bright": all blood colours ~15% darker (oil unchanged)
const S_FRESH = new THREE.Color(0.84, 0.03, 0.025), S_DRIED = new THREE.Color(0.36, 0.065, 0.04), S_OIL = new THREE.Color(0.05, 0.05, 0.06), GREY = new THREE.Color(0.5, 0.5, 0.5);
/**
 * on snow (Alex 2026-12-01: "Blood in snow should be darker wine red"): the 2x multiply over white
 * would glare bright red, so these are about half the wine red wanted, fresh and dried
 */
const W_FRESH = new THREE.Color(0.29, 0.01, 0.06), W_DRIED = new THREE.Color(0.2, 0.017, 0.043), WINE_DROP = new THREE.Color(0.43, 0.0, 0.085);
const wcol = new THREE.Color();

/** Lay a stain at (x, z) tiles, radius r; it spreads out over `grow` seconds and lasts `life`. None on water. */
function stain(kind: number, x: number, z: number, r: number, life: number, grow: number, variant: number, rot = Math.random() * 6.28): void {
  const h = heightAt(x, z);
  if (surfaceY(x, z) > h + 0.01) return; // it washes away in water
  const i = nextStain;
  nextStain = (nextStain + 1) % STAINS;
  nStains = Math.min(STAINS, nStains + 1);
  sX[i] = x; sZ[i] = z; sY[i] = h; sR[i] = r; sRot[i] = rot; sKind[i] = kind; sVar[i] = variant;
  sBorn[i] = G.gameT; sLife[i] = life; sGrow[i] = grow;
  // lie along the slope, so it neither floats nor sinks into a hillside
  const [gx, gz] = slopeAt(x, z);
  q.setFromUnitVectors(up, nrm.set(-gx, 1, -gz).normalize()).multiply(q2.setFromAxisAngle(up, rot));
  sTilt.set([q.x, q.y, q.z, q.w], i * 4);
  aVar.setX(i, variant);
  aVar.needsUpdate = true;
}

// ---- watching the battle ---------------------------------------------------------------------

/** each unit's health last frame, to see how hard it was just hit */
const lastHp = new Map<number, number>();
/** small hits (poison ticks, a scratch) add up here until there's enough to bleed */
const owed = new Map<number, number>();
/** corpses and wrecks already bled for, by the dead unit's id */
const seenDead = new Set<number>();
/** what each unit on the field bleeds, so its corpse or wreck bleeds the same once it's gone */
const goreById = new Map<number, Gore>();
let primed = false, lastT = 0;

const layer = new THREE.Group();
layer.add(dropMesh, stainMesh);

/** (Re)build for a new game: no drops, no stains, nothing seen yet. */
export function initBlood3d(): void {
  S.scene.remove(layer);
  stainMat.uniforms.map.value ??= splatTexture();
  clearBlood();
  S.scene.add(layer);
}

function clearBlood(): void {
  nDrops = 0; nStains = 0; nextStain = 0;
  lastHp.clear(); owed.clear(); seenDead.clear(); goreById.clear();
  primed = false;
  dropMesh.count = 0;
  stainMesh.count = 0;
}

/** Unit radius in tiles. */
const radiusOf = (e: Ent): number => unitDef(e).radius / TS;

/** Spray from a wounded unit: `share` is the part of its health it just lost. Away from the attacker when there is one. */
function wound(e: Ent, gore: Gore, share: number, foe: Ent | null): void {
  const r = radiusOf(e), big = Math.min(3, r / 0.2);
  const x = e.x / TS, z = e.y / TS, y = groundY(e.x, e.y) + standLift(e) + midHeight(e);
  let ax = 0, az = 0;
  if (foe) { const ddx = e.x - foe.x, ddz = e.y - foe.y, d = Math.hypot(ddx, ddz) || 1; ax = ddx / d; az = ddz / d; }
  const strength = Math.min(1, share * 4);
  const blood = gore === 'blood' || gore === 'both', oil = gore === 'oil' || gore === 'both';
  const n = Math.round((blood ? 6 : 3) + strength * (blood ? 26 : 14) * big);
  for (let i = 0; i < n; i++) {
    const kind = oil && (!blood || i % 2) ? OIL : BLOOD;
    const a = Math.random() * 6.28, sp = (0.6 + Math.random() * 1.8) * (0.7 + big * 0.35) * (0.8 + strength);
    drop(kind, x + (Math.random() - 0.5) * r * 0.6, y, z + (Math.random() - 0.5) * r * 0.6,
      Math.cos(a) * sp * 0.6 + ax * sp, 1 + Math.random() * 2.4 * (0.6 + strength), Math.sin(a) * sp * 0.6 + az * sp,
      (0.022 + Math.random() * 0.03) * (0.8 + big * 0.3), Math.random() < 0.35 ? 0.08 + Math.random() * 0.1 * big : 0);
  }
  // a splat right where it stands, bigger for a bad wound
  if (strength > 0.12 || Math.random() < 0.5) {
    const rot = foe ? Math.atan2(-az, ax) : Math.random() * 6.28;
    stain(blood ? BLOOD : OIL, x + ax * r * 0.8, z + az * r * 0.8, (0.2 + strength * 0.5) * (0.7 + big * 0.5), 60, 0.25, foe && strength > 0.15 ? 2 : 1, rot);
  }
}

/** A body falls: a last gush and a pool that spreads under it. A wreck leaves a slick of oil. */
function death(x: number, z: number, r: number, gore: Gore): void {
  const big = Math.min(4, r / 0.2), y = heightAt(x, z) + 0.2 + r;
  const blood = gore === 'blood' || gore === 'both', oil = gore === 'oil' || gore === 'both';
  const n = Math.round((blood ? 18 : 10) * big);
  for (let i = 0; i < n; i++) {
    const kind = oil && (!blood || i % 2) ? OIL : BLOOD;
    const a = Math.random() * 6.28, sp = (0.8 + Math.random() * 2.6) * (0.7 + big * 0.3);
    drop(kind, x, y, z, Math.cos(a) * sp, 1.2 + Math.random() * 3.2 * (0.7 + big * 0.2), Math.sin(a) * sp,
      (0.025 + Math.random() * 0.035) * (0.8 + big * 0.3), Math.random() < 0.4 ? 0.07 + Math.random() * 0.1 * big : 0);
  }
  if (blood) {
    stain(BLOOD, x, z, (0.38 + r * 1.3) * (0.9 + Math.random() * 0.3), 120, 5, 0);
    stain(BLOOD, x + (Math.random() - 0.5) * r * 2, z + (Math.random() - 0.5) * r * 2, 0.3 + r * 1.2, 90, 0.4, 1);
  }
  if (oil) stain(OIL, x, z, (0.35 + r * 1.2) * (0.9 + Math.random() * 0.3), 100, 3, 0);
}

function watch(): void {
  let byId: Map<number, Ent> | null = null;
  const live = new Set<number>();
  for (const e of G.ents) {
    if (e.kind !== 'unit' || e.dead) continue;
    live.add(e.id);
    const was = lastHp.get(e.id);
    lastHp.set(e.id, e.hp);
    const gore = goreOf(e);
    goreById.set(e.id, gore);
    if (!primed || was == null || e.hp >= was) continue;
    if (!gore || !shownToPlayer(e)) continue;
    const max = unitDef(e).hp, lost = (owed.get(e.id) ?? 0) + (was - e.hp);
    // machines only leak when it's a real blow; a living thing bleeds from anything that adds up to a cut
    if (lost < max * (gore === 'oil' ? 0.06 : 0.02)) { owed.set(e.id, lost); continue; }
    owed.delete(e.id);
    let foe: Ent | null = null;
    if (e.foe && G.gameT - e.foeT < 2) { byId ??= new Map(G.ents.map((f) => [f.id, f])); foe = byId.get(e.foe) ?? null; }
    wound(e, gore, lost / max, foe);
  }
  for (const d of G.decals) {
    if (d.kind !== 'corpse' && d.kind !== 'wreck') continue;
    if (seenDead.has(d.seed)) continue;
    seenDead.add(d.seed);
    // already lying there when we started (a loaded game) or out of sight: no fresh blood
    if (!primed || d.t > 1 || !seenAt(d.x, d.y)) continue;
    const r = Math.max(d.r, 6) / TS;
    const gore = goreById.get(d.seed) ?? (d.kind === 'wreck' ? 'oil' : 'blood');
    death(d.x / TS, d.y / TS, Math.max(r, 0.2), gore);
  }
  for (const id of lastHp.keys()) if (!live.has(id)) { lastHp.delete(id); owed.delete(id); goreById.delete(id); }
  if (seenDead.size > 4000) {
    const keep = new Set(G.decals.map((d) => d.seed));
    for (const id of seenDead) if (!keep.has(id)) seenDead.delete(id);
  }
  primed = true;
}

// ---- every frame -----------------------------------------------------------------------------

function stepDrops(dt: number): void {
  let w = 0;
  for (let i = 0; i < nDrops; i++) {
    vy[i] -= GRAVITY * dt;
    dx[i] += vx[i] * dt; dy[i] += vy[i] * dt; dz[i] += vz[i] * dt;
    const floor = surfaceY(dx[i], dz[i]);
    if (dy[i] <= floor) {
      // lands: maybe a spot where it hit
      if (dStain[i] > 0) stain(dKind[i], dx[i], dz[i], dStain[i], 40 + Math.random() * 25, 0.15, 3);
      continue;
    }
    if (w !== i) { dx[w] = dx[i]; dy[w] = dy[i]; dz[w] = dz[i]; vx[w] = vx[i]; vy[w] = vy[i]; vz[w] = vz[i]; dSize[w] = dSize[i]; dKind[w] = dKind[i]; dStain[w] = dStain[i]; }
    w++;
  }
  nDrops = w;
}

function drawDrops(): void {
  const snowy = G.snow || (G.weather?.snow ?? 0) > 0.5;
  for (let i = 0; i < nDrops; i++) {
    const s = dSize[i];
    // stretched along its flight, like a falling drop
    const sp = Math.hypot(vx[i], vy[i], vz[i]) || 1;
    q.setFromUnitVectors(up, nrm.set(vx[i] / sp, vy[i] / sp, vz[i] / sp));
    dropMesh.setMatrixAt(i, m4.compose(pos.set(dx[i], dy[i], dz[i]), q, scl.set(s * 0.8, s * (1 + Math.min(2, sp * 0.25)), s * 0.8)));
    dropMesh.setColorAt(i, dKind[i] === OIL ? OILC : snowy ? WINE_DROP : FRESH);
  }
  dropMesh.count = nDrops;
  dropMesh.instanceMatrix.needsUpdate = true;
  if (dropMesh.instanceColor) dropMesh.instanceColor.needsUpdate = true;
}

function drawStains(): void {
  const now = G.gameT, full = nStains === STAINS;
  for (let i = 0; i < nStains; i++) {
    const age = now - sBorn[i], k = age / sLife[i];
    if (k >= 1) { stainMesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
    // fades out over the last 40% of its life (Alex 2026-12-02: fade, never just vanish)
    let fade = Math.min(1, (1 - k) / 0.4);
    // once the ring is full, the oldest slots are next to be reused: fade them ahead of time, by how
    // soon they'll be taken, so a busy fight recycles stains that are already gone instead of popping them
    if (full) fade = Math.min(fade, ((i - nextStain + STAINS) % STAINS) / RECYCLE_FADE);
    fade = fade * fade * (3 - 2 * fade);
    // spreads out to full size, then shrinks a touch as it fades
    const grow = Math.min(1, 0.3 + 0.7 * Math.sqrt(age / sGrow[i])), r = sR[i] * grow * (0.8 + 0.2 * fade);
    q.set(sTilt[i * 4], sTilt[i * 4 + 1], sTilt[i * 4 + 2], sTilt[i * 4 + 3]);
    stainMesh.setMatrixAt(i, m4.compose(pos.set(sX[i], sY[i] + 0.03, sZ[i]), q, scl.set(r, 1, r)));
    const dried = Math.min(1, age / 30), show = 1 - fade * (sKind[i] === OIL ? 0.8 : 0.92);
    if (sKind[i] === OIL) { col.copy(S_OIL); wcol.copy(S_OIL); } else { col.copy(S_FRESH).lerp(S_DRIED, dried); wcol.copy(W_FRESH).lerp(W_DRIED, dried); }
    col.lerp(GREY, show);
    wcol.lerp(GREY, show);
    stainMesh.setColorAt(i, col);
    aSnowCol.setXYZ(i, wcol.r, wcol.g, wcol.b);
  }
  stainMesh.count = nStains;
  aSnowCol.needsUpdate = true;
  stainMesh.instanceMatrix.needsUpdate = true;
  if (stainMesh.instanceColor) stainMesh.instanceColor.needsUpdate = true;
}

/** Watch for wounds and deaths, fly the drops and age the stains. */
export function updateBlood3d(): void {
  layer.visible = V.blood;
  if (!V.blood) { if (nDrops || nStains || primed) clearBlood(); return; }
  const dt = Math.min(0.1, Math.max(0, G.gameT - lastT));
  lastT = G.gameT;
  stainMat.uniforms.uSnow.value = G.weather?.snow ?? 0;
  stainMat.uniforms.uWinter.value = G.snow ? 1 : 0;
  watch();
  if (dt > 0) stepDrops(dt);
  drawDrops();
  drawStains();
}
