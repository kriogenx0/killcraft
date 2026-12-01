// Mouse, touch and keyboard controls for the 3D battlefield and the minimap.
import { canBeEscorted, canEscort } from '../../game/order.ts';
import { berth, isTransport } from '../../game/naval.ts';
import { G, allied, bldDef, escort, isHarvester, isSpy, targetable, tileOf, unitDef, type Ent } from '../../game/state.ts';
import { isUnitProducer } from '../../data/building.ts';
import { MW, MH, TREE, TS } from '../../game/const.ts';
import { isWall } from '../../data/building.ts';
import { exploredAt, seenAt } from '../../game/fog.ts';
import { priceOf } from '../../game/production.ts';
import { dispatch, ids } from './dispatch.ts';
import { toggleFollow } from './follow_cam.ts';
import { canToggleFormation, centerCam, clampCam, inFormation, ownSelected, selectedUnits, spectating, toggleFormation, V } from './view_state.ts';
import { refreshCommands, runHotkey, setSelection } from './hud.ts';
import { ROTATE_KEYS, SCROLL_KEYS, SPEED_KEYS, isTyping, zoomKey, normalizeKey, scrollVector, tracksKey } from './keyboard.ts';
import { productionHotkey } from './sidebar.ts';
import { recallGroup, saveGroup } from './control_groups.ts';
import { panDelta } from './camera_rig.ts';
import { screenToWorld, worldToScreen } from './render3d/scene.ts';
import { midHeight, pickEntity } from './render3d/entities3d.ts';

const DRAG_START = 6;
/** How long (ms) a finger rests before a drag draws a selection box instead of panning. */
const LONG_PRESS = 350;
const ORBIT_SPEED = 0.006;
const ZOOM_STEP = 1.12;

function shownAt(e: Ent): boolean {
  if (e.team === V.team) return true;
  return e.kind === 'unit' || e.type === 'shard' ? seenAt(e.x, e.y) : exploredAt(e.x, e.y);
}

/** The entity at a world point (px), for clicks on the minimap. */
export function entityAt(wx: number, wy: number): Ent | null {
  let best: Ent | null = null, bd = 1e9;
  for (const e of G.ents) {
    if (e.dead || !shownAt(e)) continue;
    if (e.w) {
      if (wx >= e.tx * TS && wx < (e.tx + e.w) * TS && wy >= e.ty * TS && wy < (e.ty + e.h) * TS) return e;
    } else {
      const d = Math.hypot(wx - e.x, wy - e.y);
      if (d < unitDef(e).radius + 7 && d < bd) { bd = d; best = e; }
    }
  }
  return best;
}

const mark = (x: number, y: number, color: string) => V.markers.push({ x, y, t: 0, color });
/** Something your troops may attack: an enemy side's unit or building, a wild creature or a demon. */
const isEnemy = (e: Ent | null): boolean => !!e && V.team >= 0 && targetable(V.team, e);

/** A unit of yours or a teammate's that troops can be told to escort. */
const escortable = (e: Ent | null): e is Ent => !!e && V.team >= 0 && allied(e.team, V.team) && canBeEscorted(e);

/**
 * Context command at a world point: attack, harvest, unload, rally or move. On open ground units move, and their stance decides whether they fight.
 * queue (Shift+right-click, or a long press on touch): a move there waits until they've reached where they're going.
 */
