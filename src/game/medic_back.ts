// Medics keep behind the fighting (Alex, 2026-12-02: "Medics should evade attackers while healing
// troops. They keep ending up in front, when they should be back"). With enemies about, a Medic
// picks where it stands rather than walking straight up to whoever it heals: within its reach of the
// patient, but behind its own fighters (further from the enemy than they are), clear of melee and
// out of the reach of anyone going after it. Patients it can't reach safely it leaves for now. With
// nobody to heal, a Medic caught in front, or with an enemy closing in, falls back behind the
// nearest friendly fighters and heals from there (it heals whoever it passes on the way).
import { WEAPON } from '../data/weapon.ts';
import { MEDIC_REACH } from '../data/unit.ts';
import { MH, MW, TS } from './const.ts';
import { G, allied, bldDef, isAir, isHarvester, unitDef, valid, type Ent } from './state.ts';
import { canAttack, isFoe } from './combat.ts';
import { cloakedFrom } from './aether.ts';
import { edgeDist } from './path.ts';

/** An enemy as a Medic sees it: where it is and how close (px) is too close to it. */
interface Foe { x: number; y: number; r: number }
export interface Stand { x: number; y: number; /** clear of the enemy and behind the fighters */ ok: boolean }

/** How far (tiles) round a Medic it looks for enemies and its own fighters. */
const LOOK = 14;
/** Any enemy this close (tiles) is too close: a swordsman covers it in a moment. */
const KEEP = 3;
/** Beyond the reach of one going after the Medic (tiles). */
const HUNTED_MARGIN = 1.5;
/** Beyond a gun tower's reach (tiles). */
const TOWER_MARGIN = 0.5;
/** How far (tiles) behind its front line a Medic stands. */
const BEHIND = 1;
/** A Medic further than this (tiles) from all of our fighters near a fight goes back up behind them. */
const LEFT_BEHIND = 6;
/** Hit within this many seconds, the one that hit it counts as going after it. */
const HIT_MEMORY = 3;

/** Is enemy `e` after Medic `u`: aimed at it, or just hit it? */
const hunting = (u: Ent, e: Ent): boolean => (e.order?.t === 'attack' && e.order.tgt === u.id) || e.shot === u.id
  || (u.foe === e.id && G.gameT - u.foeT < HIT_MEMORY);

/** The enemies near (x, y) a Medic keeps clear of: armed units that can hurt it, and finished guns. */
function foesNear(u: Ent, x: number, y: number): Foe[] {
  const out: Foe[] = [];
  for (const e of G.ents) {
    if (e.dead || allied(e.team, u.team) || Math.abs(e.x - x) > LOOK * TS || Math.abs(e.y - y) > LOOK * TS) continue;
    if (e.kind === 'unit') {
      const w = unitDef(e).weapon;
      if (!w || isHarvester(e) || !isFoe(u, e) || !canAttack(e, u) || cloakedFrom(e, u.team)) continue;
      // a wild creature minding its lair only matters if it's close
      const r = hunting(u, e) ? Math.max(KEEP, WEAPON[w].range + HUNTED_MARGIN) : KEEP;
      out.push({ x: e.x, y: e.y, r: r * TS });
    } else if (e.kind === 'bld' && e.done) {
      const w = bldDef(e).weapon;
      if (!w || !isFoe(u, e) || !canAttack(e, u)) continue;
      out.push({ x: e.x, y: e.y, r: (bldDef(e).size / 2 + WEAPON[w].range + TOWER_MARGIN) * TS });
    }
  }
  return out;
}

/** The Medic's own side's (and teammates') fighters near it, on the ground. */
function fightersNear(u: Ent): Ent[] {
  return G.ents.filter((e) => e.kind === 'unit' && !e.dead && e !== u && allied(e.team, u.team) && !!unitDef(e).weapon && !isHarvester(e)
    && !isAir(e) && !e.wild && Math.hypot(e.x - u.x, e.y - u.y) < LOOK * TS);
}

/**
 * What a Medic weighs up where it stands, gathered once: the enemies, our fighters, and for each
 * enemy which way our side is from it (`dx`, `dy`, toward the middle of our fighters near it) and how
 * far that way our frontmost fighter is (`front`, px; Infinity with none of ours near).
 */
interface Field { foes: Foe[]; fighters: Ent[]; dx: number[]; dy: number[]; front: number[] }

/** Our fighters this close (tiles) to an enemy are the ones facing it. */
const FACING = 10;

function field(u: Ent, x = u.x, y = u.y): Field | null {
  const foes = foesNear(u, x, y);
  if (!foes.length) return null;
  const fighters = fightersNear(u);
  const F: Field = { foes, fighters, dx: [], dy: [], front: [] };
  for (const f of foes) {
    let us = fighters.filter((e) => Math.hypot(e.x - f.x, e.y - f.y) < FACING * TS);
    if (!us.length) us = fighters;
    if (!us.length) { F.dx.push(u.x - f.x); F.dy.push(u.y - f.y); F.front.push(Infinity); continue; }
    let cx = 0, cy = 0;
    for (const e of us) { cx += e.x; cy += e.y; }
    cx /= us.length; cy /= us.length;
    let dx = cx - f.x, dy = cy - f.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    F.dx.push(dx); F.dy.push(dy);
    F.front.push(us.reduce((m, e) => Math.min(m, (e.x - f.x) * dx + (e.y - f.y) * dy), Infinity));
  }
  return F;
}

/** How far (px) into enemies' reach a spot is. */
function danger(F: Field, x: number, y: number): number {
  let s = 0;
  for (const f of F.foes) s += Math.max(0, f.r - Math.hypot(f.x - x, f.y - y));
  return s;
}

