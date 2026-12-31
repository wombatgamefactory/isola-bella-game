// The insight panel's figures, checked against the engine's events and state.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../src/game/controller.js';
import {
  boatRows, cardCounts, feteRows, pointSeries, pointsAt, readModel, restRows, sourceRows, usage, viewSeries,
} from '../src/ui/insight/data.js';
import { CSV_COLUMNS, csvRows, toCsv, toJson } from '../src/ui/insight/export.js';
import { TAB_VIEWS, statusLine } from '../src/ui/insight/views.js';

const sum = (list) => list.reduce((a, b) => a + b, 0);

// 20 games: every player count, several people, and every rule switch.
const GAMES = [
  [2, {}], [3, {}], [4, {}], [2, { build: 'on' }], [3, { rest: '3' }], [4, { guest: 'on' }], [2, { features: 'on' }],
  [3, { fete: 'floor6' }], [4, { fete: 'once' }], [2, { fete: 'once', sundial: 'turns' }], [3, { height: 'on' }], [4, { look: 'down' }],
  [2, { walk: 'split' }], [3, { lay: 'soil' }], [4, { stages: 'near' }], [2, { filler: 'on' }], [3, { tools: 'first' }], [4, { yard: 'raise' }],
  [4, { build: 'on', rest: '3', look: 'down', fete: 'once', height: 'on' }], [2, {}],
];

function newGame(players, variants, seed) {
  return createController({ seed, variants, players: Array.from({ length: players }, (_, i) => ({ type: i === 0 ? 'human' : 'bot' })) });
}

/** Plays to the end. A running tally is kept from the events alone, for comparison. */
function playOut(ctl) {
  const n = ctl.seats.length;
  const tally = {
    points: ctl.state.players.map((p) => p.points),
    after: [ctl.state.players.map((p) => p.points)],
    views: [],
    boats: [0, 1, 2, 3].map(() => ({ sailings: 0, delivered: Array(n).fill(0), lost: 0 })),
    cards: 0,
    stops: Array(n).fill(0),
    tools: {},
    fetes: [],
  };
  const stop = ctl.subscribe((events) => {
    for (const e of events) {
      if (e.type === 'points') tally.points[e.seat] += e.amount;
      if (e.type === 'turnEnded') { tally.after.push(tally.points.slice()); tally.views.push(e.views); }
      if (e.type === 'boatSailed') {
        tally.boats[e.side].sailings += 1;
        tally.boats[e.side].lost += e.lost;
        for (const one of e.payments) tally.boats[e.side].delivered[one.seat] += 1;
      }
      if (e.type === 'cardPlayed') tally.cards += 1;
      if (e.type === 'stopMade') tally.stops[e.seat] += 1;
      if (e.type === 'toolUsed') (tally.tools[e.tool] ??= Array(n).fill(0))[e.seat] += 1;
      if (e.type === 'feteStarted') tally.fetes.push({ fete: e.fete, statues: [] });
      if (e.type === 'statueScored') tally.fetes.at(-1).statues.push(e);
    }
  });
  let steps = 0;
  while (ctl.phase !== 'over') {
    if (ctl.waitingFor === 'bot') ctl.playBot();
    else {
      const { choices, extras } = ctl.step;
      // a person who mostly does things, so that stops and tools get used
      const useful = choices.filter((c) => c.type !== 'walkOn' && c.type !== 'skip' && !(c.type === 'play' && !c.up));
      const from = [...(useful.length ? useful : choices), ...(steps % 3 === 0 ? extras.filter((e) => e.type === 'tool') : [])];
      const pool = from.length ? from : extras;
      ctl.choose(pool[(steps * 7) % pool.length].id);
    }
    steps += 1;
    if (steps % 40 === 0) { // the figures mid-turn agree too
      const model = readModel(ctl);
      assert.deepEqual(pointsAt(model).map((p) => p.points), ctl.state.players.map((p) => p.points));
    }
    assert.ok(steps < 20000);
  }
  stop();
  return tally;
}

