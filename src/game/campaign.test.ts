// Campaign missions can hold every side in an age (Alex, 2026-11-27: the first missions are played
// without upgrading to the Industrial age). With G.maxEra 0 nobody is offered the Engine Works or the
// Industrial Age research, and the computer doesn't save up for them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { G, hooks } from './state.ts';
import { MW, MH, STEP, TREE, TS, walkable } from './const.ts';
import { mapLayout } from './map.ts';
import { ais, campAlarm, setAiLevel } from './ai.ts';
import { initWorld, update } from './world.ts';
import { SHALLOW, WATER } from './const.ts';
import { updLeader } from './bounty.ts';
import { addUnit, kill } from './entity.ts';
import { dealDamage } from './combat.ts';
import { addBuilding } from './entity.ts';
import { available } from './production.ts';
import { existsSync, readFileSync } from 'node:fs';
import type { LockedMap } from './map_lock.ts';
import { matchOf } from '../data/setup.ts';
import { CAMPAIGN_DONE, MISSIONS, SCHEDULED, campaignDone, UNLOCKS, bannedIn, missionLayout, missionWorld, unlocked } from '../data/campaign.ts';
import { START_YARDS } from '../data/map.ts';
import { BUILDING } from '../data/building.ts';
import { UNIT } from '../data/unit.ts';
import { TECH } from '../data/era.ts';
import { layoutFor } from '../data/map.ts';
import { hatchable } from './mystery.ts';
import { mulberry32 } from '../util/math.ts';

afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(G, { demo: false, headless: false, viewer: 0, human: [true, false] });
  initWorld(1);
  ais[0].on = false;
  ais[1].on = true;
});

describe('campaign age limit', () => {
  it('offers no Engine Works and no Industrial Age research in a Medieval-only game', () => {
    initWorld(1101, 2, { maxEra: 0, share: 2 });
    const [x, y] = layoutFor(2).yards[0];
    addBuilding('derrick', 0, x + 6, y + 6, false);
    expect(available(0, 'structure')).not.toContain('works');
    // even with an Engine Works standing (placed by hand), the Town Hall can't research the age
    addBuilding('works', 0, x + 6, y - 5, false);
    expect(available(0, 'tech')).not.toContain('age1');
  });

  it('offers both without a limit', () => {
    initWorld(1101, 2, { share: 2 });
    const [x, y] = layoutFor(2).yards[0];
    addBuilding('derrick', 0, x + 6, y + 6, false);
    expect(available(0, 'structure')).toContain('works');
    addBuilding('works', 0, x + 6, y - 5, false);
    expect(available(0, 'tech')).toContain('age1');
  });

  it('an Easy computer stays Medieval and keeps building', () => {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(7));
    const errors: unknown[] = [];
    hooks.error = (e) => errors.push(e);
    G.headless = true;
    initWorld(1101, 2, { maxEra: 0, share: 2 });
    Object.assign(G, { demo: false, viewer: 0, human: [true, false], reveal: false });
    ais[0].on = false;
    ais[1].on = true;
    setAiLevel('easy', 1);
    for (let i = 0; i < 600 / STEP && !G.over; i++) update(STEP);
    expect(errors).toEqual([]);
    expect(G.era[1]).toBe(0);
    expect(G.ents.some((e) => !e.dead && e.team === 1 && e.type === 'works')).toBe(false);
    expect(G.ents.some((e) => !e.dead && e.team === 1 && e.type === 'barracks' && e.done)).toBe(true);
  }, 30_000);
});

