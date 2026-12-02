// Heavy shells: the Artillery Tank's howitzer and Big Bertha, and the Grenadier's grenades. Each is a real shell (steel body,
// copper driving band) flying nose first along its arc, its base glowing hot, a thin smoke trail
// curling behind it. The gun belches a blast of flame and smoke as it fires, and where the shell
// lands it bursts in a flash and a fireball, earth thrown up in a ring, a shockwave racing out over
// the ground and a column of black smoke rolling up. The fire and smoke are burn3d.ts particles,
// so they thin out on phones and slow frames like every other fire.
import * as THREE from 'three';
import { G, type Projectile as Proj } from '../../../game/state.ts';
import { TS } from '../../../game/const.ts';
import { seenAt } from '../../../game/fog.ts';
import { lobSlope } from '../../../game/combat.ts';
import { WEAPON, type WeaponType } from '../../../data/weapon.ts';
import { S } from './scene.ts';
import { mat } from './materials.ts';
import { surfaceY } from './heights.ts';
import { PUFF, fireBudget, puff } from './burn3d.ts';

/** how big each heavy shell is drawn and how hard it lands (1 = the Artillery Tank's) */
const HEAVY: Partial<Record<string, number>> = { howitzer: 1, bertha: 1.7, grenade: 0.5 };
/** weapons whose rounds are drawn as a stubby grenade, not an artillery shell */
const GRENADES = new Set(['grenade']);

/** A shell the view draws itself (not as fx3d.ts's glowing dot). */
export const heavyShell = (p: Proj): boolean => p.kind === 'shell' && p.gx != null && !!HEAVY[p.weapon];

const layer = new THREE.Group();

// the shell, nose along +x: boat tail, straight body, ogive nose
function shellGeo(): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, -0.2], [0.046, -0.2], [0.06, -0.165], [0.062, 0.05], [0.055, 0.11], [0.04, 0.16], [0.02, 0.195], [0, 0.21]];
  return new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 12).rotateZ(-Math.PI / 2);
}
const bodyGeo = shellGeo();
const bandGeo = new THREE.CylinderGeometry(0.067, 0.067, 0.035, 12, 1, true).rotateZ(-Math.PI / 2).translate(-0.12, 0, 0);
const baseGeo = new THREE.CircleGeometry(0.047, 12).rotateY(-Math.PI / 2).translate(-0.201, 0, 0);
const bodyMat = mat('#55584a', { metal: 0.55, rough: 0.4 });
const bandMat = mat('#b8743c', { metal: 0.7, rough: 0.3 });
const baseMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.75, 0.25), toneMapped: false });

// a launcher grenade, nose along +x: brass cartridge case, olive body with a yellow band, rounded fuze
// nose. Drawn at the Grenadier's scale (HEAVY.grenade), so it is built big here.
function grenadeGeo(): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, -0.1], [0.07, -0.1], [0.072, 0.02], [0.068, 0.07], [0.055, 0.105], [0.03, 0.125], [0, 0.13]];
  return new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 12).rotateZ(-Math.PI / 2);
}
const gBodyGeo = grenadeGeo();
const gCaseGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.06, 12).rotateZ(-Math.PI / 2).translate(-0.13, 0, 0);
const gBandGeo = new THREE.CylinderGeometry(0.0735, 0.0735, 0.02, 12, 1, true).rotateZ(-Math.PI / 2).translate(0.03, 0, 0);
const gBodyMat = mat('#4f5a2c', { metal: 0.2, rough: 0.55 });
const gBandMat = mat('#d8b22a', { rough: 0.5 });
const gCaseMat = mat('#c8a048', { metal: 0.75, rough: 0.3 });
const gPool: THREE.Mesh[] = [];
function grenadeMesh(i: number): THREE.Mesh {
  let me = gPool[i];
  if (!me) {
    me = new THREE.Mesh(gBodyGeo, gBodyMat);
    me.castShadow = true;
    me.rotation.order = 'YZX';
    me.add(new THREE.Mesh(gCaseGeo, gCaseMat), new THREE.Mesh(gBandGeo, gBandMat));
    gPool.push(me);
    layer.add(me);
  }
  return me;
}

const pool: THREE.Mesh[] = [];
function shellMesh(i: number): THREE.Mesh {
  let me = pool[i];
  if (!me) {
    me = new THREE.Mesh(bodyGeo, bodyMat);
    me.castShadow = true;
    me.rotation.order = 'YZX';
    me.add(new THREE.Mesh(bandGeo, bandMat), new THREE.Mesh(baseGeo, baseMat));
    pool.push(me);
    layer.add(me);
  }
  return me;
}

