// Procedural 3D models for the ships (game/naval.ts) and the Shipyard that builds them. Ships face
// +x like the other vehicles and are modelled from the waterline (y = 0) up, with a little of the
// hull below it; entities3d floats them on the water's surface and rocks them on the swell.
// The Shipyard faces +z like the other structures and stands out on the water on piles.
import * as THREE from 'three';
import { along, across, group, mesh, rod, rot, scl, type Model, type Parts } from './model_kit.ts';
import { M, box, cone, cyl, mat, prism, teamMat, teamPaint, torus } from './materials.ts';
import { ball, loftX, slab } from './shapes.ts';
import type { UnitType } from '../../../data/unit.ts';

/**
 * A hull laid along x: `len` long, `beam` wide, rising `depth` above the waterline (and a little below
 * it), with a pointed bow at +x and a squarer stern. `rake` lifts the bow.
 */
function hull(len: number, beam: number, depth: number, rake = 0.3, stern = 0.75): THREE.BufferGeometry {
  const h = depth + 0.05, y0 = h / 2 - 0.05;
  return loftX([
    [-len / 2, h * 0.92, beam * stern, y0 + 0.02],
    [-len * 0.32, h, beam * 0.98, y0],
    [len * 0.12, h, beam, y0],
    [len * 0.34, h * (1 + rake * 0.3), beam * 0.72, y0 + rake * 0.02],
    [len / 2, h * (1 + rake * 0.6), 0.02, y0 + rake * 0.05],
  ], 8, 3);
}

/** A flat deck plank or plate along the top of a hull. */
function deck(len: number, beam: number, y: number, m: THREE.Material): THREE.Mesh {
  return mesh(slab([[-len / 2, 0], [len * 0.28, 0], [len / 2, 0], [len * 0.28, 0.001], [-len / 2, 0.001]], beam, 0), m, 0, y, 0);
}

/** A gun turret on a ring: `parts.turret` turns, `parts.barrel` recoils. Barrels point +x. */
function gunTurret(parts: Parts, x: number, y: number, r: number, len: number, bore: number, guns: number, m: THREE.Material, key = ''): THREE.Group {
  const t = group(x, y, 0);
  t.add(mesh(cyl(r, r * 1.08, r * 0.55, 10), m, 0, r * 0.27, 0));
  t.add(mesh(cyl(r * 0.8, r, r * 0.12, 10), M.darkSteel(), 0, r * 0.6, 0));
  const barrel = group(r * 0.6, r * 0.32, 0);
  for (let i = 0; i < guns; i++) {
    const z = guns === 1 ? 0 : (i - (guns - 1) / 2) * bore * 3;
    barrel.add(along(mesh(cyl(bore, bore * 1.2, len, 8), M.gun(), len / 2, 0, z)));
  }
  t.add(barrel);
  parts[`turret${key}`] = t;
  parts[`barrel${key}`] = barrel;
  return t;
}

/** Oars along both sides, swung together as `parts.oars`. */
function oars(parts: Parts, len: number, beam: number, y: number, n: number): THREE.Group {
  const g = group();
  for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
    const x = -len * 0.3 + (i / Math.max(1, n - 1)) * len * 0.55;
    const oar = group(x, y, side * beam * 0.48);
    oar.add(rot(mesh(box(0.012, 0.012, 0.22), M.wood(), 0, -0.04, side * 0.1), side * 0.45, 0, 0));
    oar.add(mesh(box(0.035, 0.005, 0.05), M.wood(), 0, -0.09, side * 0.2));
    g.add(oar);
  }
  parts.oars = g;
  return g;
}

/** A square sail on a mast: the sail (`parts.sail`) fills in the team's colours. */
function squareSail(parts: Parts, team: number, x: number, h: number, w: number): THREE.Group {
  const mast = group(x, 0, 0);
  mast.add(mesh(cyl(0.012, 0.016, h, 6), M.darkWood(), 0, h / 2, 0));
  mast.add(across(mesh(cyl(0.008, 0.008, w * 1.1, 5), M.darkWood(), 0, h * 0.9, 0)));
  const sail = group(0.02, h * 0.62, 0);
  sail.add(scl(mesh(box(0.012, h * 0.55, w), M.cloth(), 0.02, 0, 0), 1, 1, 1));
  for (const dy of [-0.15, 0.15]) sail.add(mesh(box(0.014, h * 0.12, w), teamMat(team, 'm', 0), 0.022, dy * h * 0.55, 0));
  mast.add(sail);
  parts.sail = sail;
  return mast;
}

/** A shield row along the gunwales of a longship, in team colours. */
function shields(root: THREE.Object3D, team: number, len: number, beam: number, y: number, n: number): void {
  const a = teamMat(team, 'm', 0), b = M.wood();
  for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
    const x = -len * 0.28 + (i / Math.max(1, n - 1)) * len * 0.5;
    root.add(rot(mesh(cyl(0.032, 0.032, 0.01, 10), i % 2 ? a : b, x, y, side * beam * 0.5), Math.PI / 2, 0, 0));
  }
}