describe('campaign bans', () => {
  for (const i of [0, 2, 3])
    it(`mission ${i + 1}: an Easy computer gets a Barracks up with only what's unlocked`, () => {
      const m = MISSIONS[i];
      vi.spyOn(Math, 'random').mockImplementation(mulberry32(5 + i));
      hooks.error = (e) => { throw e; };
      G.headless = true;
      initWorld(m.setup.seed ?? 1, 2, { maxEra: m.maxEra, ban: bannedIn(m), share: 2 });
      Object.assign(G, { demo: false, viewer: 0, human: [true, false], reveal: false });
      ais[0].on = false;
      ais[1].on = true;
      setAiLevel('easy', 1);
      for (let k = 0; k < 480 / STEP && !G.over; k++) update(STEP);
      const own = G.ents.filter((e) => !e.dead && e.team === 1);
      expect(own.some((e) => e.type === 'barracks' && e.done)).toBe(true);
      expect(own.filter((e) => bannedIn(m).includes(e.type)).map((e) => e.type)).toEqual([]);
    }, 30_000);

  it('the first missions offer no Arcane Temple, spellcasters or Oil Well, and the computer builds without them', () => {
    const m = MISSIONS[1];
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(9));
    hooks.error = (e) => { throw e; };
    G.headless = true;
    initWorld(2202, 2, { maxEra: m.maxEra, ban: bannedIn(m), share: 2 });
    Object.assign(G, { demo: false, viewer: 0, human: [true, false], reveal: false });
    ais[0].on = false;
    ais[1].on = true;
    setAiLevel('easy', 1);
    for (let i = 0; i < 720 / STEP && !G.over; i++) update(STEP);
    const own = G.ents.filter((e) => !e.dead && e.team === 1);
    expect(own.some((e) => e.type === 'magetower' || e.type === 'derrick' || e.type === 'mage' || e.type === 'tidecaller')).toBe(false);
    expect(own.some((e) => e.type === 'barracks' && e.done)).toBe(true);
    expect(available(1, 'structure')).not.toContain('derrick');
    expect(available(1, 'structure')).not.toContain('magetower');
    expect(available(1, 'infantry').some((t) => t === 'mage' || t === 'tidecaller')).toBe(false);
    expect(MISSIONS.slice(0, 3).every((x) => bannedIn(x).includes('derrick') && bannedIn(x).includes('mage') && bannedIn(x).includes('magetower'))).toBe(true);
  }, 30_000);
});

describe('campaign maps', () => {
  it('have no creature lairs and no Gate of Hell (Alex), and the middle ore field is back', () => {
    initWorld(1101, 2, { wild: false });
    expect(G.hell.gate).toBe(false);
    expect(G.ents.filter((e) => !!e.wild || !!e.demon)).toEqual([]);
    expect(hatchable(0, 2).some((t) => UNIT[t].beast)).toBe(false);
    initWorld(1101, 2);
    expect(G.hell.gate).toBe(true);
    expect(G.ents.some((e) => !!e.wild)).toBe(true);
  });
});

describe('mission 1', () => {
  it('puts the enemies in 7 patches, none near the start (Alex)', () => {
    const m = MISSIONS[0];
    initWorld(m.setup.seed ?? 1, 2, { ...missionWorld(m), locked: JSON.parse(readFileSync(`public/campaign/${m.id}.json`, 'utf8')) as LockedMap });
    const mine = G.ents.filter((e) => e.team === 0 && e.kind === 'unit'), foes = G.ents.filter((e) => e.team === 1 && e.kind === 'unit');
    for (const f of foes) expect(Math.min(...mine.map((u) => Math.hypot(u.x - f.x, u.y - f.y) / TS))).toBeGreaterThan(12);
    // patches: enemies within 4 tiles of each other belong together
    const group = foes.map((_, i) => i);
    const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
    foes.forEach((a, i) => foes.forEach((b, j) => { if (Math.hypot(a.x - b.x, a.y - b.y) < 4 * TS) group[root(i)] = root(j); }));
    expect(new Set(foes.map((_, i) => root(i))).size).toBe(7);
  });

  it('is a small island with few resources and no enemy town, only scattered soldiers (Alex)', () => {
    const m = MISSIONS[0];
    initWorld(m.setup.seed ?? 1, 2, missionWorld(m));
    expect(G.small).toBe(52);
    // no buildings for the player either: just some beginning units (Alex)
    expect(G.ents.filter((e) => e.team === 0 && e.kind === 'bld')).toEqual([]);
    expect(G.ents.filter((e) => e.team === 0 && e.kind === 'unit').map((e) => e.type).sort()).toEqual([...m.army!].sort());
    expect(G.ents.filter((e) => e.team === 1 && e.kind === 'bld')).toEqual([]);
    const foes = G.ents.filter((e) => e.team === 1 && e.kind === 'unit');
    expect(foes.length).toBe(m.scatter!.length);
    // the outside of the grid is sea
    expect(G.terr[2 * 96 + 2]).toBe(WATER);
    expect(G.terr[93 * 96 + 50]).toBe(WATER);
    // no more than three ore rocks
    expect(G.ents.filter((e) => e.type === 'source').length).toBeLessThanOrEqual(3);
    // wipe them out and the mission is won
    G.headless = true;
    for (const f of foes) { f.hp = 0; kill(f); }
    for (let k = 0; k < 10 / STEP && !G.over; k++) update(STEP);
    expect(G.over).toBe(true);
    expect(G.winner).toBe(0);
  });
});

