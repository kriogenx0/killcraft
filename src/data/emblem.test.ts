import { describe, expect, it } from 'vitest';
import { EMBLEM_IDS, assignEmblems, defaultEmblems, isEmblem } from './emblem.ts';

describe('emblems', () => {
  it('offers the icons Alex asked for', () => {
    for (const e of ['skull', 'crossbones', 'swords', 'cross', 'hexagon']) expect(isEmblem(e)).toBe(true);
    expect(isEmblem('nope')).toBe(false);
  });

  it('people keep their pick; computers get emblems nobody else has, each different', () => {
    for (let i = 0; i < 50; i++) {
      const e = assignEmblems(['skull', null, 'crown', undefined]);
      expect(e[0]).toBe('skull');
      expect(e[2]).toBe('crown');
      expect(new Set(e).size).toBe(4);
    }
  });

  it('two people may wear the same emblem (their colours differ)', () => {
    expect(assignEmblems(['star', 'star'])).toEqual(['star', 'star']);
  });

  it('gives every side an emblem even with more sides than emblems', () => {
    const e = assignEmblems(Array.from({ length: EMBLEM_IDS.length + 2 }, () => null));
    expect(e.every(isEmblem)).toBe(true);
    expect(defaultEmblems(4)).toHaveLength(4);
  });
});
