// Fêtes, plant sets and the final ranking. Pure: nothing here changes the game.

import { RULES } from './constants.js';
import { configOf } from './config.js';
import { countFeatures, countStages, countStatues, viewOf } from './state.js';

const memo = new Map();

// The best split of plants into sets (14.5). `counts` is sorted, smallest first.
function bestSplit(counts, points) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return { points: 0, sets: [] };
  const key = `${points.join()}|${counts.join()}`;
  const known = memo.get(key);
  if (known) return known;
  const last = counts.length - 1; // the most numerous plant: one of its tiles is in some set
  let best = null;
  const consider = (taken, kind) => {
    const size = taken.reduce((a, b) => a + b, 0);
    const rest = counts.map((n, i) => n - taken[i]).sort((a, b) => a - b);
    const value = points[size] + bestSplit(rest, points).points;
    if (!best || value > best.points) best = { points: value, take: taken, kind, size };
  };
  for (let n = Math.min(counts[last], RULES.maxPlantSet); n >= 1; n -= 1) { // all the same
    consider(counts.map((_, i) => (i === last ? n : 0)), 'same');
  }
  const others = counts.map((n, i) => i).filter((i) => i !== last && counts[i]);
  for (let mask = 1; mask < 1 << others.length; mask += 1) { // all different
    const taken = counts.map((_, i) => (i === last || (others.indexOf(i) >= 0 && mask >> others.indexOf(i) & 1) ? 1 : 0));
    if (taken.reduce((a, b) => a + b, 0) <= RULES.maxPlantSet) consider(taken, 'different');
  }
  if (memo.size > 200000) memo.clear();
  memo.set(key, best);
  return best;
}

/**
 * The best score for a collection of plants (14.5).
 *   plants     number of each plant, in the order of cfg.plants
 *   setPoints  cfg.setPoints
 * Returns { points, sets: [{ kind: 'same' | 'different', plants: [plant number], points }] }.
 */
export function scorePlants(plants, setPoints) {
  let left = plants.map((n, plant) => ({ n, plant }));
  const total = bestSplit(plants.slice().sort((a, b) => a - b), setPoints).points;
  const sets = [];
  while (left.some((one) => one.n)) {
    left = left.sort((a, b) => a.n - b.n || a.plant - b.plant);
    const { take, kind, size } = bestSplit(left.map((one) => one.n), setPoints);
    const chosen = left.flatMap((one, i) => Array(take[i]).fill(one.plant)).sort((a, b) => a - b);
    sets.push({ kind: size === 1 ? 'same' : kind, plants: chosen, points: setPoints[size] });
    left = left.map((one, i) => ({ ...one, n: one.n - take[i] }));
  }
  return { points: total, sets };
}

/** The points alone, quicker than scorePlants. */
export const plantPoints = (plants, setPoints) => bestSplit(plants.slice().sort((a, b) => a - b), setPoints).points;

/**
 * What every statue would score if the fête were now (13.3), under the rules in use.
 * Returns { fete, statues, favour, totals }.
 *   statues  [{ seat, space, side, terrace, view, favour, uses: 'view' | 'favour', base, height, points }]
 *            view: what the statue sees. favour: the least it can score, or null if the rules have no such floor.
 *   favour   favour scored once, by seat: all 0 unless that switch is on
 *   totals   points by seat
 */
export function feteForecast(state) {
  const cfg = configOf(state);
  const { fete, look, height } = cfg.variants;
  const statues = [];
  const totals = state.players.map(() => 0);
  const views = [0, 1, 2, 3].map((side) => [0, 1, 2].map((terrace) => viewOf(state, side, look === 'down' ? terrace : 2)));
  for (const space of cfg.plinths) {
    if (!state.statue[space.index]) continue;
    const seat = state.plinthOwner[space.index];
    const view = views[space.side][space.terrace];
    const favour = fete === 'once' ? null : fete === 'floor6' ? Math.min(6, state.players[seat].favour) : state.players[seat].favour;
    const uses = favour !== null && favour > view ? 'favour' : 'view';
    const base = uses === 'favour' ? favour : view;
    const bonus = height === 'on' ? space.terrace : 0; // 0, 1 or 2
    statues.push({ seat, space: space.id, side: space.side, terrace: space.terrace, view, favour, uses, base, height: bonus, points: base + bonus });
    totals[seat] += base + bonus;
  }
  statues.sort((a, b) => a.seat - b.seat);
  const once = state.players.map((player) => (fete === 'once' ? player.favour : 0));
  once.forEach((n, seat) => { totals[seat] += n; });
  return { fete: Math.min(state.sundial.fete, 3), statues, favour: once, totals };
}

/** What a player's Ambassadors score at the end (11.5): [{ admirer, count, points }]. */
export function ambassadorScores(state, seat) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const counts = {
    POINTS_PER_FEATURE: () => countFeatures(state, seat),
    POINTS_PER_ADMIRER: () => player.admirers.length,
    POINTS_PER_STATUE: () => countStatues(state, seat),
    POINTS_PER_STAGE: () => countStages(state, seat),
  };
  return player.admirers.map((id) => cfg.admirers[id]).filter((one) => one.trigger === 'GAME_END').map((one) => {
    const count = counts[one.effect]();
    return { admirer: one.id, count, points: count * one.amount };
  });
}

/** Players in order (14.6), ties sharing a rank: [{ rank, seat, points, statues, favour }]. */
export function standings(state) {
  const rows = state.players.map((p) => ({ seat: p.seat, points: p.points, statues: countStatues(state, p.seat), favour: p.favour }))
    .sort((a, b) => b.points - a.points || b.statues - a.statues || b.favour - a.favour || a.seat - b.seat);
  const same = (a, b) => a.points === b.points && a.statues === b.statues && a.favour === b.favour;
  rows.forEach((row, i) => { row.rank = i && same(row, rows[i - 1]) ? rows[i - 1].rank : i + 1; });
  return rows.map(({ rank, ...row }) => ({ rank, ...row }));
}