describe('Aether and creatures', () => {
  it('stay out of the campaign until mission 9 (Alex)', () => {
    MISSIONS.forEach((m, i) => expect(!!m.wild, m.id).toBe(i >= 12));
    for (const m of MISSIONS.slice(0, 8)) for (const t of bannedIn(m).length ? ['shrine', 'wraith', 'giant', 'mystery', 'waygate'] : []) expect(bannedIn(m), `${m.id} ${t}`).toContain(t);
    // each mission as the game starts it
    MISSIONS.forEach((m, i) => {
      initWorld(m.setup.seed ?? 1, 2, missionWorld(m));
      expect(G.hell.gate, m.id).toBe(false);
      expect(G.ents.some((e) => e.type === 'aether'), m.id).toBe(i >= 12);
      expect(G.ents.some((e) => !!e.wild), m.id).toBe(i >= 12 || !!m.guards);
    });
    initWorld(2202, 2, { wild: false, gate: false, aether: false });
    expect(G.ents.filter((e) => e.type === 'aether' || !!e.wild)).toEqual([]);
    initWorld(2202, 2, { wild: true, gate: false, aether: true });
    expect(G.ents.some((e) => e.type === 'aether')).toBe(true);
    expect(G.ents.some((e) => !!e.wild)).toBe(true);
    expect(G.hell.gate).toBe(false);
  });
});

describe('mission 2', () => {
  it('is half the full map\'s area, with sea round it (Alex)', () => {
    const m = MISSIONS[1];
    expect(m.small! * m.small!).toBeCloseTo((96 * 96) / 2, -3);
    initWorld(m.setup.seed ?? 1, 2, missionWorld(m));
    const land = Array.from(G.terr).filter((t) => t !== WATER && t !== SHALLOW).length;
    expect(land).toBeLessThan(96 * 96 * 0.6);
    expect(land).toBeGreaterThan(96 * 96 * 0.35);
    expect(G.ents.filter((e) => e.type === 'yard').length).toBe(1);
  });
});

describe('no leader in the campaign', () => {
  it('nobody gets a bounty or a leader handicap (Alex)', () => {
    initWorld(2202, 2, missionWorld(MISSIONS[1]));
    G.mission = MISSIONS[1].id;
    // one side far ahead: a big army
    for (let k = 0; k < 30; k++) addUnit('knight', 0, 40 * 32, 40 * 32);
    updLeader();
    expect(G.leader).toBe(-1);
    G.mission = null;
    updLeader();
    expect(G.leader).toBe(0);
  });
});

describe('locked campaign maps', () => {
  it('every mission has a saved map, and plays exactly that map whatever seed the generator gets (Alex: always the same)', () => {
    for (const m of MISSIONS) {
      const file = new URL(`../../public/campaign/${m.id}.json`, import.meta.url);
      expect(existsSync(file), m.id).toBe(true);
      const locked = JSON.parse(readFileSync(file, 'utf8')) as LockedMap;
      const { teams, ally, absent } = matchOf(m.setup, false);
      const play = (seed: number) => {
        initWorld(seed, teams, { ally, absent, units: ['worker', 'worker'], ...missionWorld(m), locked });
        return { terr: Array.from(G.terr), elev: Array.from(G.elev), ore: Array.from(G.ore), things: G.ents.filter((e) => e.kind === 'source' || !!e.wild || (e.kind === 'unit' && e.team > 0 && !!m.scatter)).map((e) => `${e.type}@${Math.round(e.x)},${Math.round(e.y)}`).sort() };
      };
      const a = play(m.setup.seed ?? 1), b = play(12345);
      expect(b.terr, m.id).toEqual(a.terr);
      expect(b.elev, m.id).toEqual(a.elev);
      expect(b.ore, m.id).toEqual(a.ore);
      expect(b.things, m.id).toEqual(a.things);
      expect(a.things.length, m.id).toBe(locked.things.length);
      expect(G.seed, m.id).toBe(locked.seed);
    }
  }, 60_000);
});

