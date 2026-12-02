// Player actions: applied locally in solo games, sent to the server in online games.
import { applyCommand, type Command } from '../../game/command.ts';
import { net } from '../../net/client.ts';
import { V, spectating } from './view_state.ts';
import { noteRoute } from './routes.ts';
import { uiSound } from './sound/sound.ts';

/** orders to units that get a spoken-to sound (the rest, like training, have their own news) */
const ORDERS = new Set(['move', 'patrol', 'harvest', 'haul', 'fix', 'escort', 'muster', 'board', 'unload', 'return', 'tend']);

export function dispatch(cmd: Command): void {
  if (spectating()) return; // spectators watch; they never give orders
  noteRoute(cmd);
  if (cmd.c === 'attack') uiSound('attack', 0.8);
  else if (cmd.c === 'place') uiSound('place', 0.8);
  else if (ORDERS.has(cmd.c)) uiSound('order', 0.7);
  if (V.online) net.send({ k: 'cmd', cmd });
  else applyCommand(V.team, cmd);
}

export const ids = (list: { id: number }[]): number[] => list.map((e) => e.id);