/** A propeller wash marker at the stern (`parts.prop`), spun while under way. */
function prop(parts: Parts, x: number): THREE.Group {
  const p = group(x, -0.02, 0, mesh(box(0.01, 0.06, 0.012), M.brass(), 0, 0, 0), mesh(box(0.01, 0.012, 0.06), M.brass(), 0, 0, 0));
  parts.prop = p;
  return p;
}

// ---------------------------------------------------------------- Medieval

function workboat(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 0.62, beam = 0.24;
  root.add(mesh(hull(len, beam, 0.09, 0.5), M.wood()));
  root.add(mesh(box(len * 0.8, 0.012, beam * 0.86), M.darkWood(), -0.02, 0.09, 0));
  root.add(mesh(box(len * 0.82, 0.02, 0.012), teamMat(team), -0.02, 0.085, beam * 0.47));
  root.add(mesh(box(len * 0.82, 0.02, 0.012), teamMat(team), -0.02, 0.085, -beam * 0.47));
  // a little wheelhouse, nets and a load of ore (shown while it carries)
  root.add(mesh(box(0.13, 0.11, 0.14), M.wood(), -0.18, 0.15, 0));
  root.add(mesh(prism(0.15, 0.17, 0.05), M.shingle(), -0.18, 0.205, 0).rotateY(Math.PI / 2));
  const boom = group(0.1, 0.1, 0);
  boom.add(mesh(cyl(0.01, 0.012, 0.3, 5), M.darkWood(), 0, 0.15, 0));
  boom.add(rot(mesh(cyl(0.007, 0.007, 0.26, 5), M.darkWood(), 0.1, 0.26, 0), 0, 0, -1.1));
  boom.add(mesh(box(0.06, 0.06, 0.06), M.rope(), 0.2, 0.18, 0));
  parts.crane = boom;
  root.add(boom);
  const heap = group(0.04, 0.1, 0, scl(mesh(ball(0.06), M.ore(), 0, 0, 0), 1.3, 0.5, 1.1));
  parts.heap = heap;
  root.add(heap);
  return { root, parts, height: 0.4 };
}

function galley(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 0.92, beam = 0.28;
  root.add(mesh(hull(len, beam, 0.1, 0.8, 0.6), M.darkWood()));
  root.add(deck(len * 0.9, beam * 0.9, 0.1, M.wood()));
  root.add(mesh(box(len * 0.88, 0.022, 0.014), teamMat(team), 0, 0.09, beam * 0.48));
  root.add(mesh(box(len * 0.88, 0.022, 0.014), teamMat(team), 0, 0.09, -beam * 0.48));
  root.add(oars(parts, len, beam, 0.08, 6));
  root.add(squareSail(parts, team, 0.04, 0.48, 0.34));
  // a raised stern castle with a steering oar, and benches for the troops
  root.add(mesh(box(0.16, 0.07, beam * 0.8), M.wood(), -0.36, 0.14, 0));
  root.add(rot(mesh(box(0.012, 0.012, 0.16), M.wood(), -0.46, 0.06, 0.1), 0.6, 0, 0));
  for (let i = 0; i < 4; i++) root.add(mesh(box(0.02, 0.02, beam * 0.8), M.darkWood(), -0.2 + i * 0.11, 0.115, 0));
  // passengers aboard show as helmets along the benches
  const crew = group();
  for (let i = 0; i < 6; i++) crew.add(mesh(ball(0.028), M.iron(), -0.2 + (i >> 1) * 0.12, 0.15, (i % 2 ? 1 : -1) * 0.06));
  parts.crew = crew;
  root.add(crew);
  return { root, parts, height: 0.62 };
}

function longship(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 0.96, beam = 0.24;
  root.add(mesh(hull(len, beam, 0.09, 1.4, 0.4), M.wood()));
  root.add(deck(len * 0.86, beam * 0.88, 0.09, M.darkWood()));
  // curling prow and stern posts
  root.add(rot(mesh(cyl(0.012, 0.018, 0.16, 6), M.darkWood(), len / 2 - 0.02, 0.15, 0), 0, 0, -0.5));
  root.add(mesh(ball(0.03), teamMat(team), len / 2 + 0.02, 0.23, 0));
  root.add(rot(mesh(cyl(0.012, 0.018, 0.14, 6), M.darkWood(), -len / 2 + 0.02, 0.14, 0), 0, 0, 0.5));
  shields(root, team, len, beam, 0.105, 6);
  root.add(oars(parts, len, beam, 0.07, 5));
  root.add(squareSail(parts, team, 0, 0.5, 0.36));
  // archers on deck (they shoot from here)
  const crew = group();
  for (const [x, z] of [[0.24, 0.05], [0.24, -0.05], [-0.2, 0.05], [-0.2, -0.05]]) {
    crew.add(mesh(cyl(0.022, 0.026, 0.07, 6), teamMat(team, 'd'), x, 0.135, z));
    crew.add(mesh(ball(0.022), M.iron(), x, 0.185, z));
  }
  root.add(crew);
  const barrel = group(0.24, 0.16, 0, rot(mesh(torus(0.05, 0.005, Math.PI, 4, 10), M.darkWood(), 0, 0, 0.05), 0, 0, Math.PI / 2));
  parts.barrel = barrel;
  root.add(barrel);
  return { root, parts, height: 0.62 };
}