describe('mission layouts', () => {
  it('put the Town Halls at spots of their own, the same every time (Alex)', () => {
    for (const m of MISSIONS) {
      const a = missionLayout(m), b = missionLayout(m);
      expect(b, m.id).toEqual(a);
      expect(a.yards.map(String), m.id).not.toEqual(START_YARDS.slice(0, a.yards.length).map(String));
    }
    // islands: each base on its own side of the sound
    const isl = missionLayout(MISSIONS.find((m) => m.islands)!);
    expect(isl.yards[0][1] - isl.yards[0][0]).toBeGreaterThan(14);
    expect(isl.yards[1][0] - isl.yards[1][1]).toBeGreaterThan(14);
    // one oil patch on Black Gold, halfway between the two Town Halls (Alex: the two teams fight over it)
    const bg = missionLayout(MISSIONS.find((m) => m.oneOil)!);
    expect(bg.oil.length).toBe(1);
    const [d0, d1] = bg.yards.map(([x, y]) => Math.hypot(x + 1 - bg.oil[0][0], y + 1 - bg.oil[0][1]));
    expect(Math.abs(d0 - d1)).toBeLessThan(2);
    expect(bg.ore.every(([x, y]) => Math.hypot(x - bg.oil[0][0], y - bg.oil[0][1]) >= 6)).toBe(true);
  });
});

describe('early raids (Alex: missions 3, 4, 5 and 7)', () => {
  it('missions 3, 4, 5 and 7 give the enemy raiders and raid early; the others do not', () => {
    MISSIONS.forEach((m, i) => expect(!!m.raids, m.id).toBe([2, 3, 4, 7, 8].includes(i)));
    const m = MISSIONS[4];
    G.headless = true;
    initWorld(m.setup.seed ?? 1, 2, { units: ['worker', 'worker'], ...missionWorld(m) });
    expect(G.raids).toBe(true);
    expect(G.ents.filter((e) => !e.dead && e.team === 1 && e.type === 'balloon').length).toBe(2);
    expect(G.ents.some((e) => !e.dead && e.team === 0 && e.type === 'balloon')).toBe(false);
  });
});

describe('Winter Friends (Alex: too difficult)', () => {
  it('gives the player a starting guard and holds the computers\' main attacks for 15 minutes', () => {
    const m = MISSIONS[2];
    G.headless = true;
    initWorld(m.setup.seed ?? 1, 4, { units: ['worker', 'worker'], ally: [0, 1, 0, 1], ...missionWorld(m) });
    expect(G.calm).toBe(900);
    expect(G.ents.filter((e) => e.team === 0 && e.kind === 'unit' && e.type !== 'worker').map((e) => e.type).sort()).toEqual([...m.guard!].sort());
    expect(G.ents.some((e) => e.team === 1 && e.type === 'crossbowman')).toBe(false);
  });
});

describe('mission 2 (Alex: no ally, sparse enemies without a base)', () => {
  it('gives the player a town and a starting guard; the enemy is only scattered soldiers', () => {
    const m = MISSIONS[1];
    initWorld(m.setup.seed ?? 1, 2, { units: ['worker', 'worker'], ...missionWorld(m) });
    expect(G.teams).toBe(2);
    expect(G.ents.filter((e) => e.team === 0 && e.kind === 'unit' && e.type !== 'worker').length).toBe(3);
    expect(G.ents.filter((e) => e.team === 0 && e.type === 'yard').length).toBe(1);
    expect(G.ents.filter((e) => e.team === 1 && e.kind === 'bld')).toEqual([]);
    expect(G.ents.filter((e) => e.team === 1 && e.kind === 'unit').length).toBe(m.scatter!.length);
  });
});

