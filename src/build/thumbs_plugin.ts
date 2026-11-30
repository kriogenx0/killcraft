// Vite plugin: the virtual module `virtual:map-thumbs`, a picture of every named map for the map
// picker (components/map_picker). Drawn from the map definitions each build (src/build/map_thumbs.ts),
// so a new or changed map gets its thumbnail with no extra step. It is bundled as its own small chunk,
// so the offline service worker keeps it like any other built file.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const ID = 'virtual:map-thumbs', RESOLVED = '\0' + ID;
const SCRIPT = fileURLToPath(new URL('./map_thumbs.ts', import.meta.url));

export function mapThumbs(): Plugin {
  let cached: string | null = null;
  return {
    name: 'killcraft-map-thumbs',
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      cached ??= execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8', maxBuffer: 64 << 20 });
      return `export default ${cached};`;
    },
    // dev: a change to the maps or how they're made redraws the thumbnails
    handleHotUpdate({ file, server }) {
      if (!/[\\/]src[\\/](game|data)[\\/]/.test(file)) return;
      cached = null;
      const mod = server.moduleGraph.getModuleById(RESOLVED);
      if (mod) server.moduleGraph.invalidateModule(mod);
    },
  };
}
