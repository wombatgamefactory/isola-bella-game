// The one interface the screens use. It holds the game and the seats, puts one
// question at a time, lets computer players choose, and reports everything as
// events with captions. It works out no rules: it asks the engine.

import {
  FETES, VARIANTS, allViews, applyAction, blockedActions, configOf, createGame, createRng, feteForecast, findAction, getValidActions,
  rulesCode, seatToAct, setPause as withPause, standings, viewFor, whyNot, STATE_VERSION, DATA_FILES,
} from '../engine/index.js';
import { openingRecord, recordEvents, summarise } from './insight.js';
import { randomAction } from './random-bot.js';
import { COLOURS, DEFAULT_NAMES, captionOf, describeChoice, promptOf } from './text.js';

/** Goes up when a change of rules or steps means an older saved game can't be carried on. */
export const SAVE_VERSION = 1;

/** Events that would give away what was face down. Left out of previews. */
const HIDDEN = new Set(['displayFilled', 'admirerTurned', 'toolTurned', 'nurseryFilled', 'chose']);

const copy = (value) => JSON.parse(JSON.stringify(value));

function seatPlayers(players) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 4) throw new Error('Isola Bella is for 2 to 4 players.');
  const free = Object.keys(COLOURS).filter((colour) => !players.some((one) => one.colour === colour));
  const names = DEFAULT_NAMES.filter((name) => !players.some((one) => one.name === name));
  const seats = players.map((one, seat) => {
    if (one.type !== 'human' && one.type !== 'bot') throw new Error(`Seat ${seat} must be "human" or "bot".`);
    if (one.colour && !COLOURS[one.colour]) throw new Error(`There is no colour "${one.colour}".`);
    return { seat, type: one.type, level: one.type === 'bot' ? one.level ?? 'random' : null, colour: one.colour ?? free.shift(), name: String(one.name ?? '').trim() || names.shift() };
  });
  if (new Set(seats.map((one) => one.colour)).size < seats.length) throw new Error('Two players have the same colour.');
  return seats;
}

