// Audit of the engine against the numbered rules (v1). Every expected number here
// comes from the rule text, not from the engine or its data, so that a fault in
// either shows. Each test name starts with the rule number or numbers it checks.
//
// Positions are set up by editing a new game's plain-JSON state, then played with
// the public engine calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAction, configOf, createGame, createRng, findAction, getValidActions, randomInt, scorePlants, seatToAct, standings,
  viewOf, whyNot,
} from '../src/engine/index.js';

// ------------------------------------------------------------ what the rules say

const SOIL = 0;
const MARBLE = 1;
const GRAIN = 2;
const TIMBER = 3;
const SIDE = { ORA: 0, AVI: 1, SCU: 2, HAR: 3 }; //   3.1: clockwise from the gate
const GIVES = [GRAIN, MARBLE, TIMBER, SOIL]; //       3.2
const CHARGES = [SOIL, GRAIN, MARBLE, TIMBER]; //     3.2
const CARD_GOOD = { lay: MARBLE, raise: MARBLE, feature: SOIL, peacock: GRAIN, landing: TIMBER }; // 7.1
const HOME = { lay: SIDE.SCU, raise: SIDE.SCU, feature: SIDE.ORA, peacock: SIDE.AVI, landing: SIDE.HAR }; // 6.8
const CARDS = ['gather', 'lay', 'raise', 'feature', 'peacock', 'landing'];
const BOAT_SIZE = { 2: 3, 3: 4, 4: 5 }; //             4.2, 9.1
const SUNDIAL = { 2: [3, 3, 3, 3], 3: [5, 4, 5, 4], 4: [6, 6, 6, 6] }; // 13.1

/** 6.4: 1 of the side's good, plus the card's good once, twice or three times. */
function priceOf(cardGood, side, terrace) {
  const price = [0, 0, 0, 0];
  price[CHARGES[side]] += 1;
  price[cardGood] += terrace + 1;
  return price;
}

// ----------------------------------------------------------------- the fixture

class Table {
  constructor(players = 4, { variants = {}, first = 0, seed = 1 } = {}) {
    this.s = createGame({ players, seed, variants, first });
    this.log = [];
    this.auto = [];
  }

  get cfg() { return configOf(this.s); }

  p(seat = 0) { return this.s.players[seat]; }

  get actions() { return getValidActions(this.s); }

  ids() { return this.actions.map((a) => a.id); }

  has(id) { return findAction(this.actions, id) !== null; }

  starting(prefix) { return this.ids().filter((id) => id.startsWith(prefix)); }

  /** Plays the ids in turn. An id the engine has just played by itself is skipped. */
  do(...ids) {
    for (const id of ids) {
      if (!this.has(id)) {
        const at = this.auto.indexOf(id);
        if (at >= 0) { this.auto.splice(at, 1); continue; }
        assert.fail(`${id} is not allowed. Allowed: ${this.ids().join(' ')}`);
      }
      this.acting = this.s.turn.number; // the turn the last choice belonged to
      const { state, events } = applyAction(this.s, id);
      this.s = state;
      this.log.push(...events);
      this.auto = events.filter((e) => e.type === 'chose' && e.auto).map((e) => e.choice.id);
    }
    return this;
  }

  events(type, match = {}) {
    return this.log.filter((e) => e.type === type && Object.entries(match).every(([k, v]) => e[k] === v));
  }

  /** Plays on with the dullest choices until the turn of the last choice is over. */
  endTurn() {
    const number = this.acting ?? this.s.turn.number;
    for (let guard = 0; this.s.phase !== 'over' && this.s.turn.number === number; guard += 1) {
      assert.ok(guard < 80, 'the turn does not end');
      const ids = this.ids();
      const next = ['take:', 'good:', 'sail', 'done', 'walkOn', 'skip', 'end', 'token:', 'takeTool:', 'pennant:', 'plant:', 'discard:']
        .map((start) => ids.filter((id) => id.startsWith(start)).at(-1)).find(Boolean);
      assert.ok(next, `no way to end the turn from: ${ids.join(' ')}`);
      this.do(next);
    }
    return this;
  }

  // ---- setting up a position

  give(seat, { goods, ducats, influence, favour, points } = {}) {
    const p = this.p(seat);
    if (goods) p.goods = goods.slice();
    if (ducats !== undefined) p.ducats = ducats;
    if (influence !== undefined) p.influence = influence;
    if (favour !== undefined) p.favour = favour;
    if (points !== undefined) p.points = points;
    return this;
  }

  /** Plenty of everything, but not so much that the storehouse matters before the turn ends. */
  rich(seat = 0) { return this.give(seat, { goods: [9, 9, 9, 9], ducats: 0, influence: 10 }); }

  space(kind, id) {
    const found = this.cfg[kind].find((one) => one.id === id);
    assert.ok(found, `no space ${id}`);
    return found.index;
  }

  plinth(id, owner = 0) { this.s.plinthOwner[this.space('plinths', id)] = owner; return this; }

  statue(id, owner = 0) { this.plinth(id, owner); this.s.statue[this.space('plinths', id)] = 1; return this; }

  stage(id, owner) { this.s.stageOwner[this.space('stages', id)] = owner; return this; }

  feature(id, tile, owner) {
    const i = this.space('features', id);
    this.s.featureTile[i] = tile;
    this.s.featureOwner[i] = owner;
    return this;
  }

  clearFeatures() { this.s.featureTile.fill(null); this.s.featureOwner.fill(null); return this; }

  /** Puts cards already in the slots of these sides. */
  played(seat, sides) {
    const p = this.p(seat);
    for (const side of sides) {
      const card = p.hand.shift();
      p.slots[side] = { card, as: card, up: false };
    }
    return this;
  }

  admirer(seat, ...ids) { this.p(seat).admirers.push(...ids); return this; }

  tool(seat, ...ids) {
    this.p(seat).tools.push(...ids);
    this.s.toolsUp = this.s.toolsUp.filter((id) => !ids.includes(id));
    this.s.toolPile = this.s.toolPile.filter((id) => !ids.includes(id));
    return this;
  }
}

const sum = (list) => list.reduce((a, b) => a + b, 0);
const total = (player) => sum(player.goods) + player.ducats;

// ============================================================ 1 to 4: set-up

test('1.1 the game is for 2 to 4 players', () => {
  for (const players of [1, 5]) assert.throws(() => createGame({ players, seed: 1 }));
  for (const players of [2, 3, 4]) assert.equal(createGame({ players, seed: 1 }).players.length, players);
});

test('2.1, 2.3 the pieces in the box and for each player', () => {
  for (const players of [2, 3, 4]) {
    const { s, cfg } = new Table(players);
    const tiles = s.tilePiles.flat().length + s.display.flat().filter(Boolean).length + s.featureTile.filter(Boolean).length;
    assert.equal(tiles, 32);
    assert.equal(s.admirerPiles.flat().length + s.admirerUp.filter(Boolean).length, 24);
    assert.equal(s.toolPile.length + s.toolsUp.length, 10);
    assert.equal(sum(cfg.plants.map((plant) => plant.copies)), 44);
    assert.equal(s.plantPile.length + s.nursery.length, 44);
    for (const p of s.players) {
      assert.equal(p.hand.length, 6);
      assert.deepEqual([...p.hand].sort(), [...CARDS].sort()); // 7.1: the same six
      assert.equal(p.plinths, 8);
      assert.equal(p.statues, 6);
      assert.equal(sum(p.peacocks), 8);
      assert.equal(sum(p.pennants), 9);
    }
  }
});

