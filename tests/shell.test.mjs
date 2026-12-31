// The screens around the table, as far as they can be checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createController } from '../src/game/controller.js';
import { VARIANTS } from '../src/engine/index.js';
import { ALLOWED_PARAMS, clean, gameParams, isLocal, resultParams, shortCode, track } from '../src/ui/shell/analytics.js';
import { KEYS, PITCH, PUBLISH_URL, RULEBOOK_URL } from '../src/ui/shell/config.js';
import {
  changedRules, chooseColour, defaultSetup, playersFor, readSettings, readSetup, resultText, seatNames, setVariant, setupFrom, sourceRows, variantsFor,
} from '../src/ui/shell/model.js';
import { keepResult, readResults, toCsv } from '../src/ui/shell/results.js';
import { discardSave, resumeSession, savedGame, startSession } from '../src/ui/shell/session.js';
import { readJson, storageWorks, writeJson } from '../src/ui/shell/store.js';

function memory() {
  const map = new Map();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const blocked = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('full'); },
  removeItem: () => { throw new Error('blocked'); },
};

function deps(storage = memory()) {
  const sent = [];
  let now = Date.UTC(2026, 11, 31);
  return {
    sent,
    storage,
    seed: 'shell-test',
    clock: () => now,
    wait: (seconds) => { now += seconds * 1000; },
    track: (name, params) => sent.push({ name, params }),
  };
}

function step(controller) {
  if (controller.waitingFor === 'bot') controller.playBot();
  else controller.choose((controller.step.choices[0] ?? controller.step.extras[0]).id);
}
const playToEnd = (controller) => { while (controller.phase !== 'over') step(controller); };

test('set-up: defaults, names, animals and anything stored', () => {
  const setup = defaultSetup();
  assert.equal(setup.players, 4);
  assert.deepEqual(setup.seats.map((s) => s.who), ['human', 'medium', 'medium', 'medium']);
  assert.deepEqual(seatNames(setup), ['Player', 'Charles', 'Loretta', 'Jean']);
  setup.seats[0].name = 'loretta';
  assert.deepEqual(seatNames(setup), ['loretta', 'Charles', 'Jean', 'Alan']);
  chooseColour(setup, 0, 'hound');
  assert.deepEqual(setup.seats.map((s) => s.colour), ['hound', 'hare', 'fox', 'stag']);
  setup.players = 2;
  assert.deepEqual(playersFor(setup).map((p) => [p.type, p.level]), [['human', undefined], ['bot', 'medium']]);
  assert.deepEqual(readSetup({ players: 9, seats: [{ colour: 'amber', who: 'x' }], variants: { rest: '9', nothing: 'on' } }), defaultSetup());
  assert.deepEqual(readSetup(JSON.parse(JSON.stringify(setup))), setup);
  const played = createController({ players: playersFor(setup), seed: 2 });
  assert.deepEqual(playersFor(setupFrom(played.seats, played.state.variants)), playersFor(setup), 'play again has the same seats');
  assert.deepEqual(readSettings({ speed: 'warp', firstPress: 'yes' }), { speed: 'normal', reducedMotion: false, firstPress: false, pause: 'normal' });
});

test('rule switches: only changed and usable ones are used, and they reach the engine', () => {
  const setup = defaultSetup();
  setVariant(setup, 'rest', '3');
  setVariant(setup, 'sundial', 'turns');
  setVariant(setup, 'fete', 'once');
  setVariant(setup, 'fete', 'floor');
  assert.deepEqual(variantsFor(setup), { rest: '3' }, 'the two-player switch is left out at four');
  setup.players = 2;
  assert.deepEqual(variantsFor(setup), { rest: '3', sundial: 'turns' });
  const d = deps();
  const { controller } = startSession(setup, d);
  assert.equal(controller.state.variants.rest, '3');
  assert.equal(controller.state.variants.sundial, 'turns');
  assert.equal(controller.rulesCode, 'rest-3+sundial-turns');
  assert.equal(d.sent[0].params.rules_code, 'rest-3+sundial-turns');
  assert.deepEqual(changedRules(controller.config.variants).map((r) => r.label), ['Rest after', 'The Sundial']);
  for (const rule of changedRules({ rest: '3' })) assert.doesNotMatch(`${rule.text} ${rule.details}`, /problem/i);
});