function build(game, { chooseAction = randomAction } = {}) {
  let { state } = game;
  const { seats, botRngs, memories, history, record } = game;
  let refusals = game.refusals ?? 0;
  let undoList = []; // positions before each choice of this turn, oldest first
  let cached = null;
  const listeners = new Set();
  const names = seats.map((one) => one.name);

  const toAct = () => seatToAct(state);
  const waitingFor = () => (toAct() === null ? 'nobody' : seats[toAct()].type);
  const say = (reason) => ({ ok: false, reason, events: [] });
  const dress = (on, a) => ({ ...a, ...describeChoice(on, a) });

  function stepOf(on) {
    const frame = on.stack.at(-1);
    if (!frame) return { name: 'over', seat: null, prompt: 'The game is over.', choices: [], extras: [], blocked: [] };
    const all = getValidActions(on).map((a) => dress(on, a));
    const extra = (a) => a.type === 'swap' || a.type === 'tool';
    return {
      name: frame.k, seat: frame.seat, prompt: promptOf(on, names), choices: all.filter((a) => !extra(a)), extras: all.filter(extra),
      get blocked() { return blockedActions(on).map(({ block, ...a }) => ({ ...dress(on, a), reason: block })); },
    };
  }

  function publish(events, turn) {
    for (const event of events) {
      if (event.type === 'turnStarted') ({ turn } = event);
      const caption = captionOf(event, state, names);
      if (caption) {
        event.caption = caption;
        history.push({ turn, seat: event.seat ?? null, type: event.type, text: caption });
      }
    }
    recordEvents(record, events, seats.length);
    for (const listener of [...listeners]) listener(events, controller);
    return events;
  }

  function play(action, seat) {
    const position = { state, history: history.length, record: { turns: record.turns.length, current: copy(record.current) } };
    const result = applyAction(state, action); // throws if illegal
    // Undo goes back to the start of the turn, and only over choices made at this screen.
    if (seats[seat].type === 'human') {
      if (undoList.length && undoList[0].state.turn.number !== state.turn.number) undoList = [];
      undoList.push(position);
    } else undoList = [];
    const { number } = state.turn;
    state = result.state;
    cached = null;
    return publish(result.events, number);
  }

  function goBack(position) {
    const settings = state.players.map((p) => p.pause); // a setting, not a move
    state = settings.reduce((on, pause, seat) => (on.players[seat].pause === pause ? on : withPause(on, seat, pause)), position.state);
    history.length = position.history;
    record.turns.length = position.record.turns;
    record.current = copy(position.record.current);
    delete record.finalFete;
    cached = null;
    for (const listener of [...listeners]) listener([{ type: 'undone' }], controller);
  }

  function takeBotAnswer(seat, answer, fault = null) {
    const problems = [];
    let events;
    try {
      if (fault) throw fault;
      events = play(answer, seat);
    } catch (error) {
      // A fault in the computer player. The game goes on with any legal choice.
      refusals += 1;
      problems.push({ type: 'botRefused', seat, message: String(error?.message ?? error) });
      for (const listener of [...listeners]) listener(problems, controller);
      events = play(randomAction(viewFor(state, seat), botRngs[seat]), seat);
    }
    return { ok: true, reason: null, events: [...problems, ...events] };
  }

  const ask = (seat) => chooseAction(viewFor(state, seat), botRngs[seat], seats[seat].level, memories[seat]);

  const controller = {
    /** The engine's state. Read it, never change it. A new object after every choice. */
    get state() { return state; },
    get config() { return configOf(state); },
    get seats() { return seats; },
    get rulesCode() { return rulesCode(state.variants); },
    /** 'play', 'last' (last turns) or 'over'. */
    get phase() { return state.phase; },
    get waitingFor() { return waitingFor(); },
    /** The seat that must choose now (null when over), and the seat whose turn it is. */
    get seat() { return toAct(); },
    get turnSeat() { return state.turn.seat; },
    /** The question now: { name, seat, prompt, choices, extras, blocked }. */
    get step() { return (cached ??= stepOf(state)); },
    /** Every caption so far: [{ turn, seat, type, text }]. */
    get history() { return history; },
    /** Faults of computer players so far. Should always be 0. */
    get botRefusals() { return refusals; },

    /** Plays a choice for the person to act: its id, or the choice itself (`space` may be one of `alsoSpaces`). */
    choose(wanted) {
      if (waitingFor() !== 'human') return say({ code: 'notYourTurn', text: waitingFor() === 'bot' ? `${names[toAct()]} is choosing.` : 'The game is over.' });
      const reason = whyNot(state, wanted);
      if (reason) return say(reason);
      return { ok: true, reason: null, events: play(wanted, toAct()) };
    },

    /** Why a choice is not allowed now, { code, text }, or null if it is. */
    whyNot: (wanted) => whyNot(state, wanted),

    /**
     * What a choice would do, found by playing it on a copy that does not know what
     * is face down. { ok: false, reason } if it is illegal.
     */
    preview(wanted) {
      if (toAct() === null) return say({ code: 'over', text: 'The game is over.' });
      const reason = whyNot(state, wanted);
      if (reason) return say(reason);
      const view = viewFor(state, toAct());
      const action = findAction(getValidActions(view), wanted);
      const { state: after, events } = applyAction(view, action, { stopAtTurnEnd: true });
      const shown = events.filter((event) => !HIDDEN.has(event.type));
      for (const event of shown) {
        const caption = captionOf(event, after, names);
        if (caption) event.caption = caption;
      }
      const players = after.players.map((now, seat) => {
        const was = view.players[seat];
        return {
          seat, points: now.points - was.points, influence: now.influence - was.influence, favour: now.favour - was.favour,
          goods: now.goods.map((n, i) => n - was.goods[i]), ducats: now.ducats - was.ducats,
        };
      }).filter((one) => one.points || one.influence || one.favour || one.ducats || one.goods.some(Boolean));
      const views = allViews(view);
      const boats = after.boats.map((to, side) => ({ side, from: view.boats[side], to, sails: shown.filter((event) => event.type === 'boatSailed' && event.side === side).length }));
      const lines = shown.map((event) => event.caption).filter(Boolean);
      return {
        ok: true, reason: null, action: dress(view, action), events: shown, lines, text: lines.join(' '),
        changes: {
          players,
          views: allViews(after).map((to, side) => ({ side, from: views[side], to })).filter((one) => one.from !== one.to),
          boats: boats.filter((one) => one.sails || one.from !== one.to),
        },
        turnEnds: Boolean(after.between),
        next: after.stack.length ? stepOf(after) : null,
      };
    },

    /** One choice by the computer player to act. The screen does the pacing. */
    playBot() {
      if (waitingFor() !== 'bot') return say({ code: 'notABot', text: 'No computer player is waiting.' });
      const seat = toAct();
      let answer = null;
      let fault = null;
      try {
        answer = ask(seat);
        if (typeof answer?.then === 'function') throw new Error('This computer player answers later: use playBotAsync.');
      } catch (error) { fault = error; }
      return takeBotAnswer(seat, answer, fault);
    },

    /** The same for computer players that may answer with a promise (a worker). */
    async playBotAsync() {
      if (waitingFor() !== 'bot') return say({ code: 'notABot', text: 'No computer player is waiting.' });
      const asked = state;
      const seat = toAct();
      let answer = null;
      let fault = null;
      try { answer = await ask(seat); } catch (error) { fault = error; }
      if (state !== asked) return say({ code: 'stale', text: 'The game moved on.' });
      return takeBotAnswer(seat, answer, fault);
    },

    /** True while a choice made at this screen this turn can be taken back. */
    get canUndo() { return undoList.length > 0; },
    /** Takes back the last choice. */
    undo() {
      if (!undoList.length) return false;
      goBack(undoList.pop());
      return true;
    },
    /** Goes back to the start of the turn. */
    undoTurn() {
      if (!undoList.length) return false;
      const [first] = undoList;
      undoList = [];
      goBack(first);
      return true;
    },

    /** How often a seat is asked about swaps and tools: 'normal', 'quick' or 'always'. A setting, not a move. */
    setPause(seat, pause) {
      state = withPause(state, seat, pause);
      cached = null;
    },

    /** What every statue would score if the fête were now, and the totals by seat. */
    forecast: () => feteForecast(state),
    /** A player's points by source; they add up to the score. */
    pointsBySource: (seat) => ({ ...state.players[seat].sources }),
    /** [{ rank, seat, name, colour, points, statues, favour, sources }], best first. */
    standings: () => standings(state).map((row) => ({ ...row, name: names[row.seat], colour: seats[row.seat].colour, sources: { ...state.players[row.seat].sources } })),
    /** Rests before the next fête, whose fête it is, and who moved the Sundial last. */
    sundial() {
      const cfg = configOf(state);
      const { fete, done, last } = state.sundial;
      return { fete, name: FETES[fete]?.name ?? null, done, of: cfg.sundial[fete] ?? null, left: fete > 3 || state.phase !== 'play' ? 0 : cfg.sundial[fete] - done, last };
    },
    /** Everything the insight panel shows. */
    insight() {
      const cfg = configOf(state);
      return copy({
        rulesCode: rulesCode(state.variants),
        changedRules: VARIANTS.filter((one) => state.variants[one.code] !== one.default).map((one) => ({
          code: one.code, label: one.label, value: state.variants[one.code], valueLabel: one.values.find((v) => v.value === state.variants[one.code]).label, text: one.text, problem: one.problem,
        })),
        seats, opening: record.opening, turns: record.turns, current: record.current, finalFete: record.finalFete ?? null,
        ...summarise(record, cfg, seats.length),
        forecast: state.phase === 'over' ? null : feteForecast(state),
        sundial: controller.sundial(),
        standings: controller.standings(),
      });
    },

    /** Calls `listener(events, controller)` after every change. Returns a function that stops it. */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Plain data for local storage. Pass it to resumeController. */
    save: () => copy({
      game: 'isola-bella', version: SAVE_VERSION, rulesCode: rulesCode(state.variants), data: DATA_FILES, state, seats, botRngs, memories, history, record, refusals,
    }),
  };
  return controller;
}

