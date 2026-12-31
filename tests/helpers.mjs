// Hand-made positions for the tests.

import { COUNT, applyAction, createGame, getValidActions, configOf } from '../src/engine/index.js';

export const [ORA, AVI, SCU, HAR] = [0, 1, 2, 3];
export const [SOIL, MARBLE, GRAIN, TIMBER] = [0, 1, 2, 3];
export const [CHARLES, LORETTA, JEAN, ALAN] = [0, 1, 2, 3];

/** A game with an empty garden, no Count's pieces and no favour tokens. Seat `first` is to play. */
export function game(players = 2, { first = 0, variants = {}, seed = 5 } = {}) {
  const s = createGame({ players, seed, variants, first });
  s.plinthOwner.fill(null);
  s.featureTile.fill(null);
  s.featureOwner.fill(null);
  s.tokens = [[], [], []];
  return s;
}

/** Changes a player: give(s, 0, { goods: [1, 2, 3, 4], influence: 5 }). */
export function give(s, seat, fields) { return Object.assign(s.players[seat], fields); }

const index = (list, id) => {
  const found = list.find((one) => one.id === id);
  if (!found) throw new Error(`no ${id}`);
  return found.index;
};

export function plinth(s, seat, ...ids) {
  for (const id of ids) {
    s.plinthOwner[index(configOf(s).plinths, id)] = seat;
    if (seat !== COUNT) s.players[seat].plinths -= 1;
  }
}
export function statue(s, seat, ...ids) {
  plinth(s, seat, ...ids);
  for (const id of ids) {
    s.statue[index(configOf(s).plinths, id)] = 1;
    s.players[seat].statues -= 1;
  }
}
export function feature(s, seat, id, tile) {
  const i = index(configOf(s).features, id);
  s.featureTile[i] = tile;
  s.featureOwner[i] = seat;
}
export function stage(s, seat, ...ids) { for (const id of ids) s.stageOwner[index(configOf(s).stages, id)] = seat; }

/** Marks cards as played earlier in the cycle: played(s, 0, { lay: SCU, gather: AVI }). */
export function played(s, seat, cards) {
  const p = s.players[seat];
  for (const [card, side] of Object.entries(cards)) {
    p.hand.splice(p.hand.indexOf(card), 1);
    p.slots[side] = { card, as: card, up: true };
  }
}

export const ids = (s) => getValidActions(s).map((a) => a.id);
export const types = (s) => [...new Set(getValidActions(s).map((a) => a.type))];
export const deciding = (s) => s.stack.at(-1)?.k ?? null;

/** Plays choices in turn. Returns the state, with every event in `s.log` of the returned pair. */
export function act(s, ...wanted) {
  const log = [];
  for (const one of wanted) {
    const { state, events } = applyAction(s, one);
    s = state;
    log.push(...events);
  }
  return { s, log };
}

export const only = (log, type) => log.filter((event) => event.type === type);
