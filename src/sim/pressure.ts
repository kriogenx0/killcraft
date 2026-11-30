// Pressure simulator: plays one-against-one games with a computer stand-in for the person (side 0) against
// each difficulty, and measures what the person lives through: how long they're short of ore or wood,
// when the computer first comes at their base, and how often it comes back.
//
//   npm run pressure -- --games 12 --levels easy,normal,hard --max 1800 --json out.json
//
// The stand-in ("player" below) plays like a steady person rather than a computer level: full speed
// (a person's Barracks and building sites run at pace 1), a modest economy, and it attacks late and in
// one big push, so the computer has room to come at it. A game is set up as a real 1v1 vs the computer:
// two Workers each, standard resources, storms, the computer's head start (Brutal only).
//
// An attack on the person is the computer's troops firing on the person's buildings, Workers, or
// anything on the person's half of the map; shots less than GAP seconds apart are one attack.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { G, hooks, unitDef, type Ent } from '../game/state.ts';
import { STEP, TS } from '../game/const.ts';
import { ais, setAiLevel } from '../game/ai.ts';
import { AI_LEVEL, START_ARMY, type AiLevel, type Difficulty } from '../data/setup.ts';
import { alive, initWorld, update } from '../game/world.ts';
import { mulberry32 } from '../util/math.ts';

/** The person's stand-in: a steady player at full speed who builds up and pushes once, late. */
const PLAYER: AiLevel = {
  ...AI_LEVEL.normal, name: 'Player', think: 1.5, firstWave: 12, waveStep: 4, firstAttack: 720, workers: 3, maxWorkers: 12, sites: 2, queue: 2, armyCap: 35, defendRange: 14, pace: 1,
};
(AI_LEVEL as Record<string, AiLevel>).player = PLAYER;

const GAP = 30, MIN_TROOPS = 2;
/** Short of ore: can't pay for a Footman (175). Short of wood: can't pay for a Crossbowman's 30. */
const BROKE_ORE = 175, BROKE_WOOD = 30;
/** the first minutes are the build-up, where everyone spends the start money down */
const FROM = 180;

interface Job { seed: number; level: Difficulty; maxSeconds: number }

export interface PressureGame {
  seed: number;
  level: Difficulty;
  length: number;
  /** 0 = the person's stand-in won, 1 = the computer, -1 nobody by the time limit */
  winner: number;
  /** share of seconds from FROM on that each side spent short of ore, of wood, of either */
  brokeOre: number[];
  brokeWood: number[];
  broke: number[];
  /** ore, wood and oil gathered per minute, each side, over the game */
  orePerMin: number[];
  woodPerMin: number[];
  oilPerMin: number[];
  /** attacks on the person's base: start time, length and how many computer troops fired */
  attacks: { t: number; len: number; troops: number }[];
  /** share of the person's game (from FROM on) with the computer's troops shooting at them */
  underFire: number;
  /** longest spell (seconds) from the first attack on with no attack going on */
  quiet: number;
  /** the person's attacks on the computer's base, the same way */
  pushes: { t: number; len: number; troops: number }[];
  /** the person's ore in the bank each minute */
  bank: number[];
  /** game seconds when each side reached the Industrial and the Modern age */
  ageAt: (number | null)[][];
}

