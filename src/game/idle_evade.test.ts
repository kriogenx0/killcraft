// Workers kept off their ore or trees by an enemy standing about find other work, not stand idle
// (Alex, 2026-11-29: "I found workers idle again").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { G, type Ent } from './state.ts';
import { GRASS, MW, STEP, TREE, TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { orderHarvest, orderMove } from './order.ts';
import { sendGather } from './autogather.ts';
import { mulberry32 } from '../util/math.ts';

function field(): Ent {
  initWorld(1234);
  for (const a of ais) a.on = false;
  G.ents = [];
  G.byId.clear();
  G.terr.fill(GRASS);
  G.ore.fill(0);
  for (const s of G.sight) s.fill(1);
  G.portals = [];
  G.waygates = [];
  G.warp.fill(-1);
  G.warpTeam.fill(-1);
  G.hell.gate = false;
  addBuilding('power', 0, 1, 61, false);
  addBuilding('power', 1, 61, 1, false);
  addBuilding('yard', 1, 58, 4, false);
  const hall = addBuilding('yard', 0, 10, 30, false);
  // ore east of the hall, where the enemy stands, and more to the south, clear of it
  for (let ty = 30; ty < 33; ty++) for (let tx = 24; tx < 27; tx++) G.ore[ty * MW + tx] = 3000;
  for (let ty = 50; ty < 53; ty++) for (let tx = 10; tx < 13; tx++) G.ore[ty * MW + tx] = 3000;
  rebuildBlk();
  return hall;
}

/** Seconds of `seconds` each Worker spends with no order. */
function idleTime(ws: Ent[], seconds: number): number[] {
  const idle = ws.map(() => 0);
  for (let i = 0; i < seconds / STEP && !G.over; i++) {
    update(STEP);
    ws.forEach((w, k) => { if (!w.order) idle[k] += STEP; });
  }
  return idle;
}

describe('Workers kept off their work by an enemy', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(7));
    G.demo = true;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    G.demo = false;
    initWorld(1);
    ais[0].on = false;
    ais[1].on = true;
  });

  it('dig other ore rather than wait while an enemy stands by the ore they were on', () => {
    field();
    G.era[0] = 2;
    const auto = addUnit('worker', 0, 25.5 * TS, 31.5 * TS), mine = addUnit('worker', 0, 24.5 * TS, 30.5 * TS);
    sendGather(auto, 'ore');
    orderHarvest(mine, 24, 30);
    const foe = addUnit('swordsman', 1, 40.5 * TS, 31.5 * TS);
    foe.stance = 'passive';
    orderMove(foe, 28, 31);
    const bank0 = G.credits[0];
    const idle = idleTime([auto, mine], 60);
    expect(foe.dead).toBe(false);
    for (const t of idle) expect(t).toBeLessThan(25);
    expect(G.credits[0] - bank0).toBeGreaterThan(200);
  });

  it('chop other trees rather than wait while an enemy stands by the wood', () => {
    field();
    G.era[0] = 2;
    G.ore.fill(0);
    // a wood east of the hall by the enemy, and one to the south
    for (let ty = 29; ty < 34; ty++) for (let tx = 24; tx < 27; tx++) { G.terr[ty * MW + tx] = TREE; G.treeWood[ty * MW + tx] = 80; }
    for (let ty = 50; ty < 53; ty++) for (let tx = 8; tx < 14; tx++) { G.terr[ty * MW + tx] = TREE; G.treeWood[ty * MW + tx] = 80; }
    rebuildBlk();
    const w = addUnit('worker', 0, 23.5 * TS, 31.5 * TS);
    sendGather(w, 'wood');
    const foe = addUnit('swordsman', 1, 40.5 * TS, 31.5 * TS);
    foe.stance = 'passive';
    orderMove(foe, 28, 31);
    const wood0 = G.wood[0];
    const [idle] = idleTime([w], 60);
    expect(idle).toBeLessThan(25);
    expect(G.wood[0] - wood0).toBeGreaterThan(40);
  });
});