test('3.3 to 3.5 spaces on each side: 36 plinths, 20 features, 24 landing stages, with their numbers', () => {
  const { cfg } = new Table(4);
  assert.equal(cfg.plinths.length, 36);
  assert.equal(cfg.features.length, 20);
  assert.equal(cfg.stages.length, 24);
  for (let side = 0; side < 4; side += 1) {
    const plinths = cfg.plinths.filter((one) => one.side === side);
    assert.deepEqual([0, 1, 2].map((t) => plinths.filter((one) => one.terrace === t).length), [4, 3, 2]);
    for (const one of plinths) assert.equal(one.value, [3, 2, 1][one.terrace], one.id);
    assert.equal(sum(plinths.map((one) => one.value)), 20);
    assert.deepEqual([0, 1, 2].map((t) => cfg.features.filter((one) => one.side === side && one.terrace === t).length), [3, 1, 1]);
    const stages = cfg.stages.filter((one) => one.side === side).sort((a, b) => a.number - b.number);
    assert.deepEqual(stages.map((one) => one.number), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(stages.map((one) => one.terrace), [0, 0, 0, 1, 1, 2]);
    assert.deepEqual(stages.map((one) => one.points), [1, 1, 1, 3, 3, 5]); // 7.7
  }
});

test('3.6 the view of a side is the total of the numbers on its empty plinth spaces', () => {
  const t = new Table(4);
  assert.equal(viewOf(t.s, SIDE.AVI), 20);
  t.plinth('GS-AVI-L1', 0).statue('GS-AVI-M1', 1).plinth('GS-AVI-U2', -1);
  assert.equal(viewOf(t.s, SIDE.AVI), 20 - 3 - 2 - 1);
  assert.equal(viewOf(t.s, SIDE.ORA), 20);
});

test('4.1 to 4.3 and 4.10 boats empty, the Count\'s plinths, views, tokens and the Sundial', () => {
  const expected = {
    2: { count: ['L1', 'M1'], view: 15, open: 28, tokens: 1 },
    3: { count: ['M1'], view: 18, open: 32, tokens: 2 },
    4: { count: [], view: 20, open: 36, tokens: 3 },
  };
  for (const players of [2, 3, 4]) {
    const { s, cfg } = new Table(players);
    const want = expected[players];
    assert.deepEqual(s.boats, [0, 0, 0, 0]);
    const owned = cfg.plinths.filter((one) => s.plinthOwner[one.index] !== null);
    assert.ok(owned.every((one) => s.plinthOwner[one.index] === -1 && !s.statue[one.index]));
    assert.deepEqual(owned.map((one) => one.id).sort(), ['ORA', 'AVI', 'SCU', 'HAR'].flatMap((side) => want.count.map((c) => `GS-${side}-${c}`)).sort());
    for (let side = 0; side < 4; side += 1) assert.equal(viewOf(s, side), want.view);
    assert.equal(s.plinthOwner.filter((owner) => owner === null).length, want.open);
    assert.deepEqual(s.tokens.map((step) => step.length), [want.tokens, want.tokens, want.tokens]);
    assert.equal(s.sundial.done, 0);
    assert.equal(s.sundial.fete, 0);
  }
});

test('4.4 the Count\'s features are Lower tiles on Lower spaces 1 (and 2 with two players)', () => {
  for (const players of [2, 3, 4]) {
    const { s, cfg } = new Table(players);
    const placed = cfg.features.filter((one) => s.featureTile[one.index]);
    const numbers = players === 2 ? ['L1', 'L2'] : ['L1'];
    assert.deepEqual(placed.map((one) => one.id).sort(), ['ORA', 'AVI', 'SCU', 'HAR'].flatMap((side) => numbers.map((n) => `FS-${side}-${n}`)).sort());
    for (const one of placed) {
      assert.equal(s.featureOwner[one.index], -1);
      assert.equal(cfg.tiles[s.featureTile[one.index]].terrace, 0);
    }
  }
});

test('3.8, 4.5 to 4.9, 11.6 the display, admirer piles, garden tools, tokens and Nursery', () => {
  for (const seed of [1, 2, 3]) {
    const { s, cfg } = new Table(3, { seed });
    assert.deepEqual(s.display.map((row) => row.length), [3, 2, 2]);
    s.display.forEach((row, terrace) => row.forEach((id) => assert.equal(cfg.tiles[id].terrace, terrace)));
    for (let side = 0; side < 4; side += 1) {
      for (let terrace = 0; terrace < 3; terrace += 1) {
        const i = side * 3 + terrace;
        assert.equal(s.admirerPiles[i].length + 1, [3, 2, 1][terrace]);
        for (const id of [s.admirerUp[i], ...s.admirerPiles[i]]) {
          assert.equal(cfg.admirers[id].side, side);
          assert.equal(cfg.admirers[id].terrace, terrace);
        }
      }
    }
    assert.equal(s.toolsUp.length, 4);
    assert.equal(s.nursery.length, 5);
    assert.ok(s.nursery.every(Boolean));
    assert.deepEqual(cfg.nurseryPrices, [4, 3, 2, 1, 0]);
  }
});

test('4.11, 4.12 a random first player, clockwise turns, starting pieces and Influence', () => {
  const seen = new Set();
  for (let seed = 0; seed < 60; seed += 1) seen.add(createGame({ players: 4, seed }).turn.seat);
  assert.equal(seen.size, 4);
  const t = new Table(4, { first: 2 });
  assert.equal(t.s.turn.seat, 2);
  for (let i = 0; i < 4; i += 1) assert.equal(t.p((2 + i) % 4).influence, 4 + i);
  for (const p of t.s.players) {
    assert.deepEqual(p.goods, [1, 1, 1, 1]);
    assert.equal(p.ducats, 0);
    assert.equal(p.guest, 0);
    assert.equal(p.points, 0);
    assert.equal(p.favour, 0);
    assert.deepEqual(p.peacocks, [2, 2, 2, 2]);
    assert.deepEqual(p.pennants, Array(9).fill(1));
  }
  const order = [];
  for (let i = 0; i < 6; i += 1) {
    order.push(t.s.turn.seat);
    t.do(i < 4 ? 'play:gather:0:down' : 'play:lay:1:down').endTurn(); // one Gather card each
  }
  assert.deepEqual(order, [2, 3, 0, 1, 2, 3]);
});

test('3.1, 3.2, 7.1, 7.8, 11.4, 11.7 names: sides and towns, cards, features, admirers and garden tools', () => {
  const { cfg } = new Table(4);
  assert.deepEqual(cfg.sides.map((s) => [s.name, s.town, s.gives, s.charges]), [
    ['Orangery', 'Arona', GRAIN, SOIL], ['Aviary', 'Pallanza', MARBLE, GRAIN],
    ['Sculptors\' Yard', 'Locarno', TIMBER, MARBLE], ['Harbour', 'Stresa', SOIL, TIMBER]]);
  assert.deepEqual(CARDS.map((card) => cfg.jobs[card].name), ['Gather', 'Lay', 'Raise', 'Feature', 'Peacock', 'Landing']);
  const features = ['Potting shed', 'Shell grotto', 'Dovecote', 'Pergola', 'Arbour', 'Fountain', 'Flower bed'];
  const copies = [[3, 1, 1], [3, 1, 1], [3, 1, 1], [3, 1, 1], [2, 1, 1], [2, 1, 1], [2, 1, 1]];
  assert.deepEqual(features.map((name) => [0, 1, 2].map((t) => Object.values(cfg.tiles).find((x) => x.name === name && x.terrace === t).copies)), copies);
  const admirers = {
    ORA: ['Florist', 'Water Carrier', 'Herbalist', 'Marchesa', 'Baron', 'French Ambassador'],
    AVI: ['Bird Keeper', 'Feather Seller', 'Portrait Painter', 'Duchess', 'Viscount', 'Spanish Ambassador'],
    SCU: ['Stonecutter', 'Carter', 'Sketching Student', 'Dowager', 'Cavalier', 'Austrian Ambassador'],
    HAR: ['Ferryman', 'Net Mender', 'Innkeeper', 'Marquis', 'Baroness', 'Venetian Ambassador'],
  };
  for (const [side, names] of Object.entries(admirers)) {
    names.forEach((name, i) => {
      const id = `AD-${side}-${['N1', 'N2', 'N3', 'B1', 'B2', 'A1'][i]}`;
      assert.equal(cfg.admirers[id].name, `The ${name}`, id);
      assert.equal(cfg.admirers[id].terrace, [0, 0, 0, 1, 1, 2][i], id);
    });
  }
  assert.deepEqual(Object.values(cfg.tools).map((tool) => tool.name).sort(),
    ['Boat hook', 'Crane', 'Hourglass', 'Invitation', 'Lantern', 'Ledger', 'Seed box', 'Shears', 'Watering can', 'Wheelbarrow']);
});

// ============================================================= 5: your turn

test('5.1, 5.3 no Rest with 0 or 1 cards, a choice with 2 or 3, a Rest only with 4', () => {
  for (const [cards, canRest, canPlay] of [[0, false, true], [1, false, true], [2, true, true], [3, true, true], [4, true, false]]) {
    const t = new Table(4).played(0, [0, 1, 2, 3].slice(0, cards));
    assert.equal(t.has('rest'), canRest, `rest with ${cards}`);
    assert.equal(t.starting('play:').length > 0, canPlay, `play with ${cards}`);
    if (cards < 2) assert.ok(whyNot(t.s, 'rest').text);
  }
});

test('5.2 a cycle runs from one Rest to the next: the count starts again', () => {
  const t = new Table(2).played(0, [0, 1]).do('rest').endTurn();
  assert.deepEqual(t.p(0).slots, [null, null, null, null]);
  assert.equal(t.p(0).hand.length, 6);
  t.do('play:gather:0:down').endTurn();
  assert.ok(!t.has('rest'));
});

test('5.4 a Rest is a whole turn: no card after it', () => {
  const t = new Table(3).played(0, [0, 1]).give(0, { influence: 16 });
  t.do('rest');
  assert.ok(!t.has('second'));
  t.endTurn();
  assert.equal(t.s.turn.seat, 1);
  assert.equal(t.events('cardPlayed').length, 0);
});

// ========================================================= 6: playing a card

test('6.1 step 1 the slot must be empty', () => {
  const t = new Table(4).played(0, [SIDE.AVI]);
  assert.ok(!t.starting('play:').some((id) => id.split(':')[2] === String(SIDE.AVI)));
  assert.equal(whyNot(t.s, 'play:lay:1:down').code, 'side');
  assert.ok(t.has('play:lay:0:down'));
});

test('6.1 step 1 (C3) face up only if you can pay for the job and do it', () => {
  const t = new Table(4).give(0, { goods: [0, 0, 0, 0], influence: 0 });
  for (const card of ['lay', 'raise', 'feature', 'peacock', 'landing']) {
    for (let side = 0; side < 4; side += 1) assert.ok(!t.has(`play:${card}:${side}:up`), `${card} ${side}`);
    assert.ok(t.has(`play:${card}:0:down`));
  }
  for (let side = 0; side < 4; side += 1) assert.ok(t.has(`play:gather:${side}:up`));
});

test('6.1 step 1 (C3) a Raise needs your own bare plinth on the side', () => {
  const t = new Table(4).rich().plinth('GS-AVI-L1', 0).plinth('GS-ORA-L1', 1).statue('GS-HAR-L1', 0);
  assert.ok(t.has('play:raise:1:up'));
  assert.ok(!t.has('play:raise:0:up'), 'a rival\'s plinth');
  assert.ok(!t.has('play:raise:3:up'), 'a plinth with a statue');
  assert.ok(!t.has('play:raise:2:up'), 'no plinth');
});

test('6.1 step 2 help: 1 of the side\'s good for each bare plinth of yours there, at most 2', () => {
  for (let side = 0; side < 4; side += 1) {
    const code = ['ORA', 'AVI', 'SCU', 'HAR'][side];
    for (const [bare, help] of [[0, 0], [1, 1], [2, 2], [3, 2]]) {
      const t = new Table(4).give(0, { goods: [0, 0, 0, 0] });
      for (let i = 1; i <= bare; i += 1) t.plinth(`GS-${code}-L${i}`, 0);
      t.statue(`GS-${code}-M1`, 0).plinth(`GS-${code}-M2`, 1).plinth(`GS-${code}-M3`, -1); // none of these helps
      t.do(`play:lay:${side}:down`);
      const want = [0, 0, 0, 0];
      want[GIVES[side]] = help;
      assert.deepEqual(t.p(0).goods, want, `${code} with ${bare} bare plinths`);
    }
  }
});

test('4.3 the Count\'s plinths help nobody', () => {
  const t = new Table(2).give(0, { goods: [0, 0, 0, 0] });
  t.do('play:lay:0:down');
  assert.deepEqual(t.p(0).goods, [0, 0, 0, 0]);
});

test('6.1 step 2, 6.8 home side: 2 Influence for a face-up card only, on its own side only', () => {
  for (const card of CARDS) {
    for (let side = 0; side < 4; side += 1) {
      for (const up of [true, false]) {
        const t = new Table(4).give(0, { goods: [9, 9, 9, 9], influence: 0 });
        for (const code of ['ORA', 'AVI', 'SCU', 'HAR']) t.plinth(`GS-${code}-L4`, 0);
        t.do(`play:${card}:${side}:${up ? 'up' : 'down'}`);
        const home = sum(t.events('influence', { source: 'home' }).map((e) => e.amount));
        assert.equal(home, up && HOME[card] === side ? 2 : 0, `${card} side ${side} ${up ? 'up' : 'down'}`);
      }
    }
  }
});

test('6.1 step 2 the help good and the home Influence can be spent on the same card', () => {
  // Laying at the Aviary costs 1 grain and 1 marble; the marble comes as help.
  const a = new Table(4).give(0, { goods: [0, 0, 1, 0], influence: 0 }).plinth('GS-AVI-L1', 0);
  a.do('play:lay:1:up');
  assert.equal(a.events('plinthLaid').length, 1);
  assert.deepEqual(a.p(0).goods, [0, 0, 0, 0]);
  // A Middle plinth with no statue needs 3 extra Influence: 1 held plus 2 for the home side.
  const b = new Table(4).give(0, { goods: [0, 3, 0, 0], influence: 1 });
  b.do('play:lay:2:up', 'build:lay:GS-SCU-M1');
  assert.equal(b.p(0).influence, 0);
  assert.equal(b.events('plinthLaid', { terrace: 1 }).length, 1);
});

test('6.1 step 5 a second card costs 5 Influence, once a turn, on another empty side', () => {
  const t = new Table(4).give(0, { influence: 16 });
  t.do('play:gather:0:down', 'done');
  assert.ok(t.has('second'));
  const before = t.p(0).influence;
  t.do('second');
  assert.equal(t.p(0).influence, before - 5);
  assert.ok(!t.has('rest'));
  assert.ok(!t.starting('play:').some((id) => id.split(':')[2] === '0'));
  t.do('play:lay:1:down');
  t.do('done');
  assert.equal(t.s.turn.seat, 1, 'no third card: the turn is over');
  assert.equal(t.events('cardPlayed').length, 2);
});

test('6.1 step 5 no second card with 4 Influence, or after 4 cards in the cycle', () => {
  const poor = new Table(4).give(0, { influence: 1, goods: [0, 0, 0, 0] });
  poor.do('play:gather:0:down', 'done'); // 1 + 3 = 4 Influence
  assert.equal(poor.p(0).influence, 4);
  assert.equal(poor.s.turn.seat, 1);
  const full = new Table(4).played(0, [1, 2, 3]).give(0, { influence: 16 });
  full.do('play:feature:0:down', 'done');
  assert.equal(full.s.turn.seat, 1);
  assert.equal(full.events('spent', { purpose: 'second' }).length, 0);
});

test('6.1 step 5 (C6) the second card may spend what a boat has just paid', () => {
  // 3 players, boat of 4. Pallanza holds 3 marble. A Lay at the Aviary adds the fourth.
  const t = new Table(3).give(0, { goods: [0, 2, 1, 0], influence: 5 }).stage('LS-AVI-1', 0).plinth('GS-SCU-L1', 0);
  t.s.boats[SIDE.AVI] = 3;
  t.do('play:lay:1:up', 'build:lay:GS-AVI-L1');
  assert.equal(t.events('boatSailed').length, 1);
  assert.deepEqual(t.p(0).goods, [0, 3, 0, 0]); // 1 left, plus 1 for the stage and 1 extra
  t.do('second', 'play:raise:2:up'); // raising at the Yard costs 2 marble
  assert.equal(t.events('statueRaised').length, 1);
});

test('6.2, 11.7 a garden tool may be used before the card and after it', () => {
  const t = new Table(4).tool(0, 'GT-SHEARS', 'GT-WATERING-CAN').give(0, { influence: 16 });
  t.do('tool:GT-SHEARS');
  assert.equal(t.p(0).points, 3);
  t.do('play:gather:0:down', 'done');
  assert.ok(t.has('tool:GT-WATERING-CAN'));
  assert.ok(!t.has('tool:GT-SHEARS'), 'once a turn');
});

test('6.3, 8.5 at the end of the turn all over 8 discard, clockwise from the turn player; boat payments count; discards load nothing', () => {
  const t = new Table(4, { first: 1 }).give(1, { goods: [5, 1, 3, 1], influence: 0 }).give(2, { goods: [2, 2, 2, 2] }).give(3, { goods: [2, 2, 2, 2] });
  t.stage('LS-AVI-2', 2).stage('LS-AVI-1', 3);
  t.s.boats[SIDE.AVI] = 4;
  t.do('play:lay:1:up', 'build:lay:GS-AVI-L1'); // Loretta spends 1 grain and 1 marble: the boat sails
  assert.equal(t.events('boatSailed').length, 1);
  assert.equal(total(t.p(2)), 10); // 1 for the stage and 1 extra as the farthest
  assert.equal(total(t.p(3)), 9);
  assert.equal(total(t.p(1)), 8);
  const boats = t.s.boats.slice();
  assert.equal(seatToAct(t.s), 2);
  t.do('discard:0', 'discard:0');
  assert.equal(seatToAct(t.s), 3);
  t.do('discard:1');
  assert.equal(total(t.p(2)), 8);
  assert.equal(total(t.p(3)), 8);
  assert.equal(t.s.turn.seat, 2);
  assert.deepEqual(t.s.boats, boats); // 8.5
});

test('6.3 the turn player discards before the others', () => {
  const t = new Table(4).give(0, { goods: [9, 0, 0, 0], influence: 0 }).give(1, { goods: [9, 0, 0, 0] });
  t.do('play:gather:0:down', 'done');
  assert.equal(seatToAct(t.s), 0);
  if (t.has('end')) t.do('end'); // a swap is offered before the turn ends
  t.do('discard:0');
  assert.equal(seatToAct(t.s), 1);
});

test('6.3 (C7) a boat filled by a tool after the boats step sails at the end of the turn', () => {
  const t = new Table(4).tool(0, 'GT-LEDGER').give(0, { goods: [0, 0, 2, 0], influence: 0 }).stage('LS-ORA-1', 1);
  t.s.boats[SIDE.ORA] = 4; // grain
  t.do('play:gather:1:down', 'done', 'tool:GT-LEDGER', 'give:0,0,1,0,0');
  assert.equal(t.events('boatSailed').length, 0);
  t.endTurn();
  assert.equal(t.events('boatSailed', { side: SIDE.ORA }).length, 1);
  const sailed = t.log.findIndex((e) => e.type === 'boatSailed');
  assert.ok(sailed < t.log.findIndex((e) => e.type === 'turnEnded'));
});

test('6.4, 6.5, 7.3 to 7.7 every price: side\'s good plus the card\'s good once, twice or three times', () => {
  const where = { lay: (c, t) => `GS-${c}-${['L1', 'M1', 'U1'][t]}`, feature: (c, t) => `FS-${c}-${['L2', 'M1', 'U1'][t]}`, landing: (c, t) => `LS-${c}-${[1, 4, 6][t]}` };
  for (const job of ['lay', 'raise', 'feature', 'peacock', 'landing']) {
    for (let side = 0; side < 4; side += 1) {
      const code = ['ORA', 'AVI', 'SCU', 'HAR'][side];
      for (let terrace = 0; terrace < 3; terrace += 1) {
        const other = ['ORA', 'AVI', 'SCU', 'HAR'][(side + 2) % 4];
        const t = new Table(4).rich().statue(`GS-${other}-M3`, 0); // highest statue Middle: nothing is skipped
        const plinth = `GS-${code}-${['L1', 'M1', 'U1'][terrace]}`;
        if (job === 'raise') t.plinth(plinth, 0);
        t.do(`play:${job}:${side}:up`);
        let id;
        if (job === 'raise') id = `build:raise:${plinth}`;
        else if (job === 'peacock') id = `build:peacock:${t.s.admirerUp[side * 3 + terrace]}`;
        else if (job === 'feature') id = `build:feature:${t.s.display[terrace][0]}:${where.feature(code, terrace)}`;
        else id = `build:${job}:${where[job](code, terrace)}`;
        t.do(id);
        const [paid] = t.events('spent', { purpose: job });
        assert.ok(paid, `${job} ${code} ${terrace} was not paid`);
        assert.deepEqual(paid.goods, priceOf(CARD_GOOD[job], side, terrace), `${job} ${code} terrace ${terrace}`);
        assert.equal(paid.influence, 0);
      }
    }
  }
});

test('6.5 a Landing at the Harbour on the Upper Terrace costs 4 timber; a Lay there on the Middle 1 timber and 2 marble', () => {
  assert.deepEqual(priceOf(TIMBER, SIDE.HAR, 2), [0, 0, 0, 4]);
  assert.deepEqual(priceOf(MARBLE, SIDE.HAR, 1), [0, 2, 0, 1]);
  const t = new Table(4).give(0, { goods: [0, 0, 0, 3], influence: 16 });
  assert.ok(t.has('play:landing:3:up'));
  t.do('play:landing:3:up');
  assert.ok(!t.has('build:landing:LS-HAR-6'), '3 timber do not pay 4');
  assert.ok(t.has('build:landing:LS-HAR-4'));
});

test('6.6, 6.7 extra Influence for terraces skipped: every job', () => {
  // [terrace of highest statue, extra Influence for Lower, Middle, Upper]
  const table = [[null, [0, 3, 6]], [0, [0, 0, 3]], [1, [0, 0, 0]], [2, [0, 0, 0]]];
  for (const [highest, extra] of table) {
    for (const job of ['lay', 'raise', 'feature', 'peacock', 'landing']) {
      for (let terrace = 0; terrace < 3; terrace += 1) {
        const t = new Table(4).rich().give(0, { influence: 16 });
        if (highest !== null) t.statue(`GS-ORA-${['L4', 'M3', 'U2'][highest]}`, 0);
        const side = SIDE.AVI;
        if (job === 'raise') t.plinth(`GS-AVI-${['L1', 'M1', 'U1'][terrace]}`, 0);
        t.do(`play:${job}:${side}:up`);
        const id = job === 'raise' ? `build:raise:GS-AVI-${['L1', 'M1', 'U1'][terrace]}`
          : job === 'lay' ? `build:lay:GS-AVI-${['L1', 'M1', 'U1'][terrace]}`
            : job === 'feature' ? `build:feature:${t.s.display[terrace][0]}:FS-AVI-${['L2', 'M1', 'U1'][terrace]}`
              : job === 'peacock' ? `build:peacock:${t.s.admirerUp[side * 3 + terrace]}`
                : `build:landing:LS-AVI-${[2, 5, 6][terrace]}`;
        t.do(id);
        const [paid] = t.events('spent', { purpose: job });
        assert.equal(paid.influence, extra[terrace], `${job} on terrace ${terrace}, highest statue ${highest}`);
      }
    }
  }
});

test('6.6, 11.15 you can\'t build a terrace whose extra Influence you don\'t have', () => {
  const t = new Table(4).rich().give(0, { influence: 2 });
  t.do('play:lay:0:up'); // only the Lower Terrace is left, so the plinth goes there at once
  assert.deepEqual(t.events('plinthLaid').map((e) => e.terrace), [0]);
  assert.equal(t.p(0).influence, 2);
});

test('6.9 an Audience: 3 Influence, then a plant and a gift once each, in either order', () => {
  for (const order of [['gift', 'plant'], ['plant', 'gift']]) {
    const t = new Table(4).give(0, { goods: [3, 3, 0, 0], influence: 2 });
    t.do('play:feature:2:down');
    assert.equal(t.p(0).influence, 5);
    for (const what of order) {
      if (what === 'plant') t.do('plant:4');
      else t.do('gift', 'give:3,0,0,0,0');
      assert.equal(t.starting(what === 'plant' ? 'plant:' : 'gift').length, 0, `${what} only once`);
    }
    assert.equal(t.p(0).favour, 1);
    assert.equal(sum(t.p(0).plants), 1);
  }
  const t = new Table(4).give(0, { goods: [1, 1, 0, 0] });
  t.do('play:gather:0:down'); // a Gather card can be an Audience too, and takes no goods
  assert.deepEqual(t.p(0).goods, [1, 1, 0, 0]);
  assert.ok(!t.has('gift'), 'fewer than 3 goods');
});

test('6.10, 8.4 help at an Audience, and the gift loads boats', () => {
  const t = new Table(4).give(0, { goods: [1, 1, 0, 0] }).plinth('GS-SCU-L1', 0);
  t.do('play:peacock:2:down');
  assert.deepEqual(t.p(0).goods, [1, 1, 0, 1]); // timber from the Yard
  t.do('gift', 'give:1,1,0,1,0');
  assert.deepEqual(t.s.boats, [0, 1, 1, 1]); // grain, marble, timber, soil by side
});

// ============================================================ 7: the six cards

test('2.2, 7.2 Gather takes 3 of the good the side gives, pays nothing, and goods never run out', () => {
  const plenty = new Table(4);
  for (let seat = 0; seat < 4; seat += 1) plenty.give(seat, { goods: [30, 30, 30, 30] });
  plenty.do('play:gather:3:up');
  assert.equal(plenty.p(0).goods[SOIL], 33);

  for (let side = 0; side < 4; side += 1) {
    const t = new Table(4).give(0, { goods: [0, 0, 0, 0] });
    t.do(`play:gather:${side}:up`);
    const want = [0, 0, 0, 0];
    want[GIVES[side]] = 3;
    assert.deepEqual(t.p(0).goods, want);
    assert.equal(t.events('spent').length, 0);
  }
});

test('7.3 a plinth scores the number on its space and lowers the view by the same', () => {
  for (const [id, value] of [['GS-ORA-L2', 3], ['GS-ORA-M2', 2], ['GS-ORA-U1', 1]]) {
    const t = new Table(4).rich().give(0, { influence: 16 });
    t.do('play:lay:0:up', `build:lay:${id}`);
    assert.equal(t.p(0).points, value);
    assert.equal(viewOf(t.s, SIDE.ORA), 20 - value);
    assert.equal(t.p(0).plinths, 7);
    assert.equal(t.s.plinthOwner[t.space('plinths', id)], 0);
  }
});

test('7.4 a statue: the view does not change, favour 0, 2 or 4 by terrace, and the plinth gives no more help', () => {
  for (const [id, favour] of [['GS-ORA-L2', 0], ['GS-ORA-M2', 2], ['GS-ORA-U1', 4]]) {
    const t = new Table(4).rich().give(0, { influence: 16 }).plinth(id, 0);
    t.s.tokens = [[], [], []];
    const view = viewOf(t.s, SIDE.ORA);
    t.do('play:raise:0:up', `build:raise:${id}`);
    assert.equal(t.p(0).favour, favour);
    assert.equal(viewOf(t.s, SIDE.ORA), view);
    assert.equal(t.p(0).statues, 5);
    t.endTurn();
    t.s.stack = [{ k: 'turn', seat: 0 }];
    t.s.turn.seat = 0;
    t.p(0).slots = [null, null, null, null];
    t.p(0).hand = [...CARDS];
    const goods = t.p(0).goods.slice();
    t.do('play:gather:0:down');
    assert.deepEqual(t.p(0).goods, goods);
  }
});

test('7.5 a feature: a tile of the space\'s terrace, a pennant, the reward at once and a refill', () => {
  const t = new Table(4).rich().statue('GS-AVI-M1', 0);
  t.s.display = [['GF-FOUNTAIN-L', 'GF-ARBOUR-L', 'GF-POTTING-SHED-L'], ['GF-FOUNTAIN-M', 'GF-ARBOUR-M'], ['GF-FOUNTAIN-U', 'GF-ARBOUR-U']];
  t.s.tilePiles[0] = ['GF-DOVECOTE-L'];
  t.do('play:feature:0:up');
  for (const id of t.starting('build:feature:')) {
    const [, , tile, space] = id.split(':');
    assert.equal(tile.at(-1), space.split('-').at(-1)[0], `${tile} on ${space}`);
  }
  t.do('build:feature:GF-FOUNTAIN-L:FS-ORA-L2');
  assert.equal(t.p(0).points, 1);
  t.do('pennant:4');
  assert.equal(sum(t.p(0).pennants), 8);
  assert.equal(t.s.featureOwner[t.space('features', 'FS-ORA-L2')], 0);
  assert.equal(t.s.display[0].filter((x) => x === 'GF-DOVECOTE-L').length, 1);
  assert.equal(t.s.tilePiles[0].length, 0);
});

test('7.5 (C8) an empty pile leaves a gap in the display', () => {
  const t = new Table(4).rich();
  t.s.display[0] = ['GF-FOUNTAIN-L', 'GF-FOUNTAIN-L', 'GF-FOUNTAIN-L'];
  t.s.tilePiles[0] = [];
  t.do('play:feature:0:up', 'build:feature:GF-FOUNTAIN-L:FS-ORA-L2');
  assert.equal(t.s.display[0].filter(Boolean).length, 2);
  assert.equal(t.s.display[0].length, 3);
});

test('7.6 a peacock leaves the side\'s column, the admirer comes to you and the next card turns up', () => {
  const t = new Table(4).rich();
  const card = t.s.admirerUp[SIDE.HAR * 3];
  const next = t.s.admirerPiles[SIDE.HAR * 3].at(-1);
  t.do('play:peacock:3:up', `build:peacock:${card}`);
  assert.deepEqual(t.p(0).admirers, [card]);
  assert.deepEqual(t.p(0).peacocks, [2, 2, 2, 1]);
  assert.equal(t.s.admirerUp[SIDE.HAR * 3], next);
});

test('7.6, 10.4 no face-up Peacock with an empty column: at most two on each side', () => {
  const t = new Table(4).rich();
  t.p(0).peacocks[SIDE.ORA] = 0;
  assert.ok(!t.has('play:peacock:0:up'));
  assert.ok(t.has('play:peacock:1:up'));
  assert.ok(t.has('play:peacock:0:down'));
});

test('7.6 (C9) an empty admirer pile offers nothing, and you can\'t release a peacock without an admirer', () => {
  const t = new Table(4).rich().give(0, { influence: 16 });
  t.s.admirerUp[0] = null;
  t.s.admirerPiles[0] = [];
  t.do('play:peacock:0:up');
  assert.equal(t.starting('build:peacock:').length + (t.events('peacockReleased').length), 2);
  const u = new Table(4).rich().give(0, { influence: 16 });
  for (let i = 0; i < 3; i += 1) { u.s.admirerUp[i] = null; u.s.admirerPiles[i] = []; }
  assert.ok(!u.has('play:peacock:0:up'));
});

test('2.4 the limits are real: with no plinth, statue or pennant you can\'t build it', () => {
  const t = new Table(4).rich().plinth('GS-ORA-L1', 0);
  t.p(0).plinths = 0;
  t.p(0).statues = 0;
  t.p(0).pennants.fill(0);
  for (let side = 0; side < 4; side += 1) {
    for (const card of ['lay', 'raise', 'feature', 'landing']) assert.ok(!t.has(`play:${card}:${side}:up`), `${card} ${side}`);
  }
});

test('7.7 any empty stage your terrace allows, in any order; a pennant; 1, 3 or 5 points', () => {
  for (const [number, points] of [[1, 1], [2, 1], [3, 1], [4, 3], [5, 3], [6, 5]]) {
    const t = new Table(4).rich().give(0, { influence: 16 });
    t.do('play:landing:1:up', `build:landing:LS-AVI-${number}`);
    assert.equal(t.p(0).points, points, `stage ${number}`);
    t.do('pennant:0');
    assert.equal(sum(t.p(0).pennants), 8);
    assert.equal(t.s.stageOwner[t.space('stages', `LS-AVI-${number}`)], 0);
  }
  const t = new Table(4).rich().stage('LS-AVI-1', 1);
  t.do('play:landing:1:up');
  assert.ok(!t.has('build:landing:LS-AVI-1'), 'taken');
});

test('7.8 every feature tile gives its printed reward', () => {
  const tiles = [
    ...[['POTTING-SHED', SOIL], ['SHELL-GROTTO', MARBLE], ['DOVECOTE', GRAIN], ['PERGOLA', TIMBER]]
      .flatMap(([name, good]) => ['L', 'M', 'U'].map((t, i) => ({ tile: `GF-${name}-${t}`, good, amount: i + 1 }))),
    ...['L', 'M', 'U'].map((t, i) => ({ tile: `GF-ARBOUR-${t}`, influence: i + 2 })),
    ...['L', 'M', 'U'].map((t, i) => ({ tile: `GF-FOUNTAIN-${t}`, points: i + 1 })),
    { tile: 'GF-FLOWER-BED-L', discount: 0 }, { tile: 'GF-FLOWER-BED-M', discount: 2 }, { tile: 'GF-FLOWER-BED-U', free: true },
  ];
  for (const one of tiles) {
    const terrace = ['L', 'M', 'U'].indexOf(one.tile.at(-1));
    const t = new Table(4).rich().statue('GS-ORA-M1', 0).give(0, { influence: 10 });
    t.s.display[terrace][0] = one.tile;
    t.do('play:feature:1:up', `build:feature:${one.tile}:FS-AVI-${['L2', 'M1', 'U1'][terrace]}`);
    if (one.good !== undefined) {
      const got = t.events('goods', { source: 'features' });
      const want = [0, 0, 0, 0];
      want[one.good] = one.amount;
      assert.deepEqual(got.map((e) => e.goods), [want], one.tile);
    } else if (one.influence) {
      assert.equal(sum(t.events('influence', { source: 'features' }).map((e) => e.amount)), one.influence, one.tile);
    } else if (one.points) {
      assert.equal(sum(t.events('points', { source: 'features' }).map((e) => e.amount)), one.points, one.tile);
    } else {
      const take = t.actions.find((a) => a.type === 'take' && a.effect.endsWith('PLANT'));
      if (take) t.do(take.id);
      const prices = [4, 3, 2, 1, 0].map((price) => (one.free ? 0 : Math.max(0, price - one.discount)));
      for (let slot = 0; slot < 5; slot += 1) assert.equal(t.actions.find((a) => a.id === `plant:${slot}`)?.price, prices[slot], `${one.tile} slot ${slot}`);
      t.do('plant:0');
      assert.equal(t.events('plantTaken')[0].price, prices[0]);
    }
  }
});

test('6.1 step 3 (C5), 10.6 several rewards from one action are taken in the order you choose', () => {
  for (const firstEffect of ['BUY_PLANT', 'PENNANT']) {
    const t = new Table(4).rich();
    t.s.display[0][0] = 'GF-FLOWER-BED-L';
    t.do('play:feature:0:up', 'build:feature:GF-FLOWER-BED-L:FS-ORA-L2');
    const takes = t.actions.filter((a) => a.type === 'take');
    assert.deepEqual(takes.map((a) => a.effect).sort(), ['BUY_PLANT', 'PENNANT']);
    t.do(takes.find((a) => a.effect === firstEffect).id);
    t.do(firstEffect === 'BUY_PLANT' ? 'plant:4' : 'pennant:4', firstEffect === 'BUY_PLANT' ? 'pennant:4' : 'plant:4');
    assert.equal(sum(t.p(0).plants), 1);
    assert.equal(sum(t.p(0).pennants), 8);
  }
});

// ================================================================ 8: goods

test('8.1, 8.4, 8.5 a ducat stands for any good when spent, and loads nothing', () => {
  const t = new Table(4).give(0, { goods: [0, 0, 0, 0], ducats: 2 });
  t.do('play:lay:0:up', 'build:lay:GS-ORA-L1');
  assert.equal(t.p(0).ducats, 0);
  assert.deepEqual(t.s.boats, [0, 0, 0, 0]);
  assert.equal(t.events('plinthLaid').length, 1);
});

test('8.2 a ducat takes a storehouse space', () => {
  const t = new Table(4).give(0, { goods: [8, 0, 0, 0], ducats: 1, influence: 0 });
  t.do('play:gather:0:down', 'done');
  if (t.has('end')) t.do('end');
  assert.deepEqual(t.starting('discard:').sort(), ['discard:0', 'discard:ducat']);
});

test('8.3, 8.5 swap any 3 goods for 1 ducat, at any time on your turn; swapped goods load nothing', () => {
  const t = new Table(4).give(0, { goods: [2, 1, 1, 1], influence: 16 });
  t.do('swap', 'give:2,1,0,0,0');
  assert.equal(t.p(0).ducats, 1);
  assert.deepEqual(t.p(0).goods, [0, 0, 1, 1]);
  assert.deepEqual(t.s.boats, [0, 0, 0, 0]);
  t.do('play:gather:0:up'); // then 3 grain
  assert.ok(t.has('swap'), 'after the card too');
});

test('8.4 every good spent goes onto the boat that carries it', () => {
  // grain to Arona (Orangery), marble to Pallanza (Aviary), timber to Locarno (Yard), soil to Stresa (Harbour)
  const carrier = [SIDE.HAR, SIDE.AVI, SIDE.ORA, SIDE.SCU];
  for (let good = 0; good < 4; good += 1) {
    const goods = [0, 0, 0, 0];
    goods[good] = 3;
    const t = new Table(4).give(0, { goods });
    t.do('play:gather:0:down', 'gift', `give:${goods.join(',')},0`);
    const want = [0, 0, 0, 0];
    want[carrier[good]] = 3;
    assert.deepEqual(t.s.boats, want);
  }
});

test('8.6 (C10) "any good" never means a ducat; ducats may be part of a gift or swap', () => {
  const t = new Table(4).tool(0, 'GT-WATERING-CAN').give(0, { influence: 16, goods: [2, 0, 0, 0], ducats: 1 });
  t.do('tool:GT-WATERING-CAN');
  assert.deepEqual(t.ids().sort(), ['good:0', 'good:1', 'good:2', 'good:3']);
  t.do('good:3', 'swap');
  assert.ok(t.has('give:2,0,0,0,1'));
  const u = new Table(4).give(0, { goods: [2, 0, 0, 0], ducats: 1 });
  u.do('play:gather:0:down', 'gift', 'give:2,0,0,0,1');
  assert.equal(u.p(0).favour, 1);
  assert.equal(u.p(0).ducats, 0);
});

// ================================================================ 9: boats

/** Player 0's Audience gift of the goods given: the cheapest way to load several boats at once. */
function gift(t, goods) {
  t.do('play:gather:0:down', 'gift', `give:${goods.join(',')},0`, 'done'); // boats sail at step 4, after the Audience
  return t;
}

test('9.1 a boat is full with 3, 4 or 5 goods by player count', () => {
  for (const players of [2, 3, 4]) {
    const size = BOAT_SIZE[players];
    for (const short of [1, 0]) {
      const t = new Table(players).give(0, { goods: [3, 0, 0, 0], influence: 0 });
      t.s.boats[SIDE.HAR] = size - 3 - short;
      if (t.s.boats[SIDE.HAR] < 0) t.s.boats[SIDE.HAR] = 0;
      const load = t.s.boats[SIDE.HAR] + 3;
      gift(t, [3, 0, 0, 0]);
      assert.equal(t.events('boatSailed').length > 0, load >= size, `${players} players, ${load} aboard`);
    }
    const exact = new Table(players);
    exact.s.boats[SIDE.ORA] = size - 1;
    exact.do('play:gather:1:down', 'done');
    assert.equal(exact.events('boatSailed').length, 0, `${size - 1} goods do not sail`);
  }
});

test('9.2 (C11) several full boats go Stresa, Pallanza, Arona, Locarno', () => {
  for (const goods of [[1, 1, 1, 0], [1, 1, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1]]) {
    const t = new Table(4).give(0, { goods: [1, 1, 1, 1] });
    t.s.boats = [4, 4, 4, 4].map((n, side) => (goods[GIVES[side]] ? 4 : 0));
    gift(t, goods);
    const order = [SIDE.HAR, SIDE.AVI, SIDE.ORA, SIDE.SCU].filter((side) => goods[GIVES[side]]);
    assert.deepEqual(t.events('boatSailed').map((e) => e.side), order);
  }
});

test('9.3 (C12) a boat sails with one full load; the rest stays aboard, and may make it sail again', () => {
  const t = new Table(4).give(0, { goods: [3, 0, 0, 0] });
  t.s.boats[SIDE.HAR] = 4;
  gift(t, [3, 0, 0, 0]);
  assert.equal(t.events('boatSailed').length, 1);
  assert.equal(t.s.boats[SIDE.HAR], 2);
  const u = new Table(2).give(0, { goods: [0, 0, 0, 4], influence: 16 }); // boat of 3
  u.s.boats[SIDE.SCU] = 2;
  u.do('play:landing:3:up', 'build:landing:LS-HAR-6', 'pennant:0'); // 4 timber
  assert.equal(u.events('boatSailed', { side: SIDE.SCU }).length, 2);
  assert.equal(u.s.boats[SIDE.SCU], 0);
});

test('9.4 unloading goes from the farthest stage, then 1 more to the farthest owner, then the supply', () => {
  const t = new Table(4).give(0, { goods: [0, 0, 0, 0] });
  for (let seat = 0; seat < 4; seat += 1) t.give(seat, { goods: [0, 0, 0, 0] });
  t.stage('LS-AVI-1', 1).stage('LS-AVI-4', 2);
  t.s.boats[SIDE.AVI] = 5;
  t.do('play:gather:0:down', 'done');
  const [sailed] = t.events('boatSailed');
  assert.deepEqual(sailed.payments.map((p) => p.seat), [2, 1, 2]);
  assert.equal(sailed.lost, 2);
  assert.equal(t.p(2).goods[MARBLE], 2);
  assert.equal(t.p(1).goods[MARBLE], 1);
});

test('9.4 more stages than goods: the nearest get nothing and there is no extra', () => {
  const t = new Table(2);
  for (let seat = 0; seat < 2; seat += 1) t.give(seat, { goods: [0, 0, 0, 0] });
  t.stage('LS-AVI-1', 0).stage('LS-AVI-2', 1).stage('LS-AVI-3', 0).stage('LS-AVI-4', 1);
  t.s.boats[SIDE.AVI] = 3;
  t.do('play:gather:0:down', 'done');
  assert.deepEqual(t.events('boatSailed')[0].payments.map((p) => p.seat), [1, 0, 1]);
  assert.equal(t.p(1).goods[MARBLE], 2);
  assert.equal(t.p(0).goods[MARBLE], 1);
});

test('9.5, 9.6 a boat with no stages still sails and loses its goods, with no choice to make', () => {
  const t = new Table(4).give(0, { goods: [0, 0, 0, 0] });
  t.s.boats[SIDE.ORA] = 5;
  t.do('play:gather:1:down', 'done');
  const [sailed] = t.events('boatSailed');
  assert.equal(sailed.lost, 5);
  assert.deepEqual(sailed.payments, []);
  assert.equal(t.s.boats[SIDE.ORA], 0);
});

// =========================================================== 10: workshop board

/** Rests player 0 with a card in `side` and in one other column that has lost no peacock. */
function restColumn(side, gone, setup = () => {}) {
  const other = (side + 1) % 4;
  const t = new Table(4).clearFeatures().give(0, { goods: [0, 0, 0, 0], influence: 2 });
  t.s.tokens = [[], [], []];
  t.played(0, [side, other]);
  t.p(0).peacocks[side] = 2 - gone;
  setup(t);
  t.do('rest');
  return t;
}

test('10.2, 11.16 what each column pays at a Rest, by the peacocks that have left', () => {
  for (let side = 0; side < 4; side += 1) {
    for (let gone = 0; gone <= 2; gone += 1) {
      const t = restColumn(side, gone);
      const plant = t.actions.find((a) => a.type === 'take' && a.effect === 'BUY_PLANT');
      if (plant) t.do(plant.id);
      let goodPrompts = 0;
      if (t.has('good:0')) { t.do('good:0'); goodPrompts += 1; }
      let plantPrice = null;
      if (t.has('plant:2')) { plantPrice = t.actions.find((a) => a.id === 'plant:2').price; }
      t.endTurn();
      const workshop = (type) => sum(t.events(type, { source: 'workshop' }).map((e) => e.amount));
      assert.equal(workshop('influence'), 2 + (gone === 2 && side === SIDE.AVI ? 3 : 0), `influence ${side}/${gone}`);
      assert.equal(sum(t.p(0).goods), gone >= 1 ? 1 : 0, `any good ${side}/${gone}`);
      assert.equal(workshop('favour'), gone === 2 && side === SIDE.SCU ? 1 : 0, `favour ${side}/${gone}`);
      assert.equal(workshop('points'), gone === 2 && side === SIDE.HAR ? 3 : 0, `points ${side}/${gone}`);
      assert.equal(plantPrice, gone === 2 && side === SIDE.ORA ? 0 : null, `plant ${side}/${gone}`); // 2 less than 2
      assert.ok(goodPrompts <= 1);
    }
  }
});

test('10.3 an emptied column: a face-up garden tool at once, and another turned up', () => {
  const t = new Table(4).rich();
  t.p(0).peacocks[SIDE.ORA] = 1;
  const tool = t.s.toolsUp[0];
  const next = t.s.toolPile.at(-1);
  t.do('play:peacock:0:up', `build:peacock:${t.s.admirerUp[0]}`);
  t.do(`takeTool:${tool}`);
  assert.deepEqual(t.p(0).tools, [tool]);
  assert.ok(t.s.toolsUp.includes(next));
  assert.equal(t.s.toolsUp.length, 4);
});

test('10.3 (C13) no garden tool left: 5 points', () => {
  const t = new Table(4).rich();
  t.p(0).peacocks[SIDE.ORA] = 1;
  t.s.toolsUp = [];
  t.s.toolPile = [];
  t.do('play:peacock:0:up', `build:peacock:${t.s.admirerUp[0]}`);
  assert.equal(t.p(0).points, 5);
  assert.deepEqual(t.p(0).tools, []);
});

/** Builds a landing stage and takes the pennant in `cell` after those in `gone` have left. */
function pennant(gone, cell, setup = () => {}) {
  const t = new Table(4).give(0, { goods: [1, 0, 0, 1], influence: 0 });
  t.s.tokens = [[], [], []];
  for (const c of gone) t.p(0).pennants[c] = 0;
  setup(t);
  t.do('play:landing:0:up', 'build:landing:LS-ORA-1', `pennant:${cell}`);
  return t;
}

test('10.5 any of the nine pennants; with none left, no feature or stage', () => {
  const t = new Table(4).rich();
  t.do('play:landing:0:up', 'build:landing:LS-ORA-1');
  assert.deepEqual(t.ids().filter((id) => id.startsWith('pennant:')).length, 9);
  const u = new Table(4).rich();
  u.p(0).pennants.fill(0);
  assert.ok(!u.has('play:landing:0:up') && !u.has('play:feature:0:up'));
});

test('10.6 row 1: 2 free rare plants', () => {
  const t = pennant([1, 2], 0);
  t.do('plant:0', 'plant:0');
  assert.equal(sum(t.p(0).plants), 2);
  assert.equal(t.p(0).influence, 0);
});

test('10.6 row 2: a free statue on any bare plinth, whatever the terrace; it gains its favour (10.7, 10.9)', () => {
  const t = pennant([4, 5], 3, (x) => x.plinth('GS-HAR-U1', 0));
  const boats = t.s.boats.slice();
  assert.ok(t.has('freeStatue:GS-HAR-U1'));
  t.do('freeStatue:GS-HAR-U1');
  assert.equal(t.p(0).favour, 4);
  assert.equal(t.s.statue[t.space('plinths', 'GS-HAR-U1')], 1);
  assert.deepEqual(t.s.boats, boats);
  assert.equal(t.events('spent', { purpose: 'raise' }).length, 0);
});

test('10.6, 10.8 row 3: a free plinth on a terrace you need pay no Influence for, on any side, and 5 Influence', () => {
  const t = pennant([7, 8], 6);
  const first = t.actions.find((a) => a.type === 'take' && a.effect === 'INFLUENCE');
  if (first) t.do(first.id);
  if (t.actions.some((a) => a.type === 'take')) t.do(t.actions.find((a) => a.type === 'take').id);
  assert.ok(t.starting('freePlinth:').every((id) => /-L\d$/.test(id)), 'no statue: Lower only');
  assert.equal(new Set(t.starting('freePlinth:').map((id) => id.split('-')[1])).size, 4);
  t.do('freePlinth:GS-AVI-L2');
  assert.equal(viewOf(t.s, SIDE.AVI), 17);
  assert.equal(t.events('points', { source: 'plinths' })[0].amount, 3);
  assert.equal(sum(t.events('influence', { source: 'pennants' }).map((e) => e.amount)), 5);
  const u = pennant([7, 8], 6, (x) => x.statue('GS-ORA-L4', 0));
  while (u.actions.some((a) => a.type === 'take')) u.do(u.actions.find((a) => a.type === 'take').id);
  const terraces = new Set(u.starting('freePlinth:').map((id) => id.split('-')[2][0]));
  assert.deepEqual([...terraces].sort(), ['L', 'M']);
});

test('10.6 columns: 5 Influence, 5 points, 2 ducats', () => {
  assert.equal(pennant([3, 6], 0).p(0).influence, 5);
  assert.equal(sum(pennant([4, 7], 1).events('points', { source: 'pennants' }).map((e) => e.amount)), 5);
  assert.equal(pennant([5, 8], 2).p(0).ducats, 2);
});

test('10.6 (C14) one pennant that empties a row and a column gives both', () => {
  const t = pennant([1, 2, 3, 6], 0);
  while (t.actions.some((a) => a.type === 'take')) t.do(t.actions.find((a) => a.type === 'take').id);
  if (t.has('plant:0')) t.do('plant:0', 'plant:0');
  assert.equal(sum(t.events('influence', { source: 'pennants' }).map((e) => e.amount)), 5);
  assert.equal(sum(t.p(0).plants), 2);
});

test('10.10 a free plinth or statue counts for admirers that work on laying and raising', () => {
  const a = pennant([4, 5], 3, (x) => x.plinth('GS-HAR-L1', 0).admirer(0, 'AD-SCU-N1'));
  a.do('freeStatue:GS-HAR-L1');
  assert.equal(sum(a.events('points', { source: 'admirers' }).map((e) => e.amount)), 2);
  const b = pennant([7, 8], 6, (x) => x.admirer(0, 'AD-SCU-B1'));
  while (b.actions.some((x) => x.type === 'take')) b.do(b.actions.find((x) => x.type === 'take').id);
  b.do('freePlinth:GS-AVI-L2');
  assert.equal(b.p(0).ducats, 1);
});

test('10.11 (C17) a free piece you can\'t use scores 5; one you decline scores nothing', () => {
  const noPlinth = pennant([4, 5], 3);
  assert.equal(noPlinth.p(0).points, 1 + 5, 'no bare plinth');
  const noStatue = pennant([4, 5], 3, (x) => { x.plinth('GS-HAR-L1', 0); x.p(0).statues = 0; });
  assert.equal(noStatue.p(0).points, 6);
  const noPiece = pennant([7, 8], 6, (x) => { x.p(0).plinths = 0; });
  while (noPiece.actions.some((a) => a.type === 'take')) noPiece.do(noPiece.actions.find((a) => a.type === 'take').id);
  assert.equal(noPiece.p(0).points, 6);
  assert.equal(noPiece.p(0).influence, 5);
  const declined = pennant([4, 5], 3, (x) => x.plinth('GS-HAR-L1', 0));
  declined.do('skip');
  assert.equal(declined.p(0).points, 1);
});

// ================================================== 11: admirers, tools, favour

/** Player 0, holding these admirers, plays `card` to `side` and builds `target`. */
function job(admirers, card, side, target, setup = () => {}) {
  const t = new Table(4).clearFeatures().give(0, { goods: [4, 4, 4, 4], influence: 4 });
  t.s.tokens = [[], [], []];
  t.admirer(0, ...admirers);
  setup(t);
  t.do(`play:${card}:${side}:up`, target);
  for (let guard = 0; t.actions.some((a) => a.type === 'take' || a.type === 'pennant'); guard += 1) {
    assert.ok(guard < 9);
    const next = t.actions.find((a) => a.type === 'take' && !String(a.effect).endsWith('PLANT'))
      ?? t.actions.find((a) => a.type === 'take') ?? t.actions.find((a) => a.type === 'pennant');
    t.do(next.id);
  }
  return t;
}
const addFountain = (admirers, setup) => job(admirers, 'feature', 1, 'build:feature:GF-FOUNTAIN-L:FS-AVI-L2',
  (t) => { t.s.display[0][0] = 'GF-FOUNTAIN-L'; setup?.(t); });
const release = (admirers, side = 2) => {
  const t = new Table(4).give(0, { goods: [4, 4, 4, 4], influence: 4 }).admirer(0, ...admirers);
  t.do(`play:peacock:${side}:up`, `build:peacock:${t.s.admirerUp[side * 3]}`);
  while (t.actions.some((a) => a.type === 'take')) t.do(t.actions.find((a) => a.type === 'take').id);
  return t;
};
const layAt = (admirers) => job(admirers, 'lay', 3, 'build:lay:GS-HAR-L1');
const raiseAt = (admirers) => job(admirers, 'raise', 3, 'build:raise:GS-HAR-L1', (t) => t.plinth('GS-HAR-L1', 0));
const stageAt = (admirers) => job(admirers, 'landing', 0, 'build:landing:LS-ORA-1');
const fromAdmirers = (t, type) => sum(t.events(type, { source: 'admirers' }).map((e) => e.amount));

test('11.3, 11.4 Orangery admirers: Florist, Water Carrier, Herbalist, Marchesa (on any side)', () => {
  assert.equal(fromAdmirers(addFountain(['AD-ORA-N1']), 'points'), 3);
  assert.equal(fromAdmirers(addFountain(['AD-ORA-N2']), 'influence'), 2);
  const herbalist = addFountain(['AD-ORA-N3']);
  assert.ok(herbalist.has('plant:4'));
  herbalist.do('plant:4');
  assert.equal(sum(herbalist.p(0).plants), 1);
  assert.equal(addFountain(['AD-ORA-B1']).p(0).ducats, 1);
});

test('11.3, 11.4 Aviary admirers: Bird Keeper, Feather Seller, Portrait Painter, Duchess', () => {
  assert.equal(fromAdmirers(release(['AD-AVI-N1']), 'points'), 3);
  assert.equal(fromAdmirers(release(['AD-AVI-N2']), 'influence'), 2);
  const painter = release(['AD-AVI-N3']);
  assert.ok(painter.has('plant:4'));
  assert.equal(release(['AD-AVI-B1']).p(0).ducats, 1);
});

test('11.4 Sculptors\' Yard admirers: Stonecutter, Carter, Sketching Student, Dowager, on a Lay and on a Raise', () => {
  for (const build of [layAt, raiseAt]) {
    assert.equal(fromAdmirers(build(['AD-SCU-N1']), 'points'), 2);
    assert.equal(fromAdmirers(build(['AD-SCU-N2']), 'influence'), 2);
    assert.ok(build(['AD-SCU-N3']).has('plant:4'));
    assert.equal(build(['AD-SCU-B1']).p(0).ducats, 1);
  }
});

test('11.4 Harbour admirers: Ferryman, Net Mender, Innkeeper, Marquis', () => {
  assert.equal(fromAdmirers(stageAt(['AD-HAR-N1']), 'points'), 3);
  assert.equal(fromAdmirers(stageAt(['AD-HAR-N2']), 'influence'), 2);
  assert.ok(stageAt(['AD-HAR-N3']).has('plant:4'));
  assert.equal(stageAt(['AD-HAR-B1']).p(0).ducats, 1);
});

test('11.4 an admirer of one job does nothing on another', () => {
  const t = addFountain(['AD-AVI-N1', 'AD-SCU-N1', 'AD-HAR-N1', 'AD-AVI-B1']);
  assert.equal(fromAdmirers(t, 'points'), 0);
  assert.equal(t.p(0).ducats, 0);
});

test('11.4 the Cavalier: your statues help like bare plinths, still at most 2 a side', () => {
  for (const [statues, bare, goods] of [[1, 0, 1], [3, 0, 2], [2, 1, 2], [0, 1, 1]]) {
    const t = new Table(4).give(0, { goods: [0, 0, 0, 0] }).admirer(0, 'AD-SCU-B2');
    for (let i = 1; i <= statues; i += 1) t.statue(`GS-ORA-L${i}`, 0);
    if (bare) t.plinth('GS-ORA-L4', 0);
    t.do('play:gather:0:down');
    assert.equal(t.p(0).goods[GRAIN], goods, `${statues} statues, ${bare} bare`);
  }
});

test('11.1 an admirer works at most once a turn, even with a second card', () => {
  const t = new Table(4).clearFeatures().give(0, { goods: [4, 4, 4, 4], influence: 16 }).admirer(0, 'AD-SCU-N1');
  t.plinth('GS-AVI-L1', 0);
  t.do('play:lay:0:up', 'build:lay:GS-ORA-L1', 'second', 'play:raise:1:up');
  assert.equal(t.events('plinthLaid').length + t.events('statueRaised').length, 2);
  assert.equal(fromAdmirers(t, 'points'), 2);
});

test('11.1 the Cavalier works for one of two cards in a turn', () => {
  const t = new Table(4).give(0, { goods: [0, 0, 0, 0], influence: 16 }).admirer(0, 'AD-SCU-B2').statue('GS-ORA-L1', 0).statue('GS-AVI-L1', 0);
  t.do('play:gather:0:down', 'done', 'second', 'play:lay:1:down');
  assert.deepEqual(t.p(0).goods, [0, 0, 1, 0]);
});

test('11.2 an admirer does not work on the card that brought it, but can on a second card', () => {
  const none = new Table(4).give(0, { goods: [4, 4, 4, 4], influence: 4 });
  none.s.admirerUp[SIDE.AVI * 3] = 'AD-AVI-N1';
  none.do('play:peacock:1:up', 'build:peacock:AD-AVI-N1');
  assert.equal(fromAdmirers(none, 'points'), 0);
  const t = new Table(4).give(0, { goods: [4, 4, 4, 4], influence: 16 });
  t.s.admirerUp[SIDE.SCU * 3] = 'AD-SCU-N1';
  t.do('play:peacock:2:up', 'build:peacock:AD-SCU-N1', 'second', 'play:lay:0:up', 'build:lay:GS-ORA-L1');
  assert.equal(fromAdmirers(t, 'points'), 2);
});

test('11.2 nor does an admirer taken by a card work on the boats, tools or strolls of that same card', () => {
  // the Baroness: the grain that pays for her fills the Arona boat, where player 0 has a stage
  const a = new Table(4).give(0, { goods: [0, 0, 2, 1], influence: 8 }).stage('LS-ORA-1', 0).statue('GS-HAR-L1', 0);
  a.s.admirerUp[SIDE.AVI * 3 + 1] = 'AD-HAR-B2';
  a.s.boats[SIDE.ORA] = 4;
  a.do('play:peacock:1:up', 'build:peacock:AD-HAR-B2');
  assert.equal(a.events('boatSailed').length, 1);
  assert.equal(fromAdmirers(a, 'influence'), 0);

  // the Viscount: a tool already used cannot be used again until the card is over
  const b = new Table(4).give(0, { goods: [3, 3, 3, 3], influence: 16 }).tool(0, 'GT-SHEARS');
  b.p(0).pause = 'always';
  b.s.admirerUp[SIDE.AVI * 3 + 1] = 'AD-AVI-B2';
  b.do('tool:GT-SHEARS', 'play:peacock:1:up', 'build:peacock:AD-AVI-B2', 'pay:0,0,3,0,0');
  assert.deepEqual(b.p(0).admirers, ['AD-AVI-B2']);
  assert.ok(!b.has('tool:GT-SHEARS'));

  // the Baron: a Lantern stroll during the card that brought him has one stop
  const c = new Table(4).clearFeatures().give(0, { goods: [3, 3, 3, 3], influence: 16 }).tool(0, 'GT-LANTERN');
  c.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 0).feature('FS-ORA-L2', 'GF-FOUNTAIN-L', 0);
  c.p(0).pause = 'always';
  c.s.admirerUp[SIDE.AVI * 3 + 1] = 'AD-ORA-B2';
  c.do('play:peacock:1:up', 'build:peacock:AD-ORA-B2', 'pay:1,0,2,0,0', 'tool:GT-LANTERN', 'stop:FS-ORA-L1');
  assert.deepEqual(c.p(0).admirers, ['AD-ORA-B2']);
  assert.ok(!c.has('stop:FS-ORA-L2'));
});

