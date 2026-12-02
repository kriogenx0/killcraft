// Every sound in the game, made on the fly with Web Audio: no sound files to download or cache.
// Each recipe plays once into `out` (a gain + pan chain set up by sound.ts) starting at time `t`.
import { mulberry32 } from '../../../util/math.ts';

/** what a recipe gets: the context, where to send it, when to start, and a 0-1 dice of its own */
export interface Voice { ac: AudioContext; out: AudioNode; t: number; rnd: () => number }

/** The sound's own dice, so playing sounds never takes numbers from Math.random. */
const dice = mulberry32(0x50b1d);
export const rnd = (): number => dice();

let noiseBuf: AudioBuffer | null = null;
/** Two seconds of white noise, made once and shared by every hiss, crack and rumble. */
function noise(ac: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = dice() * 2 - 1;
  return noiseBuf;
}

/** A gain that rises over `a` seconds to `peak`, then dies away over `d` seconds; it ends the voice. */
function env(v: Voice, peak: number, a: number, d: number, at = 0): GainNode {
  const g = v.ac.createGain(), t = v.t + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.max(0.001, a));
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(v.out);
  return g;
}

/** A burst of noise through a filter, `f0` sliding to `f1` Hz. */
function hiss(v: Voice, o: { type: BiquadFilterType; f0: number; f1?: number; q?: number; peak: number; a?: number; d: number; at?: number; rate?: number }): void {
  const ac = v.ac, src = ac.createBufferSource(), f = ac.createBiquadFilter(), t = v.t + (o.at ?? 0), end = t + (o.a ?? 0.003) + o.d;
  src.buffer = noise(ac);
  src.playbackRate.value = o.rate ?? 1;
  f.type = o.type;
  f.Q.value = o.q ?? 0.8;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1 != null) f.frequency.exponentialRampToValueAtTime(o.f1, end);
  src.connect(f).connect(env(v, o.peak, o.a ?? 0.003, o.d, o.at));
  src.start(t, dice() * 1.5);
  src.stop(end + 0.05);
}

/** A tone sliding from `f0` to `f1` Hz. */
function tone(v: Voice, o: { type: OscillatorType; f0: number; f1?: number; peak: number; a?: number; d: number; at?: number; lp?: number }): void {
  const ac = v.ac, osc = ac.createOscillator(), t = v.t + (o.at ?? 0), end = t + (o.a ?? 0.005) + o.d;
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1 != null) osc.frequency.exponentialRampToValueAtTime(o.f1, end);
  const g = env(v, o.peak, o.a ?? 0.005, o.d, o.at);
  if (o.lp) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    osc.connect(f).connect(g);
  } else osc.connect(g);
  osc.start(t);
  osc.stop(end + 0.05);
}

const vary = (v: Voice, x: number, by = 0.12): number => x * (1 + (v.rnd() - 0.5) * 2 * by);

// ---- weapons ----

/** a rifle or pistol crack */
function shot(v: Voice): void {
  hiss(v, { type: 'highpass', f0: vary(v, 1400), peak: 0.55, d: 0.09 });
  hiss(v, { type: 'bandpass', f0: vary(v, 700), q: 1.2, peak: 0.4, d: 0.14 });
  tone(v, { type: 'sine', f0: vary(v, 160), f1: 50, peak: 0.45, d: 0.08 });
}

/** a machine gun round: short and dry, played often */
function mg(v: Voice): void {
  hiss(v, { type: 'bandpass', f0: vary(v, 1100), q: 0.9, peak: 0.4, d: 0.05 });
  tone(v, { type: 'sine', f0: vary(v, 120), f1: 55, peak: 0.3, d: 0.05 });
}

/** a tank or ship gun */
function cannon(v: Voice): void {
  tone(v, { type: 'sine', f0: vary(v, 110), f1: 35, peak: 0.9, d: 0.35 });
  hiss(v, { type: 'lowpass', f0: 2200, f1: 300, peak: 0.7, d: 0.35 });
  hiss(v, { type: 'highpass', f0: 2500, peak: 0.25, d: 0.05 });
}

