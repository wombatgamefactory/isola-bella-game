// The game table's logic and markup, without a browser. Whole games are walked at
// 2, 3 and 4 players; at every question the screen is drawn with the same code
// the table uses, and every legal choice must lead from something on it.
//
//   node --test tests/table.test.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRng, pick, randomInt, variantsFromCode } from '../src/engine/index.js';
import { createController } from '../src/game/controller.js';
import { useManifest } from '../src/ui/art.js';
import { board } from '../src/ui/table/board.js';
import { frameView, freshUi } from '../src/ui/table/frame.js';
import { buildModel, unreached } from '../src/ui/table/model.js';
import { peek } from '../src/ui/table/peek.js';
import * as P from '../src/ui/table/panels.js';
import { chooserFor, promptFor } from '../src/ui/table/says.js';
import { annotate, beatsOf, groupEvents, resultOf, rewind, youify } from '../src/ui/table/story.js';
import * as W from '../src/ui/table/view.js';

useManifest(JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8')));

const EVERY_SWITCH = 'build-on+rest-3+guest-on+features-on+fete-once+height-on+look-down+walk-split+lay-soil+stages-near+filler-on+tools-first+yard-raise';

const newGame = (players, seed, rules) => createController({
  seed, variants: variantsFromCode(rules), players: Array.from({ length: players }, () => ({ type: 'human' })),
});

/** The whole screen as markup, for one position and what the player has pointed out. */
function draw(ctl, ui, size = 'wide') {
  const model = buildModel(ctl, { card: ui.card });
  const v = frameView({ ctl, state: ctl.state, model, ui, viewer: ctl.seat, humans: ctl.seats.map((s) => s.seat), size, settings: { speed: 'normal' } });
  const prompt = promptFor(v);
  const html = [P.topBar(v), P.players(v), P.logPanel(v), P.rightColumn(v), board(v), P.foot(v), P.playerStrip(v), P.sideTabs(v), P.phoneNav(v), W.chooserHtml(v, chooserFor(v)), W.promptHtml(v, prompt)].join('');
  return { v, model, html, prompt };
}

const keysIn = (html) => new Set([...html.matchAll(/data-(?:k|covers)="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&')));

/** A row or button of a chooser that would do nothing if pressed. */
const dead = ({ model, html }) => [...keysIn(html)].filter((key) => key.startsWith('pick:') && !model.marks.has(key));

/** Every choice of this question that nothing on the screen leads to. */
function fallbacks(ctl, size) {
  const { step } = ctl;
  const missing = [];
  const ui = freshUi();
  if (step.name !== 'turn') {
    const shown = draw(ctl, ui, size);
    const { model, html } = shown;
    missing.push(...dead(shown).map((key) => `${step.name}: pressing ${key} does nothing`));
    missing.push(...unreached(model, [...step.choices, ...step.extras], keysIn(html)).map((c) => `${step.name} ${c.id}`));
    return missing;
  }
  // The start of a turn: the cards lead to the plays, and a chosen card to every place.
  const plain = draw(ctl, ui, size);
  const present = keysIn(plain.html);
  missing.push(...unreached(plain.model, [...step.choices.filter((c) => c.type !== 'play'), ...step.extras], present).map((c) => c.id));
  for (const [index, one] of plain.model.hand.entries()) {
    if (!one.inHand) continue;
    if (!present.has(`card:${index}`)) missing.push(`card ${one.card}`);
    ui.card = index;
    const { model, html } = draw(ctl, ui, size);
    const keys = keysIn(html);
    const plays = step.choices.filter((c) => c.type === 'play' && c.card === one.card);
    missing.push(...unreached(model, plays, keys).map((c) => c.id));
    // with each thing armed, the rest can still be reached
    for (const option of [...model.options.values()].filter((o) => o.seq[0].type === 'play').slice(0, 12)) {
      const armed = draw(ctl, { ...freshUi(), card: index, armed: { key: option.key, space: null } }, size);
      missing.push(...unreached(armed.model, plays, keysIn(armed.html)).map((c) => `${c.id} while ${option.key} is armed`));
    }
    for (const play of plays.filter((c) => c.up)) {
      const next = peek(ctl, [play]).next;
      if (next?.name !== 'job' || next.seat !== ctl.seat) continue;
      for (const build of next.choices.filter((c) => c.type === 'build')) {
        const option = model.options.get(`${play.id}>${build.id}`);
        if (!option || !option.elements.some((el) => keys.has(el))) missing.push(`${play.id} then ${build.id}`);
      }
    }
  }
  return missing;
}

/** A random way through: mostly face up, so that the garden fills. */
function randomMove(ctl, rng) {
  const { choices, extras } = ctl.step;
  if (!choices.length) return pick(rng, extras);
  if (extras.length && randomInt(rng, 8) === 0) return pick(rng, extras);
  const up = choices.filter((c) => c.type !== 'play' || c.up);
  return pick(rng, up.length && randomInt(rng, 6) ? up : choices);
}

function walkGame(players, seed, rules, { size = 'wide', every = 1 } = {}) {
  const ctl = newGame(players, seed, rules);
  const rng = createRng(`walk-${seed}`);
  const seen = new Set();
  const missing = [];
  let moves = 0;
  while (ctl.phase !== 'over' && moves < 3000) {
    seen.add(ctl.step.name);
    if (moves % every === 0 || !['turn', 'job', 'pay'].includes(ctl.step.name)) missing.push(...fallbacks(ctl, size));
    const result = ctl.choose(randomMove(ctl, rng));
    assert.equal(result.ok, true, result.reason?.text);
    moves += 1;
  }
  assert.equal(ctl.phase, 'over', 'the game ends');
  return { seen, missing };
}

for (const players of [2, 3, 4]) {
  test(`no choice needs a fallback button: ${players} players`, () => {
    const { missing } = walkGame(players, `cover-${players}`, 'std', { every: 1 });
    assert.deepEqual(missing.slice(0, 8), []);
  });
}

test('no choice needs a fallback button: every switch, on a phone', () => {
  const { missing } = walkGame(3, 'cover-switches', EVERY_SWITCH, { size: 'phone', every: 1 });
  assert.deepEqual(missing.slice(0, 8), []);
});

test('no choice needs a fallback button: two players who must alternate on the Sundial', () => {
  const { missing } = walkGame(2, 'cover-sundial', 'sundial-turns+fete-floor6+look-down', { every: 1 });
  assert.deepEqual(missing.slice(0, 8), []);
});

/** The parts of a state that the table winds back while it shows the steps. */
const picture = (state) => ({
  boats: state.boats, plinths: state.plinthOwner, statues: state.statue, tiles: state.featureTile, owners: state.featureOwner,
  stages: state.stageOwner, admirers: state.admirerUp,
  players: state.players.map((p) => ({
    points: p.points, influence: p.influence, favour: p.favour, goods: p.goods, ducats: p.ducats, plants: p.plants, admirers: p.admirers,
    pennants: p.pennants, peacocks: p.peacocks, plinths: p.plinths, statues: p.statues, guest: p.guest,
    slots: p.slots.map((s) => s && s.card), hand: [...p.hand].sort(),
  })),
});

test('taking the events back gives the position before them, and every event is in one step', () => {
  for (const [players, rules] of [[2, 'std'], [3, 'filler-on+walk-split'], [4, 'std'], [4, 'build-on+fete-once+tools-first']]) {
    for (let game = 0; game < 3; game += 1) {
      const ctl = newGame(players, `back-${players}-${game}-${rules}`, rules);
      const rng = createRng(`back-${game}`);
      while (ctl.phase !== 'over') {
        const before = ctl.state;
        const choice = randomMove(ctl, rng);
        const events = annotate(ctl.choose(choice).events, before);
        const groups = groupEvents(events);
        assert.deepEqual(groups.flatMap((g) => g.events), events);
        assert.deepEqual(picture(rewind(ctl.state, events, ctl.config)), picture(before), `after ${choice.id}: ${events.map((e) => e.type).join(' ')}`);
        const beats = beatsOf(events, ctl.state, ctl.config, { names: ctl.seats.map((s) => s.name), viewer: 0, sole: true });
        for (const beat of beats) for (const line of beat.lines) assert.doesNotMatch(line.text, /undefined|NaN|\[object/);
      }
    }
  }
});

test('the result of a choice is told before it is made, without changing the game', () => {
  const ctl = newGame(3, 'result', 'std');
  const rng = createRng('result');
  const context = { names: ctl.seats.map((s) => s.name), viewer: 0, sole: false };
  let told = 0;
  for (let i = 0; i < 250 && ctl.phase !== 'over'; i += 1) {
    const before = JSON.stringify(ctl.state);
    for (const choice of [...ctl.step.choices.slice(0, 6), ...ctl.step.extras]) {
      const result = resultOf(ctl, [choice], { ...context, viewer: ctl.seat });
      assert.doesNotMatch(result.lines.join(' '), /undefined|NaN|\[object/);
      if (result.lines.join('')) told += 1;
    }
    assert.equal(JSON.stringify(ctl.state), before);
    ctl.choose(randomMove(ctl, rng));
  }
  assert.ok(told > 100);
});

test('the first lay shows the price, the points and the view before the second press', () => {
  const ctl = createController({ seed: 'first', first: 0, players: [{ type: 'human', name: 'Charles' }, { type: 'bot', name: 'Loretta' }, { type: 'bot' }, { type: 'bot' }] });
  const ui = freshUi();
  ui.card = buildModel(ctl, {}).hand.findIndex((c) => c.card === 'lay');
  const open = draw(ctl, ui);
  const option = [...open.model.options.values()].find((o) => o.seq[0].id === 'play:lay:1:up');
  assert.ok(option, 'Lay at the Aviary');
  assert.match(open.html, /data-k="sp:GS-AVI-L1"/);
  ui.armed = { key: option.key, space: 'GS-AVI-L2' };
  const armed = draw(ctl, ui);
  const words = armed.prompt.lines.join(' ').replace(/<[^>]*>/g, ' ');
  assert.match(words, /You pay/);
  assert.match(words, /0 → 3/, 'the score before and after');
  assert.match(words, /View\s+20 → 17/);
  assert.match(armed.prompt.heading, /Lay a plinth at the Aviary, Lower Terrace\?/);
  assert.equal(armed.prompt.buttons.find((b) => b.main).label, 'Lay it');
  assert.ok(armed.v.ghosts.size === 1, 'a ghost plinth');
  assert.equal(ctl.state.players[0].points, 0, 'nothing has been done');
});

test('a changed rule is listed in the words of the value chosen', () => {
  const ctl = newGame(3, 'rules', 'fete-floor6');
  const ui = { ...freshUi(), sheet: 'rules' };
  const { v } = draw(ctl, ui);
  assert.match(P.sheet(v), /favour counts for at most 6\./);
  assert.doesNotMatch(P.sheet(v), /or each statue scores only the view and each player/);
});

test('a full storehouse says whose, why and what the swap would do', () => {
  let found = 0;
  for (let game = 0; game < 40 && found < 6; game += 1) {
    const ctl = newGame(2 + (game % 3), `full-${game}`, 'std');
    const rng = createRng(`full-${game}`);
    while (ctl.phase !== 'over') {
      if (ctl.step.name === 'discard') {
        const { model, html, prompt, v } = draw(ctl, freshUi());
        assert.match(prompt.heading, /storehouse is too full: discard \d/);
        assert.match(prompt.lines.join(' ').replace(/<[^>]*>/g, ''), /has \d+ goods and can keep 8/);
        assert.match(html, /3 goods become 1 ducat: (nothing to discard|then discard \d)/);
        assert.ok(model.marks.has('swap'), 'the swap can be pressed');
        assert.equal(v.ctl.step.extras[0].id, 'swap');
        found += 1;
        break;
      }
      ctl.choose(randomMove(ctl, rng));
    }
  }
  assert.ok(found >= 3, `only ${found} full storehouses met`);
});

test('the fête table gives each player the statues they own', () => {
  let found = 0;
  for (let game = 0; game < 20 && !found; game += 1) {
    const ctl = newGame(3, `fete-${game}`, 'std');
    const rng = createRng(`fete-${game}`);
    while (ctl.phase !== 'over') {
      const { events } = ctl.choose(randomMove(ctl, rng));
      const statues = events.filter((e) => e.type === 'statueScored');
      if (new Set(statues.map((e) => e.seat)).size < 2) continue;
      const totals = ctl.seats.map((_, seat) => statues.filter((e) => e.seat === seat).reduce((a, e) => a + e.points, 0));
      const { v } = draw(newGame(3, 'any', 'std'), freshUi()); // the fête may have ended the game
      const fete = { index: 0, views: [0, 0, 0, 0], statues, favour: [0, 0, 0], favourShown: false, side: 3, done: true };
      const row = /<tr class="tb-tot">(.*?)<\/tr>/.exec(W.feteTable(v, fete))[1];
      assert.deepEqual([...row.matchAll(/\+(\d+)/g)].map((m) => Number(m[1])), totals);
      found += 1;
      break;
    }
  }
  assert.equal(found, 1, 'a fête with two owners was met');
});

test('captions are said to the only person at the screen', () => {
  const say = (text) => youify(text, 'Charles');
  assert.equal(say('Charles has the garden key and goes first.'), 'You have the garden key and go first.');
  assert.equal(say('Charles pays 1 soil and 1 marble.'), 'You pay 1 soil and 1 marble.');
  assert.equal(say("Charles's guest stops at their own Arbour."), 'Your guest stops at your own Arbour.');
  assert.equal(say('The boat to Arona sails with 3 grain. Charles gets 1 and Loretta gets 2.'), 'The boat to Arona sails with 3 grain. You get 1 and Loretta gets 2.');
  assert.equal(say('The French Ambassador scores 3 for Charles.'), 'The French Ambassador scores 3 for you.');
  assert.equal(say('Charles releases a peacock from the Aviary column and takes The Duchess.'), 'You release a peacock from the Aviary column and take The Duchess.');
  assert.equal(say("Loretta's guest stops at Charles's Dovecote."), "Loretta's guest stops at your Dovecote.");
});
