// When attacked: the attack mode decides it. Move & attack follows orders, Attack & Pursue pursues, Don't attack evades.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { G, reactOf, unitDef, type Ent, type Stance } from './state.ts';
import { captureWorld, restoreWorld } from './save.ts';
import { GRASS, STEP, TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { applyCommand, parseCommand } from './command.ts';
import { kill } from './entity.ts';
import { mulberry32 } from '../util/math.ts';

function run(seconds: number): void {
  for (let i = 0; i < seconds / STEP && !G.over; i++) update(STEP);
}

function openField(): void {
  initWorld(1234);
  for (const a of ais) a.on = false;
  G.ents = [];
  G.byId.clear();
  G.terr.fill(GRASS);
  G.ore.fill(0);
  G.portals = [];
  G.waygates = [];
  G.warp.fill(-1);
  G.warpTeam.fill(-1);
  addBuilding('power', 0, 1, 61, false);
  addBuilding('power', 1, 61, 1, false);
  addUnit('harvester', 0, 4 * TS, 62 * TS);
  addUnit('harvester', 1, 62 * TS, 4 * TS);
  rebuildBlk();
}

/** A swordsman on `stance`, shot at from 3 tiles by a rifleman that holds its ground; returns how far it ends up from the rifleman, in tiles. */
function shotAt(stance: Stance, seconds = 3): { gap: number; moved: number; s: Ent } {
  openField();
  const s = addUnit('swordsman', 0, 30.5 * TS, 30.5 * TS), r = addUnit('rifleman', 1, 33.5 * TS, 30.5 * TS);
  applyCommand(0, { c: 'stance', ids: [s.id], stance });
  r.react = 'hold';
  run(seconds);
  return { gap: Math.hypot(s.x - r.x, s.y - r.y) / TS, moved: Math.hypot(s.x - 30.5 * TS, s.y - 30.5 * TS) / TS, s };
}

/** Send `u` from where it is to tile (40, 30); returns how far it ever strayed from row 30, and whether it stopped to fight. */
function sendPast(u: Ent, steps = 80): { off: number; fought: boolean } {
  applyCommand(0, { c: 'move', ids: [u.id], tx: 40, ty: 30 });
  let off = 0, fought = false;
  for (let k = 0; k < steps && u.order && !u.dead; k++) {
    run(0.25);
    off = Math.max(off, Math.abs(u.y - 30.5 * TS) / TS);
    if (u.order && (u.order.t !== 'move' || u.order.sub != null)) fought = true;
  }
  return { off, fought };
}

describe('when attacked', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(5));
    G.demo = true;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(G, { demo: false, headless: false, viewer: 0, human: [true, false] });
    initWorld(1);
    ais[0].on = false;
    ais[1].on = true;
  });

  it('has no separate command: the attack mode decides it', () => {
    expect(parseCommand({ c: 'react', ids: [1], react: 'evade' })).toBeNull();
  });

  it('from the attack mode: Move & attack follows orders, Attack & Pursue pursues, Don\'t attack stays put, Evade evades; Workers and Harvesters evade, Medics carry on', () => {
    openField();
    const unitOn = (type: Parameters<typeof addUnit>[0], stance: Stance) => { const u = addUnit(type, 0, 20 * TS, 20 * TS); applyCommand(0, { c: 'stance', ids: [u.id], stance }); return u; };
    expect(reactOf(addUnit('rifleman', 0, 20 * TS, 20 * TS))).toBe('pursue'); // a person's troops start on Attack & Pursue too (Alex, 2026-12-01)
    expect(reactOf(addUnit('rifleman', 1, 20 * TS, 22 * TS))).toBe('pursue'); // the computer's on Attack & Pursue
    expect(reactOf(unitOn('rifleman', 'skirmish'))).toBe('hold');
    expect(reactOf(unitOn('rifleman', 'engage'))).toBe('pursue');
    expect(reactOf(unitOn('rifleman', 'passive'))).toBe('hold');
    expect(reactOf(unitOn('rifleman', 'evade'))).toBe('evade');
    expect(reactOf(addUnit('worker', 0, 22 * TS, 20 * TS))).toBe('evade');
    expect(reactOf(addUnit('harvester', 1, 24 * TS, 20 * TS))).toBe('evade');
    expect(reactOf(addUnit('medic', 0, 26 * TS, 20 * TS))).toBe('hold');
  });

  it('an old When attacked pick goes: changing the attack mode clears it, and so does loading a save', () => {
    openField();
    const u = addUnit('rifleman', 0, 20 * TS, 20 * TS), v = addUnit('rifleman', 0, 22 * TS, 20 * TS);
    u.react = 'evade'; v.react = 'evade';
    applyCommand(0, { c: 'stance', ids: [u.id], stance: 'engage' });
    expect(reactOf(u)).toBe('pursue');
    expect(restoreWorld(structuredClone(captureWorld()))).toBe(true);
    const w = G.byId.get(v.id)!;
    expect(w.react).toBeUndefined();
    expect(reactOf(w)).toBe('pursue');
  });

  it('Attack & Pursue: goes after the attacker', () => {
    const { gap } = shotAt('engage');
    expect(gap).toBeLessThan(1.5);
  });

  it('Move & attack: stands where it is', () => {
    const { moved } = shotAt('skirmish');
    expect(moved).toBeLessThan(0.3);
  });

  it('Don\'t attack: stays where it is and doesn\'t fight back (Alex, 2026-12-02)', () => {
    const { moved, s } = shotAt('passive', 5);
    expect(s.hp).toBeLessThan(s.maxhp);
    expect(moved).toBeLessThan(0.3);
  });

  it('Evade: runs away from the attacker', () => {
    const { gap } = shotAt('evade');
    expect(gap).toBeGreaterThan(5);
  });

  it('Evade: keeps running until the attacker is out of sight and nothing hits it (Alex, 2026-12-02)', () => {
    openField();
    const s = addUnit('swordsman', 0, 30.5 * TS, 30.5 * TS), r = addUnit('rifleman', 1, 33.5 * TS, 30.5 * TS);
    applyCommand(0, { c: 'stance', ids: [s.id], stance: 'evade' });
    r.react = 'hold';
    run(15);
    const gap = Math.hypot(s.x - r.x, s.y - r.y) / TS;
    expect(gap).toBeGreaterThan(unitDef(s).sight);
    expect(s.dead).toBe(false);
  });

  it('Move & attack: a shooter fires back at what is in range without moving', () => {
    openField();
    const a = addUnit('rifleman', 0, 30.5 * TS, 30.5 * TS), b = addUnit('rifleman', 1, 33.5 * TS, 30.5 * TS);
    b.react = 'hold';
    run(4);
    expect(Math.hypot(a.x - 30.5 * TS, a.y - 30.5 * TS)).toBeLessThan(0.3 * TS);
    expect(b.hp).toBeLessThan(b.maxhp);
  });

  it('sent after an enemy that falls to someone else, carries on to where it was', () => {
    openField();
    const us = [0, 1].map((i) => addUnit('rifleman', 0, 15.5 * TS, (30.5 + i) * TS));
    const foe = addUnit('harvester', 1, 40.5 * TS, 30.5 * TS);
    applyCommand(0, { c: 'attack', ids: us.map((u) => u.id), target: foe.id });
    run(2);
    kill(foe);
    run(1);
    for (const u of us) expect(u.order?.t).toBe('move'); // not stopped dead
    run(25);
    for (const u of us) expect(Math.hypot(u.x - foe.x, u.y - foe.y)).toBeLessThan(3 * TS);
  });

  it('Move & attack: on its way somewhere, it never turns aside to chase an enemy it sees', () => {
    openField();
    const u = addUnit('swordsman', 0, 20.5 * TS, 30.5 * TS), foe = addUnit('rifleman', 1, 30.5 * TS, 35.5 * TS);
    u.stance = 'skirmish';
    foe.react = 'hold';
    const { off } = sendPast(u, 60);
    expect(off).toBeLessThan(1);
    expect(u.x).toBeGreaterThan(39 * TS);
  });

  it('Move & attack: sent somewhere, it keeps going while shot at and fires on the way', () => {
    openField();
    const u = addUnit('rifleman', 0, 20.5 * TS, 30.5 * TS), foe = addUnit('rifleman', 1, 26.5 * TS, 32.5 * TS);
    u.stance = 'skirmish';
    foe.react = 'hold';
    const { fought } = sendPast(u, 60);
    expect(u.dead).toBe(false);
    expect(fought).toBe(false);
    expect(u.x).toBeGreaterThan(39 * TS);
    expect(foe.hp).toBeLessThan(foe.maxhp); // shot back on the way
  });

  it('Move & attack: a melee unit sent somewhere and hit on the way never stops to fight its attacker', () => {
    openField();
    const u = addUnit('swordsman', 0, 20.5 * TS, 30.5 * TS), foe = addUnit('swordsman', 1, 22.5 * TS, 30.5 * TS);
    u.stance = 'skirmish';
    foe.react = 'hold';
    const { fought } = sendPast(u);
    expect(fought).toBe(false);
    expect(u.x).toBeGreaterThan(39 * TS);
  });

  it('Attack & Pursue: the same move stops to fight the enemy on the way', () => {
    openField();
    const u = addUnit('rifleman', 0, 20.5 * TS, 30.5 * TS), foe = addUnit('rifleman', 1, 26.5 * TS, 32.5 * TS);
    foe.react = 'hold';
    applyCommand(0, { c: 'stance', ids: [u.id], stance: 'engage' });
    const { fought } = sendPast(u, 40);
    expect(fought).toBe(true);
  });

  it('Attack & Pursue: on its way, it does go after an enemy it sees', () => {
    openField();
    const u = addUnit('swordsman', 0, 20.5 * TS, 30.5 * TS), foe = addUnit('rifleman', 1, 30.5 * TS, 35.5 * TS);
    foe.react = 'hold';
    applyCommand(0, { c: 'stance', ids: [u.id], stance: 'engage' });
    const { off } = sendPast(u, 40);
    expect(off).toBeGreaterThan(3);
  });

  it('when the enemy a group was sent at dies, the ones still on their way join the ones that fought it', () => {
    openField();
    const foe = addUnit('harvester', 1, 40.5 * TS, 30.5 * TS);
    const front = [0, 1, 2].map((i) => addUnit('rifleman', 0, 37.5 * TS, (29.5 + i) * TS));
    const back = [0, 1, 2].map((i) => addUnit('rifleman', 0, 12.5 * TS, (29.5 + i) * TS));
    applyCommand(0, { c: 'attack', ids: [...front, ...back].map((u) => u.id), target: foe.id });
    run(2);
    const spots = front.map((u) => [u.x, u.y]);
    kill(foe);
    run(1);
    for (const u of back) expect(u.order?.t).toBe('move');
    run(20);
    const cx = spots.reduce((a, p) => a + p[0], 0) / 3, cy = spots.reduce((a, p) => a + p[1], 0) / 3;
    front.forEach((u, i) => expect(Math.hypot(u.x - spots[i][0], u.y - spots[i][1])).toBeLessThan(TS)); // they stay
    for (const u of back) expect(Math.hypot(u.x - cx, u.y - cy)).toBeLessThan(3 * TS); // the others come to them
  });
});