/** a howitzer or Big Bertha: a deep boom that rolls on */
function bigCannon(v: Voice): void {
  tone(v, { type: 'sine', f0: vary(v, 80), f1: 25, peak: 1, d: 0.8 });
  hiss(v, { type: 'lowpass', f0: 1600, f1: 120, peak: 0.85, d: 0.9 });
  hiss(v, { type: 'highpass', f0: 2000, peak: 0.3, d: 0.07 });
}

/** a rocket or missile leaving its tube */
function rocket(v: Voice): void {
  hiss(v, { type: 'bandpass', f0: 600, f1: vary(v, 2600), q: 1.5, peak: 0.45, a: 0.04, d: 0.5 });
  tone(v, { type: 'sine', f0: 90, f1: 40, peak: 0.35, d: 0.12 });
}

/** a bomb falling away from a plane: a whistle dropping in pitch */
function bomb(v: Voice): void {
  tone(v, { type: 'sine', f0: vary(v, 1500), f1: 500, peak: 0.15, a: 0.1, d: 0.7 });
}

/** a bowstring, crossbow or ballista */
function bow(v: Voice, heavy = false): void {
  tone(v, { type: 'triangle', f0: vary(v, heavy ? 160 : 320), f1: heavy ? 70 : 140, peak: 0.45, d: heavy ? 0.18 : 0.1 });
  hiss(v, { type: 'bandpass', f0: vary(v, heavy ? 1500 : 2800), f1: 900, q: 2, peak: 0.3, a: 0.01, d: heavy ? 0.25 : 0.16 });
}

/** a catapult arm or a hurled rock: a creak and a heavy swing */
function catapult(v: Voice): void {
  tone(v, { type: 'sawtooth', f0: vary(v, 90), f1: 60, peak: 0.15, a: 0.02, d: 0.15, lp: 600 });
  hiss(v, { type: 'bandpass', f0: 300, f1: 900, q: 1.2, peak: 0.35, a: 0.08, d: 0.25, at: 0.05 });
  tone(v, { type: 'sine', f0: 70, f1: 40, peak: 0.55, d: 0.15, at: 0.12 });
}

/** a blade swung through the air */
function swish(v: Voice, heavy = false): void {
  hiss(v, { type: 'bandpass', f0: vary(v, heavy ? 1800 : 3500), f1: heavy ? 400 : 900, q: 2.5, peak: heavy ? 0.5 : 0.4, a: 0.04, d: heavy ? 0.22 : 0.14 });
}

/** steel on steel */
function clang(v: Voice): void {
  const f = vary(v, 1300, 0.2);
  for (const [m, p] of [[1, 0.18], [2.76, 0.1], [5.4, 0.06]] as const) tone(v, { type: 'sine', f0: f * m, peak: p, d: 0.35 });
  hiss(v, { type: 'highpass', f0: 3000, peak: 0.2, d: 0.03 });
}

/** a claw, bite, hoof or club landing */
function maul(v: Voice, heavy = false): void {
  tone(v, { type: 'sine', f0: vary(v, heavy ? 90 : 170), f1: heavy ? 35 : 70, peak: heavy ? 0.8 : 0.5, d: heavy ? 0.3 : 0.12 });
  hiss(v, { type: 'lowpass', f0: heavy ? 900 : 1800, peak: heavy ? 0.5 : 0.35, d: heavy ? 0.2 : 0.08 });
}

/** a sting: a quick buzz */
function sting(v: Voice): void {
  tone(v, { type: 'sawtooth', f0: vary(v, 220), f1: 260, peak: 0.12, a: 0.02, d: 0.15, lp: 1800 });
}

/** a flame, fireball or dragon's breath */
function flame(v: Voice, big = false): void {
  hiss(v, { type: 'lowpass', f0: big ? 900 : 1400, f1: big ? 300 : 500, peak: big ? 0.6 : 0.45, a: 0.06, d: big ? 0.6 : 0.35, rate: 0.7 });
  hiss(v, { type: 'bandpass', f0: 2500, q: 0.6, peak: 0.12, a: 0.03, d: big ? 0.5 : 0.3 });
}