export function worldCommand(wx: number, wy: number, hit: Ent | null, queue = false): void {
  const own = ownSelected();
  if (!own.length) return;
  const units = own.filter((e) => e.kind === 'unit');
  const tx = tileOf(wx), ty = tileOf(wy);
  // units ordered at a building: box it, red for an enemy's, blue for one of yours
  if (units.length && hit?.kind === 'bld') V.targets = [{ id: hit.id, t: 0, color: isEnemy(hit) ? '#f44' : '#5cf' }];
  if (!units.length) {
    const b = own[0];
    if (b.kind === 'bld' && b.done && isUnitProducer(bldDef(b).produces)) { dispatch({ c: 'rally', id: b.id, x: Math.round(wx), y: Math.round(wy) }); mark(wx, wy, '#5f5'); }
    return;
  }
  const harvesters = units.filter(isHarvester), rest = units.filter((u) => !isHarvester(u));
  const moveRest = () => rest.length && dispatch({ c: 'move', ids: ids(rest), tx, ty, ...inFormation(rest) });
  // an enemy unit or building picked: the army goes for it and stays on it (Workers keep working)
  const armed = rest.filter((u) => unitDef(u).weapon);
  if (armed.length && hit && isEnemy(hit) && (hit.kind === 'unit' || hit.kind === 'bld') && shownAt(hit)) {
    dispatch({ c: 'attack', ids: ids(armed), target: hit.id });
    V.targets = [{ id: hit.id, t: 0, color: '#f44' }];
    mark(hit.x, hit.y, '#f44');
    return;
  }
  // troops picked one of our transports: they go down to the shore and climb aboard (game/naval.ts)
  if (hit && hit.team === V.team && isTransport(hit) && !units.includes(hit)) {
    const riders = units.filter((u) => berth(u) > 0);
    if (riders.length) {
      dispatch({ c: 'board', ids: ids(riders), target: hit.id });
      const others = units.filter((u) => !riders.includes(u));
      if (others.length) dispatch({ c: 'move', ids: ids(others), tx, ty, ...inFormation(others) });
      V.targets = [{ id: hit.id, t: 0, color: '#5cf' }];
      mark(hit.x, hit.y, '#5cf');
      return;
    }
  }
  // Work Boats picked an Oil Rig: they build it, or haul its oil; or the Shipyard: they bring their load in
  const boats = units.filter((u) => unitDef(u).trawl);
  const rig = hit?.type === 'oilrig' && hit.team === V.team ? hit : null;
  if (boats.length && (rig || (hit?.type === 'shipyard' && hit.team === V.team))) {
    dispatch(!rig ? { c: 'return', ids: ids(boats) } : !rig.done || rig.hp < rig.maxhp ? { c: 'fix', ids: ids(boats), target: rig.id } : { c: 'harvest', ids: ids(boats), tx: rig.tx, ty: rig.ty });
    const others = units.filter((u) => !boats.includes(u));
    if (others.length) dispatch({ c: 'move', ids: ids(others), tx, ty, ...inFormation(others) });
    mark(wx, wy, '#ff5');
    return;
  }
  // Workers mend your own (or a teammate's) damaged buildings, building sites and wounded units
  const workers = harvesters.filter((u) => u.type === 'worker');
  if (workers.length && hit && allied(hit.team, V.team) && hit.kind !== 'source' && !workers.includes(hit) && (hit.kind === 'bld' ? !hit.done || hit.hp < hit.maxhp : hit.hp < hit.maxhp)) {
    dispatch({ c: 'fix', ids: ids(workers), target: hit.id });
    const others = units.filter((u) => !workers.includes(u));
    if (others.length) dispatch({ c: 'move', ids: ids(others), tx, ty, ...inFormation(others) });
    mark(wx, wy, '#5cf');
    return;
  }
  // a friendly unit picked: the fighters and Medics escort it (the rest walk over there)
  const guards = units.filter(canEscort);
  if (guards.length && hit && escortable(hit) && !units.includes(hit)) {
    dispatch({ c: 'escort', ids: ids(guards), target: hit.id });
    const others = units.filter((u) => !guards.includes(u));
    if (others.length) dispatch({ c: 'move', ids: ids(others), tx, ty, ...inFormation(others) });
    V.targets = [{ id: hit.id, t: 0, color: '#5cf' }];
    mark(hit.x, hit.y, '#5cf');
    return;
  }
  if (harvesters.length && (hit?.type === 'mill' || hit?.type === 'derrick') && hit.team === V.team && hit.done) { dispatch({ c: 'haul', ids: ids(harvesters), target: hit.id }); moveRest(); mark(wx, wy, '#ff5'); return; }
  if (harvesters.length && (hit?.type === 'refinery' || hit?.type === 'yard' || hit?.type === 'camp') && hit.team === V.team) { dispatch({ c: 'return', ids: ids(harvesters) }); moveRest(); mark(wx, wy, '#ff5'); return; }
  // Workers right-clicked on a tree chop wood there and carry it to the nearest Lumber Mill, Refinery or Yard
  if (workers.length && G.terr[ty * MW + tx] === TREE && G.vis[ty * MW + tx]) {
    dispatch({ c: 'harvest', ids: ids(workers), tx, ty });
    const others = units.filter((u) => !workers.includes(u));
    if (others.length) dispatch({ c: 'move', ids: ids(others), tx, ty, ...inFormation(others) });
    mark(wx, wy, '#ff5');
    return;
  }
  // a wreck picked: its salvage lies on the tiles round where it fell, so take the nearest of them
  let sx = tx, sy = ty;
  if (harvesters.length && !(G.ore[ty * MW + tx] > 0)) {
    let bd = 2.3;
    for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) {
      const i = y * MW + x;
      if (x < 0 || y < 0 || x >= MW || y >= MW || !G.scrap[i] || !(G.ore[i] > 0) || !G.vis[i]) continue;
      const d = Math.hypot(x + 0.5 - wx / TS, y + 0.5 - wy / TS);
      if (d < bd) { bd = d; sx = x; sy = y; }
    }
  }
  if (harvesters.length && G.ore[sy * MW + sx] > 0 && G.vis[sy * MW + sx]) { dispatch({ c: 'harvest', ids: ids(harvesters), tx: sx, ty: sy }); moveRest(); mark(wx, wy, '#ff5'); return; }
  dispatch({ c: 'move', ids: ids(units), tx, ty, ...inFormation(units), ...(queue ? { queue: true } : {}) });
  mark(wx, wy, isEnemy(hit) ? '#f44' : '#5f5');
}

