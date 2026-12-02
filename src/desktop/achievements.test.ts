import { describe, expect, it } from 'vitest';
import { achievementsFor, missionAchievement } from './achievements.ts';
import { MISSIONS } from '../data/campaign.ts';
import list from '../../desktop/steam/achievements.json' with { type: 'json' };

describe('steam achievements', () => {
  it('a loss earns nothing', () => {
    expect(achievementsFor({ won: false, online: false, foes: ['brutal'], time: 100 })).toEqual([]);
  });
  it('a solo win over a Brutal computer', () => {
    expect(achievementsFor({ won: true, online: false, foes: ['brutal'], time: 3000 })).toEqual(['FIRST_VICTORY', 'BEAT_BRUTAL']);
  });
  it('every achievement the game can give is in the Steamworks list', () => {
    const ids = new Set(list.map((a) => a.id));
    const given = new Set([
      ...achievementsFor({ won: true, online: true, foes: [], time: 10 }),
      ...achievementsFor({ won: true, online: false, foes: ['hard', 'brutal', 'easy'], time: 10 }),
      'CAMPAIGN_COMPLETE', ...MISSIONS.map((m) => missionAchievement(m.id)),
    ]);
    for (const id of given) expect(ids, id).toContain(id);
    for (const id of ids) expect(given, id).toContain(id);
  });
});
