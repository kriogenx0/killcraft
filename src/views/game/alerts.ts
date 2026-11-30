// Under-attack alerts (Alex, 2026-11-30: "When a unit is under attack, I want a box button I can click
// to see what's under attack"). Each alarm puts a small button over the map with a picture of what
// was hit; clicking it points the camera there. Alarms near one already showing merge into it (it
// flashes again and stays longer), at most MAX_SHOWN show at once, and each fades after a while.
import { TS } from '../../game/const.ts';
import { G, valid } from '../../game/state.ts';
import { UNIT } from '../../data/unit.ts';
import { BUILDING } from '../../data/building.ts';
import { ICON } from './render/icon.ts';
import { centerCam } from './view_state.ts';
import { stopFollow } from './follow_cam.ts';

/** how long an alert stays (ms), counted from its latest alarm; it fades over the last FADE_MS */
export const ALERT_MS = 12000;
const FADE_MS = 1500;
/** alarms this close (tiles) to one showing join it */
export const MERGE_TILES = 12;
export const MAX_SHOWN = 3;

export interface Alert { x: number; y: number; id: number; what: string; count: number; at: number; el?: HTMLButtonElement }

let box: HTMLElement | null = null;
let alerts: Alert[] = [];
let timer = 0;

/** What the alert says and pictures for what was hit. */
export function alertLabel(what: string): { name: string; text: string } {
  if (what === 'hail') return G.desert ? { name: 'Sandstorm', text: 'Sandstorm coming' } : { name: 'Hailstorm', text: 'Hailstorm coming' };
  if (what === 'flood') return { name: 'Flood', text: 'Flood coming' };
  if (what === 'meteor') return { name: 'Meteor shower', text: 'Meteor shower coming' };
  const u = UNIT[what as keyof typeof UNIT], b = BUILDING[what as keyof typeof BUILDING];
  if (u) return { name: u.name, text: `${u.name} under attack` };
  if (b) return { name: b.name, text: `${b.name} under attack` };
  return { name: 'Base', text: 'Under attack' };
}

/**
 * Add an alarm to the list: joined to a showing alert close by, or a new one in front (the oldest
 * dropped past MAX_SHOWN). Kept apart from the page so it can be tested.
 */
export function addAlert(list: Alert[], x: number, y: number, id: number, what: string, now: number): Alert[] {
  const live = list.filter((a) => now - a.at < ALERT_MS);
  const near = live.find((a) => Math.hypot(a.x - x, a.y - y) <= MERGE_TILES * TS);
  if (near) {
    Object.assign(near, { x, y, id, what: what || near.what, at: now });
    near.count++;
    return [near, ...live.filter((a) => a !== near)];
  }
  return [{ x, y, id, what, count: 1, at: now }, ...live].slice(0, MAX_SHOWN);
}

/** Where to look: what was hit if it still stands (it may have moved), otherwise where it was hit. */
function lookAt(a: Alert): void {
  const e = a.id >= 0 ? valid(a.id) : null;
  stopFollow();
  centerCam(e?.x ?? a.x, e?.y ?? a.y);
}

function draw(): void {
  if (!box) return;
  const now = performance.now();
  alerts = alerts.filter((a) => now - a.at < ALERT_MS);
  for (const el of [...box.children]) if (!alerts.some((a) => a.el === el)) el.remove();
  alerts.forEach((a, i) => {
    const { name, text } = alertLabel(a.what);
    if (!a.el) {
      a.el = document.createElement('button');
      a.el.type = 'button';
      a.el.className = 'attack-alert';
      a.el.addEventListener('click', () => lookAt(a));
      // a tap shouldn't also reach the map under it
      a.el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    }
    const pic = ICON[a.what];
    // a unit's picture is cropped in close so the figure fills the box; buildings show whole
    const html = `${pic ? `<span class="attack-alert-pic"><img class="attack-alert-img${a.what in UNIT ? ` attack-alert-img--${UNIT[a.what as keyof typeof UNIT].beast ? 'beast' : 'unit'}` : ''}" src="${pic}" alt=""></span>` : '<span class="attack-alert-pic attack-alert-pic--mark" aria-hidden="true">!</span>'}<span class="attack-alert-text">${text}</span>`;
    if (a.el.dataset.html !== html) { a.el.innerHTML = html; a.el.dataset.html = html; }
    a.el.title = `${text}: click to look (Space jumps to the latest)`;
    a.el.setAttribute('aria-label', `${text}. Look at the ${name.toLowerCase()}`);
    a.el.classList.toggle('attack-alert--fading', now - a.at > ALERT_MS - FADE_MS);
    // a fresh alarm flashes again
    if (a.el.dataset.at !== String(a.at)) {
      a.el.dataset.at = String(a.at);
      a.el.classList.remove('attack-alert--new');
      void a.el.offsetWidth;
      a.el.classList.add('attack-alert--new');
    }
    if (box!.children[i] !== a.el) box!.insertBefore(a.el, box!.children[i] ?? null);
  });
  box.hidden = !alerts.length;
  clearTimeout(timer);
  if (alerts.length) timer = window.setTimeout(draw, 250);
}

export function initAlerts(root: HTMLElement): void {
  box = root.querySelector<HTMLElement>('.attack-alerts');
  clearAlerts();
}

/** One of our things was hit (or a storm is on its way): show it. */
export function pushAlert(x: number, y: number, id = -1, what = ''): void {
  alerts = addAlert(alerts, x, y, id, what, performance.now());
  draw();
}

/** A new game: nothing to warn about. */
export function clearAlerts(): void {
  alerts = [];
  clearTimeout(timer);
  if (box) { box.replaceChildren(); box.hidden = true; }
}
