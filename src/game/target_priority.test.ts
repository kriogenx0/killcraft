import { beforeEach, describe, expect, it } from 'vitest';
import { G, hooks } from './state.ts';
import { MH, MW, TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { acquire, betterTarget } from './combat.ts';

/** Open ground `len` tiles wide and 3 deep. */
function openGround(len: number): [number, number] {
  for (let ty = 3; ty < MH - 3; ty++)
    for (let tx = 2; tx < MW - len - 2; tx++) {
      let ok = true;
      for (let y = ty - 2; y <= ty + 2 && ok; y++) for (let x = tx - 1; x <= tx + len + 1 && ok; x++) ok = !G.blk[y * MW + x];
      if (ok) return [tx, ty];
    }
  throw new Error('no open ground');
}
const px = (t: number): number => (t + 0.5) * TS;

describe('units pick armed enemies first', () => {
  beforeEach(() => {
    for (const a of ais) a.on = false;
    G.reveal = true;
    hooks.error = (e) => { throw e; };
    initWorld(1234);
    for (const e of G.ents) if (e.kind === 'unit') e.dead = true;
    G.ents = G.ents.filter((e) => !e.dead);
  });

  it('a Rifleman passes over a Worker right beside it for a Rifleman further off', () => {
    const [tx, ty] = openGround(8);
    const me = addUnit('rifleman', 0, px(tx), px(ty));
    addUnit('worker', 1, px(tx + 1), px(ty));
    const foe = addUnit('rifleman', 1, px(tx + 4), px(ty));
    expect(acquire(me, 5)).toBe(foe);
  });

  it('a firing tower comes before unarmed units and plain buildings', () => {
    const [tx, ty] = openGround(8);
    const me = addUnit('rifleman', 0, px(tx), px(ty));
    addUnit('worker', 1, px(tx + 1), px(ty));
    addUnit('spy', 1, px(tx + 1), px(ty + 1));
    const tower = addBuilding('tower', 1, tx + 4, ty, false);
    expect(acquire(me, 5)).toBe(tower);
  });

  it('Medics before other unarmed units, unarmed units before plain buildings', () => {
    const [tx, ty] = openGround(8);
    const me = addUnit('rifleman', 0, px(tx), px(ty));
    addBuilding('mill', 1, tx + 1, ty + 1, false);
    const worker = addUnit('worker', 1, px(tx + 3), px(ty));
    expect(acquire(me, 5)).toBe(worker);
    const medic = addUnit('medic', 1, px(tx + 4), px(ty));
    expect(acquire(me, 5)).toBe(medic);
  });

  it('a unit that found a Worker for itself turns on an armed enemy that shows up', () => {
    const [tx, ty] = openGround(8);
    const me = addUnit('rifleman', 0, px(tx), px(ty));
    const worker = addUnit('worker', 1, px(tx + 1), px(ty));
    const foe = addUnit('rifleman', 1, px(tx + 4), px(ty));
    expect(betterTarget(me, worker, 5)).toBe(foe);
    // but a target the player picked is kept
    expect(betterTarget(me, worker, 5, true)).toBeNull();
    // and an armed target isn't swapped for another
    expect(betterTarget(me, foe, 5)).toBeNull();
  });
});
