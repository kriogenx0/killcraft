// Balance runner: plays many computer-only matches in parallel worker threads and prints a report.
//
//   npm run sim -- --matches 200 --teams 4 --max 3600 --seed 1 --level normal --weather off --map lake --terrain desert --seasons --json sim.json
//
// Every match is seeded (map and dice), so the same options always give the same report.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { playMatch, type MatchResult } from './match.ts';
import { report } from './report.ts';
import { MODES, START_RESOURCES, isMapKind, isWeatherMode, type Difficulty, type MapKind, type StartResources, type WeatherMode } from '../data/setup.ts';

interface Job { seed: number; teams: number; maxSeconds: number; level: Difficulty | Difficulty[]; share?: number; ally?: number[]; weather?: WeatherMode; map?: MapKind; desert?: boolean; forest?: boolean; seasons?: boolean }

if (!isMainThread) {
  const port = parentPort;
  if (!port) throw new Error('no parent port');
  port.on('message', (job: Job | null) => {
    if (!job) { process.exit(0); }
    port.postMessage(playMatch(job));
  });
  port.postMessage(null); // ready
} else {
  const args = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args.set(argv[i].slice(2), argv[i + 1]?.startsWith('--') ? 'true' : argv[++i] ?? 'true');
  const matches = Number(args.get('matches') ?? 100), teams = Number(args.get('teams') ?? 4), maxSeconds = Number(args.get('max') ?? 3600);
  const firstSeed = Number(args.get('seed') ?? 1), threads = Number(args.get('threads') ?? availableParallelism());
  // --level hard sets every side; --level easy,normal,hard,brutal gives one per side, dealt out in a
  // different order each match (every ordering in turn), so no difficulty always gets the same corner
  // or the same neighbours. (A plain rotation always sat Normal beside Brutal and Easy beside Hard on
  // the four-corner map, so Normal faced Brutal's 2:00 rush in every free-for-all.)
  const levels = (args.get('level') ?? 'normal').split(',') as Difficulty[];
  const orders = permutations(levels.length);
  const levelFor = (i: number): Difficulty | Difficulty[] => levels.length === 1 ? levels[0] : orders[i % orders.length].map((k) => levels[k]);
  // --res low|standard|high: starting resources; --ally 2v2: two against two as a real game lines them
  // up (bottom-left + top-left against top-right + bottom-right, MODES['2v2']), or a list like 0,1,0,1.
  // (0,0,2,2 pairs diagonal corners, which no real game does: an ally a whole map away.)
  const share = args.has('res') ? START_RESOURCES[args.get('res') as StartResources].share : undefined;
  const allyArg = args.get('ally'), ally = allyArg === '2v2' ? [...MODES['2v2'].ally] : allyArg?.split(',').map(Number);
  // --weather storms|rain|off (default Storms, as in a real game)
  const w = args.get('weather'), weather = isWeatherMode(w) ? w : undefined;
  // --map canyons|lake|rivers|highlands|plains (default Classic), --terrain desert|forest, --seasons
  const m = args.get('map'), map = isMapKind(m) ? m : undefined, desert = args.get('terrain') === 'desert', forest = args.get('terrain') === 'forest', seasons = args.has('seasons');
  const jobs: Job[] = Array.from({ length: matches }, (_, i) => ({ seed: firstSeed + i * 7919, teams, maxSeconds, level: levelFor(i), share, ally, weather, map, desert, forest, seasons }));
  const results: MatchResult[] = [];
  const t0 = performance.now();
  let next = 0, running = 0;
  await new Promise<void>((done) => {
    for (let w = 0; w < Math.min(threads, matches); w++) {
      const worker = new Worker(new URL(import.meta.url));
      running++;
      worker.on('message', (r: MatchResult | null) => {
        if (r) {
          results.push(r);
          if (!args.has('quiet')) process.stderr.write(`\r${results.length}/${matches} matches`);
        }
        worker.postMessage(next < jobs.length ? jobs[next++] : null);
      });
      worker.on('error', (e) => { console.error(e); });
      worker.on('exit', () => { if (--running === 0) done(); });
    }
  });
  process.stderr.write(`\r${matches} matches in ${((performance.now() - t0) / 1000).toFixed(0)}s\n`);
  results.sort((a, b) => a.seed - b.seed);
  const json = args.get('json');
  if (json) writeFileSync(json, JSON.stringify(results));
  console.log(report(results));
}

/** Every ordering of 0..n-1, in an order where each side sees every level within the first n of them. */
function permutations(n: number): number[][] {
  const out: number[][] = [];
  const go = (pre: number[], rest: number[]) => { if (!rest.length) out.push(pre); else rest.forEach((r, k) => go([...pre, r], [...rest.slice(0, k), ...rest.slice(k + 1)])); };
  go([], Array.from({ length: n }, (_, k) => k));
  // interleave so short runs stay mixed: take them n! / n apart, the way a rotation would
  const step = out.length / n;
  return out.map((_, i) => out[(i % n) * step + Math.floor(i / n)]);
}
