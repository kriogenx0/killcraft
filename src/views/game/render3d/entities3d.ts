// Keeps a 3D model for every entity the player can see, animates them, and draws the selection
// rings, order markers, rally flags and building ghost. Also answers "what's under the cursor?".
import { inHail } from '../../../game/weather.ts';
import { updateBuildZone } from './build_zone3d.ts';
import * as THREE from 'three';
import { G, allied, isOrganic, loadOf, unitDef, valid, type Cargo, type Decal, type Ent } from '../../../game/state.ts';
import { WOOD_LOAD } from '../../../data/economy.ts';
import { MH, MW, TS, floatable } from '../../../game/const.ts';
import { BUILDING, isWall, type BldType } from '../../../data/building.ts';
import { UNIT, type UnitType } from '../../../data/unit.ts';
import { WEAPON } from '../../../data/weapon.ts';
import { HARVESTER_CAPACITY } from '../../../data/ore.ts';
import { inReach, nearBase, reachOf, tileFree, wallLine } from '../../../game/building.ts';
import { nearPortal } from '../../../game/map.ts';
import { clamp, lerp } from '../../../util/math.ts';
import { shownToPlayer } from '../render/minimap.ts';
import { MARKER_LIFE, V, spectating } from '../view_state.ts';
import { ageRoutes, routeUnits } from '../routes.ts';
import { eraOf } from '../../../game/production.ts';
import { S, onBeforeDraw, raycastObjects, screenToWorld, worldToScreen } from './scene.ts';
import { grenadierPose } from './grenadier3d.ts';
import { crossbowPose } from './crossbow3d.ts';
import { borrowMaterial, instanceModels, resetInstances, returnMaterial, SHADOW_ONLY_LAYER } from './instancer.ts';
import { waygateLinked } from '../../../game/aether.ts';
import { shardModel, aetherModel, bldLook, buildingModel, sourceModel, unitModel, GUN_AIM, type Model } from './models.ts';
import { M, mat, teamMat } from './materials.ts';
import { animateCreature } from './creatures3d.ts';
import { animateDemon } from './demons3d.ts';
import { animateArcane } from './arcane3d.ts';
import { animateGiant } from './giant3d.ts';
import { animateChicken } from './chicken3d.ts';
import { statusFx, statusTint } from './status3d.ts';
import { resetAuras, updateAuras } from './aura3d.ts';
import { WALL_DIRS } from './defenses.ts';
import { MELEE_LAND } from '../../../game/combat.ts';
import { armorKit, armorLevel } from './armor3d.ts';
import { makeTeamDiscs, updateTeamDiscs } from './team_discs3d.ts';
import { makeNightLights, updateNightLights } from './night_lights3d.ts';
import { resetTargets, updateTargets } from './targets3d.ts';
import { footprintRange, footprintY, heightAt, slopeAt, surfaceY, WATER_LEVEL } from './heights.ts';

interface Obj { model: Model; key: string }

/** Units are drawn larger than life so they read clearly next to buildings. */
const UNIT_SCALE = 1.4;
/** creatures of myth stand twice as big as everyone else, so they read as monsters on the field */
const CREATURE_SCALE = 2.1;

const holder = new THREE.Group();
const overlays = new THREE.Group();
/** the instanced copies of everything in `holder` (instancer.ts) */
const batched = new THREE.Group();
const objs = new Map<number, Obj>();

// picking still hits the models' own meshes, which the batches stand in for on screen
S.raycaster.layers.enableAll();
S.sun.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
onBeforeDraw(() => {
  S.sun.target.updateMatrixWorld();
  S.sun.shadow.updateMatrices(S.sun);
  instanceModels(holder, batched, S.camera, S.sun.castShadow ? S.sun.shadow.camera : null, (r) => (r.userData.reach as number | undefined) ?? 3);
});

export function resetEntities3d(): void {
  holder.clear();
  resetInstances(batched);
  for (const f of fallen) for (const m of f.mats) returnMaterial(m);
  fallen.length = 0;
  overlays.clear();
  objs.clear();
  ringPool.length = 0;
  resetTargets();
  resetAuras();
  markerPool.length = 0;
  routePool.length = 0;
  ghost = null;
  rally = null;
  armyFlag = null;
  S.scene.add(holder, overlays, batched);
  makeTeamDiscs(overlays);
  makeNightLights(overlays);
}

/** How far a foundation reaches below the lowest ground under it, so no gap shows at its foot. */
const FOOT_SINK = 0.15;
/** Drops (tiles) smaller than this get no foundation: the building's own pad covers them. */
const FOOT_MIN = 0.04;
const footGeos = new Map<string, THREE.BoxGeometry>();

/**
 * A box w by d tiles and `tall` deep with its top at y = 0, its texture repeating once a tile
 * on every face instead of stretching.
 */
function footGeometry(w: number, d: number, tall: number): THREE.BoxGeometry {
  const key = `${w}|${d}|${tall.toFixed(2)}`;
  let g = footGeos.get(key);
  if (g) return g;
  g = new THREE.BoxGeometry(w, tall, d).translate(0, -tall / 2, 0);
  // faces come in the order +x, -x, +y, -y, +z, -z, four vertices each
  const uv = g.attributes.uv as THREE.BufferAttribute, size: [number, number][] = [[d, tall], [d, tall], [w, d], [w, d], [w, tall], [w, tall]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * size[f][0], uv.getY(i) * size[f][1]); }
  footGeos.set(key, g);
  return g;
}

/**
 * A structure on a slope stands level with the highest ground under it (`footprintY`); this
 * fills the gap beneath it down to the lowest: stone in the Medieval age, concrete after.
 */
function foundation(e: Ent): THREE.Mesh | null {
  const lo = footprintRange(e.tx, e.ty, e.w, e.h)[0], top = footprintY(e.tx, e.ty, e.w, e.h);
  if (top - lo < FOOT_MIN) return null;
  const m = new THREE.Mesh(footGeometry(e.w, e.h, top - lo + FOOT_SINK), (e.lvl ?? 0) > 0 ? M.concrete() : M.darkStone());
  m.position.y = -0.005; // just under the building's own pad, so the two don't flicker
  m.castShadow = m.receiveShadow = true;
  m.name = 'foundation';
  return m;
}

/** The turn (about y) that points a Shipyard's open side (+z) at the side of its footprint with the most water. */
function seaward(e: { tx: number; ty: number; w: number; h: number }): number {
  const wet = (x: number, y: number) => (x >= 0 && y >= 0 && x < MW && y < MH && floatable(G.terr[y * MW + x]) ? 1 : 0);
  let best = 0, most = -1;
  // +z, +x, -z, -x: each side's strip of tiles just past the footprint, two deep
  for (const [ang, dx, dy] of [[0, 0, 1], [Math.PI / 2, 1, 0], [Math.PI, 0, -1], [-Math.PI / 2, -1, 0]] as const) {
    let n = 0;
    for (let k = 0; k < e.w; k++) for (let d = 1; d <= 2; d++) {
      const x = dx ? (dx > 0 ? e.tx + e.w - 1 + d : e.tx - d) : e.tx + k, y = dy ? (dy > 0 ? e.ty + e.h - 1 + d : e.ty - d) : e.ty + k;
      n += wet(x, y);
    }
    if (n > most) { most = n; best = ang; }
  }
  return best;
}

