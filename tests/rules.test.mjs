// The rules, v1, checked by number. First the five worked examples.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNT, applyAction, feteForecast, getConfig, getValidActions, scorePlants, setPause, standings, stored, viewOf, whyNot,
} from '../src/engine/index.js';
import {
  ALAN, AVI, CHARLES, GRAIN, HAR, JEAN, LORETTA, MARBLE, ORA, SCU, act, deciding, feature, game, give, ids, only, plinth, played, stage, statue, types,
} from './helpers.mjs';

const eq = assert.deepEqual;
const setPoints = getConfig(2).setPoints;

// ------------------------------------------------------- 15: worked examples

test('Example 1: a normal turn', () => {
  let s = game(4, { first: JEAN });
  give(s, JEAN, { goods: [1, 2, 1, 1], ducats: 1, influence: 6, points: 10 });
  plinth(s, JEAN, 'GS-SCU-L1');
  s.boats[AVI] = 2;
  assert.equal(viewOf(s, SCU), 17);
  ({ s } = act(s, 'play:lay:2:up'));
  eq([s.players[JEAN].goods, s.players[JEAN].influence], [[1, 2, 1, 2], 8]); // help and home side
  let log;
  ({ s, log } = act(s, 'build:lay:GS-SCU-M1'));
  const jean = s.players[JEAN];
  eq([jean.goods, jean.ducats, jean.influence, jean.points], [[1, 0, 1, 2], 0, 5, 12]);
  eq([viewOf(s, SCU), s.boats[AVI], only(log, 'boatSailed').length], [15, 4, 0]);
  eq(ids(s), ['end', 'second', 'swap']); // 5 Influence would buy a second card
  ({ s } = act(s, 'end'));
  eq([s.turn.seat, stored(s.players[JEAN])], [ALAN, 4]);
});

test('Example 2: a boat sails', () => {
  let s = game(3, { first: LORETTA });
  s.boats[ORA] = 2;
  stage(s, CHARLES, 'LS-ORA-2', 'LS-ORA-5');
  stage(s, ALAN - 1, 'LS-ORA-3'); // Alan has the third seat here
  give(s, LORETTA, { goods: [0, 1, 3, 1], influence: 4 });
  give(s, CHARLES, { goods: [1, 1, 1, 1] });
  give(s, 2, { goods: [2, 2, 2, 2] });
  let log;
  ({ s, log } = act(s, 'play:peacock:1:up', `build:peacock:${s.admirerUp[AVI * 3]}`));
  eq([s.players[LORETTA].goods, s.players[LORETTA].influence, s.players[LORETTA].peacocks], [[0, 1, 1, 1], 6, [2, 1, 2, 2]]);
  const [sailing] = only(log, 'boatSailed');
  eq(sailing.payments.map((one) => [one.seat, one.space]), [[CHARLES, 'LS-ORA-5'], [2, 'LS-ORA-3'], [CHARLES, 'LS-ORA-2'], [CHARLES, 'LS-ORA-5']]);
  eq([sailing.lost, s.boats[ORA]], [0, 0]);
  eq([s.players[CHARLES].goods, s.players[2].goods], [[1, 1, 4, 1], [2, 2, 3, 2]]);
  ({ s } = act(s, 'end'));
  eq([deciding(s), s.stack.at(-1).seat], ['discard', 2]); // Alan chooses on Loretta's turn
  ({ s } = act(s, 'discard:2'));
  eq([stored(s.players[2]), s.boats], [8, [0, 0, 0, 0]]);
});

test('Example 3: a Rest', () => {
  let s = game(4, { first: CHARLES });
  give(s, CHARLES, { goods: [0, 1, 0, 2], influence: 5, favour: 1, points: 30, peacocks: [2, 1, 0, 2], guest: 2 });
  give(s, ALAN, { influence: 7 });
  played(s, CHARLES, { gather: AVI, lay: SCU, landing: HAR });
  s.sundial.done = 4;
  s.tokens[0] = ['FT-POINTS'];
  feature(s, ALAN, 'FS-SCU-M1', 'GF-ARBOUR-M');
  feature(s, CHARLES, 'FS-HAR-L1', 'GF-FOUNTAIN-L');
  feature(s, COUNT, 'FS-ORA-L1', 'GF-POTTING-SHED-L');
  ({ s } = act(s, 'rest', 'good:2', 'good:2'));
  eq([s.players[CHARLES].influence, s.players[CHARLES].favour, s.players[CHARLES].hand.length], [8, 2, 6]);
  ({ s } = act(s, 'stop:FS-SCU-M1'));
  eq([s.players[CHARLES].influence, s.players[ALAN].influence], [10, 8]);
  ({ s } = act(s, 'stop:FS-HAR-L1', 'stop:FS-ORA-L1'));
  const charles = s.players[CHARLES];
  eq([charles.goods, charles.influence, charles.favour, charles.points, charles.guest], [[1, 1, 2, 2], 9, 3, 34, 1]);
  eq([s.sundial.done, s.sundial.fete, s.turn.seat], [5, 0, LORETTA]);
});

test('Example 4: a fête', () => {
  let s = game(4, { first: LORETTA });
  statue(s, CHARLES, 'GS-ORA-L1', 'GS-SCU-L1');
  statue(s, LORETTA, 'GS-AVI-L1', 'GS-HAR-L1');
  statue(s, JEAN, 'GS-HAR-L2', 'GS-SCU-L2', 'GS-ORA-L2');
  statue(s, ALAN, 'GS-ORA-M1', 'GS-AVI-L2');
  plinth(s, COUNT, 'GS-AVI-L3', 'GS-AVI-M1', 'GS-SCU-L3', 'GS-SCU-L4', 'GS-SCU-M1', 'GS-SCU-M2',
    'GS-HAR-L3', 'GS-HAR-L4', 'GS-HAR-M1', 'GS-HAR-M2', 'GS-HAR-M3', 'GS-HAR-U1', 'GS-HAR-U2');
  eq([0, 1, 2, 3].map((side) => viewOf(s, side)), [12, 9, 4, 0]);
  [5, 3, 8, 2].forEach((favour, seat) => give(s, seat, { favour }));
  s.sundial = { done: 5, fete: 1, last: null };
  played(s, LORETTA, { gather: ORA, lay: AVI });
  let log;
  ({ s, log } = act(s, 'rest'));
  eq(s.players.map((p) => p.points), [17, 12, 28, 21]);
  eq(s.players.map((p) => p.sources.rhododendron), [17, 12, 28, 21]);
  eq(only(log, 'statueScored').filter((one) => one.seat === JEAN).map((one) => [one.side, one.points, one.uses]), [[ORA, 12, 'view'], [SCU, 8, 'favour'], [HAR, 8, 'favour']]);
  eq([s.sundial.done, s.sundial.fete], [0, 2]);
  eq([0, 1, 2, 3].map((side) => viewOf(s, side)), [12, 9, 4, 0]); // 13.4
});