/** Finish a targeting command (move or place) at a world point. Shift-click keeps placing the same structure. */
function useMode(wx: number, wy: number, hit: Ent | null, more = false): void {
  const m = V.mode;
  if (!m) return;
  if (m.t === 'place') {
    // a tap (touch) places where it lands, not where the ghost last was
    if (m.ax == null) aimAt(wx, wy);
    if (m.ok) {
      dispatch({ c: 'place', type: m.type, tx: m.tx, ty: m.ty });
      // keep the ghost for another only while the bank still covers one more
      const p = priceOf(m.type);
      const left = { ore: G.credits[V.team] - p.ore, wood: G.wood[V.team] - p.wood, oil: G.oil[V.team] - p.oil, aether: (G.aether[V.team] ?? 0) - p.aether };
      if (!more || left.ore < p.ore || left.wood < p.wood || left.oil < p.oil || left.aether < p.aether) V.mode = null;
    }
    refreshCommands(true);
    return;
  }
  if (m.t === 'escort') {
    // only a friendly unit will do: anything else keeps the pick open (Esc or right-click lets go)
    const guards = selectedUnits().filter((u) => canEscort(u) && u !== hit);
    if (!escortable(hit) || !guards.length) { mark(wx, wy, '#f44'); return; }
    V.mode = null;
    dispatch({ c: 'escort', ids: ids(guards), target: hit.id });
    V.targets = [{ id: hit.id, t: 0, color: '#5cf' }];
    mark(hit.x, hit.y, '#5cf');
    refreshCommands(true);
    return;
  }
  V.mode = null;
  if (m.t === 'rally') {
    dispatch({ c: 'muster', x: Math.round(wx), y: Math.round(wy) });
    mark(wx, wy, '#5f5');
    refreshCommands(true);
    return;
  }
  const us = selectedUnits();
  if (m.t === 'attack') {
    // an enemy picked: the fighters go for it; open ground: they move there and fight by stance on the way
    if (hit && isEnemy(hit) && (hit.kind === 'unit' || hit.kind === 'bld') && shownAt(hit)) worldCommand(wx, wy, hit);
    else { dispatch({ c: 'move', ids: ids(us), tx: tileOf(wx), ty: tileOf(wy), ...inFormation(us) }); mark(wx, wy, '#5f5'); }
    refreshCommands(true);
    return;
  }
  dispatch({ c: m.t, ids: ids(us), tx: tileOf(wx), ty: tileOf(wy), ...inFormation(us), ...(m.t === 'move' && more ? { queue: true } : {}) });
  mark(wx, wy, m.t === 'patrol' ? '#5af' : isEnemy(hit) ? '#f44' : '#5f5');
  refreshCommands(true);
}

/** Your units (any side's, when spectating) whose on-screen position passes a test. */
function unitsOnScreen(test: (sx: number, sy: number) => boolean): Ent[] {
  const anyTeam = spectating();
  return G.ents.filter((e) => {
    if (e.dead || e.kind !== 'unit' || (!anyTeam && e.team !== V.team) || e.team < 0 || escort(e) || unitDef(e).summoned) return false; // Bees follow their Queen, not orders
    const p = worldToScreen(e.x, e.y, midHeight(e));
    return p.front && test(p.sx, p.sy);
  });
}

function boxSelect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
  const l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
  const us = unitsOnScreen((sx, sy) => sx >= l - 6 && sx <= r + 6 && sy >= t - 6 && sy <= b + 6);
  // prefer combat units over Spies, and both over harvesters, in a box
  const army = us.filter((u) => !isHarvester(u) && !isSpy(u)), rest = us.filter((u) => !isHarvester(u));
  const pick = army.length ? army : rest.length ? rest : us;
  if (pick.length) setSelection(add ? [...new Set([...selectedUnits(), ...pick])] : pick);
  else if (!add) setSelection([]);
}

let canvasRect = { left: 0, top: 0, right: 0, bottom: 0 };
function selectSameType(e: Ent): void {
  const r = canvasRect;
  setSelection(unitsOnScreen((sx, sy) => sx >= r.left && sx <= r.right && sy >= r.top && sy <= r.bottom).filter((u) => u.type === e.type && u.team === e.team));
}