export function playPressure({ seed, level, maxSeconds }: Job): PressureGame {
  const prevHooks = { ...hooks }, prevRandom = Math.random;
  Math.random = mulberry32(seed ^ 0x5eed);
  hooks.error = () => {};
  G.headless = true;
  initWorld(seed, 2, { units: START_ARMY.workers.units, weather: 'storms' });
  Object.assign(G, { demo: false, visualOnly: false, viewer: -1, human: [false, false], reveal: false });
  ais[0].on = true; ais[1].on = true;
  setAiLevel('player' as Difficulty, 0);
  setAiLevel(level, 1);
  const bonus = AI_LEVEL[level].bonus;
  if (bonus !== 1) { G.credits[1] = Math.round(G.credits[1] * bonus); G.wood[1] = Math.round(G.wood[1] * bonus); }
  const gathered = [{ ore: 0, wood: 0, oil: 0 }, { ore: 0, wood: 0, oil: 0 }];
  hooks.income = (t, a) => { if (gathered[t]) gathered[t].ore += a; };
  hooks.gain = (t, _x, _y, kind, a) => { if (gathered[t] && kind !== 'ore' && kind !== 'aether') gathered[t][kind] += a; };
  const homeOf = (t: number) => G.ents.find((e) => !e.dead && e.team === t && e.type === 'yard');
  // shots fired into each side's base: [attacker side][victim side]
  const shots: { t: number; id: number }[][] = [[], []];
  hooks.fired = (s: Ent, _w: string, v: Ent) => {
    if (s.team < 0 || v.team < 0 || s.team === v.team || s.team > 1 || v.team > 1) return;
    const h = homeOf(v.team), o = homeOf(s.team);
    // anything of theirs on their own half of the map (nearer their Town Hall than the attacker's), and
    // their buildings and Workers anywhere
    const near = !!h && (!o || Math.hypot(v.x - h.x, v.y - h.y) < Math.hypot(v.x - o.x, v.y - o.y));
    const inBase = v.kind === 'bld' || v.type === 'worker' || v.type === 'harvester' || near;
    if (inBase) shots[v.team].push({ t: G.gameT, id: s.id });
  };
  const ageAt: (number | null)[][] = [[null, null], [null, null]];
  const brokeOre = [0, 0], brokeWood = [0, 0], broke = [0, 0], bank: number[] = [];
  let samples = 0, next = 0;
  while (!G.over && G.gameT < maxSeconds) {
    update(STEP);
    if (G.gameT < next) continue;
    next += 1;
    for (let t = 0; t < 2; t++) for (let a = 1; a <= 2; a++) if (ageAt[t][a - 1] == null && G.era[t] >= a) ageAt[t][a - 1] = Math.round(G.gameT);
    if (G.gameT >= FROM) {
      samples++;
      for (let t = 0; t < 2; t++) {
        if (!alive(t)) continue;
        const o = G.credits[t] < BROKE_ORE, w = G.wood[t] < BROKE_WOOD;
        if (o) brokeOre[t]++;
        if (w) brokeWood[t]++;
        if (o || w) broke[t]++;
      }
    }
    if (Math.round(G.gameT) % 60 === 0) bank.push(Math.round(G.credits[0]));
  }
  const episodes = (list: { t: number; id: number }[]) => {
    const out: { t: number; len: number; troops: number }[] = [];
    let cur: { t: number; end: number; ids: Set<number> } | null = null;
    for (const s of list) {
      if (cur && s.t - cur.end <= GAP) { cur.end = s.t; cur.ids.add(s.id); continue; }
      if (cur) out.push({ t: Math.round(cur.t), len: Math.round(cur.end - cur.t), troops: cur.ids.size });
      cur = { t: s.t, end: s.t, ids: new Set([s.id]) };
    }
    if (cur) out.push({ t: Math.round(cur.t), len: Math.round(cur.end - cur.t), troops: cur.ids.size });
    // a lone shooter is a scout or a stray, not an attack
    return out.filter((a) => a.troops >= MIN_TROOPS);
  };
  const fireSecs = new Set(shots[0].filter((x) => x.t >= FROM).map((x) => Math.floor(x.t)));
  const atk = episodes(shots[0]);
  let quiet = 0;
  for (let k = 1; k <= atk.length; k++) quiet = Math.max(quiet, (k < atk.length ? atk[k].t : G.gameT) - (atk[k - 1].t + atk[k - 1].len));
  const mins = Math.max(1, G.gameT / 60), r = (v: number) => Math.round(v * 100) / 100;
  const res: PressureGame = {
    seed, level, length: Math.round(G.gameT), winner: G.over ? G.winner : -1,
    brokeOre: brokeOre.map((n) => r(n / Math.max(1, samples))), brokeWood: brokeWood.map((n) => r(n / Math.max(1, samples))), broke: broke.map((n) => r(n / Math.max(1, samples))),
    orePerMin: gathered.map((g) => Math.round(g.ore / mins)), woodPerMin: gathered.map((g) => Math.round(g.wood / mins)), oilPerMin: gathered.map((g) => Math.round(g.oil / mins)),
    underFire: r(fireSecs.size / Math.max(1, G.gameT - FROM)), quiet: Math.round(quiet), attacks: atk, pushes: episodes(shots[1]), bank, ageAt,
  };
  Object.assign(hooks, prevHooks);
  Math.random = prevRandom;
  return res;
}

