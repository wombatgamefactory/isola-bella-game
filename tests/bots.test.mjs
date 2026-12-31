// The computer players: they finish games under every rule, are never refused,
// give the same game for the same seed, and survive saving and a broken Worker.
// How strong they are is measured by tools/tournament.mjs, not here.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createController, resumeController } from '../src/game/controller.js';
import { VARIANTS, applyAction, createGame, createRng, getValidActions, seatToAct, stored, viewFor } from '../src/engine/index.js';
import { BOT_LEVELS, chooseAction } from '../src/bots/index.js';
import { think } from '../src/bots/think.js';

const table = (levels, options = {}) => createController({
  seed: 'bots', players: levels.map((level) => ({ type: 'bot', level })), chooseAction, ...options,
});

function play(ctl, limit = 6000) {
  for (let i = 0; i < limit && ctl.phase !== 'over'; i += 1) {
    const result = ctl.playBot();
    assert.ok(result.ok, result.reason?.text);
    const fault = result.events.find((event) => event.type === 'botRefused');
    assert.equal(fault, undefined, fault?.message);
  }
  return ctl;
}

const trace = (ctl) => JSON.stringify({ state: ctl.state, history: ctl.history });

test('three levels, each with a short description', () => {
  assert.deepEqual(BOT_LEVELS.map((one) => one.id), ['easy', 'medium', 'hard']);
  for (const one of BOT_LEVELS) assert.ok(one.name && one.description.length < 100);
});

for (const levels of [['easy', 'medium'], ['easy', 'easy', 'easy'], ['easy', 'easy', 'medium', 'easy']]) {
  test(`a game of ${levels.length} ends with no refusal: ${levels.join(', ')}`, () => {
    const ctl = play(table(levels));
    assert.equal(ctl.phase, 'over');
    assert.equal(ctl.botRefusals, 0);
  });
}

for (const variant of VARIANTS) {
  for (const { value } of variant.values.slice(1)) {
    test(`a game ends under the switch ${variant.code} = ${value}`, () => {
      const players = variant.players?.[0] ?? 3;
      const ctl = play(table(Array(players).fill('easy'), { variants: { [variant.code]: value }, seed: variant.code }));
      assert.equal(ctl.phase, 'over');
      assert.equal(ctl.botRefusals, 0);
    });
  }
}

test('Medium finishes a game with every switch changed at once', () => {
  const variants = Object.fromEntries(VARIANTS.map((one) => [one.code, one.values.at(-1).value]));
  const ctl = play(table(['medium', 'easy'], { variants }));
  assert.equal(ctl.phase, 'over');
  assert.equal(ctl.botRefusals, 0);
});

test('the same seed gives the same game, and another seed another', () => {
  const one = play(table(['medium', 'easy'], { seed: 'again' }));
  const two = play(table(['medium', 'easy'], { seed: 'again' }));
  assert.equal(trace(one), trace(two));
  assert.notEqual(trace(one), trace(play(table(['medium', 'easy'], { seed: 'other' }))));
});

test('Hard plays the start of a game without a refusal', () => {
  const ctl = table(['hard', 'medium'], { seed: 'hard' });
  while (ctl.state.turn.number <= 10) assert.ok(ctl.playBot().ok);
  assert.equal(ctl.botRefusals, 0);
});

test('a plan is plain data, and a game saved in the middle of one goes on the same', () => {
  const ctl = table(['medium', 'medium'], { seed: 'save' });
  let guard = 0;
  while (!ctl.save().memories.some((memory) => memory.queue?.length) && (guard += 1) < 200) ctl.playBot();
  const save = ctl.save();
  assert.ok(save.memories.some((memory) => memory.queue?.length && memory.style));
  const again = resumeController(JSON.parse(JSON.stringify(save)), { chooseAction });
  for (let i = 0; i < 60; i += 1) { ctl.playBot(); again.playBot(); }
  assert.equal(trace(ctl), trace(again));
});

