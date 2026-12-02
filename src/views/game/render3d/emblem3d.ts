// Player emblems on the 3D models (Alex, 2026-12-02): every emblem is drawn once, in white, into one
// small texture atlas, and each decal is a flat quad whose corners pick its emblem's cell. The decal
// material is that white texture tinted with the team's colour (like teamMat), cut out by alpha
// test rather than blended, so the batches (instancer.ts) still draw every team's decals together.
import * as THREE from 'three';
import { EMBLEM_IDS, type EmblemId } from '../../../data/emblem.ts';
import { teamColors } from '../../../data/team.ts';
import { G } from '../../../game/state.ts';
import { drawEmblem } from '../../../components/emblem/emblem.ts';
import { geo, teamTint, tintAs } from './materials.ts';

const CELL = 128, COLS = 4, ROWS = Math.ceil(EMBLEM_IDS.length / COLS), PAD = 10;

let atlas: THREE.Texture | null = null;
function atlasTex(): THREE.Texture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = CELL * COLS;
  c.height = CELL * ROWS;
  const ctx = c.getContext('2d');
  if (ctx) EMBLEM_IDS.forEach((id, i) => drawEmblem(ctx, id, (i % COLS) * CELL + PAD, Math.floor(i / COLS) * CELL + PAD, CELL - PAD * 2));
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}

/** A square decal `w` across facing +z, its corners on the emblem's cell of the atlas. */
const quad = (id: EmblemId, w: number): THREE.BufferGeometry => geo(`emb${id},${w}`, () => {
  const g = new THREE.PlaneGeometry(w, w), i = EMBLEM_IDS.indexOf(id);
  const u0 = (i % COLS) / COLS, v1 = 1 - Math.floor(i / COLS) / ROWS, du = 1 / COLS, dv = 1 / ROWS;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * du, v1 - dv + uv.getY(k) * dv);
  return g;
});

const mats = new Map<string, THREE.MeshStandardMaterial>();
const decal = (color: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, map: atlasTex(), alphaTest: 0.5, roughness: 0.6, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

/** Shades of the side's colour an emblem can be painted in, plus white and black for contrast on a team-coloured cloth. */
export type EmblemShade = 'm' | 'd' | 'l' | 'w' | 'k';

function emblemMat(team: number, shade: EmblemShade): THREE.MeshStandardMaterial {
  const color = shade === 'w' ? '#f4eee0' : shade === 'k' ? '#1a1a1c' : teamColors(team)[shade];
  let m = mats.get(color);
  if (!m) {
    m = decal(color);
    let base = mats.get('base');
    if (!base) { base = decal('#ffffff'); mats.set('base', base); }
    tintAs(m, base);
    mats.set(color, m);
  }
  return m;
}

/** The team's emblem, or null for a side with none (wild creatures, demons). */
export const emblemOf = (team: number): EmblemId | null => (team >= 0 ? G.emblems[team] ?? null : null);

/** What the emblems are, for model caches: a template built under other emblems is built again. */
export const emblemKey = (): string => G.emblems.join(',');

/**
 * The team's emblem as a decal `w` across at (x, y, z), facing +z; turn it with ry (radians about y).
 * Null when the side has no emblem. The decal casts no shadow (it lies on a surface).
 */
export function emblem(team: number, w: number, shade: EmblemShade, x = 0, y = 0, z = 0, ry = 0): THREE.Mesh | null {
  const id = emblemOf(team);
  if (!id) return null;
  const m = new THREE.Mesh(quad(id, w), emblemMat(team, shade));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.receiveShadow = true;
  return m;
}

/** Decals on both faces of a flat thing `thick` deep (a flag, a banner, a shield), centred at (x, y, z) and facing ±z. */
export function emblems2(team: number, w: number, shade: EmblemShade, x: number, y: number, z: number, thick: number): THREE.Object3D[] {
  const off = thick / 2 + 0.002;
  return [emblem(team, w, shade, x, y, z + off), emblem(team, w, shade, x, y, z - off, Math.PI)].filter((m): m is THREE.Mesh => !!m);
}

/** Add `objs` to `to` (skipping nothing; a tidy way to add emblems2's decals). */
export const addAll = (to: THREE.Object3D, objs: (THREE.Object3D | null)[]): void => { for (const o of objs) if (o) to.add(o); };

const tmpBox = new THREE.Box3(), tmpC = new THREE.Vector3(), tmpS = new THREE.Vector3();

/**
 * Paint the emblem on both faces of a model's flag (its `flag` part): on each thin team-coloured
 * cloth facing ±z that is big enough to hold it, in the team's light shade so it stands out on
 * the cloth. Runs on every model before baking (models.ts cached), so every flag gets it.
 */
export function flagEmblems(parts: Record<string, THREE.Object3D>, team: number): void {
  const flag = parts.flag;
  if (!flag || !emblemOf(team)) return;
  const cloths: THREE.Mesh[] = [];
  flag.traverse((o) => { if (o instanceof THREE.Mesh && teamTint(o.material as THREE.Material)) cloths.push(o); });
  for (const c of cloths) {
    c.geometry.computeBoundingBox();
    tmpBox.copy(c.geometry.boundingBox as THREE.Box3);
    tmpBox.getSize(tmpS);
    tmpBox.getCenter(tmpC);
    if (tmpS.z > 0.03 || tmpS.x < 0.15 || tmpS.y < 0.1) continue;
    addAll(c, emblems2(team, Math.min(tmpS.x, tmpS.y) * 0.85, 'l', tmpC.x, tmpC.y, tmpC.z, tmpS.z));
  }
}

/** The decals that exist (a side without an emblem gets none), to spread into a group. */
export const only = (...objs: (THREE.Mesh | null)[]): THREE.Mesh[] => objs.filter((o): o is THREE.Mesh => !!o);
