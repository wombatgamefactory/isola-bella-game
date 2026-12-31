// Every rule switch: the same position under the standard rules and with the
// switch on. Each test fails if the switch does nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNT, VARIANTS, feteForecast, getConfig, getValidActions, helpFor, viewOf } from '../src/engine/index.js';
import { AVI, HAR, ORA, SCU, act, deciding, feature, game, give, ids, only, plinth, played, stage, statue, types } from './helpers.mjs';

const eq = assert.deepEqual;
const tested = new Set();

/** Runs `measure` under each value of a switch and compares. */
function compare(code, expected, measure, players = 2) {
  test(`switch ${code}: ${Object.keys(expected).join(', ')}`, () => {
    for (const [value, want] of Object.entries(expected)) eq(measure({ [code]: value }, players), want, `${code}-${value}`);
    assert.notDeepEqual(...Object.values(expected).slice(0, 2));
  });
  Object.keys(expected).forEach((value) => tested.add(`${code}-${value}`));
}

compare('build', { off: [1, 0, ['lay', 'raise']], on: [0, 2, ['build']] }, (variants) => {
  const s = game(2, { variants });
  plinth(s, 0, 'GS-ORA-L1');
  give(s, 0, { goods: [4, 4, 4, 4] });
  const hand = s.players[0].hand;
  const kinds = new Set(getValidActions(s).filter((a) => a.type === 'play' && (a.as === 'lay' || a.as === 'raise')).map((a) => a.card));
  return [hand.filter((card) => card === 'lay').length, hand.filter((card) => card === 'build').length, [...kinds]];
});

test('switch build: two Build cards can lay twice in a cycle, or lay and raise', () => {
  let s = game(2, { variants: { build: 'on' } });
  give(s, 0, { goods: [3, 3, 3, 3], influence: 8 });
  ({ s } = act(s, 'play:build:lay:2:up', 'build:lay:GS-SCU-L1')); // at home at the Yard
  eq([s.players[0].influence, s.players[0].hand.filter((card) => card === 'build').length], [10, 1]);
  ({ s } = act(s, 'second', 'play:build:lay:0:up', 'build:lay:GS-ORA-L1'));
  eq([s.players[0].points, s.players[0].hand.includes('build')], [6, false]);
});

compare('rest', { 2: ['rest'], 3: [] }, (variants) => {
  const s = game(2, { variants });
  played(s, 0, { gather: ORA, lay: AVI });
  return ids(s).filter((id) => id === 'rest');
});

compare('guest', { off: [0, 0, 1, 2, 0], on: [0, 1, 2, 2, 0] }, (variants) => {
  const help = (guest, side, ...plinths) => {
    const s = game(4, { variants });
    give(s, 0, { guest });
    plinth(s, 0, ...plinths);
    return helpFor(s, 0, side).goods;
  };
  return [
    help(0, ORA), // at the gate: nowhere
    help(2, AVI), // it stands on the side it walked last
    help(2, AVI, 'GS-AVI-L1'),
    help(2, AVI, 'GS-AVI-L1', 'GS-AVI-L2'), // still at most 2
    help(0, HAR), // after the Harbour it is at the gate
  ];
});

compare('features', { off: [1, 1, 1], on: [2, 1, 2] }, (variants) => {
  let s = game(4, { variants });
  s.display[0] = ['GF-FOUNTAIN-L', null, null];
  const added = act(s, 'play:feature:1:up').s.players[0].points;
  s = game(2, { variants });
  give(s, 0, { influence: 8 });
  feature(s, COUNT, 'FS-ORA-L1', 'GF-FOUNTAIN-L'); // the Count's stay as printed
  feature(s, 1, 'FS-AVI-L1', 'GF-FOUNTAIN-L');
  played(s, 0, { gather: ORA, lay: AVI });
  s = act(s, 'rest', 'stop:FS-ORA-L1').s;
  const count = s.players[0].points;
  return [added, count, act(s, 'stop:FS-AVI-L1').s.players[0].points - count];
});

test('switch features: every reward is 1 more except the flower beds, and the text says so', () => {
  const std = getConfig(2).tiles;
  const better = getConfig(2, { features: 'on' }).tiles;
  for (const [id, tile] of Object.entries(better)) {
    const more = tile.name === 'Flower bed' ? 0 : 1;
    assert.equal(tile.amount, std[id].amount + more, id);
    if (more) assert.ok(tile.text.includes(String(tile.amount)), id);
  }
  assert.equal(better['GF-FOUNTAIN-L'].text, 'Score 2 points.');
});

