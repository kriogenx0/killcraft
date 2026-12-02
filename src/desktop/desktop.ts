// The Steam / desktop build (desktop/) runs this same web game inside Electron. Its preload script
// puts `window.killcraftDesktop` on the page; in a browser it isn't there and everything here is a no-op.

export interface DesktopBridge {
  /** the online game server, e.g. https://killcraft.games (the page itself is served from app://killcraft) */
  server: string;
  /** 'win32' | 'darwin' | 'linux' */
  platform: string;
  /** unlock a Steam achievement by its API name; does nothing when Steam isn't running */
  achieve: (id: string) => void;
  /** close the game */
  quit: () => void;
  /** switch between fullscreen and a window */
  toggleFullscreen: () => void;
}

declare global {
  interface Window { killcraftDesktop?: DesktopBridge }
}

export function desktop(): DesktopBridge | null {
  return typeof window !== 'undefined' ? window.killcraftDesktop ?? null : null;
}

/** Running as the desktop (Steam) app rather than in a browser. */
export const isDesktop = (): boolean => !!desktop();

/** Where the online game server lives: this page's own origin on the web, killcraft.games in the desktop app. */
export function serverOrigin(): string {
  return desktop()?.server ?? location.origin;
}

/** The game server's WebSocket address. */
export function serverSocketUrl(): string {
  const u = new URL('/ws', serverOrigin());
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.href;
}

/** Unlock a Steam achievement (desktop only). Names are listed in desktop/steam/achievements.json. */
export function achieve(id: string): void {
  try { desktop()?.achieve(id); } catch { /* Steam not running */ }
}
