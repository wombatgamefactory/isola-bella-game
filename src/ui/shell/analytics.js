// Anonymous usage events. Only listed parameters leave, and only as a number or a
// short word: no names, no typed text, no seed. Nothing is sent from a developer's
// own machine.

import { ANALYTICS_NAME } from './config.js';

export const EVENT_NAMES = ['game_start', 'game_end', 'game_abandoned', 'rules_opened'];

export const ALLOWED_PARAMS = [
  'game_name', 'player_count', 'human_players', 'bot_players', 'bot_levels', 'rules_code',
  'duration_seconds', 'winner_seat_type', 'winning_score', 'winning_margin', 'tiebreak_used', 'human_rank',
];

const TOKEN = /^[A-Za-z0-9_,.+-]{1,100}$/;

export function clean(params = {}) {
  const out = {};
  for (const key of ALLOWED_PARAMS) {
    const value = params[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string' && TOKEN.test(value)) out[key] = value;
  }
  return out;
}

/** A parameter value holds at most 100 characters: a longer rules code loses whole switches. */
export function shortCode(code) {
  if (code.length <= 100) return code;
  return `${code.slice(0, 95).split('+').slice(0, -1).join('+')}+more`;
}

/** True on a developer's own machine, where nothing is ever sent. */
export function isLocal(place = globalThis.location) {
  if (!place) return true;
  return ['localhost', '127.0.0.1', '[::1]', ''].includes(place.hostname) || place.protocol === 'file:';
}

export function track(name, params, extra) {
  try {
    if (!EVENT_NAMES.includes(name) || isLocal() || typeof globalThis.gtag !== 'function') return;
    globalThis.gtag('event', name, { ...clean(params), ...extra });
  } catch {
    // Analytics may fail; the game may not.
  }
}

/** The parameters every event about one game carries. `seats` is controller.seats. */
export function gameParams(seats, rulesCode) {
  const bots = seats.filter((seat) => seat.type === 'bot');
  return {
    game_name: ANALYTICS_NAME,
    player_count: seats.length,
    human_players: seats.length - bots.length,
    bot_players: bots.length,
    bot_levels: bots.map((seat) => seat.level).sort().join(',') || 'none',
    rules_code: shortCode(rulesCode),
  };
}

/** The result of a finished game, from controller.standings(). */
export function resultParams(seats, rows) {
  const winners = rows.filter((row) => row.rank === 1);
  const kind = (row) => (seats[row.seat].type === 'human' ? 'human' : seats[row.seat].level);
  const kinds = new Set(winners.map(kind));
  const second = rows[winners.length];
  const me = rows.find((row) => seats[row.seat].type === 'human');
  return {
    winner_seat_type: winners.length > 1 && kinds.size !== 1 ? 'shared' : kind(winners[0]),
    winning_score: winners[0].points,
    winning_margin: second ? winners[0].points - second.points : 0,
    tiebreak_used: winners.length === 1 && second && second.points === winners[0].points ? 'yes' : 'no',
    human_rank: me?.rank,
  };
}
