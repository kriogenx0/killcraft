// Player commands. Every player action goes through here, whether applied locally (solo) or
// received from a network client (online), so the server can validate everything a client asks for.
import { G, REACTS, STANCES, allied, isHarvester, isShip, say, targetable, unitDef, valid, withGrid, type Ent, type React, type Stance } from './state.ts';
import { isTransport, moveMixed, orderBoard, orderLand, orderTrawl } from './naval.ts';
import { MW, MH, TREE, TS } from './const.ts';
import { UNIT_TYPES } from '../data/unit.ts';
import { BLD_TYPES, type BldType } from '../data/building.ts';
import { TECH_TYPES } from '../data/era.ts';
import { canBeEscorted, groupMove, orderAttack, orderEscort, orderChop, orderFix, orderHarvest, orderHaul, orderReturn, orderStop, setOrder, setReact, setStance } from './order.ts';
import { cancel, enqueue, startSite, toggleHold, type Buildable } from './production.ts';
import { scrap, toggleRepair } from './building.ts';
import { toggleRefit } from './refit.ts';
import { rallyArmy } from './rally.ts';
import { doneFleeing } from './evade.ts';
import { GATHER, forgetAether, forgetResume, recruitTo, sendGather, type GatherRes } from './autogather.ts';
import { revive } from './revive.ts';
import { setWards } from './ward.ts';
import { clearWaypoints, queueMove } from './waypoint.ts';

export type Command =
  /** queue: go there after the stops the units already have (Shift+right-click, or a long press on touch) */
  | { c: 'move'; ids: number[]; tx: number; ty: number; form?: boolean; queue?: boolean }
  | { c: 'patrol'; ids: number[]; tx: number; ty: number; form?: boolean }
  | { c: 'stance'; ids: number[]; stance: Stance }
  | { c: 'react'; ids: number[]; react: React }
  | { c: 'stop'; ids: number[] }
  /** Return Aether on or off: on (the default), a unit carrying Aether walks it home before taking orders */
  | { c: 'aether'; ids: number[]; on: boolean }
  | { c: 'tend'; ids: number[] }
  | { c: 'harvest'; ids: number[]; tx: number; ty: number }
  | { c: 'return'; ids: number[] }
  | { c: 'haul'; ids: number[]; target: number }
  /** set Workers to Auto, or to gather one resource from what's nearest the base */
  | { c: 'gather'; ids: number[]; res: GatherRes }
  | { c: 'fix'; ids: number[]; target: number }
  /** follow a friendly unit, keep close round it and fight off enemies that come at it */
  | { c: 'escort'; ids: number[]; target: number }
  /** fight one enemy unit or building until it falls */
  | { c: 'attack'; ids: number[]; target: number }
  | { c: 'rally'; id: number; x: number; y: number }
  /** the army rally point: every producer's new troops go there (troops already out stay put) */
  | { c: 'muster'; x: number; y: number }
  | { c: 'build'; type: Buildable }
  | { c: 'hold'; type: Buildable }
  | { c: 'cancel'; type: Buildable }
  | { c: 'place'; type: BldType; tx: number; ty: number; ex?: number; ey?: number }
  | { c: 'repair'; id: number }
  /** send a Worker to haul from an Oil Derrick */
  | { c: 'recruit'; id: number }
  | { c: 'scrap'; id: number }
  | { c: 'upgrade'; id: number }
  /** give a fallen ally a new Town Hall and two Workers (team games) */
  | { c: 'revive'; team: number }
  /** troops go down to the shore and climb aboard one of the side's transports (game/naval.ts) */
  | { c: 'board'; ids: number[]; target: number }
  /** transports land everyone aboard on the shore by a spot (game/naval.ts) */
  | { c: 'unload'; ids: number[]; tx: number; ty: number };

const MAX_IDS = 200;
const BUILDABLE = new Set<string>([...UNIT_TYPES, ...BLD_TYPES, ...TECH_TYPES]);