test('11.1, 11.4 the Baroness: 2 Influence when a boat sails on a route where you have a stage, on any turn, once a turn', () => {
  const t = new Table(4).give(1, { influence: 0 }).admirer(1, 'AD-HAR-B2').stage('LS-ORA-1', 1);
  t.s.boats[SIDE.ORA] = 10; // two full loads
  t.do('play:gather:1:down', 'done'); // seat 0's turn
  assert.equal(t.events('boatSailed').length, 2);
  assert.equal(t.p(1).influence, 2);
  t.endTurn();
  assert.equal(t.s.turn.seat, 1);
  t.s.boats[SIDE.ORA] = 5;
  const before = t.p(1).influence;
  t.do('play:gather:1:down', 'done'); // her own turn
  assert.equal(t.p(1).influence, before + 3 + 2);
  const none = new Table(4).give(1, { influence: 0 }).admirer(1, 'AD-HAR-B2').stage('LS-AVI-1', 1);
  none.s.boats[SIDE.ORA] = 5;
  none.do('play:gather:1:down', 'done');
  assert.equal(none.p(1).influence, 0);
});

/** Rests player 0 (two cards, guest at the gate) with two features on the Orangery and one on the Aviary. */
function stroll(admirers = []) {
  const t = new Table(4).clearFeatures().give(0, { influence: 8 });
  t.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 0).feature('FS-ORA-L2', 'GF-FOUNTAIN-L', 0);
  t.feature('FS-AVI-L1', 'GF-FOUNTAIN-L', 0).feature('FS-AVI-L2', 'GF-FOUNTAIN-L', 0);
  t.admirer(0, ...admirers).played(0, [2, 3]);
  t.do('rest');
  return t;
}

