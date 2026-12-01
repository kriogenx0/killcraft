// A game played in someone's browser, shared so others can watch it through the server.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startServer, type RunningServer } from './main.ts';
import type { LiveGame, ServerMsg, SharedGame, SnapMsg } from '../src/net/protocol.ts';

let srv: RunningServer;

beforeAll(async () => {
  srv = await startServer({ port: 0, staticDir: '/nonexistent', castGrace: 500 });
});
afterAll(async () => {
  await srv.close();
});

interface Client { ws: WebSocket; send: (m: unknown) => void; next: (k: ServerMsg['k'], match?: (m: ServerMsg) => boolean) => Promise<ServerMsg>; msgs: ServerMsg[] }

function connect(name: string): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws`), msgs: ServerMsg[] = [];
  const waiters: { k: string; match?: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as ServerMsg;
    msgs.push(m);
    for (const w of [...waiters]) if (w.k === m.k && (!w.match || w.match(m))) { waiters.splice(waiters.indexOf(w), 1); msgs.splice(msgs.indexOf(m), 1); w.resolve(m); }
  });
  const next: Client['next'] = (k, match) => new Promise((resolve, reject) => {
    const hit = msgs.find((m) => m.k === k && (!match || match(m)));
    if (hit) { msgs.splice(msgs.indexOf(hit), 1); resolve(hit); return; }
    waiters.push({ k, match, resolve });
    setTimeout(() => reject(new Error(`timed out waiting for ${k}`)), 5000);
  });
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  return new Promise((resolve) => ws.on('open', () => { send({ k: 'hello', name }); resolve({ ws, send, next, msgs }); }));
}

const GAME = '0b6f2a52-6a0e-4c7e-9b1c-2f3a4b5c6d7e';
const share = (over: Partial<SharedGame> = {}): SharedGame => ({
  game: GAME, key: 'k'.repeat(32), seed: 1234, players: ['Ana', 'Computer (Hard)'], secs: 65, you: 0,
  shape: { teams: 2, ally: [0, 1], absent: [false, false], map: 'classic', snow: true }, ...over,
});
const snap = (t: number): SnapMsg => ({ k: 'snap', t, credits: 1, wood: 2, oil: 3, aether: 0, aetherFound: false, ward: false, tamed: [], era: 0, heal: 0, prod: {} as SnapMsg['prod'], ents: [[1, 0, 0, 10, 10, 50, 0, 0, 0, 0, 0, -1, -1, 0, -1]], ev: [] });
const lobby = async (): Promise<LiveGame[]> => (await (await fetch(`http://localhost:${srv.port}/lobby`)).json()).live;

describe('shared games', () => {
  it('lists a game from a browser, relays its snapshots to watchers, and tells them who won', async () => {
    const host = await connect('Ana');
    await host.next('welcome');
    host.send({ k: 'share', ...share() });
    await new Promise((r) => setTimeout(r, 100));
    const live = await lobby();
    expect(live).toEqual([expect.objectContaining({ id: GAME, title: 'Ana vs Computer (Hard)', solo: true, watchers: 0 })]);
    expect(live[0].secs).toBeGreaterThanOrEqual(65);

    // nobody watching: nothing is relayed (and the host isn't asked for anything)
    host.send({ k: 'cast', snap: snap(1) });
    const fan = await connect('Ben');
    await fan.next('welcome');
    fan.send({ k: 'watch', game: GAME });
    const spec = await fan.next('spectate') as Extract<ServerMsg, { k: 'spectate' }>;
    expect(spec).toMatchObject({ game: GAME, seed: 1234, players: ['Ana', 'Computer (Hard)'], solo: true, snow: true, teams: 2 });
    expect(await host.next('watchers')).toEqual({ k: 'watchers', n: 1, names: ['Ben'] });
    expect(await fan.next('watchers')).toEqual({ k: 'watchers', n: 1, names: ['Ben'] });
    host.send({ k: 'cast', snap: snap(2) });
    expect((await fan.next('snap') as SnapMsg).t).toBe(2);

    // the host refreshes: the watcher stays, and the game picks up again under its key
    host.ws.close();
    const back = await connect('Ana');
    await back.next('welcome');
    back.send({ k: 'share', ...share({ key: 'x'.repeat(32) }) }); // wrong key: refused
    back.send({ k: 'share', ...share() });
    expect(await back.next('watchers')).toEqual({ k: 'watchers', n: 1, names: ['Ben'] });
    back.send({ k: 'cast', snap: snap(3) });
    expect((await fan.next('snap', (m) => m.k === 'snap' && m.t === 3) as SnapMsg).t).toBe(3);

    back.send({ k: 'castEnd', winner: 0, detail: ['Red was destroyed at 4:00.'] });
    expect(await fan.next('end')).toMatchObject({ winner: 0, detail: ['Red was destroyed at 4:00.'] });
    expect(await lobby()).toEqual([]);
    back.ws.close();
    fan.ws.close();
  });

  it("ends a shared game for its watchers when the player doesn't come back", async () => {
    const host = await connect('Cy');
    await host.next('welcome');
    host.send({ k: 'share', ...share({ players: ['Computer (Easy)', 'Computer (Hard)'], you: -1 }) });
    const fan = await connect('Di');
    await fan.next('welcome');
    await new Promise((r) => setTimeout(r, 100));
    fan.send({ k: 'watch', game: GAME });
    await fan.next('spectate');
    host.ws.close();
    expect(await fan.next('end')).toMatchObject({ reason: 'left' });
    expect(await lobby()).toEqual([]);
    fan.ws.close();
  });

  it("puts the player's own side first in the list", async () => {
    const host = await connect('Ed');
    await host.next('welcome');
    host.send({ k: 'share', ...share({ players: ['Computer (Hard)', 'Ed'], you: 1 }) });
    await new Promise((r) => setTimeout(r, 100));
    expect((await lobby())[0].title).toBe('Ed vs Computer (Hard)');
    host.send({ k: 'unshare' });
    await new Promise((r) => setTimeout(r, 100));
    expect(await lobby()).toEqual([]);
    host.ws.close();
  });
});
