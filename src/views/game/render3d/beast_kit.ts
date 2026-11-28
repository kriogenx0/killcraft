// Sculpting kit for the creatures and demons: smooth swept tubes for bodies, necks, tails and limbs,
// curved horns that taper to a point, sharp faceted spikes, rows of spines, jointed legs with hooves
// or clawed paws, feathered wings and clawed bat wings. Every shape is cached by its parameters and
// shared like the other primitives, and they are flat shaded so a beast reads as crisp low-poly facets.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { geo } from './materials.ts';
import { group, mesh, type Mat, type Parts } from './model_kit.ts';
import { gem, plate } from './shapes.ts';

export type V3 = [number, number, number];

const r4 = (n: number) => +n.toFixed(4);

/** Smooth across gentle bends, crisp at sharp edges (the same crease as shapes.ts). */
function facet(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = toCreasedNormals(g, (50 * Math.PI) / 180);
  if (out !== g) g.dispose();
  return out;
}

/** Points through a smooth Catmull-Rom curve, `per` samples per span, with radii eased between. */
function smooth(pts: V3[], radii: number[], per: number): [THREE.Vector3[], number[]] {
  if (pts.length < 3 || per <= 1) return [pts.map((p) => new THREE.Vector3(...p)), radii];
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const n = (pts.length - 1) * per, out: THREE.Vector3[] = [], rs: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, f = u * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), t = f - k;
    out.push(curve.getPoint(u));
    rs.push(radii[k] + (radii[k + 1] - radii[k]) * t);
  }
  return [out, rs];
}

/**
 * A tube swept through `pts` with a radius at each point (a radius of 0 ends it in a point). Its
 * cross-section is an ellipse `sy` times as tall as it is wide, so bodies can be deep and tails flat.
 * `per` smooths the path with that many rings per span.
 */