describe('mission 6 camps (Alex: too easy)', () => {
  it('keeps every enemy camp well away from the player start (Alex: too close)', () => {
    for (const m of MISSIONS.filter((x) => x.army && x.scatter && x.patches)) {
      initWorld(m.setup.seed ?? 1, 2, { ...missionWorld(m), locked: JSON.parse(readFileSync(`public/campaign/${m.id}.json`, 'utf8')) as LockedMap });
      const mine = G.ents.filter((e) => e.team === 0 && e.kind === 'unit'), foes = G.ents.filter((e) => e.team === 1 && e.kind === 'unit');
      expect(foes.length, m.id).toBe(m.scatter!.length);
      for (const f of foes) expect(Math.min(...mine.map((u) => Math.hypot(u.x - f.x, u.y - f.y) / TS)), m.id).toBeGreaterThan(m.camps ?? 12);
    }
  });

  it('camps near a fight march on the player; far ones stay put', () => {
    const m = MISSIONS.find((x) => x.camps)!;
    G.headless = true;
    initWorld(m.setup.seed ?? 1, 2, { ...missionWorld(m) });
    expect(G.camps).toBeGreaterThan(0);
    const me = G.ents.find((e) => !e.dead && e.team === 0 && e.kind === 'unit')!;
    const foes = G.ents.filter((e) => !e.dead && e.team === 1 && e.kind === 'unit');
    const near = (e: { x: number; y: number }) => Math.hypot(e.x - me.x, e.y - me.y) < G.camps * TS;
    expect(foes.some((e) => !near(e))).toBe(true);
    // move one enemy close by: it (and only those in earshot) come
    foes[0].x = me.x + 5 * TS; foes[0].y = me.y;
    G.gameT = 0;
    campAlarm();
    expect(foes[0].order).toBeFalsy();
    G.gameT = 60;
    campAlarm();
    expect(foes[0].order).toBeTruthy();
    expect(foes.filter((e) => !near(e)).every((e) => !e.order)).toBe(true);
  });
});

describe('The Last Grove (Alex: scarce wood, a small patch in the centre)', () => {
  it('has trees only in one small grove in the middle', () => {
    const m = MISSIONS.find((x) => x.oneWood)!;
    expect(MISSIONS.indexOf(m)).toBe(7);
    G.headless = true;
    initWorld(m.setup.seed ?? 1, 2, { ...missionWorld(m), locked: JSON.parse(readFileSync(`public/campaign/${m.id}.json`, 'utf8')) as LockedMap });
    const [[cx, cy]] = G.layout!.forests, trees: number[] = [];
    G.terr.forEach((v, i) => { if (v === TREE) trees.push(i); });
    expect(trees.length).toBeGreaterThan(5);
    expect(trees.length).toBeLessThan(40);
    for (const i of trees) expect(Math.hypot((i % MW) - cx, Math.floor(i / MW) - cy)).toBeLessThanOrEqual(3.5);
    // creatures stand guard around it (Alex), and can't be captured: they die instead of kneeling
    const guards = G.ents.filter((e) => !e.dead && !!e.wild);
    expect(guards.map((e) => e.type).sort()).toEqual([...m.guards!].sort());
    for (const g of guards) expect(Math.hypot(g.x / TS - cx, g.y / TS - cy)).toBeLessThan(10);
    expect(guards.every((g) => g.wild?.guard)).toBe(true);
    const g = guards[0];
    dealDamage(g, g.maxhp, null);
    expect(g.dead).toBe(true);
    expect(G.respawns).toEqual([]);
  });
});

describe('Black Gold goals', () => {
  it('is not won until an Oil Well stands and the Town Hall is Industrial, even with the enemy destroyed (Alex)', () => {
    const m = MISSIONS.find((x) => x.goals?.includes('derrick'))!;
    G.headless = true;
    initWorld(m.setup.seed ?? 1, 2, { units: ['worker', 'worker'], ...missionWorld(m) });
    for (const e of G.ents.filter((x) => x.team === 1)) { e.hp = 0; kill(e); }
    for (let k = 0; k < 15 / STEP && !G.over; k++) update(STEP);
    expect(G.over).toBe(false);
    const [ox, oy] = G.layout!.oil[0];
    addBuilding('derrick', 0, ox - 1, oy - 1, false);
    for (let k = 0; k < 5 / STEP && !G.over; k++) update(STEP);
    expect(G.goalsDone).toContain('derrick');
    expect(G.over).toBe(false);
    G.era[0] = 1;
    for (let k = 0; k < 5 / STEP && !G.over; k++) update(STEP);
    expect(G.goalsDone).toContain('industrial');
    expect(G.over).toBe(true);
    expect(G.winner).toBe(0);
  });
});

