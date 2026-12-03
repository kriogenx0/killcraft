// Advanced spells (Shield, Freeze) wait on research at the Arcane Temple (Alex 2026-12-01).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { dealDamage } from './combat.ts';
import { applyElement, burning, knowsSpell, shielded } from './spells.ts';
import { available, enqueue, lockedResearch } from './production.ts';
import { reachAge } from './age.testkit.ts';
import { ADVANCED_SPELLS, TECH } from '../data/era.ts';
import { UNIT } from '../data/unit.ts';

beforeEach(() => {
  G.reveal = true;
  G.demo = true;
  ais[0].on = ais[1].on = false;
  initWorld(1234);
  G.ents = [];
  G.projs = [];
});

afterEach(() => {
  ais[1].on = true;
  G.demo = false;
  G.reveal = false;
});

const y = 30 * TS;
const run = (secs: number) => { for (let i = 0; i < secs * 30; i++) update(1 / 30); };

describe('advanced spells need research', () => {
  it('Shield and Freeze are advanced; Bloodlust, Slow and Douse are always known', () => {
    expect(ADVANCED_SPELLS.sort()).toEqual(['chain', 'freeze', 'shield']);
    for (const s of ['bloodlust', 'slow', 'douse'] as const) expect(knowsSpell(0, s)).toBe(true);
    expect(knowsSpell(0, 'shield')).toBe(false);
    expect(knowsSpell(0, 'freeze')).toBe(false);
  });

  it('an untrained Wizard casts no Shield or Freeze; a Queen still Douses', () => {
    const tide = addUnit('tidecaller', 0, 20 * TS, y), arch = addUnit('archmage', 0, 20 * TS, y + TS), hit = addUnit('rifleman', 0, 21 * TS, y);
    const tank = addUnit('heavy', 1, 24 * TS, y);
    tide.mana = UNIT.tidecaller.mana!;
    arch.mana = UNIT.archmage.mana!;
    applyElement(hit, 'fire', null);
    dealDamage(hit, 5, null);
    run(1);
    expect(burning(hit)).toBe(false); // doused
    expect(shielded(hit)).toBe(false);
    expect(arch.spellCd?.freeze).toBeUndefined();
    // once learned, the Wizard shields the friend under fire
    G.spells[0] = ['shield'];
    dealDamage(hit, 5, null);
    run(1);
    expect(shielded(hit)).toBe(true);
    expect(arch.spellCd?.freeze).toBeUndefined();
    void tank;
  });

  it('the Arcane Temple researches Shield; Freeze waits on the Industrial age and the Temple upgraded', () => {
    addBuilding('power', 0, 10, 50, false);
    addBuilding('barracks', 0, 13, 50, false);
    expect(available(0, 'arcane')).toEqual([]);
    addBuilding('magetower', 0, 16, 50, false);
    Object.assign(G, { credits: [9000, 9000], wood: [9000, 9000] });
    expect(available(0, 'arcane')).toEqual(['shield']);
    expect(enqueue(0, 'shield')).toBe(true);
    run(TECH.shield.t * 1.5);
    expect(knowsSpell(0, 'shield')).toBe(true);
    expect(knowsSpell(1, 'shield')).toBe(false);
    expect(available(0, 'arcane')).toEqual([]);
    // Industrial, but the Temple is still Medieval: Freeze shows greyed
    G.era[0] = 1;
    expect(available(0, 'arcane')).toEqual([]);
    expect(lockedResearch(0)).toContain('freeze');
    expect(lockedResearch(0)).toContain('chain');
    reachAge(0, 1);
    expect(available(0, 'arcane')).toEqual(['freeze', 'chain']);
    expect(enqueue(0, 'freeze')).toBe(true);
    run(TECH.freeze.t * 1.5);
    expect(knowsSpell(0, 'freeze')).toBe(true);
  });
});