const isInt = (v: unknown): v is number => Number.isInteger(v);
const inMap = (x: unknown, y: unknown): boolean => isInt(x) && isInt(y) && x >= 0 && y >= 0 && x < MW && y < MH;
const inWorld = (x: unknown, y: unknown): boolean => typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 && x <= MW * TS && y <= MH * TS;
const isIds = (v: unknown): v is number[] => Array.isArray(v) && v.length <= MAX_IDS && v.every(isInt);

/** Check the shape of an untrusted command. Returns null if anything is off. */
export function parseCommand(raw: unknown): Command | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  switch (o.c) {
    case 'move':
    case 'patrol':
      return isIds(o.ids) && inMap(o.tx, o.ty) ? { c: o.c, ids: o.ids, tx: o.tx as number, ty: o.ty as number, ...(o.form === true ? { form: true } : {}), ...(o.c === 'move' && o.queue === true ? { queue: true } : {}) } : null;
    case 'stance':
      return isIds(o.ids) && (STANCES as readonly unknown[]).includes(o.stance) ? { c: 'stance', ids: o.ids, stance: o.stance as Stance } : null;
    case 'react':
      return isIds(o.ids) && (REACTS as readonly unknown[]).includes(o.react) ? { c: 'react', ids: o.ids, react: o.react as React } : null;
    case 'aether':
      return isIds(o.ids) && typeof o.on === 'boolean' ? { c: 'aether', ids: o.ids, on: o.on } : null;
    case 'stop':
    case 'tend':
    case 'return':
      return isIds(o.ids) ? { c: o.c, ids: o.ids } : null;
    case 'gather':
      return isIds(o.ids) && (GATHER as readonly unknown[]).includes(o.res) ? { c: 'gather', ids: o.ids, res: o.res as GatherRes } : null;
    case 'haul':
    case 'fix':
    case 'attack':
    case 'escort':
    case 'board':
      return isIds(o.ids) && isInt(o.target) ? { c: o.c, ids: o.ids, target: o.target } : null;
    case 'harvest':
    case 'unload':
      return isIds(o.ids) && inMap(o.tx, o.ty) ? { c: o.c, ids: o.ids, tx: o.tx as number, ty: o.ty as number } : null;
    case 'rally':
      return isInt(o.id) && inWorld(o.x, o.y) ? { c: 'rally', id: o.id, x: o.x as number, y: o.y as number } : null;
    case 'muster':
      return inWorld(o.x, o.y) ? { c: 'muster', x: o.x as number, y: o.y as number } : null;
    case 'build':
    case 'hold':
    case 'cancel':
      return typeof o.type === 'string' && BUILDABLE.has(o.type) ? { c: o.c as 'build' | 'hold' | 'cancel', type: o.type as Buildable } as Command : null;
    case 'place':
      if (typeof o.type !== 'string' || !(BLD_TYPES as readonly string[]).includes(o.type) || !inMap(o.tx, o.ty)) return null;
      // walls: the far end of a dragged line
      if (o.ex !== undefined || o.ey !== undefined) return inMap(o.ex, o.ey) ? { c: 'place', type: o.type as BldType, tx: o.tx as number, ty: o.ty as number, ex: o.ex as number, ey: o.ey as number } : null;
      return { c: 'place', type: o.type as BldType, tx: o.tx as number, ty: o.ty as number };
    case 'repair':
    case 'recruit':
    case 'scrap':
    case 'upgrade':
      return isInt(o.id) ? { c: o.c, id: o.id } : null;
    case 'revive':
      return isInt(o.team) && o.team >= 0 && o.team < 4 ? { c: 'revive', team: o.team } : null;
    default:
      return null;
  }
}

/** The team's own living units among the ids (anything else is ignored). */
function ownUnits(team: number, ids: number[]): Ent[] {
  return ids.map(valid).filter((e): e is Ent => !!e && e.team === team && e.kind === 'unit');
}

