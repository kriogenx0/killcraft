// Sound effects: battle sounds placed by where they happen on screen, the player's own clicks and
// news, and rain. All made by synth.ts. Sound on/off and volume are remembered on this device.
import { G, hooks, type Ent } from '../../../game/state.ts';
import { MW, TS } from '../../../game/const.ts';
import { armorOf } from '../../../game/combat.ts';
import { WEAPON, type WeaponType } from '../../../data/weapon.ts';
import { UNIT, type UnitType } from '../../../data/unit.ts';
import { clamp } from '../../../util/math.ts';
import { V } from '../view_state.ts';
import { rnd, SOUNDS, type SoundName } from './synth.ts';

const ON_KEY = 'killcraft.sound', VOL_KEY = 'killcraft.volume';
const load = <T>(f: () => T, fallback: T): T => { try { return f(); } catch { return fallback; } };

export const sound = {
  on: load(() => localStorage.getItem(ON_KEY) !== '0', true),
  volume: load(() => { const v = Number(localStorage.getItem(VOL_KEY) ?? 0.7); return Number.isFinite(v) ? clamp(v, 0, 1) : 0.7; }, 0.7),
};

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let rain: { gain: GainNode } | null = null;

const level = (): number => (sound.on ? sound.volume * sound.volume : 0); // a curve that sounds even across the slider

/** The audio context, made on first use (browsers only let it play after a tap or key). */
function context(): AudioContext | null {
  if (ac) return ac;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try { ac = new Ctor(); } catch { return null; }
  master = ac.createGain();
  master.gain.value = level();
  // a gentle limiter, so a big fight gets loud but never clips
  const limit = ac.createDynamicsCompressor();
  limit.threshold.value = -14; limit.knee.value = 10; limit.ratio.value = 6; limit.attack.value = 0.003; limit.release.value = 0.25;
  master.connect(limit).connect(ac.destination);
  return ac;
}

/** Wake the audio up from inside a tap or key press (phones keep it silent until then). */
function unlock(): void {
  if (!sound.on) return;
  const c = context();
  if (!c || c.state === 'running') return;
  void c.resume().catch(() => {});
  // iOS also wants something actually played inside the gesture
  const b = c.createBufferSource();
  b.buffer = c.createBuffer(1, 1, 22050);
  b.connect(c.destination);
  b.start(0);
}

export function setSoundOn(on: boolean): void {
  sound.on = on;
  try { localStorage.setItem(ON_KEY, on ? '1' : '0'); } catch { /* private mode: it just isn't remembered */ }
  if (on) unlock();
  if (master && ac) master.gain.setTargetAtTime(level(), ac.currentTime, 0.02);
}

export function setVolume(v: number): void {
  sound.volume = clamp(v, 0, 1);
  try { localStorage.setItem(VOL_KEY, String(sound.volume)); } catch { /* private mode */ }
  if (master && ac) master.gain.setTargetAtTime(level(), ac.currentTime, 0.02);
}

// ---- keeping a big fight from turning into noise ----

/** voices of each sound allowed per window, and the window (s) */
const LIMIT: Partial<Record<SoundName, number>> = { mg: 3, shot: 4, sword: 3, axe: 2, claw: 3, clang: 2, cry: 2, groan: 1, pop: 3, boom: 2, blast: 1, collapse: 1, flame: 2, dragon: 1, zap: 2, bow: 3, ballista: 2, cannon: 2, bigCannon: 2, rocket: 2, bomb: 2, thud: 2, sting: 2, select: 1, order: 1, attack: 1 };
const WINDOW = 0.12;
const MAX_VOICES = 24;
const recent = new Map<SoundName, number[]>();
/** when each playing voice ends, to count what's sounding now */
let ends: number[] = [];