const fmtT = (s: number | null | undefined) => (s == null ? '-' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const median = (a: number[]) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function pressureReport(games: PressureGame[], maxSeconds: number): string {
  const out = [`# Pressure: a steady player vs each difficulty (1v1)`, '', `${games.length} games, up to ${maxSeconds / 60} minutes. Short of resources = ore under ${BROKE_ORE} or wood under ${BROKE_WOOD}, counted from ${FROM / 60}:00. An attack = the computer's troops shooting at the player's buildings, Workers or anything on the player's half of the map, with gaps under ${GAP}s and at least ${MIN_TROOPS} troops.`, '',
    '| Level | Games | Player won | Computer won | Median length | Player short (ore / wood / either) | Computer short (either) | Player ore/min | Player wood/min | Player oil/min | First attack (median) | No attack before 10:00 | Attacks per 10 min | Median gap between attacks | Troops per attack (median) | Time under fire | Longest quiet spell (median) | Player Industrial / Modern (median) |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const level of [...new Set(games.map((g) => g.level))]) {
    const gs = games.filter((g) => g.level === level);
    const first = gs.map((g) => g.attacks[0]?.t).filter((t): t is number => t != null);
    // attacks per 10 minutes of the player's life, counting from 3:00
    const rate = mean(gs.map((g) => g.attacks.filter((a) => a.t >= FROM).length / Math.max(1, (g.length - FROM) / 600)));
    const gaps = gs.flatMap((g) => g.attacks.slice(1).map((a, i) => a.t - g.attacks[i].t));
    out.push(`| ${AI_LEVEL[level].name} | ${gs.length} | ${pct(gs.filter((g) => g.winner === 0).length / gs.length)} | ${pct(gs.filter((g) => g.winner === 1).length / gs.length)} | ${fmtT(median(gs.map((g) => g.length)))} | ${pct(mean(gs.map((g) => g.brokeOre[0])))} / ${pct(mean(gs.map((g) => g.brokeWood[0])))} / ${pct(mean(gs.map((g) => g.broke[0])))} | ${pct(mean(gs.map((g) => g.broke[1])))} | ${Math.round(mean(gs.map((g) => g.orePerMin[0])))} | ${Math.round(mean(gs.map((g) => g.woodPerMin[0])))} | ${Math.round(mean(gs.map((g) => g.oilPerMin[0])))} | ${fmtT(median(first))} | ${gs.filter((g) => !g.attacks.some((a) => a.t < 600)).length}/${gs.length} | ${rate.toFixed(1)} | ${fmtT(median(gaps))} | ${median(gs.flatMap((g) => g.attacks.map((a) => a.troops))) ?? '-'} | ${pct(mean(gs.map((g) => g.underFire)))} | ${fmtT(median(gs.map((g) => g.quiet)))} | ${fmtT(median(gs.map((g) => g.ageAt[0][0]).filter((t): t is number => t != null)))} / ${fmtT(median(gs.map((g) => g.ageAt[0][1]).filter((t): t is number => t != null)))} (${gs.filter((g) => g.ageAt[0][1] != null).length}/${gs.length}) |`);
  }
  return out.join('\n');
}

if (!isMainThread) {
  const port = parentPort;
  if (!port) throw new Error('no parent port');
  port.on('message', (job: Job | null) => {
    if (!job) process.exit(0);
    port.postMessage(playPressure(job));
  });
  port.postMessage(null);
} else if (process.argv[1]?.endsWith('pressure.ts')) {
  const args = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args.set(argv[i].slice(2), argv[i + 1]?.startsWith('--') ? 'true' : argv[++i] ?? 'true');
  const games = Number(args.get('games') ?? 12), maxSeconds = Number(args.get('max') ?? 1800), firstSeed = Number(args.get('seed') ?? 1);
  const levels = (args.get('levels') ?? 'easy,normal,hard').split(',') as Difficulty[];
  const threads = Number(args.get('threads') ?? availableParallelism());
  const jobs: Job[] = levels.flatMap((level) => Array.from({ length: games }, (_, i) => ({ seed: firstSeed + i * 7919, level, maxSeconds })));
  const results: PressureGame[] = [];
  const t0 = performance.now();
  let next = 0, running = 0;
  await new Promise<void>((done) => {
    for (let w = 0; w < Math.min(threads, jobs.length); w++) {
      const worker = new Worker(new URL(import.meta.url));
      running++;
      worker.on('message', (r: PressureGame | null) => {
        if (r) { results.push(r); process.stderr.write(`\r${results.length}/${jobs.length} games`); }
        worker.postMessage(next < jobs.length ? jobs[next++] : null);
      });
      worker.on('error', (e) => { console.error(e); });
      worker.on('exit', () => { if (--running === 0) done(); });
    }
  });
  process.stderr.write(`\r${jobs.length} games in ${((performance.now() - t0) / 1000).toFixed(0)}s\n`);
  results.sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level) || a.seed - b.seed);
  const json = args.get('json');
  if (json) writeFileSync(json, JSON.stringify(results));
  console.log(pressureReport(results, maxSeconds));
}