function clickSelect(sx: number, sy: number, add: boolean): void {
  const e = pickEntity(sx, sy);
  if (!e) { if (!add) setSelection([]); return; }
  // shift adds units of one side: yours, or when spectating, the side of the first one picked
  const side = spectating() ? (V.sel[0]?.team ?? e.team) : V.team;
  if (add && e.kind === 'unit' && e.team === side && V.sel.every((s) => s.kind === 'unit' && s.team === side)) {
    setSelection(V.sel.includes(e) ? V.sel.filter((s) => s !== e) : [...V.sel, e]);
    return;
  }
  setSelection([e]);
}

/**
 * Touch: tap selects your own things (anything, when spectating); with something selected, tapping elsewhere gives an order.
 * add (the touch bar's Select mode): tapping a unit adds it to the selection, or takes it out again.
 */
/** The nearest enemy unit you can see within px of a screen point: fingers are wide and soldiers small. */
function enemyNear(sx: number, sy: number, px: number): Ent | null {
  let best: Ent | null = null, bd = px;
  for (const e of G.ents) {
    if (e.dead || e.kind !== 'unit' || !isEnemy(e) || !shownAt(e)) continue;
    const p = worldToScreen(e.x, e.y, midHeight(e)), d = Math.hypot(p.sx - sx, p.sy - sy);
    if (p.front && d < bd) { bd = d; best = e; }
  }
  return best;
}

function tap(sx: number, sy: number, add = false): void {
  const w = screenToWorld(sx, sy);
  let e = pickEntity(sx, sy);
  // with fighters selected, a tap near an enemy soldier counts as on it
  if ((!V.mode || V.mode.t === 'attack') && (!e || (e.team !== V.team && !isEnemy(e))) && ownSelected().some((x) => x.kind === 'unit' && unitDef(x).weapon && !isHarvester(x))) e = enemyNear(sx, sy, 32) ?? e;
  if (V.mode) { if (w) useMode(w.x, w.y, e); return; }
  if (e && (e.team === V.team || spectating())) {
    if (add && e.kind === 'unit') clickSelect(sx, sy, true);
    else setSelection([e]);
    return;
  }
  // only units take orders from a tap; with just a building selected, tapping the ground lets go of it
  // (its rally point is set with the Rally point command)
  if (ownSelected().some((x) => x.kind === 'unit') && w) worldCommand(w.x, w.y, e);
  else setSelection(e ? [e] : []);
}

/**
 * Touch: a long press on a unit selects every one of its type on screen. With your units selected,
 * a long press on the ground queues a move there, after the one they're on (Alex, 2026-11-29).
 * Anywhere else it acts as a tap.
 */
function longPress(sx: number, sy: number): void {
  const e = pickEntity(sx, sy);
  if (!V.mode && e?.kind === 'unit' && (e.team === V.team || spectating())) { selectSameType(e); return; }
  const w = screenToWorld(sx, sy);
  if (!V.mode && w && !e && !enemyNear(sx, sy, 32) && selectedUnits().length) { worldCommand(w.x, w.y, e, true); return; }
  tap(sx, sy, V.touchBox);
}

/** Every one of your units on screen of the types now selected (the touch bar's Same button). */
export function selectSameTypes(): void {
  const types = new Set(V.sel.filter((e) => e.kind === 'unit').map((e) => e.type)), side = V.sel[0]?.team;
  if (!types.size) return;
  const r = canvasRect;
  setSelection(unitsOnScreen((sx, sy) => sx >= r.left && sx <= r.right && sy >= r.top && sy <= r.bottom).filter((u) => types.has(u.type) && u.team === side));
}

/** Pick the army rally point with the next click or tap (again to cancel). */
export function startRally(): void {
  V.keyGroup = null;
  V.mode = V.mode?.t === 'rally' ? null : { t: 'rally' };
  refreshCommands(true);
}

/** All your fighting units, wherever they are (the touch bar's Army button). Spies aren't attack units: they stay where they are watching. */
export function selectArmy(): void {
  setSelection(G.ents.filter((e) => !e.dead && e.kind === 'unit' && e.team === V.team && !isHarvester(e) && !isSpy(e) && !escort(e) && !unitDef(e).summoned));
}

function minimapWorld(ev: PointerEvent, mini: HTMLCanvasElement): [number, number] {
  const r = mini.getBoundingClientRect();
  return [((ev.clientX - r.left) / r.width) * MW * TS, ((ev.clientY - r.top) / r.height) * MH * TS];
}

/** Turn and tilt the camera by a screen drag (px). */
function orbit(dx: number, dy: number): void {
  V.cam.yaw -= dx * ORBIT_SPEED;
  V.cam.pitch += dy * ORBIT_SPEED * 0.8;
  clampCam();
}