const feteScores = (variants, change = () => {}) => {
  let s = game(4, { variants, first: 0 });
  statue(s, 0, 'GS-ORA-L1', 'GS-AVI-M1');
  plinth(s, COUNT, 'GS-ORA-L2', 'GS-ORA-L3', 'GS-ORA-L4', 'GS-ORA-M1', 'GS-ORA-M2', 'GS-ORA-U1'); // leaves 3 at the Orangery
  give(s, 0, { favour: 9 });
  give(s, 1, { favour: 4 });
  s.sundial.done = 5;
  played(s, 0, { gather: ORA, lay: AVI });
  change(s);
  const forecast = feteForecast(s).totals;
  ({ s } = act(s, 'rest'));
  const got = s.players.map((p) => (p.sources.camellia ?? 0) + (p.sources.favour ?? 0));
  eq(got, forecast); // the forecast is what is paid
  return got;
};
compare('fete', {
  floor: [9 + 18, 0, 0, 0], //  the Orangery sees 3, so favour of 9; the Aviary sees 18
  floor6: [6 + 18, 0, 0, 0],
  once: [3 + 18 + 9, 4, 0, 0], // favour once for everybody
}, (variants) => feteScores(variants));

compare('height', { off: [9 + 18, 0, 0, 0], on: [9 + 18 + 1, 0, 0, 0] }, (variants) => feteScores(variants));
test('switch height: 2 more on the Upper Terrace', () => {
  const s = game(4, { variants: { height: 'on' } });
  statue(s, 0, 'GS-ORA-U1');
  eq(feteForecast(s).statues.map((one) => [one.base, one.height, one.points]), [[19, 2, 21]]);
});

compare('look', { side: [17, 14, 14, 14], down: [9, 13, 14, 14] }, (variants) => {
  const s = game(4, { variants });
  statue(s, 0, 'GS-ORA-L1', 'GS-AVI-L1', 'GS-AVI-M1', 'GS-AVI-U1');
  const by = Object.fromEntries(feteForecast(s).statues.map((one) => [one.space, one.view]));
  return [by['GS-ORA-L1'], by['GS-AVI-M1'], by['GS-AVI-U1'], viewOf(s, AVI)]; // the marker shows the whole side
});

compare('walk', { stops: ['stroll', 2, 3], split: ['walk', 2, 2] }, (variants) => {
  let s = game(2, { variants });
  give(s, 0, { goods: [0, 0, 0, 0], influence: 0 });
  for (const id of ['FS-ORA-L1', 'FS-AVI-L1', 'FS-SCU-L1']) feature(s, 0, id, 'GF-FOUNTAIN-L');
  played(s, 0, { gather: ORA, lay: AVI, raise: SCU });
  ({ s } = act(s, 'rest'));
  const first = deciding(s);
  s = variants.walk === 'split'
    ? act(s, 'walk:2', 'stop:FS-AVI-L1').s // one stop where the walk ends, for double
    : act(s, 'stop:FS-ORA-L1', 'stop:FS-AVI-L1', 'walkOn').s;
  return [first, s.players[0].points, s.players[0].guest];
});
test('switch walk: 1 side up to the cards taken back, the gate pays on the way, the fee is paid once', () => {
  let s = game(2, { variants: { walk: 'split' } });
  give(s, 0, { goods: [0, 0, 0, 0], influence: 0, guest: 3 });
  feature(s, COUNT, 'FS-AVI-L1', 'GF-DOVECOTE-L');
  played(s, 0, { gather: ORA, lay: AVI, raise: SCU });
  ({ s } = act(s, 'rest'));
  eq(ids(s), ['walk:1', 'walk:2', 'walk:3']);
  ({ s } = act(s, 'walk:3', 'stop:FS-AVI-L1'));
  eq([s.players[0].guest, s.players[0].favour, s.players[0].goods, s.players[0].influence], [2, 1, [0, 0, 2, 0], 3 - 1]);
});