export function tube(pts: V3[], radii: number[], sides = 7, sy = 1, per = 3): THREE.BufferGeometry {
  return geo(`TU${pts.map((p) => p.map(r4).join(',')).join(';')}|${radii.map(r4).join(',')}|${sides}|${sy}|${per}`, () => {
    const [P, R] = smooth(pts, radii, per), n = P.length;
    const pos: number[] = [], idx: number[] = [];
    // frames by parallel transport, starting from "up" so `sy` stretches the section vertically
    let N = new THREE.Vector3();
    const T = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      T.copy(P[Math.min(n - 1, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize();
      if (i === 0) {
        N.copy(up).sub(T.clone().multiplyScalar(up.dot(T)));
        if (N.lengthSq() < 1e-6) N.set(1, 0, 0).sub(T.clone().multiplyScalar(T.x));
        N.normalize();
      } else N = N.sub(T.clone().multiplyScalar(N.dot(T))).normalize();
      B.crossVectors(T, N).normalize();
      for (let s = 0; s < sides; s++) {
        const a = ((s + 0.5) / sides) * Math.PI * 2, c = Math.cos(a) * R[i] * sy, d = Math.sin(a) * R[i];
        pos.push(P[i].x + N.x * c + B.x * d, P[i].y + N.y * c + B.y * d, P[i].z + N.z * c + B.z * d);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
      const a = i * sides + s, b = i * sides + ((s + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
    for (const [i, flip] of [[0, false], [n - 1, true]] as const) {
      const mid = pos.length / 3;
      pos.push(P[i].x, P[i].y, P[i].z);
      for (let s = 0; s < sides; s++) {
        const a = i * sides + s, b = i * sides + ((s + 1) % sides);
        if (flip) idx.push(mid, a, b); else idx.push(mid, b, a);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx);
    return facet(g);
  });
}

/** A curved horn, tusk or claw through `pts`, `r` thick at the root and tapering to a sharp point. */
export function horn(pts: V3[], r: number, sides = 5): THREE.BufferGeometry {
  const n = pts.length - 1;
  return tube(pts, pts.map((_, i) => r * (1 - i / n) ** 0.9 + (i === n ? 0 : 0.0005)), sides, 1, 3);
}

/** A sharp faceted spike: its base at the origin, pointing up +y. */
export function spikeGeo(r: number, len: number, sides = 4): THREE.BufferGeometry {
  return geo(`SP${r4(r)},${r4(len)},${sides}`, () => facet(new THREE.ConeGeometry(r, len, sides, 1).translate(0, len / 2, 0)));
}

const Y = new THREE.Vector3(0, 1, 0);

/** A spike planted at `at`, pointing along `dir`. */
export function spike(m: Mat, at: V3, dir: V3, r: number, len: number, sides = 4): THREE.Mesh {
  const me = mesh(spikeGeo(r, len, sides), m, ...at);
  me.quaternion.setFromUnitVectors(Y, new THREE.Vector3(...dir).normalize());
  return me;
}

/**
 * A row of `n` spikes along a path (sampled straight between its points), each leaning along `dir`
 * (which may change along the row), sized from `r0`/`len0` at the start to `r1`/`len1` at the end.
 * `peak` 0..1 is where along the row they stand tallest (they shrink toward both ends).
 */
export function spines(parent: THREE.Object3D, m: Mat, path: V3[], n: number, dir: (u: number) => V3, r0: number, len0: number, r1 = r0 * 0.5, len1 = len0 * 0.4, peak = -1, sides = 4): void {
  const P = path.map((p) => new THREE.Vector3(...p)), segs = P.length - 1;
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1), f = u * segs, k = Math.min(segs - 1, Math.floor(f));
    const at = P[k].clone().lerp(P[k + 1], f - k);
    let s = 1;
    if (peak >= 0) s = 1 - Math.abs(u - peak) * 0.9;
    parent.add(spike(m, [at.x, at.y, at.z], dir(u), (r0 + (r1 - r0) * u) * Math.max(0.5, s), (len0 + (len1 - len0) * u) * Math.max(0.35, s), sides));
  }
}

/** Claws: `n` curved hooks fanned around `at`, reaching along +x and curling down. `s` scales them. */
export function claws(parent: THREE.Object3D, m: Mat, at: V3, s: number, n = 3, spread = 0.5): void {
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? 0 : (i / (n - 1) - 0.5) * spread * 2, c = Math.cos(a), d = Math.sin(a);
    const g = horn([[0, 0, 0], [0.5 * s * c, 0.12 * s, -0.5 * s * d], [0.95 * s * c, -0.25 * s, -0.95 * s * d]], 0.22 * s, 4);
    parent.add(mesh(g, m, ...at));
  }
}

export type Foot = 'hoof' | 'paw' | 'talon' | 'cloven';

/**
 * A jointed leg hanging from its pivot at (x, y, z), named `name` in parts so it swings: a thick
 * thigh, a bent knee (forward for the front legs, back for the hind ones, `hind`), a slim shin and
 * a hoof, a clawed paw or a bird's talons. Returns the pivot.
 */
export function beastLeg(root: THREE.Object3D, parts: Parts, name: string, x: number, y: number, z: number, len: number, thick: number, coat: Mat, foot: Mat, kind: Foot, hind: boolean): THREE.Group {
  const L = len, t = thick, b = hind ? -1 : 1;
  const pts: V3[] = [[0, 0.02, 0], [-b * 0.12 * L, -0.3 * L, 0], [b * 0.04 * L, -0.62 * L, 0], [-b * 0.02 * L, -0.92 * L, 0], [0, -L + 0.02, 0]];
  const radii = [t * 1.55, t * 1.05, t * 0.62, t * 0.55, t * 0.62];
  const leg = group(x, y, z, mesh(tube(pts, radii, 6, 1, 2), coat));
  if (kind === 'hoof' || kind === 'cloven') {
    leg.add(mesh(tube([[0, -L + 0.07 * L, 0], [0.01, -L + 0.01, 0]], [t * 0.7, t * 0.95], 7, 1, 1), foot));
    if (kind === 'hoof') leg.add(mesh(tube([[-0.02 * L, -L + 0.12 * L, 0], [-0.04 * L, -L + 0.02, 0]], [t * 0.72, t * 0.2], 6, 1, 1), coat)); // feathering above the hoof
  } else {
    leg.add(mesh(gem(t * 0.95, 1.3, 0.55, 1.1), coat, t * 0.35, -L + t * 0.45, 0));
    claws(leg, foot, [t * 0.8, -L + t * 0.45, 0], t * (kind === 'talon' ? 1.6 : 1.1), kind === 'talon' ? 3 : 4, kind === 'talon' ? 0.55 : 0.45);
    if (kind === 'talon') leg.add(mesh(horn([[-t * 0.2, -L + t * 0.4, 0], [-t * 1.1, -L + t * 0.1, 0], [-t * 1.6, -L - t * 0.2, 0]], t * 0.3, 4), foot)); // hind talon
  }
  parts[name] = leg;
  root.add(leg);
  return leg;
}

/** Four jointed legs, named legFL… for the walk. */
export function fourBeastLegs(root: THREE.Object3D, parts: Parts, x: number, z: number, y: number, len: number, thick: number, coat: Mat, foot: Mat, kind: Foot, hx = x): void {
  for (const [name, lx, lz, hind] of [['legFL', x, z, false], ['legFR', x, -z, false], ['legBL', -hx, z, true], ['legBR', -hx, -z, true]] as const) {
    beastLeg(root, parts, name, lx, y, lz, len, thick * (hind ? 1.08 : 1), coat, foot, kind, hind);
  }
}

/** One pointed feather lying flat in the x/z plane, quill at the origin, reaching `len` along +x. */
function featherGeo(len: number, w: number): THREE.BufferGeometry {
  return plate([[0, -w * 0.2], [len * 0.35, -w / 2], [len * 0.85, -w * 0.35], [len, 0], [len * 0.85, w * 0.3], [len * 0.3, w * 0.42], [0, w * 0.2]], 0.012);
}

/**
 * Feathered wings on shoulder pivots (wingL, wingR) that flap about x: a covert of overlapping
 * feathers along the arm and long pointed flight feathers fanning back from the trailing edge.
 */
export function featherWings(root: THREE.Object3D, parts: Parts, x: number, y: number, span: number, chord: number, m: Mat, tip: Mat, n = 7): void {
  for (const [name, s] of [['wingL', -1], ['wingR', 1]] as const) {
    const w = group(x, y, s * 0.08);
    // the arm: a tapering bone from shoulder to wrist, swept a little back
    w.add(mesh(tube([[0, 0, 0], [-chord * 0.1, 0.02, s * span * 0.45], [-chord * 0.35, 0.03, s * span * 0.95]], [chord * 0.16, chord * 0.11, chord * 0.04], 6, 0.6, 2), m));
    // coverts: a layered band along the leading edge
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), z = s * span * (0.06 + u * 0.82), x0 = -chord * (0.05 + u * 0.3);
      const f = mesh(featherGeo(chord * (0.55 - u * 0.2), chord * 0.32), m, x0, 0.005, z);
      f.rotation.y = Math.PI + s * (0.1 + u * 0.3);
      w.add(f);
    }
    // flight feathers: long and pointed, fanning out from the inner wing to the tip
    for (let i = 0; i < n + 2; i++) {
      const u = i / (n + 1), z = s * span * (0.1 + u * 0.88), x0 = -chord * (0.1 + u * 0.3);
      const len = chord * (0.95 + Math.sin(u * Math.PI * 0.85) * 0.5 + (u > 0.8 ? 0.25 : 0));
      const f = mesh(featherGeo(len, chord * 0.22), i % 2 ? tip : m, x0, -0.004, z);
      f.rotation.y = Math.PI + s * (0.05 + u * u * 1.05);
      w.add(f);
    }
    parts[name] = w;
    root.add(w);
  }
}

/** Thin membrane, seen from both sides. One material per colour, shared. */
const skins = new Map<string, THREE.MeshStandardMaterial>();
export function membraneMat(color: string): THREE.MeshStandardMaterial {
  let m = skins.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }); skins.set(color, m); }
  return m;
}