export function initInput(canvas: HTMLCanvasElement, mini: HTMLCanvasElement): void {
  const touches = new Map<number, { x: number; y: number }>();
  let panned = false, pressTimer = 0, downT = 0, boxing = false, wallDrag = false, lastPointer = '', pinch: { d: number; a: number; mx: number; my: number } | null = null, orbiting: { x: number; y: number } | null = null;
  const refreshRect = () => { const r = canvas.getBoundingClientRect(); canvasRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  refreshRect();
  window.addEventListener('resize', refreshRect);
  const endBox = () => { boxing = false; Object.assign(V.mouse, { down: false, drag: false, hold: false }); };
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = 0; };

  canvas.addEventListener('pointerdown', (ev) => {
    if (!V.started) return;
    refreshRect();
    V.mouse.x = ev.clientX; V.mouse.y = ev.clientY;
    lastPointer = ev.pointerType;
    if (ev.pointerType === 'touch') {
      document.documentElement.classList.add('touch-ui');
      // the first finger of a new gesture: forget fingers whose lift never arrived (iOS can swallow it
      // in a system gesture), or a later one-finger drag would act as a pinch with a ghost finger
      if (ev.isPrimary) { touches.clear(); boxing = false; wallDrag = false; }
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      pinch = null;
      clearPress();
      if (touches.size > 1) {
        // a second finger always pans, pinches or turns; drop any box or wall line under way
        panned = true;
        if (boxing) endBox();
        if (wallDrag && V.mode?.t === 'place') { V.mode.ax = undefined; V.mode.ay = undefined; }
        wallDrag = false;
        return;
      }
      panned = false;
      downT = ev.timeStamp;
      V.mouse.sx = ev.clientX; V.mouse.sy = ev.clientY;
      // walls: drag a finger to lay a line
      if (V.mode?.t === 'place' && isWall(V.mode.type)) { wallDrag = true; return; }
      // Select mode: a drag draws a box straight away; otherwise rest the finger first
      if (V.touchBox) { boxing = true; Object.assign(V.mouse, { down: true, drag: false, hold: false }); return; }
      pressTimer = window.setTimeout(() => {
        pressTimer = 0;
        if (touches.size !== 1 || panned) return;
        boxing = true;
        Object.assign(V.mouse, { down: true, drag: false, hold: true });
        navigator.vibrate?.(12);
      }, LONG_PRESS);
      return;
    }
    if (ev.button === 1) { ev.preventDefault(); orbiting = { x: ev.clientX, y: ev.clientY }; canvas.setPointerCapture(ev.pointerId); return; }
    if (spectating() && ev.button !== 0) return; // spectators can select and inspect, never order
    const w = screenToWorld(ev.clientX, ev.clientY);
    if (ev.button === 2) {
      if (V.mode) { V.mode = null; refreshCommands(true); }
      else if (w) worldCommand(w.x, w.y, pickEntity(ev.clientX, ev.clientY), ev.shiftKey);
      return;
    }
    if (ev.button !== 0) return;
    // walls: press to start a line, drag, release to lay it
    if (V.mode?.t === 'place' && isWall(V.mode.type)) { V.mode.ax = V.mode.tx; V.mode.ay = V.mode.ty; canvas.setPointerCapture(ev.pointerId); return; }
    if (V.mode) { if (w) useMode(w.x, w.y, pickEntity(ev.clientX, ev.clientY), ev.shiftKey); return; }
    Object.assign(V.mouse, { down: true, drag: false, sx: ev.clientX, sy: ev.clientY });
    canvas.setPointerCapture(ev.pointerId);
  });

  window.addEventListener('pointermove', (ev) => {
    V.mouse.x = ev.clientX; V.mouse.y = ev.clientY; V.mouse.inside = ev.pointerType === 'mouse';
    if (orbiting) { orbit(ev.clientX - orbiting.x, ev.clientY - orbiting.y); orbiting = { x: ev.clientX, y: ev.clientY }; return; }
    const t = touches.get(ev.pointerId);
    if (t) {
      const prev = { ...t };
      t.x = ev.clientX; t.y = ev.clientY;
      if (touches.size >= 2) {
        // two fingers: slide to pan, pinch to zoom, twist to turn; the map follows the fingers
        const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (pinch) {
          const w0 = screenToWorld(pinch.mx, pinch.my), w1 = screenToWorld(mx, my);
          // while following a unit, a pinch zooms and turns around it without letting go
          if (w0 && w1 && V.follow == null) { V.cam.x += w0.x - w1.x; V.cam.y += w0.y - w1.y; }
          V.cam.dist *= pinch.d / Math.max(1, d);
          // a clockwise twist (angle grows, screen y points down) turns the map clockwise with the fingers
          let turn = ang - pinch.a;
          if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2;
          V.cam.yaw += turn;
          clampCam();
        }
        pinch = { d, a: ang, mx, my };
        panned = true;
        return;
      }
      const moved = Math.hypot(t.x - V.mouse.sx, t.y - V.mouse.sy) >= DRAG_START;
      if (boxing) { if (moved) { V.mouse.drag = true; V.mouse.hold = false; } return; }
      if (wallDrag) {
        // the ghost still sits where the finger went down: anchor the line there
        const m = V.mode;
        if (moved && m?.t === 'place' && m.ax == null) { m.ax = m.tx; m.ay = m.ty; }
        return;
      }
      if (!panned && !moved) return;
      clearPress();
      // judged by the clock too, so a busy frame that delays the timer can't turn a held drag into a pan
      if (!panned && ev.timeStamp - downT >= LONG_PRESS) { boxing = true; Object.assign(V.mouse, { down: true, drag: true, hold: false }); return; }
      // one finger: drag the ground under it
      const w0 = screenToWorld(prev.x, prev.y), w1 = screenToWorld(t.x, t.y);
      if (w0 && w1) { V.cam.x += w0.x - w1.x; V.cam.y += w0.y - w1.y; clampCam(); }
      panned = true;
      return;
    }
    if (V.mouse.down && Math.hypot(V.mouse.x - V.mouse.sx, V.mouse.y - V.mouse.sy) > DRAG_START) V.mouse.drag = true;
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (orbiting && ev.button === 1) { orbiting = null; return; }
    if (touches.has(ev.pointerId)) {
      touches.delete(ev.pointerId);
      clearPress();
      if (touches.size < 2) pinch = null;
      if (touches.size) return;
      const m = V.mode;
      if (boxing) {
        const { drag, hold, sx, sy } = V.mouse;
        endBox();
        if (drag) boxSelect(sx, sy, ev.clientX, ev.clientY, V.touchBox);
        else if (hold) longPress(ev.clientX, ev.clientY);
        else tap(ev.clientX, ev.clientY, true);
      } else if (wallDrag && m?.t === 'place' && m.ax != null && m.ay != null) {
        dispatch({ c: 'place', type: m.type, tx: m.ax, ty: m.ay, ex: m.tx, ey: m.ty });
        V.mode = null;
        refreshCommands(true);
      } else if (!panned && ev.timeStamp - downT >= LONG_PRESS && !V.touchBox) longPress(ev.clientX, ev.clientY);
      else if (!panned) tap(ev.clientX, ev.clientY, V.touchBox);
      wallDrag = false;
      return;
    }
    const m = V.mode;
    if (ev.button === 0 && m?.t === 'place' && m.ax != null && m.ay != null) {
      dispatch({ c: 'place', type: m.type, tx: m.ax, ty: m.ay, ex: m.tx, ey: m.ty });
      if (ev.shiftKey) { m.ax = undefined; m.ay = undefined; } else V.mode = null;
      refreshCommands(true);
      return;
    }
    if (ev.button !== 0 || !V.mouse.down) return;
    if (V.mouse.drag) boxSelect(V.mouse.sx, V.mouse.sy, ev.clientX, ev.clientY, ev.shiftKey);
    else clickSelect(ev.clientX, ev.clientY, ev.shiftKey);
    V.mouse.down = false;
    V.mouse.drag = false;
  });

  canvas.addEventListener('pointercancel', (ev) => {
    touches.delete(ev.pointerId);
    clearPress();
    pinch = null; orbiting = null; boxing = false; wallDrag = false;
    if (V.mode?.t === 'place') { V.mode.ax = undefined; V.mode.ay = undefined; }
    Object.assign(V.mouse, { down: false, drag: false, hold: false });
  });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    // Ctrl/Cmd+wheel (and trackpad pinch, which arrives as Ctrl+wheel) zooms; Alt+wheel tilts
    if (ev.ctrlKey || ev.metaKey) {
      V.cam.dist *= Math.exp(Math.max(-1, Math.min(1, ev.deltaY * (ev.deltaMode ? 0.33 : 0.01))) * Math.log(ZOOM_STEP));
      clampCam();
      return;
    }
    if (ev.altKey) { V.cam.pitch += Math.sign(ev.deltaY || ev.deltaX) * 0.06; clampCam(); return; }
    // plain scrolling pans the map; Shift turns a mouse wheel's vertical scroll into sideways
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? V.vh : 1;
    let dx = ev.deltaX * unit, dy = ev.deltaY * unit;
    if (ev.shiftKey && !dx) { dx = dy; dy = 0; }
    panScreen(dx, dy);
  }, { passive: false });
  // the pointer left the window: stop scrolling at the screen edge (mouseout covers Safari)
  document.addEventListener('pointerleave', () => { V.mouse.inside = false; });
  window.addEventListener('mouseout', (ev) => { if (!ev.relatedTarget) V.mouse.inside = false; });
  canvas.addEventListener('dblclick', (ev) => {
    // a mouse double-click only: on touch, two quick taps are just two taps (a long press selects a type)
    if (!V.started || lastPointer === 'touch') return;
    refreshRect();
    const e = pickEntity(ev.clientX, ev.clientY);
    if (e?.kind === 'unit' && (e.team === V.team || spectating())) selectSameType(e);
  });
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  mini.addEventListener('contextmenu', (ev) => ev.preventDefault());

  let miniDrag = false;
  mini.addEventListener('pointerdown', (ev) => {
    if (!V.started) return;
    const [wx, wy] = minimapWorld(ev, mini);
    if (ev.button === 2) { worldCommand(wx, wy, entityAt(wx, wy)); return; }
    if (V.mode && V.mode.t !== 'place') { useMode(wx, wy, entityAt(wx, wy)); return; }
    miniDrag = true;
    mini.setPointerCapture(ev.pointerId);
    centerCam(wx, wy);
  });
  mini.addEventListener('pointermove', (ev) => { if (miniDrag) centerCam(...minimapWorld(ev, mini)); });
  mini.addEventListener('pointerup', () => { miniDrag = false; });

  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', (ev) => {
    const k = ev.key.toLowerCase();
    // macOS drops key-ups while Cmd is held, so forget everything when a modifier is involved
    if (k === 'meta' || k === 'control') keys.clear();
    else keys.delete(k);
  });
  window.addEventListener('blur', () => { keys.clear(); V.mouse.inside = false; });
}