test('figures agree with the engine at every turn of 20 games', () => {
  let stops = 0;
  let toolUses = 0;
  GAMES.forEach(([players, variants], g) => {
    const ctl = newGame(players, variants, `insight-${g}`);
    const tally = playOut(ctl);
    const model = readModel(ctl);
    const label = `game ${g} (${players} players, ${model.info.rulesCode})`;

    assert.equal(model.info.turns.length + 1, tally.after.length, label);
    tally.after.forEach((points, k) => {
      const at = pointsAt(model, k);
      assert.deepEqual(at.map((p) => p.points), points, `${label}, after turn ${k}`);
      const { rows } = sourceRows(at);
      points.forEach((value, seat) => assert.equal(sum(rows.map((r) => r.values[seat])), value, `${label}: sources after turn ${k}`));
    });
    const final = ctl.state.players.map((p) => p.points);
    assert.deepEqual(pointsAt(model).map((p) => p.points), final, label);
    assert.deepEqual(pointSeries(model).map((s) => s.at(-1)), final, label);

    const views = viewSeries(model);
    views.sides.forEach((values, side) => assert.deepEqual(values.slice(1), tally.views.map((v) => v[side]), label));

    boatRows(model).forEach((row, side) => {
      assert.equal(row.sailings, tally.boats[side].sailings, label);
      assert.equal(row.lost, tally.boats[side].lost, label);
      assert.deepEqual(row.delivered, tally.boats[side].delivered, label);
      assert.equal(row.aboard, ctl.state.boats[side]);
    });

    const { all, bySeat } = cardCounts(model);
    assert.equal(sum(Object.values(all).flat()), tally.cards, label);
    assert.equal(sum(bySeat.flatMap((grid) => Object.values(grid).flat())), tally.cards, label);
    restRows(model).forEach((r) => assert.equal(r.list.length, ctl.state.players[r.seat].rests, label));

    const fetes = feteRows(model);
    assert.equal(fetes.length, tally.fetes.length, label);
    fetes.forEach((row, i) => {
      assert.equal(row.count, tally.fetes[i].statues.length, label);
      assert.equal(row.viewPoints + row.favourPoints + row.oncePoints, sum(row.totals), `${label}: ${row.name}`);
      if (variants.fete !== 'once') assert.equal(row.oncePoints, 0, label);
    });

    const use = usage(model);
    const summed = (rows) => ctl.seats.map((_, seat) => sum(rows.map((r) => r[seat])));
    assert.deepEqual(summed(use.features.map((f) => f.stops)), tally.stops, `${label}: stops read from the captions`);
    for (const tool of use.tools) assert.deepEqual(tool.used, tally.tools[tool.id] ?? ctl.seats.map(() => 0), `${label}: uses of ${tool.name}`);
    assert.equal(use.stages.flat().filter((s) => s.owner !== null).length, ctl.state.stageOwner.filter((o) => o !== null).length, label);
    assert.equal(sum(use.features.map((f) => sum(f.built) + f.count)), ctl.state.featureTile.filter(Boolean).length, label);
    stops += sum(tally.stops);
    toolUses += sum(Object.values(tally.tools).flat());

    // the CSV: one row for each player and turn, and one each for the final scoring
    const rows = csvRows(model);
    assert.equal(rows.length, players * (model.info.turns.length + 1), label);
    rows.forEach((row) => {
      assert.equal(row.rules_code, ctl.rulesCode);
      const k = row.turn === 'final' ? null : model.info.turns.findIndex((t) => t.turn === row.turn) + 1;
      assert.equal(row.points, k === null ? final[row.seat - 1] : tally.after[k][row.seat - 1], label);
      assert.equal(sum(Object.keys(row).filter((key) => /^points_(?!gained)/.test(key)).map((key) => row[key])), row.points, label);
    });
    for (let seat = 1; seat <= players; seat += 1) {
      assert.equal(sum(rows.filter((r) => r.seat === seat).map((r) => r.points_gained)), final[seat - 1] - model.info.opening.players[seat - 1].points, label);
    }

    // every tab draws, and nothing unfinished shows in it
    for (const [tab, view] of Object.entries(TAB_VIEWS)) {
      const html = view(model, { at: null, who: null });
      assert.doesNotMatch(html, /undefined|NaN|\[object/, `${label}: ${tab}`);
    }
    assert.match(statusLine(model), /Game over/);
  });
  assert.ok(stops > 0 && toolUses > 0, `the games made stops (${stops}) and used tools (${toolUses})`);
});

test('reading the panel never changes the game', () => {
  const run = (look) => {
    const ctl = newGame(3, { look: 'down' }, 'quiet');
    for (let i = 0; i < 300 && ctl.phase !== 'over'; i += 1) {
      if (look && i % 25 === 0) {
        const before = JSON.stringify(ctl.save());
        const model = readModel(ctl);
        for (const view of Object.values(TAB_VIEWS)) view(model, { at: null, who: 1 });
        toCsv(model);
        toJson(model);
        assert.equal(JSON.stringify(ctl.save()), before);
      }
      if (ctl.waitingFor === 'bot') ctl.playBot();
      else ctl.choose((ctl.step.choices[0] ?? ctl.step.extras[0]).id);
    }
    return JSON.stringify(ctl.save().state);
  };
  assert.equal(run(true), run(false));
});

test('saved data holds no seed and nothing face down while a game runs', () => {
  const ctl = createController({ seed: 'very-secret-seed-41', players: [{ type: 'bot', name: '=SUM(A1), "x"' }, { type: 'bot' }] });
  for (let i = 0; i < 200; i += 1) ctl.playBot();
  const model = readModel(ctl);
  assert.equal(model.over, false);
  for (const text of [toCsv(model), toJson(model)]) assert.doesNotMatch(text, /very-secret-seed|Pile|"seed"|botRngs|memories/);
  assert.deepEqual(JSON.parse(toJson(model)), ctl.insight());
  const csv = toCsv(model);
  assert.equal(csv.split('\n')[0].replace('\uFEFF', ''), CSV_COLUMNS.join(','));
  assert.match(csv, /"'=SUM\(A1\), ""x"""/);
  assert.ok(!csvRows(model).some((r) => r.turn === 'final'));
});

test('a new game has nothing to show and says so', () => {
  const ctl = newGame(2, {}, 'new');
  const model = readModel(ctl);
  assert.equal(csvRows(model).length, 0);
  for (const view of Object.values(TAB_VIEWS)) assert.doesNotMatch(view(model, { at: null, who: null }), /undefined|NaN|Infinity/);
});

test('undo takes the figures back with it', () => {
  const ctl = newGame(2, {}, 'undo-1');
  while (ctl.waitingFor !== 'human') ctl.playBot();
  const before = cardCounts(readModel(ctl));
  ctl.choose(ctl.step.choices.find((c) => c.type === 'play' && c.up).id);
  assert.notDeepEqual(cardCounts(readModel(ctl)), before);
  ctl.undoTurn();
  assert.deepEqual(cardCounts(readModel(ctl)), before);
});
