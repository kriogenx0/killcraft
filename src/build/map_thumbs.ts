// Draws a thumbnail of every named map (data/setup.ts MAPS) as it plays in a 1v1, and prints them as
// JSON { id: "data:image/png;base64,..." }. The Vite plugin (thumbs_plugin.ts) runs this, so a new
// map gets its picture with no extra step. Also: node src/build/map_thumbs.ts --out dir (PNG files).
import { mkdirSync, writeFileSync } from 'node:fs';
import { initWorld } from '../game/world.ts';
import { mapThumb } from '../game/map_thumb.ts';
import { MAPS, MAP_IDS, landStart } from '../data/setup.ts';
import { encodePng } from './png.ts';

const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const thumbs: Record<string, string> = {};
// the map's generation logs nothing we need here
const log = console.log;
console.log = () => {};
for (const id of MAP_IDS) {
  const m = MAPS[id];
  initWorld(m.seed, 2, { map: m.kind, ...landStart(m.terrain) });
  const { w, h, px } = mapThumb();
  const png = encodePng(w, h, px);
  if (out) { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${id}.png`, png); }
  thumbs[id] = `data:image/png;base64,${png.toString('base64')}`;
}
console.log = log;
if (!out) process.stdout.write(JSON.stringify(thumbs));