test('a game is saved, carried on, finished, kept and reported once', () => {
  for (const players of [2, 3, 4]) {
    const d = deps();
    const setup = { ...defaultSetup(), players, variants: { height: 'on' } };
    const first = startSession(setup, d);
    for (let i = 0; i < 30; i += 1) step(first.controller);
    d.wait(30);
    first.save();
    first.close();

    assert.match(savedGame(d).words, /^Carry on: turn \d+, you have \d+ points?$/);
    const again = resumeSession(d);
    assert.deepEqual(again.controller.state, first.controller.state);
    assert.equal(again.controller.rulesCode, 'height-on');
    d.wait(5);
    playToEnd(again.controller);
    again.save();
    again.close();

    assert.equal(d.storage.getItem(KEYS.save), null);
    assert.equal(savedGame(d), null);
    assert.deepEqual(d.sent.map((e) => e.name), ['game_start', 'game_end']);
    const end = d.sent[1].params;
    assert.equal(end.duration_seconds, 35);
    assert.equal(end.player_count, players);
    assert.ok(end.winning_score > 0);

    const [record] = readResults(d.storage);
    assert.equal(record.rules_code, 'height-on');
    assert.equal(record.players.length, players);
    for (const player of record.players) assert.equal(Object.values(player.sources).reduce((a, b) => a + b, 0), player.points);
    const lines = toCsv([record]).trim().split('\n');
    assert.equal(lines.length, players + 1);
    assert.match(lines[0], /^game,finished_at,rules_code,/);
    assert.match(lines[1], /,height-on,/);

    // every point is in some row of the end screen's table
    const rows = again.controller.standings();
    const table = sourceRows(rows);
    rows.forEach((row, i) => assert.equal(table.reduce((sum, line) => sum + line.values[i], 0), row.points));
  }
});

test('how often to stop for swaps and tools is set on people, new or carried on', () => {
  const setup = defaultSetup();
  const d = { ...deps(), pause: 'always' };
  const first = startSession(setup, d);
  const pauses = (session) => session.controller.state.players.map((p) => p.pause);
  assert.deepEqual(pauses(first), ['always', 'normal', 'normal', 'normal']);
  for (let i = 0; i < 20; i += 1) step(first.controller);
  first.close();
  const again = resumeSession({ ...d, pause: 'quick' });
  assert.equal(pauses(again)[0], 'quick');
  while (again.controller.waitingFor !== 'bot') step(again.controller);
  assert.equal(again.setPause('always'), false, 'held while a computer chooses');
  assert.equal(pauses(again)[0], 'quick');
  step(again.controller);
  assert.equal(pauses(again)[0], 'always');
  assert.equal(readJson(KEYS.save, d.storage).game.state.players[0].pause, 'always');
  again.close();
});

test('leaving is told once; an unusable save is dropped', () => {
  const d = deps();
  const session = startSession(defaultSetup(), d);
  session.leave();
  session.leave({ closing: true });
  session.close();
  discardSave(d);
  assert.deepEqual(d.sent.map((e) => e.name), ['game_start', 'game_abandoned']);
  assert.equal(d.storage.getItem(KEYS.save), null);

  writeJson(KEYS.save, { game: { game: 'isola-bella', version: -1 } }, d.storage);
  assert.equal(savedGame(d), null);
  assert.equal(d.storage.getItem(KEYS.save), null);
  d.storage.setItem(KEYS.save, '{not json');
  assert.equal(resumeSession(d), null);
});