/**
 * A bat wing's membrane between finger bones, lying in the x/z plane and reaching out along +z
 * (`s` -1 mirrors it). The trailing edge is scalloped between the fingers.
 */
function batSkin(span: number, s: number, fingers: [number, number][]): THREE.BufferGeometry {
  return geo(`BW${span},${s},${fingers.join(';')}`, () => {
    // outline in (x, z): shoulder, along the arm to the wrist, out each finger tip, scalloping back in
    const pts: [number, number][] = [[0.1, 0], [0.02, 0.45], ...fingers.flatMap(([fx, fz], i) => {
      const next = fingers[i + 1] ?? [-0.42, 0.06];
      return [[fx, fz], [(fx + next[0]) / 2 + 0.05, (fz + next[1]) / 2 - 0.04]] as [number, number][];
    }), [-0.42, 0.06], [-0.2, 0]];
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x * span, z * span * s)));
    const g = new THREE.ShapeGeometry(sh).rotateX(Math.PI / 2); // shape y → world z
    return facet(g);
  });
}

/**
 * Bat wings on shoulder pivots (wingL, wingR), flapping about x: a leathery membrane stretched
 * between finger bones, a hooked claw at the wrist and a spike at every finger tip.
 */
export function batWings(root: THREE.Object3D, parts: Parts, x: number, y: number, span: number, skinColor: string, bone: Mat, claw: Mat, z0 = 0.08, sweep = 0, lift = 0): void {
  const fingers: [number, number][] = [[-0.08, 1.0], [-0.3, 0.86], [-0.42, 0.62], [-0.45, 0.36]];
  for (const [name, s] of [['wingL', -1], ['wingR', 1]] as const) {
    const pivot = group(x, y, s * z0), w = group();
    w.rotation.set(-s * lift, s * sweep, 0, 'YXZ'); // raised `lift` from level and swept back; the pivot flaps
    pivot.add(w);
    w.add(mesh(batSkin(span, s, fingers), membraneMat(skinColor)));
    const wrist: V3 = [0.02 * span, 0.01, s * 0.45 * span];
    w.add(mesh(tube([[0.06 * span, 0, 0], [0.06 * span, 0.02, s * 0.22 * span], wrist], [0.035 * span, 0.028 * span, 0.02 * span], 6, 1, 2), bone));
    for (const [fx, fz] of fingers) w.add(mesh(horn([wrist, [(wrist[0] + fx * span) / 2 + 0.02 * span, 0.015, (wrist[2] + s * fz * span) / 2], [fx * span, 0, s * fz * span]], 0.014 * span, 4), bone));
    w.add(mesh(horn([wrist, [0.1 * span, 0.05 * span, wrist[2] + s * 0.02 * span], [0.14 * span, 0.02 * span, wrist[2] + s * 0.05 * span]], 0.018 * span, 4), claw)); // thumb claw
    // spurs along the arm's leading edge
    spines(w, claw, [[0.06 * span, 0.01, s * 0.08 * span], wrist], 3, () => [1, 0.5, s * 0.3], 0.012 * span, 0.06 * span, 0.01 * span, 0.04 * span);
    parts[name] = pivot;
    root.add(pivot);
  }
}