export const keys = new Set<string>();
let lastGroupKey = '', lastGroupAt = 0;

function onKey(ev: KeyboardEvent): void {
  if (!V.started) return;
  const k = ev.key.toLowerCase(), target = ev.target as HTMLElement;
  if (isTyping(target)) return; // typing, not playing
  const zoom = zoomKey(ev);
  if (zoom) { // with or without Ctrl/Cmd: the game camera zooms, never the page
    ev.preventDefault();
    V.cam.dist *= ZOOM_STEP ** (zoom * 2);
    clampCam();
    return;
  }
  if (k === 'meta' || k === 'control') { keys.clear(); return; }
  // Shift+E: Escort, rather than turning the camera
  if (k === 'e' && ev.shiftKey && tracksKey(ev)) { ev.preventDefault(); if (!ev.repeat && runHotkey('shift+e')) refreshCommands(true); return; }
  // Shift+A selects the army instead of panning left
  if (k === 'a' && ev.shiftKey && tracksKey(ev)) { ev.preventDefault(); if (!ev.repeat && !spectating()) selectArmy(); return; }
  if (tracksKey(ev)) keys.add(k);
  if ((SCROLL_KEYS[k] || ROTATE_KEYS[k]) && tracksKey(ev)) { ev.preventDefault(); return; } // camera keys only move the camera
  if (target.closest?.('button') && (k === 'enter' || k === ' ')) return; // let buttons activate
  if (k === 'escape') { if (V.keyGroup) V.keyGroup = null; else V.mode = null; refreshCommands(true); return; }
  if (k === 'p' || k === 'pause') { if (V.online) V.menu = !V.menu; else V.paused = !V.paused; return; }
  if (SPEED_KEYS[k]) { V.speed = Math.min(4, Math.max(0.5, V.speed * SPEED_KEYS[k])); return; }
  if (k === ' ') { ev.preventDefault(); if (G.lastAlert) centerCam(G.lastAlert.x, G.lastAlert.y); return; }
  if (k === 'home' || k === 'h') {
    // select the Town Hall (its keys build structures and research) and look at it
    const own = G.ents.filter((x) => !x.dead && x.team === V.team && x.kind === 'bld');
    const y = own.find((x) => x.type === 'yard' && x.done) ?? own[0];
    if (y) { centerCam(y.x, y.y); if (y.type === 'yard') setSelection([y]); }
    return;
  }
  // control groups: Ctrl/Cmd (or Alt, where the browser keeps Ctrl+number for its tabs) + number saves,
  // Shift + number adds, the number selects, pressing it twice looks at the group. By key position, so Shift works
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(ev.code)?.[1] ?? (/^[1-9]$/.test(k) ? k : null);
  if (digit) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) {
      ev.preventDefault();
      saveGroup(digit, ev.shiftKey && !(ev.ctrlKey || ev.metaKey || ev.altKey));
      return;
    }
    const twice = digit === lastGroupKey && performance.now() - lastGroupAt < 400;
    if (recallGroup(digit, twice)) { lastGroupKey = digit; lastGroupAt = performance.now(); }
    return;
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (k === 'f' && (ev.shiftKey || spectating())) { toggleFollow(); refreshCommands(true); return; }
  if (k === 'r' && ev.shiftKey) { if (!spectating()) startRally(); return; }
  if (k === 'm' && ev.shiftKey) { if (canToggleFormation()) { toggleFormation(); refreshCommands(true); } return; }
  // Shift with a letter: the card's Shift commands, such as Rally or Escort
  if (ev.shiftKey && /^[a-z]$/.test(k) && runHotkey(`shift+${k}`)) { ev.preventDefault(); refreshCommands(true); return; }
  const hk = normalizeKey(ev.key);
  // the command card first, so a unit's M, X, G, F and V beat the Town Hall's letters
  if (runHotkey(hk) || productionHotkey(hk)) { ev.preventDefault(); refreshCommands(true); }
}

