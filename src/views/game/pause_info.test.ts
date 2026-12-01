import { describe, expect, it } from 'vitest';
import { G } from '../../game/state.ts';
import { initWorld } from '../../game/world.ts';
import type { Difficulty } from '../../data/setup.ts';
import { gameInfo, mapName, type InfoContext } from './pause_info.ts';

const ctx = (levels: (Difficulty | null)[], more: Partial<InfoContext> = {}): InfoContext =>
  ({ me: 0, watching: false, online: false, names: null, level: (t) => levels[t] ?? null, dayNight: true, speed: 1, ...more });

describe('pause menu game info', () => {
  it('names a named map and a random one', () => {
    expect(mapName('lake', 1618)).toBe('Mirror Lake');
    expect(mapName('lake', 42)).toBe('Great Lake #42');
  });
  it('lists a 2v2 with the player first and computer difficulties', () => {
    initWorld(1618, 4, { ally: [0, 1, 0, 1], map: 'lake' });
    G.human = [true, false, false, false];
    const info = gameInfo(ctx([null, 'hard', 'normal', 'easy']));
    expect(info.title).toBe('Mirror Lake');
    expect(info.sub).toContain('2v2');
    expect(info.groups.map((g) => g.map((s) => `${s.colorName}:${s.who}`))).toEqual([['Blue:You', 'Green:Normal computer'], ['Red:Hard computer', 'Gold:Easy computer']]);
    expect(info.settings.some((s) => s.startsWith('Fog:'))).toBe(true);
  });
  it('shows online player names', () => {
    initWorld(5, 2, { ally: [0, 1] });
    const info = gameInfo(ctx([null, null], { online: true, me: 1, names: ['Ana', 'Bo'] }));
    expect(info.groups[0][0]).toMatchObject({ who: 'Bo', you: true });
    expect(info.sub).toContain('Online · 1v1');
  });
});
