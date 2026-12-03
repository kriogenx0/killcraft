import { beforeEach, describe, expect, it } from 'vitest';
import { G, hooks, type Ent } from './state.ts';
import { MW, STEP, TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { orderFix } from './order.ts';
import { edgeDist } from './path.ts';
import { rebuildBlk } from './map.ts';

beforeEach(() => {
  for (const a of ais) a.on = false;
  G.reveal = true;
  G.demo = true;
  hooks.error = (e) => { throw e; };
  initWorld(1234);
});

describe('Workers building a site', () => {
  it('stand right up against it, spread round it', () => {
    for (const e of G.ents) if (e.wild) e.dead = true;
    G.ents = G.ents.filter((e) => !e.dead);
    // a clear patch of ground away from the bases
    const tx = 30, ty = 30;
    for (let y = tx - 6; y <= ty + 8; y++) for (let x = tx - 6; x <= tx + 8; x++) { const i = y * MW + x; G.blk[i] = 0; G.ore[i] = 0; }
    rebuildBlk();
    const site = addBuilding('barracks', 0, tx, ty, true) as Ent;
    const crew = [0, 1, 2, 3].map((i) => addUnit('worker', 0, (tx - 4 + i * 0.5) * TS, (ty - 3) * TS) as Ent);
    for (const w of crew) orderFix(w, site);
    for (let i = 0; i < 4 / STEP; i++) update(STEP);
    expect(site.done).toBe(false);
    for (const w of crew) {
      expect(w.order?.t).toBe('heal');
      expect(edgeDist(w, site)).toBeLessThan(12);
    }
    for (let i = 0; i < crew.length; i++) for (let j = i + 1; j < crew.length; j++)
      expect(Math.hypot(crew[i].x - crew[j].x, crew[i].y - crew[j].y)).toBeGreaterThan(11);
  });
});