test('Example 5: plants and Ambassadors at the end', () => {
  const plants = [1, 0, 0, 0, 0, 2, 1, 3]; // Camphor, 2 Lemon, Rose, 3 Box
  const { points, sets } = scorePlants(plants, setPoints);
  assert.equal(points, 14);
  eq(sets.map((one) => one.points).sort((a, b) => b - a), [10, 3, 1]);
  let s = game(4, { first: JEAN });
  s.phase = 'last';
  s.lastLeft = [];
  s.sundial.fete = 3;
  give(s, JEAN, { plants, admirers: ['AD-ORA-A1'], influence: 0 });
  for (const id of ['FS-ORA-L1', 'FS-ORA-L2', 'FS-AVI-L1', 'FS-HAR-L1']) feature(s, JEAN, id, 'GF-FOUNTAIN-L');
  ({ s } = act(s, 'play:gather:0:up'));
  eq([s.phase, s.players[JEAN].points, s.players[JEAN].sources.plants, s.players[JEAN].sources.ambassadors], ['over', 26, 14, 12]);
  eq(getValidActions(s), []);
});

// ------------------------------------------------------------ 5 and 6: turns

test('5.3 Rest after 2 to 4 cards; with 4 it is compulsory', () => {
  const s = game(2);
  assert.equal(whyNot(s, 'rest').text, 'You may Rest after 2 cards. You have played 0.');
  played(s, 0, { gather: ORA });
  assert.equal(whyNot(s, { type: 'rest' }).code, 'tooSoon');
  played(s, 0, { lay: AVI });
  assert.ok(ids(s).includes('rest'));
  played(s, 0, { raise: SCU, feature: HAR });
  eq(getValidActions(s).filter((a) => a.type !== 'swap').map((a) => a.id), ['rest']);
});

test('5.3 a Rest with 4 cards played is taken automatically', () => {
  let s = game(2);
  give(s, 1, { goods: [0, 0, 0, 0] });
  played(s, 1, { gather: ORA, lay: AVI, raise: SCU, feature: HAR });
  let log;
  ({ s, log } = act(s, 'play:gather:0:up'));
  assert.ok(only(log, 'chose').some((one) => one.auto && one.choice.type === 'rest'));
  eq([s.turn.seat, s.players[1].rests, s.players[1].hand.length], [0, 1, 6]);
});

test('6.1 one card to a side until you Rest', () => {
  const s = game(2);
  played(s, 0, { gather: ORA });
  assert.equal(whyNot(s, 'play:feature:0:down').text, 'You have already played Gather to the Orangery. It opens again when you Rest.');
  assert.equal(whyNot(s, 'play:gather:1:up').code, 'card');
});

test('6.1 step 2: help from bare plinths, at most 2, for any card, face up or down', () => {
  const s = game(4);
  plinth(s, 0, 'GS-ORA-L1', 'GS-ORA-L2', 'GS-ORA-L3');
  statue(s, 0, 'GS-AVI-L1');
  give(s, 0, { goods: [0, 0, 0, 0], influence: 0 });
  eq(act(s, 'play:gather:0:up').s.players[0].goods, [0, 0, 5, 0]); // 2 of help, 3 from the card
  eq(act(s, 'play:lay:0:down').s.players[0].goods, [0, 0, 2, 0]); // 6.10
  eq(act(s, 'play:gather:1:up').s.players[0].goods, [0, 3, 0, 0]); // a statue does not help
});

test('6.1, 6.8 home side Influence only face up', () => {
  const s = game(2);
  give(s, 0, { influence: 0, goods: [3, 3, 3, 3] });
  const home = { lay: SCU, feature: ORA, peacock: AVI, landing: HAR };
  for (const [card, side] of Object.entries(home)) {
    const up = only(act(s, `play:${card}:${side}:up`).log, 'influence').filter((one) => one.source === 'home');
    eq(up.map((one) => one.amount), [2], card);
    eq(only(act(s, `play:${card}:${side}:down`).log, 'influence').map((one) => one.source), ['audience'], card);
    eq(only(act(s, `play:${card}:${(side + 1) % 4}:up`).log, 'influence'), [], card);
  }
  eq(only(act(s, 'play:gather:2:up').log, 'influence'), []);
});

test('C3: face up only if you can pay and do it', () => {
  const s = game(2);
  give(s, 0, { goods: [1, 0, 1, 1], influence: 0 });
  assert.equal(whyNot(s, 'play:lay:0:up').text, 'Laying a plinth on the Lower Terrace at the Orangery costs 1 soil and 1 marble. You have 1 soil, 1 grain and 1 timber: 1 good short.');
  assert.ok(ids(s).includes('play:lay:0:down'));
  assert.equal(whyNot(s, 'play:raise:0:up').text, 'You have no bare plinth on the Lower Terrace of the Orangery.');
  assert.throws(() => applyAction(s, 'play:lay:0:up'), /1 good short/);
});

test('6.1 step 5: a second card for 5 Influence, once, and not after 4 cards', () => {
  let s = game(2);
  give(s, 0, { influence: 10 });
  ({ s } = act(s, 'play:gather:0:up', 'second'));
  eq([s.players[0].influence, types(s).includes('rest')], [5, false]);
  ({ s } = act(s, 'play:lay:1:down', 'done'));
  assert.equal(s.turn.seat, 1);
  s = game(2);
  give(s, 0, { influence: 4 });
  assert.equal(act(s, 'play:gather:0:up').s.turn.seat, 1); // too little: the turn ends by itself
  s = game(2);
  give(s, 0, { influence: 16 });
  played(s, 0, { lay: ORA, raise: AVI, feature: SCU });
  assert.equal(act(s, 'play:gather:3:up').s.turn.seat, 1);
});

test('6.1 step 5: the second card may use goods a boat has just paid', () => {
  let s = game(2);
  stage(s, 0, 'LS-AVI-3');
  s.boats[AVI] = 2;
  give(s, 0, { goods: [1, 1, 0, 0], influence: 5 });
  ({ s } = act(s, 'play:lay:0:up')); // the third marble fills the boat
  eq(s.players[0].goods, [0, 2, 0, 0]);
  ({ s } = act(s, 'second'));
  assert.ok(ids(s).includes('play:lay:2:down') === false);
  ({ s } = act(s, 'play:gather:3:up'));
  eq(s.players[0].goods, [3, 2, 0, 0]);
});

test('6.4, 6.5 prices, for every side, job and terrace', () => {
  const cfg = getConfig(2);
  const good = { lay: 1, raise: 1, feature: 0, peacock: 2, landing: 3 };
  const check = (price, side, job, terrace) => {
    const want = [0, 0, 0, 0];
    want[side] += 1; // the Orangery charges soil, the Aviary ... see 3.2
    const charges = [0, 2, 1, 3];
    want[side] -= 1;
    want[charges[side]] += 1;
    want[good[job]] += terrace + 1;
    eq(price, want, `${job} ${side} ${terrace}`);
  };
  for (const one of cfg.plinths) { check(one.layPrice, one.side, 'lay', one.terrace); check(one.raisePrice, one.side, 'raise', one.terrace); }
  for (const one of cfg.features) check(one.price, one.side, 'feature', one.terrace);
  for (const one of cfg.stages) check(one.price, one.side, 'landing', one.terrace);
  for (const one of Object.values(cfg.admirers)) check(one.price, one.side, 'peacock', one.terrace);
});

