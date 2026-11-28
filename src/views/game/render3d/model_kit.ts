// Building blocks for the procedural models: placing meshes, groups, limbs and rods.
import * as THREE from 'three';
import { cyl } from './materials.ts';
import { taper } from './shapes.ts';

export interface Model {
  root: THREE.Group;
  parts: Record<string, THREE.Object3D>;
  /** height of the model's top (for health bars), tiles */
  height: number;
}

export type Mat = THREE.Material;
export type Parts = Record<string, THREE.Object3D>;

export function mesh(g: THREE.BufferGeometry, m: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const me = new THREE.Mesh(g, m);
  me.position.set(x, y, z);
  me.castShadow = true;
  me.receiveShadow = true;
  return me;
}

export function group(x = 0, y = 0, z = 0, ...children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (children.length) g.add(...children);
  return g;
}

/** Set an object's rotation (radians) and return it. */
export function rot<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.rotation.set(x, y, z);
  return o;
}

/** Set an object's scale and return it. */
export function scl<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.scale.set(x, y, z);
  return o;
}

/** A limb hanging from a pivot (so it can swing): a faceted taper, thicker at the pivot. */
export function limb(x: number, y: number, z: number, len: number, thick: number, m: Mat): THREE.Group {
  return group(x, y, z, mesh(taper(len, +(thick * 1.12).toFixed(4), +(thick * 0.8).toFixed(4)), m));
}

export const along = <T extends THREE.Object3D>(o: T): T => { o.rotation.z = -Math.PI / 2; return o; }; // cylinder axis → +x
export const across = <T extends THREE.Object3D>(o: T): T => { o.rotation.x = Math.PI / 2; return o; }; // cylinder axis → z

/** A thin rod from a to b (rope, string, strut). */
export function rod(a: [number, number, number], b: [number, number, number], r: number, m: Mat, seg = 5): THREE.Mesh {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
  const me = mesh(cyl(r, r, +len.toFixed(4), seg), m);
  me.position.copy(va).add(vb).multiplyScalar(0.5);
  me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.sub(va).normalize());
  return me;
}


// ---------------------------------------------------------------- foot soldier proportions

/**
 * Foot soldiers and casters are modelled on a short, big-headed frame (hips at 0.21, neck at
 * about 0.44) and then given realistic proportions by `proportion`: legs `LIFT` longer, everything
 * above the hips raised by `LIFT`, and the head and whatever sits on it shrunk to `HEAD` around the
 * neck. Anything pinned to a soldier from outside (armour kits, rage eyes) goes through `framePoint`.
 */
export const FRAME = { hip: 0.21, neck: 0.44, lift: 0.075, head: 0.82, legLen: 0.18 };

/** Where a point on the short frame ends up on the proportioned soldier. */
export function framePoint(x: number, y: number, z: number, neck = FRAME.neck): [number, number, number] {
  if (y < neck) return [x, y + FRAME.lift, z];
  const k = FRAME.head;
  return [0.005 + (x - 0.005) * k, neck + (y - neck) * k + FRAME.lift, z * k];
}

const tmpBox = new THREE.Box3(), tmpInv = new THREE.Matrix4();

/** Give a soldier built on the short frame its real proportions (see FRAME). Returns the rise in height. */
export function proportion(body: THREE.Object3D, legs: THREE.Object3D[], neck = FRAME.neck): number {
  const { lift, head: k } = FRAME, stretch = (FRAME.legLen + lift) / FRAME.legLen;
  body.updateMatrixWorld(true);
  tmpInv.copy(body.matrixWorld).invert();
  for (const c of [...body.children]) {
    if (legs.includes(c)) {
      c.position.y += lift;
      for (const p of c.children) {
        let mid = p.position.y;
        if (p instanceof THREE.Mesh) {
          if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
          const bb = p.geometry.boundingBox!;
          mid += ((bb.min.y + bb.max.y) / 2) * p.scale.y;
        }
        if (mid < -0.14) p.position.y -= lift; // the boot drops to the new ankle
        else { p.position.y *= stretch; p.scale.y *= stretch; } // the leg itself gets longer
      }
      continue;
    }
    tmpBox.setFromObject(c).applyMatrix4(tmpInv);
    if (tmpBox.min.y < 0.06 && tmpBox.max.y > 0.1) {
      // a long robe or coat down to the ground grows with the legs
      const f = (tmpBox.max.y + lift) / tmpBox.max.y;
      c.position.y *= f;
      c.scale.y *= f;
    } else if (tmpBox.min.y >= neck - 0.016) {
      // scale about the neck (the object's own origin may sit anywhere, even at the feet)
      const p = c.position;
      p.set(0.005 + (p.x - 0.005) * k, neck + (p.y - neck) * k + lift, p.z * k);
      c.scale.multiplyScalar(k);
    } else c.position.y += lift;
  }
  return lift;
}
