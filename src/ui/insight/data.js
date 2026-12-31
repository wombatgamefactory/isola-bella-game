// What the insight panel shows, gathered from the controller. No DOM, and no
// rules worked out here: every number is read from the record of turns, the
// state, or the captions, and only added up.

import { FETES, POINT_SOURCES, viewOf } from '../../engine/index.js';

const sum = (list) => list.reduce((a, b) => a + b, 0);
const FETE_KEYS = FETES.map((fete) => fete.key);

/** One snapshot of everything the panel reads. */
export function readModel(controller) {
  const info = controller.insight();
  return {
    info,
    seats: info.seats,
    config: controller.config,
    state: controller.state,
    history: controller.history,
    over: controller.phase === 'over',
    phase: controller.phase,
  };
}

/* ---------- points ---------- */

/** Points and sources by seat after `k` finished turns (0 = the start). `k` null means as things stand. */
export function pointsAt(model, k = null) {
  const { info } = model;
  if (k === null) return info.standings.slice().sort((a, b) => a.seat - b.seat).map((row) => ({ points: row.points, sources: row.sources }));
  const players = k === 0 ? info.opening.players : info.turns[k - 1].players;
  return players.map((p) => ({ points: p.points, sources: p.sources }));
}

/** Rows of the points table. The four fêtes are one row. `rows` have points; `none` names the sources nobody has used. */
export function sourceRows(at) {
  const groups = [];
  for (const [key, label] of Object.entries(POINT_SOURCES)) {
    if (FETE_KEYS.includes(key)) {
      if (key === FETE_KEYS[0]) groups.push({ key: 'fetes', label: 'Fêtes', keys: FETE_KEYS });
    } else groups.push({ key, label, keys: [key] });
  }
  const all = groups.map((group) => ({ key: group.key, label: group.label, values: at.map((p) => sum(group.keys.map((k) => p.sources[k] ?? 0))) }));
  return { rows: all.filter((row) => row.values.some(Boolean)), none: all.filter((row) => !row.values.some(Boolean)).map((row) => row.label) };
}

/** Total points by seat: at the start, after each turn, and after the final scoring if the game is over. */
export function pointSeries(model) {
  const { info } = model;
  const series = info.seats.map((_, seat) => [info.opening.players[seat].points, ...info.turns.map((turn) => turn.players[seat].points)]);
  if (model.over) pointsAt(model).forEach((p, seat) => series[seat].push(p.points));
  return series;
}

/* ---------- the view ---------- */

/** The view of each side at the start and after each turn, with the turns at which a fête was held. */
export function viewSeries(model) {
  const { info } = model;
  return {
    sides: [0, 1, 2, 3].map((side) => [info.opening.views[side], ...info.turns.map((turn) => turn.views[side])]),
    turns: [0, ...info.turns.map((turn) => turn.turn)],
    fetes: info.turns.flatMap((turn, i) => (turn.fete ? [{ at: i + 1, fete: turn.fete.fete }] : [])),
  };
}

/** The view from each terrace as it is now, Lower first. Only differs from the side's view if statues look down. */
export function terraceViews(model) {
  return [0, 1, 2, 3].map((side) => [0, 1, 2].map((terrace) => viewOf(model.state, side, terrace)));
}

/* ---------- fêtes ---------- */

/** One row for each fête held, the Lemon Fête included. */
export function feteRows(model) {
  const { info } = model;
  const held = info.turns.flatMap((turn) => (turn.fete ? [{ ...turn.fete, turn: turn.turn, players: turn.players }] : []));
  if (info.finalFete) held.push({ ...info.finalFete, turn: null, players: null });
  return held.map((fete) => {
    const by = (uses) => fete.statues.filter((one) => one.uses === uses);
    const points = (list) => sum(list.map((one) => one.points));
    return {
      fete: fete.fete,
      name: FETES[fete.fete].name,
      turn: fete.turn,
      views: fete.views,
      statues: fete.statues,
      count: fete.statues.length,
      viewCount: by('view').length,
      viewPoints: points(by('view')),
      favourCount: by('favour').length,
      favourPoints: points(by('favour')),
      // favour scored once for each player (a rule switch): what the totals hold beyond the statues
      oncePoints: sum(fete.totals ?? []) - points(fete.statues),
      // favour held at the fête
      favour: info.seats.map((_, seat) => (fete.players ? fete.players[seat].favour : info.standings.find((row) => row.seat === seat).favour)),
      totals: fete.totals ?? info.seats.map(() => 0),
    };
  });
}

