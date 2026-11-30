import { describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { MW, MH, TREE, WATER, SHALLOW, walkable } from './const.ts';
import { initWorld } from './world.ts';
import { mapLayout } from './map.ts';
import { GATE_TILE } from '../data/hell.ts';
import { MAP_KINDS, mapOf, type MapKind } from '../data/setup.ts';
import { playMatch } from '../sim/match.ts';

/** Tiles reachable on foot from a tile (4-way, terrain and buildings). */
function reach(x0: number, y0: number): Uint8Array {
  const seen = new Uint8Array(MW * MH), q = [y0 * MW + x0];
  seen[q[0]] = 1;
  while (q.length) {
    const i = q.pop() as number, x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, ni = ny * MW + nx;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || seen[ni] || !walkable(G.terr[ni])) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  return seen;
}

describe('maps (Alex, 2026-11-30: "More maps. Add desert terrain option")', () => {
  for (const map of MAP_KINDS) for (const teams of [2, 4]) for (const desert of [false, true]) {
    it(`${map}, ${teams} players${desert ? ', desert' : ''}: every base reaches the others, the middle and its wood`, () => {
      for (const seed of [11, 4242, 90001]) {
        initWorld(seed, teams, { map, desert });
        expect(G.map).toBe(map);
        expect(G.desert).toBe(desert);
        const { yards, ore } = mapLayout();
        const home = reach(yards[0][0] + 4, yards[0][1] + 1);
        // Islands (ships thread): every base on its own island, so nobody walks to anyone
        if (map === 'islands') {
          for (const [x, y] of yards.slice(1)) expect(home[(y + 1) * MW + x + 4]).toBe(0);
          for (const [x, y] of yards) {
            let near = 0;
            for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) if (G.terr[(y + dy) * MW + x + dx] === TREE) near++;
            expect(near).toBeGreaterThan(15);
          }
          continue;
        }
        for (const [x, y] of yards) expect(home[(y + 1) * MW + x + 4]).toBe(1);
        // the middle, where the Gate of Hell and the middle ore field are
        expect(home[(GATE_TILE[1] + 1) * MW + GATE_TILE[0] + 1]).toBe(1);
        // every ore field can be walked to (some tile beside its rock)
        for (const [x, y] of ore) expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => home[(y + dy) * MW + x + dx])).toBe(true);
        // wood near every base, and plenty over the map
        let trees = 0;
        for (let i = 0; i < MW * MH; i++) if (G.terr[i] === TREE) trees++;
        expect(trees).toBeGreaterThan(450);
        for (const [x, y] of yards) {
          let near = 0;
          for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) if (G.terr[(y + dy) * MW + x + dx] === TREE) near++;
          expect(near).toBeGreaterThan(15);
        }
      }
    });
  }

  it('a desert has oases even on the open plains', () => {
    initWorld(7, 2, { map: 'plains', desert: true });
    let wet = 0;
    for (let i = 0; i < MW * MH; i++) if (G.terr[i] === WATER || G.terr[i] === SHALLOW) wet++;
    expect(wet).toBeGreaterThan(20);
    initWorld(7, 2, { map: 'plains' });
    wet = 0;
    for (let i = 0; i < MW * MH; i++) if (G.terr[i] === WATER || G.terr[i] === SHALLOW) wet++;
    expect(wet).toBe(0);
  });

  it('shapes the land differently on each map, from the same map number', () => {
    const sig = (map: MapKind) => { initWorld(5, 2, { map }); return Array.from(G.terr).join(''); };
    const all = MAP_KINDS.map(sig);
    expect(new Set(all).size).toBe(MAP_KINDS.length);
    // the classic map is still the default
    initWorld(5, 2);
    expect(Array.from(G.terr).join('')).toBe(all[0]);
  });

  it('Random picks one of the maps', () => {
    expect(MAP_KINDS).toContain(mapOf('random'));
    expect(mapOf('lake')).toBe('lake');
  });

  it('the computer builds up and fights on the walled and watery maps', () => {
    for (const map of ['canyons', 'lake', 'rivers', 'coast', 'islands'] as MapKind[]) {
      const r = playMatch({ seed: 3, teams: 2, maxSeconds: 420, level: 'hard', map, desert: map === 'lake' });
      expect(r.errors).toBe(0);
      expect(r.firstBlood).not.toBeNull();
    }
  }, 240_000);
});
