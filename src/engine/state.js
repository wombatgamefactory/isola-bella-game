// The game as plain JSON: setting it up, copying it, hiding what is face down,
// and the simple questions asked of it everywhere.

import { SIDES } from './constants.js';
import { configOf, getConfig } from './config.js';
import { createRng, randomInt, shuffle } from './rng.js';
import { resolveVariants } from './variants.js';

export const STATE_VERSION = 1;
/** Written in plinthOwner and featureOwner for the Count's pieces. */
export const COUNT = -1;

const copiesOf = (table) => Object.values(table).flatMap((one) => Array(one.copies).fill(one.id));

/**
 * Sets up a game (section 4), ready for the first player's first choice.
 *   players   2, 3 or 4
 *   seed      any number or text; the same seed gives the same set-up
 *   variants  rule switches, e.g. { build: 'on' }
 *   first     seat of the first player; random if absent (4.11)
 */
export function createGame({ players, seed = 0, variants = {}, first = null }) {
  const resolved = resolveVariants(variants, players);
  const cfg = getConfig(players, resolved);
  const { setup } = cfg;
  if (first !== null && !(Number.isInteger(first) && first >= 0 && first < players)) throw new Error(`There is no seat ${first}.`);
  const rng = createRng(seed);

  // 4.3: the Count's plinths. 4.4: the feature tiles and the Count's features.
  const plinthOwner = cfg.plinths.map((space) => (space.count ? COUNT : null));
  const tilePiles = [0, 1, 2].map((terrace) => shuffle(rng, copiesOf(Object.fromEntries(Object.entries(cfg.tiles).filter(([, tile]) => tile.terrace === terrace)))));
  const featureTile = cfg.features.map((space) => (space.count ? tilePiles[space.terrace].pop() : null));
  const featureOwner = cfg.features.map((space) => (space.count ? COUNT : null));
  const display = cfg.shown.map((count, terrace) => Array.from({ length: count }, () => tilePiles[terrace].pop() ?? null)); // 4.5

  // 4.6: one admirer pile for each terrace of each side; index = side * 3 + terrace
  const admirerPiles = Array.from({ length: SIDES.length * 3 }, (_, i) =>
    shuffle(rng, copiesOf(Object.fromEntries(Object.entries(cfg.admirers).filter(([, one]) => one.side * 3 + one.terrace === i)))));
  const admirerUp = admirerPiles.map((pile) => pile.pop() ?? null);

  const toolPile = shuffle(rng, copiesOf(cfg.tools)); // 4.7
  const toolsUp = toolPile.splice(-setup.toolsShown).reverse();
  const tokenPile = shuffle(rng, copiesOf(cfg.tokens)); // 4.8: the rest go back in the box
  const tokens = cfg.favourSteps.map(() => tokenPile.splice(-setup.tokensPerStep));
  const plantPile = shuffle(rng, cfg.plants.flatMap((plant) => Array(plant.copies).fill(plant.id))); // 4.9
  const nursery = cfg.nurseryPrices.map(() => plantPile.pop() ?? null);
  const firstSeat = first ?? randomInt(rng, players); // 4.11

  const state = {
    version: STATE_VERSION,
    seed: String(seed),
    variants: Object.freeze(resolved),
    phase: 'play', //                 'play', 'last' (last turns, 14.2) or 'over'
    first: firstSeat,
    // the board: one entry for each space, in the order of the spreadsheets
    plinthOwner, //                   null empty, -1 the Count, or a seat
    statue: cfg.plinths.map(() => 0), // 1 if a statue stands on that plinth
    featureTile,
    featureOwner,
    stageOwner: cfg.stages.map(() => null),
    boats: [0, 0, 0, 0], //           load of the boat of each side's route
    // the shared displays
    display, //                       feature tiles face up: [Lower, Middle, Upper], null for a gap
    admirerUp, //                     the face-up admirer of each pile, side * 3 + terrace
    toolsUp,
    tokens, //                        favour tokens on the three steps
    nursery, //                       the plant at each price, dearest first
    // face down
    tilePiles,
    admirerPiles,
    toolPile,
    plantPile,
    sundial: { done: 0, fete: 0, last: null }, // Rests counted, the next fête (0 to 3), who moved it last
    lastLeft: [], //                  seats still to take their last turn
    turn: null,
    stack: [], //                     decisions waiting to be made, the current one last
    result: null,
    players: Array.from({ length: players }, (_, seat) => ({
      seat,
      hand: cfg.hand.slice(),
      slots: [null, null, null, null], // { card, as, up } played to each side this cycle
      goods: [setup.startSoil, setup.startMarble, setup.startGrain, setup.startTimber],
      ducats: setup.startDucats,
      influence: cfg.seatInfluence[(seat - firstSeat + players) % players], // 4.12
      favour: setup.startFavour,
      points: setup.startPoints,
      sources: {},
      peacocks: SIDES.map(() => cfg.peacocksPerColumn), // left in each column
      plinths: setup.plinthsPerPlayer,
      statues: setup.statuesPerPlayer,
      pennants: Array(setup.pennantsPerPlayer).fill(1), // the 3 by 3 grid, row by row
      guest: 0, //                    sides walked past the gate: 0 at the gate, 1 after the Orangery ... 3 after the Yard
      tools: [],
      admirers: [],
      plants: cfg.plants.map(() => 0),
      turns: 0,
      rests: 0,
      pause: 'normal', //             see setPause
    })),
  };
  startTurn(state, firstSeat);
  return state;
}

