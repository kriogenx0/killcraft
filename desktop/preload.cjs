// Gives the web game a small, fixed bridge to the desktop app (src/desktop/desktop.ts reads it).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('killcraftDesktop', {
  server: process.env.KILLCRAFT_SERVER || 'https://killcraft.games',
  platform: process.platform,
  achieve: (id) => ipcRenderer.send('steam:achieve', String(id)),
  quit: () => ipcRenderer.send('app:quit'),
  toggleFullscreen: () => ipcRenderer.send('app:fullscreen'),
});