// ---------------------------------------------------------------- Industrial

function speedboat(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 0.56, beam = 0.18, paint = teamPaint(team);
  root.add(mesh(hull(len, beam, 0.07, 1, 0.9), paint));
  root.add(mesh(box(len * 0.5, 0.01, beam * 0.8), M.darkSteel(), -0.08, 0.075, 0));
  root.add(mesh(box(len * 0.9, 0.018, 0.01), teamMat(team), 0, 0.05, beam * 0.5));
  root.add(mesh(box(len * 0.9, 0.018, 0.01), teamMat(team), 0, 0.05, -beam * 0.5));
  // windscreen and cockpit
  root.add(rot(mesh(box(0.012, 0.05, beam * 0.7), M.glass(), 0.04, 0.1, 0), 0, 0, -0.5));
  root.add(mesh(box(0.08, 0.02, beam * 0.6), M.leather(), -0.04, 0.085, 0));
  // twin outboard motors
  for (const z of [-0.04, 0.04]) root.add(mesh(box(0.04, 0.07, 0.03), M.dark(), -len / 2 - 0.01, 0.06, z));
  root.add(prop(parts, -len / 2 - 0.02));
  // a pintle machine gun on the bow
  const t = group(0.14, 0.08, 0);
  t.add(mesh(cyl(0.012, 0.016, 0.05, 6), M.gun(), 0, 0.025, 0));
  const barrel = group(0, 0.055, 0, mesh(box(0.06, 0.025, 0.025), M.gun(), 0.01, 0, 0), along(mesh(cyl(0.006, 0.006, 0.12, 6), M.gun(), 0.09, 0, 0)));
  t.add(barrel);
  parts.turret = t;
  parts.barrel = barrel;
  root.add(t);
  return { root, parts, height: 0.3 };
}

function ironclad(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 1.22, beam = 0.36, iron = M.iron(), paint = teamPaint(team, 'd');
  root.add(mesh(hull(len, beam, 0.11, 0.2, 0.85), iron));
  root.add(deck(len * 0.92, beam * 0.92, 0.11, M.darkWood()));
  root.add(mesh(box(len * 0.92, 0.03, 0.012), teamMat(team), 0, 0.09, beam * 0.49));
  root.add(mesh(box(len * 0.92, 0.03, 0.012), teamMat(team), 0, 0.09, -beam * 0.49));
  // sloped armoured casemate with rivets, a funnel and a pilot house
  root.add(mesh(slab([[-0.3, 0], [0.22, 0], [0.16, 0.12], [-0.24, 0.12]], beam * 0.72, 0.01), paint, -0.05, 0.11, 0));
  for (let i = 0; i < 7; i++) for (const z of [-1, 1]) root.add(mesh(ball(0.008), M.darkSteel(), -0.28 + i * 0.08, 0.17, z * beam * 0.3));
  root.add(mesh(cyl(0.05, 0.055, 0.22, 10), M.dark(), -0.12, 0.33, 0));
  root.add(mesh(cyl(0.056, 0.056, 0.03, 10), teamMat(team), -0.12, 0.42, 0));
  root.add(mesh(box(0.08, 0.06, 0.1), paint, 0.06, 0.26, 0));
  const smoke = group(-0.12, 0.46, 0, mesh(ball(0.04), mat('#5a5a5a', { rough: 1 }), 0, 0, 0));
  parts.smoke = smoke;
  root.add(smoke);
  // the big gun turret on the foredeck
  root.add(gunTurret(parts, 0.34, 0.11, 0.09, 0.26, 0.018, 2, paint));
  root.add(prop(parts, -len / 2));
  return { root, parts, height: 0.5 };
}

function submarine(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 0.92, paint = mat('#2c3238', { rough: 0.5, metal: 0.4 });
  // a long cigar hull riding low in the water, with a conning tower
  root.add(mesh(loftX([[-len / 2, 0.03, 0.04, 0.0], [-len * 0.35, 0.1, 0.13, 0.0], [len * 0.2, 0.12, 0.15, 0.0], [len * 0.42, 0.08, 0.1, 0.0], [len / 2, 0.02, 0.02, 0.0]], 10, 2), paint));
  root.add(mesh(box(len * 0.6, 0.008, 0.05), M.darkSteel(), 0, 0.06, 0));
  root.add(mesh(slab([[-0.08, 0], [0.08, 0], [0.06, 0.12], [-0.06, 0.12]], 0.06, 0.01), paint, 0, 0.05, 0));
  root.add(mesh(box(0.1, 0.02, 0.065), teamMat(team), 0, 0.17, 0));
  root.add(mesh(cyl(0.004, 0.004, 0.14, 4), M.darkSteel(), 0.02, 0.24, 0)); // periscope
  root.add(mesh(box(0.03, 0.004, 0.16), M.darkSteel(), 0.03, 0.12, 0)); // dive planes
  root.add(mesh(box(0.05, 0.08, 0.006), paint, -len / 2 + 0.02, 0.02, 0)); // rudder
  root.add(prop(parts, -len / 2 - 0.01));
  const barrel = group(len / 2 - 0.05, 0, 0);
  parts.barrel = barrel;
  root.add(barrel);
  return { root, parts, height: 0.3 };
}