test('6.6, 6.7 terraces: 3 Influence for each one skipped', () => {
  const s = game(4);
  give(s, 0, { goods: [8, 8, 8, 8], influence: 16 });
  const extras = () => Object.fromEntries(['lay', 'feature', 'peacock', 'landing'].map((job) => {
    const at = act(s, `play:${job}:0:up`).s;
    return [job, [0, 1, 2].map((t) => getValidActions(at).find((a) => a.type === 'build' && a.terrace === t).influence)];
  }));
  eq(extras(), { lay: [0, 3, 6], feature: [0, 3, 6], peacock: [0, 3, 6], landing: [0, 3, 6] });
  statue(s, 0, 'GS-AVI-L1');
  eq(extras().landing, [0, 0, 3]);
  statue(s, 0, 'GS-AVI-M1');
  eq(extras().lay, [0, 0, 0]);
  plinth(s, 0, 'GS-ORA-U1');
  s.statue.fill(0);
  const raise = act(s, 'play:raise:0:up');
  assert.equal(raise.s.players[0].influence, 10); // only one place: 6 extra, even on your own plinth
});

test('6.9 an Audience: 3 Influence, then a plant and a gift, each once, in either order', () => {
  let s = game(2);
  s.nursery = ['RP-CAMPHOR', 'RP-PALM', 'RP-MAGNOLIA', 'RP-LEMON', 'RP-ROSE'];
  give(s, 0, { goods: [3, 0, 0, 0], influence: 0 });
  ({ s } = act(s, 'play:lay:3:down'));
  eq(types(s), ['plant', 'gift', 'done', 'swap']);
  assert.equal(whyNot(s, 'plant:0').text, 'This plant costs 4 Influence. You have 3.');
  const giftFirst = act(s, 'gift').s;
  eq([giftFirst.players[0].favour, giftFirst.boats, types(giftFirst)], [1, [0, 0, 0, 3], ['plant', 'done']]);
  const { s: after, log } = act(s, 'plant:1', 'gift');
  eq([after.players[0].plants[1], after.players[0].influence, after.players[0].favour], [1, 0, 1]);
  assert.equal(only(log, 'boatSailed').length, 1); // 6.10: the gift loaded 3 soil
});

test('6.3 storehouses are checked for everyone, clockwise, and discards load nothing', () => {
  let s = game(3, { first: 1 });
  give(s, 0, { goods: [3, 3, 3, 0] });
  give(s, 1, { goods: [3, 3, 0, 0] });
  give(s, 2, { goods: [9, 0, 0, 0], ducats: 1, influence: 0 });
  ({ s } = act(s, 'play:gather:0:up'));
  eq([deciding(s), s.stack.at(-1).seat, ids(s)], ['discard', 1, ['discard:0', 'discard:1', 'discard:2', 'swap']]);
  ({ s } = act(s, 'discard:0'));
  eq([s.stack.at(-1).seat, s.stack.at(-1).over], [2, 2]);
  ({ s } = act(s, 'discard:ducat', 'discard:0')); // not automatic: a swap is possible (Dean, 31/12/2026)
  eq([s.players[2].goods, s.stack.at(-1).seat], [[8, 0, 0, 0], 0]);
  ({ s } = act(s, 'discard:0'));
  eq([s.boats, s.turn.seat], [[0, 0, 0, 0], 2]);
});

test('6.3, 8.3 a swap before a discard, on your own turn: as often as you like, and it loads nothing', () => {
  let s = game(2);
  give(s, 0, { goods: [8, 0, 0, 0], influence: 0 });
  ({ s } = act(s, 'play:gather:3:up')); // 11 soil, one kind only, and still a choice
  eq([deciding(s), s.stack.at(-1).over, ids(s)], ['discard', 3, ['discard:0', 'swap']]);
  let log;
  ({ s, log } = act(s, 'swap'));
  eq([deciding(s), s.stack.at(-1).over, s.players[0].goods, s.players[0].ducats], ['discard', 1, [8, 0, 0, 0], 1]);
  eq([only(log, 'loaded'), s.boats], [[], [0, 0, 0, 0]]);
  const discarded = act(s, 'discard:0').s;
  eq([discarded.players[0].goods, discarded.players[0].ducats, discarded.turn.seat], [[7, 0, 0, 0], 1, 1]);
  ({ s, log } = act(s, 'swap', 'give:3,0,0,0,0'));
  eq([s.players[0].goods, s.players[0].ducats, s.turn.seat, only(log, 'discarded').length], [[5, 0, 0, 0], 2, 1, 0]); // nothing over 8: on with the game
});

test('6.3, 8.3 a swap before a discard on a rival\'s turn, for that player only, whatever the pause setting', () => {
  for (const pause of ['normal', 'quick', 'always']) {
    let s = game(3);
    give(s, 0, { goods: [0, 0, 0, 0], influence: 0 });
    give(s, 1, { goods: [4, 5, 0, 0], pause, tools: ['GT-SHEARS'], influence: 9 });
    give(s, 2, { goods: [9, 0, 0, 0], pause });
    ({ s } = act(s, 'play:gather:0:up'));
    eq([s.turn.seat, s.stack.at(-1).seat, ids(s)], [0, 1, ['discard:0', 'discard:1', 'swap']], pause); // and no tool
    assert.ok(whyNot(s, 'tool:GT-SHEARS'));
    ({ s } = act(s, 'swap', 'give:1,2,0,0,0'));
    eq([s.players[1].goods, s.players[1].ducats, s.stack.at(-1).seat, ids(s)], [[3, 3, 0, 0], 1, 2, ['discard:0', 'swap']], pause); // clockwise
    ({ s } = act(s, 'swap'));
    eq([s.players[2].goods, s.players[2].ducats, s.turn.seat, s.boats], [[6, 0, 0, 0], 1, 1, [0, 0, 0, 0]], pause);
  }
});

test('6.3 no garden tool once storehouses are checked; the same after a Rest', () => {
  let s = game(2);
  give(s, 0, { goods: [3, 3, 3, 3], influence: 9, tools: ['GT-SHEARS'], pause: 'quick' });
  const card = act(s, 'play:gather:0:up', 'end').s;
  eq([deciding(card), types(card), whyNot(card, 'tool:GT-SHEARS').code], ['discard', ['discard', 'swap'], 'now']);
  played(s, 0, { gather: ORA, lay: AVI });
  ({ s } = act(s, 'rest'));
  eq([deciding(s), types(s)], ['discard', ['discard', 'swap']]);
});

// ------------------------------------------------------------- 7: the cards

test('7.2 Gather takes 3 and costs nothing', () => {
  const s = game(2);
  give(s, 0, { goods: [0, 0, 0, 0], influence: 0 });
  const gains = [2, 1, 3, 0]; // 3.2: grain, marble, timber, soil
  for (const side of [0, 1, 2, 3]) {
    const want = [0, 0, 0, 0];
    want[gains[side]] = 3;
    eq(act(s, `play:gather:${side}:up`).s.players[0].goods, want);
  }
});

test('7.3 laying scores the number and lowers the view for good', () => {
  const s = game(4);
  statue(s, 0, 'GS-AVI-M1');
  give(s, 0, { goods: [8, 8, 8, 8], influence: 0 });
  for (const [space, value] of [['GS-ORA-L1', 3], ['GS-ORA-M1', 2], ['GS-ORA-U1', 1]]) {
    let next = act(s, 'play:lay:0:up', `build:lay:${space}`).s;
    if (deciding(next) === 'pay') next = act(next, getValidActions(next)[0].id).s;
    eq([next.players[0].points, next.players[0].sources.plinths, viewOf(next, ORA), next.players[0].plinths], [value, value, 20 - value, 6]);
  }
});

