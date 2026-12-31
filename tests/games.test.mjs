// Whole games by random players: 300 at each player count, and more under every
// rule switch. After every choice the books are checked against the events.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VARIANTS, allViews, applyAction, blockedActions, configOf, continueGame, createGame, createRng, feteForecast, getValidActions, pick, randomInt, rulesCode, setPause, shuffle, stored, viewFor, whyNot,
} from '../src/engine/index.js';
import { randomAction } from '../src/game/random-bot.js';
import { describeChoice, promptOf, captionOf } from '../src/game/text.js';

const GAMES = 300;
const LIMIT = 6000; // choices; far beyond any real game, only to stop an endless one
const NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'];
const total = (list) => list.reduce((a, b) => a + b, 0);

// What the events of one choice say has changed, for every player.
function booksOf(events, players) {
  const books = Array.from({ length: players }, () => ({ points: 0, influence: 0, favour: 0, ducats: 0, goods: [0, 0, 0, 0] }));
  const boats = [0, 0, 0, 0];
  for (const e of events) {
    const mine = books[e.seat];
    if (e.type === 'points') mine.points += e.amount;
    if (e.type === 'influence') mine.influence += e.amount;
    if (e.type === 'favour') mine.favour += e.amount;
    if (e.type === 'ducats') mine.ducats += e.amount;
    if (e.type === 'goods') e.goods.forEach((n, i) => { mine.goods[i] += n; });
    if (e.type === 'spent') {
      mine.influence -= e.influence;
      mine.ducats -= e.ducats;
      e.goods.forEach((n, i) => { mine.goods[i] -= n; });
    }
    if (e.type === 'plantTaken') mine.influence -= e.price;
    if (e.type === 'loaded') boats[e.side] += e.amount;
    if (e.type === 'boatSailed') {
      boats[e.side] -= e.load;
      for (const one of e.payments) books[one.seat].goods[e.good] += 1;
      assert.equal(e.payments.length + e.lost, e.load);
    }
    if (e.type === 'goodOffBoat') { boats[e.side] -= 1; mine.goods[e.good] += 1; }
    if (e.type === 'discarded') { if (e.good === 'ducat') mine.ducats -= 1; else mine.goods[e.good] -= 1; }
  }
  return { books, boats };
}

function checkState(s) {
  const cfg = configOf(s);
  const views = allViews(s);
  cfg.sides.forEach((_, side) => {
    const covered = total(cfg.plinths.filter((one) => one.side === side && s.plinthOwner[one.index] !== null).map((one) => one.value));
    assert.equal(views[side], 20 - covered);
  });
  for (const p of s.players) {
    const plinths = s.plinthOwner.filter((owner) => owner === p.seat).length;
    const statues = s.statue.filter((one, i) => one && s.plinthOwner[i] === p.seat).length;
    const flags = s.featureOwner.filter((o) => o === p.seat).length + s.stageOwner.filter((o) => o === p.seat).length;
    assert.equal(plinths + p.plinths, 8);
    assert.equal(statues + p.statues, 6);
    assert.ok(s.stack.some((f) => f.k === 'pennant' || f.items?.some((item) => item.effect === 'PENNANT')) || flags + total(p.pennants) === 9);
    assert.equal(p.admirers.length + total(p.peacocks), 8 + (p.extra ?? 0));
    assert.equal(p.hand.length + p.slots.filter(Boolean).length, 6);
    assert.equal(total(Object.values(p.sources)), p.points);
    assert.ok(p.influence >= 0 && p.influence <= 16 && p.favour <= 12 && p.ducats >= 0 && p.goods.every((n) => n >= 0));
  }
  const plants = total(s.players.flatMap((p) => p.plants)) + s.nursery.filter(Boolean).length + s.plantPile.length;
  assert.equal(plants, 44);
  assert.equal(s.featureTile.filter(Boolean).length + s.display.flat().filter(Boolean).length + s.tilePiles.flat().length, 32);
}

// Garden tools and good admirers are rare in random games, so some games start with them.
function enrich(s, seed) {
  const rng = createRng(`rich-${seed}`);
  const cfg = configOf(s);
  const tools = shuffle(rng, Object.keys(cfg.tools)); // each is the only one of its kind
  const admirers = shuffle(rng, Object.keys(cfg.admirers));
  for (const p of s.players) {
    p.tools = tools.splice(0, s.players.length === 2 ? 4 : 2);
    p.admirers = admirers.splice(0, 5);
    p.extra = 5; // for checkState
    p.influence = 4 + randomInt(rng, 13);
    p.goods = p.goods.map(() => randomInt(rng, 3));
  }
  s.toolsUp = tools.splice(0, 4);
  s.toolPile = tools;
  s.admirerPiles = s.admirerPiles.map((pile, i) => [...pile, s.admirerUp[i]].filter((id) => admirers.includes(id)));
  s.admirerUp = s.admirerPiles.map((pile) => pile.pop() ?? null);
}

