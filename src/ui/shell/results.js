// Finished games, kept in the browser, and the CSV file made from them. Names are
// kept here and in the file only: they are never sent anywhere.

import { POINT_SOURCES } from '../../engine/index.js';
import { KEYS } from './config.js';
import { readJson, writeJson } from './store.js';

const KEPT = 200;

export function resultRecord(controller, { seconds = 0, at = new Date() } = {}) {
  const { seats } = controller;
  return {
    at: at.toISOString(),
    rules_code: controller.rulesCode,
    turns: controller.insight().turns.length,
    duration_seconds: seconds,
    players: controller.standings().map((row) => ({
      seat: row.seat + 1,
      name: row.name,
      type: seats[row.seat].type,
      level: seats[row.seat].level ?? '',
      colour: row.colour,
      rank: row.rank,
      points: row.points,
      statues: row.statues,
      favour: row.favour,
      sources: row.sources,
    })),
  };
}

export function readResults(storage) {
  const kept = readJson(KEYS.results, storage);
  return Array.isArray(kept) ? kept.filter((one) => Array.isArray(one?.players)) : [];
}

/** Adds a game, dropping the oldest if the store is full. */
export function keepResult(record, storage) {
  let all = [...readResults(storage), record].slice(-KEPT);
  while (!writeJson(KEYS.results, all, storage) && all.length > 1) all = all.slice(Math.ceil(all.length / 2));
}

// A cell that starts with a formula sign would be run by a spreadsheet.
const cell = (value) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** One line for each player of each game. */
export function toCsv(results) {
  const sources = Object.keys(POINT_SOURCES);
  const head = ['game', 'finished_at', 'rules_code', 'player_count', 'turns', 'duration_seconds',
    'seat', 'name', 'type', 'level', 'colour', 'rank', 'points', 'statues', 'favour', ...sources.map((key) => `points_${key}`)];
  const rows = results.flatMap((game, i) => game.players.map((p) => [
    i + 1, game.at, game.rules_code, game.players.length, game.turns, game.duration_seconds,
    p.seat, p.name, p.type, p.level, p.colour, p.rank, p.points, p.statues, p.favour, ...sources.map((key) => p.sources?.[key] ?? 0),
  ]));
  return `${[head, ...rows].map((row) => row.map(cell).join(',')).join('\n')}\n`;
}
