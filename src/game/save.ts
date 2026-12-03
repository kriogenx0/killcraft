// Save and restore a whole game in progress, so a solo game survives a page refresh. The saved
// form is a structured clone (IndexedDB stores it as is): entities keep pointing at the same
// objects, and typed arrays, Maps and Sets come back as they were.
import { G, setMapSize } from './state.ts';
import { ais } from './ai.ts';
import { emptyProduction } from './production.ts';
import { noUpgrades } from './upgrade.ts';

/** Parts of G that are per-process settings or short-lived effects, not the game itself. */
const SKIP = new Set<string>(['headless', 'visualOnly', 'fx', 'vis']);

export interface SavedWorld {
  /** bumped when the saved shape changes, so an old save is ignored rather than half-loaded */
  v: number;
  g: Record<string, unknown>;
  ais: typeof ais;
}

/** Bumped when saves stop fitting: 2 is the 96×96 map, so a game saved on the old 64×64 map isn't restored. */
export const SAVE_VERSION = 2;

/** A copy of the game as it stands (structured-cloneable; clone it before keeping it in memory). */
export function captureWorld(): SavedWorld {
  const g: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(G)) if (!SKIP.has(k)) g[k] = v;
  return { v: SAVE_VERSION, g, ais };
}

const isTyped = (v: unknown): v is Uint8Array | Int8Array | Int16Array | Int32Array | Float32Array => ArrayBuffer.isView(v) && !(v instanceof DataView);

/** Put a saved game back in place. Typed arrays are copied into the existing ones, which other modules may hold. */
export function restoreWorld(s: SavedWorld): boolean {
  if (!s || s.v !== SAVE_VERSION || !s.g) return false;
  const live = G as unknown as Record<string, unknown>;
  // back to the map's size first (a water map is bigger), so the saved grids fit
  setMapSize(Number(s.g.mw) || 96, Number(s.g.mh) || 96);
  for (const [k, v] of Object.entries(s.g)) {
    if (SKIP.has(k) || !(k in G)) continue;
    const cur = live[k];
    if (isTyped(cur) && isTyped(v) && cur.length === v.length) cur.set(v as never);
    else live[k] = v;
  }
  // advanced spells became research (2026-12-01): a game saved before then keeps every spell it had
  if (!('spells' in s.g)) G.spells = G.era.map(() => ['shield', 'freeze']);
  // the Storm Caller merged into the Queen (2026-12-03): its troops and orders carry on as Queens
  const merged = (t: unknown) => (t === 'stormcaller' ? 'tidecaller' : t);
  for (const e of G.ents) e.type = merged(e.type) as typeof e.type;
  for (const lines of G.prod as unknown as Record<string, { type: unknown }[] | unknown>[]) for (const q of Object.values(lines)) if (Array.isArray(q)) for (const it of q) it.type = merged(it.type);
  // the When attacked setting is gone (2026-11-30): the attack mode decides it, so drop old picks
  for (const e of G.ents) delete e.react;
  // lines and upgrade tracks added since the game was saved (the Engine Works', 2026-12-01)
  G.prod = G.prod.map((p) => ({ ...emptyProduction(), ...p }));
  G.upg = G.upg.map((u) => ({ ...noUpgrades(), ...u }));
  G.fx = [];
  G.vis = G.sight[G.viewer] ?? G.sight[0];
  ais.length = 0;
  ais.push(...s.ais);
  return true;
}