function allowed(name: SoundName, now: number): boolean {
  ends = ends.filter((t) => t > now);
  if (ends.length >= MAX_VOICES) return false;
  const times = (recent.get(name) ?? []).filter((t) => t > now - WINDOW);
  if (times.length >= (LIMIT[name] ?? 2)) { recent.set(name, times); return false; }
  times.push(now);
  recent.set(name, times);
  return true;
}

/** how many times each sound has played this visit (for tests and a curious console) */
export const heard = new Map<SoundName, number>();

/** how long a voice is counted as sounding (s) */
const LEN: Partial<Record<SoundName, number>> = { bigCannon: 0.9, blast: 1.4, collapse: 2, thunder: 3.5, victory: 2, defeat: 2.2, age: 1.2, roar: 0.8 };

/** Play a sound now: `gain` 0-1, `pan` -1 (left) to 1 (right). */
function play(name: SoundName, gain = 1, pan = 0): void {
  if (!sound.on || gain < 0.02 || document.hidden) return;
  const c = context();
  if (!c || !master || c.state !== 'running') return;
  const now = c.currentTime;
  if (!allowed(name, now)) return;
  const g = c.createGain();
  g.gain.value = gain;
  let out: AudioNode = g;
  if (pan && c.createStereoPanner) {
    const p = c.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p);
    out = p;
  }
  out.connect(master);
  SOUNDS[name]({ ac: c, out: g, t: now + 0.005, rnd });
  heard.set(name, (heard.get(name) ?? 0) + 1);
  const len = LEN[name] ?? 0.5;
  ends.push(now + len);
  // let go of the chain once it's quiet
  setTimeout(() => { try { out.disconnect(); } catch { /* already gone */ } }, (len + 0.3) * 1000);
}

/**
 * How loud a sound at a spot (px) is from where the camera looks, and where it sits left to right.
 * Full at the middle of the screen, fading past its edges; quieter zoomed out. null: not heard at all.
 */
export function placeSound(x: number, y: number): { gain: number; pan: number } | null {
  if (!G.reveal && G.vis[clamp(Math.floor(y / TS), 0, G.mh - 1) * MW + clamp(Math.floor(x / TS), 0, MW - 1)] !== 2) return null; // under fog: not heard
  const c = V.cam, r = Math.max(6, c.dist) * TS * 0.75;
  const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy);
  const near = clamp(1 - (d - r * 0.6) / (r * 1.6), 0, 1);
  if (near <= 0) return null;
  const zoom = clamp(Math.sqrt(17 / Math.max(6, c.dist)), 0.55, 1.15);
  // across the screen: the camera's right is (cos yaw, -sin yaw) on the map
  const across = dx * Math.cos(c.yaw) - dy * Math.sin(c.yaw);
  return { gain: near * near * zoom, pan: clamp(across / r, -1, 1) * 0.7 };
}

/** A battle sound at a spot on the map. */
export function soundAt(name: SoundName, x: number, y: number, gain = 1): void {
  if (!sound.on || !V.started) return;
  const p = placeSound(x, y);
  if (p) play(name, gain * p.gain, p.pan);
}

/** the screen's own sounds are made soft in synth.ts: lifted here so they sit over a fight */
const UI_BOOST = 2;

/** A sound of the player's own screen (clicks, news): no place, never under fog. */
export function uiSound(name: SoundName, gain = 1): void {
  if (V.started && !G.demo) play(name, gain * UI_BOOST);
}

// ---- what each weapon sounds like ----