function landing(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 1.0, beam = 0.36, paint = teamPaint(team);
  // a flat box hull with a drop ramp at the bow
  root.add(mesh(slab([[-len / 2, -0.04], [len / 2 - 0.08, -0.04], [len / 2, 0.06], [len / 2, 0.13], [-len / 2, 0.13]], beam, 0.01), paint));
  root.add(mesh(box(len * 0.7, 0.01, beam * 0.8), M.darkSteel(), 0.04, 0.09, 0));
  const ramp = group(len / 2, 0.02, 0, mesh(box(0.016, 0.2, beam * 0.82), paint, 0, 0.1, 0));
  parts.ramp = ramp;
  root.add(ramp);
  root.add(mesh(box(len * 0.9, 0.03, 0.012), teamMat(team), 0, 0.1, beam * 0.5));
  root.add(mesh(box(len * 0.9, 0.03, 0.012), teamMat(team), 0, 0.1, -beam * 0.5));
  // the wheelhouse aft
  root.add(mesh(box(0.16, 0.14, beam * 0.6), paint, -0.38, 0.2, 0));
  root.add(mesh(box(0.02, 0.04, beam * 0.5), M.glass(), -0.3, 0.24, 0));
  root.add(mesh(cyl(0.02, 0.02, 0.12, 6), M.darkSteel(), -0.42, 0.33, 0.06));
  const crew = group();
  for (let i = 0; i < 8; i++) crew.add(mesh(ball(0.03), M.olive(), -0.18 + (i >> 1) * 0.12, 0.12, (i % 2 ? 1 : -1) * 0.07));
  parts.crew = crew;
  root.add(crew);
  root.add(prop(parts, -len / 2));
  return { root, parts, height: 0.45 };
}

// ---------------------------------------------------------------- Modern

function destroyer(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 1.2, beam = 0.28, grey = mat('#8a9098', { rough: 0.55, metal: 0.35 }), paint = teamPaint(team, 'l');
  root.add(mesh(hull(len, beam, 0.1, 0.8, 0.8), grey));
  root.add(deck(len * 0.9, beam * 0.9, 0.1, mat('#5a6068', { rough: 0.7 })));
  root.add(mesh(box(len * 0.92, 0.025, 0.012), teamMat(team), 0, 0.07, beam * 0.5));
  root.add(mesh(box(len * 0.92, 0.025, 0.012), teamMat(team), 0, 0.07, -beam * 0.5));
  // angular superstructure, mast with radar, a stack
  root.add(mesh(slab([[-0.18, 0], [0.14, 0], [0.1, 0.16], [-0.14, 0.16]], beam * 0.7, 0.01), paint, -0.02, 0.1, 0));
  root.add(mesh(box(0.06, 0.03, beam * 0.55), M.glass(), 0.08, 0.24, 0));
  root.add(mesh(cyl(0.01, 0.016, 0.28, 6), M.darkSteel(), -0.05, 0.4, 0));
  const radar = group(-0.05, 0.5, 0, mesh(box(0.03, 0.02, 0.16), M.white(), 0, 0, 0));
  parts.radar = radar;
  root.add(radar);
  root.add(mesh(box(0.08, 0.1, 0.08), grey, -0.24, 0.16, 0));
  // depth-charge racks at the stern
  for (const z of [-0.08, 0.08]) root.add(along(mesh(cyl(0.025, 0.025, 0.1, 8), M.dark(), -0.48, 0.13, z)));
  root.add(gunTurret(parts, 0.3, 0.1, 0.06, 0.2, 0.012, 1, grey));
  root.add(gunTurret(parts, -0.36, 0.1, 0.05, 0.14, 0.01, 2, grey, '2'));
  root.add(prop(parts, -len / 2));
  return { root, parts, height: 0.55 };
}

