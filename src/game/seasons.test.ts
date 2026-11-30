import { describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { initWorld } from './world.ts';
import { updWeather } from './weather.ts';
import { SEASON_LEN, seasonAt, seasonLook, seasonName } from './seasons.ts';
import { landStart, mapPlay, seasonsFor } from '../data/setup.ts';

/** Run the weather on (only) to game time `t`. */
function runTo(t: number): void {
  while (G.gameT < t) { G.gameT += 0.5; updWeather(0.5); }
}

describe('seasons (Alex, 2026-11-30: "Could even go through seasons slowly")', () => {
  it('spring, summer, autumn and winter come round in turn', () => {
    initWorld(5, 2, { seasons: true });
    expect(seasonName()).toBe('Spring');
    expect(seasonAt(SEASON_LEN * 2.5)).toEqual({ i: 2, f: 0.5 });
    expect(seasonAt(SEASON_LEN * 4).i).toBe(0);
    // leaves turn through autumn, stay turned in winter, green again in spring
    expect(seasonLook(SEASON_LEN * 1.5).autumn).toBe(0);
    expect(seasonLook(SEASON_LEN * 2.6).autumn).toBe(1);
    expect(seasonLook(SEASON_LEN * 3.5).autumn).toBe(1);
    expect(seasonLook(SEASON_LEN * 4.6).autumn).toBe(0);
  });

  it('snow falls only as winter sets in, lies all winter and thaws in spring, whatever the weather setting', () => {
    initWorld(5, 2, { seasons: true, weather: 'off' });
    runTo(SEASON_LEN * 3 - 1);
    expect(G.weather.snow ?? 0).toBe(0);
    runTo(SEASON_LEN * 3.3);
    expect(G.weather.snow).toBe(1);
    runTo(SEASON_LEN * 4 - 1);
    expect(G.weather.snow).toBe(1);
    runTo(SEASON_LEN * 4.5);
    expect(G.weather.snow).toBe(0);
  });

  it('only green land has seasons, and random snowfalls give way to them', () => {
    expect(landStart('desert', true).seasons).toBe(false);
    expect(landStart('snow', true).seasons).toBe(false);
    expect(landStart('forest', true)).toMatchObject({ forest: true, seasons: true });
    expect(seasonsFor('on', 'desert')).toBe(false);
    initWorld(5, 2, { seasons: true });
    expect(G.weather.snowT).toBe(Infinity);
    initWorld(5, 2, { seasons: true, desert: true });
    expect(G.seasons).toBe(false);
    expect(seasonName()).toBeNull();
  });

  it('any map plays in any land (Alex: "any map could be snow, desert, forest")', () => {
    expect(mapPlay('redgorge', null, 'snow')).toMatchObject({ map: 'canyons', terrain: 'snow' });
    expect(mapPlay('greenvale', null, 'forest').terrain).toBe('forest');
    expect(mapPlay('greenvale', null, 'map').terrain).toBe('grass');
  });
});
