// One game from start to finish: saving it, keeping its result, and telling
// analytics that it started, finished or was left. No page code in this file.

import { createController, resumeController } from '../../game/controller.js';
import { gameParams, resultParams, track as sendEvent } from './analytics.js';
import { KEYS } from './config.js';
import { playersFor, variantsFor } from './model.js';
import { keepResult, resultRecord } from './results.js';
import { readJson, removeKey, writeJson } from './store.js';

export function newSeed() {
  const random = globalThis.crypto.getRandomValues(new Uint32Array(2));
  return `${random[0].toString(36)}-${random[1].toString(36)}`;
}

const ready = (deps) => ({
  storage: deps.storage,
  track: deps.track ?? sendEvent,
  clock: deps.clock ?? Date.now,
  chooseAction: deps.chooseAction,
  pause: deps.pause,
});

function wrap(controller, { seconds = 0, abandonSent = false }, { storage, track, clock, pause: wanted }) {
  const since = clock();
  let finished = false;
  let abandoned = abandonSent;
  const played = () => seconds + Math.round((clock() - since) / 1000);
  const params = () => ({ ...gameParams(controller.seats, controller.rulesCode), duration_seconds: played() });

  // A setting of each person's seat, not a move. Not set while a computer player is
  // being asked: that would make its answer out of date.
  let pause = wanted;
  function applyPause() {
    if (!pause || controller.phase === 'over') return;
    for (const { seat, type } of controller.seats) {
      if (type === 'human' && controller.state.players[seat].pause !== pause) controller.setPause(seat, pause);
    }
  }
  applyPause();

  function save() {
    if (finished || controller.phase === 'over') return;
    writeJson(KEYS.save, { game: controller.save(), seconds: played(), abandonSent: abandoned }, storage);
  }

  const stop = controller.subscribe(() => {
    if (controller.phase !== 'over') {
      applyPause();
      save();
      return;
    }
    if (finished) return;
    finished = true;
    removeKey(KEYS.save, storage);
    keepResult(resultRecord(controller, { seconds: played(), at: new Date(clock()) }), storage);
    track('game_end', { ...params(), ...resultParams(controller.seats, controller.standings()) });
  });

  return {
    controller,
    save,
    /** 'quick', 'normal' or 'always'. True if it is in force now, false if after the computer's choice. */
    setPause(value) {
      pause = value;
      if (controller.waitingFor === 'bot') return false;
      applyPause();
      save();
      return true;
    },
    /** The player has left an unfinished game. Told once per game. */
    leave({ closing = false } = {}) {
      if (finished || abandoned || controller.phase === 'over') return;
      abandoned = true;
      save();
      track('game_abandoned', params(), closing ? { transport_type: 'beacon' } : undefined);
    },
    close: stop,
  };
}

export function startSession(setup, deps = {}) {
  const env = ready(deps);
  const controller = createController({
    players: playersFor(setup),
    variants: variantsFor(setup),
    seed: deps.seed ?? newSeed(),
    chooseAction: env.chooseAction,
  });
  const session = wrap(controller, {}, env);
  session.save();
  env.track('game_start', gameParams(controller.seats, controller.rulesCode));
  return session;
}

/** The saved game carried on, or null if there is none or it cannot be read (then it is thrown away). */
export function resumeSession(deps = {}) {
  const env = ready(deps);
  const record = readJson(KEYS.save, env.storage);
  if (!record) return null;
  try {
    const controller = resumeController(record.game, { chooseAction: env.chooseAction });
    if (controller.phase === 'over') throw new Error('finished');
    return wrap(controller, record, env);
  } catch {
    removeKey(KEYS.save, env.storage);
    return null;
  }
}

/** What "Carry on" says, or null when there is no game to carry on. */
export function savedGame(deps = {}) {
  const session = resumeSession(deps);
  if (!session) return null;
  const { controller } = session;
  session.close();
  const people = controller.seats.filter((seat) => seat.type === 'human');
  const turn = controller.state.turn.number;
  if (!people.length) return { words: `Carry on: turn ${turn}, computers only` };
  const { points } = controller.state.players[people[0].seat];
  const who = people.length === 1 ? 'you have' : `${people[0].name} has`;
  return { words: `Carry on: turn ${turn}, ${who} ${points} ${points === 1 ? 'point' : 'points'}` };
}

/** Throws away the saved game, to start another in its place. */
export function discardSave(deps = {}) {
  const session = resumeSession(deps);
  if (session) {
    session.leave();
    session.close();
  }
  removeKey(KEYS.save, deps.storage);
}
