// Replays games recorded from a second rules engine, written separately, and
// checks that both reach the same position after every turn. Both engines start
// from the same table (the fixture holds the order of every face-down pile), and
// this test makes the same choices here that were made there.
//
// Checked: the state after every turn; at each choice, the options offered; at
// each card turn, which face-up plays and targets are legal. A player holding
// garden tools may have more legal plays here (the other engine does not search
// every way a tool can find a good), never fewer.
//
// The fixture is the highest tests/fixtures/conformance-vN.json.gz. Where the
// two engines are known to disagree, the recorded games steer clear and the last
// tests here set up each case and show what the rules say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  SIDES, applyAction, configOf, continueGame, createGame, getValidActions, viewOf,
} from '../src/engine/index.js';

const folder = new URL('./fixtures/', import.meta.url);
const versionOf = (name) => Number(/^conformance-v(\d+)\.json\.gz$/.exec(name)?.[1] ?? 0);
const latest = readdirSync(folder).sort((a, b) => versionOf(a) - versionOf(b)).at(-1);
const fixture = JSON.parse(gunzipSync(readFileSync(new URL(latest, folder))));

const counts = { turns: 0, choices: 0, automatic: 0, options: 0, legal: 0, extraLegal: 0, carriedOut: 0 };
const BUILT = { lay: 'plinthLaid', raise: 'statueRaised', feature: 'featureAdded', peacock: 'peacockReleased', landing: 'stageBuilt' };

/**
 * For a face-up play that only this engine offers: find a line of choices that
 * really carries the job out, or fail (a card is face up only if you can, 6.1).
 */
function canCarryOut(state, play) {
  const wanted = BUILT[play.as];
  const tried = new Set();
  let budget = 20000;
  const search = (from, id) => {
    if (budget-- <= 0) return false;
    const { state: next, events } = applyAction(from, id, { stopAtTurnEnd: true });
    if (events.some((e) => e.type === wanted && e.side === play.side && !e.free)) return true;
    if (next.between || next.phase === 'over') return false;
    const key = JSON.stringify([next.stack, next.players[play.seat], next.boats]);
    if (tried.has(key)) return false;
    tried.add(key);
    return getValidActions(next).some((a) => search(next, a.id));
  };
  return search(state, play.id);
}
const seen = new Map();
const note = (key) => seen.set(key, (seen.get(key) ?? 0) + 1);

const PLANT_EFFECTS = ['BUY_PLANT', 'FREE_PLANT'];
const sorted = (list) => [...list].sort();
const keys = (list) => sorted(list.map((one) => JSON.stringify(one)));

/** The recorded set-up, put onto a new game of this engine. */
function startFrom(game) {
  const state = createGame({ players: game.players, seed: 1, variants: game.variants, first: 0 });
  const cfg = configOf(state);
  const { setup } = game;
  state.featureTile.fill(null);
  state.featureOwner.fill(null);
  setup.feats.forEach((tiles, i) => {
    const spaces = cfg.features.filter((space) => space.side === Math.floor(i / 3) && space.terrace === i % 3);
    tiles.forEach((tile, k) => {
      state.featureTile[spaces[k].index] = tile;
      state.featureOwner[spaces[k].index] = -1;
    });
  });
  const copy = (piles) => piles.map((pile) => pile.slice());
  state.display = copy(setup.display);
  state.tilePiles = copy(setup.tilePiles);
  state.admirerUp = setup.admirerPiles.map((pile) => pile.at(-1) ?? null);
  state.admirerPiles = setup.admirerPiles.map((pile) => pile.slice(0, -1));
  state.toolsUp = setup.toolsUp.slice();
  state.toolPile = setup.toolPile.slice();
  state.tokens = copy(setup.tokens);
  state.nursery = setup.nursery.slice();
  state.plantPile = setup.plantPile.slice();
  for (const player of state.players) player.pause = 'always'; // ask at every point, as the recording did
  return state;
}