test('12.6, 12.7 one stop on each side, never compulsory', () => {
  const t = stroll();
  assert.ok(t.has('walkOn'));
  t.do('stop:FS-ORA-L1');
  assert.ok(!t.has('stop:FS-ORA-L2'));
  assert.ok(t.has('stop:FS-AVI-L1'), 'on to the next side');
  t.do('walkOn');
  assert.equal(t.p(0).points, 1);
  assert.equal(t.p(0).guest, 2);
});

test('11.4 the Baron: a second stop on one side of a stroll, at a different feature, once', () => {
  const t = stroll(['AD-ORA-B2']);
  t.do('stop:FS-ORA-L1');
  assert.ok(t.has('stop:FS-ORA-L2'));
  assert.ok(!t.has('stop:FS-ORA-L1'), 'a different feature');
  t.do('stop:FS-ORA-L2', 'stop:FS-AVI-L1');
  assert.ok(!t.has('stop:FS-AVI-L2'), 'on one side only');
  t.endTurn();
  assert.equal(t.p(0).points, 3);
});

test('11.4 (C31) the Baron also works on a Lantern stroll', () => {
  const t = new Table(4).clearFeatures().give(0, { influence: 8 }).admirer(0, 'AD-ORA-B2').tool(0, 'GT-LANTERN');
  t.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 0).feature('FS-ORA-L2', 'GF-FOUNTAIN-L', 0);
  t.do('tool:GT-LANTERN', 'stop:FS-ORA-L1', 'stop:FS-ORA-L2');
  assert.equal(t.p(0).points, 2);
});