describe('campaign progress', () => {
  it('has only rain for weather until mission 8, and none on a snow map (Alex)', () => {
    MISSIONS.forEach((m, i) => expect(m.setup.weather, m.id).toBe(i >= 12 ? 'storms' : m.snow ? 'off' : 'rain'));
  });

  it('every mission uses the Regrow fog of war (Alex)', () => {
    expect(MISSIONS.every((m) => m.setup.fog === 'regrow')).toBe(true);
  });

  it('is finished once every mission is won (Alex: a congratulations)', () => {
    expect(campaignDone(new Set(MISSIONS.slice(0, -1).map((m) => m.id)))).toBe(false);
    expect(campaignDone(new Set(MISSIONS.map((m) => m.id)))).toBe(true);
    expect(CAMPAIGN_DONE).toContain(`${MISSIONS.length} missions`);
  });

  it('opens a mission once every mission before it is won', () => {
    expect(unlocked(0, new Set())).toBe(true);
    expect(unlocked(1, new Set())).toBe(false);
    expect(unlocked(2, new Set([MISSIONS[0].id, MISSIONS[1].id]))).toBe(true);
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(MISSIONS.length);
  });

  it('opens the Industrial age on mission 4 and the Modern age on mission 10 (Alex)', () => {
    expect(MISSIONS.map((m) => m.maxEra)).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
  });

  it('unlocks every building, unit and research exactly once, never before its age (Alex: each level unlocks more)', () => {
    const all = UNLOCKS.flat();
    expect([...all].sort()).toEqual([...SCHEDULED].sort());
    UNLOCKS.forEach((list, i) => {
      if (i < UNLOCKS.length - 1) expect(list.length).toBeGreaterThan(0);
      for (const t of list) {
        const era = t in BUILDING ? BUILDING[t as keyof typeof BUILDING].era : t in UNIT ? UNIT[t as keyof typeof UNIT].era : TECH[t as keyof typeof TECH].era;
        expect(era, t).toBeLessThanOrEqual(MISSIONS[i].maxEra);
      }
    });
    expect(bannedIn(MISSIONS[MISSIONS.length - 1])).toEqual([]);
    expect(bannedIn(MISSIONS[0])).toContain('knight');
  });
});

