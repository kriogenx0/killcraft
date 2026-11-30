// Moving in formation: a group walks at its slowest unit's pace and keeps its shape.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { G, tileOf, type Ent } from './state.ts';
import { GRASS, MW, ROCK, STEP, TS, WATER } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { formRank, groupMove } from './order.ts';
import { parseCommand } from './command.ts';
import { mulberry32 } from '../util/math.ts';
import { UNIT } from '../data/unit.ts';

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

/** A column of riflemen with fast jeeps beside them. */
function squad(): Ent[] {
  const us: Ent[] = [];
  for (let i = 0; i < 4; i++) {
    us.push(addUnit('rifleman', 0, 15.5 * TS, (28.5 + i * 2) * TS));
    us.push(addUnit('jeep', 0, 17.5 * TS, (28.5 + i * 2) * TS));
  }
  return us;
}

describe('formation', () => {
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

  it('is an option on move and patrol orders', () => {
    expect(parseCommand({ c: 'move', ids: [1, 2], tx: 5, ty: 6, form: true })).toEqual({ c: 'move', ids: [1, 2], tx: 5, ty: 6, form: true });
    expect(parseCommand({ c: 'patrol', ids: [1, 2], tx: 5, ty: 6, form: 'yes' })).toEqual({ c: 'patrol', ids: [1, 2], tx: 5, ty: 6 });
  });

  it('keeps the group together and in shape', () => {
    openField();
    const us = squad();
    groupMove(us, 45, 31, false, true);
    for (const u of us) expect(u.order?.t === 'move' && u.order.pace).toBe(Math.min(UNIT.rifleman.spd, UNIT.jeep.spd));
    run(8);
    // halfway there, the jeeps haven't run ahead of the riflemen
    const lead = Math.max(...us.map((u) => u.x)), tail = Math.min(...us.map((u) => u.x));
    expect(lead - tail).toBeLessThan(4.5 * TS); // two rows, a tile apart and a tile clear for the jeeps
    run(30);
    for (const u of us) expect(u.order).toBeNull();
    // drawn up in a tidy block around the goal
    for (const u of us) expect(Math.hypot(tileOf(u.x) - 45, tileOf(u.y) - 31)).toBeLessThan(3);
  });

  it('ranks by reach: melee in front, long range in the middle, very long range at the back, whichever way it heads', () => {
    openField();
    const col = (type: Parameters<typeof addUnit>[0], x: number) => [0, 1, 2].map((i) => addUnit(type, 0, x * TS, (28.5 + i * 2) * TS));
    // jumbled: riflemen on the west side, catapults in the middle, footmen on the east
    const rifles = col('rifleman', 12.5), cats = col('catapult', 15.5), swords = col('swordsman', 18.5);
    expect([col('guardian', 30.5)[0], col('knight', 33.5)[0], col('tank', 36.5)[0], col('stormcaller', 39.5)[0], col('artillery', 42.5)[0], col('archmage', 45.5)[0]].map(formRank)).toEqual([0, 0, 2, 2, 3, 3]);
    const all = [...rifles, ...cats, ...swords];
    G.ents.filter((e) => e.kind === 'unit' && !all.includes(e) && e.type !== 'harvester').forEach((e) => { e.dead = true; });
    const gx = (u: Ent) => (u.order?.t === 'move' ? u.order.gx : NaN);
    const inOrder = (front: Ent[], mid: Ent[], back: Ent[], east: boolean) => {
      const f = (us: Ent[]) => (east ? Math.min(...us.map(gx)) : -Math.max(...us.map(gx))), r = (us: Ent[]) => (east ? Math.max(...us.map(gx)) : -Math.min(...us.map(gx)));
      expect(f(front)).toBeGreaterThan(r(mid));
      expect(f(mid)).toBeGreaterThan(r(back));
    };
    groupMove(all, 45, 31, false, true); // east
    inOrder(swords, rifles, cats, true);
    groupMove(all, 2, 31, false, true); // west: the same, facing the other way
    inOrder(swords, rifles, cats, false);
  });

  it('puts the front line in front, Medics right behind it to heal, then ranged troops', () => {
    openField();
    // a jumbled block heading east: medics and rocket troops up front, swordsmen at the back
    const col = (type: Parameters<typeof addUnit>[0], x: number) => [0, 1, 2].map((i) => addUnit(type, 0, x * TS, (28.5 + i * 2) * TS));
    const swords = col('swordsman', 12.5), rifles = col('rifleman', 15.5), rockets = col('rocket', 18.5), medics = col('medic', 21.5);
    expect([swords[0], medics[0], rifles[0], rockets[0]].map(formRank)).toEqual([0, 1, 2, 2]);
    const all = [...medics, ...rockets, ...rifles, ...swords];
    const gx = (u: Ent) => (u.order?.t === 'move' ? u.order.gx : NaN);
    const front = (us: Ent[]) => Math.max(...us.map(gx)), back = (us: Ent[]) => Math.min(...us.map(gx));
    groupMove(all, 45, 31, false, true);
    expect(back(swords)).toBeGreaterThan(front(medics));
    expect(back(medics)).toBeGreaterThan(front([...rifles, ...rockets]));
    expect(back(swords) - front(medics)).toBeLessThanOrEqual(2); // close enough to heal the front line
    // heading west: the same, facing the other way
    groupMove(all, 2, 31, false, true);
    expect(back(swords)).toBeLessThan(front(medics));
    expect(back(medics)).toBeLessThan(front([...rifles, ...rockets]));
  });

  it('puts the toughest of the front line at the very front', () => {
    openField();
    // (Alex, 2026-11-30: "in formation, melees with more HP get in front") Heavy Guardians start at
    // the back of the melee, swordsmen in front of them; heading east
    const col = (type: Parameters<typeof addUnit>[0], x: number) => [0, 1, 2, 3].map((i) => addUnit(type, 0, x * TS, (28.5 + i * 2) * TS));
    const guards = col('guardian', 12.5), knights = col('knight', 14.5), swords = col('swordsman', 16.5);
    const gx = (u: Ent) => (u.order?.t === 'move' ? u.order.gx : NaN);
    const front = (us: Ent[]) => Math.max(...us.map(gx)), back = (us: Ent[]) => Math.min(...us.map(gx));
    groupMove([...swords, ...knights, ...guards], 45, 31, false, true);
    // (rows are five wide: the first row is the four Guardians and a Knight)
    expect(back(guards)).toBeGreaterThanOrEqual(front(knights));
    expect(back(knights)).toBeGreaterThanOrEqual(front(swords));
    expect(Math.min(...guards.map(gx))).toBe(front([...knights, ...swords, ...guards]));
    // and once they get there, it holds
    run(40);
    const x = (us: Ent[]) => us.reduce((s, u) => s + u.x, 0) / us.length;
    expect(x(guards)).toBeGreaterThan(x(knights));
    expect(x(knights)).toBeGreaterThan(x(swords));
  });

  it('keeps everyone in the same place in the block for later orders, turned to face the new way', () => {
    openField();
    // (Alex, 2026-11-30: "once a formation with a group is determined, it doesn't need to change")
    const us: Ent[] = [];
    const mix = ['swordsman', 'knight', 'medic', 'rifleman', 'crossbowman', 'catapult'] as const;
    for (let i = 0; i < 18; i++) us.push(addUnit(mix[i % mix.length], 0, (14 + (i % 5)) * TS, (28 + Math.floor(i / 5)) * TS));
    const spots = () => new Map(us.map((u) => [u.id, u.order?.t === 'move' ? [u.order.gx, u.order.gy] : [NaN, NaN]]));
    // where each one stands in the block: rows back from the front and tiles to the right, facing (fx, fy)
    const inBlock = (s: Map<number, number[]>, gx: number, gy: number, fx: number, fy: number) =>
      us.map((u) => { const [x, y] = s.get(u.id) as number[]; return [-((x - gx) * fx + (y - gy) * fy) + 0, (x - gx) * -fy + (y - gy) * fx + 0]; }); // (+ 0: no -0)
    groupMove(us, 45, 31, false, true);
    const east = inBlock(spots(), 45, 31, 1, 0);
    run(20);
    groupMove(us, 45, 5, false, true); // now north
    expect(inBlock(spots(), 45, 5, 0, -1)).toEqual(east);
    run(25);
    groupMove(us, 10, 5, false, true); // and west
    expect(inBlock(spots(), 10, 5, -1, 0)).toEqual(east);
    // one of them gone: drawn up afresh, and still in rank order
    us[0].dead = true;
    const rest = us.slice(1);
    groupMove(rest, 45, 31, false, true);
    expect(rest.every((u) => u.order?.t === 'move')).toBe(true);
  });

  it('faces the way it moved, on the way and once there', () => {
    openField();
    const us = ['swordsman', 'swordsman', 'medic', 'rifleman', 'rifleman', 'catapult'].map((t, i) => addUnit(t as Parameters<typeof addUnit>[0], 0, (40.5 + (i % 3)) * TS, (29.5 + Math.floor(i / 3)) * TS));
    for (const u of us) u.face = 0; // facing east, about to head west
    groupMove(us, 12, 30, false, true);
    const west = (u: Ent) => Math.cos(u.face - Math.PI) > 0.9;
    run(6);
    expect(us.every(west)).toBe(true);
    run(30);
    expect(us.every((u) => !u.order)).toBe(true);
    expect(us.every(west)).toBe(true);
  });

  it('a unit left behind speeds up to join the pack, then keeps its pace', () => {
    openField();
    const rifles = [0, 1, 2, 3].map((i) => addUnit('rifleman', 0, 16.5 * TS, (28.5 + i) * TS));
    const jeep = addUnit('jeep', 0, 5.5 * TS, 30 * TS);
    groupMove([...rifles, jeep], 45, 30, false, true);
    const gap = () => rifles.reduce((s, u) => s + u.x, 0) / rifles.length - jeep.x;
    expect(gap()).toBeGreaterThan(10 * TS);
    run(6);
    expect(gap()).toBeLessThan(5 * TS); // caught up, to its place a couple of tiles behind (at the riflemen's pace it would still be 11 tiles back)
    run(6);
    expect(gap()).toBeGreaterThan(0); // and then stays with them rather than running ahead
  });

  it('marches in line: nobody runs ahead of or trails its place while on the way', () => {
    openField();
    const mix = ['rifleman', 'swordsman', 'tank', 'crossbowman', 'knight', 'heavy', 'gunner', 'medic'] as const;
    const us = mix.map((t, i) => addUnit(t, 0, (12 + (i % 3) + 0.5) * TS, (29 + Math.floor(i / 3) + 0.5) * TS));
    groupMove(us, 52, 31, false, true);
    const left = (u: Ent) => (u.order?.t === 'move' ? Math.hypot((u.order.gx + 0.5) * TS - u.x, (u.order.gy + 0.5) * TS - u.y) / TS : 0);
    run(6);
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      run(1);
      const l = us.map(left);
      sum += Math.max(...l) - Math.min(...l);
    }
    expect(sum / 12).toBeLessThan(2.5); // about 4.3 tiles before formation was made stricter
  });

  it('units whose spots are at the back let the front go first, then fall in behind', () => {
    openField();
    // Medics stand at the front of the way the group is going, swordsmen behind them
    const medics = [0, 1, 2].map((i) => addUnit('medic', 0, 20.5 * TS, (29.5 + i) * TS));
    const swords = [0, 1, 2].map((i) => addUnit('swordsman', 0, 18.5 * TS, (29.5 + i) * TS));
    const x0 = medics.map((u) => u.x);
    groupMove([...medics, ...swords], 45, 30, false, true);
    run(1);
    medics.forEach((u, i) => expect(u.x - x0[i]).toBeLessThan(TS)); // not off ahead: going back to their place, or waiting
    run(7);
    // under way, the swordsmen lead and the Medics follow
    expect(Math.min(...swords.map((u) => u.x))).toBeGreaterThan(Math.max(...medics.map((u) => u.x)));
    run(20);
    expect([...medics, ...swords].every((u) => !u.order)).toBe(true);
  });

  it('a unit waiting for the front never waits more than a few seconds', () => {
    openField();
    const medics = [0, 1, 2].map((i) => addUnit('medic', 0, 20.5 * TS, (29.5 + i) * TS));
    const swords = [0, 1, 2].map((i) => addUnit('swordsman', 0, 18.5 * TS, (29.5 + i) * TS));
    groupMove([...medics, ...swords], 45, 30, false, true);
    // the front line is held where it stands (as if hemmed in): it never gets past the Medics
    const hold = swords.map((u) => [u.x, u.y]);
    const x0 = medics.map((u) => u.x);
    // (the block first forms up, for at most a few seconds, then marches off)
    for (let i = 0; i < 9 / STEP; i++) { update(STEP); swords.forEach((u, k) => { u.x = hold[k][0]; u.y = hold[k][1]; }); }
    medics.forEach((u, i) => expect(u.x - x0[i]).toBeGreaterThan(2 * TS)); // set off anyway
  });

  it('a unit well out of its place hurries there at full speed, then keeps in step', () => {
    openField();
    const rifles = [0, 1, 2, 3].map((i) => addUnit('rifleman', 0, 16.5 * TS, (28.5 + i) * TS));
    const far = addUnit('rifleman', 0, 16.5 * TS, 40.5 * TS); // 10 tiles off to the side
    groupMove([...rifles, far], 45, 30, false, true);
    const y0 = far.y;
    run(3);
    expect(y0 - far.y).toBeGreaterThan(UNIT.rifleman.spd * 3 * TS * 0.8); // full speed, not the group's pace held back
    run(30);
    expect(far.order).toBeNull();
  });

  it('files over a narrow bridge in rank order, nobody sharing a place, and draws up again beyond', () => {
    openField();
    // a bridge two tiles wide and twelve long, water either side
    for (let y = 0; y < 96; y++) for (let x = 26; x < 38; x++) if (y < 31 || y > 32) G.terr[y * MW + x] = WATER;
    rebuildBlk();
    const types = ['swordsman', 'swordsman', 'knight', 'knight', 'rifleman', 'rifleman', 'crossbowman', 'crossbowman', 'medic', 'catapult', 'catapult', 'rifleman'] as const;
    const us = types.map((t, i) => addUnit(t, 0, (15 + (i % 4) + 0.5) * TS, (30 + Math.floor(i / 4) + 0.5) * TS));
    groupMove(us, 48, 32, false, true);
    const over = new Map<Ent, number>();
    let crowded = 0;
    for (let i = 0; i < 90 / STEP && us.some((u) => u.order); i++) {
      update(STEP);
      for (const u of us) if (!over.has(u) && u.x > 38 * TS) over.set(u, G.gameT);
      // on the bridge: two units pressed into the same place
      const on = us.filter((u) => u.x > 26 * TS && u.x < 38 * TS);
      for (const a of on) for (const b of on) if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < 0.4 * TS) crowded++;
    }
    expect(us.every((u) => !u.order)).toBe(true);
    expect(G.gameT).toBeLessThan(60);
    // the front line over first, the catapults last
    const when = (rank: number) => us.filter((u) => formRank(u) === rank).map((u) => over.get(u) as number);
    expect(Math.max(...when(0))).toBeLessThan(Math.min(...when(2)));
    expect(Math.max(...when(2))).toBeLessThan(Math.min(...when(3)));
    expect(crowded * STEP).toBeLessThan(3); // pair-seconds squeezed together on the bridge
    // and spread out again at the far side
    expect(new Set(us.map((u) => tileOf(u.y))).size).toBeGreaterThanOrEqual(3);
  });

  it('goes through a waygate rather than straight at the goal across the cliffs', () => {
    openField();
    // a cliff from top to bottom, no way round: only a waygate pair crosses it
    for (let y = 0; y < 96; y++) for (let x = 30; x < 34; x++) G.terr[y * MW + x] = ROCK;
    G.portals = [{ a: [22, 31], b: [60, 31] }];
    G.warp.fill(-1);
    G.warp[31 * MW + 22] = 31 * MW + 60;
    G.warp[31 * MW + 60] = 31 * MW + 22;
    rebuildBlk();
    const us = ['swordsman', 'swordsman', 'rifleman', 'rifleman', 'medic', 'crossbowman'].map((t, i) => addUnit(t as Parameters<typeof addUnit>[0], 0, (16 + (i % 3) + 0.5) * TS, (30 + Math.floor(i / 3) + 0.5) * TS));
    groupMove(us, 66, 31, false, true);
    // a dozen tiles' walk at the riflemen's pace: the 38 tiles between the gates don't count
    run(25);
    expect(us.every((u) => !u.order && u.x > 34 * TS)).toBe(true);
  });

  it('without it, the fast units go on ahead', () => {
    openField();
    const us = squad();
    groupMove(us, 45, 31);
    run(8);
    const jeeps = us.filter((u) => u.type === 'jeep'), rifles = us.filter((u) => u.type === 'rifleman');
    expect(Math.min(...jeeps.map((u) => u.x)) - Math.max(...rifles.map((u) => u.x))).toBeGreaterThan(3 * TS);
  });
  it('units hurry through the ranks to their place up front, before the block marches off', () => {
    openField();
    // (Alex, 2026-11-30: "units still don't hurry to formation position")
    const rifles: Ent[] = [];
    for (let i = 0; i < 12; i++) rifles.push(addUnit('rifleman', 0, (20.5 + (i % 4)) * TS, (29.5 + Math.floor(i / 4)) * TS));
    const brutes = [0, 1, 2, 3].map((i) => addUnit('minotaur', 0, 15.5 * TS, (28.5 + i * 1.2) * TS));
    groupMove([...rifles, ...brutes], 50, 30, false, true);
    run(6);
    // the Minotaurs started behind the riflemen and are now out in front of them all
    expect(Math.min(...brutes.map((u) => u.x))).toBeGreaterThan(Math.max(...rifles.map((u) => u.x)));
    // and the block has hardly moved off yet: it waited for them
    expect(Math.max(...rifles.map((u) => u.x))).toBeLessThan(30 * TS);
  });
});