/** The age a Worker is dressed for: its side's (online, a side we can't see the age of shows Medieval). */
function dressAge(e: Ent): number {
  return e.type === 'worker' ? G.era[e.team] ?? 0 : 0;
}

function create(e: Ent, wallMask: number): Model {
  const m = e.kind === 'unit' ? unitModel(e.type as UnitType, e.team, dressAge(e)) : e.type === 'aether' ? aetherModel() : e.type === 'shard' ? shardModel() : e.kind === 'source' ? sourceModel() : buildingModel(e.type as BldType, e.team, e.lvl ?? 0, wallMask);
  m.root.userData.id = e.id;
  if (e.kind === 'unit') {
    const kit = armorKit(e.type as UnitType, e.team, armorLevel(e.type as UnitType, e.team));
    if (kit) { (e.type === 'guardian' ? m.parts.body : m.root).add(kit.root); if (kit.turret) (m.parts.turret ?? m.root).add(kit.turret); }
  }
  if (e.kind === 'unit') { const k = UNIT_SCALE * (UNIT[e.type as UnitType]?.beast ? CREATURE_SCALE : 1); m.root.scale.setScalar(k); m.height *= k; }
  for (const p of Object.values(m.parts)) p.userData.rest = p.position.clone();
  const foot = e.kind === 'bld' && e.type !== 'shipyard' && e.type !== 'oilrig' ? foundation(e) : null; // a Shipyard stands on piles in the water
  if (foot) { m.root.add(foot); m.parts.foundation = foot; }
  if (e.type === 'shipyard') m.root.rotation.y = seaward(e); // its slipway opens onto the open water
  // how far the model reaches from its origin, to tell when it's out of view (instancer.ts)
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.root);
  m.root.userData.reach = Math.max(box.min.length(), box.max.length()) + 0.5;
  holder.add(m.root);
  return m;
}

/** Recoil: slide a part back along its local x from its rest position. */
function recoil(p: THREE.Object3D | undefined, amount: number): void {
  const rest = p?.userData.rest as THREE.Vector3 | undefined;
  if (p && rest) p.position.x = rest.x - amount;
}

/** how far through a melee swing (0..1) the blow lands: MELEE_LAND of the 0.25 s attack */
const STRIKE = MELEE_LAND / 0.25;

/** The Guardian's arm angle with its giant axe up on the shoulder, ready to swing (fighting or closing in). */
const GUARDIAN_REST = 2.3;
/** ...and at ease (Alex, 2026-12-01): the axe hangs low at its side, head down. */
const GUARDIAN_EASE = 0.18;
/** Is this unit fighting or on its way to a fight: an attack order, a foe it stopped for, or a blow in progress. */
function readied(e: Ent): boolean {
  const o = e.order;
  return e.atkT > 0 || o?.t === 'attack' || ((o?.t === 'move' || o?.t === 'escort') && o.sub != null);
}
/** Worker's pick-axe cycle (arm angle): raised, a quick blow down, a pause at impact, then a slow lift. */
const PICK_CYCLE = 0.9, PICK_UP = 2.3, PICK_DOWN = 0.15;
export function pickSwing(t: number): number {
  const p = (t / PICK_CYCLE) % 1;
  if (p < 0.14) return lerp(PICK_UP, PICK_DOWN, (p / 0.14) ** 2); // strike, speeding up into the blow
  if (p < 0.34) return PICK_DOWN; // stuck in for a moment
  const r = (p - 0.34) / 0.66;
  return lerp(PICK_DOWN, PICK_UP, r * r * (3 - 2 * r)); // pull back, easing in and out
}

/** Worker's hammer cycle (arm angle): quicker, shorter blows than the pick, a tap and a bounce off the nail. */
const HAMMER_CYCLE = 0.5, HAMMER_UP = 1.75, HAMMER_DOWN = 0.45;
export function hammerSwing(t: number): number {
  const p = (t / HAMMER_CYCLE) % 1;
  if (p < 0.2) return lerp(HAMMER_UP, HAMMER_DOWN, (p / 0.2) ** 2); // the blow
  if (p < 0.3) return HAMMER_DOWN + Math.sin(((p - 0.2) / 0.1) * Math.PI) * 0.12; // bounces off
  const r = (p - 0.3) / 0.7;
  return lerp(HAMMER_DOWN, HAMMER_UP, r * r * (3 - 2 * r)); // back up for the next
}

/** What a Worker's basket looks like holding each resource (shared, cached materials). */
// wood a deep reddish brown so it stands out against the wicker; oil glossy black
const CARGO_MAT: Record<Cargo, () => THREE.Material> = { ore: M.ore, wood: () => mat('#6b3414', { rough: 0.9, tex: 'wood', flat: true }), oil: () => mat('#0c0b0a', { rough: 0.12, metal: 0.4 }) };

/** Seconds a unit keeps its walking pose after its last step, bridging the stop-start of marching at a slower pace. */
const STRIDE_HOLD = 0.2;

/** Is this unit walking, as the eye sees it: it has covered ground in the last STRIDE_HOLD seconds. */
function striding(m: Model, e: Ent, dt: number): boolean {
  const d = m.root.userData as { walkAt?: number; still?: number };
  if (e.walk !== d.walkAt) { d.walkAt = e.walk; d.still = 0; }
  else d.still = (d.still ?? STRIDE_HOLD) + dt;
  return e.moving || d.still < STRIDE_HOLD;
}

/**
 * Ground a unit covers over one full walk cycle (left step + right step), in tiles. Measured from
 * each model (2026-12-02): twice how far the planted foot sweeps from front to back, so the feet
 * keep pace with the ground instead of sliding. Bigger legs take longer strides, so their legs turn
 * over slower. Hidden units use their regular unit's (`look`); anything not listed strides 0.75.
 */
const STRIDE: Partial<Record<UnitType, number>> = {
  rifleman: 0.67, gunner: 0.67, rocket: 0.67, swordsman: 0.67, crossbowman: 0.67, medic: 0.67, flamer: 0.67,
  grenadier: 0.67, worker: 0.67, spy: 0.67,
  mage: 0.68, archmage: 0.68, tidecaller: 0.68, plaguewitch: 1.21, sludgewarlock: 0.68,
  knight: 1.21, guardian: 1.23, juggernaut: 1.01, titan: 2.17, giant: 5.33, chicken: 2.26,
  centaur: 3.09, minotaur: 1.33, cyclops: 1.54, cerberus: 2.53, nemean: 2.34, sphinx: 2.25, satyr: 1.54, chimera: 2.34,
  imp: 0.48, fiend: 1.01, archfiend: 2.55,
};
/** Ground covered per unit of Ent.walk (game/move.ts adds a unit per 24 px), in tiles. */
const WALK_TILES = 24 / TS;
/**
 * How fast legs turn over against the measured strides above. Alex 2026-12-03 found steps still too
 * quick, so every unit's legs move at 60% of the foot-matched pace (ground speed is unchanged).
 */
const CADENCE = 0.6;