describe('sea missions (Alex, 2026-12-01: "Add two sea levels to campaign")', () => {
  const play = (id: string) => {
    const m = MISSIONS.find((x) => x.id === id)!;
    const { teams, ally, absent } = matchOf(m.setup, false);
    G.headless = true;
    initWorld(m.setup.seed ?? 1, teams, { ally, absent, units: ['worker', 'worker'], ...missionWorld(m), locked: JSON.parse(readFileSync(`public/campaign/${m.id}.json`, 'utf8')) as LockedMap });
    return m;
  };

  // Alex: "Both ship missions should be a sea map that land units cant get to"
  const landPath = (): boolean => {
    const [a, b] = mapLayout().yards, seen = new Uint8Array(MW * MH), start = (a[1] + 1) * MW + a[0] + 1, goal = (b[1] + 1) * MW + b[0] + 1;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      if (i === goal) return true;
      for (const j of [i + 1, i - 1, i + MW, i - MW]) if (j >= 0 && j < MW * MH && !seen[j] && walkable(G.terr[j])) { seen[j] = 1; stack.push(j); }
    }
    return false;
  };

  it('Shipwrights comes right after the Airfield mission and opens the Shipyard on a coast', () => {
    const i = MISSIONS.findIndex((m) => m.id === 'shipwrights');
    expect(UNLOCKS[i - 1]).toContain('airfield');
    expect(UNLOCKS[i]).toContain('shipyard');
    const m = play('shipwrights');
    expect(m.goals).toEqual(['shipyard', 'oilrig']);
    expect(G.banned).not.toContain('shipyard');
    expect(G.banned).not.toContain('ironclad');
    expect(G.banned).toContain('destroyer');
    // Alex: "The first mission should not have airfield"
    for (const t of ['airfield', 'biplane', 'balloon', 'flak', 'griffin', 'harpy', 'dragon']) expect(G.banned).toContain(t);
    expect(available(0, 'air')).toEqual([]);
    expect(G.ents.filter((e) => e.type === 'yard').length).toBe(2);
    expect(landPath(), 'troops walk to the enemy').toBe(false);
    // oil out at sea for the Work Boats' rigs, one just off the player's shore that shows through the fog (Alex couldn't find it)
    const [yx, yy] = mapLayout().yards[0];
    const seaOil = Array.from(G.oilField.keys()).filter((k) => G.oilField[k] > 0 && (G.terr[k] === WATER || G.terr[k] === SHALLOW));
    const home = seaOil.filter((k) => Math.hypot(k % MW - yx, Math.floor(k / MW) - yy) < 32);
    expect(home.length).toBeGreaterThan(0);
    expect(home.every((k) => G.sight[0][k] > 0)).toBe(true);
    // Alex: "Mission Shipwrights should not have a portal"
    expect(G.portals).toEqual([]);
    // missions before it have no ships, even on islands
    expect(bannedIn(MISSIONS[i - 1])).toContain('shipyard');
  });

  it('Fleet Command: only a fully upgraded fleet, afloat, against enemy ships far off', () => {
    const m = play('fleet-command');
    const mine = G.ents.filter((e) => e.team === 0 && !e.dead);
    expect(mine.length).toBe(m.army!.length);
    expect(mine.every((e) => e.kind === 'unit' && UNIT[e.type as keyof typeof UNIT].sea)).toBe(true);
    const wet = (e: { x: number; y: number }) => G.terr[Math.floor(e.y / TS) * MW + Math.floor(e.x / TS)] === WATER;
    expect(mine.every(wet)).toBe(true);
    const foes = G.ents.filter((e) => e.team === 1 && !e.dead);
    expect(foes.length).toBe(m.scatter!.length);
    expect(foes.every(wet)).toBe(true);
    const nearest = Math.min(...foes.map((f) => Math.min(...mine.map((u) => Math.hypot(u.x - f.x, u.y - f.y)))));
    expect(nearest / TS).toBeGreaterThan(14);
    expect(G.upg[0]).toEqual({ infWeapon: 3, infArmor: 3, vehWeapon: 3, vehArmor: 3, engine: 3, powder: 3 });
    expect(G.upg[1].vehWeapon).toBe(0);
    expect(landPath(), 'troops walk to the enemy').toBe(false);
  });

  it('dry missions after the sea ones still have no Shipyard', () => {
    play('iron-and-steam');
    expect(G.banned).toContain('shipyard');
  });
});

describe('last hidden units (campaign)', () => {
  it('an enemy whose town is gone loses its last hidden Submarines, so the mission can end', () => {
    G.headless = true;
    initWorld(1101, 2, { wild: false, gate: false });
    G.mission = 'shipwrights';
    const sub = addUnit('submarine', 1, 20 * TS, 20 * TS);
    for (let i = 0; i < 2 / STEP; i++) update(STEP);
    expect(sub.dead).toBe(false);
    G.ents.filter((e) => e.team === 1 && e !== sub).forEach((e) => { e.dead = true; });
    for (let i = 0; i < 2 / STEP; i++) update(STEP);
    expect(sub.dead).toBe(true);
  });

  it('a scattered fleet that never had a town only has its last Submarines surface', () => {
    G.headless = true;
    initWorld(1101, 2, { wild: false, gate: false });
    G.mission = 'fleet-command';
    G.ents.filter((e) => e.team === 1).forEach((e) => { e.dead = true; });
    const sub = addUnit('submarine', 1, 20 * TS, 20 * TS);
    for (let i = 0; i < 2 / STEP; i++) update(STEP);
    expect(sub.dead).toBe(false);
    expect((sub.shownT ?? 0) > G.gameT).toBe(true);
  });
});