/* ---------- boats ---------- */

export function boatRows(model) {
  const { info, state, config } = model;
  return info.routes.map((route) => {
    const delivered = sum(route.delivered);
    return { ...route, deliveredTotal: delivered, carried: delivered + route.lost, aboard: state.boats[route.side], size: config.boatSize };
  });
}

/* ---------- cards and Rests ---------- */

export const CARD_KINDS = [
  ['gather', 'Gather'], ['lay', 'Lay'], ['raise', 'Raise'], ['feature', 'Feature'], ['peacock', 'Peacock'], ['landing', 'Landing'], ['audience', 'Audience'],
];

/** Every card played so far, this turn included, counted by kind, side and seat. A face-down card is an Audience. */
export function cardCounts(model) {
  const { info } = model;
  const grid = () => Object.fromEntries(CARD_KINDS.map(([kind]) => [kind, [0, 0, 0, 0]]));
  const all = grid();
  const bySeat = info.seats.map(grid);
  for (const turn of info.current ? [...info.turns, info.current] : info.turns) {
    for (const one of turn.cards) {
      const kind = one.up ? one.as : 'audience';
      all[kind][one.side] += 1;
      bySeat[turn.seat][kind][one.side] += 1;
    }
  }
  return { all, bySeat };
}

/** For each seat: the cards before each Rest, how often each length, the average, and the cards out now. */
export function restRows(model) {
  return model.info.seats.map((_, seat) => {
    const list = model.info.cardsBeforeRest[seat];
    const counts = { 2: 0, 3: 0, 4: 0 };
    for (const n of list) counts[n] = (counts[n] ?? 0) + 1;
    return {
      seat, list, counts,
      average: list.length ? sum(list) / list.length : null,
      out: model.state.players[seat].slots.filter(Boolean).length,
    };
  });
}

/* ---------- landing stages, features and tools ---------- */

// The record of turns holds no stops or tool uses, so they are read from the
// captions. tests/insight.test.mjs checks the counts against the events.
function named(entry, things) {
  const text = entry.text.replace(/, for double\.$/, '.');
  return things.find((one) => text.endsWith(` ${one.name}.`)) ?? null;
}

export function usage(model) {
  const { config, state, history, seats } = model;
  const none = () => seats.map(() => 0);

  const stages = [0, 1, 2, 3].map((side) => config.stages.filter((one) => one.side === side)
    .sort((a, b) => a.number - b.number).map((one) => ({ number: one.number, owner: state.stageOwner[one.index] })));

  const names = [...new Set(Object.values(config.tiles).map((tile) => tile.name))];
  const features = names.map((name) => ({ name, built: none(), count: 0, stops: none() }));
  const feature = Object.fromEntries(features.map((one) => [one.name, one]));
  config.features.forEach((space) => {
    const tile = state.featureTile[space.index];
    if (!tile) return;
    const row = feature[config.tiles[tile].name];
    const owner = state.featureOwner[space.index];
    if (owner === null || owner < 0) row.count += 1;
    else row.built[owner] += 1;
  });

  const held = (id) => state.players.flatMap((p, seat) => (p.tools.includes(id) ? [seat] : []));
  const tools = Object.values(config.tools).map((tool) => ({
    id: tool.id, name: tool.name, text: tool.text, holders: held(tool.id), offered: state.toolsUp.includes(tool.id), used: none(),
  }));

  for (const entry of history) {
    if (entry.type === 'stopMade') {
      const row = named(entry, features);
      if (row) row.stops[entry.seat] += 1;
    } else if (entry.type === 'toolUsed') {
      const row = named(entry, tools);
      if (row) row.used[entry.seat] += 1;
    }
  }
  return { stages, features, tools };
}