// ------------------------------------------------------------- the store limit

/** A game at which seat 1 must bring its store down on seat 0's turn. */
function overfull(goods, ducats = 0) {
  const state = createGame({ players: 2, seed: 'limit', first: 0 });
  Object.assign(state.players[1], { goods: goods.slice(), ducats });
  const over = stored(state.players[1]) - 8;
  state.stack = [{ k: 'limit', seat: 0 }, { k: 'discard', seat: 1, over }];
  return state;
}

for (const level of ['easy', 'medium', 'hard']) {
  test(`${level} swaps goods it can spare for a ducat instead of discarding, and stops`, () => {
    let state = overfull([9, 1, 1, 1]);
    assert.ok(getValidActions(state).some((one) => one.type === 'swap'));
    const memory = {};
    const rng = createRng('limit');
    const chosen = [];
    for (let i = 0; i < 12 && state.stack.at(-1)?.k !== 'turn' && seatToAct(state) === 1; i += 1) {
      const id = think(viewFor(state, 1), rng, level, memory);
      chosen.push(id);
      ({ state } = applyAction(state, id));
    }
    assert.deepEqual(chosen.slice(0, 2), ['swap', 'give:3,0,0,0,0']);
    assert.ok(chosen.length <= 6, chosen.join(' '));
    assert.ok(stored(state.players[1]) <= 8);
    assert.ok(state.players[1].ducats >= 1);
  });
}

test('with nothing but ducats over the limit it discards, and never swaps ducats for one', () => {
  const state = overfull([0, 0, 0, 0], 10);
  assert.match(think(viewFor(state, 1), createRng('d'), 'medium', {}), /^discard:/);
});

// ------------------------------------------------------------------ the Worker

async function withWorker(Fake, run) {
  const before = globalThis.Worker;
  globalThis.Worker = Fake;
  try {
    // A fresh copy of the module, so that each test meets its own Worker.
    const bots = await import(`../src/bots/index.js?worker=${Math.random()}`);
    await run(bots);
  } finally {
    globalThis.Worker = before;
  }
}

const question = () => {
  const ctl = createController({ seed: 'worker', players: [{ type: 'bot' }, { type: 'bot' }] });
  return { view: viewFor(ctl.state, ctl.seat), rng: createRng('w') };
};

test('the Worker answers Hard, and its changes to memory and generator come back', async () => {
  class Echo {
    postMessage(message) {
      const data = structuredClone(message);
      queueMicrotask(() => this.onmessage({ data: { id: data.id, choice: think(data.view, data.rng, data.level, data.memory), rng: data.rng, memory: data.memory } }));
    }

    terminate() {}
  }
  await withWorker(Echo, async (bots) => {
    const { view, rng } = question();
    const memory = {};
    const direct = think(view, createRng('w'), 'hard', {});
    assert.equal(await bots.chooseAction(view, rng, 'hard', memory), direct);
    assert.ok(memory.style && Array.isArray(memory.queue));
    assert.ok(rng.calls > 0);
  });
});

for (const [name, Fake] of Object.entries({
  'can not be made': class { constructor() { throw new Error('no workers here'); } },
  'fails to load': class { postMessage() { queueMicrotask(() => this.onerror(new Error('load'))); } terminate() {} },
  'reports an error': class { postMessage({ id }) { queueMicrotask(() => this.onmessage({ data: { id, error: 'broke' } })); } terminate() {} },
})) {
  test(`when the Worker ${name}, Hard still answers`, async () => {
    await withWorker(Fake, async (bots) => {
      const { view, rng } = question();
      const choice = await bots.chooseAction(view, rng, 'hard', {});
      // A Worker that breaks gives Medium. With none to be had, Node (no page) thinks as Hard.
      const expected = name === 'can not be made' ? 'hard' : 'medium';
      assert.equal(choice, think(view, createRng('w'), expected, {}));
    });
  });
}
