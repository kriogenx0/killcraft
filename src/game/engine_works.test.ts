// The Engine Works (Alex, 2026-12-01: "what does engine works actually do"): besides opening the
// Industrial age, it researches engines (machines move faster) and gunpowder (defenses hit harder).
import { reachAge } from './age.testkit.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { G, hooks } from './state.ts';
import { STEP } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { available, enqueue } from './production.ts';
import { speedOf, weaponFactor } from './upgrade.ts';
import { UNIT } from '../data/unit.ts';

vi.mock('../data/economy.ts', async (orig) => ({ ...(await orig<typeof import('../data/economy.ts')>()), LEADER_SPEED: 1, LEADER_PLANTS: 1 }));

const run = (seconds: number): void => { for (let i = 0; i < seconds / STEP; i++) update(STEP); };

describe('Engine Works research', () => {
  beforeEach(() => {
    for (const a of ais) a.on = false;
    G.reveal = true;
    G.demo = true;
    hooks.error = (e) => { throw e; };
    initWorld(1234);
  });

  it('researches engines and gunpowder there, one level per age', () => {
    expect(available(0, 'works')).toEqual([]);
    addBuilding('power', 0, 10, 50, false);
    addBuilding('works', 0, 13, 50, false);
    expect(available(0, 'works')).toEqual(['engine1', 'powder1']);
    Object.assign(G, { credits: [9000, 9000], wood: [9000, 9000], oil: [9000, 9000] });
    expect(enqueue(0, 'engine1')).toBe(true);
    expect(enqueue(0, 'powder1')).toBe(true);
    run(60);
    expect(G.upg[0].engine).toBe(1);
    expect(G.upg[0].powder).toBe(1);
    expect(available(0, 'works')).toEqual([]);
    // the next levels need only the age: the Engine Works isn't upgraded
    reachAge(0, 1);
    expect(available(0, 'works')).toEqual(['engine2', 'powder2']);
  });

  it('makes machines faster, not troops or creatures', () => {
    const tank = addUnit('tank', 0, 200, 200), rifle = addUnit('rifleman', 0, 220, 200);
    expect(speedOf(tank)).toBeCloseTo(UNIT.tank.spd);
    G.upg[0].engine = 2;
    expect(speedOf(tank)).toBeCloseTo(UNIT.tank.spd * 1.2);
    expect(speedOf(rifle)).toBeCloseTo(UNIT.rifleman.spd);
  });

  it("makes defenses hit harder, not units", () => {
    const tower = addBuilding('tower', 0, 20, 20, false), tank = addUnit('tank', 0, 200, 200);
    expect(weaponFactor(tower)).toBeCloseTo(1);
    G.upg[0].powder = 3;
    expect(weaponFactor(tower)).toBeCloseTo(1.3);
    expect(weaponFactor(tank)).toBeCloseTo(1);
  });

  it('stays on offer after the Industrial age, one at a time', () => {
    addBuilding('power', 0, 10, 50, false);
    addBuilding('derrick', 0, 13, 50, false);
    reachAge(0, 1);
    expect(available(0, 'structure')).toContain('works');
    addBuilding('works', 0, 16, 50, false);
    expect(available(0, 'structure')).not.toContain('works');
  });
});