function animateUnit(m: Model, e: Ent, dt: number): void {
  const look = UNIT[e.type as UnitType]?.look ?? e.type; // hidden units move like their regular unit
  const P = m.parts, w = e.walk * Math.PI * 2 * CADENCE * WALK_TILES / (STRIDE[look as UnitType] ?? WALK_TILES), swing = e.moving ? Math.sin(w) * 0.6 : 0;
  const atk = e.atkT > 0 ? 1 - e.atkT / 0.25 : 0;
  if (P.legL && P.legR) { P.legL.rotation.z = swing; P.legR.rotation.z = -swing; }
  if (UNIT[e.type as UnitType]?.cls === 'infantry' && !P.legFL) m.root.position.y = e.moving ? Math.abs(Math.sin(w)) * 0.025 : 0;
  switch (look) {
    case 'guardian': {
      // the giant axe rides on its shoulder. Each swing runs over the weapon's whole swing time: it
      // heaves the axe further back with its body turned away, chops down hard as the blow lands
      // (halfway), then hauls the axe back up onto its shoulder
      const sw = WEAPON.greataxe.swing ?? 0.7, p = e.atkT > 0 ? 1 - Math.min(1, e.atkT / sw) : 0;
      const ease = (t: number) => t * t * (3 - 2 * t);
      // at ease the axe hangs low; it comes up onto the shoulder over about half a second once there's a fight
      const d = m.root.userData as { ready?: number };
      const ready = d.ready = clamp((d.ready ?? 0) + (readied(e) ? dt * 2.2 : -dt * 1.2), 0, 1), up = ease(ready);
      if (p <= 0) { P.armR.rotation.z = lerp(GUARDIAN_EASE - swing * 0.12, GUARDIAN_REST + swing * 0.08, up); P.body.rotation.y = 0; }
      else if (p < 0.4) { const k = Math.sin((p / 0.4) * Math.PI / 2); P.armR.rotation.z = lerp(GUARDIAN_REST, 3.0, k); P.body.rotation.y = 0.5 * k; }
      else if (p < 0.55) { const k = ((p - 0.4) / 0.15) ** 2; P.armR.rotation.z = lerp(3.0, 0.15, k); P.body.rotation.y = lerp(0.5, -0.35, k); }
      else { const k = ease((p - 0.55) / 0.45); P.armR.rotation.z = lerp(0.15, GUARDIAN_REST, k); P.body.rotation.y = lerp(-0.35, 0, k); }
      P.armL.rotation.z = lerp(0.35, 0.9, up) - swing * 0.2; // the free arm hangs at ease, comes up to fight
      break;
    }
    case 'swordsman': {
      // overhead cut when striking, sword lowered and swaying when not
      // the blade comes down just as the blow lands (MELEE_LAND), then rests
      P.armR.rotation.z = atk > 0 ? (atk < STRIKE ? lerp(2.8, 0.2, (atk / STRIKE) ** 2) : 0.2) : 0.35 + swing * 0.3;
      // the shield hangs at his side at ease and on the march, and comes up in front once there's a fight
      const d = m.root.userData as { guard?: number };
      const g = d.guard = clamp((d.guard ?? 0) + (readied(e) ? dt * 4 : -dt * 1.5), 0, 1);
      P.armL.rotation.z = lerp(0.3, 0.9, g * g * (3 - 2 * g)) - swing * 0.2;
      break;
    }
    case 'knight':
      for (const [k, s] of [['legFL', 1], ['legBR', 1], ['legFR', -1], ['legBL', -1]] as const) P[k].rotation.z = (e.moving ? Math.sin(w) * 0.7 : 0) * s;
      m.root.position.y = e.moving ? Math.abs(Math.sin(w)) * 0.04 : 0;
      if (atk > 0) {
        // charge: the horse rears back, then lunges as the lance drives home at the moment the blow lands
        const drive = atk < STRIKE ? (atk / STRIKE) ** 2 : 1 - (atk - STRIKE) / (1 - STRIKE), rear = atk < STRIKE ? Math.sin((atk / STRIKE) * Math.PI) : 0;
        recoil(P.lance, -drive * 0.4);
        m.root.position.x += Math.cos(e.face) * drive * 0.14;
        m.root.position.z += Math.sin(e.face) * drive * 0.14;
        m.root.rotation.z = rear * 0.22 - drive * 0.08;
        P.legFL.rotation.z = P.legFR.rotation.z = -rear * 0.9;
      } else recoil(P.lance, 0);
      break;
    case 'plaguewitch':
      // the Plague Witch's nag gallops like the Knight's horse; her arms are animateArcane's
      for (const [k, s] of [['legFL', 1], ['legBR', 1], ['legFR', -1], ['legBL', -1]] as const) P[k].rotation.z = (e.moving ? Math.sin(w) * 0.7 : 0) * s;
      m.root.position.y = e.moving ? Math.abs(Math.sin(w)) * 0.04 : 0;
      break;
    case 'medic':
      // reaches out to bandage while tending someone
      P.armR.rotation.z = P.armL.rotation.z = atk > 0 ? 1.1 + Math.sin(G.gameT * 10) * 0.15 : swing * 0.4;
      break;
    case 'rifleman':
    case 'gunner':
    case 'flamer':
    case 'rocket': {
      // the gun is carried in the right hand, finger on the trigger (models.ts inRightHand): lowered with
      // the muzzle down on the march, raised to the shoulder and levelled once stopped to fight or firing
      const d = m.root.userData as { aim?: number };
      const want = e.atkT > 0 || (!e.moving && readied(e));
      const aim = d.aim = clamp((d.aim ?? 0) + (want ? dt * 4 : -dt * 1.5), 0, 1), up = aim * aim * (3 - 2 * aim);
      const hand = P.wrist.userData as { aim?: number; low?: number };
      const arm = lerp(0.15 - swing * 0.15, hand.aim ?? GUN_AIM, up);
      P.armR.rotation.z = arm;
      P.wrist.rotation.z = -arm + lerp(hand.low ?? -0.55, 0, up); // the gun's pitch: muzzle down, then level
      P.armL.rotation.z = lerp(-swing * 0.5, 0.5, up); // the free arm swings with the stride
      recoil(P.gun, atk > 0 ? (1 - atk) * 0.05 : 0);
      break;
    }
    case 'grenadier': {
      // each shot starts a reload over the weapon's cooldown (grenadier3d.ts); between fights the
      // launcher is held low
      const d = m.root.userData as { shotAt?: number; lastAtk?: number; ready?: number };
      if (e.atkT > (d.lastAtk ?? 0) + 1e-4) d.shotAt = G.gameT;
      d.lastAtk = e.atkT;
      const ready = d.ready = clamp((d.ready ?? 0) + (readied(e) ? dt * 2.5 : -dt * 0.8), 0, 1);
      grenadierPose(P, d.shotAt == null ? Infinity : G.gameT - d.shotAt, ready, swing, Math.min(WEAPON.grenade.cd, 2.4));
      break;
    }
    case 'crossbowman': {
      // each shot starts a reload cycle over the weapon's cooldown (crossbow3d.ts); between fights the
      // bow comes down to be carried low in the left hand
      const d = m.root.userData as { shotAt?: number; lastAtk?: number; ready?: number };
      if (e.atkT > (d.lastAtk ?? 0) + 1e-4) d.shotAt = G.gameT;
      d.lastAtk = e.atkT;
      const ready = d.ready = clamp((d.ready ?? 0) + (readied(e) ? dt * 2.5 : -dt * 0.8), 0, 1);
      const cd = WEAPON[UNIT[e.type as UnitType]?.weapon ?? 'crossbow']?.cd ?? 1.6;
      crossbowPose(P, d.shotAt == null ? Infinity : G.gameT - d.shotAt, ready, swing, Math.min(cd, 1.6));
      break;
    }
    case 'worker': {
      // the basket shows what's in it: gold ore, logs, or black oil, filling to a full load of that
      const cargo = e.cargo ?? 'ore', load = Math.min(1, e.carry / (cargo === 'wood' ? WOOD_LOAD : loadOf(e)));
      P.heap.visible = load > 0.02;
      // heaped up over the rim, so what's in it shows from any side
      P.heap.scale.set(1.35, 0.5 + load * 1.3, 1.35);
      if (P.heap instanceof THREE.Mesh && !m.root.userData.hit) {
        const want = CARGO_MAT[cargo]();
        if (P.heap.material !== want) P.heap.material = want;
      }
      // the pick: a fast strike, a moment's pause in the ground, then a slower pull back up
      // walking or standing about, the pick hangs low at its side, head down and forward
      // building or repairing: the pick goes away and the hammer off the belt comes out, quick short taps
      const working = !e.moving && e.atkT > 0, hammering = working && e.repairing;
      if (P.armR) P.armR.rotation.z = hammering ? hammerSwing(G.gameT + e.id * 0.37) : working ? pickSwing(G.gameT + e.id * 0.37) : e.moving ? 0.15 - swing * 0.35 : 0.3;
      if (P.gun) { P.gun.rotation.z = working ? 0 : -1.0; P.gun.visible = !hammering; }
      if (P.hammer) P.hammer.visible = hammering;
      if (P.beltHammer) P.beltHammer.visible = !hammering;
      break;
    }
    case 'harvester': {
      const load = Math.min(1, e.carry / HARVESTER_CAPACITY);
      P.heap.visible = load > 0.02;
      P.heap.scale.y = 0.08 + load * 0.55;
      P.scoop.rotation.z = !e.moving && e.atkT > 0 ? Math.sin(G.gameT * 9) * 0.25 : 0;
      break;
    }
    case 'artillery': {
      // dug in: the spades fold down into the ground and the barrel rises; on the move they stow again
      const now = performance.now() / 1000, last = (m.root.userData.depT as number | undefined) ?? now;
      const dep = clamp(((m.root.userData.dep as number | undefined) ?? 0) + (now - last) * (e.moving ? -2 : 1.2), 0, 1);
      m.root.userData.dep = dep;
      m.root.userData.depT = now;
      const k = dep * dep * (3 - 2 * dep);
      if (P.spadeL) P.spadeL.rotation.z = P.spadeR.rotation.z = lerp(-2.6, -0.45, k);
      if (P.elev) P.elev.rotation.z = lerp(-0.06, 0.42, k);
      break;
    }
    case 'catapult':
      P.arm.rotation.z = e.atkT > 0 ? lerp(0.35, -1.9, Math.min(1, atk * 1.6)) : 0.35;
      P.stone.visible = e.atkT <= 0;
      break;
  }
  const alt = UNIT[e.type as UnitType]?.alt;
  if (alt) {
    // aircraft hover at their height with a gentle bob; rotors and propellers spin
    const t = performance.now() / 1000;
    m.root.position.y = alt + Math.sin(t * 1.6 + e.id) * 0.04;
    if (P.rotor) P.rotor.rotation.y = t * 22;
    if (P.tailRotor) P.tailRotor.rotation.z = t * 30;
    if (P.prop) P.prop.rotation.x = t * 40;
    for (let i = 0; i < 4; i++) { const q = P[`prop${i}`]; if (q) q.rotation.y = t * (i % 2 ? -45 : 45); }
    for (let i = 0; i < 4; i++) { const q = P[`cprop${i}`]; if (q) q.rotation.x = t * 28; }
    // a Sky Battleship shows the Hornets it has aboard on its deck
    if (P.dock0) { const n = e.hangar ?? UNIT[e.type as UnitType].hangar ?? 0; for (let i = 0; i < 4; i++) P[`dock${i}`].visible = i < n; }
    if (P.envelope) P.envelope.rotation.z = Math.sin(t * 0.9 + e.id) * 0.04;
    // a biplane banks into its turns
    if (e.type === 'biplane') m.root.rotation.order = 'YXZ';
    if (e.type === 'biplane') m.root.rotation.x = e.moving ? Math.sin(t * 0.7 + e.id) * 0.15 : 0;
    if (UNIT[e.type as UnitType].jet) {
      // a jet banks hard into its turns (rolling by how fast its heading swings) and its afterburners flicker
      const last = (m.root.userData.face as number | undefined) ?? e.face;
      let turn = e.face - last;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      m.root.userData.face = e.face;
      const want = clamp(turn / Math.max(dt, 1e-3) * 0.35, -0.9, 0.9), bank = (m.root.userData.bank as number | undefined) ?? 0;
      m.root.userData.bank = bank + (want - bank) * Math.min(1, dt * 5);
      m.root.rotation.order = 'YXZ';
      m.root.rotation.x = m.root.userData.bank;
      m.root.position.y = alt; // too fast to bob
      for (const k of ['burner', 'burner2']) if (P[k]) P[k].scale.setScalar(0.85 + Math.random() * 0.3);
      if (P.bombs) P.bombs.visible = e.atkT <= 0;
    }
  }
  if (P.turret) P.turret.rotation.y = -(e.tface - e.face);
  if (P.turret2) P.turret2.rotation.y = P.turret.rotation.y; // the Sky Battleship's second turret trains with the first
  if (P.barrel) recoil(P.barrel, atk > 0 ? (1 - atk) * 0.1 : 0);
  if (P.barrel2) recoil(P.barrel2, atk > 0 ? (1 - atk) * 0.1 : 0);
  if (UNIT[e.type as UnitType]?.beast) animateCreature(m, e, w, atk);
  if (UNIT[e.type as UnitType]?.magic || UNIT[e.type as UnitType]?.cyborg || e.type === 'wave' || e.type === 'skeleton') animateArcane(m, e, w, atk);
  if (UNIT[e.type as UnitType]?.giant) animateGiant(m, e, w, atk);
  if (UNIT[e.type as UnitType]?.demon) animateDemon(m, e, w, atk);
  if (e.type === 'chicken') animateChicken(m, e, w, atk);
}

