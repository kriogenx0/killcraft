// The computer's navy (game/ai_naval.ts) follows the sea's counters: Submarines against big
// warships, Destroyers and Speed Boats against Submarines, and a hunter or two in any fleet.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reachAge } from './age.testkit.ts';
import { G } from './state.ts';
import { GRASS, MH, MW, SHALLOW, WATER } from './const.ts';
import { ais } from './ai.ts';
import { initWorld } from './world.ts';
import { addBuilding, addUnit } from './entity.ts';
import { rebuildBlk } from './map.ts';
import { pickWarship } from './ai_naval.ts';
import type { UnitType } from '../data/unit.ts';

const SHORE = 40;
const CAN = ['longship', 'speedboat', 'ironclad', 'submarine', 'destroyer', 'cruiser'];

beforeEach(() => {
  G.reveal = true;
  G.demo = true;
  ais[0].on = ais[1].on = false;
  initWorld(99);
  G.banned = [];
  G.ents = [];
  G.byId.clear();
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) G.terr[y * MW + x] = x < SHORE ? GRASS : x < SHORE + 1 ? SHALLOW : WATER;
  rebuildBlk();
  for (let t = 0; t < 2; t++) addBuilding('yard', t, 4, t ? MH - 6 : 30, false);
  rebuildBlk();
  reachAge(0, 2);
  G.credits[0] = 20000; G.oil[0] = 5000; G.wood[0] = 5000;
});

afterEach(() => {
  ais[1].on = true;
  G.demo = false;
  G.reveal = false;
});

/** How often each ship is picked over many tries. */
function picks(n = 400): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) { const t = pickWarship(0, CAN); if (t) out[t] = (out[t] ?? 0) + 1; }
  return out;
}
const fleet = (team: number, type: UnitType, n: number, x: number, y: number) => { for (let i = 0; i < n; i++) addUnit(type, team, (x + i * 2) * 32 + 16, y * 32 + 16); };

describe('the computer picks warships by the sea counters', () => {
  it('answers Ironclads and Cruisers with Submarines', () => {
    fleet(1, 'ironclad', 3, SHORE + 20, 80);
    fleet(1, 'cruiser', 1, SHORE + 20, 84);
    fleet(0, 'destroyer', 2, SHORE + 10, 30); // already has hunters, so no hunter is forced
    const p = picks();
    expect(p.submarine ?? 0).toBeGreaterThan(160);
  });

  it('answers Submarines it has seen with Destroyers', () => {
    fleet(1, 'submarine', 3, SHORE + 10, 30);
    fleet(0, 'ironclad', 1, SHORE + 12, 30); // right on top of them, so the subs show (they spot 1 tile)
    G.ents.filter((e) => e.type === 'submarine').forEach((e) => { e.shownT = G.gameT + 10; });
    const p = picks();
    expect((p.destroyer ?? 0) + (p.speedboat ?? 0)).toBe(400);
    expect(p.destroyer ?? 0).toBeGreaterThan(p.speedboat ?? 0);
  });

  it('knows nothing of Submarines it never saw', () => {
    fleet(1, 'submarine', 3, SHORE + 30, 100);
    fleet(0, 'ironclad', 1, SHORE + 10, 30); // far away: no sighting, no hunter forced by a small fleet
    const p = picks();
    expect(p.destroyer ?? 0).toBeLessThan(250);
  });

  it('keeps a Submarine hunter in every fleet of four', () => {
    fleet(0, 'ironclad', 4, SHORE + 10, 30);
    const p = picks();
    expect((p.destroyer ?? 0) + (p.speedboat ?? 0)).toBe(400);
  });

  it('answers light warships with Ironclads and Cruisers', () => {
    fleet(1, 'destroyer', 4, SHORE + 20, 80);
    fleet(0, 'destroyer', 1, SHORE + 10, 30);
    const p = picks();
    expect((p.ironclad ?? 0) + (p.cruiser ?? 0)).toBeGreaterThan(p.submarine ?? 0);
    expect((p.ironclad ?? 0) + (p.cruiser ?? 0)).toBeGreaterThan(180);
  });
});
