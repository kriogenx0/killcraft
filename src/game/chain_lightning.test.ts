// The Chain Lightning spell (Storm Lore at the Arcane Temple): a Storm Caller saves its mana for it and
// hurls it into a packed crowd, where it leaps from foe to foe, weaker each jump.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld } from './world.ts';
import { addUnit } from './entity.ts';
import { cast, chainReach, knowsSpell, updCaster } from './spells.ts';
import { SPELL } from '../data/spells.ts';
import { WEAPON } from '../data/weapon.ts';
import { UNIT } from '../data/unit.ts';

beforeEach(() => {
  G.reveal = true;
  G.demo = true;
  ais[0].on = ais[1].on = false;
  initWorld(1234);
  G.ents = [];
  G.projs = [];
  G.spells = [['chain'], ['chain']];
});

afterEach(() => {
  ais[1].on = true;
  G.demo = false;
  G.reveal = false;
});

const y = 30 * TS;
/** a knot of enemy soldiers, a tile apart */
const crowd = (n: number, x = 24) => Array.from({ length: n }, (_, i) => addUnit('swordsman', 1, (x + (i % 3)) * TS, y + Math.floor(i / 3) * TS));
/** step a caster's casting clock (it looks every 0.4s) */
const think = (u: ReturnType<typeof addUnit>, secs: number) => { for (let i = 0; i < secs * 30; i++) { G.gameT += 1 / 30; updCaster(u, 1 / 30); } };

describe('Chain Lightning', () => {
  it('needs Storm Lore researched', () => {
    G.spells = [[], []];
    expect(knowsSpell(0, 'chain')).toBe(false);
    const sc = addUnit('stormcaller', 0, 20 * TS, y);
    sc.mana = UNIT.stormcaller.mana!;
    const foes = crowd(5);
    think(sc, 1);
    expect(foes.every((f) => f.hp === f.maxhp)).toBe(true);
  });

  it('leaps through a packed crowd, each jump weaker than the last', () => {
    const sc = addUnit('stormcaller', 0, 20 * TS, y);
    sc.mana = UNIT.stormcaller.mana!;
    const foes = crowd(8);
    cast(sc, 'chain', foes[0]);
    const hurt = foes.filter((f) => f.hp < f.maxhp);
    expect(hurt.length).toBe(1 + WEAPON.chainspell.chain!); // the first and five leaps
    expect(foes[0].maxhp - foes[0].hp).toBeGreaterThan(Math.max(...hurt.slice(1).map((f) => f.maxhp - f.hp)));
    expect(sc.mana).toBe(UNIT.stormcaller.mana! - SPELL.chain.mana);
  });

  it('a Storm Caller saves it for a crowd, and casts it on one by itself', () => {
    const sc = addUnit('stormcaller', 0, 20 * TS, y);
    sc.mana = SPELL.chain.mana + 5; // too little to Slow as well and still keep the bolt
    const lone = addUnit('swordsman', 1, 24 * TS, y + 4 * TS), pair = addUnit('swordsman', 1, 25 * TS, y + 4 * TS);
    think(sc, 1);
    expect(lone.hp).toBe(lone.maxhp); // two foes aren't worth it
    expect(pair.hp).toBe(pair.maxhp);
    expect(sc.mana).toBeGreaterThanOrEqual(SPELL.chain.mana);
    const foes = crowd(4);
    expect(chainReach(sc, foes[0])).toBeGreaterThanOrEqual(4);
    think(sc, 1);
    expect(foes.filter((f) => f.hp < f.maxhp).length).toBeGreaterThanOrEqual(4);
  });
});
