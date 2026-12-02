// Player emblems (Alex, 2026-12-02): each side picks a simple icon that is painted on its flags,
// banners, shields and vehicles, in the side's colour. Shapes are SVG path data on a 100×100 square,
// drawn by the 3D emblem atlas (render3d/emblem3d.ts) and the pickers alike. A shape with `rot` is
// turned that many degrees about the centre; `cut` shapes punch holes in what came before.

export type EmblemId = 'swords' | 'skull' | 'crossbones' | 'cross' | 'hexagon' | 'star' | 'crown' | 'bolt' | 'moon' | 'tower' | 'axes' | 'shield';

export interface EmblemShape { d: string; rot?: number; cut?: boolean }

const circle = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
const poly = (pts: [number, number][]): string => `M${pts.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join(' L')} Z`;
/** A regular polygon (or a star, with an inner radius) around (cx, cy), first point straight up. */
const ring = (n: number, r: number, inner = 0, cx = 50, cy = 50): string => poly(Array.from({ length: inner ? n * 2 : n }, (_, i) => {
  const a = (inner ? i / (n * 2) : i / n) * Math.PI * 2, rr = inner && i % 2 ? inner : r;
  return [cx + Math.sin(a) * rr, cy - Math.cos(a) * rr];
}));

/** A sword standing point up on the centre line. */
const SWORD = [
  'M50 1 L57.5 12 L57.5 62 L42.5 62 L42.5 12 Z', // blade
  'M29 61 L71 61 L71 70 L29 70 Z', // crossguard
  'M45.5 70 L54.5 70 L54.5 86 L45.5 86 Z', // grip
  circle(50, 90, 7), // pommel
];
/** A bone lying across the centre: a shaft with two knuckles at each end. */
const BONE = ['M14 45 L86 45 L86 55 L14 55 Z', circle(12, 43, 8), circle(12, 57, 8), circle(88, 43, 8), circle(88, 57, 8)];
/** An axe on the centre line: a haft with a bearded blade to the right near the top. */
const AXE = [
  'M47 10 L53 10 L53 92 L47 92 Z',
  'M53 14 C66 10 78 14 84 22 C86 34 82 46 76 52 C70 44 62 40 53 40 Z',
];

export const EMBLEMS: Record<EmblemId, { name: string; shapes: EmblemShape[] }> = {
  swords: { name: 'Crossed swords', shapes: [...SWORD.map((d) => ({ d, rot: -40 })), ...SWORD.map((d) => ({ d, rot: 40 }))] },
  skull: { name: 'Skull', shapes: [
    { d: 'M50 8 C26 8 13 25 13 45 C13 58 19 66 28 70 L28 84 C28 88 31 91 35 91 L65 91 C69 91 72 88 72 84 L72 70 C81 66 87 58 87 45 C87 25 74 8 50 8 Z' },
    { d: circle(36, 47, 10), cut: true },
    { d: circle(64, 47, 10), cut: true },
    { d: 'M50 59 L44 70 L56 70 Z', cut: true },
    { d: 'M38.5 79 L42.5 79 L42.5 92 L38.5 92 Z', cut: true },
    { d: 'M48 79 L52 79 L52 92 L48 92 Z', cut: true },
    { d: 'M57.5 79 L61.5 79 L61.5 92 L57.5 92 Z', cut: true },
  ] },
  crossbones: { name: 'Crossbones', shapes: [...BONE.map((d) => ({ d, rot: 40 })), ...BONE.map((d) => ({ d, rot: -40 }))] },
  // a flared (pattée) cross, so it never reads as the Medics' and Hospital's red cross
  cross: { name: 'Cross', shapes: [{ d: 'M37 6 L63 6 L55 45 L94 37 L94 63 L55 55 L63 94 L37 94 L45 55 L6 63 L6 37 L45 45 Z' }] },
  hexagon: { name: 'Hexagon', shapes: [{ d: ring(6, 46) }, { d: ring(6, 33), cut: true }, { d: ring(6, 18) }] },
  star: { name: 'Star', shapes: [{ d: ring(5, 48, 20) }] },
  crown: { name: 'Crown', shapes: [
    { d: 'M14 74 L8 28 L31 50 L50 18 L69 50 L92 28 L86 74 Z' },
    { d: 'M14 79 L86 79 L86 91 L14 91 Z' },
    { d: circle(8, 25, 6) }, { d: circle(50, 14, 6) }, { d: circle(92, 25, 6) },
  ] },
  bolt: { name: 'Lightning', shapes: [{ d: 'M60 4 L20 56 L45 56 L35 96 L80 40 L55 40 L70 4 Z' }] },
  moon: { name: 'Moon', shapes: [{ d: circle(50, 50, 44) }, { d: circle(66, 40, 38), cut: true }, { d: ring(5, 13, 5.5, 72, 34) }] },
  tower: { name: 'Tower', shapes: [
    { d: 'M24 34 L76 34 L72 92 L28 92 Z' },
    { d: 'M20 14 L33 14 L33 24 L43.5 24 L43.5 14 L56.5 14 L56.5 24 L67 24 L67 14 L80 14 L80 36 L20 36 Z' },
    { d: 'M42 92 L42 72 C42 64 58 64 58 72 L58 92 Z', cut: true },
    { d: 'M47 44 L53 44 L53 56 L47 56 Z', cut: true },
  ] },
  axes: { name: 'Crossed axes', shapes: [...AXE.map((d) => ({ d, rot: 35 })), ...AXE.map((d) => ({ d: d.replace(/(\d+(\.\d+)?) (\d+(\.\d+)?)/g, (_, x, __, y) => `${100 - +x} ${y}`), rot: -35 }))] },
  shield: { name: 'Shield', shapes: [
    { d: 'M50 6 L88 18 L88 46 C88 70 72 86 50 95 C28 86 12 70 12 46 L12 18 Z' },
    { d: 'M50 17 L78 26 L78 46 C78 64 66 77 50 84 C34 77 22 64 22 46 L22 26 Z', cut: true },
    { d: 'M45 24 L55 24 L55 80 L45 80 Z' },
    { d: 'M20 42 L80 42 L80 52 L20 52 Z' },
  ] },
};

export const EMBLEM_IDS = Object.keys(EMBLEMS) as EmblemId[];
export const isEmblem = (v: unknown): v is EmblemId => typeof v === 'string' && v in EMBLEMS;
/** The emblem a player starts with before picking one: the crossed swords sides wore before emblems. */
export const DEFAULT_EMBLEM: EmblemId = 'swords';

/**
 * Every team's emblem: people keep the one they picked; computers (and anyone without a pick) get
 * emblems nobody else in the game has, chosen at random so computer sides look different game to game.
 */
export function assignEmblems(picks: readonly (EmblemId | null | undefined)[], teams = picks.length, rnd: () => number = Math.random): EmblemId[] {
  const taken = new Set(picks.slice(0, teams).filter(isEmblem));
  const free = EMBLEM_IDS.filter((e) => !taken.has(e));
  return Array.from({ length: teams }, (_, t) => {
    const p = picks[t];
    if (isEmblem(p)) return p;
    const pool = free.length ? free : [...EMBLEM_IDS];
    const e = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    return e;
  });
}

/** Emblems for a game that never had any picked (headless sims, old saves): one each, in order. */
export const defaultEmblems = (teams: number): EmblemId[] => Array.from({ length: teams }, (_, t) => EMBLEM_IDS[t % EMBLEM_IDS.length]);