/** a crackle of lightning or an energy beam */
function zap(v: Voice): void {
  hiss(v, { type: 'highpass', f0: 2200, peak: 0.55, d: 0.12, rate: 0.5 });
  tone(v, { type: 'sawtooth', f0: vary(v, 1800), f1: 200, peak: 0.12, d: 0.2, lp: 4000 });
}

/** a spell or other magic flying off: a shimmering chime */
function magic(v: Voice, f = 660): void {
  const base = vary(v, f, 0.1);
  for (const [m, at] of [[1, 0], [1.5, 0.05], [2, 0.1]] as const) tone(v, { type: 'sine', f0: base * m, f1: base * m * 1.06, peak: 0.12, a: 0.02, d: 0.4, at });
  hiss(v, { type: 'bandpass', f0: 4000, f1: 6000, q: 3, peak: 0.08, a: 0.05, d: 0.3 });
}

// ---- blasts and deaths ----

/** an explosion: `size` 0 (a pop) to 1 (a building going up) */
function boom(v: Voice, size: number): void {
  const len = 0.25 + size * 1.1;
  tone(v, { type: 'sine', f0: vary(v, 90 - size * 40), f1: 22, peak: 0.6 + size * 0.4, d: len * 0.7 });
  hiss(v, { type: 'lowpass', f0: 2400 - size * 1200, f1: 90, peak: 0.6 + size * 0.35, a: 0.004, d: len });
  hiss(v, { type: 'bandpass', f0: 500, f1: 150, q: 0.7, peak: 0.25, a: 0.05, d: len * 1.2, at: 0.04, rate: 0.6 });
}

/** a heavy stone landing: dust and thud, no fire */
function thud(v: Voice): void {
  tone(v, { type: 'sine', f0: vary(v, 75), f1: 30, peak: 0.8, d: 0.3 });
  hiss(v, { type: 'lowpass', f0: 800, f1: 150, peak: 0.5, d: 0.35 });
}

/** a soldier going down: a short cry through a vocal filter */
function cry(v: Voice, low = false): void {
  const ac = v.ac, osc = ac.createOscillator(), f = ac.createBiquadFilter(), f2 = ac.createBiquadFilter();
  const p = vary(v, low ? 110 : 190, 0.2), t = v.t, d = vary(v, 0.28, 0.25);
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(p * 1.15, t);
  osc.frequency.exponentialRampToValueAtTime(p * 0.7, t + d);
  f.type = 'bandpass'; f.Q.value = 5; f.frequency.setValueAtTime(vary(v, 750), t); f.frequency.exponentialRampToValueAtTime(500, t + d);
  f2.type = 'bandpass'; f2.Q.value = 6; f2.frequency.value = vary(v, 1200);
  const g = env(v, 0.5, 0.02, d);
  osc.connect(f).connect(g);
  osc.connect(f2).connect(g);
  osc.start(t);
  osc.stop(t + d + 0.1);
}

/** a beast or demon dying: a low growl */
function roar(v: Voice): void {
  tone(v, { type: 'sawtooth', f0: vary(v, 95), f1: 45, peak: 0.4, a: 0.05, d: 0.7, lp: 700 });
  hiss(v, { type: 'lowpass', f0: 600, f1: 200, peak: 0.3, a: 0.05, d: 0.6, rate: 0.5 });
}

/** a building falling in */
function collapse(v: Voice): void {
  hiss(v, { type: 'lowpass', f0: 500, f1: 60, peak: 0.9, a: 0.05, d: 1.8, rate: 0.6 });
  tone(v, { type: 'sine', f0: 60, f1: 25, peak: 0.6, a: 0.05, d: 1.2 });
  for (let i = 0; i < 4; i++) hiss(v, { type: 'bandpass', f0: vary(v, 700, 0.4), q: 1.5, peak: 0.25, d: 0.12, at: 0.15 + i * 0.22 * (0.6 + v.rnd()) });
}

/** a meteor coming down: a rushing roar */
function fall(v: Voice): void {
  hiss(v, { type: 'bandpass', f0: 3000, f1: 400, q: 1, peak: 0.35, a: 0.4, d: 0.6 });
}

