import { describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { MW, MH, TREE, WATER, SHALLOW, walkable } from './const.ts';
import { initWorld } from './world.ts';
import { mapLayout } from './map.ts';
import { GATE_TILE } from '../data/hell.ts';
import { MAPS, MAP_IDS, MAP_KINDS, mapGroups, mapPickOf, mapPlay, type MapKind } from '../data/setup.ts';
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
        // the middle, where the Gate of Hell and the middle ore field are, and every ore field, can be
        // walked to (some tile beside its rock); on the new sea maps some stand on islands, for boats
        if (!['strait', 'inland', 'swamp'].includes(map)) {
          expect(home[(GATE_TILE[1] + 1) * MW + GATE_TILE[0] + 1]).toBe(1);
          for (const [x, y] of ore) expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => home[(y + dy) * MW + x + dx])).toBe(true);
        }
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

  // Alex, 2026-11-30: "any map could be snow, desert, forest"
  for (const map of MAP_KINDS) for (const teams of [2, 4]) it(`${map}, ${teams} players, forest: thick woods, and every base still reaches the others`, () => {
    for (const seed of [11, 4242]) {
      initWorld(seed, teams, { map });
      const plain = G.terr.reduce((n, t) => n + (t === TREE ? 1 : 0), 0);
      initWorld(seed, teams, { map, forest: true });
      expect(G.forest).toBe(true);
      const trees = G.terr.reduce((n, t) => n + (t === TREE ? 1 : 0), 0);
      expect(trees).toBeGreaterThan(plain * 1.4);
      if (map === 'islands') continue;
      const { yards } = mapLayout();
      const home = reach(yards[0][0] + 4, yards[0][1] + 1);
      for (const [x, y] of yards) expect(home[(y + 1) * MW + x + 4]).toBe(1);
    }
  });

  it('shapes the land differently on each map, from the same map number', () => {
    const sig = (map: MapKind) => { initWorld(5, 2, { map }); return Array.from(G.terr).join(''); };
    const all = MAP_KINDS.map(sig);
    expect(new Set(all).size).toBe(MAP_KINDS.length);
    // the classic map is still the default
    initWorld(5, 2);
    expect(Array.from(G.terr).join('')).toBe(all[0]);
  });

  it('Random picks one of the named maps\' shapes and lands, with a new map number', () => {
    const r = mapPlay('random', null, 'map', () => 0.5);
    expect(MAP_KINDS).toContain(r.map);
    expect(r.seed).toBe(500000);
    expect(mapPlay('redgorge')).toEqual({ map: 'canyons', terrain: 'desert', seed: MAPS.redgorge.seed });
    // a typed map number makes a new layout of the named map
    expect(mapPlay('redgorge', 12).seed).toBe(12);
    // saved choices from before maps had names
    expect(mapPickOf('lake')).toBe('mirrorlake');
    expect(mapPickOf('random')).toBe('random');
    expect(mapPickOf('nowhere')).toBeNull();
  });

  // Alex, 2026-11-30: "Lets make an actual list of maps the user can select, each with names"
  for (const id of MAP_IDS) it(`${MAPS[id].name}: names a map that plays fair for 2 and 4 players`, () => {
    const m = MAPS[id];
    expect(new Set(MAP_IDS.map((i) => MAPS[i].name)).size).toBe(MAP_IDS.length);
    for (const teams of [2, 4]) {
      const { map, terrain, seed } = mapPlay(id);
      initWorld(seed, teams, { map, desert: terrain === 'desert', snow: terrain === 'snow' });
      expect(G.map).toBe(m.kind);
      expect(G.desert).toBe(terrain === 'desert');
      expect(G.snow).toBe(terrain === 'snow');
      const { yards } = mapLayout();
      const home = reach(yards[0][0] + 4, yards[0][1] + 1);
      for (const [x, y] of yards) {
        if (m.kind !== 'islands') expect(home[(y + 1) * MW + x + 4]).toBe(1);
        let near = 0;
        for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) if (G.terr[(y + dy) * MW + x + dx] === TREE) near++;
        expect(near).toBeGreaterThan(15);
      }
    }
  });

  // one match per map, each with its own time limit: the eight together took over three minutes
  // (the water maps are 144 tiles) and ran out of time when the whole suite was busy
  it.each(['canyons', 'lake', 'rivers', 'coast', 'islands', 'strait', 'inland', 'swamp'] as MapKind[])('the computer builds up and fights on the walled and watery maps: %s', (map) => {
    const r = playMatch({ seed: 3, teams: 2, maxSeconds: 420, level: 'hard', map, desert: map === 'lake' });
    expect(r.errors).toBe(0);
    expect(r.firstBlood).not.toBeNull();
  }, 150_000);

  it('groups the map picker by play style, not land (Alex, 2026-11-30): every map in exactly one group', () => {
    const groups = mapGroups(), all = groups.flatMap(([, ids]) => ids);
    expect(all.sort()).toEqual([...MAP_IDS].sort());
    expect(groups.map(([name]) => name)).not.toContain('Desert');
    for (const [, ids] of groups) expect(new Set(ids.map((id) => MAPS[id].kind)).size).toBeGreaterThan(0);
  });
});
