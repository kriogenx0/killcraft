// Ships and the sea (game/naval.ts): the Shipyard goes on the water against the shore, Work Boats
// fish sea ore and oil home to it, transports carry troops across, and only some weapons reach ships.
import { reachAge } from './age.testkit.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { G, isShip, type Ent } from './state.ts';
import { GRASS, MH, MW, SHALLOW, STEP, TS, WATER } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { applyCommand } from './command.ts';
import { canPlaceType } from './building.ts';
import { available, enqueue, startSite } from './production.ts';
import { canAttack } from './combat.ts';
import { berth, roomOn } from './naval.ts';
import { UNIT } from '../data/unit.ts';
import { mulberry32 } from '../util/math.ts';

const run = (seconds: number) => { for (let i = 0; i < seconds / STEP; i++) update(STEP); };
/** The coast: land west of x = 40, a strip of shallows, then sea. */
const SHORE = 40;

beforeEach(() => {
  G.reveal = true;
  G.demo = true;
  ais[0].on = ais[1].on = false;
  initWorld(1234);
  G.banned = []; // ships are only on the water maps; this test makes its own sea
  G.ents = [];
  G.byId.clear();
  G.projs = [];
  G.elev.fill(0);
  G.ore.fill(0);
  G.oilField.fill(0);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) G.terr[y * MW + x] = x < SHORE ? GRASS : x < SHORE + 1 ? SHALLOW : WATER;
  // a second shore far down the coast: a spit of land out in the sea
  for (let y = 60; y < 80; y++) for (let x = SHORE; x < SHORE + 20; x++) G.terr[y * MW + x] = GRASS;
  rebuildBlk();
  for (let t = 0; t < 2; t++) {
    addBuilding('yard', t, 4, t ? MH - 6 : 30, false);
    for (let i = 0; i < 4; i++) addBuilding('power', t, 2 + i * 3, t ? MH - 10 : 2, false);
  }
  rebuildBlk();
});

afterEach(() => {
  ais[1].on = true;
  G.demo = false;
  G.reveal = false;
});

const shipyardAt = (team: number, tx: number, ty: number): Ent => { const b = addBuilding('shipyard', team, tx, ty, false); rebuildBlk(); return b; };

describe('the Shipyard', () => {
  it('stands out on the water touching the shore, on any explored coast away from the enemy', () => {
    addBuilding('barracks', 0, SHORE - 4, 30, false);
    rebuildBlk();
    expect(canPlaceType('shipyard', SHORE, 29, 0)).toBe(true); // in the water, against the beach
    expect(canPlaceType('shipyard', SHORE - 1, 29, 0)).toBe(false); // a third of it on land: too much
    expect(canPlaceType('shipyard', SHORE - 4, 34, 0)).toBe(false); // all on land
    expect(canPlaceType('shipyard', SHORE + 3, 29, 0)).toBe(false); // out at sea, not touching the shore
    expect(canPlaceType('shipyard', SHORE + 20, 64, 0)).toBe(true); // a far shore: against the spit of land down the coast
  });

  it('trains ships, which come out onto the water', () => {
    const yard = shipyardAt(0, SHORE, 30);
    expect(available(0, 'naval')).toEqual(expect.arrayContaining(['workboat', 'galley', 'longship']));
    expect(available(0, 'naval')).not.toContain('ironclad');
    G.credits[0] = 5000; G.wood[0] = 5000;
    expect(enqueue(0, 'longship')).toBe(true);
    run(UNIT.longship.t + 1);
    const ship = G.ents.find((e) => e.type === 'longship');
    expect(ship).toBeDefined();
    const i = Math.floor(ship!.y / TS) * MW + Math.floor(ship!.x / TS);
    expect(G.terr[i] === WATER || G.terr[i] === SHALLOW).toBe(true);
    expect(Math.hypot(ship!.x - yard.x, ship!.y - yard.y)).toBeLessThan(4 * TS);
  });

  it('opens Industrial ships once it is upgraded', () => {
    shipyardAt(0, SHORE, 30);
    reachAge(0, 1);
    expect(available(0, 'naval')).toEqual(expect.arrayContaining(['ironclad', 'submarine', 'speedboat', 'landing']));
  });
});

describe('ships at sea', () => {
  it('sail round the coast and never come ashore', () => {
    const s = addUnit('longship', 0, (SHORE + 3) * TS, 20 * TS);
    applyCommand(0, { c: 'move', ids: [s.id], tx: SHORE + 22, ty: 70 }); // past the spit of land
    let ashore = false;
    for (let k = 0; k < 40 / STEP; k++) { update(STEP); const i = Math.floor(s.y / TS) * MW + Math.floor(s.x / TS); if (G.terr[i] === GRASS) ashore = true; }
    expect(ashore).toBe(false);
    expect(Math.hypot(s.x / TS - (SHORE + 22.5), s.y / TS - 70.5)).toBeLessThan(2.5);
  });

  it('offshore oil needs an Oil Rig: a Work Boat builds it, then hauls its oil to the Shipyard', () => {
    shipyardAt(0, SHORE, 30);
    for (let dy = 0; dy < 3; dy++) G.oilField[(40 + dy) * MW + SHORE + 6] = 500;
    rebuildBlk();
    const boat = addUnit('workboat', 0, (SHORE + 4) * TS, 34 * TS);
    G.oil[0] = 0;
    G.credits[0] = 5000; G.wood[0] = 1000;
    // no rig: the oil stays in the sea
    run(20);
    expect(G.oil[0]).toBe(0);
    expect(canPlaceType('oilrig', SHORE + 5, 34, 0)).toBe(false); // no oil there
    expect(canPlaceType('oilrig', SHORE - 3, 40, 0)).toBe(false); // on land
    expect(canPlaceType('oilrig', SHORE + 5, 40, 0)).toBe(true);
    const rig = startSite(0, 'oilrig', SHORE + 5, 40);
    expect(rig).not.toBeNull();
    expect(boat.order?.t).toBe('heal');
    run(30);
    expect(rig!.done).toBe(true);
    run(90);
    expect(G.oil[0]).toBeGreaterThan(100);
  });
});

