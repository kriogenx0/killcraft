import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../../data/setup.ts';
import { difficultyLine, levelFromName } from './end_stats.ts';

const line = (levels: (Difficulty | null)[], ally: number[], me = 0, watching = false) =>
  difficultyLine(levels.length, (t) => levels[t], me, watching, (a, b) => ally[a] === ally[b]);

describe('end screen difficulty line', () => {
  it('names one computer', () => expect(line([null, 'hard'], [0, 1])).toBe('vs Hard computer'));
  it('counts same-level foes', () => expect(line([null, 'hard', 'hard', 'hard'], [0, 1, 2, 3])).toBe('vs 3 Hard computers'));
  it('lists mixed foes strongest first', () => expect(line([null, 'easy', 'brutal', 'easy'], [0, 1, 2, 3])).toBe('vs 1 Brutal and 2 Easy computers'));
  it('skips counts when each level is one computer', () => expect(line([null, 'easy', 'brutal', 'hard'], [0, 1, 2, 3])).toBe('vs Brutal, Hard and Easy computers'));
  it('mentions a computer ally', () => expect(line([null, 'hard', 'normal', 'hard'], [0, 1, 0, 1])).toBe('vs 2 Hard computers · Normal computer ally'));
  it('is empty against people', () => expect(line([null, null], [0, 1])).toBe(''));
  it('shows each side when watching', () => expect(line(['hard', 'normal', 'hard', 'easy'], [0, 1, 0, 1], 0, true)).toBe('Hard + Hard vs Normal + Easy'));
  it('reads an online computer name', () => {
    expect(levelFromName('Computer (Brutal)')).toBe('brutal');
    expect(levelFromName('Bob')).toBeNull();
  });
});