test('7.3 any space of the terrace may be named', () => {
  const s = game(4);
  give(s, 0, { goods: [8, 8, 8, 8] });
  const at = act(s, 'play:lay:0:up').s;
  assert.equal(act(at, 'build:lay:GS-ORA-L3').s.plinthOwner[2], 0);
  assert.equal(act(at, { type: 'build', job: 'lay', space: 'GS-ORA-L4' }).s.plinthOwner[3], 0);
});

test('7.4 raising needs your own bare plinth, gains favour, and does not change the view', () => {
  const s = game(4);
  give(s, 0, { goods: [8, 8, 8, 8], influence: 9 });
  plinth(s, 1, 'GS-ORA-L1');
  statue(s, 0, 'GS-ORA-L2');
  assert.equal(whyNot(s, 'play:raise:0:up').code, 'space');
  for (const [space, favour] of [['GS-SCU-L1', 0], ['GS-SCU-M1', 2], ['GS-SCU-U1', 4]]) {
    const one = structuredClone(s);
    plinth(one, 0, space);
    const view = viewOf(one, SCU);
    const { s: after } = act(one, 'play:raise:2:up');
    eq([after.players[0].favour, viewOf(after, SCU), after.players[0].statues], [favour, view, 4]);
  }
});

test('7.5 a feature: same terrace, pennant, reward at once, display refilled', () => {
  let s = game(4);
  give(s, 0, { goods: [2, 0, 1, 0], influence: 0 });
  s.display[0] = ['GF-FOUNTAIN-L', 'GF-FOUNTAIN-L', 'GF-ARBOUR-L'];
  s.tilePiles[0] = ['GF-DOVECOTE-L'];
  ({ s } = act(s, 'play:feature:1:up'));
  eq(getValidActions(s).filter((a) => a.type === 'build').map((a) => a.tile), ['GF-FOUNTAIN-L', 'GF-ARBOUR-L']);
  ({ s } = act(s, 'build:feature:GF-FOUNTAIN-L:FS-AVI-L2'));
  eq([s.players[0].points, deciding(s), s.featureTile[6], s.featureOwner[6]], [1, 'pennant', 'GF-FOUNTAIN-L', 0]);
  eq(s.display[0], ['GF-DOVECOTE-L', 'GF-FOUNTAIN-L', 'GF-ARBOUR-L']);
  ({ s } = act(s, 'pennant:4'));
  eq([s.players[0].pennants, s.turn.seat], [[1, 1, 1, 1, 0, 1, 1, 1, 1], 1]);
});

test('7.5 an empty pile leaves a gap; no tile of a terrace, no feature there', () => {
  let s = game(4);
  give(s, 0, { goods: [8, 8, 8, 8], influence: 0 });
  s.display[0] = ['GF-FOUNTAIN-L', null, null];
  s.tilePiles[0] = [];
  const next = act(s, 'play:feature:1:up', 'pennant:0').s;
  eq(next.display[0], [null, null, null]);
  s = game(4);
  s.display[0] = [null, null, null];
  give(s, 0, { goods: [1, 0, 1, 0], influence: 0 }); // enough for the Lower Terrace, where no tile is left
  assert.equal(whyNot(s, 'play:feature:1:up').code, 'terrace');
});

test('7.6 a peacock leaves the column of the side, and needs an admirer', () => {
  let s = game(2);
  give(s, 0, { goods: [8, 8, 8, 8], peacocks: [0, 2, 2, 2], influence: 0 });
  assert.equal(whyNot(s, 'play:peacock:0:up').text, 'Both peacocks have left your Orangery column.');
  s.admirerUp[HAR * 3] = null;
  assert.equal(whyNot(s, 'play:peacock:3:up').code, 'terrace'); // only higher ones are left
  const up = s.admirerUp[SCU * 3];
  const next = s.admirerPiles[SCU * 3].at(-1);
  ({ s } = act(s, 'play:peacock:2:up'));
  eq([s.players[0].admirers, s.players[0].peacocks, s.admirerUp[SCU * 3]], [[up], [0, 2, 1, 2], next]);
});

test('7.7 any empty stage; 1, 3 or 5 points', () => {
  const s = game(2);
  statue(s, 0, 'GS-AVI-M1');
  stage(s, 1, 'LS-ORA-2');
  give(s, 0, { goods: [8, 8, 8, 8], influence: 0 });
  const at = act(s, 'play:landing:0:up').s;
  eq(getValidActions(at).filter((a) => a.type === 'build').map((a) => [a.number, a.points]), [[1, 1], [3, 1], [4, 3], [5, 3], [6, 5]]);
  assert.equal(whyNot(at, 'build:landing:LS-ORA-2').text, 'Stage 2 to Arona is taken.');
  const { s: after } = act(at, 'build:landing:LS-ORA-6');
  eq([after.players[0].sources.stages, after.stageOwner[5]], [5, 0]);
});

test('2.4 no piece, no build', () => {
  const s = game(2);
  give(s, 0, { goods: [8, 8, 8, 8], plinths: 0, pennants: Array(9).fill(0), influence: 9 });
  assert.equal(whyNot(s, 'play:lay:0:up').text, 'You have no plinths left.');
  assert.equal(whyNot(s, 'play:feature:0:up').text, 'You have no pennants left.');
  assert.equal(whyNot(s, 'play:landing:0:up').text, 'You have no pennants left.');
  plinth(s, 0, 'GS-ORA-L1');
  give(s, 0, { statues: 0 });
  assert.equal(whyNot(s, 'play:raise:0:up').text, 'You have no statues left.');
});

// ----------------------------------------------------------- 8 and 9: goods

test('8.1, 8.4, 8.5 ducats stand for goods and load nothing; the player chooses when there is a choice', () => {
  let s = game(4);
  give(s, 0, { goods: [1, 1, 0, 0], ducats: 1, influence: 0 });
  ({ s } = act(s, 'play:lay:0:up'));
  eq(getValidActions(s).filter((a) => a.type === 'pay').map((a) => [a.goods, a.ducats]), [[[1, 1, 0, 0], 0], [[1, 0, 0, 0], 1], [[0, 1, 0, 0], 1]]);
  const { s: after } = act(s, 'pay:0,1,0,0,1');
  eq([after.boats, after.players[0].goods, after.players[0].ducats], [[0, 1, 0, 0], [1, 0, 0, 0], 0]);
});

test('8.3 swap any 3 goods for a ducat, which loads nothing', () => {
  let s = game(2);
  give(s, 0, { goods: [6, 0, 0, 0], influence: 0 });
  assert.ok(ids(s).includes('play:lay:1:up')); // two swaps would pay for it
  ({ s } = act(s, 'swap')); // only soil to give, so it is automatic
  eq([s.players[0].goods, s.players[0].ducats, s.boats], [[3, 0, 0, 0], 1, [0, 0, 0, 0]]);
  ({ s } = act(s, 'play:lay:1:up')); // now only the second swap and then the payment are possible
  eq([s.players[0].goods, s.players[0].ducats, s.boats, s.players[0].points], [[0, 0, 0, 0], 0, [0, 0, 0, 0], 3]);
});

