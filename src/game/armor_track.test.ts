import { describe, expect, it } from 'vitest';
import { UNIT, type UnitType } from '../data/unit.ts';
import { armorFactor, armorTrack } from './upgrade.ts';
import { G, type Ent } from './state.ts';

// Alex 2026-12-02: the units that show armour spikes are exactly the ones armour upgrades protect
describe('armour upgrades', () => {
  it('protect soldiers, knights, Guardians and ground war machines, and nothing else', () => {
    const inf = Object.keys(UNIT).filter((t) => armorTrack(t as UnitType) === 'infArmor').sort();
    const veh = Object.keys(UNIT).filter((t) => armorTrack(t as UnitType) === 'vehArmor').sort();
    expect(inf).toEqual(['crossbowman', 'flamer', 'guardian', 'gunner', 'hexblade', 'knight', 'rifleman', 'rocket', 'swordsman', 'wraith']);
    expect(veh).toEqual(['artillery', 'catapult', 'harvester', 'heavy', 'jeep', 'phantom', 'starfall', 'tank']);
  });

  it('cut damage only on the units they protect', () => {
    G.upg[0] = { infWeapon: 0, infArmor: 2, vehWeapon: 0, vehArmor: 3, engine: 0, powder: 0 };
    const u = (type: string) => ({ kind: 'unit', type, team: 0 }) as Ent;
    expect(armorFactor(u('rifleman'))).toBeCloseTo(0.8);
    expect(armorFactor(u('tank'))).toBeCloseTo(0.7);
    for (const t of ['worker', 'medic', 'spy', 'mage', 'cyclops', 'helicopter', 'destroyer', 'juggernaut', 'giant']) expect(armorFactor(u(t))).toBe(1);
  });
});
