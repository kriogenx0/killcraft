import { describe, expect, it } from 'vitest';
import { dpgLaunch, hubOrigin } from './dpg.ts';

describe('Dance Party Games', () => {
  it('reads what the hub asked for', () => {
    expect(dpgLaunch('?dpg=play&dpg_name=Sam')).toEqual({ mode: 'play', room: null, name: 'Sam' });
    expect(dpgLaunch('?dpg=join&dpg_room=3f2a-b1')).toEqual({ mode: 'join', room: '3f2a-b1', name: null });
    expect(dpgLaunch('?dpg=watch&dpg_room=abc&dpg_name=%20%20')).toEqual({ mode: 'watch', room: 'abc', name: null });
    expect(dpgLaunch('?dpg=host&dpg_name=Sam')).toEqual({ mode: 'host', room: null, name: 'Sam' });
  });

  it('ignores addresses the hub did not make', () => {
    expect(dpgLaunch('')).toBeNull();
    expect(dpgLaunch('?dpg=admin')).toBeNull();
    expect(dpgLaunch('?dpg=join&dpg_room=a/b')?.room).toBeNull();
  });

  it('only talks to the hub (or a local one)', () => {
    expect(hubOrigin('https://danceparty.games')).toBe('https://danceparty.games');
    expect(hubOrigin('http://localhost:4000')).toBe('http://localhost:4000');
    expect(hubOrigin('https://evil.example')).toBeNull();
    expect(hubOrigin('http://danceparty.games')).toBeNull();
    expect(hubOrigin(null)).toBeNull();
  });
});
