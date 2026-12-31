// One decision of a computer player: taken from the turn it has planned, or from a
// new plan. Used on the page, in the Web Worker and in Node alike.

import { getValidActions, pick, seatToAct } from '../engine/index.js';
import { createThinker, SETTINGS } from './planner.js';
import { STYLES } from './value.js';

const NAMES = Object.keys(STYLES);

/**
 * Plans a seat may draw for a game. The lake plan is for two players only: with
 * more it won far less than its share when the computer players were measured.
 */
export const styleNames = (players) => (players > 2 ? NAMES.filter((name) => name !== 'lake') : NAMES);

/** Returns the id of a choice. `memory` and `rng` are changed in place. */
export function think(view, rng, level, memory) {
  const grade = SETTINGS[level] ? level : 'medium';
  const seat = seatToAct(view);
  memory.style ??= grade === 'easy' ? 'balanced' : pick(rng, styleNames(view.players.length));
  const k = view.stack.at(-1).k;
  const thinker = createThinker(seat, rng, grade, memory.style);

  // On a rival's turn there is only the store to bring down: nothing to plan.
  if (view.turn.seat !== seat) return thinker.answer(view).id;

  const planned = memory.turn === view.turn.number ? memory.queue?.[0] : null;
  if (planned && planned.k === k) {
    const found = getValidActions(view).find((one) => one.id === planned.id);
    // A plant in a plan must still be the one that was meant.
    if (found && (!planned.plant || found.plant === planned.plant)) {
      memory.queue = memory.queue.slice(1);
      return found.id;
    }
  }
  const [first, ...others] = thinker.plan(view);
  memory.turn = view.turn.number;
  memory.queue = others;
  return first.id;
}
