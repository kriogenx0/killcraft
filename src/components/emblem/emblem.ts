// Player emblems in 2D: drawn onto a canvas for the 3D atlas (render3d/emblem3d.ts), the pickers on the
// New game screen and in the online lobby, and the seat lists; and the emblem this device plays under.
import { EMBLEMS, EMBLEM_IDS, isEmblem, DEFAULT_EMBLEM, type EmblemId } from '../../data/emblem.ts';

const paths = new Map<string, Path2D>();
const pathOf = (d: string): Path2D => { let p = paths.get(d); if (!p) { p = new Path2D(d); paths.set(d, p); } return p; };

/** Draw an emblem filling the square (x, y, size) in `color`. Holes are cut through to what's under it only inside its own shapes' reach. */
export function drawEmblem(ctx: CanvasRenderingContext2D, id: EmblemId, x: number, y: number, size: number, color = '#fff'): void {
  // drawn on a scratch canvas first, so a hole never cuts what was under the emblem
  const s = Math.max(1, Math.round(size)), c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(s / 100, s / 100);
  g.fillStyle = color;
  for (const sh of EMBLEMS[id].shapes) {
    g.save();
    if (sh.rot) { g.translate(50, 50); g.rotate((sh.rot * Math.PI) / 180); g.translate(-50, -50); }
    g.globalCompositeOperation = sh.cut ? 'destination-out' : 'source-over';
    g.fill(pathOf(sh.d));
    g.restore();
  }
  ctx.drawImage(c, x, y, size, size);
}

const urls = new Map<EmblemId, string>();
/** The emblem in white as a PNG data URL, for a CSS mask (so the page colours it). */
export function emblemUrl(id: EmblemId): string {
  let u = urls.get(id);
  if (!u) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    if (ctx) drawEmblem(ctx, id, 0, 0, 96);
    u = c.toDataURL();
    urls.set(id, u);
  }
  return u;
}

/** An inline emblem icon in `color` (a masked span: crisp at any size). */
export const emblemIcon = (id: EmblemId, color: string, cls = 'emblem-icon'): string =>
  `<span class="${cls}" role="img" aria-label="${EMBLEMS[id].name}" style="background:${color};-webkit-mask-image:url(${emblemUrl(id)});mask-image:url(${emblemUrl(id)})"></span>`;

// ---- the emblem this device plays under (remembered per device, Alex 2026-12-02)

const KEY = 'killcraft.emblem';

export function myEmblem(): EmblemId {
  try { const v = localStorage.getItem(KEY); return isEmblem(v) ? v : DEFAULT_EMBLEM; } catch { return DEFAULT_EMBLEM; }
}

export function setMyEmblem(id: EmblemId): void {
  try { localStorage.setItem(KEY, id); } catch { /* private mode: not remembered */ }
}

/** A row of emblem buttons (radios named `name`), the current one checked. */
export function emblemChoices(name: string, current: EmblemId, color = 'currentColor'): string {
  return `<div class="emblem-choices" role="radiogroup" aria-label="Emblem">${EMBLEM_IDS.map((id) =>
    `<label class="emblem-choice" title="${EMBLEMS[id].name}"><input type="radio" autocomplete="off" name="${name}" value="${id}"${id === current ? ' checked' : ''}>${emblemIcon(id, color)}</label>`).join('')}</div>`;
}
