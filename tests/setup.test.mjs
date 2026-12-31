// Setting up (section 4), the data, and what each player may know.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DATA } from '../src/engine/data.js';
import { COUNT, RULES, VARIANTS, allViews, createGame, createRng, getConfig, resolveVariants, rulesCode, shuffleHidden, variantsFromCode, viewFor } from '../src/engine/index.js';

const eq = assert.deepEqual;
const sorted = (list) => list.slice().sort();

test('4.2 to 4.12 the board and players for each player count', () => {
  const want = {
    2: { view: 15, open: 28, features: 2, boat: 3, tokens: 1, sundial: [3, 3, 3, 3] },
    3: { view: 18, open: 32, features: 1, boat: 4, tokens: 2, sundial: [5, 4, 5, 4] },
    4: { view: 20, open: 36, features: 1, boat: 5, tokens: 3, sundial: [6, 6, 6, 6] },
  };
  for (const players of [2, 3, 4]) {
    for (let seed = 0; seed < 20; seed += 1) {
      const s = createGame({ players, seed });
      const cfg = getConfig(players);
      const w = want[players];
      eq(allViews(s), [w.view, w.view, w.view, w.view]);
      assert.equal(s.plinthOwner.filter((one) => one === null).length, w.open);
      for (let side = 0; side < 4; side += 1) {
        eq(cfg.features.filter((one) => one.side === side && s.featureOwner[one.index] === COUNT).map((one) => one.id.slice(-2)), ['L1', 'L2'].slice(0, w.features));
      }
      eq([cfg.boatSize, cfg.sundial, s.tokens.map((step) => step.length)], [w.boat, w.sundial, [w.tokens, w.tokens, w.tokens]]);
      eq(s.display.map((row) => row.length), [3, 2, 2]);
      eq(s.display.flat().every((id, i) => cfg.tiles[id].terrace === (i < 3 ? 0 : i < 5 ? 1 : 2)), true);
      eq([s.toolsUp.length, s.toolPile.length, s.nursery.length, s.plantPile.length], [4, 6, 5, 39]);
      eq(s.admirerUp.every(Boolean), true);
      eq(s.admirerPiles.map((pile) => pile.length), [2, 1, 0, 2, 1, 0, 2, 1, 0, 2, 1, 0]);
      assert.equal(s.featureTile.filter(Boolean).length + s.display.flat().length + s.tilePiles.flat().length, 32);
      for (let i = 0; i < players; i += 1) {
        const p = s.players[(s.first + i) % players];
        eq([p.influence, p.goods, p.ducats, p.favour, p.points, p.guest], [4 + i, [1, 1, 1, 1], 0, 0, 0, 0]);
        eq([p.plinths, p.statues, p.peacocks, p.pennants.length, p.hand], [8, 6, [2, 2, 2, 2], 9, ['gather', 'lay', 'raise', 'feature', 'peacock', 'landing']]);
      }
      assert.equal(s.turn.seat, s.first);
    }
  }
});

test('4.11 the first player is random, or as asked', () => {
  assert.equal(new Set(Array.from({ length: 40 }, (_, seed) => createGame({ players: 4, seed }).first)).size, 4);
  assert.equal(createGame({ players: 4, seed: 1, first: 2 }).first, 2);
  assert.throws(() => createGame({ players: 2, first: 2 }), /no seat 2/);
  assert.throws(() => createGame({ players: 5 }), /2 to 4 players/);
});

test('the same seed gives the same set-up, another seed another', () => {
  eq(createGame({ players: 3, seed: 'a' }), createGame({ players: 3, seed: 'a' }));
  assert.notDeepEqual(createGame({ players: 3, seed: 'a' }), createGame({ players: 3, seed: 'b' }));
  const s = createGame({ players: 3, seed: 'a' });
  eq(JSON.parse(JSON.stringify(s)), s); // plain JSON
});

test('the numbers that are in no spreadsheet agree with the printed cards', () => {
  const gather = DATA.actionCards.find((row) => row.jobCode === 'GATHER');
  assert.match(gather.faceUpText, new RegExp(`Take ${RULES.gatherGoods} of`));
  assert.match(gather.faceDownText, new RegExp(`Gain ${RULES.audienceInfluence} Influence.*any ${RULES.giftGoods} goods for ${RULES.giftFavour} favour`));
  assert.match(DATA.gardenTools.find((row) => row.effectCode === 'AUDIENCE_INFLUENCE').cardText, new RegExp(`not ${RULES.audienceInfluence}`));
});

test('3.2 each side gives what the next side charges', () => {
  const { sides } = getConfig(2);
  for (let i = 0; i < 4; i += 1) assert.equal(sides[i].gives, sides[(i + 1) % 4].charges);
  eq(sides.map((one) => one.town), ['Arona', 'Pallanza', 'Locarno', 'Stresa']);
});

test('viewFor hides the seed and the order of every face-down pile, and nothing else', () => {
  const one = createGame({ players: 3, seed: 4 });
  const other = structuredClone(one);
  other.seed = '99';
  other.plantPile.reverse();
  other.toolPile.reverse();
  other.tilePiles.forEach((pile) => pile.reverse());
  other.admirerPiles.forEach((pile) => pile.reverse());
  assert.notDeepEqual(one, other);
  eq(viewFor(one, 0), viewFor(other, 0));
  const view = viewFor(one, 1);
  assert.equal(view.seed, null);
  eq([view.players, view.nursery, view.display], [one.players, one.nursery, one.display]);
  assert.throws(() => viewFor(one, 3), /no seat/);
  const sample = shuffleHidden(view, createRng(1));
  eq(sorted(sample.plantPile), sorted(one.plantPile));
  assert.notDeepEqual(sample.plantPile, view.plantPile);
});

test('rule switches: the table is sound, unknown ones throw, and rules_code goes there and back', () => {
  for (const one of VARIANTS) {
    assert.equal(one.values[0].value, one.default, one.code);
    assert.ok(one.label && one.text.endsWith('.') && one.details.endsWith('.') && one.problem >= 1 && one.problem <= 8 && one.rules.length, one.code);
    for (const { value } of one.values) {
      const code = rulesCode({ [one.code]: value });
      assert.equal(code, value === one.default ? 'std' : `${one.code}-${value}`);
      eq(variantsFromCode(code), resolveVariants({ [one.code]: value }));
    }
  }
  assert.equal(rulesCode({}), 'std');
  assert.throws(() => createGame({ players: 2, variants: { nonsense: 'on' } }), /Unknown rule switch "nonsense"/);
  assert.throws(() => createGame({ players: 2, variants: { constructor: 'on' } }), /Unknown rule switch/);
  assert.throws(() => createGame({ players: 2, variants: { rest: 3 } }), /can't be 3/); // the text '3', not the number
  assert.throws(() => createGame({ players: 2, variants: { fete: 'floor7' } }), /can't be "floor7"/);
  assert.throws(() => createGame({ players: 3, variants: { sundial: 'turns' } }), /only for 2 players, not 3/);
  assert.throws(() => variantsFromCode('rest-9'), /can't be "9"/);
});