/** Plays one game. `deep` also checks the lists of illegal choices, the words and the copies. */
function playGame({ players, seed, variants = {}, pause = 'normal', deep = false, seen = {}, rich = false }) {
  let s = createGame({ players, seed, variants });
  if (rich) enrich(s, seed);
  for (let seat = 0; seat < players; seat += 1) s = setPause(s, seat, pause);
  const rng = createRng(`play-${seed}`);
  const names = NAMES.slice(0, players);
  let choices = 0;
  while (s.phase !== 'over') {
    const list = getValidActions(s);
    const where = `seed ${seed}, choice ${choices}, ${s.stack.at(-1).k}`;
    assert.ok(list.length >= 2, `${where}: ${list.length} choices`);
    assert.equal(new Set(list.map((a) => a.id)).size, list.length, `${where}: an id is used twice: ${list.map((a) => a.id)}`);
    const before = deep ? structuredClone(s) : s;
    if (deep) {
      assert.ok(promptOf(s, names));
      for (const a of list) assert.ok(describeChoice(s, a).label, where);
      for (const a of blockedActions(s)) {
        assert.ok(a.block.text.endsWith('.') && describeChoice(s, a).label, where);
        assert.throws(() => applyAction(s, a), undefined, `${where}: ${a.id} is blocked but was accepted`);
      }
      const other = pick(rng, list); // every listed choice is accepted, not only the one played
      applyAction(viewFor(s, s.stack.at(-1).seat), other, { stopAtTurnEnd: true });
    }
    const action = seed % 2 ? pick(rng, list) : randomAction(s, rng);
    const { state, events } = applyAction(s, action);
    if (deep) assert.deepEqual(s, before, `${where}: the old state was changed`);
    const { books, boats } = booksOf(events, players);
    state.players.forEach((p, seat) => {
      const was = s.players[seat];
      assert.deepEqual(books[seat], {
        points: p.points - was.points, influence: p.influence - was.influence, favour: p.favour - was.favour, ducats: p.ducats - was.ducats, goods: p.goods.map((n, i) => n - was.goods[i]),
      }, `${where}: the events of seat ${seat} do not add up`);
    });
    assert.deepEqual(state.boats.map((n, i) => n - s.boats[i]), boats, where);
    if (events.some((e) => e.type === 'turnEnded') && state.phase !== 'over' && state.stack[0].k === 'turn') {
      assert.ok(state.players.every((p) => stored(p) <= 8 || p.seat === state.turn.seat), `${where}: a storehouse is over its limit`);
      assert.ok(state.boats.every((n) => n < configOf(state).boatSize), where);
    }
    for (const e of events) {
      seen[e.type] = (seen[e.type] ?? 0) + 1;
      if (e.type === 'toolUsed') seen[e.tool] = 1;
      if (e.type === 'admirerWorked') seen[e.admirer] = 1;
      if (e.type === 'lineCleared') seen[e.line] = 1;
      if (deep) assert.doesNotMatch(captionOf(e, state, names) ?? '', /undefined|NaN|null|\[object/, `${e.type}`);
    }
    seen[`at-${s.stack.at(-1).k}`] = 1;
    s = state;
    checkState(s);
    choices += 1;
    assert.ok(choices < LIMIT, `seed ${seed} does not end`);
  }
  assert.equal(s.sundial.fete, 4);
  return { s, choices };
}

for (const players of [2, 3, 4]) {
  test(`${GAMES} random games with ${players} players end, with every choice accepted and every total right`, () => {
    let shortest = Infinity;
    for (let seed = 0; seed < GAMES; seed += 1) {
      const { s } = playGame({ players, seed });
      shortest = Math.min(shortest, s.turn.number);
      const last = s.players.map((p) => p.rests).reduce((a, b) => a + b, 0);
      assert.ok(last >= [0, 0, 12, 18, 24][players]);
    }
    assert.ok(shortest > 20);
  });
}

test('random games visit every kind of choice, event, tool, admirer and pennant line', () => {
  const seen = {};
  for (let seed = 0; seed < 240; seed += 2) {
    playGame({ players: 2 + (seed / 2) % 3, seed: 5000 + seed, deep: seed < 24, seen, pause: ['normal', 'quick', 'always'][seed % 3] });
  }
  const want = [
    ...['turn', 'job', 'pay', 'give', 'audience', 'rewards', 'anyGood', 'plant', 'token', 'takeTool', 'pennant', 'freePlinth', 'offBoats', 'stroll', 'boatsReady', 'more', 'discard'].map((k) => `at-${k}`),
    ...['plinthLaid', 'statueRaised', 'featureAdded', 'peacockReleased', 'stageBuilt', 'boatSailed', 'feteEnded', 'statueScored', 'tokenTaken', 'noToken', 'ambassadorScored', 'lastTurns', 'goodOffBoat'],
    'row0', 'row1', 'row2', 'col0', 'col1', 'col2',
  ];
  assert.deepEqual(want.filter((key) => !seen[key]), []);
});

test('games that start with tools and admirers visit all of those too, and no card in play is ever stuck', () => {
  const seen = {};
  for (let seed = 0; seed < 90; seed += 1) {
    playGame({ players: 2 + seed % 3, seed: 7000 + seed, rich: true, deep: seed < 9, seen, pause: ['normal', 'quick', 'always'][seed % 3] });
  }
  const { tools, admirers } = configOf(createGame({ players: 2 }));
  const working = Object.values(admirers).filter((one) => one.trigger !== 'GAME_END').map((one) => one.id);
  assert.deepEqual([...Object.keys(tools), ...working, 'at-twice', 'at-freeStatue'].filter((key) => !seen[key]), []);
});

test('11.7 a card is not refused when tools could pay for it', () => {
  // If using tools first makes a card playable, it must have been playable at once,
  // because the same tools may be used after playing it.
  const rng = createRng('tools-first');
  let found = 0;
  for (let seed = 0; seed < 20; seed += 1) {
    const s = createGame({ players: 2, seed, first: 0 });
    enrich(s, seed);
    s.players[0].tools = s.players[0].tools.slice(0, 2 + (seed % 5 === 0));
    s.boats = s.boats.map(() => randomInt(rng, 3));
    const start = new Set(getValidActions(s).map((a) => a.id));
    const search = (at, depth) => {
      if (at.stack.at(-1).k === 'turn') {
        for (const a of getValidActions(at)) if (a.type === 'play' && !start.has(a.id)) assert.fail(`seed ${seed}: ${a.id} becomes possible, but: ${whyNot(s, a.id)?.text}`);
        if (depth === 0) return;
        found += 1;
      }
      for (const a of getValidActions(at)) if (a.type !== 'play' && a.type !== 'rest' && a.type !== 'swap') search(applyAction(at, a, { quiet: true }).state, a.type === 'tool' ? depth - 1 : depth);
    };
    search(s, 2);
  }
  assert.ok(found > 50, String(found));
});

test('every rule switch, and random mixtures of them, can be played to the end', () => {
  const rng = createRng('mixtures');
  const sets = VARIANTS.flatMap((one) => one.values.slice(1).map((v) => ({ [one.code]: v.value })));
  sets.push(Object.fromEntries(VARIANTS.map((one) => [one.code, one.values.at(-1).value]))); // everything changed
  for (let i = 0; i < 40; i += 1) sets.push(Object.fromEntries(VARIANTS.map((one) => [one.code, one.values[randomInt(rng, one.values.length)].value])));
  sets.forEach((variants, i) => {
    const players = variants.sundial === 'turns' ? [2] : [2, 3, 4];
    for (const n of players) playGame({ players: n, seed: 9000 + i * 2, variants, deep: i % 10 === 0 });
    assert.notEqual(rulesCode(variants), undefined);
  });
});

test('the same seed and the same choices give the same game', () => {
  for (const players of [2, 3, 4]) {
    const run = () => {
      const log = [];
      let s = createGame({ players, seed: 77 });
      const rng = createRng(77);
      while (s.phase !== 'over') {
        const { state, events } = applyAction(s, randomAction(s, rng));
        s = JSON.parse(JSON.stringify(state)); // and saving in between changes nothing
        log.push(...events);
      }
      return { s, log };
    };
    assert.deepEqual(run(), run());
  }
});

test('stopAtTurnEnd and continueGame give the same game as playing on', () => {
  let a = createGame({ players: 3, seed: 12 });
  let b = createGame({ players: 3, seed: 12 });
  const rng = createRng(12);
  while (a.phase !== 'over') {
    const action = randomAction(a, rng);
    a = applyAction(a, action).state;
    b = applyAction(b, action, { stopAtTurnEnd: true }).state;
    while (b.between) b = continueGame(b).state;
    assert.deepEqual(b, a);
  }
  assert.deepEqual(feteForecast(b), feteForecast(a));
});
