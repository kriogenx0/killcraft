// The map picker (Alex, 2026-11-30: "Make map selector expand and show thumbnails"): a button showing
// the chosen map's picture and name that opens into a grid of every map, grouped by play style, each with a
// thumbnail drawn from the map itself (virtual:map-thumbs, made at build time). It drives a hidden
// <select> of the same maps, so the screens that use it (new game, online room) keep reading and
// setting that select as before; call refresh() after setting its value in code.
import { MAPS, MAP_STYLES, RANDOM_MAP, isMapId, mapGroups } from '../../data/setup.ts';

let thumbs: Promise<Record<string, string>> | null = null;
const loadThumbs = () => (thumbs ??= import('virtual:map-thumbs').then((m) => m.default).catch((): Record<string, string> => ({})));

const nameOf = (v: string) => (isMapId(v) ? MAPS[v].name : RANDOM_MAP.name);
const thumb = (v: string) => `<span class="map-thumb${v === 'random' ? ' map-thumb--random' : ''}" data-thumb="${v}">${v === 'random' ? '?' : ''}</span>`;
const card = (v: string, m: { name: string; desc: string }) =>
  `<button type="button" class="map-card" data-map="${v}" title="${m.desc}" role="option">${thumb(v)}<span class="map-card-name">${m.name}</span></button>`;

/** The picker's markup, put in place of the old map <select> (it holds that select, hidden). */
export const mapPickerMarkup = (selectAttrs: string, options: string): string => `
  <div class="map-picker">
    <select ${selectAttrs} hidden tabindex="-1">${options}</select>
    <button type="button" class="map-picker-toggle" aria-expanded="false" aria-haspopup="listbox">
      <span class="map-picker-current"></span><span class="map-picker-name"></span><span class="map-picker-caret" aria-hidden="true">▾</span>
    </button>
  </div>`;

/** The grid of maps, placed (by the screen) where it has the full width: Random, then each play style's maps. */
export const mapGridMarkup = (): string => `
  <div class="map-grid" role="listbox" aria-label="Maps" hidden>
    <button type="button" class="map-card map-card--wide" data-map="random" title="${RANDOM_MAP.desc}" role="option">${thumb('random')}<span class="map-card-name">${RANDOM_MAP.name}<small>${RANDOM_MAP.desc}</small></span></button>
    ${mapGroups().map(([label, ids]) => `<p class="map-grid-label">${label}<small>${MAP_STYLES.find((g) => g.name === label)?.desc ?? ''}</small></p><div class="map-grid-cards">${ids.map((id) => card(id, MAPS[id])).join('')}</div>`).join('')}
  </div>`;

export interface MapPicker { refresh(): void; close(): void }

/** Wire up a picker and its grid. */
export function mountMapPicker(picker: HTMLElement, grid: HTMLElement): MapPicker {
  const sel = picker.querySelector('select') as HTMLSelectElement, toggle = picker.querySelector('.map-picker-toggle') as HTMLButtonElement;
  const current = picker.querySelector('.map-picker-current') as HTMLElement, name = picker.querySelector('.map-picker-name') as HTMLElement;
  const paint = (root: HTMLElement) => void loadThumbs().then((t) => {
    for (const el of root.querySelectorAll<HTMLElement>('[data-thumb]')) {
      const url = t[el.dataset.thumb ?? ''];
      if (url) el.style.backgroundImage = `url("${url}")`;
    }
  });
  const open = (on: boolean) => {
    grid.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
    picker.classList.toggle('map-picker--open', on);
    if (on) {
      // the chosen map in view inside the grid, then the whole grid in view on the screen
      const chosen = grid.querySelector<HTMLElement>('.map-card--chosen');
      grid.scrollTop = chosen ? Math.max(0, chosen.offsetTop - grid.clientHeight / 2 + chosen.offsetHeight / 2) : 0;
      chosen?.focus({ preventScroll: true });
      requestAnimationFrame(() => grid.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }
  };
  const refresh = () => {
    const v = sel.value;
    current.innerHTML = thumb(v);
    name.textContent = nameOf(v);
    toggle.disabled = sel.disabled;
    if (sel.disabled) open(false);
    for (const c of grid.querySelectorAll<HTMLElement>('.map-card')) {
      c.classList.toggle('map-card--chosen', c.dataset.map === v);
      c.setAttribute('aria-selected', String(c.dataset.map === v));
    }
    paint(picker);
  };
  toggle.addEventListener('click', () => open(!!grid.hidden));
  grid.addEventListener('click', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('.map-card');
    if (!c?.dataset.map) return;
    open(false);
    toggle.focus({ preventScroll: true });
    if (sel.value === c.dataset.map) return;
    sel.value = c.dataset.map;
    refresh();
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  grid.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); open(false); toggle.focus(); } });
  paint(grid);
  refresh();
  return { refresh, close: () => open(false) };
}