function cruiser(team: number): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const len = 1.42, beam = 0.36, grey = mat('#7a8088', { rough: 0.55, metal: 0.35 }), paint = teamPaint(team, 'l');
  root.add(mesh(hull(len, beam, 0.12, 0.6, 0.85), grey));
  root.add(deck(len * 0.9, beam * 0.9, 0.12, mat('#50565e', { rough: 0.7 })));
  root.add(mesh(box(len * 0.92, 0.03, 0.012), teamMat(team), 0, 0.09, beam * 0.5));
  root.add(mesh(box(len * 0.92, 0.03, 0.012), teamMat(team), 0, 0.09, -beam * 0.5));
  // a tall block superstructure with flat radar panels, a mast and a helideck aft
  root.add(mesh(slab([[-0.24, 0], [0.2, 0], [0.16, 0.24], [-0.2, 0.24]], beam * 0.72, 0.01), paint, -0.04, 0.12, 0));
  for (const z of [-1, 1]) root.add(rot(mesh(box(0.08, 0.08, 0.006), mat('#3a4048'), 0.06, 0.26, z * beam * 0.36), 0, 0, 0));
  root.add(mesh(box(0.06, 0.03, beam * 0.6), M.glass(), 0.14, 0.33, 0));
  root.add(mesh(cyl(0.012, 0.018, 0.3, 6), M.darkSteel(), -0.1, 0.5, 0));
  root.add(mesh(cyl(0.16, 0.16, 0.008, 16), M.dark(), -0.52, 0.125, 0));
  root.add(mesh(torus(0.1, 0.006, Math.PI * 2, 4, 16), M.hazard(), -0.52, 0.131, 0).rotateX(Math.PI / 2));
  // missile launch cells forward, a box launcher that trains on the target
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) root.add(mesh(box(0.05, 0.012, 0.05), M.dark(), 0.3 + i * 0.06, 0.13, (j - 0.5) * 0.07));
  const t = group(0.28, 0.12, 0);
  t.add(mesh(cyl(0.05, 0.06, 0.04, 10), grey, 0, 0.02, 0));
  const barrel = group(0, 0.07, 0);
  for (const z of [-0.035, 0.035]) barrel.add(rot(mesh(box(0.2, 0.05, 0.05), grey, 0.05, 0, z), 0, 0, 0.35));
  for (const z of [-0.035, 0.035]) barrel.add(rot(mesh(box(0.012, 0.03, 0.03), M.redLamp(), 0.15, 0.035, z), 0, 0, 0.35));
  t.add(barrel);
  parts.turret = t;
  parts.barrel = barrel;
  root.add(t);
  root.add(prop(parts, -len / 2));
  return { root, parts, height: 0.65 };
}

/** Is this unit a ship modelled here? */
export const isShipModel = (t: UnitType): boolean =>
  t === 'workboat' || t === 'galley' || t === 'longship' || t === 'speedboat' || t === 'ironclad' || t === 'submarine' || t === 'landing' || t === 'destroyer' || t === 'cruiser';

export function shipModel(type: UnitType, team: number): Model | null {
  switch (type) {
    case 'workboat': return workboat(team);
    case 'galley': return galley(team);
    case 'longship': return longship(team);
    case 'speedboat': return speedboat(team);
    case 'ironclad': return ironclad(team);
    case 'submarine': return submarine(team);
    case 'landing': return landing(team);
    case 'destroyer': return destroyer(team);
    case 'cruiser': return cruiser(team);
    default: return null;
  }
}

// ---------------------------------------------------------------- the Shipyard

/**
 * The Shipyard, by age: a timber slipway and boathouse on piles (Medieval), a brick dock with an iron
 * gantry crane (Industrial), a concrete dry dock with a tower crane (Modern). It sits on the water,
 * opening toward +z.
 */
