// A/B test: formation on against formation off (Alex, 2026-12-01: "A/B test attacks and movements
// with formation on and off. The intention is that formations do better"). The same group, the same
// orders, the same seeds, with only the Formation setting changed.
//  - ambush: a mixed group on the march (Attack & Pursue) is hit by an enemy squad from the front,
//    the side or behind (formfight.ts), with a bigger squad than the formfight check so it's a real fight
//  - battle: the group is sent across the field straight through an enemy army of the same make-up
//    standing in its way, and the two armies marching at each other
//  - moves: the jam scenarios with narrow places (bridge, canyon, woods, a slit, a town, a real map)
// Run: `node src/sim/abtest.ts [seeds]` (default 6 seeds). Prints a markdown report. (AB_BATTLE=on|off [AB_MEET=1] runs one
// battle for the seed given, AB_DEBUG=1 each second, AB_WHO=<type> where each of that type is and what it is after.)
import { G, isAir, type Ent } from '../game/state.ts';
import { STEP, TS } from '../game/const.ts';
import { update } from '../game/world.ts';
import { addUnit } from '../game/entity.ts';
import { applyCommand } from '../game/command.ts';
import { mulberry32 } from '../util/math.ts';
import { openField, runAll } from './jam.ts';
import { formfight, FROM } from './formfight.ts';
import type { UnitType } from '../data/unit.ts';

const ARMY: [UnitType, number][] = [['swordsman', 4], ['knight', 2], ['medic', 3], ['rifleman', 4], ['crossbowman', 3], ['catapult', 2]];
/** the ambushing squad: about two thirds of the group's fighting strength */
const SQUAD: UnitType[] = ['swordsman', 'swordsman', 'knight', 'rifleman', 'rifleman', 'rifleman', 'crossbowman', 'crossbowman', 'swordsman', 'rifleman'];

export interface BattleResult { won: boolean; lost: number; foesLeft: number; hurt: number; secs: number }

/** The group sent through an enemy army of the same make-up standing across its way. */
/** (with the game's dice seeded too, so a run comes out the same whatever ran before it) */
export function battle(seed: number, form: boolean, meet = false): BattleResult {
  const prev = Math.random;
  Math.random = mulberry32(seed * 7919 + 11);
  try { return battleRun(seed, form, meet); } finally { Math.random = prev; }
}

