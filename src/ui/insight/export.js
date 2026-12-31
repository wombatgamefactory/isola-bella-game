// The data to keep: a CSV with one row for each player and finished turn, so
// that several games can be stacked in one spreadsheet, and the whole insight
// object as JSON. Neither holds the seed or anything face down.

import { POINT_SOURCES, SIDES, GOODS } from '../../engine/index.js';

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** A short mark that tells one game from another in a stacked sheet. Made from what everyone has seen. */
export function gameMark(model) {
  const text = JSON.stringify([model.info.rulesCode, model.seats.map((s) => [s.name, s.colour, s.type, s.level]), model.history.slice(0, 40).map((h) => h.text)]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

const side = (i) => SIDES[i].key;

export const CSV_COLUMNS = [
  'rules_code', 'game', 'players', 'turn', 'seat', 'player', 'pieces', 'played_by', 'their_turn',
  'cards', 'rest', 'cards_before_rest',
  'points', 'points_gained', ...Object.keys(POINT_SOURCES).map((key) => `points_${key}`),
  'influence', 'favour', ...GOODS.map((good) => `goods_${good}`), 'ducats', 'statues', 'plinths_left', 'rests', 'turns_taken',
  'boat_goods_received', 'boat_goods_lost_all', ...SIDES.map((s) => `view_${s.key}`), 'sundial',
  'fete', 'fete_statues_view', 'fete_statues_favour', 'fete_points',
];

function cell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t]/.test(text)) text = `'${text}`; // no formulas from a player's name
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows as objects, one for each player and finished turn, then one each for the final scoring when the game is over. */
export function csvRows(model) {
  const { info, seats, state } = model;
  const mark = gameMark(model);
  const rows = [];
  let before = info.opening.players;
  let views = info.opening.views;

  const row = (seat, turn, player, fete) => {
    const who = seats[seat];
    const mine = fete ? fete.statues.filter((one) => one.seat === seat) : [];
    return {
      rules_code: info.rulesCode, game: mark, players: seats.length, turn, seat: seat + 1, player: who.name, pieces: who.colour,
      played_by: who.type === 'human' ? 'person' : who.level,
      points: player.points, points_gained: player.points - before[seat].points,
      ...Object.fromEntries(Object.keys(POINT_SOURCES).map((key) => [`points_${key}`, player.sources[key] ?? 0])),
      influence: player.influence, favour: player.favour,
      ...Object.fromEntries(GOODS.map((good, i) => [`goods_${good}`, player.goods[i]])),
      ducats: player.ducats,
      fete: fete ? fete.fete + 1 : '',
      fete_statues_view: fete ? mine.filter((one) => one.uses === 'view').length : '',
      fete_statues_favour: fete ? mine.filter((one) => one.uses === 'favour').length : '',
      fete_points: fete?.totals ? fete.totals[seat] : '',
    };
  };

  for (const turn of info.turns) {
    const lost = sum(turn.sailings.map((one) => one.lost));
    turn.players.forEach((player, seat) => {
      const acting = seat === turn.seat;
      rows.push({
        ...row(seat, turn.turn, player, turn.fete),
        their_turn: acting ? 1 : 0,
        cards: acting ? turn.cards.map((c) => `${c.up ? c.as : 'audience'}:${side(c.side)}`).join(' ') : '',
        rest: acting ? (turn.rest ? 1 : 0) : '',
        cards_before_rest: acting ? turn.cardsBeforeRest ?? '' : '',
        statues: player.statues, plinths_left: player.plinths, rests: player.rests, turns_taken: player.turns,
        boat_goods_received: sum(turn.sailings.map((one) => one.delivered[seat])),
        boat_goods_lost_all: lost,
        ...Object.fromEntries(SIDES.map((s, i) => [`view_${s.key}`, turn.views[i]])),
        sundial: turn.sundial.done,
      });
    });
    before = turn.players;
    views = turn.views;
  }

  if (model.over) {
    for (const standing of info.standings.slice().sort((a, b) => a.seat - b.seat)) {
      const p = state.players[standing.seat];
      const player = { points: standing.points, sources: standing.sources, influence: p.influence, favour: p.favour, goods: p.goods, ducats: p.ducats };
      rows.push({
        ...row(standing.seat, 'final', player, info.finalFete),
        statues: standing.statues,
        ...Object.fromEntries(SIDES.map((s, i) => [`view_${s.key}`, views[i]])),
      });
    }
  }
  return rows;
}

export function toCsv(model) {
  const lines = [CSV_COLUMNS.join(','), ...csvRows(model).map((row) => CSV_COLUMNS.map((column) => cell(row[column])).join(','))];
  return `\uFEFF${lines.join('\n')}\n`; // the mark at the start makes Excel read the accents
}

export const toJson = (model) => `${JSON.stringify(model.info, null, 2)}\n`;

export const fileName = (model, ending) => `isola-bella-${model.info.rulesCode.replace(/[^a-z0-9+-]/gi, '')}-${gameMark(model)}.${ending}`;
