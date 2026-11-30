import { describe, expect, it } from 'vitest';
import { addAlert, ALERT_MS, alertLabel, MAX_SHOWN, MERGE_TILES, type Alert } from './alerts.ts';
import { TS } from '../../game/const.ts';

describe('under-attack alerts', () => {
  it('merges an alarm close to one showing, newest first', () => {
    let list: Alert[] = [];
    list = addAlert(list, 0, 0, 1, 'worker', 0);
    list = addAlert(list, 40 * TS, 0, 2, 'knight', 100);
    list = addAlert(list, (MERGE_TILES - 1) * TS, 0, 3, 'swordsman', 200);
    expect(list.map((a) => a.what)).toEqual(['swordsman', 'knight']);
    expect(list[0]).toMatchObject({ id: 3, count: 2, at: 200 });
  });

  it('keeps at most a few and drops old ones', () => {
    let list: Alert[] = [];
    for (let i = 0; i < MAX_SHOWN + 2; i++) list = addAlert(list, i * 50 * TS, 0, i, 'worker', i);
    expect(list).toHaveLength(MAX_SHOWN);
    expect(list[0].id).toBe(MAX_SHOWN + 1);
    list = addAlert(list, -500 * TS, 0, 99, 'yard', ALERT_MS + 10);
    expect(list.map((a) => a.id)).toEqual([99]);
  });

  it('names what was hit', () => {
    expect(alertLabel('knight').text).toBe('Knight under attack');
    expect(alertLabel('hail').text).toBe('Hailstorm coming');
    expect(alertLabel('').text).toBe('Under attack');
  });
});