/** Puts a player's turn in front. Used by createGame and by the engine. */
export function startTurn(state, seat) {
  const number = (state.turn?.number ?? 0) + 1;
  state.players[seat].turns += 1;
  state.turn = {
    number, seat, last: state.phase === 'last',
    rest: false, //          true once this turn is a Rest
    cards: 0, //             cards played this turn
    second: false, //        the second card has been paid for
    toolUsed: false, //      a tool was used, so this must be a card turn (11.7)
    toolUses: {}, //         uses this turn by tool id
    admirersUsed: [], //     'seat:id' of admirers that have worked this turn (11.1)
    newAdmirer: null, //     does not work on the card that brought it (11.2)
  };
  state.stack = [{ k: 'turn', seat }];
}

export function cloneState(state) {
  return {
    ...state,
    plinthOwner: state.plinthOwner.slice(),
    statue: state.statue.slice(),
    featureTile: state.featureTile.slice(),
    featureOwner: state.featureOwner.slice(),
    stageOwner: state.stageOwner.slice(),
    boats: state.boats.slice(),
    display: state.display.map((row) => row.slice()),
    admirerUp: state.admirerUp.slice(),
    toolsUp: state.toolsUp.slice(),
    tokens: state.tokens.map((step) => step.slice()),
    nursery: state.nursery.slice(),
    tilePiles: state.tilePiles.map((pile) => pile.slice()),
    admirerPiles: state.admirerPiles.map((pile) => pile.slice()),
    toolPile: state.toolPile.slice(),
    plantPile: state.plantPile.slice(),
    sundial: { ...state.sundial },
    lastLeft: state.lastLeft.slice(),
    turn: state.turn && { ...state.turn, toolUses: { ...state.turn.toolUses }, admirersUsed: state.turn.admirersUsed.slice() },
    stack: state.stack.map((frame) => ({ ...frame })), // anything inside a frame is replaced, never changed
    players: state.players.map((p) => ({
      ...p,
      hand: p.hand.slice(),
      slots: p.slots.slice(),
      goods: p.goods.slice(),
      sources: { ...p.sources },
      peacocks: p.peacocks.slice(),
      pennants: p.pennants.slice(),
      tools: p.tools.slice(),
      admirers: p.admirers.slice(),
      plants: p.plants.slice(),
    })),
  };
}

/**
 * What a player may know. Everything on the table is open; only the order of the
 * face-down piles and the seed are hidden. The piles are sorted, so they show
 * what is left (anyone could work that out) but not what comes next. The result
 * is a complete game, so a computer player can try moves on it.
 */
export function viewFor(state, seat) {
  if (!state.players[seat]) throw new Error(`There is no seat ${seat}.`);
  const view = cloneState(state);
  view.seed = null;
  view.tilePiles.forEach((pile) => pile.sort());
  view.admirerPiles.forEach((pile) => pile.sort());
  view.toolPile.sort();
  view.plantPile.sort();
  return view;
}

/** Shuffles the face-down piles of a view, for a computer player that looks ahead by sampling. */
export function shuffleHidden(view, rng) {
  const copy = cloneState(view);
  copy.tilePiles = copy.tilePiles.map((pile) => shuffle(rng, pile));
  copy.admirerPiles = copy.admirerPiles.map((pile) => shuffle(rng, pile));
  copy.toolPile = shuffle(rng, copy.toolPile);
  copy.plantPile = shuffle(rng, copy.plantPile);
  return copy;
}

// ---------------------------------------------------------------- questions

/** Whose choice it is now, or null when the game is over. Not always the player whose turn it is. */
export const seatToAct = (state) => state.stack.at(-1)?.seat ?? null;

/** Goods and ducats in a storehouse (8.2). */
export const stored = (player) => player.goods[0] + player.goods[1] + player.goods[2] + player.goods[3] + player.ducats;

/** Cards played since the last Rest (5.2). */
export const cardsPlayed = (player) => player.slots.reduce((n, slot) => n + (slot ? 1 : 0), 0);

/** The total of the empty plinth spaces on a side (3.6), or on its terraces up to `upTo`. */
export function viewOf(state, side, upTo = 2) {
  let sum = 0;
  for (const space of configOf(state).plinths) {
    if (space.side === side && space.terrace <= upTo && state.plinthOwner[space.index] === null) sum += space.value;
  }
  return sum;
}
export const allViews = (state) => SIDES.map((_, side) => viewOf(state, side));

/** The terrace of a player's highest statue, or -1. */
export function highestStatue(state, seat) {
  let top = -1;
  for (const space of configOf(state).plinths) {
    if (state.statue[space.index] && state.plinthOwner[space.index] === seat && space.terrace > top) top = space.terrace;
  }
  return top;
}

/** Terraces above the highest one a player may build on for free (6.6). */
export const terracesSkipped = (state, seat, terrace) => Math.max(0, terrace - highestStatue(state, seat) - 1);

/** The side a guest stands on, or null at the gate. */
export const guestSide = (player) => (player.guest === 0 ? null : player.guest - 1);

export const countStatues = (state, seat) => state.statue.reduce((n, s, i) => n + (s && state.plinthOwner[i] === seat ? 1 : 0), 0);
export const countFeatures = (state, seat) => state.featureOwner.filter((owner) => owner === seat).length;
export const countStages = (state, seat) => state.stageOwner.filter((owner) => owner === seat).length;