// shockwaves: a bright ring racing out over the ground from each blast
const RINGS = 24, RING_LIFE = 0.5;
const rings = new THREE.InstancedMesh(
  new THREE.RingGeometry(0.88, 1, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  RINGS,
);
rings.setColorAt(0, new THREE.Color());
rings.frustumCulled = false;
rings.renderOrder = 4;
const waves: { x: number; y: number; z: number; r: number; t: number }[] = [];

/** every heavy shell's last spot (tiles), so it can trail smoke over the stretch it flew and burst where it lands */
const flying = new Map<Proj, { x: number; y: number; z: number; s: number }>();

/** The gun fires: a flash and a gout of flame out of the muzzle, and a cloud of smoke rolling out round it. */
function muzzle(x: number, y: number, z: number, a: number, s: number): void {
  const b = fireBudget(), cx = Math.cos(a), cz = Math.sin(a);
  puff(PUFF.glow, x, y, z, 2.6 * s, 0.18);
  for (let j = Math.round(6 * s * b) + 1; j > 0; j--) {
    const v = 1.5 + Math.random() * 2.5;
    puff(PUFF.flame, x, y, z, 0.28 * s, 0.22, [cx * v + (Math.random() - 0.5), 0.2 + Math.random() * 0.4, cz * v + (Math.random() - 0.5)]);
  }
  for (let j = Math.round(8 * s * b) + 2; j > 0; j--) {
    const o = Math.random() * 6.283, v = 0.4 + Math.random() * 0.8;
    puff(PUFF.smoke, x, y, z, 0.3 * s, 1.6 + Math.random(), [cx * 0.9 + Math.cos(o) * v, 0.15 + Math.random() * 0.3, cz * 0.9 + Math.sin(o) * v]);
  }
}

/** The shell bursts: flash, fireball, earth flung up in a ring, embers, a shockwave and a column of black smoke. */
function blast(x: number, y: number, z: number, w: string, s: number): void {
  const b = fireBudget(), r = (WEAPON[w as WeaponType]?.splash ?? 30) / TS, rnd = Math.random;
  puff(PUFF.glow, x, y + 0.3, z, r * 4.5, 0.3);
  puff(PUFF.glow, x, y + 0.2, z, r * 2.5, 0.8);
  // the fireball: flames burst out and up, a few shoot high as the stalk of the cloud
  for (let j = Math.round((16 + 12 * s) * b) + 4; j > 0; j--) {
    const a = rnd() * 6.283, v = (0.8 + rnd() * 1.6) * r;
    puff(PUFF.flame, x + Math.cos(a) * r * 0.2, y + 0.05, z + Math.sin(a) * r * 0.2, r * (0.45 + rnd() * 0.5) + 0.1, 0.5 + rnd() * 0.4,
      [Math.cos(a) * v, 0.6 + rnd() * 1.6 * Math.sqrt(s), Math.sin(a) * v]);
  }
  for (let j = Math.round(4 * s * b) + 1; j > 0; j--)
    puff(PUFF.flame, x + (rnd() - 0.5) * r * 0.3, y + 0.2, z + (rnd() - 0.5) * r * 0.3, r * 0.55, 0.7 + rnd() * 0.3, [(rnd() - 0.5) * 0.3, 2.2 + rnd() * 1.4 * s, (rnd() - 0.5) * 0.3]);
  // embers and hot splinters flung far
  for (let j = Math.round(14 * s * b) + 2; j > 0; j--) {
    const a = rnd() * 6.283, v = 1.5 + rnd() * 3 * s;
    puff(PUFF.ember, x, y + 0.15, z, 0.06, 0.6 + rnd() * 0.8, [Math.cos(a) * v, 1.5 + rnd() * 3, Math.sin(a) * v]);
  }
  // earth thrown out in a low ring, then hanging in the air
  for (let j = Math.round((10 + 6 * s) * b) + 3; j > 0; j--) {
    const a = rnd() * 6.283, v = (2 + rnd() * 2) * r;
    puff(PUFF.dust, x + Math.cos(a) * r * 0.3, y + 0.1, z + Math.sin(a) * r * 0.3, r * (0.5 + rnd() * 0.3), 1.4 + rnd() * 0.8,
      [Math.cos(a) * v, 0.3 + rnd() * 0.6, Math.sin(a) * v]);
  }
  // black smoke boiling up from the fire, lit orange from below at first
  for (let j = Math.round(7 * s * b) + 2; j > 0; j--)
    puff(PUFF.black, x + (rnd() - 0.5) * r * 0.6, y + 0.3 + rnd() * 0.4, z + (rnd() - 0.5) * r * 0.6, r * (0.5 + rnd() * 0.3), 2 + rnd() * 1.2,
      [(rnd() - 0.5) * 0.3, 0.7 + rnd() * 0.9 * s, (rnd() - 0.5) * 0.3]);
  if (waves.length >= RINGS) waves.shift();
  waves.push({ x, y, z, r: r * 1.5, t: G.gameT });
}

/** Thin grey smoke left all along the stretch the shell flew this frame, and its base burning hot. */
function trail(x: number, y: number, z: number, last: { x: number; y: number; z: number; s: number }): void {
  const dx = x - last.x, dy = y - last.y, dz = z - last.z, len = Math.hypot(dx, dy, dz), s = last.s;
  if (len <= 0) return;
  const ux = dx / len, uy = dy / len, uz = dz / len, tail = 0.2 * s;
  for (let j = Math.min(30, Math.round(len * 14 * fireBudget() + Math.random())); j > 0; j--) {
    const t = Math.random();
    puff(PUFF.smoke, x - dx * t - ux * tail, y - dy * t - uy * tail, z - dz * t - uz * tail, 0.15 * s, 1.4 + Math.random() * 0.9,
      [(Math.random() - 0.5) * 0.08, 0.05 + Math.random() * 0.1, (Math.random() - 0.5) * 0.08]);
  }
  puff(PUFF.flame, x - ux * tail, y - uy * tail, z - uz * tail, 0.13 * s, 0.09, [-ux * 0.5, 0, -uz * 0.5]);
}

const tint = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();

/** Draw the heavy shells in flight and their smoke, and burst the ones that landed. `dt` 0 while paused. */
export function updateShells3d(dt: number): void {
  let n = 0, ng = 0;
  const live = new Set<Proj>();
  for (const p of G.projs) {
    if (!heavyShell(p)) continue;
    live.add(p);
    const s = HEAVY[p.weapon]!, x = p.x / TS, z = p.y / TS, y = surfaceY(x, z) + p.z / TS + 0.1, last = flying.get(p);
    if (dt > 0) {
      if (!last) { if (seenAt(p.x, p.y)) muzzle(x, y, z, p.a, s); }
      else if (seenAt(p.x, p.y)) trail(x, y, z, last);
      flying.set(p, { x, y, z, s });
    }
    if (!seenAt(p.x, p.y)) continue;
    const me = GRENADES.has(p.weapon) ? grenadeMesh(ng++) : shellMesh(n++);
    me.visible = true;
    me.position.set(x, y, z);
    me.rotation.set(0, -p.a, Math.atan(lobSlope(p)));
    me.scale.setScalar(s);
  }
  for (let i = n; i < pool.length; i++) pool[i].visible = false;
  for (let i = ng; i < gPool.length; i++) gPool[i].visible = false;
  for (const [p, l] of flying) {
    if (live.has(p)) continue;
    flying.delete(p);
    if (p.gx == null || p.gy == null || !seenAt(p.gx, p.gy)) continue;
    const gx = p.gx / TS, gz = p.gy / TS;
    blast(gx, surfaceY(gx, gz) + 0.05, gz, p.weapon, l.s);
  }
  // shockwaves: fast at first, slowing as they fade
  let nr = 0;
  for (const w of waves) {
    const k = (G.gameT - w.t) / RING_LIFE;
    if (k < 0 || k >= 1) continue;
    const rr = w.r * (0.25 + 0.75 * (1 - (1 - k) * (1 - k)));
    rings.setMatrixAt(nr, m4.compose(v.set(w.x, w.y + 0.06, w.z), q.identity(), sc.set(rr, 1, rr)));
    rings.setColorAt(nr++, tint.setRGB(1, 0.8, 0.55).multiplyScalar((1 - k) * (1 - k) * 0.8));
  }
  while (waves.length && G.gameT - waves[0].t >= RING_LIFE) waves.shift();
  rings.count = nr;
  rings.instanceMatrix.needsUpdate = true;
  if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
}

export function initShells3d(): void {
  S.scene.remove(layer);
  layer.clear();
  pool.length = 0;
  gPool.length = 0;
  flying.clear();
  waves.length = 0;
  layer.add(rings);
  S.scene.add(layer);
}
