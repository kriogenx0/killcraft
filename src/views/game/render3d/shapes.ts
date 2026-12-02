// Sculpted low-poly shapes for the models: lofts through cross-sections (torsos, limbs, heads,
// turrets, horse bodies), extruded side profiles (hulls, blades, shields, boots) and faceted
// gems. They are flat shaded, so a model reads as a set of clean polygons rather than smooth
// balls and blocks. Every shape is cached by its parameters and shared like the primitives.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { geo } from './materials.ts';

/** A cross-section: [position along the axis, size along x, size along z, x offset, z offset]. */
export type Section = [number, number, number, number?, number?];

/**
 * Shade a shape smoothly across its gentle bends and keep its real edges sharp: a loft's sides
 * blend into one rounded surface while caps, hull chines and blade edges stay crisp. (Fully
 * faceted shading made every unit look carved out of blocks.)
 */
export const CREASE = (50 * Math.PI) / 180;
function facet(g: THREE.BufferGeometry, crease = CREASE): THREE.BufferGeometry {
  const out = toCreasedNormals(g, crease);
  if (out !== g) g.dispose();
  return out;
}

/**
 * A loft up y through cross-sections. Each ring is a superellipse with `sides` corners: `round` 2
 * is an ellipse (a polygon of `sides` sides), higher values square it off toward a box. The ends
 * are capped. Faces point flat toward ±x and ±z.
 */
export function loft(sections: Section[], sides = 8, round = 2): THREE.BufferGeometry {
  return geo(`L${sections.map((s) => s.join(',')).join(';')}|${sides}|${round}`, () => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const ring = sections.length, e = 2 / round;
    const at = (i: number): [number, number] => {
      const a = ((i + 0.5) / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      return [Math.sign(c) * Math.abs(c) ** e, Math.sign(s) * Math.abs(s) ** e];
    };
    sections.forEach(([y, dx, dz, ox = 0, oz = 0], r) => {
      for (let i = 0; i < sides; i++) {
        const [c, s] = at(i);
        pos.push(ox + (c * dx) / 2, y, oz + (s * dz) / 2);
        uv.push(i / sides, r / (ring - 1));
      }
    });
    for (let r = 0; r < ring - 1; r++) for (let i = 0; i < sides; i++) {
      const a = r * sides + i, b = r * sides + ((i + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, c, b, b, c, d);
    }
    // caps: a fan from the middle of each end ring
    for (const [r, flip] of [[0, true], [ring - 1, false]] as const) {
      const [y, , , ox = 0, oz = 0] = sections[r], mid = pos.length / 3;
      pos.push(ox, y, oz);
      uv.push(0.5, r ? 1 : 0);
      for (let i = 0; i < sides; i++) {
        const a = r * sides + i, b = r * sides + ((i + 1) % sides);
        if (flip) idx.push(mid, a, b); else idx.push(mid, b, a);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return facet(g);
  });
}

/** The same loft laid along +x: sections are [x, size along y, size along z, y offset, z offset]. */
export function loftX(sections: Section[], sides = 8, round = 2): THREE.BufferGeometry {
  return geo(`LX${sections.map((s) => s.join(',')).join(';')}|${sides}|${round}`, () => {
    // build along y with x↔y swapped, then turn it so y → x (and x → -y, so flip the offset back)
    const g = loft(sections.map(([a, h, w, oy = 0, oz = 0]) => [a, h, w, -oy, oz]), sides, round).clone();
    return g.rotateZ(-Math.PI / 2);
  });
}

/**
 * A side profile (points [x, y], counter-clockwise) extruded `depth` across z and centred on it.
 * `bevel` chamfers every edge without changing the outline.
 */
export function slab(profile: [number, number][], depth: number, bevel = 0): THREE.BufferGeometry {
  return geo(`S${profile.join(';')}|${depth}|${bevel}`, () => {
    const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
    const b = Math.min(bevel, depth / 2.5);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: depth - b * 2, bevelEnabled: b > 0, bevelSegments: 1, bevelSize: b, bevelThickness: b, bevelOffset: -b,
    });
    return facet(g.translate(0, 0, -(depth - b * 2) / 2));
  });
}

/**
 * A rounded boot or shoe, toe along +x with the sole on y = 0: a rounded heel, an instep that
 * slopes down to a broad ball and a round toe, and an oval shaft up to `cuff`. `len` heel to toe,
 * `wide` across the ball, `tall` the height of the foot part.
 */
export function shoe(len: number, wide: number, tall: number, cuff: number): THREE.BufferGeometry {
  return geo(`SH${len},${wide},${tall},${cuff}`, () => {
    // [along the foot, height, width] as fractions of len / tall / wide
    const foot: [number, number, number][] = [
      [-0.32, 0.5, 0.5], [-0.28, 0.82, 0.8], [-0.14, 0.9, 0.86], [0.08, 0.7, 0.98], [0.34, 0.54, 1],
      [0.52, 0.46, 0.9], [0.63, 0.34, 0.68], [0.69, 0.16, 0.34],
    ];
    const body = loftX(foot.map(([x, h, w]) => {
      const fh = +(h * tall).toFixed(4);
      return [+(x * len).toFixed(4), fh, +(w * wide).toFixed(4), +(fh / 2).toFixed(4)];
    }), 10, 2.3);
    const shaft = loft([[+(tall * 0.3).toFixed(4), +(len * 0.6).toFixed(4), +(wide * 0.9).toFixed(4), +(-len * 0.03).toFixed(4)], [cuff, +(len * 0.64).toFixed(4), +(wide * 0.96).toFixed(4), +(-len * 0.025).toFixed(4)]], 12, 2);
    return mergeGeometries([body, shaft])!;
  });
}

/** A profile in the x/z plane (seen from above) extruded `h` up y from y = 0. */
export function plate(outline: [number, number][], h: number, bevel = 0): THREE.BufferGeometry {
  return geo(`P${outline.join(';')}|${h}|${bevel}`, () => {
    // extrude along z, then stand it up: z → y, and the outline's y becomes -z
    const g = slab(outline.map(([x, z]) => [x, -z]), h, bevel).clone();
    return g.rotateX(-Math.PI / 2).translate(0, h / 2, 0);
  });
}

/** A low-poly gem: a squashed icosahedron, for heads, fists, knobs and pommels. */
export function gem(r: number, sx = 1, sy = 1, sz = 1, detail = 0): THREE.BufferGeometry {
  return geo(`G${r},${sx},${sy},${sz},${detail}`, () => facet(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz)));
}

/** A faceted surface of revolution through [radius, height] points (helmets, domes, barrels). */
export function turned(pts: [number, number][], sides = 8): THREE.BufferGeometry {
  return geo(`T${pts.join(';')}|${sides}`, () =>
    facet(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), sides, Math.PI / sides)));
}

/** A tapered limb hanging down from its pivot: `len` long, `top` thick at the pivot, `bottom` at the end. */
export function taper(len: number, top: number, bottom: number, sides = 6, depth = 1): THREE.BufferGeometry {
  return loft([[-len, bottom * depth, bottom], [-len * 0.45, top * 0.95 * depth, top * 0.95], [0, top * depth, top]], sides);
}

/** A faceted ball: the low-poly stand-in for a sphere. */
export const ball = (r: number): THREE.BufferGeometry => gem(r, 1, 1, 1, 1);

/** A faceted half ball, flat side down (a low-poly dome). */
export function cap(r: number, sides = 10): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, 0]];
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); pts.push([+(Math.cos(a) * r).toFixed(4), +(Math.sin(a) * r).toFixed(4)]); }
  return turned(pts, sides);
}