export function shipyard(team: number, look: 0 | 1 | 2 | 3): Model {
  const root = new THREE.Group(), parts: Parts = {};
  const tm = teamMat(team);
  const modern = look >= 3, brick = look === 2, wood = look <= 1;
  const deckM = modern ? M.concrete() : brick ? M.brick() : M.wood(), postM = modern ? M.concrete() : brick ? M.darkStone() : M.timber();
  // piles standing in the water, a deck round three sides and an open slip in the middle
  for (const x of [-1.35, -0.45, 0.45, 1.35]) for (const z of [-1.35, -0.45, 0.45, 1.35]) root.add(mesh(cyl(0.06, 0.07, 0.5, 8), postM, x, -0.12, z));
  root.add(mesh(box(2.9, 0.08, 0.7), deckM, 0, 0.1, -1.1));
  for (const x of [-1.15, 1.15]) root.add(mesh(box(0.6, 0.08, 2.2), deckM, x, 0.1, 0.35));
  if (wood) for (let i = 0; i < 9; i++) root.add(mesh(box(0.02, 0.012, 2.2), M.darkWood(), -1.42 + i * 0.07, 0.145, 0.35));
  // the slipway: rails running down into the water
  for (const z of [-0.18, 0.18]) root.add(rot(mesh(box(0.05, 0.03, 1.6), modern ? M.darkSteel() : M.timber(), 0, 0.02, 0.1), 0.06, 0, 0).translateX(z));
  // a boathouse / workshop at the back
  if (wood) {
    root.add(mesh(box(1.2, 0.5, 0.6), M.plaster(), -0.7, 0.4, -1.1));
    root.add(mesh(prism(1.25, 0.7, 0.3), M.thatch(), -0.7, 0.65, -1.1).rotateY(Math.PI / 2));
    for (const x of [-1.25, -0.15]) root.add(mesh(box(0.05, 0.5, 0.62), M.timber(), x, 0.4, -1.1));
    root.add(mesh(box(0.6, 0.3, 0.5), M.wood(), 0.8, 0.29, -1.12));
    for (let i = 0; i < 4; i++) root.add(along(mesh(cyl(0.04, 0.04, 0.6, 6), M.log(), 0.6, 0.18 + (i % 2) * 0.07, -0.65 + (i >> 1) * 0.09)));
    // a half-built hull on the slip
    root.add(mesh(hull(1.0, 0.3, 0.12, 0.4), M.wood(), 0, 0.12, 0.2).rotateY(Math.PI / 2));
  } else {
    root.add(mesh(box(1.3, 0.6, 0.6), brick ? M.brick() : M.lightConcrete(), -0.65, 0.44, -1.1));
    root.add(mesh(box(1.34, 0.05, 0.64), brick ? M.slate() : M.metalRoof(), -0.65, 0.76, -1.1));
    for (let i = 0; i < 4; i++) root.add(mesh(box(0.14, 0.12, 0.01), M.window(), -1.1 + i * 0.3, 0.5, -0.79));
    // a gantry crane spanning the slip
    const steel = modern ? mat('#e0a020', { rough: 0.5, metal: 0.4 }) : M.iron();
    for (const x of [-0.8, 0.8]) root.add(mesh(box(0.08, 1.1, 0.08), steel, x, 0.65, 0.5));
    root.add(mesh(box(1.7, 0.1, 0.12), steel, 0, 1.2, 0.5));
    const hook = group(0.2, 1.15, 0.5, mesh(cyl(0.006, 0.006, 0.5, 4), M.darkSteel(), 0, -0.25, 0), mesh(box(0.08, 0.05, 0.08), M.darkSteel(), 0, -0.52, 0));
    parts.crane = hook;
    root.add(hook);
    if (brick) root.add(mesh(cyl(0.08, 0.09, 0.6, 10), M.brick(), 1.0, 0.45, -1.2));
    root.add(mesh(hull(1.1, 0.32, 0.12, 0.3), modern ? mat('#8a9098', { rough: 0.55, metal: 0.35 }) : M.iron(), 0, 0.12, 0.25).rotateY(Math.PI / 2));
  }
  // team flag on a pole
  root.add(mesh(cyl(0.015, 0.015, 0.9, 6), M.timber(), 1.3, 0.55, -1.3));
  const flag = group(1.3, 0.92, -1.3, mesh(box(0.28, 0.16, 0.01), tm, 0.14, 0, 0));
  parts.flag = flag;
  root.add(flag);
  // mooring bollards along the open side
  for (const x of [-1.15, 1.15]) for (const z of [1.25, 0.6]) root.add(mesh(cyl(0.03, 0.035, 0.06, 6), M.dark(), x, 0.17, z));
  return { root, parts, height: 1.3 };
}

// ---------------------------------------------------------------- the Oil Rig

/**
 * The Oil Rig: an offshore platform. Four thick legs stand in the sea and carry a two-level deck;
 * a tall lattice derrick rises over the well at one corner, a slewing crane works the other, the
 * crew's quarters carry a helipad (a lookout in the Medieval age) out over the water, and a flare
 * boom juts out with its flame. Timber in the Medieval age, painted steel from the Industrial age on.
 * 2x2 tiles, centred; +x is the derrick side.
 */
