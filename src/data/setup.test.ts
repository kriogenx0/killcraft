import { describe, expect, it } from 'vitest';
import { MODES, matchOf, seatTeams, DEFAULT_SETUP, type GameSetup } from './setup.ts';

describe('random colour and corner against the computer', () => {
  it('gives every seat its own team, and you each team over many games', () => {
    for (const mode of ['1v1', '2v2', 'ffa'] as const) {
      const mine = new Set<number>();
      for (let i = 0; i < 200; i++) {
        const t = seatTeams(mode);
        expect([...t].sort()).toEqual(Array.from({ length: MODES[mode].teams }, (_, k) => k));
        mine.add(t[0]);
      }
      expect(mine.size).toBe(MODES[mode].teams);
    }
  });

  it('keeps your 2v2 ally on your side of the map', () => {
    const ally = MODES['2v2'].ally;
    for (let i = 0; i < 100; i++) {
      const [me, a, partner, b] = seatTeams('2v2');
      expect(ally[partner]).toBe(ally[me]);
      expect(ally[a]).not.toBe(ally[me]);
      expect(ally[b]).toBe(ally[a]);
    }
  });

  it('pins your team with side', () => {
    expect(seatTeams('ffa', 2)[0]).toBe(2);
    expect(seatTeams('1v1', 0)).toEqual([0, 1]);
  });

  it('moves seat settings onto the teams they play as', () => {
    const s: GameSetup = { ...DEFAULT_SETUP, mode: '2v2', seats: ['normal', 'hard', 'closed', 'brutal'] };
    const m = matchOf(s, false, [3, 0, 1, 2]);
    expect(m.levels).toEqual(['hard', null, 'brutal', null]);
    expect(m.absent).toEqual([false, true, false, false]);
    expect(matchOf(s, false).levels).toEqual([null, 'hard', null, 'brutal']);
  });
});