function battleRun(seed: number, form: boolean, meet = false): BattleResult {
  openField();
  const rnd = mulberry32(seed);
  const us: Ent[] = [], them: Ent[] = [];
  let k = 0;
  for (const [t, n] of ARMY) for (let i = 0; i < n; i++, k++) {
    us.push(addUnit(t, 0, (12 + (k % 5) + rnd()) * TS, (30 + Math.floor(k / 5) + rnd()) * TS));
    // theirs drawn up facing ours, front line toward them
    const e = addUnit(t, 1, (44 - (k % 5) + rnd()) * TS, (30 + Math.floor(k / 5) + rnd()) * TS);
    e.face = Math.PI;
    them.push(e);
  }
  applyCommand(0, { c: 'move', ids: us.map((u) => u.id), tx: 54, ty: 32, form });
  // (or both march at each other: theirs as a plain group)
  if (meet) applyCommand(1, { c: 'move', ids: them.map((u) => u.id), tx: 4, ty: 32 });
  let t = 0;
  for (; t < 150; t += STEP) {
    update(STEP);
    if (process.env.AB_DEBUG && Math.round(t / STEP) % Math.round(1 / STEP) === 0) console.log(`${t.toFixed(0)}s US ${us.filter((u) => !u.dead).map((u) => `${u.type.slice(0, 2)}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? u.order.t[0] + ((u.order as { sub?: number }).sub ? '!' : '') : '.'}${Math.round(u.hp)}`).join(' ')}\n     THEM ${them.filter((u) => !u.dead).map((u) => `${u.type.slice(0, 2)}${(u.x / TS).toFixed(0)},${(u.y / TS).toFixed(0)}${u.order ? u.order.t[0] : '.'}${Math.round(u.hp)}`).join(' ')}`);
    if (process.env.AB_WHO && Math.round(t / STEP) % Math.round(0.5 / STEP) === 0) for (const u of us) if (!u.dead && u.type === process.env.AB_WHO) { const o = u.order as { sub?: number } | null; const tg = o?.sub ? G.byId.get(o.sub) : null; console.log(`  ${t.toFixed(1)} ${u.type}#${u.id} ${(u.x / TS).toFixed(1)},${(u.y / TS).toFixed(1)} -> ${tg ? `${tg.type}@${(tg.x / TS).toFixed(1)},${(tg.y / TS).toFixed(1)} d${(Math.hypot(tg.x - u.x, tg.y - u.y) / TS).toFixed(1)}` : '-'} mv=${u.moving} path=${JSON.stringify(u.path?.slice(0, 3))} cd=${u.cd.toFixed(1)}`); }
    if (them.every((e) => e.dead) || us.every((u) => u.dead)) break;
  }
  const live = us.filter((u) => !u.dead && !isAir(u));
  return {
    won: them.every((e) => e.dead), lost: us.length - live.length, foesLeft: them.filter((e) => !e.dead).length,
    hurt: Math.round((us.reduce((a, u) => a + (u.dead ? u.maxhp : u.maxhp - u.hp), 0) / us.reduce((a, u) => a + u.maxhp, 0)) * 1000) / 1000,
    secs: Math.round(t),
  };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function abtest(seeds: number[]): string {
  const out: string[] = [];
  out.push('## Ambushed on the march (enemy squad of 10 against our 18)', '', '| From | Formation | Our losses | Health lost | Squad wiped out | Fight lasted (s) | Furthest anyone strayed (tiles) | Got there (s) |', '|---|---|---|---|---|---|---|---|');
  for (const from of Object.keys(FROM)) for (const form of [true, false]) {
    const rs = seeds.map((s) => formfight(from, s, 'engage', { form, foes: SQUAD }));
    out.push(`| ${from} | ${form ? 'on' : 'off'} | ${f1(avg(rs.map((r) => r.lost)))} | ${pct(avg(rs.map((r) => r.hurt)))} | ${rs.filter((r) => r.foesLeft === 0).length}/${rs.length} | ${f1(avg(rs.map((r) => r.fightSecs).filter(Number.isFinite)))} | ${f1(avg(rs.map((r) => r.wander)))} | ${f1(avg(rs.map((r) => r.secs)))} |`);
  }
  for (const [meet, title] of [[false, 'Sent through an enemy army of the same make-up standing in the way (18 against 18)'], [true, 'Two armies of the same make-up marching at each other (18 against 18)']] as const) {
    out.push('', `## ${title}`, '', '| Formation | Won | Our losses | Their survivors | Health lost | Seconds |', '|---|---|---|---|---|---|');
    for (const form of [true, false]) {
      const rs = seeds.map((s) => battle(s, form, meet));
      out.push(`| ${form ? 'on' : 'off'} | ${rs.filter((r) => r.won).length}/${rs.length} | ${f1(avg(rs.map((r) => r.lost)))} | ${f1(avg(rs.map((r) => r.foesLeft)))} | ${pct(avg(rs.map((r) => r.hurt)))} | ${f1(avg(rs.map((r) => r.secs)))} |`);
    }
  }
  out.push('', '## Moving through narrow places (no enemies)', '', '| Where | Formation | Arrived | Seconds | Time lost each (s) | Six-second stalls | Out of rank order |', '|---|---|---|---|---|---|---|');
  const MOVES: [string, string][] = [['formbridge', 'bridge'], ['formcanyon', 'canyon'], ['formforest', 'woods'], ['formslit', 'slit in a ridge'], ['formtown', 'town lanes'], ['formmarch', 'across a real map']];
  for (const [k, name] of MOVES) for (const form of [true, false]) {
    if (form) delete process.env.JAM_NOFORM; else process.env.JAM_NOFORM = '1';
    // (the real-map march takes its formation from its own argument)
    const rs = seeds.map((s) => (k === 'formmarch' && !form ? runAll(s, 'march')[0] : runAll(s, k)[0]));
    out.push(`| ${name} | ${form ? 'on' : 'off'} | ${rs.reduce((a, r) => a + r.done, 0)}/${rs.reduce((a, r) => a + r.units, 0)} | ${f1(avg(rs.map((r) => r.t)))} | ${f1(avg(rs.map((r) => r.late)))} | ${f1(avg(rs.map((r) => r.slow)))} | ${form ? `${f1(avg(rs.map((r) => r.mixed)))}%` : '–'} |`);
  }
  delete process.env.JAM_NOFORM;
  return out.join('\n');
}

if (process.argv[1]?.endsWith('abtest.ts')) {
  if (process.env.AB_BATTLE) { console.log(JSON.stringify(battle(Number(process.argv[2] ?? 1), process.env.AB_BATTLE === 'on', !!process.env.AB_MEET))); process.exit(0); }
  const n = Number(process.argv[2] ?? 6);
  console.log(abtest(Array.from({ length: n }, (_, i) => i + 1)));
}