test('8.3 a swap may not make the card in play impossible', () => {
  let s = game(2);
  give(s, 0, { goods: [1, 1, 0, 0], ducats: 1, influence: 0 });
  ({ s } = act(s, 'play:lay:0:up'));
  assert.equal(deciding(s), 'pay');
  assert.equal(ids(s).includes('swap'), false);
  assert.equal(whyNot(s, 'swap').code, 'job');
});

test('9.1 to 9.5 a full boat sails; what is over stays aboard; it can sail twice', () => {
  let s = game(2);
  statue(s, 0, 'GS-AVI-M1');
  s.boats[SCU] = 2;
  give(s, 0, { goods: [0, 0, 0, 4], influence: 0 });
  let log;
  ({ s, log } = act(s, 'play:landing:3:up', 'build:landing:LS-HAR-6', 'pennant:0')); // 4 timber on top of 2
  eq([only(log, 'boatSailed').map((one) => [one.side, one.lost, one.payments.length]), s.boats[SCU]], [[[SCU, 3, 0], [SCU, 3, 0]], 0]);
});

test('9.2 order: Stresa, Pallanza, Arona, Locarno', () => {
  let s = game(2);
  s.boats = [3, 4, 5, 3];
  give(s, 0, { influence: 0 });
  let log;
  ({ s, log } = act(s, 'play:gather:0:up'));
  eq(only(log, 'boatSailed').map((one) => one.side), [HAR, AVI, ORA, SCU]);
  eq(s.boats, [0, 1, 2, 0]);
});

test('9.4 the farthest stage gets one more; a short load runs out before the near stages', () => {
  const run = (players, ...stages) => {
    const s = game(players);
    s.players.forEach((p) => { p.goods = [0, 0, 0, 0]; p.influence = 0; });
    stages.forEach(([seat, id]) => stage(s, seat, id));
    s.boats[ORA] = s.players.length + 1;
    const { s: after, log } = act(s, 'play:gather:1:up');
    return [after.players.map((p) => p.goods[GRAIN]), only(log, 'boatSailed')[0].lost];
  };
  eq(run(4, [1, 'LS-ORA-1'], [0, 'LS-ORA-6']), [[2, 1, 0, 0], 2]);
  eq(run(2, [1, 'LS-ORA-1'], [1, 'LS-ORA-2'], [0, 'LS-ORA-3'], [0, 'LS-ORA-4']), [[2, 1], 0]);
  eq(run(2, [1, 'LS-ORA-1']), [[0, 2], 1]);
});

// ------------------------------------------------------ 10: workshop board

test('10.2 a Rest pays each column used, by the peacocks that have left', () => {
  let s = game(4);
  give(s, 0, { influence: 0, peacocks: [2, 0, 2, 0], favour: 0 });
  played(s, 0, { gather: AVI, lay: HAR }); // the Orangery and Yard were not used
  ({ s } = act(s, 'rest', 'good:0', 'good:1'));
  eq([s.players[0].influence, s.players[0].goods, s.players[0].points, s.players[0].sources.workshop], [5, [2, 2, 1, 1], 3, 3]);
  s = game(4);
  give(s, 0, { influence: 0, peacocks: [0, 2, 0, 2] });
  s.nursery = ['RP-PALM', 'RP-PALM', 'RP-PALM', 'RP-PALM', 'RP-PALM'];
  played(s, 0, { gather: ORA, lay: SCU });
  ({ s } = act(s, 'rest', 'good:0', 'good:0'));
  eq(getValidActions(s).filter((a) => a.type === 'plant').map((a) => [a.slot, a.price]), [[0, 2], [1, 1], [2, 0], [3, 0], [4, 0]]);
  ({ s } = act(s, 'plant:0'));
  eq([s.players[0].influence, s.players[0].favour, s.players[0].plants[1]], [0, 1, 1]);
});

test('10.3 the second peacock takes a tool at once; with none left, 5 points', () => {
  let s = game(2);
  give(s, 0, { goods: [8, 8, 8, 8], peacocks: [2, 1, 2, 2], influence: 0 });
  const next = s.toolPile.at(-1);
  const [first] = s.toolsUp;
  let at = act(s, 'play:peacock:1:up').s;
  eq([deciding(at), types(at)], ['takeTool', ['takeTool']]);
  at = act(at, `takeTool:${first}`).s;
  eq([at.players[0].tools, at.toolsUp[0], at.toolsUp.length], [[first], next, 4]);
  s.toolsUp = [];
  eq(act(s, 'play:peacock:1:up').s.players[0].sources, { spare: 5 });
  give(s, 0, { peacocks: [2, 2, 2, 2] });
  eq(act(s, 'play:peacock:1:up').s.players[0].points, 0);
});

test('10.6 lines pay when emptied; a row and a column together pay both', () => {
  const build = (pennants, fields = {}) => {
    const s = game(2);
    give(s, 0, { goods: [0, 0, 1, 2], pennants, influence: 0, ...fields });
    return act(s, 'play:landing:1:up', 'build:landing:LS-AVI-3').s;
  };
  let s = act(build([0, 0, 1, 1, 1, 0, 1, 1, 1]), 'pennant:2').s; // row 1 and column 3 stays open
  eq([deciding(s), s.stack.at(-1).left], ['plant', 2]);
  s = act(s, 'plant:0', 'plant:0').s;
  assert.equal(s.players[0].plants.reduce((a, b) => a + b, 0), 2);
  s = act(build([1, 1, 0, 1, 0, 0, 1, 0, 1]), 'pennant:8').s; // column 3
  assert.equal(s.players[0].ducats, 2);
  s = act(build([1, 1, 0, 1, 0, 0, 1, 0, 1]), 'pennant:1').s; // column 2
  assert.equal(s.players[0].sources.pennants, 5);
  s = act(build([1, 0, 0, 0, 1, 1, 0, 1, 1]), 'pennant:0').s; // row 1 and column 1
  eq([s.players[0].influence, deciding(s)], [5, 'plant']);
});

test('10.7 to 10.11 free plinths and statues', () => {
  const build = (pennants, cell, change = () => {}) => {
    const s = game(2);
    give(s, 0, { goods: [0, 0, 1, 1], pennants, influence: 0 });
    change(s);
    return act(s, 'play:landing:1:up', 'build:landing:LS-AVI-3', `pennant:${cell}`);
  };
  const row3 = [1, 1, 1, 1, 1, 1, 1, 0, 0];
  const row2 = [1, 1, 1, 1, 0, 0, 1, 1, 1];
  let { s } = build(row3, 6);
  eq([deciding(s), s.players[0].influence], ['freePlinth', 5]);
  eq(getValidActions(s).filter((a) => a.type === 'freePlinth').map((a) => a.space), ['GS-ORA-L1', 'GS-AVI-L1', 'GS-SCU-L1', 'GS-HAR-L1']); // 10.8
  const laid = act(s, 'freePlinth:GS-SCU-L2').s;
  eq([laid.players[0].points, laid.players[0].plinths, laid.boats[AVI]], [1 + 3, 7, 0]);
  const not = act(s, 'skip').s;
  eq([not.players[0].points, not.players[0].influence], [1, 5]); // declined: nothing for it
  ({ s } = build(row3, 6, (one) => { one.players[0].plinths = 0; }));
  eq([s.players[0].sources.spare, s.players[0].influence], [5, 5]);
  ({ s } = build(row2, 3, (one) => plinth(one, 0, 'GS-SCU-U1', 'GS-ORA-L1'))); // 10.9: the Upper is allowed
  s = act(s, 'freeStatue:GS-SCU-U1').s;
  eq([s.players[0].favour, s.players[0].statues], [4, 5]);
  ({ s } = build(row2, 3));
  eq(s.players[0].sources.spare, 5); // 10.11: no bare plinth
});