test('blocked or full storage never stops the game', () => {
  assert.equal(storageWorks(blocked), false);
  assert.equal(readJson('x', blocked), null);
  assert.equal(writeJson('x', 1, blocked), false);
  const d = deps(blocked);
  const session = startSession({ ...defaultSetup(), players: 2 }, d);
  playToEnd(session.controller);
  session.close();
  assert.equal(resumeSession(d), null);
  assert.deepEqual(readResults(blocked), []);
  keepResult({ players: [] }, blocked);

  // with localStorage itself throwing, a copy is kept for this visit
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.equal(storageWorks(), false);
    const here = startSession(defaultSetup(), { seed: 1, track: () => {} });
    here.close();
    assert.match(savedGame().words, /^Carry on/);
    discardSave({ track: () => {} });
    assert.equal(savedGame(), null);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('analytics: whitelisted parameters only, and nothing from a local machine', () => {
  assert.deepEqual(clean({ player_count: 3, name: 'Charles', winner_seat_type: 'two words', seed: 'abc', rules_code: 'build-on+rest-3' }),
    { player_count: 3, rules_code: 'build-on+rest-3' });
  const all = Object.fromEntries(VARIANTS.map((one) => [one.code, one.values.at(-1).value]));
  const code = shortCode(VARIANTS.map((one) => `${one.code}-${all[one.code]}`).join('+'));
  assert.ok(code.length <= 100 && code.endsWith('+more'));
  assert.equal(clean({ rules_code: code }).rules_code, code);

  const controller = createController({ seed: 3, players: [{ type: 'human', name: 'Loretta' }, { type: 'bot', level: 'hard' }] });
  const params = gameParams(controller.seats, controller.rulesCode);
  assert.deepEqual(params, { game_name: 'isola-bella', player_count: 2, human_players: 1, bot_players: 1, bot_levels: 'hard', rules_code: 'std' });
  playToEnd(controller);
  const result = resultParams(controller.seats, controller.standings());
  for (const key of [...Object.keys(params), ...Object.keys(result)]) assert.ok(ALLOWED_PARAMS.includes(key), key);
  assert.ok(['human', 'hard', 'shared'].includes(result.winner_seat_type));
  assert.doesNotMatch(JSON.stringify({ ...params, ...result }), /Loretta/);

  for (const host of ['localhost', '127.0.0.1', '[::1]']) assert.equal(isLocal({ hostname: host, protocol: 'http:' }), true);
  assert.equal(isLocal({ hostname: 'www.wombatgamefactory.com', protocol: 'https:' }), false);
  const calls = [];
  const had = { gtag: globalThis.gtag, location: globalThis.location };
  globalThis.gtag = (...args) => calls.push(args);
  try {
    globalThis.location = { hostname: 'localhost', protocol: 'http:' };
    track('game_start', params);
    assert.equal(calls.length, 0);
    globalThis.location = { hostname: 'www.wombatgamefactory.com', protocol: 'https:' };
    track('made_up', params);
    track('game_start', { ...params, name: 'Loretta' });
    assert.deepEqual(calls, [['event', 'game_start', params]]);
  } finally {
    globalThis.gtag = had.gtag;
    globalThis.location = had.location;
  }
});

test('the end screen words', () => {
  const row = (seat, name, points, statues = 1, favour = 0, rank = seat + 1) => ({ seat, name, points, statues, favour, rank, sources: {} });
  assert.equal(resultText([row(0, 'Player', 40), row(1, 'Alan', 3)], [0]).heading, 'You win by 37 points');
  assert.equal(resultText([row(1, 'Alan', 40, 1, 0, 1), row(0, 'Jean', 35, 1, 0, 2)], [0, 1]).heading, 'Alan wins by 5 points');
  assert.equal(resultText([row(0, 'P', 40, 1, 0, 1), row(1, 'Alan', 40, 1, 0, 1)], [0]).heading, 'You and Alan share the win');
  const tied = resultText([row(1, 'Alan', 40, 6, 0, 1), row(2, 'Jean', 40, 4, 0, 2)], []);
  assert.equal(tied.heading, 'Alan wins on statues');
  assert.match(tied.tie, /both have 40 points\. Statues standing: 6 to 4\./);
});

test('the page: address, pitch, no rule book, no leftovers', () => {
  const root = new URL('../', import.meta.url);
  const html = readFileSync(new URL('index.html', root), 'utf8');
  for (const tag of ['canonical" href', 'og:url" content']) assert.ok(html.includes(`${tag}="${PUBLISH_URL}"`), tag);
  assert.ok(html.includes(`${PUBLISH_URL}assets/share.jpg`));
  assert.ok(html.includes('G-FNNQF917JJ'));
  assert.equal(RULEBOOK_URL, '');
  assert.equal(PITCH, 'Turn a bare rock into the grandest garden in Italy. Raise your statues early, before your rivals build across the view.');
  const shell = new URL('src/ui/shell/', root);
  const text = [html, readFileSync(new URL('LICENSE.md', root), 'utf8'),
    ...readdirSync(shell).map((file) => readFileSync(new URL(file, shell), 'utf8'))].join('\n');
  assert.doesNotMatch(text, /sego[v]ia|beacon car[d]s|#17535a/i);
  assert.doesNotMatch(text, /(^|[^A-Za-z])[A-Z]:[/\\]/m);
});
