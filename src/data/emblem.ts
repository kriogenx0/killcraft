// Player emblems (Alex, 2026-12-02): each side picks a simple icon that is painted on its flags,
// banners, shields and vehicles, in the side's colour. Shapes are SVG path data on a 100×100 square,
// drawn by the 3D emblem atlas (render3d/emblem3d.ts) and the pickers alike. A shape with `rot` is
// turned that many degrees about the centre; `cut` shapes punch holes in what came before.

export type EmblemId = 'swords' | 'skull' | 'crossbones' | 'cross' | 'hexagon' | 'star' | 'crown' | 'bolt' | 'moon' | 'tower' | 'axes' | 'shield'
  // more (Alex, 2026-12-03: "add more emblem options")
  | 'sun' | 'flame' | 'anchor' | 'trident' | 'eye' | 'key' | 'arrows' | 'hammers' | 'tree' | 'gem' | 'paw' | 'horns';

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

/** Path data mirrored left to right (x → 100 − x). */
const mirror = (d: string): string => d.replace(/(-?\d+(\.\d+)?) (-?\d+(\.\d+)?)/g, (_, x, __, y) => `${+(100 - +x).toFixed(2)} ${y}`);
/** The sun's rays: `n` spikes from r0 out to r1, each `w` degrees wide at the base. */
const rays = (n: number, r0: number, r1: number, w: number): string => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, h = (w / 2) * (Math.PI / 180), at = (ang: number, r: number): [number, number] => [50 + Math.sin(ang) * r, 50 - Math.cos(ang) * r];
  return poly([at(a - h, r0), at(a, r1), at(a + h, r0)]);
}).join(' ');
const ARROW = ['M47 16 L53 16 L53 84 L47 84 Z', poly([[50, 2], [61, 20], [39, 20]]), poly([[47, 76], [37, 88], [37, 98], [47, 87]]), poly([[53, 76], [63, 88], [63, 98], [53, 87]])];
const HAMMER = ['M46 20 L54 20 L54 96 L46 96 Z', 'M26 6 L74 6 L74 28 L26 28 Z'];
const HORN = 'M28 48 C14 44 4 30 7 8 C14 24 22 32 36 37 Z';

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
  sun: { name: 'Sun', shapes: [{ d: circle(50, 50, 22) }, { d: rays(12, 26, 48, 14) }] },
  flame: { name: 'Flame', shapes: [
    { d: 'M50 3 C60 22 80 32 80 60 C80 82 66 95 50 95 C34 95 20 82 20 62 C20 46 30 38 35 22 C40 34 44 40 48 42 C51 30 48 16 50 3 Z' },
    { d: 'M50 56 C58 65 63 71 63 79 C63 87 57 91 50 91 C43 91 37 87 37 79 C37 71 42 65 50 56 Z', cut: true },
  ] },
  anchor: { name: 'Anchor', shapes: [
    { d: circle(50, 14, 10) }, { d: circle(50, 14, 4.5), cut: true },
    { d: 'M46 23 L54 23 L54 88 L46 88 Z' },
    { d: 'M28 30 L72 30 L72 38 L28 38 Z' },
    { d: 'M14 60 L24 56 C28 72 38 82 46 84 L54 84 C62 82 72 72 76 56 L86 60 C82 80 68 95 50 95 C32 95 18 80 14 60 Z' },
    { d: poly([[6, 64], [20, 46], [28, 62]]) }, { d: poly([[94, 64], [80, 46], [72, 62]]) },
  ] },
  trident: { name: 'Trident', shapes: [
    { d: 'M46 30 L54 30 L54 97 L46 97 Z' },
    { d: 'M18 38 L27 38 C27 50 36 56 50 56 C64 56 73 50 73 38 L82 38 C82 56 70 65 50 65 C30 65 18 56 18 38 Z' },
    { d: 'M18 18 L27 18 L27 40 L18 40 Z' }, { d: poly([[16, 20], [22.5, 3], [29, 20]]) },
    { d: 'M73 18 L82 18 L82 40 L73 40 Z' }, { d: poly([[71, 20], [77.5, 3], [84, 20]]) },
    { d: 'M46 14 L54 14 L54 58 L46 58 Z' }, { d: poly([[43, 16], [50, 1], [57, 16]]) },
  ] },
  eye: { name: 'Eye', shapes: [
    { d: 'M3 50 C24 18 76 18 97 50 C76 82 24 82 3 50 Z' },
    { d: 'M15 50 C32 30 68 30 85 50 C68 70 32 70 15 50 Z', cut: true },
    { d: circle(50, 50, 17) }, { d: circle(50, 50, 6), cut: true },
  ] },
  key: { name: 'Key', shapes: [
    { d: circle(27, 50, 21), rot: -45 }, { d: circle(27, 50, 10), cut: true, rot: -45 },
    { d: 'M45 45 L96 45 L96 55 L45 55 Z', rot: -45 },
    { d: 'M78 55 L85 55 L85 72 L78 72 Z', rot: -45 }, { d: 'M89 55 L96 55 L96 67 L89 67 Z', rot: -45 },
  ] },
  arrows: { name: 'Crossed arrows', shapes: [...ARROW.map((d) => ({ d, rot: -40 })), ...ARROW.map((d) => ({ d, rot: 40 }))] },
  hammers: { name: 'Crossed hammers', shapes: [...HAMMER.map((d) => ({ d, rot: -38 })), ...HAMMER.map((d) => ({ d, rot: 38 }))] },
  tree: { name: 'Pine', shapes: [
    { d: poly([[50, 3], [73, 34], [27, 34]]) }, { d: poly([[50, 18], [81, 56], [19, 56]]) }, { d: poly([[50, 36], [90, 79], [10, 79]]) },
    { d: 'M43 78 L57 78 L57 97 L43 97 Z' },
  ] },
  gem: { name: 'Gem', shapes: [
    { d: poly([[28, 12], [72, 12], [93, 38], [50, 95], [7, 38]]) },
    { d: 'M7 37 L93 37 L93 42 L7 42 Z', cut: true },
    { d: poly([[38, 17], [62, 17], [50, 33]]), cut: true },
  ] },
  paw: { name: 'Paw', shapes: [
    { d: 'M50 50 C69 50 82 70 80 82 C78 95 63 91 50 91 C37 91 22 95 20 82 C18 70 31 50 50 50 Z' },
    { d: circle(19, 44, 10.5) }, { d: circle(38, 23, 11.5) }, { d: circle(62, 23, 11.5) }, { d: circle(81, 44, 10.5) },
  ] },
  horns: { name: 'Horned helm', shapes: [
    { d: 'M24 64 C24 40 36 30 50 30 C64 30 76 40 76 64 L76 72 L24 72 Z' },
    { d: 'M16 69 L84 69 L84 80 L16 80 Z' },
    { d: 'M45 78 L55 78 L55 95 L45 95 Z' },
    { d: HORN }, { d: mirror(HORN) },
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