/** Move the view by a screen offset (px), as if dragging the ground the other way. */
function panScreen(dx: number, dy: number): void {
  // world px per screen px, measured a few px around the middle of the map view. Scaling linearly from
  // there (rather than projecting the whole offset onto the ground) keeps every scroll step the same
  // size: a big trackpad flick on a tilted camera no longer leaps toward the horizon or off into the sky.
  const cx = V.viewW / 2, cy = V.viewH / 2, P = 8;
  const c = screenToWorld(cx, cy), r = screenToWorld(cx + P, cy), d = screenToWorld(cx, cy + P);
  const fallback = (V.cam.dist * TS) / Math.max(1, V.viewH);
  const sx = c && r ? Math.hypot(r.x - c.x, r.y - c.y) / P : fallback;
  const sy = c && d ? Math.hypot(d.x - c.x, d.y - c.y) / P : fallback;
  const [px, py] = panDelta(V.cam.yaw, dx * sx, dy * sy);
  V.cam.x += px;
  V.cam.y += py;
  clampCam();
}

/** Pan with W A S D, the arrow keys or the screen edge; turn with Q and E. */
export function scrollCamera(dt: number): void {
  const m = V.mouse, edge = m.inside && !m.down;
  let [dx, dy] = scrollVector(keys);
  if (edge) {
    if (m.x <= 4) dx = -1; else if (m.x >= V.vw - 5) dx = 1;
    if (m.y <= 4) dy = -1; else if (m.y >= V.vh - 5) dy = 1;
  }
  let turn = 0;
  for (const k of keys) turn += ROTATE_KEYS[k] ?? 0;
  if (!dx && !dy && !turn) return;
  const sp = V.cam.dist * 48 * dt, [px, py] = panDelta(V.cam.yaw, dx * sp, dy * sp);
  V.cam.x += px;
  V.cam.y += py;
  V.cam.yaw += turn * 1.8 * dt;
  clampCam();
}

