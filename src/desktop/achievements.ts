// Steam achievements: which ones a finished game earns. The list Steam shows (names, descriptions,
// icons) is desktop/steam/achievements.json, entered once in Steamworks under Stats & Achievements.
import { MISSIONS } from '../data/campaign.ts';
import type { Difficulty } from '../data/setup.ts';

export interface GameResult {
  won: boolean;
  online: boolean;
  /** a campaign mission's id */
  mission?: string | null;
  /** every mission is won now */
  campaignDone?: boolean;
  /** the computer opponents' difficulties (solo games) */
  foes: Difficulty[];
  /** game time in seconds */
  time: number;
}

/** Steam API name for winning a campaign mission. */
export const missionAchievement = (id: string): string => `MISSION_${id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;

/** The achievements a finished game earns (Steam ignores ones already unlocked). */
export function achievementsFor(r: GameResult): string[] {
  if (!r.won) return [];
  const out = ['FIRST_VICTORY'];
  if (r.online) out.push('ONLINE_VICTORY');
  if (r.mission && MISSIONS.some((m) => m.id === r.mission)) out.push(missionAchievement(r.mission));
  if (r.campaignDone) out.push('CAMPAIGN_COMPLETE');
  if (!r.online && !r.mission) {
    if (r.foes.includes('hard')) out.push('BEAT_HARD');
    if (r.foes.includes('brutal')) out.push('BEAT_BRUTAL');
    if (r.foes.length >= 3) out.push('FREE_FOR_ALL');
  }
  if (r.time < 15 * 60) out.push('QUICK_VICTORY');
  return out;
}
