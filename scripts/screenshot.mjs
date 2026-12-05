// Captures the game's in-game screenshot for Dance Party Games (danceparty.games): runs the Vite dev
// server, opens a solo game in headless Chromium (the URL test options in
// src/views/game/game_view.ts set the scene) and writes public/dpg/screenshot-{1280,640}.{webp,jpg},
// which the hub shows in its lobby. Run `make screenshot` after a change to how the game looks, and
// commit the four files. Needs Playwright's Chromium (`npx playwright install chromium` once).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const OUT = new URL('../public/dpg/', import.meta.url).pathname;
// A base with its army out on an afternoon, 40 seconds into a game with every side reinforced.
const SCENE = '/?auto&stress=12&sim=40&reveal&tod=afternoon&quality=1';

// Encodes the PNG at both sizes as WebP and JPEG with the browser's own encoders.
async function encode(page, png) {
  return page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const out = {};
    for (const width of [1280, 640]) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = (width * 10) / 16;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      out[`${width}.webp`] = canvas.toDataURL('image/webp', 0.82);
      out[`${width}.jpg`] = canvas.toDataURL('image/jpeg', 0.84);
    }
    return out;
  }, `data:image/png;base64,${png.toString('base64')}`);
}

const server = await createServer({ server: { port: 0 }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(new URL(SCENE, server.resolvedUrls.local[0]).href);
  await page.locator('.topbar-time').waitFor();
  // lets the first frames, textures and shadows settle
  await page.waitForTimeout(15000);
  const files = await encode(page, await page.screenshot());
  mkdirSync(OUT, { recursive: true });
  for (const [name, dataUrl] of Object.entries(files)) {
    writeFileSync(join(OUT, `screenshot-${name}`), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  console.log(`Wrote ${Object.keys(files).length} files to public/dpg/`);
} finally {
  await browser.close();
  await server.close();
}