const WEAPON_SOUND: Partial<Record<WeaponType, [SoundName, number]>> = {
  rifle: ['shot', 0.5], lmg: ['shot', 0.45], dronegun: ['mg', 0.4], pillboxmg: ['mg', 0.55], planegun: ['mg', 0.5], hornetgun: ['mg', 0.45], boatgun: ['mg', 0.5], hexrifle: ['shot', 0.5],
  mg: ['mg', 0.55], minigun: ['mg', 0.6],
  cannon: ['cannon', 0.7], heavycannon: ['cannon', 0.85], turretcannon: ['cannon', 0.7], navalcannon: ['cannon', 0.8], navalgun: ['cannon', 0.85], carriergun: ['cannon', 0.6], flak: ['cannon', 0.5],
  howitzer: ['bigCannon', 0.9], bertha: ['bigCannon', 1],
  rocket: ['rocket', 0.6], atmissile: ['rocket', 0.65], missile: ['rocket', 0.6], aam: ['rocket', 0.5], cruisemissile: ['rocket', 0.8], torpedo: ['rocket', 0.4],
  bomb: ['bomb', 0.7], jetbomb: ['bomb', 0.7],
  crossbow: ['bow', 0.6], centaurbow: ['bow', 0.55], shipbow: ['bow', 0.6], ballista: ['ballista', 0.75],
  catapult: ['catapult', 0.8], hurl: ['catapult', 0.8],
  sword: ['sword', 0.6], lance: ['sword', 0.6], wraithlance: ['sword', 0.6], hellblade: ['sword', 0.7], pick: ['sword', 0.4],
  greataxe: ['axe', 0.7], axe: ['axe', 0.7],
  talons: ['claw', 0.55], hoof: ['claw', 0.55], griffclaw: ['claw', 0.6], lionclaw: ['claw', 0.6], sphinxclaw: ['claw', 0.6], fiendclaw: ['claw', 0.65], hydrabite: ['claw', 0.65], peck: ['claw', 0.4], thyrsus: ['claw', 0.5],
  quake: ['club', 1],
  sting: ['sting', 0.6], beesting: ['sting', 0.35],
  flamethrower: ['flame', 0.6], fireball: ['flame', 0.6], impfire: ['flame', 0.5], hellfire: ['flame', 0.7], chimerafire: ['dragon', 0.7], phoenixfire: ['dragon', 0.7], dragonfire: ['dragon', 0.85], drakefire: ['dragon', 0.75], meteor: ['dragon', 0.7],
  lightning: ['zap', 0.6], starbeam: ['zap', 0.55], railgun: ['zap', 0.75], gaze: ['hex', 0.5],
  tidal: ['magic', 0.55], plague: ['hex', 0.55], tar: ['hex', 0.5],
};
const BY_PROJ: Record<string, SoundName> = { bullet: 'shot', shell: 'cannon', rocket: 'rocket', bolt: 'bow', boulder: 'catapult', orb: 'magic', melee: 'sword' };

function weaponSound(s: Ent, w: string, t: Ent): void {
  const def = WEAPON[w as WeaponType];
  if (!def) return;
  const [name, gain] = WEAPON_SOUND[w as WeaponType] ?? [BY_PROJ[def.proj] ?? 'shot', 0.5];
  soundAt(name, s.x, s.y, gain);
  // steel ringing off armor, vehicles and walls
  if (def.proj === 'melee' && (name === 'sword' || name === 'axe') && armorOf(t) !== 'none' && armorOf(t) !== 'light') soundAt('clang', t.x, t.y, 0.5);
}

function deathSound(e: Ent): void {
  if (e.kind === 'bld') { soundAt('collapse', e.x, e.y, 0.9); return; }
  if (e.kind !== 'unit') return;
  const def = UNIT[e.type as UnitType];
  if (!def) return;
  // machines blow up (explosion() makes that sound); living things cry out or roar
  if (def.cls !== 'infantry') return;
  if (def.beast || def.demon || e.wild) soundAt('roar', e.x, e.y, 0.7);
  else soundAt(rnd() < 0.3 ? 'groan' : 'cry', e.x, e.y, 0.45);
}

