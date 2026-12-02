// Serves the built web game (../dist, packed as resources/game) to the window on app://killcraft/,
// so the game's absolute paths (/assets/..., /campaign/....json) work just as on the website.
// The few server routes the menu calls (/lobby) are passed on to the online game server.
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

export const SCHEME = 'app';
export const HOST = 'killcraft';
export const ORIGIN = `${SCHEME}://${HOST}`;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};

/** paths that live on the game server, not in the shipped files */
const SERVER_ROUTES = new Set(['/lobby', '/status']);

/**
 * A request handler for protocol.handle(). `fetchRemote` is Electron's net.fetch (passed in so tests
 * can run without Electron).
 */
export function gameHandler(gameDir, server, fetchRemote) {
  const root = normalize(gameDir + sep);
  return async (request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return new Response('Not found', { status: 404 });
    if (SERVER_ROUTES.has(url.pathname)) {
      try {
        return await fetchRemote(new URL(url.pathname + url.search, server).href, { method: request.method, cache: 'no-store' });
      } catch {
        return new Response('Offline', { status: 503 });
      }
    }
    let path = decodeURIComponent(url.pathname);
    // pages like /game/<id> are the app itself (the browser history the game uses)
    if (path === '/' || !extname(path)) path = '/index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(body, { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  };
}