/** thunder far off */
function thunder(v: Voice): void {
  hiss(v, { type: 'lowpass', f0: 380, f1: 60, peak: 0.6, a: 0.25, d: 3.2, rate: 0.35 });
  hiss(v, { type: 'lowpass', f0: 900, f1: 150, peak: 0.3, a: 0.01, d: 0.6, rate: 0.5, at: 0.1 });
}

// ---- the player's own screen ----

/** units picked */
function select(v: Voice): void {
  tone(v, { type: 'triangle', f0: 880, f1: 1100, peak: 0.12, d: 0.06 });
}

/** an order given: two quick notes */
function order(v: Voice, attack = false): void {
  const f = attack ? 440 : 660;
  tone(v, { type: 'triangle', f0: f, peak: 0.12, d: 0.06 });
  tone(v, { type: 'triangle', f0: attack ? f * 0.75 : f * 1.335, peak: 0.12, d: 0.08, at: 0.07 });
}

/** a building site laid down: a mallet knock */
function place(v: Voice): void {
  tone(v, { type: 'sine', f0: 220, f1: 120, peak: 0.4, d: 0.1 });
  hiss(v, { type: 'bandpass', f0: 1200, q: 2, peak: 0.2, d: 0.05 });
}

const NOTE = (n: number): number => 440 * 2 ** (n / 12);
/** a few notes one after another (semitones from A440), with a bell-ish tone */
function tune(v: Voice, notes: number[], gap: number, len: number, peak = 0.14, type: OscillatorType = 'triangle'): void {
  notes.forEach((n, i) => {
    tone(v, { type, f0: NOTE(n), peak, d: len, at: i * gap });
    tone(v, { type: 'sine', f0: NOTE(n + 12), peak: peak * 0.3, d: len * 0.7, at: i * gap });
  });
}

/** a horn call: the base is under attack */
function alarm(v: Voice): void {
  for (const [n, at] of [[-5, 0], [-5, 0.32]] as const) {
    tone(v, { type: 'sawtooth', f0: NOTE(n), peak: 0.16, a: 0.04, d: 0.26, at, lp: 1400 });
    tone(v, { type: 'sawtooth', f0: NOTE(n + 7), peak: 0.1, a: 0.04, d: 0.26, at, lp: 1400 });
  }
}

/** something can't be done */
function deny(v: Voice): void {
  tone(v, { type: 'square', f0: 150, peak: 0.07, d: 0.12, lp: 900 });
  tone(v, { type: 'square', f0: 120, peak: 0.07, d: 0.14, at: 0.12, lp: 900 });
}

export const SOUNDS = {
  shot, mg, cannon, bigCannon, rocket, bomb,
  bow: (v: Voice) => bow(v), ballista: (v: Voice) => bow(v, true), catapult,
  sword: (v: Voice) => swish(v), axe: (v: Voice) => swish(v, true), clang,
  claw: (v: Voice) => maul(v), club: (v: Voice) => maul(v, true), sting,
  flame: (v: Voice) => flame(v), dragon: (v: Voice) => flame(v, true), zap,
  magic: (v: Voice) => magic(v), spell: (v: Voice) => magic(v, 880), hex: (v: Voice) => magic(v, 330),
  pop: (v: Voice) => boom(v, 0), boom: (v: Voice) => boom(v, 0.45), blast: (v: Voice) => boom(v, 1),
  thud, cry, groan: (v: Voice) => cry(v, true), roar, collapse, fall, thunder,
  select, order: (v: Voice) => order(v), attack: (v: Voice) => order(v, true), place,
  built: (v: Voice) => tune(v, [3, 7, 10], 0.09, 0.35),
  ready: (v: Voice) => tune(v, [7, 12], 0.08, 0.25, 0.1),
  research: (v: Voice) => tune(v, [0, 4, 7, 12], 0.08, 0.45, 0.12, 'sine'),
  age: (v: Voice) => tune(v, [-5, 0, 4, 7, 12], 0.12, 0.6, 0.15),
  alarm, deny,
  victory: (v: Voice) => tune(v, [0, 4, 7, 12, 7, 12, 16], 0.16, 0.8, 0.16),
  defeat: (v: Voice) => tune(v, [7, 3, 0, -2, -5], 0.28, 1, 0.14, 'sine'),
};
export type SoundName = keyof typeof SOUNDS;