test('11.4 the Viscount: one of your tools twice in a turn', () => {
  const t = new Table(4).admirer(0, 'AD-AVI-B2').tool(0, 'GT-SHEARS', 'GT-INVITATION').give(0, { influence: 16 });
  t.s.tokens = [[], [], []];
  t.do('tool:GT-SHEARS', 'tool:GT-SHEARS');
  assert.equal(t.p(0).points, 6);
  assert.ok(!t.has('tool:GT-SHEARS'), 'not three times');
  t.do('tool:GT-INVITATION');
  assert.ok(!t.has('tool:GT-INVITATION'), 'only one tool twice');
});

/** Plays the game out from player 0's Rest that fills the Sundial for the fourth time. */
function lastRest(t) {
  t.s.sundial = { done: SUNDIAL[t.s.players.length][3] - 1, fete: 3, last: null };
  t.played(0, [0, 1].filter((side) => !t.p(0).slots[side]));
  t.do('rest').endTurn();
  return t;
}
function toTheEnd(t) {
  for (let guard = 0; t.s.phase !== 'over'; guard += 1) {
    assert.ok(guard < 10);
    const side = t.p(t.s.turn.seat).slots.findIndex((slot) => !slot);
    const play = t.starting('play:').find((id) => id.endsWith(`:${side}:down`));
    t.do(play ?? 'rest').endTurn();
  }
  return t;
}

test('11.4, 11.5, 14.4 the four Ambassadors score at the end and only then', () => {
  const t = new Table(4).clearFeatures();
  t.admirer(0, 'AD-ORA-A1', 'AD-AVI-A1', 'AD-SCU-A1', 'AD-HAR-A1');
  t.feature('FS-ORA-L2', 'GF-FOUNTAIN-L', 0).feature('FS-AVI-L2', 'GF-FOUNTAIN-L', 0);
  t.statue('GS-ORA-L1', 0).statue('GS-ORA-L2', 0).statue('GS-ORA-L3', 0).plinth('GS-AVI-L1', 0);
  t.stage('LS-ORA-1', 0).stage('LS-AVI-1', 0).stage('LS-SCU-1', 0).stage('LS-HAR-1', 0).stage('LS-HAR-2', 0);
  lastRest(t);
  assert.equal(t.events('ambassadorScored').length, 0);
  toTheEnd(t);
  const scored = Object.fromEntries(t.events('ambassadorScored').map((e) => [e.admirer, e.points]));
  assert.deepEqual(scored, { 'AD-ORA-A1': 6, 'AD-AVI-A1': 12, 'AD-SCU-A1': 6, 'AD-HAR-A1': 15 });
  assert.equal(sum(t.events('points', { source: 'ambassadors' }).map((e) => e.amount)), 39);
});

// ----- 11.6 to 11.10 garden tools

test('11.7, 11.10 each garden tool: what it costs and gives', () => {
  const make = (tool, setup = () => {}) => {
    const t = new Table(4).clearFeatures().tool(0, tool).give(0, { goods: [1, 1, 1, 1], influence: 10 });
    t.s.tokens = [[], [], []];
    setup(t);
    return t;
  };
  let t = make('GT-INVITATION').do('tool:GT-INVITATION');
  assert.deepEqual([t.p(0).influence, t.p(0).favour], [6, 1]);
  t = make('GT-SHEARS').do('tool:GT-SHEARS');
  assert.deepEqual([t.p(0).influence, t.p(0).points], [7, 3]);
  t = make('GT-WATERING-CAN').do('tool:GT-WATERING-CAN', 'good:2');
  assert.deepEqual([t.p(0).influence, t.p(0).goods[GRAIN]], [7, 2]);
  t = make('GT-WHEELBARROW').give(0, { influence: 0 }).do('play:gather:0:down', 'done', 'second');
  assert.equal(t.p(0).influence, 0, 'the second card costs 3');
  t = make('GT-HOURGLASS').do('play:gather:0:down');
  assert.equal(t.p(0).influence, 15);
  t = make('GT-HOURGLASS').give(0, { influence: 2 }).do('play:gather:0:up');
  assert.equal(t.p(0).influence, 2, 'only an Audience');
  t = make('GT-SEED-BOX').do('tool:GT-SEED-BOX');
  assert.deepEqual(t.starting('plant:').map((id) => t.actions.find((a) => a.id === id).price), [2, 1, 0, 0, 0]);
  t.do('plant:0');
  assert.equal(t.p(0).influence, 7);
  t = make('GT-LEDGER').do('tool:GT-LEDGER', 'give:0,1,0,0,0'); // 11.10
  assert.equal(t.p(0).influence, 13);
  assert.equal(t.s.boats[SIDE.AVI], 1);
  t = make('GT-LEDGER', (x) => x.give(0, { ducats: 1 })).do('tool:GT-LEDGER', 'give:0,0,0,0,1');
  assert.deepEqual([t.p(0).influence, t.p(0).ducats, sum(t.s.boats)], [13, 0, 0]);
  t = make('GT-BOAT-HOOK', (x) => { x.s.boats[SIDE.SCU] = 3; }).do('tool:GT-BOAT-HOOK', 'offBoat:2');
  assert.deepEqual([t.p(0).influence, t.p(0).goods[TIMBER], t.s.boats[SIDE.SCU]], [8, 2, 2]);
  t = make('GT-CRANE', (x) => { x.s.boats[SIDE.SCU] = 3; x.s.boats[SIDE.HAR] = 1; }).do('tool:GT-CRANE', 'offBoat:2', 'offBoat:3');
  assert.deepEqual([t.p(0).influence, t.p(0).goods[TIMBER], t.p(0).goods[SOIL], t.s.boats[SIDE.SCU], t.s.boats[SIDE.HAR]], [5, 2, 2, 2, 0]);
  t = make('GT-CRANE', (x) => { x.s.boats[SIDE.SCU] = 3; }).do('tool:GT-CRANE', 'offBoat:2'); // the first good is the only choice
  assert.deepEqual([t.p(0).goods[TIMBER], t.s.boats[SIDE.SCU]], [3, 1]);
});

test('11.8 a Boat hook used before the boats step stops a boat sailing', () => {
  const t = new Table(4).tool(0, 'GT-BOAT-HOOK').give(0, { influence: 8 });
  t.s.boats[SIDE.AVI] = 4;
  t.do('play:lay:1:up', 'build:lay:GS-AVI-L1'); // the fifth marble
  assert.equal(t.events('boatSailed').length, 0);
  t.do('tool:GT-BOAT-HOOK', 'offBoat:1', 'sail');
  assert.equal(t.events('boatSailed').length, 0);
  assert.equal(t.s.boats[SIDE.AVI], 4);
});

test('11.9 the Lantern strolls one side with its stop, gains gate favour, leaves the Sundial and moves the guest for good', () => {
  const t = new Table(4).clearFeatures().tool(0, 'GT-LANTERN').give(0, { influence: 8 });
  t.feature('FS-HAR-L1', 'GF-FOUNTAIN-L', -1);
  t.p(0).guest = 3;
  t.do('tool:GT-LANTERN', 'stop:FS-HAR-L1');
  assert.equal(t.p(0).guest, 0);
  assert.equal(t.p(0).favour, 1);
  assert.equal(t.p(0).influence, 4); // 3 for the Lantern, 1 for the Count's feature
  assert.equal(t.p(0).points, 1);
  assert.equal(t.s.sundial.done, 0);
  assert.equal(t.p(0).rests, 0);
});