/** A ship rocks on the swell, pulls its oars or spins its screw under way, and shows its load and passengers. */
function floatShip(m: Model, e: Ent): void {
  const P = m.parts, t = G.gameT + e.id * 0.37, d = UNIT[e.type as UnitType];
  const r = m.root;
  r.rotation.order = 'YXZ';
  r.rotation.x = Math.sin(t * 1.3) * 0.035;
  r.rotation.z = Math.sin(t * 0.9) * 0.02 + (e.moving ? -0.03 : 0);
  // a submerged Submarine rides low: only its tower shows
  r.position.y += Math.sin(t * 1.7) * 0.012 - (d.submerged ? 0.06 : 0);
  if (P.oars) P.oars.rotation.x = e.moving ? Math.sin(t * 6) * 0.25 : 0;
  if (P.prop) P.prop.rotation.x += e.moving ? 0.6 : 0;
  if (P.heap) { P.heap.visible = e.carry > 1; P.heap.scale.setScalar(0.6 + Math.min(1, e.carry / (d.trawl ?? 1)) * 0.6); }
  if (P.crew) { const n = e.aboard?.length ?? 0; P.crew.children.forEach((c, i) => { c.visible = i < n; }); }
  if (P.radar) P.radar.rotation.y = t * 2;
  if (P.sail) P.sail.scale.x = e.moving ? 1.6 : 1;
}

