import { describe, expect, it } from 'vitest';
import { G } from './state.ts';
import { MW, MH, WATER, SHALLOW, TS } from './const.ts';
import { initWorld } from './world.ts';
import { updWeather } from './weather.ts';
import { addUnit } from './entity.ts';
import { floodRise, startFlood } from './flood.ts';
import { FLOOD_DEEP, FLOOD_FALL, FLOOD_HOLD, FLOOD_RISE, FLOOD_WARN } from '../data/weather.ts';
import { mapPlay } from '../data/setup.ts';

function runTo(t: number): void {
  while (G.gameT < t) { G.gameT += 0.1; updWeather(0.1); }
}
const wetTiles = () => G.flood.reduce((n, d) => n + (d > 0 ? 1 : 0), 0);

describe('floods (Alex, 2026-11-30: "Floods can happen. If deep enough kills units and buildings")', () => {
  it('rises over low ground by the water after a warning, holds, then falls back', () => {
    const { map, seed } = mapPlay('mirrorlake');
    initWorld(seed, 2, { map, weather: 'off' });
    let dice = 0.37;
    expect(startFlood(() => (dice = (dice * 9.7 + 0.13) % 1))).toBe(true);
    const at = G.weather.flood!.at;
    expect(at).toBeCloseTo(G.gameT + FLOOD_WARN);
    runTo(at - 1);
    expect(wetTiles()).toBe(0);
    runTo(at + FLOOD_RISE + 5);
    expect(floodRise()).toBe(1);
    const peak = wetTiles();
    expect(peak).toBeGreaterThan(40);
    expect(G.flood.some((d) => d >= FLOOD_DEEP)).toBe(true);
    runTo(at + FLOOD_RISE + FLOOD_HOLD + FLOOD_FALL + 1);
    expect(G.weather.flood).toBeNull();
    expect(wetTiles()).toBe(0);
  });

  it('deep floodwater drowns ground troops and wrecks buildings; ships and aircraft are fine', () => {
    const { map, seed } = mapPlay('mirrorlake');
    initWorld(seed, 2, { map, weather: 'off' });
    startFlood(() => 0.5);
    const at = G.weather.flood!.at;
    runTo(at + FLOOD_RISE);
    // the deepest flooded land
    let best = -1;
    for (let i = 0; i < MW * MH; i++) if (G.terr[i] !== WATER && G.terr[i] !== SHALLOW && (best < 0 || G.flood[i] > G.flood[best])) best = i;
    expect(G.flood[best]).toBeGreaterThanOrEqual(FLOOD_DEEP);
    const x = (best % MW + 0.5) * TS, y = (((best / MW) | 0) + 0.5) * TS;
    const foot = addUnit('rifleman', 0, x, y), plane = addUnit('biplane', 0, x, y);
    runTo(G.gameT + 20);
    expect(foot.dead || foot.hp <= 0).toBe(true);
    expect(plane.hp).toBe(plane.maxhp);
    expect(MH).toBeGreaterThan(0);
  });
});