test('10.10 a free statue wakes the Sculptors\' Yard admirers', () => {
  let s = game(2);
  plinth(s, 0, 'GS-ORA-L1');
  give(s, 0, { goods: [0, 0, 1, 1], pennants: [1, 1, 1, 1, 0, 0, 1, 1, 1], influence: 0, admirers: ['AD-SCU-N1'] });
  ({ s } = act(s, 'play:landing:1:up', 'build:landing:LS-AVI-3', 'pennant:3', 'freeStatue:GS-ORA-L1'));
  assert.equal(s.players[0].sources.admirers, 2);
});

// ---------------------------------------- 11: admirers, tools, favour, plants

const ready = (admirers, extra = {}) => {
  const s = game(2);
  give(s, 0, { goods: [3, 3, 3, 3], influence: 0, admirers, ...extra });
  return s;
};

test('11.4 the admirers that work when you do a job', () => {
  const jobs = {
    feature: ['ORA', (s) => act(s, 'play:feature:1:up')],
    peacock: ['AVI', (s) => act(s, 'play:peacock:3:up')],
    lay: ['SCU', (s) => act(s, 'play:lay:1:up')],
    landing: ['HAR', (s) => act(s, 'play:landing:1:up', 'build:landing:LS-AVI-3')],
  };
  for (const [job, [side, run]] of Object.entries(jobs)) {
    let s = ready([`AD-${side}-N1`]);
    s.display[0] = ['GF-POTTING-SHED-L', null, null];
    let after = run(s).s;
    if (deciding(after) === 'pennant') after = act(after, 'pennant:0').s;
    assert.equal(after.players[0].sources.admirers, side === 'SCU' ? 2 : 3, `${side}-N1`);
    s = ready([`AD-${side}-N2`]);
    s.display[0] = ['GF-POTTING-SHED-L', null, null];
    assert.equal(only(run(s).log, 'influence').filter((one) => one.source === 'admirers')[0].amount, 2, `${side}-N2`);
    s = ready([`AD-${side}-B1`]);
    s.display[0] = ['GF-POTTING-SHED-L', null, null];
    assert.equal(run(s).s.players[0].ducats, 1, `${side}-B1`);
    s = ready([`AD-${side}-N3`]);
    s.display[0] = ['GF-POTTING-SHED-L', null, null];
    after = run(s).s;
    if (deciding(after) === 'rewards') after = act(after, getValidActions(after).find((a) => a.effect === 'BUY_PLANT').id).s;
    eq([deciding(after), after.stack.at(-1).admirer], ['plant', `AD-${side}-N3`]);
  }
});

test('11.1 once a turn, 11.2 not on the card that brought it but on the next', () => {
  let s = ready([], { influence: 5 });
  s.admirerUp[HAR * 3] = 'AD-AVI-N1';
  ({ s } = act(s, 'play:peacock:3:up', 'build:peacock:AD-AVI-N1'));
  eq([s.players[0].admirers, s.players[0].points], [['AD-AVI-N1'], 0]);
  s = ready(['AD-SCU-N1'], { influence: 9, goods: [4, 4, 4, 4] });
  plinth(s, 0, 'GS-AVI-L1');
  ({ s } = act(s, 'play:raise:1:up', 'second', 'play:lay:0:up', 'build:lay:GS-ORA-L1'));
  assert.equal(s.players[0].sources.admirers, 2); // not 4
});

test('11.4 the Baroness: any player\'s turn, once a turn, with a stage on the route', () => {
  let s = game(2);
  give(s, 1, { admirers: ['AD-HAR-B2'], influence: 0 });
  give(s, 0, { influence: 0 });
  s.boats[ORA] = 6;
  assert.equal(act(s, 'play:gather:0:up').s.players[1].influence, 0);
  stage(s, 1, 'LS-ORA-1');
  assert.equal(act(s, 'play:gather:0:up').s.players[1].influence, 2); // two sailings
});

test('11.4 the Cavalier: statues help too, still at most 2', () => {
  const s = ready(['AD-SCU-B2'], { goods: [0, 0, 0, 0] });
  statue(s, 0, 'GS-ORA-L1', 'GS-ORA-L2');
  plinth(s, 0, 'GS-ORA-L3');
  assert.equal(act(s, 'play:gather:0:up').s.players[0].goods[GRAIN], 5);
  give(s, 0, { admirers: [] });
  assert.equal(act(s, 'play:gather:0:up').s.players[0].goods[GRAIN], 4);
});

test('11.4 the Baron: a second stop on one side of a stroll, at a different feature', () => {
  let s = ready(['AD-ORA-B2'], { influence: 2, goods: [0, 0, 0, 0] });
  feature(s, COUNT, 'FS-ORA-L1', 'GF-FOUNTAIN-L');
  feature(s, 0, 'FS-ORA-M1', 'GF-FOUNTAIN-M');
  feature(s, 0, 'FS-AVI-L1', 'GF-FOUNTAIN-L');
  feature(s, 0, 'FS-AVI-M1', 'GF-FOUNTAIN-M');
  played(s, 0, { gather: ORA, lay: AVI });
  ({ s } = act(s, 'rest', 'stop:FS-ORA-M1'));
  assert.equal(whyNot(s, 'stop:FS-ORA-M1').code, 'again');
  ({ s } = act(s, 'stop:FS-ORA-L1', 'stop:FS-AVI-M1'));
  eq([s.players[0].points, s.turn.seat], [5, 1]); // no second stop left for the Aviary
});

const withTool = (tool, extra = {}) => {
  const s = game(2);
  give(s, 0, { goods: [0, 0, 0, 0], influence: 6, tools: [tool], ...extra });
  return s;
};