function animateBuilding(m: Model, e: Ent, dt: number): void {
  const P = m.parts, atk = e.atkT > 0 ? 1 - e.atkT / 0.25 : 0;
  m.root.scale.y = Math.max(0.02, e.prog);
  // a site's foundation is laid first: it stands full height while the building rises on it
  if (P.foundation) P.foundation.scale.y = 1 / m.root.scale.y;
  if (P.turret) P.turret.rotation.y = -e.tface;
  if (P.barrel) recoil(P.barrel, atk > 0 ? (1 - atk) * 0.12 : 0);
  if (P.crane) P.crane.rotation.y = Math.sin(G.gameT * 0.25 + e.id) * 0.7;
  if (P.radar) P.radar.rotation.y += dt * 1.3;
  if (P.flag) P.flag.rotation.y = Math.sin(G.gameT * 3 + e.id) * 0.25;
  if (P.balloon) P.balloon.rotation.z = Math.sin(G.gameT * 0.8 + e.id) * 0.06;
  if (P.sails && e.done) P.sails.rotation.z -= dt * 1.1;
  if (P.pump && e.done) P.pump.rotation.z = Math.sin(G.gameT * 2.2 + e.id) * 0.22;
  // Aether structures: the shrine's star turns and bobs, the ward's eye pulses, a linked waygate's veil swirls
  if (P.star && e.done) { P.star.rotation.y += dt * 0.8; P.star.position.y = 0.72 + Math.sin(G.gameT * 1.6 + e.id) * 0.04; }
  // the Arcane Temple's crystal turns and bobs over its roof
  if (P.rune && e.done) { P.rune.rotation.y += dt * 0.9; P.rune.position.y = (P.rune.userData.y as number) + Math.sin(G.gameT * 1.4 + e.id) * 0.05; }
  if (P.eye && e.done) P.eye.scale.setScalar(1 + Math.sin(G.gameT * 3 + e.id) * 0.15);
  if (P.veil) { P.veil.visible = e.done && waygateLinked(e); P.veil.rotation.z += dt * 1.2; }
}

/** Lean a vehicle with the slope it's on: nose up or down hills, and rolling across them. */
function tilt(r: THREE.Object3D, x: number, z: number, face: number): void {
  const [sx, sz] = slopeAt(x, z), c = Math.cos(face), s = Math.sin(face);
  const along = sx * c + sz * s, across = -sx * s + sz * c;
  r.rotation.z = Math.atan(along);
  r.rotation.x = -Math.atan(across);
}

/** Place a flat marker on the ground (or the water) at a point in tile coordinates. */
function onGround(o: THREE.Object3D, x: number, z: number, lift: number): void {
  o.position.set(x, surfaceY(x, z) + lift, z);
}

// ---- selection rings, markers, rally flag, building ghost ----

const ringPool: THREE.Mesh[] = [];
const markerPool: THREE.Mesh[] = [];
const ringMats = { own: basic('#5f5'), enemy: basic('#f55'), neutral: basic('#ff5'), ally: basic('#5cf') };
let rally: THREE.Group | null = null;
/** the army rally point (game/rally.ts) */
let armyFlag: THREE.Group | null = null;
let ghost: { type: BldType; look: number; group: THREE.Group; tiles: THREE.Mesh[]; foot: THREE.Mesh; model: THREE.Object3D } | null = null;

function basic(color: string, opacity = 0.9): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide });
}

const ringGeo = new THREE.RingGeometry(0.82, 1, 32).rotateX(-Math.PI / 2);
const squareGeo = new THREE.RingGeometry(0.9, 1, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);

function updateRings(): void {
  let n = 0;
  for (const e of V.sel) {
    if (e.dead || !objs.get(e.id)?.model.root.visible) continue;
    let r = ringPool[n];
    if (!r) { r = new THREE.Mesh(ringGeo, ringMats.own); r.renderOrder = 3; ringPool.push(r); overlays.add(r); }
    n++;
    r.visible = true;
    r.material = e.team === V.team ? ringMats.own : e.team < 0 ? ringMats.neutral : allied(e.team, V.team) ? ringMats.ally : ringMats.enemy;
    r.geometry = e.w ? squareGeo : ringGeo;
    const size = e.w ? e.w * 0.72 : UNIT[e.type as UnitType].radius / TS + 0.16;
    r.scale.setScalar(size);
    onGround(r, e.x / TS, e.y / TS, 0.08);
  }
  for (let i = n; i < ringPool.length; i++) ringPool[i].visible = false;
}

function updateMarkers(): void {
  V.markers.forEach((mk, i) => {
    let r = markerPool[i];
    if (!r) { r = new THREE.Mesh(ringGeo, basic('#fff')); r.renderOrder = 3; markerPool.push(r); overlays.add(r); }
    const k = mk.t / MARKER_LIFE, m = r.material as THREE.MeshBasicMaterial;
    r.visible = true;
    m.color.set(mk.color);
    m.opacity = 1 - k;
    r.scale.setScalar(0.45 * (1 - k * 0.6));
    onGround(r, mk.x / TS, mk.y / TS, 0.09);
  });
  for (let i = V.markers.length; i < markerPool.length; i++) markerPool[i].visible = false;
}

function updateRally(): void {
  const b = V.sel.find((e) => !e.dead && e.kind === 'bld' && e.team === V.team && e.rally);
  if (!rally) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineDashedMaterial({ color: '#fff', dashSize: 0.3, gapSize: 0.2, transparent: true, opacity: 0.7 }));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 6).translate(0, 0.35, 0), basic('#444', 1));
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.01).translate(0.16, 0.6, 0), teamMat(V.team));
    rally = new THREE.Group();
    rally.add(line, new THREE.Group().add(pole, flag));
    overlays.add(rally);
  }
  rally.visible = !!b?.rally;
  if (!b?.rally) return;
  const line = rally.children[0] as THREE.Line, flag = rally.children[1];
  const ax = b.x / TS, az = b.y / TS, bx = b.rally.x / TS, bz = b.rally.y / TS, pts: THREE.Vector3[] = [];
  // the dashed line follows the ground over hills
  for (let k = 0, n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2)); k <= n; k++) {
    const px = ax + ((bx - ax) * k) / n, pz = az + ((bz - az) * k) / n;
    pts.push(new THREE.Vector3(px, surfaceY(px, pz) + 0.1, pz));
  }
  line.geometry.dispose();
  line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  line.computeLineDistances();
  onGround(flag, bx, bz, 0);
}

const routePool: THREE.Group[] = [];
const routeMat = new THREE.LineDashedMaterial({ color: '#5f5', dashSize: 0.3, gapSize: 0.2, transparent: true, opacity: 0.75, depthWrite: false, fog: false });

/** A dashed line over the ground through points (tiles). */
function groundLine(pts: { x: number; z: number }[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    for (let k = i === 1 ? 0 : 1, n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 2)); k <= n; k++) {
      const px = a.x + ((b.x - a.x) * k) / n, pz = a.z + ((b.z - a.z) * k) / n;
      out.push(new THREE.Vector3(px, surfaceY(px, pz) + 0.1, pz));
    }
  }
  return out;
}

