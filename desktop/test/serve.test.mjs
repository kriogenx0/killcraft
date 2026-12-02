import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gameHandler } from '../serve.mjs';

const dir = mkdtempSync(join(tmpdir(), 'kc-'));
writeFileSync(join(dir, 'index.html'), '<html>game</html>');
mkdirSync(join(dir, 'assets'));
writeFileSync(join(dir, 'assets', 'a.js'), 'x=1');
const remote = [];
const handle = gameHandler(dir, 'https://killcraft.games', async (url) => { remote.push(url); return new Response('{}'); });

test('serves built files with their type', async () => {
  const r = await handle(new Request('app://killcraft/assets/a.js'));
  assert.equal(await r.text(), 'x=1');
  assert.equal(r.headers.get('content-type'), 'text/javascript');
});
test('app routes get the page', async () => {
  assert.equal(await (await handle(new Request('app://killcraft/'))).text(), '<html>game</html>');
  assert.equal(await (await handle(new Request('app://killcraft/game/abc'))).text(), '<html>game</html>');
});
test('no escaping the game folder', async () => {
  assert.equal((await handle(new Request('app://killcraft/%2e%2e/%2e%2e/etc/passwd.txt'))).status, 404);
});
test('the lobby comes from the game server', async () => {
  await handle(new Request('app://killcraft/lobby'));
  assert.deepEqual(remote, ['https://killcraft.games/lobby']);
});