test('11.7 each garden tool does what it says', () => {
  const check = (tool, result, extra) => {
    const { s } = act(withTool(tool, extra), `tool:${tool}`);
    eq(result.map((key) => s.players[0][key]), Object.values(extra.after));
  };
  check('GT-INVITATION', ['influence', 'favour'], { after: { i: 2, f: 1 } });
  check('GT-SHEARS', ['influence', 'points'], { after: { i: 3, p: 3 } });
  let s = act(withTool('GT-WATERING-CAN'), 'tool:GT-WATERING-CAN', 'good:1').s;
  eq([s.players[0].influence, s.players[0].goods], [3, [0, 1, 0, 0]]);
  s = act(withTool('GT-SEED-BOX'), 'tool:GT-SEED-BOX', 'plant:0').s; // 1, then 4 less 2
  eq([s.players[0].influence, s.players[0].plants.reduce((a, b) => a + b)], [3, 1]);
  s = act(withTool('GT-LEDGER', { goods: [1, 0, 0, 0] }), 'tool:GT-LEDGER').s;
  eq([s.players[0].influence, s.boats[HAR]], [9, 1]); // 11.10
  s = act(withTool('GT-LEDGER', { ducats: 1 }), 'tool:GT-LEDGER').s;
  eq([s.players[0].influence, s.boats], [9, [0, 0, 0, 0]]);
  s = withTool('GT-BOAT-HOOK');
  assert.equal(whyNot(s, 'tool:GT-BOAT-HOOK').text, 'Every boat is empty.');
  s.boats[AVI] = 1;
  s = act(s, 'tool:GT-BOAT-HOOK').s;
  eq([s.players[0].influence, s.players[0].goods, s.boats[AVI]], [4, [0, 1, 0, 0], 0]);
  s = withTool('GT-CRANE');
  s.boats = [1, 1, 0, 0];
  s = act(s, 'tool:GT-CRANE', 'offBoat:0', 'offBoat:1').s; // 11.8: one from each of two
  eq([s.players[0].influence, s.players[0].goods], [1, [0, 1, 1, 0]]);
});

test('11.7 once a turn; not on a Rest turn; and then a card must be played', () => {
  let s = withTool('GT-SHEARS', { influence: 12 });
  played(s, 0, { gather: ORA, lay: AVI });
  ({ s } = act(s, 'tool:GT-SHEARS'));
  assert.equal(whyNot(s, 'tool:GT-SHEARS').code, 'used');
  assert.equal(whyNot(s, 'rest').code, 'tool');
  give(s, 0, { admirers: ['AD-AVI-B2'] }); // the Viscount: one tool twice
  ({ s } = act(s, 'tool:GT-SHEARS'));
  eq([s.players[0].points, whyNot(s, 'tool:GT-SHEARS').code], [6, 'used']);
  s = withTool('GT-SHEARS');
  played(s, 0, { gather: ORA, lay: AVI, raise: SCU, feature: HAR });
  assert.equal(whyNot(s, 'tool:GT-SHEARS').code, 'mustRest');
});

test('11.7 the Wheelbarrow and the Hourglass work by themselves', () => {
  let s = withTool('GT-WHEELBARROW', { influence: 3 });
  s = act(s, 'play:gather:0:up', 'second').s;
  assert.equal(s.players[0].influence, 0);
  s = act(withTool('GT-HOURGLASS', { influence: 5 }), 'play:lay:0:down').s;
  assert.equal(s.players[0].influence, 10);
  s = act(s, 'done', 'second', 'play:raise:1:down').s; // once a turn
  eq([s.players[0].influence, deciding(s)], [8, 'audience']);
});

test('11.7, 11.8 a tool may stop a full boat sailing: the turn waits for it', () => {
  let s = withTool('GT-BOAT-HOOK', { influence: 4 });
  s.boats[ORA] = 3;
  ({ s } = act(s, 'play:gather:0:up'));
  assert.equal(deciding(s), 'boatsReady');
  let log;
  ({ s, log } = act(s, 'tool:GT-BOAT-HOOK'));
  eq([only(log, 'boatSailed').length, s.boats[ORA], s.players[0].goods[GRAIN]], [0, 2, 4]);
});

test('6.3 a boat filled by the Ledger after step 4 sails at the end of the turn', () => {
  let s = withTool('GT-LEDGER', { influence: 0, goods: [1, 0, 0, 0] });
  s.boats[HAR] = 2;
  ({ s } = act(s, 'play:gather:0:up'));
  assert.equal(deciding(s), 'more');
  let log;
  ({ s, log } = act(s, 'tool:GT-LEDGER', 'give:1,0,0,0,0'));
  assert.equal(only(log, 'boatSailed').length, 1);
});

test('11.9 the Lantern: one side, its stop, the gate, and no Sundial', () => {
  let s = withTool('GT-LANTERN', { guest: 3 });
  feature(s, 1, 'FS-HAR-L1', 'GF-FOUNTAIN-L');
  let log;
  ({ s, log } = act(s, 'tool:GT-LANTERN', 'stop:FS-HAR-L1'));
  eq([s.players[0].guest, s.players[0].favour, s.players[0].points, s.players[0].influence, s.players[1].influence], [0, 1, 1, 2, 6]);
  eq([only(log, 'sundialMoved').length, s.sundial.done], [0, 0]);
});

test('11.7 tools may pay for the card: a Watering can for a good, a Ledger for a terrace', () => {
  let s = withTool('GT-WATERING-CAN', { goods: [1, 0, 0, 0], influence: 3 });
  assert.ok(ids(s).includes('play:lay:0:up'));
  let log;
  ({ s, log } = act(s, 'play:lay:0:up')); // the only way on is the can, and marble: so all of it is automatic
  eq([s.players[0].points, s.players[0].influence], [3, 0]);
  eq(only(log, 'chose').filter((one) => one.auto).map((one) => one.choice.type).slice(0, 5), ['build', 'tool', 'good', 'pay', 'sail']);
  s = withTool('GT-LEDGER', { goods: [2, 2, 0, 1], influence: 0 });
  statue(s, 0, 'GS-ORA-L1');
  plinth(s, 1, 'GS-ORA-L2', 'GS-ORA-L3', 'GS-ORA-L4', 'GS-ORA-M1', 'GS-ORA-M2', 'GS-ORA-M3');
  give(s, 0, { goods: [2, 3, 0, 1] }); // the Upper: 1 soil, 3 marble and 3 Influence
  ({ s } = act(s, 'play:lay:0:up'));
  eq(ids(s), ['give:1,0,0,0,0', 'give:0,0,0,1,0']); // any good that can be spared
  ({ s } = act(s, 'give:0,0,0,1,0'));
  eq([s.players[0].points, s.players[0].influence, s.players[0].goods], [1, 0, [1, 0, 0, 0]]);
});

test('11.7 a tool may not make the card in play impossible', () => {
  let s = withTool('GT-SHEARS', { goods: [0, 4, 0, 0], influence: 4 });
  s.plinthOwner.forEach((_, i) => { if (i >= 18 && i < 22) s.plinthOwner[i] = COUNT; }); // the Yard's Lower Terrace is full
  s.players[0].pause = 'always';
  ({ s } = act(s, 'play:lay:2:up')); // 6 Influence: the Middle costs 3 extra, the Upper 6
  eq(whyNot(s, 'tool:GT-SHEARS'), null);
  give(s, 0, { influence: 5 });
  assert.equal(whyNot(s, 'tool:GT-SHEARS').code, 'job');
});

test('11.13 tokens at 3, 6 and 9: your choice, lower step first, nothing if none is left', () => {
  let s = game(4);
  plinth(s, 0, 'GS-SCU-U1');
  give(s, 0, { goods: [8, 8, 8, 8], influence: 6, favour: 2 });
  s.tokens = [['FT-POINTS', 'FT-GOODS'], ['FT-INFLUENCE', 'FT-PLANT'], []];
  ({ s } = act(s, 'play:raise:2:up'));
  eq([s.players[0].favour, deciding(s), s.stack.at(-1).step], [6, 'token', 0]);
  ({ s } = act(s, 'token:FT-POINTS'));
  eq([s.players[0].points, s.stack.at(-1).step], [3, 1]);
  ({ s } = act(s, 'token:FT-INFLUENCE'));
  eq([s.players[0].influence, s.tokens], [2 + 4, [['FT-GOODS'], ['FT-PLANT'], []]]);
});

