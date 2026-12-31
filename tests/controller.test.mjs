// The controller: seats, previews, undo, saving, computer players and the record of play.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController, resumeController } from '../src/game/controller.js';
import { randomAction } from '../src/game/random-bot.js';
import { createRng, viewFor } from '../src/engine/index.js';

const eq = assert.deepEqual;
const H = { type: 'human' };
const B = { type: 'bot' };

/** Plays on with random choices for everybody. `each` runs before every human choice. */
function playOut(ctl, seed = 1, each = () => {}) {
  const rng = createRng(`people-${seed}`);
  while (ctl.phase !== 'over') {
    if (ctl.waitingFor === 'bot') { assert.ok(ctl.playBot().ok); continue; }
    const choice = randomAction(ctl.state, rng);
    each(choice);
    const result = ctl.choose(choice.id);
    assert.ok(result.ok, result.reason?.text);
  }
  return ctl;
}

test('seats: any mix of people and computers, with names, colours and errors', () => {
  for (const players of [[H, B], [H, H, B], [B, B, B, B], [H, H, H, H]]) {
    const ctl = playOut(createController({ players, seed: 3 }));
    eq([ctl.botRefusals, ctl.waitingFor, ctl.seat, ctl.step.name], [0, 'nobody', null, 'over']);
    assert.equal(ctl.standings().length, players.length);
  }
  const ctl = createController({ players: [{ type: 'human', name: 'Loretta', colour: 'fox' }, B, B], seed: 1 });
  eq(ctl.seats.map((one) => [one.name, one.colour]), [['Loretta', 'fox'], ['Charles', 'stag'], ['Jean', 'hare']]);
  assert.throws(() => createController({ players: [H] }), /2 to 4/);
  assert.throws(() => createController({ players: [H, { type: 'cat' }] }), /human/);
  assert.throws(() => createController({ players: [{ ...H, colour: 'fox' }, { ...B, colour: 'fox' }] }), /same colour/);
  assert.throws(() => createController({ players: [H, B, B], variants: { sundial: 'turns' } }), /only for 2 players/);
});

test('the step: choices, extras and blocked choices, all with words', () => {
  const ctl = createController({ players: [H, B], seed: 2, first: 0 });
  const { step } = ctl;
  eq([step.name, step.seat, step.prompt], ['turn', 0, 'Charles: play a card.']);
  assert.ok(step.choices.every((a) => a.id && a.label && typeof a.detail === 'string'));
  eq(step.extras.map((a) => a.id), ['swap']);
  assert.equal(step.blocked.find((a) => a.id === 'rest').reason.text, 'You may Rest after 2 cards. You have played 0.');
  const refused = ctl.choose('rest');
  eq([refused.ok, refused.reason.code, refused.events], [false, 'tooSoon', []]);
  assert.equal(ctl.choose('nonsense').reason.code, 'notAChoice');
});

test('a preview matches what then happens, changes nothing, and gives away nothing face down', () => {
  let compared = 0;
  const ctl = createController({ players: [H, H, H], seed: 8 });
  playOut(ctl, 8, (choice) => {
    const before = JSON.stringify(ctl.state);
    const seen = ctl.preview(choice.id);
    assert.ok(seen.ok);
    assert.equal(JSON.stringify(ctl.state), before);
    assert.ok(!seen.events.some((e) => ['displayFilled', 'admirerTurned', 'toolTurned', 'nurseryFilled', 'chose'].includes(e.type)));
    if (seen.turnEnds) return;
    const was = structuredClone(ctl.state);
    const copy = resumeController(ctl.save());
    copy.choose(choice.id);
    for (const p of copy.state.players) {
      const change = seen.changes.players.find((one) => one.seat === p.seat) ?? { points: 0, influence: 0, favour: 0, ducats: 0 };
      for (const key of ['points', 'influence', 'favour', 'ducats']) assert.equal(p[key] - was.players[p.seat][key], change[key], `${choice.id}: ${key}`);
    }
    assert.equal(copy.step.name, seen.next.name);
    compared += 1;
  });
  assert.ok(compared > 30);
  const start = createController({ players: [H, B], seed: 8, first: 0 });
  const other = resumeController((() => { const s = start.save(); s.state.plantPile.reverse(); s.state.tilePiles.forEach((p) => p.reverse()); return s; })());
  for (const { id } of start.step.choices) eq(start.preview(id), other.preview(id));
  assert.equal(start.preview('rest').ok, false);
});