/**
 * Starts a game.
 *   players       2 to 4 of { type: 'human' | 'bot', name?, colour?, level? }, clockwise. Any mix.
 *   seed          the same seed and the same choices give the same game
 *   variants      rule switches, e.g. { rest: '3' }
 *   first         seat of the first player; random if absent
 *   chooseAction  (view, rng, level, memory) -> a choice, its id, or a promise of one
 */
export function createController({ players, seed = String(Date.now()), variants = {}, first = null, chooseAction }) {
  const seats = seatPlayers(players);
  const state = createGame({ players: seats.length, seed, variants, first });
  const names = seats.map((one) => one.name);
  const history = [{ turn: 1, seat: state.first, type: 'gameStarted', text: captionOf({ type: 'gameStarted', first: state.first }, state, names) }];
  const record = { opening: openingRecord(state, allViews(state)), turns: [], current: null };
  recordEvents(record, [{ type: 'turnStarted', seat: state.turn.seat, turn: 1 }], seats.length);
  return build({
    state, seats, history, record, botRngs: seats.map((_, seat) => createRng(`${seed}|bot|${seat}`)), memories: seats.map(() => ({})),
  }, { chooseAction });
}

/** Carries on from controller.save(). Throws if the save can't be used: catch that and start afresh. */
export function resumeController(save, { chooseAction } = {}) {
  if (save?.game !== 'isola-bella' || save.version !== SAVE_VERSION || save.state?.version !== STATE_VERSION || JSON.stringify(save.data) !== JSON.stringify(DATA_FILES)) {
    throw new Error('This saved game is from another version of the game.');
  }
  const game = copy(save);
  configOf(game.state); // throws if its rule switches are unknown
  return build(game, { chooseAction });
}