test('11.11, 11.15 favour stops at 12 and Influence at 16', () => {
  let s = game(4);
  plinth(s, 0, 'GS-SCU-U1');
  give(s, 0, { goods: [8, 8, 8, 8], influence: 15, favour: 10 });
  let log;
  ({ s, log } = act(s, 'play:raise:2:up'));
  eq([s.players[0].favour, only(log, 'favour')[0].lost], [12, 2]);
  eq([only(log, 'influence')[0].amount, only(log, 'influence')[0].lost], [1, 1]);
});

test('11.19 to 11.21 the Nursery: prices, sliding, refilling and running out', () => {
  let s = game(2);
  s.nursery = ['RP-CAMPHOR', 'RP-PALM', 'RP-MAGNOLIA', 'RP-LEMON', 'RP-ROSE'];
  s.plantPile = ['RP-BOX'];
  give(s, 0, { influence: 0, goods: [0, 0, 0, 0] });
  ({ s } = act(s, 'play:lay:0:down', 'plant:2')); // price 2
  eq([s.nursery, s.players[0].influence], [['RP-BOX', 'RP-CAMPHOR', 'RP-PALM', 'RP-LEMON', 'RP-ROSE'], 1]);
  give(s, 1, { influence: 0, goods: [0, 0, 0, 0] });
  ({ s } = act(s, 'play:lay:0:down', 'plant:4'));
  eq(s.nursery, [null, 'RP-BOX', 'RP-CAMPHOR', 'RP-PALM', 'RP-LEMON']);
});

// ------------------------------------------- 12 to 14: Rests, fêtes, the end

test('12.5 to 12.9 strolling: a stop costs 1, paid to its owner; the gate pays favour', () => {
  let s = game(3);
  give(s, 0, { influence: 0, guest: 3, peacocks: [2, 2, 2, 2] });
  give(s, 2, { influence: 0 });
  feature(s, 2, 'FS-HAR-L1', 'GF-FOUNTAIN-L');
  feature(s, 2, 'FS-HAR-L2', 'GF-FOUNTAIN-L');
  played(s, 0, { gather: ORA, lay: AVI });
  ({ s } = act(s, 'rest', 'stop:FS-HAR-L1')); // one stop on a side
  eq([s.players[0].points, s.players[0].influence, s.players[2].influence, s.players[0].favour, s.players[0].guest], [1, 1, 1, 1, 1]);
});

test('12.4 the Sundial moves once for each Rest and a fête empties it', () => {
  let s = game(2);
  s.sundial.done = 2;
  played(s, 0, { gather: ORA, lay: AVI });
  let log;
  ({ s, log } = act(s, 'rest'));
  eq([only(log, 'feteStarted').map((one) => one.fete), s.sundial.done, s.sundial.fete], [[0], 0, 1]);
});

test('14.1 to 14.3 the fourth filling: one last turn each for the others, then the Lemon Fête', () => {
  let s = game(3, { first: 1 });
  s.sundial = { done: 3, fete: 3, last: null };
  statue(s, 1, 'GS-ORA-L1');
  for (const seat of [0, 1, 2]) give(s, seat, { influence: 0, goods: [0, 0, 0, 0] });
  played(s, 1, { gather: ORA, lay: AVI });
  played(s, 0, { gather: ORA, lay: AVI });
  let log;
  ({ s, log } = act(s, 'rest'));
  eq([only(log, 'feteStarted').length, s.phase, s.turn.seat, s.lastLeft], [0, 'last', 2, [0]]);
  ({ s } = act(s, 'play:gather:0:up'));
  assert.equal(s.turn.seat, 0);
  ({ s, log } = act(s, 'rest'));
  eq([only(log, 'sundialMoved').length, only(log, 'feteStarted').map((one) => one.fete), s.phase], [0, [3], 'over']);
  eq([s.players[1].sources.lemon, s.result.winners], [viewOf(s, ORA), [1]]);
});

test('14.5 sets: all different or all the same, at most 8', () => {
  const points = (...plants) => scorePlants([...plants, ...Array(8 - plants.length).fill(0)], setPoints).points;
  eq([points(), points(1), points(2), points(1, 1, 1)], [0, 1, 3, 6]);
  assert.equal(points(1, 1, 1, 1, 1, 1, 1, 1), 36);
  assert.equal(points(0, 0, 0, 0, 0, 0, 0, 8), 36);
  assert.equal(points(0, 0, 0, 0, 0, 0, 0, 9), 37); // C28
  assert.equal(points(2, 2), 6);
});

test('14.6 ties: statues, then favour, then shared', () => {
  const s = game(3);
  for (const seat of [0, 1, 2]) give(s, seat, { points: 50 });
  eq(standings(s).map((row) => row.rank), [1, 1, 1]);
  give(s, 2, { favour: 1 });
  eq(standings(s).map((row) => [row.seat, row.rank]), [[2, 1], [0, 2], [1, 2]]);
  statue(s, 1, 'GS-ORA-L1');
  eq(standings(s).map((row) => row.seat), [1, 2, 0]);
});

// ------------------------------------------------------------- asking the player

test('6.1, C5 the order of rewards is asked only when it matters', () => {
  let s = game(2);
  give(s, 0, { goods: [3, 3, 3, 3], influence: 2 });
  s.display[0] = ['GF-FLOWER-BED-L', null, null];
  ({ s } = act(s, 'play:feature:1:up'));
  eq([deciding(s), getValidActions(s).filter((a) => a.type === 'take').map((a) => a.effect)], ['rewards', ['BUY_PLANT', 'PENNANT']]);
  s = game(2);
  give(s, 0, { goods: [3, 3, 3, 3], influence: 2 });
  s.display[0] = ['GF-DOVECOTE-L', null, null];
  ({ s } = act(s, 'play:feature:1:up'));
  assert.equal(deciding(s), 'pennant');
});

test('setPause: "always" stops for swaps and tools, "quick" never for a tool alone', () => {
  const s = withTool('GT-SHEARS', { influence: 4 });
  assert.equal(deciding(act(s, 'play:gather:0:up').s), 'more');
  assert.equal(act(setPause(s, 0, 'quick'), 'play:gather:0:up').s.turn.seat, 1);
  const always = act(setPause(s, 0, 'always'), 'play:gather:0:up').s;
  eq([deciding(always), ids(always)], ['boatsReady', ['sail', 'swap', 'tool:GT-SHEARS']]);
  assert.equal(act(withTool('GT-WHEELBARROW', { influence: 0 }), 'play:gather:0:up').s.turn.seat, 1);
});

test('the forecast says what a fête would score and why', () => {
  const s = game(2);
  statue(s, 0, 'GS-ORA-L1');
  give(s, 0, { favour: 18 });
  const { statues, totals } = feteForecast(s);
  eq([statues[0].uses, statues[0].view, totals], ['favour', 17, [18, 0]]);
  assert.equal(MARBLE, 1);
});