test('undo goes back choice by choice, or to the start of the turn, but not past another player', () => {
  const ctl = createController({ players: [H, H], seed: 5, first: 0 });
  assert.equal(ctl.canUndo, false);
  const start = JSON.stringify(ctl.save());
  ctl.choose('play:lay:0:down');
  const middle = JSON.stringify(ctl.save());
  const { id } = ctl.step.choices.find((a) => a.type === 'plant');
  ctl.choose(id);
  assert.ok(ctl.undo());
  assert.equal(JSON.stringify(ctl.save()), middle);
  ctl.choose(id);
  assert.ok(ctl.undoTurn());
  assert.equal(JSON.stringify(ctl.save()), start);
  assert.equal(ctl.undo(), false);
  ctl.choose('play:gather:0:up'); // 4 or 5 Influence: the turn may end at once
  if (ctl.seat === 0) ctl.choose('end');
  eq([ctl.seat, ctl.canUndo], [1, true]); // the last choice can still be taken back ...
  ctl.choose('play:gather:0:up');
  while (ctl.undo());
  eq([ctl.seat, ctl.state.turn.number], [1, 2]); // ... until the next player chooses
});

test('undo at random, all through a game, always leads back to the same place', () => {
  const rng = createRng('undo');
  const ctl = createController({ players: [H, B, H], seed: 21 });
  let tried = 0;
  playOut(ctl, 21, () => {
    const here = JSON.stringify(ctl.save());
    ctl.choose(randomAction(ctl.state, rng).id);
    assert.ok(ctl.undo());
    assert.equal(JSON.stringify(ctl.save()), here);
    tried += 1;
  });
  assert.ok(tried > 50);
});

test('save and resume: the game goes on exactly as it would have', () => {
  const chosen = { players: [H, B, B], seed: 13, variants: { rest: '3', fete: 'once' } };
  const straight = playOut(createController(chosen), 4);
  let ctl = createController(chosen);
  const rng = createRng('people-4');
  while (ctl.phase !== 'over') {
    ctl = resumeController(JSON.parse(JSON.stringify(ctl.save())));
    if (ctl.waitingFor === 'bot') ctl.playBot(); else ctl.choose(randomAction(ctl.state, rng).id);
  }
  eq(ctl.save(), straight.save());
  assert.equal(ctl.rulesCode, 'rest-3+fete-once');
  assert.throws(() => resumeController(null), /another version/);
  assert.throws(() => resumeController({ ...straight.save(), version: 99 }), /another version/);
});

test('computer players see only the view, keep a memory, may answer later, and faults are counted', async () => {
  const seen = [];
  const ctl = createController({
    players: [B, { type: 'bot', level: 'hard' }], seed: 6, first: 0,
    chooseAction: (view, rng, level, memory) => {
      assert.equal(view.seed, null);
      memory.calls = (memory.calls ?? 0) + 1;
      seen.push(level);
      return randomAction(view, rng);
    },
  });
  eq(viewFor(ctl.state, 0).plantPile, viewFor(ctl.state, 0).plantPile.slice().sort());
  playOut(ctl);
  assert.ok(seen.includes('random') && seen.includes('hard'));
  assert.equal(ctl.save().memories[0].calls + ctl.save().memories[1].calls, seen.length);

  const bad = createController({ players: [B, B], seed: 6, first: 0, chooseAction: () => 'rest' });
  const heard = [];
  bad.subscribe((events) => heard.push(...events.map((e) => e.type)));
  assert.equal(bad.playBot().ok, true); // the game goes on
  eq([bad.botRefusals, heard.includes('botRefused')], [1, true]);

  const later = createController({ players: [B, B], seed: 6, chooseAction: async (view, rng) => randomAction(view, rng) });
  while (later.phase !== 'over') assert.ok((await later.playBotAsync()).ok);
  assert.equal(later.botRefusals, 0);
  const crossed = createController({ players: [B, B], seed: 6, chooseAction: async (view, rng) => randomAction(view, rng) });
  const [first, second] = await Promise.all([crossed.playBotAsync(), crossed.playBotAsync()]);
  eq([first.ok, second.reason.code], [true, 'stale']);
});