export function oilRig(team: number, look: 0 | 1 | 2 | 3): Model {
  const root = new THREE.Group(), parts: Parts = {}, tm = teamMat(team);
  const wood = look <= 1, modern = look >= 3;
  const legM = wood ? M.timber() : mat(modern ? '#d8dde2' : '#c9b48a', { rough: 0.5, metal: 0.3 });
  const frame = wood ? M.darkWood() : mat(modern ? '#e06a1c' : '#b84a24', { rough: 0.6, metal: 0.3 }); // the derrick and braces: rig orange / rust red
  const deckM = wood ? M.wood() : M.darkSteel(), rail = wood ? M.timber() : M.hazard();
  // four tall legs from the sea bed, the platform well up above the waves, braced in two tiers
  const L = 0.72, LIFT = 0.6, plat = new THREE.Group();
  plat.position.y = LIFT;
  root.add(plat);
  for (const x of [-L, L]) for (const z of [-L, L]) {
    root.add(mesh(cyl(0.1, 0.15, 1.5, 12), legM, x, 0.15, z));
    if (!wood) root.add(mesh(cyl(0.115, 0.115, 0.06, 12), M.hazard(), x, 0.0, z)); // a painted band at the waterline
  }
  for (const [a, b] of [[[-L, -L], [L, -L]], [[-L, L], [L, L]], [[-L, -L], [-L, L]], [[L, -L], [L, L]]] as [number, number][][]) {
    for (const [y0, y1] of [[0.06, 0.45], [0.45, 0.86]]) {
      root.add(rod([a[0], y0, a[1]], [b[0], y1, b[1]], 0.022, frame));
      root.add(rod([a[0], y1, a[1]], [b[0], y0, b[1]], 0.022, frame));
    }
    root.add(rod([a[0], 0.45, a[1]], [b[0], 0.45, b[1]], 0.018, frame));
  }
  // risers: the pipes that carry the oil up from the sea bed, and a caisson with a ladder
  const pipe = wood ? M.darkWood() : M.darkSteel();
  for (const [x, z] of [[0.35, -0.62], [0.52, -0.62], [0.69, -0.45]]) root.add(mesh(cyl(0.035, 0.035, 1.2, 8), pipe, x, 0.35, z));
  for (const y of [0.15, 0.55]) root.add(mesh(box(0.42, 0.03, 0.05), pipe, 0.52, y, -0.66));
  root.add(mesh(cyl(0.06, 0.06, 1.1, 10), wood ? M.timber() : M.hazard(), -0.55, 0.35, -0.75));
  for (let k = 0; k < 6; k++) root.add(mesh(box(0.1, 0.012, 0.012), M.darkSteel(), -0.55, 0.0 + k * 0.15, -0.68));
  if (modern) {
    // more risers and a manifold: pipes up every side, a bundle along the deck edge, and a pipeline to the sea bed
    for (const [x, z] of [[-0.62, 0.35], [-0.62, 0.5], [0.69, 0.3], [0.69, 0.45], [0.1, -0.72], [-0.1, -0.72]]) root.add(mesh(cyl(0.028, 0.028, 1.2, 8), pipe, x, 0.35, z));
    for (const y of [0.25, 0.6]) {
      root.add(mesh(box(0.05, 0.03, 0.25), pipe, -0.65, y, 0.42));
      root.add(mesh(box(0.05, 0.03, 0.25), pipe, 0.72, y, 0.37));
    }
    for (const [x, z] of [[0.52, -0.62], [0.35, -0.62]]) root.add(mesh(cyl(0.045, 0.045, 0.05, 8), M.hazard(), x, 0.75, z));
    plat.add(rod([-0.85, 0.42, -0.6], [0.85, 0.42, -0.6], 0.03, M.hazard(), 8));
    plat.add(rod([-0.85, 0.5, -0.65], [0.85, 0.5, -0.65], 0.025, pipe, 8));
    plat.add(rod([0.85, 0.42, -0.6], [0.85, 0.42, 0.6], 0.03, M.hazard(), 8));
    plat.add(rod([0.52, 0.66, -0.66], [0.45, 0.9, -0.45], 0.025, pipe, 8)); // up to the drill floor
    for (const z of [-0.2, 0.05]) plat.add(rod([-0.8, 0.48, z], [-0.8, 0.48, z + 0.6], 0.02, pipe, 6));
    root.add(rod([0.1, -0.1, -0.72], [0.1, -0.1, -1.0], 0.035, pipe, 8)); // export pipeline into the sea
  }
  // the lower deck (pipes and tanks), the upper deck over it
  for (const z of [0.55, 0.65]) plat.add(along(mesh(cyl(0.03, 0.03, 1.6, 8), pipe, 0.05, 0.43, z)));
  plat.add(mesh(cyl(0.03, 0.03, 0.62, 8), pipe, 0.52, 0.12, -0.66)); // risers up into the deck
  plat.add(mesh(box(1.9, 0.08, 1.9), deckM, 0, 0.36, 0));
  plat.add(mesh(box(1.94, 0.03, 1.94), wood ? M.timber() : tm, 0, 0.31, 0)); // team-coloured edge
  for (const z of [-0.2, 0.05]) plat.add(along(mesh(cyl(0.05, 0.05, 1.2, 10), wood ? M.wood() : M.steel(), -0.2, 0.48, z)));
  plat.add(mesh(box(1.7, 0.06, 1.1), deckM, 0.05, 0.62, -0.35));
  for (const [x, z] of [[-0.75, -0.85], [0.85, -0.85], [-0.75, 0.15], [0.85, 0.15]]) plat.add(mesh(box(0.05, 0.24, 0.05), legM, x, 0.5, z));
  // railings round the upper deck
  for (const z of [-0.9, 0.2]) plat.add(mesh(box(1.7, 0.02, 0.02), rail, 0.05, 0.74, z));
  // the derrick: a tall tapering lattice tower over the well
  const dx = 0.45, dz = -0.45, base = 0.65, top = 2.25, wb = 0.26, wt = 0.07;
  const at = (t: number, sx: number, sz: number): [number, number, number] => {
    const w = wb + (wt - wb) * t;
    return [dx + sx * w, base + (top - base) * t, dz + sz * w];
  };
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) plat.add(rod(at(0, sx, sz), at(1, sx, sz), 0.022, frame, 5));
  const LV = 6;
  for (let k = 0; k < LV; k++) {
    const t0 = k / LV, t1 = (k + 1) / LV;
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c], [bx, bz] = corners[(c + 1) % 4];
      plat.add(rod(at(t1, ax, az), at(t1, bx, bz), 0.011, frame, 4)); // the ring
      plat.add(rod(at(t0, ax, az), at(t1, bx, bz), 0.008, frame, 4)); // the cross brace
    }
  }
  plat.add(mesh(box(0.2, 0.1, 0.2), wood ? M.timber() : M.darkSteel(), dx, top + 0.05, dz)); // crown block
  plat.add(mesh(cyl(0.008, 0.008, top - base - 0.2, 4), M.dark(), dx, (top + base) / 2, dz)); // the drill line
  plat.add(mesh(box(0.5, 0.05, 0.5), deckM, dx, base + 0.02, dz)); // drill floor
  // the crew's quarters, with a helipad (a lookout platform before aircraft) out over the water
  const qx = -0.45, qz = 0.6;
  plat.add(mesh(box(0.8, 0.42, 0.55), wood ? M.plaster() : mat(modern ? '#f2f2ee' : '#d8d0c0', { rough: 0.7 }), qx, 0.61, qz));
  for (let i = 0; i < 4; i++) plat.add(mesh(box(0.11, 0.07, 0.01), M.window(), qx - 0.28 + i * 0.19, 0.66, qz + 0.28));
  if (wood) plat.add(mesh(prism(0.85, 0.6, 0.22), M.thatch(), qx, 0.93, qz).rotateY(Math.PI / 2));
  else if (!modern) {
    // Industrial: a slate roof with a stovepipe, and a riveted water tank on stilts beside the quarters
    plat.add(rot(mesh(prism(0.85, 0.6, 0.2), M.slate(), qx, 0.92, qz), 0, Math.PI / 2, 0));
    plat.add(mesh(cyl(0.03, 0.03, 0.22, 6), M.iron(), qx + 0.22, 1.0, qz - 0.1));
    for (const [x, z] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) plat.add(mesh(box(0.025, 0.3, 0.025), M.iron(), -0.4 + x, 0.8, -0.3 + z));
    plat.add(mesh(cyl(0.16, 0.16, 0.24, 12), mat('#7a5a48', { rough: 0.6, metal: 0.4 }), -0.4, 1.06, -0.3));
    plat.add(mesh(cone(0.17, 0.08, 12), M.iron(), -0.4, 1.22, -0.3));
  } else {
    const pad = group(qx - 0.25, 0.86, qz + 0.15);
    pad.add(mesh(cyl(0.48, 0.48, 0.04, 20), M.darkSteel(), 0, 0, 0));
    pad.add(mesh(torus(0.4, 0.018, 4, 24), M.hazard(), 0, 0.025, 0).rotateX(Math.PI / 2));
    // the H
    for (const x of [-0.1, 0.1]) pad.add(mesh(box(0.04, 0.01, 0.26), M.white(), x, 0.03, 0));
    pad.add(mesh(box(0.2, 0.01, 0.04), M.white(), 0, 0.03, 0));
    for (const [x, z] of [[0.3, -0.3], [-0.3, 0.3]]) pad.add(rod([x, -0.02, z], [x * 0.4 + 0.25, -0.3, z * 0.4 - 0.15], 0.015, frame, 4));
    plat.add(pad);
  }
  // a slewing crane on a pedestal at the derrick's side
  plat.add(mesh(cyl(0.07, 0.09, 0.4, 10), legM, 0.75, 0.6, 0.6));
  const crane = group(0.75, 0.82, 0.6);
  crane.add(mesh(box(0.18, 0.14, 0.16), wood ? M.timber() : M.hazard(), 0, 0.05, 0));
  crane.add(rod([0, 0.08, 0], [-0.75, 0.6, 0.1], 0.02, wood ? M.timber() : M.hazard(), 5));
  crane.add(mesh(cyl(0.004, 0.004, 0.45, 4), M.dark(), -0.75, 0.37, 0.1));
  crane.add(mesh(box(0.06, 0.05, 0.06), M.darkSteel(), -0.75, 0.13, 0.1));
  parts.crane = crane;
  plat.add(crane);
  // flare boom jutting out over the sea, with its flame (a beacon fire in the Medieval age)
  const fb: [number, number, number] = [-0.95, 0.66, -0.75], ft: [number, number, number] = [-1.45, 1.05, -1.2];
  plat.add(rod(fb, ft, 0.03, frame, 5));
  plat.add(rod([fb[0], 0.4, fb[2]], [(fb[0] + ft[0]) / 2, (fb[1] + ft[1]) / 2, (fb[2] + ft[2]) / 2], 0.015, frame, 4));
  const flame = mat('#ff8a20', { rough: 1, emissive: '#ff6a10', emissiveIntensity: 1.6 });
  plat.add(mesh(new THREE.ConeGeometry(0.07, 0.24, 8), flame, ft[0], ft[1] + 0.12, ft[2]));
  plat.add(mesh(new THREE.ConeGeometry(0.035, 0.14, 6), mat('#ffe080', { rough: 1, emissive: '#ffd040', emissiveIntensity: 2 }), ft[0], ft[1] + 0.08, ft[2]));
  // the team flag on the derrick's crown
  plat.add(mesh(cyl(0.01, 0.01, 0.3, 5), M.darkSteel(), dx, top + 0.25, dz));
  const flag = group(dx, top + 0.33, dz, mesh(box(0.24, 0.13, 0.01), tm, 0.12, 0, 0));
  parts.flag = flag;
  plat.add(flag);
  return { root, parts, height: 3.2 };
}
