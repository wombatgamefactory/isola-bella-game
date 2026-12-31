// Computer players against each other. A long run uses several processor cores:
//   node tools/tournament.mjs --levels medium,easy --games 200
//
//   --levels a,b      levels of the seats, repeated to fill the table (easy, medium, hard, random)
//   --players 2       2, 3 or 4
//   --games 100       games; seats rotate, and games are played in groups on one deal
//   --seed 1          the same seed gives the same games
//   --first-game 0    number of the first game, to split a long run into parts
//   --styles a,b      plans to give the seats, rotating (default: each draws its own)
//   --workers 4       threads (at most 6)
//   --json file       write the results of every game as well
//   --<switch> value  any rule switch, e.g. --rest 3 --fete once --build on

import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

import { createController } from '../src/game/controller.js';
import { randomAction } from '../src/game/random-bot.js';
import { POINT_SOURCES, VARIANTS, resolveVariants, rulesCode } from '../src/engine/index.js';
import { chooseAction } from '../src/bots/index.js';

/** Plays one game and returns what happened. */
export function playGame({ game, seed, players, levels, styles, variants }) {
  const turnSeats = game % players; // seats rotate over the games of a group
  const deal = Math.floor(game / players);
  const seatLevels = Array.from({ length: players }, (_, seat) => levels[(seat + turnSeats) % levels.length]);
  const seatStyles = styles ? Array.from({ length: players }, (_, seat) => styles[(seat + turnSeats + deal) % styles.length]) : null;
  const times = seatLevels.map(() => []);
  let spent = 0;
  const timed = (view, rng, level, memory) => {
    const seat = view.stack.at(-1).seat;
    if (seatStyles && !memory.style) memory.style = seatStyles[seat];
    const start = performance.now();
    const choice = level === 'random' ? randomAction(view, rng) : chooseAction(view, rng, level, memory);
    spent += performance.now() - start;
    return choice;
  };
  const ctl = createController({
    seed: `${seed}|${deal}`,
    first: null,
    variants,
    players: seatLevels.map((level) => ({ type: 'bot', level })),
    chooseAction: timed,
  });
  let turn = ctl.state.turn.number;
  let owner = ctl.turnSeat;
  let decisions = 0;
  const faults = [];
  ctl.subscribe((events) => {
    for (const event of events) if (event.type === 'botRefused') faults.push(event.message);
  });
  while (ctl.phase !== 'over') {
    const acting = ctl.seat;
    spent = 0;
    ctl.playBot();
    // A turn's time is all the thinking its own player did in it.
    if (acting === owner) times[owner].push({ turn, ms: spent });
    if (ctl.state.turn.number !== turn) { turn = ctl.state.turn.number; owner = ctl.turnSeat; }
    if ((decisions += 1) > 6000) throw new Error(`Game ${game} did not end.`);
  }
  const winners = ctl.state.result.winners;
  const byTurn = times.map((list) => {
    const sums = new Map();
    for (const one of list) sums.set(one.turn, (sums.get(one.turn) ?? 0) + one.ms);
    return [...sums.values()];
  });
  return {
    game, deal,
    first: ctl.state.first,
    levels: seatLevels,
    styles: ctl.save().memories.map((memory) => memory.style ?? '-'),
    win: seatLevels.map((_, seat) => (winners.includes(seat) ? 1 / winners.length : 0)),
    points: ctl.state.players.map((p) => p.points),
    sources: ctl.state.players.map((p) => p.sources),
    turns: ctl.state.players.map((p) => p.turns),
    rests: ctl.state.players.map((p) => p.rests),
    statues: ctl.standings().sort((a, b) => a.seat - b.seat).map((row) => row.statues),
    length: ctl.state.turn.number,
    times: byTurn,
    refusals: ctl.botRefusals,
    faults,
  };
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

/** A share with its 95% margin, taken over groups of games that share a deal. */
function share(values) {
  const m = mean(values);
  const variance = values.reduce((sum, one) => sum + (one - m) ** 2, 0) / Math.max(1, values.length - 1);
  return { share: m, margin: 1.96 * Math.sqrt(variance / Math.max(1, values.length)), n: values.length };
}

/** Win share per seat taken, for each value of `key` (levels or styles). */
function winsBy(games, key) {
  const names = [...new Set(games.flatMap((g) => g[key]))].sort();
  return names.map((name) => {
    const values = [];
    for (const g of games) {
      const seats = g[key].map((one, seat) => [one, seat]).filter(([one]) => one === name);
      if (seats.length) values.push(seats.reduce((sum, [, seat]) => sum + g.win[seat], 0) / seats.length);
    }
    const seatValues = games.flatMap((g) => g[key].flatMap((one, seat) => (one === name ? [{ win: g.win[seat], points: g.points[seat] }] : [])));
    return { name, ...share(values), perSeat: mean(seatValues.map((one) => one.win)), seats: seatValues.length, points: mean(seatValues.map((one) => one.points)) };
  });
}

export function summarise(games) {
  const players = games[0].levels.length;
  const turnOrder = Array.from({ length: players }, (_, i) => share(games.map((g) => g.win[(g.first + i) % players])));
  const levelNames = [...new Set(games.flatMap((g) => g.levels))].sort();
  const timing = levelNames.map((level) => {
    const all = games.flatMap((g) => g.levels.flatMap((one, seat) => (one === level ? g.times[seat] : []))).sort((a, b) => a - b);
    return { level, turns: all.length, median: quantile(all, 0.5), p95: quantile(all, 0.95), worst: all.at(-1) ?? 0 };
  });
  const sources = Object.keys(POINT_SOURCES)
    .map((key) => ({ key, mean: mean(games.flatMap((g) => g.sources.map((one) => one[key] ?? 0))) }))
    .filter((one) => one.mean);
  return {
    games: games.length,
    players,
    levels: winsBy(games, 'levels'),
    styles: winsBy(games, 'styles'),
    turnOrder,
    points: mean(games.flatMap((g) => g.points)),
    sources,
    turnsEach: mean(games.flatMap((g) => g.turns)),
    restsEach: mean(games.flatMap((g) => g.rests)),
    statuesEach: mean(games.flatMap((g) => g.statues)),
    length: mean(games.map((g) => g.length)),
    refusals: games.reduce((sum, g) => sum + g.refusals, 0),
    faults: [...new Set(games.flatMap((g) => g.faults))].slice(0, 5),
    timing,
  };
}

const pc = (x) => `${(100 * x).toFixed(1)}%`;

export function report(summary, header) {
  const lines = [header, `games ${summary.games}, players ${summary.players}, refusals ${summary.refusals}`];
  for (const f of summary.faults) lines.push(`  fault: ${f}`);
  lines.push('win share by level (95% margin):');
  for (const one of summary.levels) lines.push(`  ${one.name.padEnd(8)} ${pc(one.share)} +/- ${pc(one.margin)}  per seat ${pc(one.perSeat)}, ${one.seats} seats, ${one.points.toFixed(1)} points`);
  lines.push('win share by plan, per seat:');
  for (const one of summary.styles) lines.push(`  ${one.name.padEnd(10)} ${pc(one.share)} +/- ${pc(one.margin)}  ${one.seats} seats, ${one.points.toFixed(1)} points`);
  lines.push(`win share by turn order: ${summary.turnOrder.map((one, i) => `${i + 1}: ${pc(one.share)} +/- ${pc(one.margin)}`).join(', ')}`);
  lines.push(`points ${summary.points.toFixed(1)}: ${summary.sources.map((one) => `${one.key} ${one.mean.toFixed(1)}`).join(', ')}`);
  lines.push(`turns in a game ${summary.length.toFixed(1)}, turns each ${summary.turnsEach.toFixed(1)}, rests each ${summary.restsEach.toFixed(1)}, statues each ${summary.statuesEach.toFixed(1)}`);
  lines.push('thinking time for a turn, ms:');
  for (const one of summary.timing) lines.push(`  ${one.level.padEnd(8)} median ${one.median.toFixed(0)}, 95th ${one.p95.toFixed(0)}, worst ${one.worst.toFixed(0)} (${one.turns} turns)`);
  return lines.join('\n');
}

function options(argv) {
  const out = { levels: ['medium', 'easy'], players: 2, games: 20, seed: '1', firstGame: 0, styles: null, workers: 4, json: null, variants: {} };
  const switches = new Set(VARIANTS.map((one) => one.code));
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i].replace(/^--/, '');
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`--${flag} needs a value.`);
    if (switches.has(flag)) out.variants[flag] = value;
    else if (flag === 'levels') out.levels = value.split(',');
    else if (flag === 'styles') out.styles = value.split(',');
    else if (flag === 'players') out.players = Number(value);
    else if (flag === 'games') out.games = Number(value);
    else if (flag === 'seed') out.seed = value;
    else if (flag === 'first-game') out.firstGame = Number(value);
    else if (flag === 'workers') out.workers = Math.min(6, Number(value));
    else if (flag === 'json') out.json = value;
    else throw new Error(`Unknown option --${flag}.`);
  }
  resolveVariants(out.variants, out.players); // throws early on a bad switch
  return out;
}