/** Queued moves of the selected units: a dashed line from the group on through each stop, a ring on each. */
function updateRoutes(): void {
  ageRoutes();
  const sel = new Set(V.sel.filter((e) => !e.dead && e.team === V.team && e.kind === 'unit').map((e) => e.id));
  let n = 0;
  for (const r of V.routes) {
    // only routes that had a stop queued: a plain move shows its marker when given, as before
    if (!r.queued || !r.ids.some((id) => sel.has(id))) continue;
    const us = routeUnits(r.ids);
    if (!us.length) continue;
    let g = routePool[n];
    if (!g) { g = new THREE.Group(); g.add(new THREE.Line(new THREE.BufferGeometry(), routeMat)); routePool.push(g); overlays.add(g); }
    n++;
    g.visible = true;
    const from = { x: us.reduce((s, u) => s + u.x, 0) / us.length / TS, z: us.reduce((s, u) => s + u.y, 0) / us.length / TS };
    const line = g.children[0] as THREE.Line;
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(groundLine([from, ...r.pts.map((p) => ({ x: p.x / TS, z: p.y / TS }))]));
    line.computeLineDistances();
    // a ring on each stop, the last one bigger
    r.pts.forEach((p, i) => {
      let ring = g.children[i + 1] as THREE.Mesh | undefined;
      if (!ring) { ring = new THREE.Mesh(ringGeo, basic('#5f5', 0.85)); ring.renderOrder = 3; g.add(ring); }
      ring.visible = true;
      ring.scale.setScalar(i === r.pts.length - 1 ? 0.42 : 0.3);
      onGround(ring, p.x / TS, p.y / TS, 0.09);
    });
    for (let i = r.pts.length + 1; i < g.children.length; i++) g.children[i].visible = false;
  }
  for (let i = n; i < routePool.length; i++) routePool[i].visible = false;
}

function updateArmyFlag(): void {
  const r = spectating() ? null : G.rally?.[V.team];
  if (!armyFlag) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6).translate(0, 0.6, 0), basic('#333', 1));
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.015).translate(0.27, 1.04, 0), teamMat(V.team));
    const ring = new THREE.Mesh(ringGeo, basic('#fff', 0.55));
    ring.scale.setScalar(0.4);
    ring.position.y = 0.06;
    ring.renderOrder = 3;
    armyFlag = new THREE.Group().add(pole, flag, ring);
    overlays.add(armyFlag);
  }
  armyFlag.visible = !!r;
  if (!r) return;
  onGround(armyFlag, r.x / TS, r.y / TS, 0);
  // the cloth sways a little so the eye finds it
  armyFlag.children[1].rotation.y = Math.sin(performance.now() / 400) * 0.25;
}

function ghostFor(type: BldType): NonNullable<typeof ghost> {
  const look = bldLook(type, eraOf(V.team));
  if (ghost?.type === type && ghost.look === look) return ghost;
  if (ghost) overlays.remove(ghost.group);
  const model = buildingModel(type, V.team, eraOf(V.team)), see = basic('#9cf', 0.45);
  model.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = see; o.castShadow = false; } });
  const group = new THREE.Group(), tiles: THREE.Mesh[] = [];
  group.add(model.root);
  const s = BUILDING[type].size, tileGeo = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
  for (let i = 0; i < s * s; i++) {
    const t = new THREE.Mesh(tileGeo, basic('#4f4', 0.4));
    t.position.set((i % s) - s / 2 + 0.5, 0.1, Math.floor(i / s) - s / 2 + 0.5);
    t.renderOrder = 3;
    tiles.push(t);
    group.add(t);
  }
  // the foundation it would stand on, sized each frame to the slope under the cursor
  const foot = new THREE.Mesh(new THREE.BoxGeometry(s, 1, s).translate(0, -0.5, 0), see);
  group.add(foot);
  ghost = { type, look, group, tiles, foot, model: model.root };
  overlays.add(group);
  return ghost;
}

/** Tile markers along a wall line being dragged out. */
const linePool: THREE.Mesh[] = [];
const lineGeo = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);

function updateWallLine(): void {
  const m = V.mode, line = m?.t === 'place' && m.ax != null && m.ay != null ? wallLine(m.ax, m.ay, m.tx, m.ty) : [];
  line.forEach(([x, y], i) => {
    let t = linePool[i];
    if (!t) { t = new THREE.Mesh(lineGeo, basic('#4f4', 0.45)); t.renderOrder = 3; linePool.push(t); overlays.add(t); }
    t.visible = true;
    t.position.set(x + 0.5, 0.1, y + 0.5);
    const ok = nearBase(x, y, 1, V.team, true) && tileFree(x, y, V.team) && !nearPortal(x, y);
    (t.material as THREE.MeshBasicMaterial).color.set(ok ? '#4f4' : '#f33');
  });
  for (let i = line.length; i < linePool.length; i++) linePool[i].visible = false;
}

function updateGhost(): void {
  const m = V.mode;
  updateWallLine();
  if (m?.t !== 'place') { if (ghost) ghost.group.visible = false; return; }
  const g = ghostFor(m.type), s = BUILDING[m.type].size, near = inReach(m.tx, m.ty, s, V.team, isWall(m.type), reachOf(m.type));
  g.group.visible = true;
  const base = footprintY(m.tx, m.ty, s, s), drop = base - footprintRange(m.tx, m.ty, s, s)[0];
  g.group.position.set(m.tx + s / 2, base, m.ty + s / 2);
  g.foot.visible = drop >= FOOT_MIN;
  g.foot.scale.y = drop + FOOT_SINK;
  // a Shipyard or Oil Rig out on the water: no foundation, judged as a whole (its tiles are mostly sea),
  // and the Shipyard turned to open onto the water as it will be built
  const wet = reachOf(m.type) === 'sea' || reachOf(m.type) === 'rig';
  if (wet) g.foot.visible = false;
  g.model.rotation.y = m.type === 'shipyard' ? seaward({ tx: m.tx, ty: m.ty, w: s, h: s }) : 0;
  g.tiles.forEach((t, i) => {
    const x = m.tx + (i % s), y = m.ty + Math.floor(i / s);
    t.position.y = surfaceY(x + 0.5, y + 0.5) - base + 0.1;
    const ok = wet ? m.ok : near && tileFree(x, y, V.team) && !nearPortal(x, y);
    (t.material as THREE.MeshBasicMaterial).color.set(ok ? '#4f4' : '#f33');
  });
}

/**
 * Which neighbours a wall joins (bits follow WALL_DIRS): any of its team's walls next to it. A
 * diagonal join is left out when a straight neighbour already closes that corner.
 */
function wallMask(e: Ent, walls: Map<number, number>): number {
  const at = (dx: number, dy: number) => {
    const x = e.tx + dx, y = e.ty + dy;
    return x >= 0 && y >= 0 && x < MW && y < MH && walls.get(y * MW + x) === e.team;
  };
  let mask = 0;
  WALL_DIRS.forEach(([dx, dy], i) => {
    if (!at(dx, dy)) return;
    if (dx && dy && (at(dx, 0) || at(0, dy))) return;
    mask |= 1 << i;
  });
  return mask;
}

