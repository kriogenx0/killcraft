// Queued moves: Shift+right-click (desktop) or a long press (touch) sends units on to another spot after the one they're going to.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { G, tileOf, type Ent } from './state.ts';
import { GRASS, STEP, TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { applyCommand, parseCommand } from './command.ts';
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

const squad = (): Ent[] => [0, 1, 2, 3].map((i) => addUnit('rifleman', 0, 15.5 * TS, (28.5 + i * 2) * TS));
const near = (us: Ent[], tx: number, ty: number, r = 3) => us.every((u) => Math.hypot(tileOf(u.x) - tx, tileOf(u.y) - ty) < r);
const ids = (us: Ent[]) => us.map((u) => u.id);

describe('queued moves', () => {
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

  it('is an option on move orders only', () => {
    expect(parseCommand({ c: 'move', ids: [1], tx: 5, ty: 6, queue: true })).toEqual({ c: 'move', ids: [1], tx: 5, ty: 6, queue: true });
    expect(parseCommand({ c: 'patrol', ids: [1], tx: 5, ty: 6, queue: true })).toEqual({ c: 'patrol', ids: [1], tx: 5, ty: 6 });
    expect(parseCommand({ c: 'move', ids: [1], tx: 5, ty: 6, queue: 1 })).toEqual({ c: 'move', ids: [1], tx: 5, ty: 6 });
  });

  it('goes to the first spot, then on to the next, together', () => {
    openField();
    const us = squad();
    applyCommand(0, { c: 'move', ids: ids(us), tx: 30, ty: 31 });
    applyCommand(0, { c: 'move', ids: ids(us), tx: 30, ty: 45, queue: true });
    applyCommand(0, { c: 'move', ids: ids(us), tx: 40, ty: 45, queue: true, form: true });
    for (const u of us) expect(u.wq?.length).toBe(2);
    let first = false, second = false;
    for (let t = 0; t < 90 && !(first && second && us.every((u) => !u.order && !u.wq)); t += 0.5) {
      run(0.5);
      if (near(us, 30, 31)) first = true;
      if (first && near(us, 30, 45)) second = true;
    }
    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(near(us, 40, 45)).toBe(true);
    for (const u of us) { expect(u.order).toBeNull(); expect(u.wq).toBeUndefined(); }
  });

  it('is an ordinary move when the units are standing still', () => {
    openField();
    const us = squad();
    applyCommand(0, { c: 'move', ids: ids(us), tx: 30, ty: 31, queue: true });
    for (const u of us) { expect(u.order?.t).toBe('move'); expect(u.wq).toBeUndefined(); }
  });

  it('is dropped by a new order that is not queued', () => {
    openField();
    const us = squad();
    applyCommand(0, { c: 'move', ids: ids(us), tx: 30, ty: 31 });
    applyCommand(0, { c: 'move', ids: ids(us), tx: 30, ty: 45, queue: true });
    applyCommand(0, { c: 'stance', ids: ids(us), stance: 'passive' });
    for (const u of us) expect(u.wq?.length).toBe(1);
    applyCommand(0, { c: 'move', ids: ids(us), tx: 20, ty: 20 });
    for (const u of us) expect(u.wq).toBeUndefined();
    run(40);
    expect(near(us, 20, 20)).toBe(true);
  });
});