compare('lay', { marble: [[0, 1, 1, 0], 2, 0], soil: [[1, 0, 1, 0], 0, 2] }, (variants) => {
  const s = game(4, { variants });
  give(s, 0, { goods: [3, 3, 3, 3], influence: 0 });
  const paid = only(act(s, 'play:lay:1:up').log, 'spent')[0].goods;
  const home = (side) => only(act(s, `play:lay:${side}:up`).log, 'influence').filter((one) => one.source === 'home').reduce((n, one) => n + one.amount, 0);
  return [paid, home(SCU), home(ORA)];
});
test('switch lay: raising still costs marble; a Build card is at home by what it does', () => {
  const s = game(4, { variants: { lay: 'soil', build: 'on' } });
  plinth(s, 0, 'GS-AVI-L1', 'GS-SCU-L1');
  give(s, 0, { goods: [3, 3, 3, 3], influence: 0 });
  eq(only(act(s, 'play:build:raise:1:up').log, 'spent')[0].goods, [0, 1, 1, 0]);
  eq(only(act(s, 'play:build:raise:2:up').log, 'influence').map((one) => one.source), ['home']);
  eq(only(act(s, 'play:build:lay:2:up').log, 'influence'), []);
  eq(only(act(s, 'play:build:lay:0:up').log, 'influence').map((one) => one.source), ['home']);
});

compare('stages', { std: [1, 1, 1, 3, 3, 5], near: [3, 2, 1, 4, 3, 5] }, (variants) => {
  const s = game(2, { variants });
  statue(s, 0, 'GS-AVI-M1');
  give(s, 0, { goods: [8, 8, 8, 8], influence: 0 });
  return [1, 2, 3, 4, 5, 6].map((n) => act(s, 'play:landing:0:up', `build:landing:LS-ORA-${n}`).s.players[0].sources.stages);
});

compare('filler', { off: [[0, 0], [3, 0], 3], on: [[1, 0], [2, 1], 2] }, (variants) => {
  const s = game(2, { variants });
  s.players.forEach((p) => { p.goods = [0, 0, 0, 0]; p.influence = 0; });
  s.boats[ORA] = 3;
  const empty = act(s, 'play:gather:1:up');
  stage(s, 1, 'LS-ORA-1', 'LS-ORA-2', 'LS-ORA-3');
  const full = act(s, 'play:gather:1:up');
  const grain = (one) => one.s.players.map((p) => p.goods[2]);
  return [grain(empty), grain(full).reverse(), only(empty.log, 'boatSailed')[0].lost];
});

compare('tools', { second: [null, 'takeTool', ['good'], ['good']], first: ['takeTool', null, [], ['good']] }, (variants) => {
  const after = (left) => {
    const s = game(2, { variants });
    give(s, 0, { goods: [0, 0, 1, 1], influence: 0, peacocks: [2, 2, 2, left] });
    const next = act(s, 'play:peacock:3:up').s;
    return deciding(next) === 'takeTool' ? 'takeTool' : null;
  };
  const rest = (left) => {
    const s = game(2, { variants });
    give(s, 0, { goods: [0, 0, 0, 0], peacocks: [2, 2, 2, left], influence: 0 });
    played(s, 0, { gather: HAR, lay: SCU });
    const next = act(s, 'rest').s;
    return next.turn.seat === 0 ? types(next) : [];
  };
  return [after(2), after(1), rest(1), rest(0)];
});

compare('yard', { both: [2, 2, 3], raise: [0, 2, 4] }, (variants) => {
  const points = (admirer, ...plays) => {
    const s = game(2, { variants });
    plinth(s, 0, 'GS-ORA-L1');
    give(s, 0, { goods: [2, 2, 2, 1], influence: 0, admirers: [admirer] });
    return act(s, ...plays).s.players[0].sources.admirers ?? 0;
  };
  return [points('AD-SCU-N1', 'play:lay:1:up'), points('AD-SCU-N1', 'play:raise:0:up'), points('AD-AVI-N1', 'play:peacock:0:up')];
});
test('switch yard: the cards say so', () => {
  const { admirers } = getConfig(2, { yard: 'raise' });
  assert.equal(admirers['AD-SCU-B1'].text, 'When you raise a statue, take 1 ducat.');
  assert.equal(admirers['AD-AVI-N1'].text, 'When you release a peacock, score 4 points.');
});

compare('sundial', { std: [1, 1], turns: [1, 0] }, (variants) => {
  const moved = (last) => {
    const s = game(2, { variants });
    s.sundial.last = last;
    played(s, 0, { gather: ORA, lay: AVI });
    return act(s, 'rest').s.sundial.done;
  };
  return [moved(1), moved(0)];
});
test('switch sundial: the first Rest always counts', () => {
  const s = game(2, { variants: { sundial: 'turns' } });
  played(s, 0, { gather: ORA, lay: AVI });
  eq(act(s, 'rest').s.sundial, { done: 1, fete: 0, last: 0 });
});

test('every value of every switch is tested here', () => {
  const all = VARIANTS.flatMap((one) => one.values.map((v) => `${one.code}-${v.value}`));
  eq(all.filter((one) => !tested.has(one)), []);
});
