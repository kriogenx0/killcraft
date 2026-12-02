// Killcraft desktop (Steam) app: the same web game as killcraft.games, built into ../dist and shipped
// inside the app, so solo games and the campaign play with no connection. Online play connects to
// the game server (KILLCRAFT_SERVER, default https://killcraft.games).
import { app, BrowserWindow, Menu, ipcMain, net, protocol, shell } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, SCHEME, gameHandler } from './serve.mjs';
import { startSteam, stopSteam, unlock } from './steam.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SERVER = process.env.KILLCRAFT_SERVER || 'https://killcraft.games';
// packed: electron-builder copies ../dist to resources/game; from the repo: ../dist
const gameDir = app.isPackaged ? join(process.resourcesPath, 'game') : join(here, '..', 'dist');
const sdkDir = app.isPackaged ? join(process.resourcesPath, 'steamworks_sdk') : join(here, 'steamworks_sdk');

// the page is a normal secure origin: IndexedDB saves, fetch and WebGL work as on the website
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// Steam must start before the window is made, or its overlay can't hook in
const steam = startSteam({ appDir: app.isPackaged ? dirname(process.execPath) : here, sdkDir, release: app.isPackaged });
if (steam === 'restart') app.exit(0);

if (!app.requestSingleInstanceLock()) app.exit(0);

function createWindow() {
  const win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 960, minHeight: 600,
    backgroundColor: '#000000',
    title: 'Killcraft',
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // links out of the game (invites, the website) open in the player's browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); }
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  void win.loadURL(`${ORIGIN}/`);
  return win;
}

ipcMain.on('steam:achieve', (_e, id) => { void unlock(id); });
ipcMain.on('app:quit', () => app.quit());
ipcMain.on('app:fullscreen', (e) => { const w = BrowserWindow.fromWebContents(e.sender); w?.setFullScreen(!w.isFullScreen()); });

app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => stopSteam());

// no top-level await anywhere in this file: Electron doesn't become ready while the main module is
// still being evaluated, so `await app.whenReady()` here would wait forever
void app.whenReady().then(() => {
  if (!existsSync(join(gameDir, 'index.html'))) console.error(`[killcraft] no built game in ${gameDir}: run npm run web first`);
  // the macOS app menu keeps Cmd+Q / copy-paste; elsewhere no menu bar
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  protocol.handle(SCHEME, gameHandler(gameDir, SERVER, (url, init) => net.fetch(url, init)));
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