test('11.7 (C19) no tools on a Rest turn; a tool used means no Rest', () => {
  const t = new Table(4).tool(0, 'GT-SHEARS').give(0, { influence: 16 }).played(0, [0, 1]);
  assert.ok(t.has('rest') && t.has('tool:GT-SHEARS'));
  t.do('tool:GT-SHEARS');
  assert.ok(!t.has('rest'));
  const u = new Table(4).clearFeatures().tool(0, 'GT-SHEARS').give(0, { influence: 16 }).played(0, [0, 1]);
  u.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 0).do('rest');
  assert.ok(!u.has('tool:GT-SHEARS'));
});

test('11.7 a tool may be used in the turn it is taken', () => {
  const t = new Table(4).give(0, { goods: [4, 4, 4, 4], influence: 16 });
  t.s.toolsUp[0] = 'GT-SHEARS';
  t.s.toolPile = t.s.toolPile.filter((id) => id !== 'GT-SHEARS');
  t.p(0).peacocks[0] = 1;
  t.do('play:peacock:0:up', `build:peacock:${t.s.admirerUp[0]}`, 'takeTool:GT-SHEARS');
  assert.ok(t.has('tool:GT-SHEARS'));
  t.do('tool:GT-SHEARS');
  assert.equal(t.events('toolUsed', { tool: 'GT-SHEARS' }).length, 1);
});

test('11.7 each tool once a turn: the Hourglass doubles one Audience only, without the Viscount', () => {
  const t = new Table(4).tool(0, 'GT-HOURGLASS').give(0, { influence: 8, goods: [0, 0, 0, 0] });
  t.do('play:gather:0:down', 'done', 'second', 'play:lay:1:down', 'done');
  assert.equal(t.p(0).influence, 8 + 5 - 5 + 3);
});

test('11.4, 11.7 the Viscount lets the Hourglass work on a second Audience, instead of another tool', () => {
  const t = new Table(4).tool(0, 'GT-HOURGLASS', 'GT-SHEARS').admirer(0, 'AD-AVI-B2').give(0, { influence: 8, goods: [0, 0, 0, 0] });
  t.do('play:gather:0:down', 'done', 'second', 'play:lay:1:down', 'twice');
  assert.equal(t.p(0).influence, 8 + 5 - 5 + 5);
  if (t.has('done')) t.do('done');
  t.do('tool:GT-SHEARS');
  assert.ok(!t.has('tool:GT-SHEARS'), 'the Viscount is used up');
});

// ----- 11.11 to 11.21 favour, Influence and plants

test('11.11 favour stops at 12; 11.15 Influence stops at 16', () => {
  const t = new Table(4).rich().give(0, { influence: 16, favour: 11 }).plinth('GS-ORA-U1', 0);
  t.s.tokens = [[], [], []];
  t.do('play:raise:0:up', 'build:raise:GS-ORA-U1');
  assert.equal(t.p(0).favour, 12);
  const u = new Table(4).give(0, { influence: 15 });
  u.do('play:gather:0:down');
  assert.equal(u.p(0).influence, 16);
});

test('11.12, 12.9 1 favour each time the guest reaches the gate, none for starting there', () => {
  const gate = new Table(4).clearFeatures().played(0, [0, 1]);
  gate.p(0).guest = 2;
  gate.do('rest').endTurn();
  assert.equal(gate.p(0).favour, 1);
  assert.equal(gate.p(0).guest, 0);
  assert.equal(new Table(4).p(0).favour, 0, 'starting at the gate gives nothing');
});

test('11.13 (C21) a step reached gives a token of your choice, used at once; two steps give two, lower first', () => {
  const t = new Table(3).rich().give(0, { influence: 16, favour: 2 }).plinth('GS-ORA-U1', 0);
  t.s.tokens = [['FT-POINTS', 'FT-GOODS'], ['FT-INFLUENCE', 'FT-POINTS'], ['FT-PLANT', 'FT-PLANT']];
  t.do('play:raise:0:up', 'build:raise:GS-ORA-U1'); // 2 to 6
  assert.deepEqual(t.ids().filter((id) => id.startsWith('token:')).sort(), ['token:FT-GOODS', 'token:FT-POINTS']);
  t.do('token:FT-POINTS');
  assert.equal(t.p(0).points, 3);
  assert.deepEqual(t.ids().filter((id) => id.startsWith('token:')).sort(), ['token:FT-INFLUENCE', 'token:FT-POINTS']);
  const before = t.p(0).influence;
  t.do('token:FT-INFLUENCE');
  assert.equal(t.p(0).influence, Math.min(16, before + 4));
  assert.deepEqual(t.s.tokens[0], ['FT-GOODS']);
});

test('11.13 the Goods and Plant tokens; an empty step gives nothing; a step already passed gives no second token', () => {
  const make = (favour, tokens) => {
    const t = new Table(3).give(0, { goods: [3, 0, 0, 0], favour, influence: 0 });
    t.s.tokens = tokens;
    t.do('play:gather:0:down', 'gift', 'give:3,0,0,0,0');
    return t;
  };
  const goods = make(2, [['FT-GOODS', 'FT-GOODS'], [], []]);
  goods.do('good:1', 'good:2');
  assert.deepEqual(goods.p(0).goods, [0, 1, 1, 0]);
  const plant = make(5, [[], ['FT-PLANT'], []]);
  plant.do('plant:0');
  assert.equal(sum(plant.p(0).plants), 1);
  assert.equal(plant.p(0).influence, 3, 'free');
  const none = make(2, [[], ['FT-PLANT'], []]);
  assert.equal(none.events('tokenTaken').length, 0);
  assert.equal(none.p(0).favour, 3);
  const passed = make(3, [['FT-POINTS'], [], []]);
  assert.equal(passed.events('tokenTaken').length, 0);
});

test('11.18 the rare plants: 2, 3, 4, 5, 6, 7, 8 and 9 copies', () => {
  const { cfg, s } = new Table(2);
  const names = ['Camphor', 'Palm', 'Magnolia', 'Rhododendron', 'Camellia', 'Lemon', 'Rose', 'Box'];
  const copies = names.map((name) => cfg.plants.find((plant) => plant.name === name).copies);
  assert.deepEqual(copies, [2, 3, 4, 5, 6, 7, 8, 9]);
  const all = [...s.plantPile, ...s.nursery];
  assert.deepEqual(cfg.plants.map((plant) => all.filter((id) => id === plant.id).length), cfg.plants.map((plant) => plant.copies));
});

test('11.19, 11.20 buy at the space\'s price; the others slide towards 0 and the 4 space is filled', () => {
  const t = new Table(4).give(0, { influence: 3, goods: [0, 0, 0, 0] });
  t.s.nursery = ['RP-PALM', 'RP-ROSE', 'RP-BOX', 'RP-LEMON', 'RP-CAMPHOR'];
  t.s.plantPile = ['RP-MAGNOLIA'];
  t.do('play:gather:0:down'); // 6 Influence
  t.do('plant:2'); // the Box, price 2
  assert.equal(t.p(0).influence, 4);
  assert.deepEqual(t.s.nursery, ['RP-MAGNOLIA', 'RP-PALM', 'RP-ROSE', 'RP-LEMON', 'RP-CAMPHOR']);
});

test('11.19 you can\'t buy a plant you can\'t pay for', () => {
  const t = new Table(4).give(0, { influence: 0 });
  t.do('play:gather:0:down'); // 3 Influence
  assert.ok(t.has('plant:1') && !t.has('plant:0'));
});

test('11.21 (C22) with the supply empty the expensive spaces empty; an empty Nursery gives nothing', () => {
  const t = new Table(4).give(0, { influence: 16 });
  t.s.plantPile = [];
  t.do('play:gather:0:down', 'plant:0');
  assert.equal(t.s.nursery[0], null);
  assert.ok(t.s.nursery.slice(1).every(Boolean));
  const u = pennant([1, 2], 0, (x) => { x.s.nursery = [null, null, null, null, null]; x.s.plantPile = []; });
  assert.equal(sum(u.p(0).plants), 0);
  assert.equal(u.starting('plant:').length, 0);
});

// ====================================================== 12: Rest and stroll

test('12.1, 12.5 a Rest collects, takes the cards back, strolls one side for each and moves the Sundial', () => {
  const t = new Table(4).clearFeatures().played(0, [0, 2, 3]).give(0, { influence: 0 });
  t.do('rest').endTurn();
  const order = t.log.map((e) => e.type).filter((x) => ['restStarted', 'influence', 'cardsBack', 'strolled', 'sundialMoved'].includes(x));
  assert.deepEqual(order, ['restStarted', 'influence', 'influence', 'influence', 'cardsBack', 'strolled', 'strolled', 'strolled', 'sundialMoved']);
  assert.deepEqual(t.events('strolled').map((e) => e.side), [0, 1, 2]);
  assert.equal(t.p(0).guest, 3);
  assert.equal(t.s.sundial.done, 1);
  assert.equal(t.p(0).hand.length, 6);
});

test('11.17, 12.6, 12.8 stops: your own free, a rival\'s 1 to them, the Count\'s 1 to the supply, paid first', () => {
  const make = (owner, influence) => {
    const t = new Table(4).clearFeatures().played(0, [0, 2]).give(0, { influence: 0 }).give(1, { influence: 0 });
    t.feature('FS-ORA-L1', 'GF-ARBOUR-L', owner);
    t.do('rest'); // 2 Influence from the two columns
    t.p(0).influence = influence;
    return t;
  };
  const own = make(0, 0).do('stop:FS-ORA-L1');
  assert.equal(own.p(0).influence, 2);
  const rival = make(1, 1).do('stop:FS-ORA-L1');
  assert.equal(rival.p(0).influence, 2);
  assert.equal(rival.p(1).influence, 1);
  const count = make(-1, 1).do('stop:FS-ORA-L1');
  assert.equal(count.p(0).influence, 2);
  assert.equal(count.p(1).influence, 0);
  const poor = make(1, 0);
  assert.ok(!poor.has('stop:FS-ORA-L1'), 'the reward can\'t pay for the stop');
});

test('12.8 a flower bed stop costs the stop and then the plant', () => {
  const t = new Table(4).clearFeatures().played(0, [2, 3]).give(0, { influence: 0 });
  t.feature('FS-ORA-L1', 'GF-FLOWER-BED-L', -1);
  t.do('rest');
  t.p(0).influence = 3;
  t.do('stop:FS-ORA-L1');
  assert.deepEqual(t.starting('plant:'), ['plant:2', 'plant:3', 'plant:4']);
  t.do('plant:2');
  assert.equal(t.p(0).influence, 0);
});

test('12.2, 12.3, 6.3 storehouses are checked after a Rest, and goods can be swapped during it', () => {
  const t = new Table(4).clearFeatures().played(0, [0, 1]).give(0, { goods: [9, 0, 0, 0] });
  t.do('rest');
  assert.ok(t.has('swap'));
  t.do('swap', 'give:3,0,0,0,0').endTurn();
  assert.equal(t.p(0).ducats, 1);
  assert.equal(t.p(0).goods[SOIL], 6);
  const u = new Table(4).clearFeatures().played(0, [0, 1]).give(0, { goods: [10, 0, 0, 0] });
  u.do('rest').endTurn();
  assert.equal(u.p(0).goods[SOIL], 8);
});

// =================================================================== 13: fêtes

/** Rests round the table until `n` fêtes (or the last turns) have happened; returns the Rests before each. */
function restUntilEnd(players, variants = {}) {
  const t = new Table(players, { variants }).clearFeatures();
  t.s.tokens = [[], [], []];
  const before = [];
  let rests = 0;
  for (let guard = 0; before.length < 4; guard += 1) {
    assert.ok(guard < 60);
    const seat = t.s.turn.seat;
    t.p(seat).slots = [null, null, null, null];
    t.p(seat).hand = [...t.cfg.hand];
    t.played(seat, [0, 1, 2]);
    const fetes = t.events('feteStarted').length;
    const last = t.events('lastTurns').length;
    t.do('rest').endTurn();
    rests += 1;
    if (t.events('feteStarted').length > fetes || t.events('lastTurns').length > last) {
      before.push(rests);
      rests = 0;
    }
  }
  return { t, before };
}

test('1.3, 12.4, 13.1, 13.5, 14.1 the Sundial: Rests before each fête, then it empties and the Calendar moves', () => {
  for (const players of [2, 3, 4]) {
    const { t, before } = restUntilEnd(players);
    assert.deepEqual(before, SUNDIAL[players], `${players} players`);
    assert.deepEqual(t.events('feteStarted').map((e) => e.fete), [0, 1, 2], 'the fourth is not held yet');
    assert.equal(t.events('sundialMoved').length, sum(SUNDIAL[players]));
  }
});

test('11.14, 13.3, 13.4 each statue scores the view or its owner\'s favour; plinths score nothing; nothing is taken away', () => {
  const t = new Table(4).clearFeatures().give(0, { favour: 0 }).give(1, { favour: 12 });
  t.statue('GS-ORA-L1', 0).plinth('GS-ORA-L2', 2).statue('GS-AVI-L1', 1);
  t.s.tokens = [[], [], []];
  t.s.sundial = { done: 5, fete: 0, last: null };
  t.played(0, [0, 1]);
  const views = [0, 1, 2, 3].map((side) => viewOf(t.s, side));
  t.do('rest').endTurn();
  assert.equal(t.p(0).points, 14);
  assert.equal(t.p(1).points, 17);
  assert.equal(t.p(2).points, 0);
  assert.deepEqual([0, 1, 2, 3].map((side) => viewOf(t.s, side)), views);
  assert.equal(t.p(1).favour, 12);
  assert.equal(t.s.statue.filter(Boolean).length, 2);
});

// ================================================================ 14: the end

test('14.1 to 14.3 after the fourth fill, every other player takes one last turn; a Rest there leaves the Sundial', () => {
  for (const players of [2, 3, 4]) {
    const t = new Table(players).clearFeatures();
    lastRest(t);
    assert.deepEqual(t.events('lastTurns')[0].seats, Array.from({ length: players - 1 }, (_, i) => i + 1));
    assert.equal(t.events('feteStarted').length, 0, 'no fête yet');
    const done = t.s.sundial.done;
    const order = [];
    while (t.s.phase !== 'over') {
      const seat = t.s.turn.seat;
      order.push(seat);
      t.played(seat, [0, 1]);
      assert.ok(t.has('rest') && t.starting('play:').length, 'the usual rules apply');
      t.do('rest');
      t.endTurn();
    }
    assert.deepEqual(order, Array.from({ length: players - 1 }, (_, i) => i + 1));
    assert.equal(t.events('sundialMoved').length, 1);
    assert.equal(done, t.events('sundialMoved')[0].done);
  }
});

test('14.3 a second card is allowed on a last turn, and 4 cards force a Rest', () => {
  const t = new Table(3).clearFeatures().give(1, { influence: 16 });
  lastRest(t);
  t.do('play:gather:0:down', 'done');
  assert.ok(t.has('second'));
  t.do('end');
  t.played(2, [0, 1, 2, 3]);
  assert.equal(t.starting('play:').length, 0);
});

test('1.4, 14.4 the end: the Lemon Fête, then plants, then Ambassadors', () => {
  const t = new Table(2).clearFeatures().admirer(0, 'AD-SCU-A1').statue('GS-ORA-L2', 0);
  t.p(0).plants[0] = 1;
  lastRest(t);
  toTheEnd(t);
  const sources = t.events('points', { seat: 0 }).map((e) => e.source);
  assert.deepEqual(sources, ['lemon', 'plants', 'ambassadors']);
  assert.equal(t.events('gameEnded').length, 1);
  assert.deepEqual(t.s.result.winners, [0]);
});

/** 14.5 worked out straight from the rule: the best split into sets, all different or all the same, 8 at most. */
function bestByTheRule(counts, memo = new Map()) {
  const worth = [0, 1, 3, 6, 10, 15, 21, 28, 36];
  const key = counts.join();
  if (memo.has(key)) return memo.get(key);
  const first = counts.findIndex((n) => n > 0);
  if (first < 0) return 0;
  let best = 0;
  for (let n = 1; n <= Math.min(8, counts[first]); n += 1) {
    const rest = counts.slice();
    rest[first] -= n;
    best = Math.max(best, worth[n] + bestByTheRule(rest, memo));
  }
  for (let mask = 0; mask < 1 << counts.length; mask += 1) {
    if (!(mask >> first & 1)) continue;
    const members = counts.map((_, i) => mask >> i & 1);
    if (members.some((m, i) => m && !counts[i])) continue;
    best = Math.max(best, worth[sum(members)] + bestByTheRule(counts.map((n, i) => n - members[i]), memo));
  }
  memo.set(key, best);
  return best;
}

