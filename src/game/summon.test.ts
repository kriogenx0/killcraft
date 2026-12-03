// The Queen's Wave, her lightning on soaked foes, and the Warlock raising the dead (Alex 2026-12-03).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { G, hooks } from './state.ts';
import { TS } from './const.ts';
import { ais } from './ai.ts';
import { initWorld, update } from './world.ts';
import { addUnit, kill } from './entity.ts';
import { cast } from './spells.ts';
import { summonsOf } from './summon.ts';
import { RAISE_LIFE, RAISE_MAX, SPELL } from '../data/spells.ts';
import { UNIT } from '../data/unit.ts';

const y = 30 * TS;
const run = (secs: number) => { for (let i = 0; i < secs * 30; i++) update(1 / 30); };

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

describe('summons', () => {
  it('the Queen calls one Wave at a time, and it goes when its time is up', () => {
    const q = addUnit('tidecaller', 0, 20 * TS, y), foe = addUnit('rifleman', 1, 24 * TS, y);
    q.mana = UNIT.tidecaller.mana!;
    cast(q, 'wave', foe);
    cast(q, 'wave', foe);
    expect(summonsOf(q, 'wave')).toHaveLength(1);
    run(SPELL.wave.dur + 1);
    expect(summonsOf(q, 'wave')).toHaveLength(0);
  });

  it('the Queen soaks a dry foe with her waves, and strikes a soaked one with lightning', () => {
    const q = addUnit('tidecaller', 0, 20 * TS, y), foe = addUnit('heavy', 1, 23 * TS, y);
    q.mana = 0; // no Wave to muddy who soaked what
    const shots: string[] = [], was = hooks.fired;
    hooks.fired = (s, wt) => { if (s === q) shots.push(wt); };
    try {
      run(1.5);
      expect(shots[0]).toBe('tidal');
      expect(foe.wetT ?? 0).toBeGreaterThan(G.gameT);
      run(3);
      expect(shots).toContain('stormbolt');
    } finally { hooks.fired = was; }
  });

  it('a Warlock raises enemy foot soldiers that fall near it, up to a limit, and they crumble later', () => {
    const w = addUnit('sludgewarlock', 0, 20 * TS, y);
    for (let i = 0; i < RAISE_MAX + 2; i++) {
      const f = addUnit('rifleman', 1, 22 * TS, y + i * 4);
      w.raiseT = 0;
      kill(f);
    }
    const raised = summonsOf(w, 'skeleton');
    expect(raised).toHaveLength(RAISE_MAX);
    expect(raised.every((s) => s.team === 0)).toBe(true);
    // its own side's dead stay dead
    w.raiseT = 0;
    kill(addUnit('rifleman', 0, 21 * TS, y));
    expect(summonsOf(w, 'skeleton')).toHaveLength(RAISE_MAX);
    run(RAISE_LIFE + 1);
    expect(summonsOf(w, 'skeleton')).toHaveLength(0);
  });
});