/** Create, move, animate and remove models to match the world. Call once per frame. */
export function syncEntities(dt: number): void {
  const seen = new Set<number>();
  // which team's wall stands on each tile, so segments join up with their neighbours
  const walls = new Map<number, number>();
  const drawn: Ent[] = [], lit: Ent[] = [];
  for (const e of G.ents) if (!e.dead && e.kind === 'bld' && isWall(e.type)) walls.set(e.ty * MW + e.tx, e.team);
  for (const e of G.ents) {
    if (e.dead) continue;
    seen.add(e.id);
    let o = objs.get(e.id);
    const mask = walls.size && e.kind === 'bld' && isWall(e.type) ? wallMask(e, walls) : 0;
    // each structure takes on a newer age's look once it's upgraded (game/refit.ts)
    const key = e.kind === 'bld' ? `${e.type}|${e.team}|${bldLook(e.type as BldType, e.lvl ?? 0)}|${mask}` : `${e.type}|${e.team}|a${e.kind === 'unit' ? armorLevel(e.type as UnitType, e.team) : 0}|e${dressAge(e)}`;
    if (o && o.key !== key) { holder.remove(o.model.root); dropHit(o.model); o = undefined; }
    if (!o) { o = { model: create(e, mask), key }; objs.set(e.id, o); }
    const r = o.model.root;
    r.visible = shownToPlayer(e);
    if (!r.visible) continue;
    const x = e.x / TS, z = e.y / TS;
    if (e.kind === 'unit') {
      drawn.push(e);
      r.position.set(x, 0, z);
      r.rotation.set(0, -e.face, 0, 'YXZ');
      // a unit in formation stops and starts every tick to keep its place: keep its stride going
      // through those pauses (the cycle still runs off ground covered, so it just steps slower)
      const moving = e.moving;
      e.moving = striding(o.model, e, dt);
      animateUnit(o.model, e, dt);
      e.moving = moving;
      hitFlash(o.model, e);
      statusFx(o.model, e, dt);
      stoneLook(o.model, e);
      const air = !!UNIT[e.type as UnitType]?.alt, sea = !!UNIT[e.type as UnitType]?.sea;
      // ground units stand on the ground (wading in shallows); aircraft keep their height over water;
      // ships float on the water and ride the swell
      r.position.y += air || sea ? surfaceY(x, z) : heightAt(x, z);
      if (sea) floatShip(o.model, e);
      else if (!air && UNIT[e.type as UnitType]?.cls === 'vehicle') tilt(r, x, z, e.face);
    } else if (e.kind === 'bld') {
      r.position.set(x, footprintY(e.tx, e.ty, e.w, e.h), z);
      animateBuilding(o.model, e, dt);
      if (e.done && !isWall(e.type)) lit.push(e);
    } else {
      // a sea shoal's rock stands up out of the water
      r.position.set(x, e.type === 'source' ? Math.max(heightAt(x, z), WATER_LEVEL - 0.22) : heightAt(x, z), z);
      // an Aether deposit shrinks as it's drawn down and grows back with it
      if (e.type === 'aether') r.scale.setScalar(0.35 + 0.65 * Math.min(1, e.hp / (e.maxhp || 1)));
    }
  }
  let killed: Map<number, Decal> | null = null;
  for (const [id, o] of objs) {
    if (seen.has(id)) continue;
    objs.delete(id);
    const ice = o.model.root.userData.ice as THREE.Object3D | undefined;
    if (ice) { o.model.root.remove(ice); o.model.root.userData.ice = undefined; }
    // a unit that just died leaves its body (or wreck) behind; anything else simply goes
    killed ??= new Map(G.decals.filter((d) => d.kind === 'corpse' || d.kind === 'wreck').map((d) => [d.seed, d]));
    const dead = killed.get(id);
    if (dead && o.model.root.visible) fall(o.model, dead.kind === 'wreck' ? dead.tiles ?? [] : null);
    else { holder.remove(o.model.root); dropHit(o.model); }
  }
  updateFallen();
  updateRings();
  updateTargets(overlays, (e) => !!objs.get(e.id)?.model.root.visible);
  updateTeamDiscs(drawn);
  updateNightLights(drawn, lit);
  updateAuras(overlays, (e) => !!objs.get(e.id)?.model.root.visible);
  updateMarkers();
  updateRoutes();
  updateRally();
  updateArmyFlag();
  updateGhost();
  updateBuildZone(dt);
}

// ---- a subtle red flash on a unit when it's struck ----

// machines (tanks, aircraft, ships, cyborgs) flash a hot metal glow, never blood red (Alex 2026-12-01)
const HIT_RED = new THREE.Color('#ff2010'), HIT_METAL = new THREE.Color('#ffd9a0'), HIT_GLOW = 0.3, HIT_FADE = 280; // peak share of red; fade in ms
type Lit = THREE.Material & { emissive: THREE.Color; emissiveIntensity: number };
interface HitState { mats: { m: Lit; e: THREE.Color; i: number }[]; at: number; on: boolean; orig: [THREE.Mesh, THREE.Material | THREE.Material[]][] }

/** The model's own copies of its lit materials, made the first time it's hit (the originals are shared). */
function hitState(m: Model): HitState {
  let h = m.root.userData.hit as HitState | undefined;
  if (h) return h;
  h = { mats: [], at: -1e9, on: false, orig: [] };
  const st = h;
  m.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    st.orig.push([o, o.material]);
    const own = (mt: THREE.Material): THREE.Material => {
      if (!('emissive' in mt)) return mt;
      const c = borrowMaterial(mt) as Lit;
      st.mats.push({ m: c, e: c.emissive.clone(), i: c.emissiveIntensity });
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
  });
  m.root.userData.hit = h;
  return h;
}

/** soldiers, creatures and demons, as opposed to machines */
const living = (e: Ent): boolean => e.kind === 'unit' && !unitDef(e).cyborg && (isOrganic(e) || !!unitDef(e).beast || !!unitDef(e).demon);

function hitFlash(m: Model, e: Ent): void {
  let h = m.root.userData.hit as HitState | undefined;
  const now = performance.now();
  // any drop in health is a hit (works the same online, where health arrives in snapshots)
  // (hail's steady patter doesn't flash: the hailstones show it)
  if (e.hp < (m.root.userData.hp ?? e.hp) && !inHail(e)) { h = hitState(m); h.at = now; }
  m.root.userData.hp = e.hp;
  // a spell or element on the unit tints it too (frozen, burning, poisoned...: status3d.ts)
  const tint = statusTint(e);
  if (tint) h = hitState(m);
  if (!h) return;
  const k = Math.max(0, 1 - (now - h.at) / HIT_FADE);
  if (k <= 0 && !h.on && !tint) {
    // the flash is over: back to the shared materials, so it's drawn with the rest of its kind again
    if (!m.root.userData.stone) dropHit(m);
    return;
  }
  const hitCol = living(e) ? HIT_RED : HIT_METAL;
  for (const { m: mt, e: e0, i } of h.mats) {
    mt.emissive.copy(e0);
    if (tint) mt.emissive.lerp(tint[0], tint[1]);
    mt.emissive.lerp(hitCol, HIT_GLOW * k);
    mt.emissiveIntensity = lerp(i, Math.max(i, 1), Math.max(k, tint ? tint[1] : 0));
  }
  h.on = k > 0 || !!tint;
}

// ---- turned to stone by a Medusa's gaze: grey and lifeless until it wears off ----

const STONE_GREY = new THREE.Color('#9a958a');
/** each stoned material's own colour, to give back when the spell wears off */
const stoneCol = new WeakMap<THREE.Material, THREE.Color>();