/**
 * How far (px) ahead of where it should be a spot is: seen from the enemy nearest it, a tile further
 * our way than our frontmost fighter (so not level with the front line, nor round on the enemy's side).
 */
function ahead(F: Field, x: number, y: number): number {
  let best = Infinity, i = -1;
  F.foes.forEach((f, k) => { const d = Math.hypot(f.x - x, f.y - y); if (d < best) { best = d; i = k; } });
  const front = F.front[i];
  if (front === Infinity) return 0;
  const f = F.foes[i], along = (x - f.x) * F.dx[i] + (y - f.y) * F.dy[i];
  return Math.max(0, front + BEHIND * TS - along);
}

const free = (x: number, y: number): boolean => {
  const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
  return tx >= 0 && ty >= 0 && tx < MW && ty < MH && !G.blk[ty * MW + tx];
};

const ANGLES = 16;
/** Spots round (x, y) at each of the radii (px), and (x, y) itself. */
function ring(x: number, y: number, radii: number[]): { x: number; y: number }[] {
  const out = [{ x, y }];
  for (const r of radii) for (let i = 0; i < ANGLES; i++) {
    const a = (i / ANGLES) * Math.PI * 2;
    out.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
  }
  return out;
}

/** Spot scores: being in reach matters most, then standing in front, then wandering off. */
function score(F: Field, u: Ent, x: number, y: number): number {
  return (10 * danger(F, x, y) + 3 * ahead(F, x, y) + 0.25 * Math.hypot(x - u.x, y - u.y)) / TS;
}

const isOk = (F: Field, x: number, y: number): boolean => danger(F, x, y) <= 0.5 * TS && ahead(F, x, y) < TS;

/**
 * Where Medic `u` should stand to heal `t` with enemies about: in reach of it, clear of them and
 * behind our fighters. Null with no enemy near: then it walks up to the patient as ever.
 */
export function standToHeal(u: Ent, t: Ent, F: Field | null = field(u, (u.x + t.x) / 2, (u.y + t.y) / 2)): Stand | null {
  if (!F) return null;
  const reach = MEDIC_REACH;
  const inReach = (x: number, y: number) => Math.hypot(t.x - x, t.y - y) <= reach - 2;
  let best: { x: number; y: number } | null = null, bs = Infinity;
  for (const p of ring(t.x, t.y, [reach * 0.85, reach * 0.55])) {
    if (!(p.x === t.x && p.y === t.y) && !free(p.x, p.y)) continue;
    const s = score(F, u, p.x, p.y);
    if (s < bs) { bs = s; best = p; }
  }
  // where it stands now, if that's in reach, safe and as good as any
  if (inReach(u.x, u.y) && isOk(F, u.x, u.y) && score(F, u, u.x, u.y) <= bs + 0.5) best = { x: u.x, y: u.y };
  if (!best) return null;
  return { x: best.x, y: best.y, ok: isOk(F, best.x, best.y) };
}

/** Can Medic `u` heal `t` from somewhere safe (or with no enemy near)? */
export function safeToTend(u: Ent, t: Ent): boolean {
  if (edgeDist(u, t) <= MEDIC_REACH && (() => { const F = field(u); return !F || isOk(F, u.x, u.y); })()) return true;
  const s = standToHeal(u, t);
  return !s || s.ok;
}

/**
 * With nobody to heal: where Medic `u` should fall back to, if it's in front of its fighters or an
 * enemy is too close. Null if it's fine where it is (or there's no enemy near).
 */
export function fallBack(u: Ent): { x: number; y: number } | null {
  const F = field(u);
  if (!F) return null;
  let near: Ent | null = null, nd = Infinity;
  for (const e of F.fighters) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < nd) { nd = d; near = e; } }
  // fine where it is: clear of the enemy, behind our fighters and not left far behind them
  if (isOk(F, u.x, u.y) && nd <= LEFT_BEHIND * TS) return null;
  // behind whoever of ours is nearest, or simply away from the enemy
  const spots = ring(u.x, u.y, [2 * TS, 4 * TS, 6 * TS]);
  if (near) spots.push(...ring(near.x, near.y, [2 * TS, 3.5 * TS]));
  let best: { x: number; y: number } | null = null, bs = score(F, u, u.x, u.y) - 0.5;
  for (const p of spots) {
    if (!free(p.x, p.y)) continue;
    // and not wandering off from our troops
    const far = near ? Math.max(0, F.fighters.reduce((m, e) => Math.min(m, Math.hypot(e.x - p.x, e.y - p.y)), Infinity) - 3 * TS) / TS : 0;
    const s = score(F, u, p.x, p.y) + 0.5 * far;
    if (s < bs) { bs = s; best = p; }
  }
  return best;
}

/** Is there an enemy near enough to Medic `u` for it to mind where it stands? */
export const foesAbout = (u: Ent): boolean => foesNear(u, u.x, u.y).length > 0;

/** Where each Medic is heading to heal from, worked out now and then rather than every step. */
const stands = new WeakMap<Ent, { tgt: number; at: number; s: Stand | null }>();
const RETHINK = 0.3;

/** standToHeal, worked out again every RETHINK seconds (or for a new patient). */
export function standFor(u: Ent, t: Ent): Stand | null {
  const c = stands.get(u);
  if (c && c.tgt === t.id && G.gameT - c.at < RETHINK && valid(c.tgt)) return c.s;
  const s = standToHeal(u, t);
  stands.set(u, { tgt: t.id, at: G.gameT, s });
  return s;
}