test('14.5 (C28) plant sets: the best split, set values 1, 3, 6, 10, 15, 21, 28, 36', () => {
  const { cfg } = new Table(2);
  const names = ['Camphor', 'Palm', 'Magnolia', 'Rhododendron', 'Camellia', 'Lemon', 'Rose', 'Box'];
  const order = cfg.plants.map((plant) => names.indexOf(plant.name));
  const rng = createRng(14);
  const cases = [[0, 0, 0, 0, 0, 0, 0, 9], [1, 1, 1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [0, 0, 0, 0, 0, 0, 8, 0]];
  for (let i = 0; i < 150; i += 1) cases.push(names.map((_, k) => randomInt(rng, Math.min(k + 3, 5))));
  const memo = new Map();
  for (const counts of cases) {
    const held = order.map((k) => counts[k]);
    const got = scorePlants(held, cfg.setPoints);
    assert.equal(got.points, bestByTheRule(counts, memo), counts.join());
    assert.equal(sum(got.sets.map((set) => set.points)), got.points);
    assert.equal(sum(got.sets.map((set) => set.plants.length)), sum(counts));
    for (const set of got.sets) {
      assert.ok(set.plants.length <= 8);
      const kinds = new Set(set.plants).size;
      assert.ok(kinds === 1 || kinds === set.plants.length, 'all the same or all different');
    }
  }
  assert.equal(bestByTheRule([0, 0, 0, 0, 0, 0, 0, 9]), 37);
});

test('14.6 most points; then most statues; then most favour; then a shared win', () => {
  const t = new Table(4).give(0, { points: 30, favour: 5 }).give(1, { points: 30, favour: 2 }).give(2, { points: 31 }).give(3, { points: 30, favour: 5 });
  t.statue('GS-ORA-L1', 1).statue('GS-ORA-L2', 0).statue('GS-ORA-L3', 3);
  t.statue('GS-AVI-L1', 1);
  assert.deepEqual(standings(t.s).map((row) => [row.rank, row.seat]), [[1, 2], [2, 1], [3, 0], [3, 3]]);
  t.give(2, { points: 10 });
  t.s.plinthOwner[t.space('plinths', 'GS-AVI-L1')] = null;
  t.s.statue[t.space('plinths', 'GS-AVI-L1')] = 0;
  assert.deepEqual(standings(t.s).map((row) => [row.rank, row.seat]), [[1, 0], [1, 3], [3, 1], [4, 2]]);
});

test('14.6 goods and Influence left over score nothing', () => {
  const t = new Table(2).clearFeatures().rich(0).rich(1);
  lastRest(t);
  toTheEnd(t);
  assert.equal(t.p(0).points, 0);
  assert.equal(t.p(1).points, 0);
});

// =============================================================== 15: examples

test('15 example 1: Jean\'s Lay at the Sculptors\' Yard', () => {
  const jean = 2;
  const t = new Table(4, { first: jean }).give(jean, { goods: [1, 2, 1, 1], ducats: 1, influence: 6, points: 10 });
  t.plinth('GS-SCU-L1', jean);
  t.s.boats[SIDE.AVI] = 2;
  assert.equal(viewOf(t.s, SIDE.SCU), 17);
  t.do('play:lay:2:up', 'build:lay:GS-SCU-M1');
  const p = t.p(jean);
  assert.deepEqual(p.goods, [1, 0, 1, 2]);
  assert.equal(p.ducats, 0);
  assert.equal(p.points, 12);
  assert.equal(viewOf(t.s, SIDE.SCU), 15);
  assert.equal(t.s.boats[SIDE.AVI], 4);
  assert.equal(t.events('boatSailed').length, 0);
  assert.ok(t.has('second'));
  assert.equal(p.influence, 5);
  t.do('end');
  assert.equal(t.p(jean).influence, 5);
  assert.equal(sum(t.p(jean).goods), 4);
});

test('15 example 2: a boat sails', () => {
  const [loretta, charles, alan] = [0, 1, 2];
  const t = new Table(3).give(loretta, { goods: [0, 1, 3, 1], influence: 4 });
  t.give(charles, { goods: [1, 1, 1, 1] }).give(alan, { goods: [2, 2, 2, 2] });
  t.stage('LS-ORA-2', charles).stage('LS-ORA-5', charles).stage('LS-ORA-3', alan);
  t.s.boats[SIDE.ORA] = 2;
  const neighbour = t.s.admirerUp[SIDE.AVI * 3];
  t.do('play:peacock:1:up', `build:peacock:${neighbour}`);
  const [sailed] = t.events('boatSailed');
  assert.deepEqual(sailed.payments.map((p) => p.seat), [charles, alan, charles, charles]);
  assert.equal(sailed.lost, 0);
  assert.equal(t.p(loretta).influence, 6);
  assert.deepEqual(t.p(loretta).goods, [0, 1, 1, 1]);
  assert.equal(t.p(loretta).peacocks[SIDE.AVI], 1);
  assert.deepEqual(t.p(charles).goods, [1, 1, 4, 1]);
  assert.deepEqual(t.p(alan).goods, [2, 2, 3, 2]);
  if (t.has('end')) t.do('end');
  assert.equal(seatToAct(t.s), alan);
  t.do('discard:0');
  assert.equal(total(t.p(alan)), 8);
});

test('15 example 3: a Rest', () => {
  const [charles, alan] = [0, 3];
  const t = new Table(4).clearFeatures().give(charles, { goods: [0, 1, 0, 2], influence: 5, favour: 1, points: 30 });
  t.played(charles, [SIDE.AVI, SIDE.SCU, SIDE.HAR]);
  t.p(charles).peacocks = [2, 1, 0, 2];
  t.p(charles).guest = 2;
  t.s.sundial = { done: 4, fete: 0, last: 1 };
  t.s.tokens = [['FT-POINTS', 'FT-GOODS'], [], []];
  t.feature('FS-SCU-M1', 'GF-ARBOUR-M', alan).feature('FS-HAR-L2', 'GF-FOUNTAIN-L', charles).feature('FS-ORA-L1', 'GF-POTTING-SHED-L', -1);
  const theirs = t.p(alan).influence;
  t.do('rest', 'good:2', 'good:2');
  assert.equal(t.p(charles).influence, 8);
  assert.equal(t.p(charles).favour, 2);
  t.do('stop:FS-SCU-M1');
  assert.equal(t.p(charles).influence, 10);
  assert.equal(t.p(alan).influence, theirs + 1);
  t.do('stop:FS-HAR-L2', 'token:FT-POINTS', 'stop:FS-ORA-L1').endTurn();
  const p = t.p(charles);
  assert.deepEqual(p.goods, [1, 1, 2, 2]);
  assert.deepEqual([p.influence, p.favour, p.points, p.guest], [9, 3, 34, 1]);
  assert.equal(t.s.sundial.done, 5);
  assert.equal(t.events('feteStarted').length, 0);
});

test('15 example 4: a fête', () => {
  const [charles, loretta, jean, alan] = [0, 1, 2, 3];
  const t = new Table(4).clearFeatures();
  t.statue('GS-ORA-L1', charles).statue('GS-ORA-L2', jean).statue('GS-ORA-M1', alan);
  t.statue('GS-AVI-L1', loretta).statue('GS-AVI-L2', alan);
  t.statue('GS-SCU-L1', charles).statue('GS-SCU-L2', jean);
  t.statue('GS-HAR-L1', loretta).statue('GS-HAR-L2', jean);
  for (const id of ['GS-AVI-L3', 'GS-AVI-M1', 'GS-SCU-L3', 'GS-SCU-L4', 'GS-SCU-M1', 'GS-SCU-M2',
    'GS-HAR-L3', 'GS-HAR-L4', 'GS-HAR-M1', 'GS-HAR-M2', 'GS-HAR-M3', 'GS-HAR-U1', 'GS-HAR-U2']) t.plinth(id, -1);
  assert.deepEqual([0, 1, 2, 3].map((side) => viewOf(t.s, side)), [12, 9, 4, 0]);
  [5, 3, 8, 2].forEach((favour, seat) => t.give(seat, { favour }));
  t.s.sundial = { done: 5, fete: 1, last: null };
  t.played(charles, [0, 1]);
  t.do('rest').endTurn();
  assert.deepEqual(t.s.players.map((p) => p.points), [17, 12, 28, 21]);
  assert.equal(t.s.sundial.fete, 2);
  assert.equal(t.s.sundial.done, 0);
});

test('15 example 5: final plants and Ambassadors', () => {
  const t = new Table(2).clearFeatures().admirer(0, 'AD-ORA-A1');
  const index = (name) => t.cfg.plants.findIndex((plant) => plant.name === name);
  for (const [name, n] of [['Camphor', 1], ['Lemon', 2], ['Rose', 1], ['Box', 3]]) t.p(0).plants[index(name)] = n;
  for (const id of ['FS-ORA-L3', 'FS-AVI-L3', 'FS-SCU-L3', 'FS-HAR-L3']) t.feature(id, 'GF-FOUNTAIN-L', 0);
  lastRest(t);
  toTheEnd(t);
  assert.equal(sum(t.events('points', { seat: 0, source: 'plants' }).map((e) => e.amount)), 14);
  assert.equal(sum(t.events('points', { seat: 0, source: 'ambassadors' }).map((e) => e.amount)), 12);
});

// ============================================================ the rule switches

test('switches: an unknown switch or value throws, and so does the two-player Sundial with more players', () => {
  assert.throws(() => createGame({ players: 2, variants: { nonsense: 'on' } }));
  assert.throws(() => createGame({ players: 2, variants: { rest: '4' } }));
  for (const players of [3, 4]) assert.throws(() => createGame({ players, variants: { sundial: 'turns' } }));
});

test('switch build: two Build cards replace Lay and Raise, and do either job', () => {
  const t = new Table(4, { variants: { build: 'on' } }).rich().give(0, { influence: 16 });
  assert.deepEqual([...t.p(0).hand].sort(), ['build', 'build', 'feature', 'gather', 'landing', 'peacock']);
  t.plinth('GS-SCU-L2', 0);
  t.do('play:build:raise:2:up');
  assert.equal(t.events('statueRaised').length, 1);
  assert.equal(t.events('influence', { source: 'home' }).length, 1);
  t.do('second', 'play:build:lay:0:up', 'build:lay:GS-ORA-L1');
  assert.equal(t.events('plinthLaid').length, 1);
});

test('switch rest 3: a Rest needs 3 cards, also on a last turn', () => {
  for (const [cards, can] of [[2, false], [3, true], [4, true]]) {
    const t = new Table(4, { variants: { rest: '3' } }).played(0, [0, 1, 2, 3].slice(0, cards));
    assert.equal(t.has('rest'), can);
  }
  const t = new Table(3, { variants: { rest: '3' } }).clearFeatures();
  t.played(0, [2]);
  lastRest(t);
  t.played(1, [0, 1]);
  assert.ok(!t.has('rest'));
});

test('switch guest: the guest helps like a bare plinth on the side where it stands, and not at the gate', () => {
  const run = (guest, side, variants, plinths = 0) => {
    const t = new Table(4, { variants }).give(0, { goods: [0, 0, 0, 0] });
    t.p(0).guest = guest;
    for (let i = 1; i <= plinths; i += 1) t.plinth(`GS-${['ORA', 'AVI', 'SCU', 'HAR'][side]}-L${i}`, 0);
    t.do(`play:lay:${side}:down`);
    return sum(t.p(0).goods);
  };
  assert.equal(run(2, SIDE.AVI, { guest: 'on' }), 1, 'after the Aviary it stands on the Aviary');
  assert.equal(run(2, SIDE.ORA, { guest: 'on' }), 0);
  assert.equal(run(2, SIDE.SCU, { guest: 'on' }), 0);
  for (let side = 0; side < 4; side += 1) assert.equal(run(0, side, { guest: 'on' }), 0, 'the gate');
  assert.equal(run(2, SIDE.AVI, { guest: 'on' }, 2), 2, 'still at most 2');
  assert.equal(run(2, SIDE.AVI, {}), 0, 'standard rules');
});

test('switch features: 1 more good, Influence or point; the Count\'s and flower beds unchanged', () => {
  const stop = (tile, owner, variants = { features: 'on' }) => {
    const t = new Table(4, { variants }).clearFeatures().played(0, [2, 3]).give(0, { goods: [0, 0, 0, 0] });
    t.feature('FS-ORA-L1', tile, owner).do('rest');
    t.p(0).influence = 5;
    t.do('stop:FS-ORA-L1');
    return t;
  };
  assert.equal(stop('GF-FOUNTAIN-L', 0).p(0).points, 2);
  assert.equal(stop('GF-ARBOUR-L', 0).p(0).influence, 8);
  assert.equal(stop('GF-DOVECOTE-L', 0).p(0).goods[GRAIN], 2);
  assert.equal(stop('GF-FOUNTAIN-L', 1).p(0).points, 2);
  assert.equal(stop('GF-FOUNTAIN-L', -1).p(0).points, 1, 'the Count\'s');
  assert.equal(stop('GF-DOVECOTE-L', -1).p(0).goods[GRAIN], 1);
  assert.equal(stop('GF-FOUNTAIN-L', 0, {}).p(0).points, 1);
  const bed = stop('GF-FLOWER-BED-L', 0);
  assert.equal(bed.actions.find((a) => a.id === 'plant:0').price, 4);
  const added = new Table(4, { variants: { features: 'on' } }).rich();
  added.s.display[0][0] = 'GF-FOUNTAIN-L';
  added.do('play:feature:0:up', 'build:feature:GF-FOUNTAIN-L:FS-ORA-L2');
  assert.equal(added.p(0).points, 2, 'when added too');
});

/** One fête with a statue of player 0 on the Orangery Lower Terrace, where the view is `view`. */
function fete(variants, favour, view, space = 'GS-ORA-L1') {
  const t = new Table(4, { variants }).clearFeatures().give(0, { favour }).give(1, { favour: 4 });
  t.s.tokens = [[], [], []];
  t.statue(space, 0);
  // Fill the Orangery with the Count's plinths until the view is the one wanted.
  for (const one of t.cfg.plinths.filter((p) => p.side === 0)) {
    if (t.s.plinthOwner[one.index] === null && viewOf(t.s, 0) - one.value >= view) t.s.plinthOwner[one.index] = -1;
  }
  assert.equal(viewOf(t.s, 0), view);
  t.s.sundial = { done: 5, fete: 0, last: null };
  t.played(0, [2, 3]);
  t.do('rest').endTurn();
  return t;
}

test('switch fete floor6: favour is the least a statue scores, up to 6', () => {
  assert.equal(fete({ fete: 'floor6' }, 9, 2).p(0).points, 6);
  assert.equal(fete({ fete: 'floor6' }, 5, 2).p(0).points, 5);
  assert.equal(fete({ fete: 'floor6' }, 9, 8).p(0).points, 8);
  assert.equal(fete({}, 9, 2).p(0).points, 9);
});

test('switch fete once: each statue scores the view; each player then scores favour once, statue or not', () => {
  const t = fete({ fete: 'once' }, 9, 2);
  assert.equal(t.p(0).points, 2 + 9);
  assert.equal(t.p(1).points, 4);
});

test('switch height: 1 more on the Middle Terrace and 2 on the Upper, added after favour', () => {
  assert.equal(fete({ height: 'on' }, 0, 8).p(0).points, 8);
  assert.equal(fete({ height: 'on' }, 0, 8, 'GS-ORA-M1').p(0).points, 9);
  assert.equal(fete({ height: 'on' }, 0, 8, 'GS-ORA-U1').p(0).points, 10);
  assert.equal(fete({ height: 'on' }, 7, 3, 'GS-ORA-U1').p(0).points, 9);
  assert.equal(fete({}, 0, 8, 'GS-ORA-U1').p(0).points, 8);
});

test('switch look down: a statue counts the empty spaces on its own terrace and below', () => {
  for (const [space, points] of [['GS-ORA-L1', 9], ['GS-ORA-M1', 12 + 4], ['GS-ORA-U1', 12 + 6 + 1]]) {
    const t = new Table(4, { variants: { look: 'down' } }).clearFeatures().statue(space, 0);
    t.s.sundial = { done: 5, fete: 0, last: null };
    t.played(0, [2, 3]);
    t.do('rest').endTurn();
    assert.equal(t.p(0).points, points, space);
    assert.equal(viewOf(t.s, SIDE.ORA), 20 - (space.includes('-L') ? 3 : space.includes('-M') ? 2 : 1), 'the view marker shows the whole side');
  }
});

test('switch walk split: walk 1 side up to the cards taken back, one stop on the last, for double', () => {
  const rest = () => {
    const t = new Table(4, { variants: { walk: 'split' } }).clearFeatures().played(0, [1, 2, 3]).give(0, { influence: 2, goods: [0, 0, 0, 0] });
    t.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 1).feature('FS-AVI-L1', 'GF-FOUNTAIN-L', 1);
    t.do('rest');
    return t;
  };
  const t = rest();
  assert.deepEqual(t.starting('walk:'), ['walk:1', 'walk:2', 'walk:3']);
  t.do('walk:2');
  assert.ok(!t.has('stop:FS-ORA-L1'), 'no stop on a side passed');
  const before = t.p(0).influence;
  t.do('stop:FS-AVI-L1');
  assert.equal(t.p(0).points, 2);
  assert.equal(t.p(0).influence, before - 1, 'the fee once');
  t.endTurn();
  assert.equal(t.p(0).guest, 2);
  const one = rest().do('walk:1', 'stop:FS-ORA-L1').endTurn();
  assert.equal(one.p(0).guest, 1);
  assert.equal(one.p(0).points, 2);
});

