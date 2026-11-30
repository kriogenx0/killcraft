// A flood's water (game/flood.ts): one murky sheet at the flood's water line over the ground it
// reaches. Ground higher than the line hides it, so the shore follows the land; an alpha map of the
// flooded tiles keeps it off low ground the water can't get to.
import * as THREE from 'three';
import { G } from '../../../game/state.ts';
import { MW, MH } from '../../../game/const.ts';
import { FLOOD_RADIUS } from '../../../data/weather.ts';
import { floodLevel } from '../../../game/flood.ts';
import { WATER_LEVEL } from '../../../data/map.ts';
import { ctx2d, mkCanvas } from '../../../util/canvas.ts';

const N = FLOOD_RADIUS * 2 + 3;
let sheet: THREE.Mesh | null = null, mask: HTMLCanvasElement | null = null, tex: THREE.CanvasTexture | null = null;
let shown = '';

export function initFlood3d(parent: THREE.Object3D): void {
  mask = mkCanvas(N, N);
  tex = new THREE.CanvasTexture(mask);
  tex.magFilter = THREE.LinearFilter;
  const mat = new THREE.MeshStandardMaterial({ color: '#56717a', roughness: 0.04, metalness: 0.1, envMapIntensity: 1.4, transparent: true, opacity: 0.78, depthWrite: false, alphaMap: tex, userData: { noSnow: true } });
  sheet = new THREE.Mesh(new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2), mat);
  sheet.renderOrder = 1;
  sheet.receiveShadow = true;
  sheet.visible = false;
  parent.add(sheet);
  shown = '';
}

/** Each frame: raise or lower the sheet with the water, and redraw where it reaches when that changes. */
export function updateFlood3d(): void {
  if (!sheet || !mask || !tex) return;
  const f = G.weather?.flood, level = floodLevel();
  sheet.visible = !!f && level > WATER_LEVEL + 0.01;
  if (!f || !sheet.visible) return;
  const x0 = f.x - (N >> 1), y0 = f.y - (N >> 1);
  sheet.position.set(x0 + N / 2, level, y0 + N / 2);
  const g = ctx2d(mask), img = g.createImageData(N, N);
  let sig = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const tx = x0 + x, ty = y0 + y;
    const on = tx >= 0 && ty >= 0 && tx < MW && ty < MH && G.flood[ty * MW + tx] > 0;
    const o = (y * N + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = on ? 255 : 0;
    img.data[o + 3] = 255;
    if (on) sig = (sig * 31 + y * N + x) | 0;
  }
  const key = `${f.x},${f.y},${sig}`;
  if (key === shown) return;
  shown = key;
  g.putImageData(img, 0, 0);
  tex.needsUpdate = true;
}