function ownBuilding(team: number, id: number): Ent | null {
  const b = valid(id);
  return b && b.team === team && b.kind === 'bld' ? b : null;
}

/** Carry out a command for a team. Silently ignores anything the team isn't allowed to do. */
export function applyCommand(team: number, cmd: Command): void {
  // any other order for a Worker ends "fix, then harvest"
  // a new order replaces the job a Worker meant to go back to (a change of stance doesn't)
  if ('ids' in cmd && cmd.c !== 'tend' && cmd.c !== 'stance' && cmd.c !== 'aether') for (const u of ownUnits(team, cmd.ids)) { forgetResume(u); forgetAether(u); doneFleeing(u); }
  // a new order (not a queued move, and not a change of how they fight) drops the stops still to come
  if ('ids' in cmd && cmd.c !== 'tend' && cmd.c !== 'stance' && cmd.c !== 'react' && cmd.c !== 'aether' && !(cmd.c === 'move' && cmd.queue)) ownUnits(team, cmd.ids).forEach(clearWaypoints);
  // units walking Aether home take the order once it's banked
  if ('ids' in cmd && cmd.c !== 'tend' && cmd.c !== 'stance' && cmd.c !== 'aether' && ownUnits(team, cmd.ids).some((u) => u.aeRun))
    say(team, 'Carrying Aether home first. Turn off Return Aether to send them now');
  // a Medic ordered along with other units looks after them (game/ward.ts)
  if ('ids' in cmd && cmd.c !== 'stance' && cmd.c !== 'react' && cmd.c !== 'aether' && cmd.c !== 'tend') setWards(ownUnits(team, cmd.ids), cmd.c === 'attack' ? cmd.target : undefined);
  switch (cmd.c) {
    case 'aether':
      for (const u of ownUnits(team, cmd.ids)) u.aeKeep = cmd.on ? undefined : true;
      break;
    case 'tend':
      // Workers fix everything damaged nearby (buildings, sites, wounded units), then go back to harvesting
      // the Fix, then harvest stance (sent by older clients as its own command)
      for (const u of ownUnits(team, cmd.ids)) if (u.type === 'worker') { setStance(u, 'tend'); u.scan = 0; }
      break;
    case 'move':
      if (cmd.queue) queueMove(ownUnits(team, cmd.ids), cmd.tx, cmd.ty, cmd.form);
      // ships move on the water; a loaded transport sent onto land goes to the shore there and lands its troops
      else moveMixed(ownUnits(team, cmd.ids), cmd.tx, cmd.ty, (us, x, y) => groupMove(us, x, y, false, cmd.form));
      break;
    case 'patrol':
      // only units that can fight patrol, and Medics (they heal the wounded along the way)
      {
        const us = ownUnits(team, cmd.ids).filter((u) => unitDef(u).weapon || u.type === 'medic');
        withGrid(true, () => groupMove(us.filter(isShip), cmd.tx, cmd.ty, true));
        groupMove(us.filter((u) => !isShip(u)), cmd.tx, cmd.ty, true, cmd.form);
      }
      break;
    case 'stance':
      for (const u of ownUnits(team, cmd.ids)) setStance(u, cmd.stance);
      break;
    case 'react':
      for (const u of ownUnits(team, cmd.ids)) setReact(u, cmd.react);
      break;
    case 'stop':
      ownUnits(team, cmd.ids).forEach(orderStop);
      break;
    case 'harvest':
      // on a tree, Workers chop wood; elsewhere, harvesters and Workers dig ore
      for (const u of ownUnits(team, cmd.ids)) if (isHarvester(u)) (G.terr[cmd.ty * MW + cmd.tx] === TREE ? orderChop : orderHarvest)(u, cmd.tx, cmd.ty);
      // Work Boats fish the sea ore or oil there (or the nearest)
      else if (unitDef(u).trawl && !orderTrawl(u, cmd.tx, cmd.ty)) say(team, 'No ore or oil out on the water');
      break;
    case 'board': {
      const t = valid(cmd.target);
      if (t && t.team === team && isTransport(t)) orderBoard(ownUnits(team, cmd.ids), t);
      break;
    }
    case 'unload':
      for (const u of ownUnits(team, cmd.ids)) if (isTransport(u) && u.aboard?.length && !orderLand(u, cmd.tx, cmd.ty)) say(team, 'No shore to land on there');
      break;
    case 'return':
      for (const u of ownUnits(team, cmd.ids)) if (isHarvester(u) || unitDef(u).trawl) orderReturn(u);
      break;
    case 'gather': {
      let sent = 0;
      for (const u of ownUnits(team, cmd.ids)) if (sendGather(u, cmd.res)) sent++;
      if (!sent && ownUnits(team, cmd.ids).some((u) => u.type === 'worker')) say(team, cmd.res === 'oil' ? 'Build an Oil Derrick first' : cmd.res === 'aether' ? 'No Aether left on the map' : cmd.res === 'wood' ? 'Nowhere to take wood' : cmd.res === 'auto' ? 'Nothing to gather near a drop-off' : 'Nowhere to take ore');
      break;
    }
    case 'haul': {
      const b = ownBuilding(team, cmd.target);
      if (b && b.done && (b.type === 'mill' || b.type === 'derrick')) for (const u of ownUnits(team, cmd.ids)) if (isHarvester(u)) orderHaul(u, b);
      break;
    }
    case 'fix': {
      // Workers mend one of the side's own buildings or units, or help a teammate build or repair
      const t = valid(cmd.target);
      if (t && allied(t.team, team) && t.kind !== 'source') for (const u of ownUnits(team, cmd.ids)) if (u.type === 'worker' && u !== t) orderFix(u, t);
      break;
    }
    case 'attack': {
      // armed units go for that enemy and stay on it; Workers carry on with their jobs. Medics sent
      // with them stop where they're going and hang back behind the group (game/ward.ts backSpot)
      const t = valid(cmd.target);
      if (t && targetable(team, t)) for (const u of ownUnits(team, cmd.ids)) {
        if (unitDef(u).weapon && !isHarvester(u)) orderAttack(u, t);
        else if (u.type === 'medic' && u.shy != null && u.order?.t !== 'heal') { setOrder(u, null); u.scan = 0; }
      }
      break;
    }
    case 'escort': {
      // fighters and Medics guard one of the side's own units or a teammate's
      const w = valid(cmd.target);
      if (w && allied(w.team, team) && canBeEscorted(w)) orderEscort(ownUnits(team, cmd.ids).filter((u) => u !== w), w);
      break;
    }
    case 'rally': {
      const b = ownBuilding(team, cmd.id);
      if (b) b.rally = { x: cmd.x, y: cmd.y };
      break;
    }
    case 'muster':
      rallyArmy(team, cmd.x, cmd.y);
      break;
    case 'build':
      enqueue(team, cmd.type); // paid in full the moment it's queued; turned down if the side can't pay
      break;
    case 'hold':
      toggleHold(team, cmd.type);
      break;
    case 'cancel':
      cancel(team, cmd.type);
      break;
    case 'place':
      startSite(team, cmd.type, cmd.tx, cmd.ty, cmd.ex, cmd.ey, true);
      break;
    case 'recruit': {
      const b = ownBuilding(team, cmd.id);
      if (b && b.type === 'derrick' && b.done && !recruitTo(b)) say(team, 'No Worker to send');
      break;
    }
    case 'repair': {
      const b = ownBuilding(team, cmd.id);
      if (b) toggleRepair(b);
      break;
    }
    case 'scrap': {
      const b = ownBuilding(team, cmd.id);
      if (b) scrap(b);
      break;
    }
    case 'upgrade': {
      const b = ownBuilding(team, cmd.id);
      if (b) toggleRefit(b);
      break;
    }
    case 'revive':
      revive(team, cmd.team);
      break;
  }
}