/** Snap the building ghost to the tile under the pointer. */
export function updatePlacement(canPlaceAt: (tx: number, ty: number) => boolean, size: (t: string) => number): void {
  aim = { canPlaceAt, size };
  const w = screenToWorld(V.mouse.x, V.mouse.y);
  if (w) aimAt(w.x, w.y);
}

/** The placement checks game_view hands in, kept so a tap can aim the ghost where it lands. */
let aim: { canPlaceAt: (tx: number, ty: number) => boolean; size: (t: string) => number } | null = null;

/** Put the ghost over a world point (px), snapping a Shipyard or Oil Rig to the nearest spot that fits. */
function aimAt(wx: number, wy: number): void {
  const m = V.mode;
  if (m?.t !== 'place' || !aim) return;
  const { canPlaceAt, size } = aim, w = { x: wx, y: wy };
  const s = size(m.type);
  const tx = Math.max(0, Math.min(MW - s, Math.round(w.x / TS - s / 2)));
  const ty = Math.max(0, Math.min(MH - s, Math.round(w.y / TS - s / 2)));
  m.tx = tx; m.ty = ty;
  m.ok = canPlaceAt(tx, ty);
  // a Shipyard or Oil Rig fits only a few spots on the coast or the oil (Alex, 2026-12-01: "Placing
  // shipyard is too hard"): near the pointer, the ghost jumps to the nearest spot that fits
  if (!m.ok && (m.type === 'shipyard' || m.type === 'oilrig')) {
    const key = `${m.type}|${tx}|${ty}|${Math.floor(G.gameT * 2)}`;
    if (key !== snap.key) {
      snap.key = key;
      snap.at = null;
      let bd = Infinity;
      for (let y = Math.max(0, ty - SNAP); y <= Math.min(MH - s, ty + SNAP); y++)
        for (let x = Math.max(0, tx - SNAP); x <= Math.min(MW - s, tx + SNAP); x++) {
          const d = Math.hypot(x - tx, y - ty);
          if (d <= SNAP && d < bd && canPlaceAt(x, y)) { bd = d; snap.at = [x, y]; }
        }
    }
    if (snap.at) { [m.tx, m.ty] = snap.at; m.ok = true; }
  }
}

/** How far (tiles) a Shipyard or Oil Rig ghost reaches from the pointer for a spot that fits. */
const SNAP = 6;
const snap: { key: string; at: [number, number] | null } = { key: '', at: null };