function stoneLook(m: Model, e: Ent): void {
  const on = (e.stoneT ?? 0) > G.gameT, was = !!m.root.userData.stone;
  if (!on && !was) return;
  const h = hitState(m);
  for (const { m: mt, e: e0, i } of h.mats) {
    const col = (mt as Lit & { color?: THREE.Color }).color;
    if (on) {
      if (col && !stoneCol.has(mt)) stoneCol.set(mt, col.clone());
      col?.copy(STONE_GREY);
      mt.emissive.copy(STONE_GREY); mt.emissiveIntensity = 0.35;
    } else {
      const c0 = stoneCol.get(mt);
      if (col && c0) col.copy(c0);
      stoneCol.delete(mt);
      mt.emissive.copy(e0); mt.emissiveIntensity = i;
    }
  }
  m.root.userData.stone = on;
  if (on) for (const k of ['legL', 'legR', 'legFL', 'legFR', 'legBL', 'legBR', 'wingL', 'wingR']) if (m.parts[k]) m.parts[k].rotation.set(0, 0, 0);
}

/** Give a model back its shared materials, and hand its flash copies back. */
function dropHit(m: Model): void {
  const h = m.root.userData.hit as HitState | undefined;
  if (h) {
    for (const [o, mt] of h.orig) o.material = mt;
    for (const { m: mt } of h.mats) returnMaterial(mt);
  }
  m.root.userData.hit = undefined;
}

// ---- the fallen: dead units lie on the ground in dark grey, then sink out of sight ----

/** Seconds a body lies on the ground before it starts to sink, and how long sinking takes. */
const LIE = 3, SINK = 5, TOPPLE = 0.35;
/** Dead units turn grey: black and white, and darker (their shading still shows the detail). */
const DEAD_DARK = 0.45;
interface Fallen { model: Model; t0: number; wreck: boolean; /** a wreck's salvage tiles */ tiles: number[]; sinkT: number; y0: number; fly: number; tip: number; mats: THREE.Material[] }
const fallen: Fallen[] = [];

/** A unit's model falls: a body (`tiles` null) or a wreck that stays until the salvage on `tiles` is dug. */
function fall(m: Model, tiles: number[] | null): void {
  const wreck = !!tiles;
  const r = m.root, mats: THREE.Material[] = [];
  dropHit(m);
  // grey, on its own copies of the materials (the originals are shared by every model of its kind)
  r.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const tint = (mt: THREE.Material): THREE.Material => {
      const c = borrowMaterial(mt) as THREE.Material & { color?: THREE.Color; emissive?: THREE.Color; emissiveIntensity?: number };
      if (c.color) { const g = (0.3 * c.color.r + 0.59 * c.color.g + 0.11 * c.color.b) * DEAD_DARK; c.color.setRGB(g, g, g); }
      if (c.emissive) c.emissiveIntensity = 0;
      mats.push(c);
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
  });
  const x = r.position.x, z = r.position.z;
  fallen.push({ model: m, t0: G.gameT, wreck, tiles: tiles ?? [], sinkT: wreck ? Infinity : G.gameT + LIE, y0: heightAt(x, z), fly: r.position.y - heightAt(x, z), tip: wreck ? 0 : (r.rotation.z || 0), mats });
}

/**
 * Salvage still lying round a wreck: the wreck stays until it has all been carried off. Online the
 * server drops the salvage and only the ore map comes over, so a client goes by the ore on the tiles
 * it would have been spread over.
 */
function scrapLeft(tiles: number[]): boolean {
  return tiles.some((i) => G.ore[i] > 0 && (G.visualOnly || G.scrap[i] === 1));
}

function updateFallen(): void {
  const now = G.gameT;
  for (let i = fallen.length - 1; i >= 0; i--) {
    const f = fallen[i], r = f.model.root, x = r.position.x, z = r.position.z, age = now - f.t0;
    if (f.wreck && f.sinkT === Infinity && age > LIE && !scrapLeft(f.tiles)) f.sinkT = now;
    const sink = Math.max(0, (now - f.sinkT) / SINK);
    if (sink >= 1 || now < f.t0) {
      holder.remove(r);
      for (const m of f.mats) returnMaterial(m);
      fallen.splice(i, 1);
      continue;
    }
    // infantry topple onto their backs; anything in the air drops to the ground
    const k = Math.min(1, age / TOPPLE);
    if (!f.wreck) r.rotation.z = lerp(f.tip, Math.PI / 2, k * k);
    const lie = f.wreck ? 0 : 0.06 * UNIT_SCALE * k;
    r.position.y = f.y0 + f.fly * (1 - k) ** 2 + lie - sink * (f.model.height + 0.2);
    r.visible = !!G.vis[Math.floor(z) * MW + Math.floor(x)];
  }
}

/** How high an aircraft flies (tiles). */
const altTiles = (e: Ent): number => (e.kind === 'unit' ? UNIT[e.type as UnitType].alt ?? 0 : 0);

/** How high the top of an entity's model is (tiles), for placing health bars. */
export const modelHeight = (e: Ent): number => (objs.get(e.id)?.model.height ?? 0.6) + altTiles(e);

/** Cooling towers (parts named vent0, vent1... give off steam) and chimneys (flue0... give off smoke) on a model. */
export const ventsOf = (e: Ent): { at: THREE.Object3D; smoke: boolean }[] => {
  const P = objs.get(e.id)?.model.parts;
  return P ? Object.keys(P).filter((k) => k.startsWith('vent') || k.startsWith('flue')).map((k) => ({ at: P[k], smoke: k.startsWith('flue') })) : [];
};

/** A point partway up an entity's model (tiles), for picking and box selection. */
export const midHeight = (e: Ent): number => altTiles(e) + (objs.get(e.id)?.model.height ?? 0.6) * 0.4;

/** The entity under a screen point: models first, then the nearest small unit within reach. */
export function pickEntity(sx: number, sy: number): Ent | null {
  const roots: THREE.Object3D[] = [];
  for (const o of objs.values()) if (o.model.root.visible) roots.push(o.model.root);
  for (const h of raycastObjects(sx, sy, roots)) {
    let o: THREE.Object3D | null = h.object;
    while (o && o.userData.id === undefined) o = o.parent;
    const e = o ? valid(o.userData.id as number) : null;
    if (e) return e;
  }
  const near = (r: number): Ent | null => {
    let best: Ent | null = null, bd = r;
    for (const e of G.ents) {
      if (e.dead || e.kind !== 'unit' || !objs.get(e.id)?.model.root.visible) continue;
      const p = worldToScreen(e.x, e.y, midHeight(e)), d = Math.hypot(p.sx - sx, p.sy - sy);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  // a unit right under the pointer; else the building whose footprint it's over (a Shipyard or Oil
  // Rig is mostly open water and piers, which the ray slips through); else a unit a little way off
  return near(12) ?? footprintAt(sx, sy) ?? near(24);
}

/** The shown building whose footprint is under a screen point, if any. */
function footprintAt(sx: number, sy: number): Ent | null {
  const w = screenToWorld(sx, sy);
  if (!w) return null;
  const tx = w.x / TS, ty = w.y / TS;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'bld' || !objs.get(e.id)?.model.root.visible) continue;
    if (tx >= e.tx && tx < e.tx + e.w && ty >= e.ty && ty < e.ty + e.h) return e;
  }
  return null;
}