test('switch walk split: the Lantern is unchanged', () => {
  const t = new Table(4, { variants: { walk: 'split' } }).clearFeatures().tool(0, 'GT-LANTERN').give(0, { influence: 8 });
  t.feature('FS-ORA-L1', 'GF-FOUNTAIN-L', 0);
  t.do('tool:GT-LANTERN', 'stop:FS-ORA-L1');
  assert.equal(t.p(0).points, 1);
});

test('switch lay soil: laying costs soil and is at home at the Orangery; raising is unchanged', () => {
  for (let side = 0; side < 4; side += 1) {
    const t = new Table(4, { variants: { lay: 'soil' } }).rich().give(0, { influence: 8 });
    t.do(`play:lay:${side}:up`, `build:lay:GS-${['ORA', 'AVI', 'SCU', 'HAR'][side]}-L1`);
    assert.deepEqual(t.events('spent', { purpose: 'lay' })[0].goods, priceOf(SOIL, side, 0));
    assert.equal(t.events('influence', { source: 'home' }).length, side === SIDE.ORA ? 1 : 0);
  }
  const t = new Table(4, { variants: { lay: 'soil' } }).rich().plinth('GS-SCU-L2', 0);
  t.do('play:raise:2:up');
  assert.deepEqual(t.events('spent', { purpose: 'raise' })[0].goods, priceOf(MARBLE, SIDE.SCU, 0));
  assert.equal(t.events('influence', { source: 'home' }).length, 1);
});

test('switch stages near: 3, 2, 1, 4, 3 and 5 points for spaces 1 to 6', () => {
  [3, 2, 1, 4, 3, 5].forEach((points, i) => {
    const t = new Table(4, { variants: { stages: 'near' } }).rich().give(0, { influence: 16 });
    t.do('play:landing:1:up', `build:landing:LS-AVI-${i + 1}`);
    assert.equal(t.p(0).points, points);
  });
});

test('switch filler: the turn player takes 1 good from a boat first', () => {
  for (const variants of [{ filler: 'on' }, {}]) {
    const t = new Table(4, { variants });
    for (let seat = 0; seat < 4; seat += 1) t.give(seat, { goods: [0, 0, 0, 0] });
    t.stage('LS-AVI-1', 1).stage('LS-AVI-2', 2).stage('LS-AVI-3', 3).stage('LS-AVI-4', 1).stage('LS-AVI-5', 2);
    t.s.boats[SIDE.AVI] = 5;
    t.do('play:gather:0:down', 'done');
    const on = variants.filler === 'on';
    assert.equal(t.p(0).goods[MARBLE], on ? 1 : 0);
    assert.deepEqual(t.events('boatSailed')[0].payments.map((p) => p.seat), on ? [0, 2, 1, 3, 2] : [2, 1, 3, 2, 1]);
  }
});

test('switch tools first: the tool comes with the first peacock, and "any 1 good" moves under the second', () => {
  const t = new Table(4, { variants: { tools: 'first' } }).rich();
  const tool = t.s.toolsUp[1];
  t.do('play:peacock:0:up', `build:peacock:${t.s.admirerUp[0]}`, `takeTool:${tool}`);
  assert.deepEqual(t.p(0).tools, [tool]);
  t.endTurn();
  const rest = (gone) => {
    const u = new Table(4, { variants: { tools: 'first' } }).clearFeatures().played(0, [SIDE.HAR, SIDE.ORA]).give(0, { goods: [0, 0, 0, 0] });
    u.p(0).peacocks[SIDE.HAR] = 2 - gone;
    u.do('rest');
    if (u.has('good:0')) u.do('good:0');
    u.endTurn();
    return [sum(u.p(0).goods), u.p(0).points];
  };
  assert.deepEqual(rest(1), [0, 0]);
  assert.deepEqual(rest(2), [1, 3]);
  const second = new Table(4, { variants: { tools: 'first' } }).rich();
  second.p(0).peacocks[0] = 1;
  second.do('play:peacock:0:up', `build:peacock:${second.s.admirerUp[0]}`);
  assert.equal(second.starting('takeTool:').length, 0, 'one tool a column');
});

test('switch yard raise: the Yard admirers work only on a Raise, and the Bird Keeper scores 4', () => {
  const variants = { yard: 'raise' };
  const run = (admirers, card, target, setup = () => {}) => {
    const t = new Table(4, { variants }).give(0, { goods: [4, 4, 4, 4], influence: 4 }).admirer(0, ...admirers);
    setup(t);
    t.do(`play:${card}:3:up`, target);
    while (t.actions.some((a) => a.type === 'take')) t.do(t.actions.find((a) => a.type === 'take').id);
    return t;
  };
  for (const [id, check] of [['AD-SCU-N1', (t) => fromAdmirers(t, 'points')], ['AD-SCU-N2', (t) => fromAdmirers(t, 'influence')], ['AD-SCU-B1', (t) => t.p(0).ducats]]) {
    assert.equal(check(run([id], 'lay', 'build:lay:GS-HAR-L1')), 0, `${id} on a Lay`);
    assert.ok(check(run([id], 'raise', 'build:raise:GS-HAR-L1', (t) => t.plinth('GS-HAR-L1', 0))) > 0, `${id} on a Raise`);
  }
  assert.equal(run(['AD-SCU-N3'], 'lay', 'build:lay:GS-HAR-L1').starting('plant:').length, 0);
  const keeper = new Table(4, { variants }).rich().admirer(0, 'AD-AVI-N1');
  keeper.do('play:peacock:0:up', `build:peacock:${keeper.s.admirerUp[0]}`);
  assert.equal(keeper.p(0).points, 4);
});

test('switch sundial turns: with two players a Rest moves the Sundial only if the other player moved it last', () => {
  const t = new Table(2, { variants: { sundial: 'turns' } }).clearFeatures();
  const rest = () => {
    const seat = t.s.turn.seat;
    t.p(seat).slots = [null, null, null, null];
    t.p(seat).hand = [...t.cfg.hand];
    t.played(seat, [0, 1]).do('rest').endTurn();
  };
  const card = () => {
    const seat = t.s.turn.seat;
    t.p(seat).slots = [null, null, null, null];
    t.p(seat).hand = [...t.cfg.hand];
    t.do('play:gather:0:down').endTurn();
  };
  rest(); // seat 0: the first Rest always counts
  assert.equal(t.s.sundial.done, 1);
  card(); // seat 1
  rest(); // seat 0 again
  assert.equal(t.s.sundial.done, 1);
  rest(); // seat 1
  assert.equal(t.s.sundial.done, 2);
  card();
  rest(); // seat 1 again
  assert.equal(t.s.sundial.done, 2);
  rest(); // seat 0
  assert.equal(t.events('feteStarted').length, 1);
  assert.equal(t.s.sundial.done, 0);
  card();
  rest(); // seat 0 again: the fête did not reset who moved it
  assert.equal(t.s.sundial.done, 0);
});

// ======================================== rules that must hold at every moment

const BUILT = { lay: 'plinthLaid', raise: 'statueRaised', feature: 'featureAdded', peacock: 'peacockReleased', landing: 'stageBuilt' };

/** Plays a random game, with extra tools and admirers dealt out, and checks the rules after every choice. */
function checkedGame(seed, players, variants) {
  const rng = createRng(`invariants-${seed}`);
  let state = createGame({ players, seed, variants });
  const cfg = configOf(state);
  const injected = state.players.map(() => 0);
  // Deal tools and admirers at the start, so that their rules are reached often.
  if (seed % 2) {
    for (const p of state.players) {
      for (let i = 0; i < 2 && state.toolPile.length; i += 1) p.tools.push(state.toolPile.pop());
      for (let i = 0; i < 4; i += 1) {
        const pile = state.admirerPiles[randomInt(rng, 12)];
        if (pile.length) { p.admirers.push(pile.shift()); injected[p.seat] += 1; }
      }
      p.influence = 8;
    }
  }
  let pending = null; // the job a face-up card still has to do
  let turnUses = { tools: new Map(), admirers: new Set(), rest: false };
  for (let step = 0; state.phase !== 'over'; step += 1) {
    assert.ok(step < 6000, 'the game does not end');
    const actions = getValidActions(state);
    assert.ok(actions.length >= 2, 'a lone choice is played by the engine');
    const spice = actions.filter((a) => a.type === 'tool' || a.type === 'second' || a.type === 'build');
    const action = spice.length && randomInt(rng, 2) ? spice[randomInt(rng, spice.length)] : actions[randomInt(rng, actions.length)];
    const before = state;
    const result = applyAction(state, action);
    state = result.state;

    const goods = before.players.map((p) => total(p));
    const influence = before.players.map((p) => p.influence);
    const points = before.players.map((p) => p.points);
    const boats = before.boats.slice();
    for (const e of result.events) {
      if (e.type === 'goods') goods[e.seat] += sum(e.goods);
      if (e.type === 'ducats') goods[e.seat] += e.amount;
      if (e.type === 'spent') { goods[e.seat] -= sum(e.goods) + e.ducats; influence[e.seat] -= e.influence; }
      if (e.type === 'discarded') goods[e.seat] -= 1;
      if (e.type === 'goodOffBoat') { goods[e.seat] += 1; boats[e.side] -= 1; }
      if (e.type === 'loaded') boats[e.side] += e.amount;
      if (e.type === 'boatSailed') {
        boats[e.side] -= e.load;
        assert.equal(e.load, BOAT_SIZE[players], '9.3 one full load');
        assert.equal(e.payments.length + e.lost, e.load, '9.4');
        for (const pay of e.payments) goods[pay.seat] += 1;
      }
      if (e.type === 'influence') influence[e.seat] += e.amount;
      if (e.type === 'plantTaken') influence[e.seat] -= e.price;
      if (e.type === 'points') points[e.seat] += e.amount;

      if (e.type === 'cardPlayed') {
        assert.equal(pending, null, '6.1 (C3) the earlier face-up card did its job');
        assert.ok(e.inCycle <= 4, '5.3');
        pending = e.up && e.as !== 'gather' ? { seat: e.seat, type: BUILT[e.as], side: e.side } : null;
      }
      if (pending && e.type === pending.type && !e.free) {
        assert.equal(e.seat, pending.seat);
        assert.equal(e.side, pending.side, 'the job is done on the side played to');
        pending = null;
      }
      if (e.type === 'restStarted') {
        turnUses.rest = true;
        assert.ok(e.cards >= Number(variants.rest ?? 2) && e.cards <= 4, '5.3');
      }
      if (e.type === 'toolUsed') {
        assert.ok(!turnUses.rest, '11.7 no tools on a Rest turn');
        turnUses.tools.set(e.tool, (turnUses.tools.get(e.tool) ?? 0) + 1);
        const counts = [...turnUses.tools.values()];
        assert.ok(counts.every((n) => n <= 2) && counts.filter((n) => n === 2).length <= 1, '11.7 once each, one twice with the Viscount');
        if (turnUses.tools.get(e.tool) === 2) assert.ok(state.players[e.seat].admirers.includes('AD-AVI-B2'), '11.7');
      }
      if (e.type === 'admirerWorked') {
        const key = `${e.seat}:${e.admirer}`;
        assert.ok(!turnUses.admirers.has(key), `11.1 ${key} worked twice in a turn`);
        turnUses.admirers.add(key);
      }
      if (e.type === 'turnEnded') {
        assert.equal(pending, null, '6.1 (C3) a face-up card must do its job');
        for (const p of e.players) assert.ok(sum(p.goods) + p.ducats <= 8, '6.3 at most 8 goods');
        turnUses = { tools: new Map(), admirers: new Set(), rest: false };
      }
    }
    for (const p of state.players) {
      assert.equal(total(p), goods[p.seat], `goods of seat ${p.seat} after ${action.id}`);
      assert.equal(p.influence, influence[p.seat], `Influence of seat ${p.seat} after ${action.id}`);
      assert.equal(p.points, points[p.seat]);
      assert.ok(p.goods.every((n) => n >= 0) && p.ducats >= 0);
      assert.ok(p.influence >= 0 && p.influence <= 16, '11.15');
      assert.ok(p.favour >= 0 && p.favour <= 12, '11.11');
      assert.ok(p.favour >= before.players[p.seat].favour, 'favour is never lost');
      const mine = state.plinthOwner.filter((owner) => owner === p.seat).length;
      const standing = state.statue.filter((up, i) => up && state.plinthOwner[i] === p.seat).length;
      assert.equal(p.plinths + mine, 8, '2.3, 2.4');
      assert.equal(p.statues + standing, 6, '2.3, 2.4');
      const flags = state.featureOwner.filter((o) => o === p.seat).length + state.stageOwner.filter((o) => o === p.seat).length;
      // the pennant is one of the rewards, so it may still be on its way inside a turn
      if (result.events.some((e) => e.type === 'turnEnded')) assert.equal(sum(p.pennants) + flags, 9, '10.5');
      assert.equal(p.peacocks.reduce((n, left) => n + 2 - left, 0), p.admirers.length - injected[p.seat], '7.6');
      assert.ok(p.plants.every((n, i) => n <= cfg.plants[i].copies));
    }
    assert.deepEqual(state.boats, boats, `boats after ${action.id}`);
  }
  // 11.18: no tile is made or lost
  const plants = state.plantPile.length + state.nursery.filter(Boolean).length + sum(state.players.map((p) => sum(p.plants)));
  assert.equal(plants, 44);
  return state;
}

test('5.3, 6.1, 6.3, 9, 11: the rules hold at every choice of 240 random games, with and without switches', () => {
  const rulesets = [{}, { build: 'on', rest: '3' }, { guest: 'on', features: 'on', walk: 'split', height: 'on' },
    { lay: 'soil', stages: 'near', filler: 'on', tools: 'first', yard: 'raise', look: 'down', fete: 'once' }];
  for (let seed = 0; seed < 240; seed += 1) checkedGame(seed, 2 + (seed % 3), rulesets[seed % rulesets.length]);
});