describe('transports', () => {
  it('take troops aboard on one shore and land them on another', () => {
    const t = addUnit('galley', 0, (SHORE + 2) * TS, 30 * TS);
    const men = [0, 1, 2].map((k) => addUnit('swordsman', 0, (SHORE - 3) * TS, (28 + k) * TS));
    const knight = addUnit('knight', 0, (SHORE - 3) * TS, 32 * TS);
    expect(berth(men[0])).toBe(1);
    expect(berth(knight)).toBe(2);
    applyCommand(0, { c: 'board', ids: [...men, knight].map((u) => u.id), target: t.id });
    run(12);
    expect(t.aboard?.length).toBe(4);
    expect(roomOn(t)).toBe(1);
    expect(G.ents.includes(men[0])).toBe(false);
    // right-click the spit of land down the coast: it sails there and they go ashore
    applyCommand(0, { c: 'move', ids: [t.id], tx: SHORE + 10, ty: 62 });
    run(40);
    expect(t.aboard?.length ?? 0).toBe(0);
    for (const u of [...men, knight]) {
      expect(G.ents.includes(u)).toBe(true);
      expect(u.dead).toBe(false);
      expect(u.y / TS).toBeGreaterThan(55);
      expect(G.terr[Math.floor(u.y / TS) * MW + Math.floor(u.x / TS)]).not.toBe(WATER);
    }
  });

  it('takes its troops down with it when it sinks', () => {
    const t = addUnit('galley', 0, (SHORE + 2) * TS, 30 * TS);
    const m = addUnit('swordsman', 0, (SHORE - 1) * TS, 30 * TS);
    applyCommand(0, { c: 'board', ids: [m.id], target: t.id });
    run(5);
    expect(t.aboard?.length).toBe(1);
    t.hp = 1;
    const foe = addUnit('longship', 1, (SHORE + 5) * TS, 30 * TS);
    foe.stance = 'engage';
    run(10);
    expect(t.dead).toBe(true);
    expect(m.dead).toBe(true);
    expect(G.ents.includes(m)).toBe(false);
  });
});

describe('fighting at sea', () => {
  it('blades can\'t reach a ship, torpedoes only hit ships, and only deep weapons find a Submarine', () => {
    const sword = addUnit('swordsman', 1, (SHORE - 1) * TS, 20 * TS), bow = addUnit('crossbowman', 1, (SHORE - 1) * TS, 21 * TS);
    const ship = addUnit('longship', 0, (SHORE + 1) * TS, 20 * TS), sub = addUnit('submarine', 0, (SHORE + 4) * TS, 20 * TS);
    const destroyer = addUnit('destroyer', 1, (SHORE + 6) * TS, 20 * TS), ironclad = addUnit('ironclad', 1, (SHORE + 6) * TS, 24 * TS);
    expect(isShip(ship)).toBe(true);
    expect(canAttack(sword, ship)).toBe(false);
    expect(canAttack(bow, ship)).toBe(true);
    expect(canAttack(sub, sword)).toBe(false);
    expect(canAttack(sub, ironclad)).toBe(true);
    expect(canAttack(ironclad, sub)).toBe(false);
    expect(canAttack(bow, sub)).toBe(false);
    expect(canAttack(destroyer, sub)).toBe(true);
    expect(canAttack(addUnit('speedboat', 1, (SHORE + 6) * TS, 28 * TS), sub)).toBe(true); // depth charges
  });
});

describe('the computer at sea', () => {
  it('builds a Shipyard by the shore once there is oil at sea, then Work Boats, an Oil Rig and a warship', () => {
    addBuilding('refinery', 0, SHORE - 8, 26, false);
    addBuilding('barracks', 0, SHORE - 4, 34, false);
    for (let dy = -1; dy <= 1; dy++) for (let dx = 1; dx <= 3; dx++) G.oilField[(30 + dy) * MW + SHORE + 9 + dx] = 400;
    rebuildBlk();
    G.credits[0] = 8000; G.wood[0] = 3000; G.oil[0] = 1000;
    ais[0].on = true;
    const random = Math.random;
    Math.random = mulberry32(77);
    try { run(260); } finally { Math.random = random; }
    ais[0].on = false;
    const yard = G.ents.find((e) => e.type === 'shipyard' && e.team === 0);
    expect(yard?.done).toBe(true);
    expect(G.ents.filter((e) => e.type === 'workboat' && e.team === 0).length).toBeGreaterThan(0);
    expect(G.ents.some((e) => e.team === 0 && isShip(e) && UNIT[e.type as keyof typeof UNIT].weapon)).toBe(true);
    // the boats built a rig on the oil and are hauling from it
    expect(G.ents.find((e) => e.type === 'oilrig' && e.team === 0)?.done).toBe(true);
    expect(G.ents.some((e) => e.type === 'workboat' && e.order?.t === 'harvest')).toBe(true);
  }, 60_000);
});
