// Ice, Earth and Wind (Alex 2026-12-03: "more elemental types of attacks").
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld } from './world.ts';
import { addUnit } from './entity.ts';
import { applyElement, frozen } from './spells.ts';
import { ICE_LOCK, ICE_LOCK_REST } from '../data/spells.ts';
import { WEAPON } from '../data/weapon.ts';
import { UNIT } from '../data/unit.ts';

beforeEach(() => {
  G.reveal = true;
  G.demo = true;
  ais[0].on = ais[1].on = false;
  initWorld(1234);
  G.ents = [];
  G.projs = [];
});
afterEach(() => { ais[1].on = true; G.demo = false; G.reveal = false; });

const y = 30 * TS;

describe('elements', () => {
  it('ice chills a dry foe and freezes a soaked one solid, not again for a while', () => {
    const t = addUnit('rifleman', 1, 24 * TS, y);
    applyElement(t, 'ice', null);
    expect(frozen(t)).toBe(false);
    expect(t.slowT ?? 0).toBeGreaterThan(G.gameT);
    t.wetT = G.gameT + 5;
    applyElement(t, 'ice', null);
    expect(frozen(t)).toBe(true);
    G.gameT += ICE_LOCK + 0.1;
    t.wetT = G.gameT + 5;
    applyElement(t, 'ice', null);
    expect(frozen(t)).toBe(false); // resting
    G.gameT += ICE_LOCK_REST;
    t.wetT = G.gameT + 5;
    applyElement(t, 'ice', null);
    expect(frozen(t)).toBe(true);
  });

  it('earth staggers and dries; wind blows foot soldiers back further than tanks', () => {
    const src = addUnit('griffin', 0, 20 * TS, y), man = addUnit('rifleman', 1, 22 * TS, y), tank = addUnit('tank', 1, 26 * TS, y);
    man.wetT = G.gameT + 5;
    applyElement(man, 'earth', src);
    expect(man.wetT).toBe(0);
    expect(man.slowT ?? 0).toBeGreaterThan(G.gameT);
    const mx = man.x, tx = tank.x;
    applyElement(man, 'wind', src);
    applyElement(tank, 'wind', src);
    expect(man.x - mx).toBeGreaterThan(tank.x - tx);
    expect(tank.x).toBeGreaterThan(tx);
  });

  it('the Wizard, Titan, Cyclops, Griffin and Harpy carry the new elements', () => {
    expect(WEAPON[UNIT.archmage.weapon!].element).toBe('ice');
    expect(WEAPON[UNIT.giant.weapon!].element).toBe('earth');
    expect(WEAPON[UNIT.cyclops.weapon!].element).toBe('earth');
    expect(WEAPON[UNIT.griffin.weapon!].element).toBe('wind');
    expect(WEAPON[UNIT.harpy.weapon!].element).toBe('wind');
  });
});
