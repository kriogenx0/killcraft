// Steam: started only when the game is launched by Steam (or with an app id for testing).
// Everything here is optional: without Steam, or without the steamworks library, the game runs the same.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// loaded synchronously: Electron's main process can't await anything before the app is ready
const require = createRequire(import.meta.url);

let steam = null;
let timer = null;

/**
 * The Steam app id: STEAM_APP_ID, else steam_appid.txt next to the app (Steam's own convention for
 * local testing; never ship that file). 480 is Valve's test app "Spacewar".
 */
export function steamAppId(appDir) {
  const env = Number(process.env.STEAM_APP_ID);
  if (env > 0) return env;
  for (const dir of [appDir, process.cwd()]) {
    const f = join(dir, 'steam_appid.txt');
    if (existsSync(f)) { const n = Number(readFileSync(f, 'utf8').trim()); if (n > 0) return n; }
  }
  return Number(SHIPPED_APP_ID) || 0;
}

/** Filled in once Valve gives Killcraft its app id (Steamworks > App Admin). 0 = Steam off. */
export const SHIPPED_APP_ID = 0;

/**
 * Connect to Steam. Returns 'restart' when Steam must relaunch the game itself (started outside Steam
 * in a release build): the caller quits then.
 */
export function startSteam({ appDir, sdkDir, release }) {
  const appId = steamAppId(appDir);
  if (!appId) return 'off';
  let lib;
  try {
    const mod = require('steamworks-ffi-node');
    lib = mod.default ?? mod;
  } catch (e) {
    console.warn('[steam] library not installed:', e?.message);
    return 'off';
  }
  try {
    const sdk = lib.getInstance();
    if (sdkDir && existsSync(sdkDir)) sdk.setSdkPath(sdkDir);
    if (release && sdk.restartAppIfNecessary?.(appId)) return 'restart';
    if (!sdk.init({ appId })) { console.warn('[steam] init failed (is Steam running?)'); return 'off'; }
    steam = sdk;
    timer = setInterval(() => { try { steam.runCallbacks(); } catch { /* ignore */ } }, 1000);
    console.log('[steam] connected, app', appId);
    return 'on';
  } catch (e) {
    console.warn('[steam] failed:', e?.message);
    return 'off';
  }
}

export async function unlock(id) {
  if (!steam || typeof id !== 'string' || !/^[A-Z0-9_]{1,64}$/.test(id)) return;
  try { await steam.achievements.unlockAchievement(id); } catch (e) { console.warn('[steam] achievement', id, e?.message); }
}

export function stopSteam() {
  clearInterval(timer);
  try { steam?.shutdown(); } catch { /* ignore */ }
  steam = null;
}