/** The position in the form the fixture records it. */
function digest(state) {
  const cfg = configOf(state);
  const out = {};
  const space = (i) => [Math.floor(i / 3), i % 3];
  for (const p of state.players) {
    out[`p${p.seat}`] = [p.goods, p.ducats, p.influence, p.favour, p.points, p.peacocks, p.plinths, p.statues, p.pennants, p.guest,
      sorted(p.tools), sorted(p.admirers), p.plants, p.turns, p.rests, p.slots.map((slot) => slot && [slot.card, slot.up])];
    out[`src${p.seat}`] = Object.fromEntries(Object.entries(p.sources).filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  out.plinths = Array.from({ length: 12 }, (_, i) => {
    const [side, terrace] = space(i);
    const here = cfg.plinths.filter((one) => one.side === side && one.terrace === terrace);
    const by = (up) => state.players.map((p) => here.filter((one) => state.plinthOwner[one.index] === p.seat && state.statue[one.index] === up).length);
    return [here.filter((one) => state.plinthOwner[one.index] === null).length, by(0), by(1)];
  });
  out.features = Array.from({ length: 12 }, (_, i) => {
    const [side, terrace] = space(i);
    return cfg.features.filter((one) => one.side === side && one.terrace === terrace && state.featureTile[one.index])
      .map((one) => [state.featureOwner[one.index], state.featureTile[one.index]])
      .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  });
  out.stages = SIDES.map((_, side) => cfg.stages.filter((one) => one.side === side).sort((a, b) => a.number - b.number)
    .map((one) => state.stageOwner[one.index] ?? -1));
  out.boats = state.boats;
  out.view = SIDES.map((_, side) => viewOf(state, side));
  out.display = state.display.map((row) => sorted(row.filter(Boolean)));
  out.admirers = state.admirerUp.map((id, i) => [id, state.admirerPiles[i].length]);
  out.toolsUp = sorted(state.toolsUp);
  out.toolPile = state.toolPile.length;
  out.tokens = state.tokens.map(sorted);
  out.nursery = state.nursery;
  out.plantPile = state.plantPile.length;
  const { done, fete } = state.sundial;
  out.clock = [cfg.sundial.slice(0, Math.min(fete, 3)).reduce((a, b) => a + b, 0) + done, fete];
  out.final = state.phase !== 'play';
  return JSON.parse(JSON.stringify(out));
}

const sideTerrace = (action) => action.side * 3 + action.terrace;
const whatOf = (action) => (action.job === 'feature' ? action.tile : action.job === 'peacock' ? action.admirer : action.job === 'landing' ? action.number : null);
const playKey = (a) => [a.card, a.up ? a.as ?? a.card : null, a.side];

/** Makes the recorded choices of one turn, and checks each against what this engine offers. */
class Script {
  constructor(turn, where) {
    this.turn = turn;
    this.where = where;
    this.at = 0; //                  next move in turn.main
    this.q = Object.fromEntries(Object.entries(turn.q).map(([k, v]) => [k, v.slice()]));
    this.play = null; //             the card being carried out
    this.moreChecked = true;
    this.turnChecked = false;
    this.legal = turn.legal;
  }

  fail(message, state) {
    const frame = state?.stack.at(-1);
    const offered = state ? getValidActions(state).map((a) => a.id).join(' ') : '';
    assert.fail(`${this.where}: ${message}${frame ? `\n at ${frame.k}; offered: ${offered}` : ''}\n next moves: ${JSON.stringify(this.turn.main.slice(this.at, this.at + 3))}`);
  }

  get next() { return this.turn.main[this.at]; }

  take(kind, state) {
    if (!this.q[kind]?.length) this.fail(`nothing recorded for "${kind}"`, state);
    return this.q[kind].shift();
  }

  peek(kind) { return this.q[kind]?.[0]; }

  expect(mine, theirs, what, state) {
    counts.options += 1;
    try {
      assert.deepEqual(mine, theirs);
    } catch {
      this.fail(`${what}: here ${JSON.stringify(mine)}, recorded ${JSON.stringify(theirs)}`, state);
    }
  }

  /** The legal cards here against those recorded. */
  checkLegal(actions, legal, state) {
    const plays = actions.filter((a) => a.type === 'play');
    const theirs = new Set(keys(legal.up));
    for (const play of plays) {
      if (!play.up || theirs.has(JSON.stringify(playKey(play))) || play.as === 'gather') continue;
      counts.carriedOut += 1;
      if (!canCarryOut(state, { ...play, seat: state.stack.at(-1).seat })) this.fail(`${play.id} is offered but cannot be carried out`, state);
    }
    const up = keys(plays.filter((a) => a.up).map(playKey));
    const down = keys(plays.filter((a) => !a.up).map((a) => [a.card, a.side]));
    const theirUp = keys(legal.up);
    counts.legal += theirUp.length + legal.down.length;
    this.expect(down, keys(legal.down), 'face-down plays', state);
    if (legal.exact) this.expect(up, theirUp, 'face-up plays', state);
    else {
      const missing = theirUp.filter((key) => !up.includes(key));
      this.expect(missing, [], 'face-up plays legal there but not here', state);
      counts.extraLegal += up.length - theirUp.length;
    }
  }

  checkTargets(actions, state) {
    if (!this.play.targets) return;
    const mine = keys(actions.filter((a) => a.type === 'build').map((a) => [a.terrace, whatOf(a)]));
    const theirs = keys(this.play.targets);
    if (!this.play.tools) this.expect(mine, theirs, 'targets', state);
    else this.expect(theirs.filter((key) => !mine.includes(key)), [], 'targets legal there but not here', state);
  }

  /** The id of the choice to make now. */
  answer(state) {
    const frame = state.stack.at(-1);
    const actions = getValidActions(state);
    const has = (id) => actions.some((a) => a.id === id);
    const of = (type) => actions.filter((a) => a.type === type);
    const give = (id) => (has(id) ? id : this.fail(`cannot choose ${id}`, state));
    const seat = frame.seat;

    if (frame.k === 'turn' && !this.turnChecked) {
      this.turnChecked = true;
      this.checkLegal(actions, this.legal, state);
      this.expect(has('rest'), this.legal.rest, 'may Rest', state);
    }
    if (frame.k === 'more' && !this.moreChecked) {
      this.moreChecked = true;
      this.expect(has('second'), this.take('more', state), 'a second card is offered', state);
    }

    // swaps and tools, at the moment they were used there
    const moment = { turn: 'pre', boatsReady: 'boats', more: 'post', pay: 'pay' }[frame.k];
    const move = this.next;
    if (move?.[0] === 'tool' && move[2] === moment) return give(`tool:${move[1]}`);
    if (move?.[0] === 'swap' && move[2] === moment) return give('swap');

    switch (frame.k) {
      case 'turn': {
        if (move?.[0] === 'rest') return give('rest');
        if (move?.[0] !== 'play') return this.fail('expected a card or a Rest', state);
        const p = move[1];
        return give(['play', p.card, ...(p.card === 'build' && p.up ? [p.job] : []), p.side, p.up ? 'up' : 'down'].join(':'));
      }
      case 'job': {
        this.checkTargets(actions, state);
        const p = this.play;
        const found = of('build').find((a) => a.terrace === p.t && whatOf(a) === p.what);
        return found ? found.id : this.fail(`cannot build on terrace ${p.t} (${p.what})`, state);
      }
      case 'pay': {
        const [goods, ducats] = this.q.pay?.[0] ?? this.fail('no payment recorded', state);
        return give(`pay:${[...goods, ducats].join(',')}`);
      }
      case 'give': {
        if (frame.purpose === 'swap') return give(`give:${[...this.swapping, 0].join(',')}`);
        const [goods, ducats] = this.q.give?.[0] ?? this.fail('no goods recorded to hand over', state);
        return give(`give:${[...goods, ducats].join(',')}`);
      }
      case 'audience': {
        const entry = this.peek('audiencePlant');
        if (frame.plant && this.declined) { /* asked and refused already */ } else if (frame.plant && entry) {
          this.expect(keys(of('plant').map((a) => [a.slot, a.price])), keys(entry[1]), 'plants', state);
          if (entry[0] !== null) return give(`plant:${entry[0]}`);
          this.q.audiencePlant.shift();
          this.declined = true;
        } else if (frame.plant && of('plant').length) this.fail('a plant is offered here, not there', state);
        return this.play.gift && has('gift') ? 'gift' : give('done');
      }
      case 'rewards': {
        const offered = of('take');
        const rank = (a, i) => {
          if (a.admirer) return PLANT_EFFECTS.includes(a.effect) ? 91 : 90;
          if (a.effect === 'PENNANT') return 20;
          if (a.source === 'statue') return 5;
          if (a.source === 'workshop') return ['TAKE_TOOL', 'INFLUENCE', 'FAVOUR', 'POINTS', 'ANY_GOOD', 'BUY_PLANT'].indexOf(a.effect);
          if (a.source === 'features') return PLANT_EFFECTS.includes(a.effect) ? 30 : 10;
          return 40 + i - (a.effect === 'INFLUENCE' && offered.some((o) => o.effect === 'FREE_PLINTH') ? 1.5 : 0); // pennant lines
        };
        return offered.map((a, i) => [rank(a, i), a.id]).sort((x, y) => x[0] - y[0])[0][1];
      }
      case 'anyGood': return give(`good:${this.q.good?.[0]}`);
      case 'plant': {
        const [slot, options] = this.peek('plant') ?? this.fail('no plant recorded', state);
        this.expect(keys(of('plant').map((a) => [a.slot, a.price])), keys(options), 'plants', state);
        return give(slot === null ? 'skip' : `plant:${slot}`);
      }
      case 'token': {
        const [token, options] = this.peek('token') ?? this.fail('no token recorded', state);
        this.expect(sorted(of('token').map((a) => a.token)), options, 'tokens', state);
        return give(`token:${token}`);
      }
      case 'takeTool': {
        const [tool, options] = this.peek('takeTool') ?? this.fail('no garden tool recorded', state);
        this.expect(sorted(of('takeTool').map((a) => a.tool)), options, 'garden tools', state);
        return give(`takeTool:${tool}`);
      }
      case 'pennant': {
        const [cell, options] = this.peek('pennant') ?? this.fail('no pennant recorded', state);
        this.expect(of('pennant').map((a) => a.cell), options, 'pennants', state);
        return give(`pennant:${cell}`);
      }
      case 'freeStatue': case 'freePlinth': {
        const [pick, options] = this.peek(frame.k) ?? this.fail(`no ${frame.k} recorded`, state);
        this.expect(of(frame.k).map(sideTerrace).sort((a, b) => a - b), options, frame.k, state);
        if (pick === null) return give('skip');
        return of(frame.k).find((a) => sideTerrace(a) === pick).id;
      }
      case 'offBoats': {
        const entry = this.peek('offBoat');
        if (!entry) return give('skip');
        if (entry[1]) this.expect(of('offBoat').map((a) => a.side), entry[1], 'boats', state);
        return give(`offBoat:${entry[0]}`);
      }
      case 'stroll': {
        const stops = of('stop');
        if (!stops.length) return give('walkOn');
        const side = state.players[seat].guest;
        const entry = this.peek('stop');
        const second = frame.stops.length > 0;
        if (!entry || entry[0] !== side || entry[3] !== second) {
          // there the Baron's second stop is asked for on one chosen side only
          if (second && state.players[seat].admirers.includes('AD-ORA-B2')) return give('walkOn');
          return this.fail(`a stop is offered on side ${side} here, not there`, state);
        }
        const cfg = configOf(state);
        const told = (a) => [cfg.features.find((one) => one.id === a.space).terrace, a.owner, a.tile];
        this.expect(keys(stops.map(told)), keys(entry[2]), 'stops', state);
        if (entry[1] === null) {
          this.q.stop.shift();
          return give('walkOn');
        }
        const want = JSON.stringify(entry[1]);
        return stops.find((a) => JSON.stringify(told(a)) === want)?.id ?? this.fail(`no stop ${want}`, state);
      }
      case 'boatsReady': return give('sail');
      case 'more': return give(move?.[0] === 'second' ? 'second' : 'end');
      case 'discard': {
        const good = this.peek(`discard${seat}`);
        if (good === undefined) return this.fail(`seat ${seat} discards here, not there`, state);
        return give(`discard:${good ?? 'ducat'}`);
      }
      default: return this.fail(`the recording knows nothing of "${frame.k}"`, state);
    }
  }

  /** Every choice made here, by hand or by itself, must be one that was made there. */
  chose(event) {
    const { choice, step, auto, seat } = event;
    counts.choices += 1;
    if (auto) counts.automatic += 1;
    note(`${step}:${choice.type}`);
    const moved = (type) => {
      const move = this.turn.main[this.at];
      if (move?.[0] !== type) this.fail(`made "${choice.id}" (${auto ? 'by itself' : 'chosen'}) where the recording has ${JSON.stringify(move)}`);
      this.at += 1;
      return move;
    };
    const same = (mine, theirs, what) => this.expect(mine, theirs, `${what} (${choice.id})`);
    switch (choice.type) {
      case 'play': {
        const [, p] = moved('play');
        same(playKey(choice), [p.card, p.job, p.side], 'card');
        this.play = p;
        this.moreChecked = false;
        this.declined = false;
        break;
      }
      case 'rest': moved('rest'); break;
      case 'second': {
        const [, legal] = moved('second');
        this.turnChecked = false;
        this.legal = { ...legal, rest: false };
        break;
      }
      case 'swap': this.swapping = moved('swap')[1]; note('swap'); break;
      case 'tool': same(choice.tool, moved('tool')[1], 'tool'); note(choice.tool); break;
      case 'build': {
        const p = this.play;
        same([choice.terrace, whatOf(choice)], [p.t, p.what], 'target');
        if (auto && !p.tools) same(p.targets.length, 1, 'the only target');
        break;
      }
      case 'pay': {
        const [goods, ducats] = this.take('pay');
        same([choice.goods, choice.ducats], [goods, ducats], 'payment');
        if (ducats) note('paid with a ducat');
        break;
      }
      case 'give': {
        if (this.swapping) { this.swapping = null; break; }
        const [goods, ducats] = this.take('give');
        same([choice.goods, choice.ducats], [goods, ducats], 'goods handed over');
        break;
      }
      case 'plant': same(choice.slot, this.take(step === 'audience' ? 'audiencePlant' : 'plant')[0], 'plant'); break;
      case 'good': same(choice.good, this.take('good'), 'good'); break;
      case 'token': same(choice.token, this.take('token')[0], 'token'); note(choice.token); break;
      case 'takeTool': same(choice.tool, this.take('takeTool')[0], 'garden tool'); break;
      case 'pennant': same(choice.cell, this.take('pennant')[0], 'pennant'); break;
      case 'freeStatue': case 'freePlinth': same(sideTerrace(choice), this.take(choice.type)[0], choice.type); note(choice.type); break;
      case 'offBoat': same(choice.side, this.take('offBoat')[0], 'boat'); break;
      case 'stop': this.take('stop'); note(choice.owner === seat ? 'stop at own' : choice.owner < 0 ? "stop at the Count's" : "stop at a rival's"); break;
      case 'discard': same(choice.good === 'ducat' ? null : choice.good, this.take(`discard${seat}`), 'discard'); note('discard'); break;
      case 'skip':
        if (step === 'plant' && this.peek('plant')) same(this.take('plant')[0], null, 'plant declined');
        if (step === 'freeStatue' || step === 'freePlinth') same(this.take(step)[0], null, 'free piece declined');
        break;
      case 'end': case 'done': case 'sail': case 'walkOn': case 'gift': case 'take': break;
      default: this.fail(`unexpected choice "${choice.id}"`);
    }
    // "a second card is offered" when the turn ended without asking
    if (step === 'more' && !this.moreChecked) {
      this.moreChecked = true;
      same(choice.type === 'second', this.take('more'), 'a second card is offered');
    }
  }

  finished() {
    const left = Object.entries(this.q).filter(([, list]) => list.length);
    if (this.at < this.turn.main.length || left.length) {
      this.fail(`the turn ended with moves not made: ${JSON.stringify(this.turn.main.slice(this.at))} ${JSON.stringify(left)}`);
    }
  }
}

/** Replays one game. */
function replay(game, number) {
  let state = startFrom(game);
  const expected = structuredClone(game.start);
  expected.p0[13] = 1; // here the first turn has begun as soon as the game is set up
  assert.deepEqual(digest(state), expected, `game ${number}: the set-up`);
  let index = 0;
  const script = () => (index < game.turns.length
    ? new Script(game.turns[index], `game ${number} (${game.players} players, ${JSON.stringify(game.variants)}), turn ${index + 1}`)
    : null);
  let current = script();

  const watch = (events) => {
    for (const event of events) {
      if (event.type === 'chose') current.chose(event);
      if (event.type === 'admirerWorked') note(event.admirer);
      if (event.type === 'lineCleared') note(event.line);
      if (event.type === 'boatSailed') note('boat sailed');
      if (event.type === 'feteStarted') note('fête');
      if (event.type === 'toolUsed') note(`used ${event.tool}`);
      if (event.type === 'turnEnded') {
        current.finished();
        counts.turns += 1;
        Object.assign(expected, current.turn.after);
        // the part of the position the event itself carries, for turns that go by without a stop
        event.players.forEach((p, seat) => {
          const [goods, ducats, influence, favour, points] = expected[`p${seat}`];
          assert.deepEqual([p.goods, p.ducats, p.influence, p.favour, p.points], [goods, ducats, influence, favour, points], `${current.where}: player ${seat}`);
        });
        assert.deepEqual([event.views, event.boats], [expected.view, expected.boats], `${current.where}: views and boats`);
        index += 1;
        current = script();
      }
    }
  };

  for (let guard = 0; state.phase !== 'over'; guard += 1) {
    assert.ok(guard < 20000, `game ${number}: does not end`);
    if (state.between) {
      const { where } = current ?? { where: `game ${number}` };
      assert.deepEqual(digest(state), expected, `after the turn before ${where}`);
      const on = continueGame(state);
      state = on.state;
      watch(on.events);
      continue;
    }
    const result = applyAction(state, current.answer(state), { stopAtTurnEnd: true });
    state = result.state;
    watch(result.events);
  }
  assert.equal(index, game.turns.length, `game ${number}: it ended after ${index} turns, not ${game.turns.length}`);
  Object.assign(expected, game.end);
  assert.deepEqual(digest(state), expected, `game ${number}: the final scoring`);
  assert.deepEqual(sorted(state.result.winners), sorted(game.winners), `game ${number}: the winners`);
}

const RULESETS = [...new Set(fixture.games.map((game) => JSON.stringify(game.variants)))];

test('the recording covers at least 200 games at 2, 3 and 4 players and the four shared switches', () => {
  assert.ok(fixture.games.length >= 200);
  for (const players of [2, 3, 4]) assert.ok(fixture.games.filter((g) => g.players === players).length >= 50);
  for (const [code, value] of [['rest', '3'], ['build', 'on'], ['fete', 'once'], ['height', 'on']]) {
    assert.ok(fixture.games.filter((g) => g.variants[code] === value).length >= 20, `${code} ${value}`);
  }
});

for (const variants of RULESETS) {
  const games = fixture.games.map((game, number) => [game, number]).filter(([game]) => JSON.stringify(game.variants) === variants);
  test(`${games.length} games replay with no mismatch: ${variants === '{}' ? 'the rules as written' : variants}`, () => {
    for (const [game, number] of games) replay(game, number);
  });
}

test('the replayed games reached the rarer rules', (t) => {
  const tools = ['INVITATION', 'SHEARS', 'LANTERN', 'WATERING-CAN', 'BOAT-HOOK', 'CRANE', 'SEED-BOX', 'LEDGER'].map((name) => `used GT-${name}`);
  const wanted = [...tools, 'row0', 'row1', 'row2', 'col0', 'col1', 'col2', 'boat sailed', 'fête', 'swap', 'discard', 'paid with a ducat',
    'freeStatue', 'freePlinth', 'stop at own', "stop at the Count's", "stop at a rival's",
    'FT-GOODS', 'FT-INFLUENCE', 'FT-PLANT', 'FT-POINTS'];
  assert.deepEqual(wanted.filter((key) => !seen.has(key)), [], 'never reached');
  const admirers = [...seen.keys()].filter((key) => key.startsWith('AD-'));
  assert.ok(admirers.length >= 18, `only ${admirers.length} of the admirers worked`);
  t.diagnostic(`games ${fixture.games.length}, turns ${counts.turns}, choices ${counts.choices} (${counts.automatic} automatic)`);
  t.diagnostic(`option lists compared ${counts.options}, legal card plays compared ${counts.legal}, extra plays legal here with tools ${counts.extraLegal} (${counts.carriedOut} of them carried out)`);
  t.diagnostic(`cases steered clear of when recording: ${JSON.stringify(fixture.avoided)}`);
  t.diagnostic(`reached: ${JSON.stringify(Object.fromEntries([...seen].filter(([k]) => !k.includes(':')).sort()))}`);
});

// --------------------------------------------- where the two engines disagree
//
// In each case the fixture records what the other engine did. These tests set up
// the same case here and hold this engine to the rules.

const idle = () => {
  const state = createGame({ players: 3, seed: 3, first: 0 });
  state.tokens = [[], [], []];
  return state;
};
const chooser = (state) => {
  const log = [];
  const t = {
    state,
    log,
    has: (id) => getValidActions(t.state).some((a) => a.id === id),
    do(...ids) {
      for (const id of ids) {
        if (!t.has(id) && log.some((e) => e.type === 'chose' && e.auto && e.choice.id === id)) continue;
        const result = applyAction(t.state, id);
        t.state = result.state;
        log.push(...result.events);
      }
      return t;
    },
  };
  return t;
};
const plinth = (state, id) => configOf(state).plinths.find((one) => one.id === id).index;

test('difference, rule 11.7: the Hourglass works once a turn, so a second Audience gives 3', () => {
  const state = idle();
  state.players[0].tools = ['GT-HOURGLASS'];
  state.players[0].influence = 8;
  const t = chooser(state).do('play:gather:0:down', 'done', 'second');
  const before = t.state.players[0].influence;
  t.do('play:lay:1:down', 'done');
  assert.equal(t.state.players[0].influence - before, 3);
  assert.equal(fixture.differences.hourglass.secondAudienceGain, 5, 'the other engine');
});

test('difference, rule 11.2: the Baroness does not work for a boat filled by the card that brought her', () => {
  const state = idle();
  Object.assign(state.players[0], { goods: [0, 0, 2, 1], influence: 8 });
  state.stageOwner[configOf(state).stages.findIndex((s) => s.id === 'LS-ORA-1')] = 0;
  state.boats[0] = configOf(state).boatSize - 1;
  state.admirerUp[1 * 3 + 1] = 'AD-HAR-B2';
  const lower = plinth(state, 'GS-HAR-L1'); // a statue, so the Middle Terrace costs no extra
  state.plinthOwner[lower] = 0;
  state.statue[lower] = 1;
  const t = chooser(state).do('play:peacock:1:up', 'build:peacock:AD-HAR-B2');
  assert.equal(t.log.filter((e) => e.type === 'boatSailed').length, 1);
  assert.equal(t.log.filter((e) => e.type === 'influence' && e.source === 'admirers').length, 0);
  assert.equal(fixture.differences.baronessNew.influenceFromBoat, 2, 'the other engine');
});

test('difference, rule 11.2: the Viscount cannot double a tool during the card that brought him', () => {
  const state = idle();
  Object.assign(state.players[0], { tools: ['GT-SHEARS'], influence: 16, goods: [3, 3, 3, 3], pause: 'always' });
  state.admirerUp[1 * 3 + 1] = 'AD-AVI-B2';
  const t = chooser(state).do('tool:GT-SHEARS', 'play:peacock:1:up', 'build:peacock:AD-AVI-B2', 'pay:0,0,3,0,0');
  assert.ok(t.state.players[0].admirers.includes('AD-AVI-B2'));
  assert.equal(t.state.stack.at(-1).k, 'boatsReady', 'still inside the card');
  assert.ok(!t.has('tool:GT-SHEARS'));
  t.do('sail');
  assert.ok(t.has('tool:GT-SHEARS'), 'once the card is over he works (11.2)');
  assert.equal(fixture.differences.viscountNew.usableOnSameCard, true, 'the other engine');
});

test('difference, rule 11.2: the Baron gives no second stop during the card that brought him', () => {
  const state = idle();
  Object.assign(state.players[0], { tools: ['GT-LANTERN'], influence: 16, goods: [3, 3, 3, 3], pause: 'always' });
  state.admirerUp[1 * 3 + 1] = 'AD-ORA-B2';
  const cfg = configOf(state);
  for (const id of ['FS-ORA-L1', 'FS-ORA-L2']) {
    const i = cfg.features.findIndex((f) => f.id === id);
    state.featureTile[i] = 'GF-FOUNTAIN-L';
    state.featureOwner[i] = 0;
  }
  const t = chooser(state).do('play:peacock:1:up', 'build:peacock:AD-ORA-B2', 'pay:1,0,2,0,0');
  assert.ok(t.state.players[0].admirers.includes('AD-ORA-B2'), 'he is here');
  assert.equal(t.state.stack.at(-1).k, 'boatsReady', 'still inside the card');
  t.do('tool:GT-LANTERN', 'stop:FS-ORA-L1');
  assert.ok(!t.has('stop:FS-ORA-L2'));
  assert.equal(t.state.players[0].points, 1);
  assert.equal(fixture.differences.baronNew.pointsFromStops, 2, 'the other engine');
});

test('difference, rules 11.7 and 11.8: the Crane may stop after 1 good', () => {
  const state = idle();
  Object.assign(state.players[0], { tools: ['GT-CRANE'], influence: 8, goods: [0, 0, 0, 0] });
  state.boats[2] = 3;
  const t = chooser(state).do('tool:GT-CRANE');
  assert.ok(t.has('skip'), 'a second good is offered, not forced');
  t.do('skip');
  assert.equal(t.state.players[0].goods.reduce((a, b) => a + b), 1);
  assert.equal(fixture.differences.crane.goodsTaken, 2, 'the other engine takes both');
});

test('difference, rules 6.4 and 11.8: a price is paid at once, so a Boat hook cannot take back part of it for use in it', () => {
  const state = idle();
  Object.assign(state.players[0], { tools: ['GT-BOAT-HOOK'], influence: 8, goods: [0, 1, 0, 0] });
  const t = chooser(state);
  assert.ok(!t.has('play:lay:2:up'), '2 marble are needed, 1 is in hand and every boat is empty');
  assert.equal(fixture.differences.takeBack.allowed, true, 'the other engine');
});