test('the record: every turn, with points that match the state, routes, cards and Rests', () => {
  const ctl = createController({ players: [B, B, B], seed: 30 });
  let turns = 0;
  const events = [];
  ctl.subscribe((list) => {
    events.push(...list);
    turns += list.filter((e) => e.type === 'turnEnded').length;
    const { turns: record, standings } = ctl.insight();
    assert.equal(record.length, turns);
    if (ctl.phase !== 'over' && ctl.step.name === 'turn' && ctl.state.turn.cards === 0) {
      record.at(-1)?.players.forEach((p, seat) => assert.equal(p.points, ctl.state.players[seat].points));
    }
    for (const row of standings) assert.equal(Object.values(row.sources).reduce((a, b) => a + b, 0), row.points);
  });
  playOut(ctl);
  const said = ctl.insight();
  assert.equal(said.turns.length, ctl.state.turn.number);
  assert.equal(said.turns.filter((one) => one.fete).length, 3);
  eq([said.finalFete.fete, said.forecast, said.rulesCode, said.changedRules], [3, null, 'std', []]);
  eq(said.cardsBeforeRest.map((list) => list.length), ctl.state.players.map((p) => p.rests));
  const sailed = events.filter((e) => e.type === 'boatSailed');
  assert.equal(said.routes.reduce((n, one) => n + one.sailings, 0), sailed.length);
  for (const one of said.routes) assert.equal(one.delivered.reduce((a, b) => a + b, 0) + one.lost, one.sailings * ctl.config.boatSize);
  const cards = events.filter((e) => e.type === 'cardPlayed').length;
  assert.equal(said.cards.reduce((n, one) => n + one.sides.reduce((a, b) => a + b, 0), 0), cards);
  assert.ok(ctl.history.length > 100 && ctl.history.every((one) => one.text && one.turn >= 1));
});

test('setPause survives undo and is not a choice', () => {
  const ctl = createController({ players: [H, B], seed: 5, first: 0 });
  ctl.choose('play:lay:0:down');
  ctl.setPause(0, 'always');
  assert.equal(ctl.step.name, 'audience');
  ctl.undo();
  assert.equal(ctl.state.players[0].pause, 'always');
});

test('6.3 a swap before a discard on a rival\'s turn: step, preview, undo, save and the record', () => {
  const start = createController({ players: [H, H, B], seed: 5, first: 0 });
  const save = start.save();
  Object.assign(save.state.players[0], { influence: 0 });
  Object.assign(save.state.players[1], { goods: [3, 3, 3, 0], ducats: 3 });
  let ctl = resumeController(save);
  ctl.choose('play:gather:0:up');
  eq([ctl.turnSeat, ctl.seat, ctl.step.name, ctl.step.extras.map((a) => a.id)], [0, 1, 'discard', ['swap']]);
  assert.match(ctl.step.prompt, /^Loretta: .*Discard 4 goods, or first swap/);
  const before = JSON.stringify(ctl.save());
  assert.equal(ctl.preview('swap').next.name, 'give');
  ctl.choose('swap');
  ctl = resumeController(JSON.parse(JSON.stringify(ctl.save()))); // in the middle of the swap
  eq([ctl.seat, ctl.step.name, ctl.whyNot('discard:0').code], [1, 'give', 'notAChoice']);
  const middle = JSON.stringify(ctl.save());
  ctl.choose('give:0,0,0,0,3');
  eq([ctl.step.name, ctl.state.stack.at(-1).over], ['discard', 2]);
  ctl.undo();
  assert.equal(JSON.stringify(ctl.save()), middle);
  ctl.choose('give:1,1,1,0,0');
  ctl.choose('swap');
  ctl.choose('give:1,1,1,0,0');
  eq([ctl.turnSeat, ctl.seat, ctl.state.players[1].goods, ctl.state.players[1].ducats], [1, 1, [1, 1, 1, 0], 5]);
  eq([ctl.insight().turns[0].ducatsSpent, ctl.insight().turns[0].spent], [0, [0, 0, 0, 0]]); // not Charles's doing
  assert.ok(ctl.undoTurn());
  assert.equal(JSON.stringify(ctl.save()), middle);
  const whole = resumeController(JSON.parse(before));
  whole.choose('swap');
  whole.choose('give:0,0,0,0,3');
  assert.ok(whole.undoTurn());
  assert.equal(JSON.stringify(whole.save()), before);
  assert.equal(playOut(ctl).botRefusals, 0);
});

test('a card that leaves one thing to build puts it on the space the player pressed', () => {
  const game = () => createController({ seed: 'spaces', first: 0, players: [{ type: 'human' }, { type: 'bot' }, { type: 'bot' }, { type: 'bot' }] });
  const laid = (space) => {
    const result = game().choose({ type: 'play', card: 'lay', as: 'lay', side: 1, up: true, ...(space ? { space } : {}) });
    assert.ok(result.ok);
    return result.events.find((event) => event.type === 'plinthLaid').space;
  };
  assert.equal(laid(null), 'GS-AVI-L1');
  assert.equal(laid('GS-AVI-L3'), 'GS-AVI-L3');
  assert.equal(laid('GS-ORA-L3'), 'GS-AVI-L1'); // a space on another side is ignored
});