/** a message for the player, as a sound */
function newsSound(msg: string): void {
  if (/age reached/.test(msg)) uiSound('age', 0.8);
  else if (/researched|upgraded to/.test(msg)) uiSound('research', 0.8);
  else if (/ complete$/.test(msg)) uiSound('built', 0.8);
  else if (/ ready$|hatched|captured!/.test(msg)) uiSound('ready', 0.7);
  else if (/^(Not enough|Cannot|Needs|No |Only |Queue full|Already|Too close|Build it on|Build an)/.test(msg)) uiSound('deny', 0.8);
}

// ---- rain ----

function rainLoop(c: AudioContext): { gain: GainNode } {
  const src = c.createBufferSource(), len = c.sampleRate * 3, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  // a patter of drops over a soft hiss
  for (let i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * 0.35;
  for (let k = 0; k < 900; k++) {
    const at = Math.floor(rnd() * (len - 400)), a = 0.3 + rnd() * 0.7;
    for (let j = 0; j < 300; j++) d[at + j] += (rnd() * 2 - 1) * a * Math.exp(-j / 40);
  }
  src.buffer = buf;
  src.loop = true;
  const hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), gain = c.createGain();
  hp.type = 'highpass'; hp.frequency.value = 400;
  lp.type = 'lowpass'; lp.frequency.value = 5000;
  gain.gain.value = 0;
  src.connect(hp).connect(lp).connect(gain).connect(master!);
  src.start();
  return { gain };
}

let thunderT = 0;

/** Each frame: rain gets louder and softer with the weather, and goes quiet while paused. */
export function updateSound(dt: number): void {
  const c = ac;
  if (!c || !master || c.state !== 'running' || !sound.on) return;
  const w = G.weather, quiet = !V.started || V.paused || G.over;
  const wet = quiet || !w ? 0 : w.rain;
  if (wet > 0.02 && !rain) rain = rainLoop(c);
  if (rain) rain.gain.gain.setTargetAtTime(wet * 0.22, c.currentTime, 0.4);
  // now and then a roll of thunder in a downpour or under a hailstorm
  if (!quiet && w && (wet > 0.7 || w.storms.length)) {
    thunderT -= dt;
    if (thunderT <= 0) {
      thunderT = 18 + rnd() * 40;
      play('thunder', 0.35 + rnd() * 0.3, (rnd() - 0.5) * 1.2);
    }
  } else thunderT = 5 + rnd() * 10;
}

let installed = false;

/** Listen to the game for sounds, and wake the audio up on the first tap or key. */
export function initSound(): void {
  if (installed) return;
  installed = true;
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!ac) return;
    if (document.hidden) void ac.suspend().catch(() => {});
    else if (sound.on) void ac.resume().catch(() => {});
  });
  // the game may have started from a tap that already happened: try now
  if (navigator.userActivation?.hasBeenActive) unlock();

  const { fired, killed, notify, alert } = hooks;
  hooks.fired = (s, w, t) => { fired(s, w, t); weaponSound(s, w, t); };
  hooks.killed = (e) => { killed(e); deathSound(e); };
  hooks.notify = (team, msg) => { notify(team, msg); if (team === V.team) newsSound(msg); };
  let alarmT = -99;
  hooks.alert = (team, x, y, id, what) => {
    alert(team, x, y, id, what);
    // the horn sounds at most every few seconds, and not for a fight already on screen
    if (team !== V.team || performance.now() / 1000 - alarmT < 8) return;
    const p = placeSound(x, y);
    if (p && p.gain > 0.5) return;
    alarmT = performance.now() / 1000;
    uiSound('alarm', 0.7);
  };
  hooks.sfx = (kind, x, y, size = 0) => {
    if (kind === 'explosion') soundAt(size >= 40 ? 'blast' : size >= 16 ? 'boom' : 'pop', x, y, clamp(0.45 + size / 60, 0.45, 1));
    else if (kind === 'impact') soundAt('thud', x, y, 0.8);
    else if (kind === 'spell') soundAt('spell', x, y, 0.6);
    else if (kind === 'meteor') soundAt('fall', x, y, 0.7);
  };
}