async function run(opts) {
  const jobs = Array.from({ length: opts.games }, (_, i) => ({
    game: opts.firstGame + i, seed: opts.seed, players: opts.players, levels: opts.levels, styles: opts.styles, variants: opts.variants,
  }));
  const results = [];
  const started = performance.now();
  const every = Math.max(1, Math.floor(opts.games / 10));
  const note = (result) => {
    results.push(result);
    if (results.length % every === 0) console.log(`  ${results.length}/${jobs.length} games, ${((performance.now() - started) / 1000).toFixed(0)}s`);
  };
  if (opts.workers <= 1) for (const job of jobs) note(playGame(job));
  else {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(opts.workers, jobs.length) }, () => new Promise((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { tournament: true } });
      const give = () => {
        if (next < jobs.length) worker.postMessage(jobs[next++]);
        else { worker.terminate(); resolve(); }
      };
      worker.on('message', (result) => { note(result); give(); });
      worker.on('error', reject);
      give();
    })));
  }
  results.sort((a, b) => a.game - b.game);
  return results;
}

if (!isMainThread && workerData?.tournament) {
  parentPort.on('message', (job) => parentPort.postMessage(playGame(job)));
} else if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  const opts = options(process.argv.slice(2));
  const results = await run(opts);
  const header = `levels ${opts.levels.join(',')}, rules ${rulesCode(resolveVariants(opts.variants, opts.players))}, seed ${opts.seed}${opts.styles ? `, plans ${opts.styles.join(',')}` : ''}`;
  console.log(report(summarise(results), header));
  if (opts.json) writeFileSync(opts.json, JSON.stringify({ options: opts, results }));
}
