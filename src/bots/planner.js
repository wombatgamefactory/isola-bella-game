// Plans a whole turn (card, side, place, payment, second card) by playing each way
// on copies of the game, then answers the engine's small questions from that plan.
// Work is counted in choices tried, never in time, so that the same seed gives the
// same game on any computer.

import { applyAction, configOf, continueGame, getValidActions, random, seatToAct, shuffleHidden } from '../engine/index.js';
import { WEIGHTS, goodWorth, valueOf } from './value.js';

/**
 * How each level thinks.
 *   noise      random amount added to each value, in points
 *   seconds    how many of the best first cards are tried with a second card
 *   downs      cards tried face down on each side
 *   tools      whether garden tools and swaps are considered
 *   ahead      how many of the best turns are played forward (0: none)
 *   horizon    how many further turns of its own, after the rivals have moved
 *   gamma      weight on what the position is worth after playing forward
 *   samples    most times each is played forward, the face-down piles shuffled anew
 *   budget     choices tried in a plan after which no more is looked ahead
 */
export const SETTINGS = {
  easy: { noise: 5, seconds: 1, secondChance: 0.5, downs: 1, tools: false, ahead: 0, weights: { rival: 0 } },
  medium: { noise: 0.05, seconds: 5, secondChance: 1, downs: 2, tools: true, ahead: 0 },
  hard: { noise: 0.05, seconds: 8, secondChance: 1, downs: 2, tools: true, ahead: 8, horizon: 1, gamma: 0.6, samples: 2, budget: 12000 },
  // How Hard expects each player to move while it plays a turn forward.
  forward: { noise: 0.05, seconds: 2, secondChance: 1, downs: 1, tools: false, ahead: 0 },
};

/** Questions that only finish a choice already made: answered on the spot. */
const SUB = new Set(['pay', 'give', 'anyGood', 'plant', 'token', 'takeTool', 'pennant', 'freeStatue', 'freePlinth', 'offBoats', 'rewards', 'twice']);
/** Where a plan branches. */
const BRANCH = new Set(['turn', 'job', 'more']);

const DUCAT = 1.8; // what a ducat is worth, as in the value of a storehouse

const isExtra = (a) => a.type === 'swap' || a.type === 'tool';

export function createThinker(seat, rng, level, style, work = { done: 0 }) {
  const set = SETTINGS[level];
  const weights = { ...WEIGHTS, ...set.weights };

  const step = (s, choice) => {
    work.done += 1;
    return applyAction(s, choice, { quiet: true, trusted: true, stopAtTurnEnd: true }).state;
  };
  const mine = (s) => s.stack.length > 0 && seatToAct(s) === seat;
  const kind = (s) => s.stack.at(-1)?.k;
  const raw = (s) => valueOf(s, seat, style, weights);
  const value = (s) => raw(s) + (random(rng) - 0.5) * 2 * set.noise;
  const entry = (s, choice) => (choice.type === 'plant' ? { k: kind(s), id: choice.id, plant: choice.plant } : { k: kind(s), id: choice.id });

  // -------------------------------------------------------------- small questions

  // A swap (3 goods for a ducat) is taken instead when it gives up less than
  // discarding would. Each swap leaves 2 fewer things, so this can't go on for ever.
  function discardChoice(s, list) {
    const player = s.players[seatToAct(s)];
    let best = null;
    let low = Infinity;
    for (const one of list) {
      if (one.type !== 'discard') continue;
      const worth = one.good === 'ducat' ? DUCAT : goodWorth(one.good, player.goods[one.good] - 1);
      if (worth < low) { low = worth; best = one; }
    }
    const swap = list.find((one) => one.type === 'swap');
    if (!swap) return best;
    const goods = [];
    player.goods.forEach((n, good) => { for (let k = 0; k < n; k += 1) goods.push(goodWorth(good, k)); });
    if (goods.length < 3) return best; // never hand over ducats to get one back
    goods.sort((a, b) => a - b);
    const all = [...goods, ...Array(player.ducats).fill(DUCAT)].sort((a, b) => a - b);
    const over = all.length - configOf(s).setup.storehouseSize;
    const discarded = all.slice(0, Math.max(1, Math.min(2, over))).reduce((a, b) => a + b, 0);
    return goods[0] + goods[1] + goods[2] - DUCAT < discarded ? swap : best;
  }

  function pennantChoice(s, list) {
    const player = s.players[seat];
    const bare = player.statues > 0 && s.plinthOwner.some((owner, i) => owner === seat && !s.statue[i]);
    const lines = [6, bare ? 14 : 5, 11, 3, 5, 3.5];
    let best = list[0];
    let top = -1;
    for (const one of list) {
      const row = Math.floor(one.cell / 3);
      const col = one.cell % 3;
      const inRow = [0, 1, 2].reduce((n, i) => n + player.pennants[row * 3 + i], 0);
      const inCol = [0, 1, 2].reduce((n, i) => n + player.pennants[i * 3 + col], 0);
      const worth = lines[row] / (inRow * inRow) + lines[3 + col] / (inCol * inCol);
      if (worth > top) { top = worth; best = one; }
    }
    return best;
  }

  /** Answers the sub-questions that follow a choice. Returns the new state; `path` gets the answers. */
  function finish(s, path, depth, stroll = false) {
    let now = s;
    for (let i = 0; i < 40 && now.stack.length; i += 1) {
      const k = kind(now);
      if (seatToAct(now) !== seat) { // a rival over the limit, during my turn
        now = step(now, discardChoice(now, getValidActions(now).filter((a) => !isExtra(a))));
        continue;
      }
      if (!(SUB.has(k) || k === 'discard' || (stroll && k === 'stroll'))) break;
      const choice = answer(now, depth + 1);
      path?.push(entry(now, choice));
      now = step(now, choice);
    }
    return now;
  }

  /** Runs on to the next branching point, or to the end of the turn. */
  function settle(s, path) {
    let now = s;
    for (let i = 0; i < 80 && now.stack.length; i += 1) {
      if (seatToAct(now) === seat && BRANCH.has(kind(now))) break;
      if (seatToAct(now) !== seat) {
        now = step(now, discardChoice(now, getValidActions(now).filter((a) => !isExtra(a))));
        continue;
      }
      const choice = answer(now, 0);
      path.push(entry(now, choice));
      now = step(now, choice);
    }
    return now;
  }

  /** Goods handed over that the player will miss least. */
  function giveChoice(s, list) {
    const player = s.players[seat];
    let best = list[0];
    let low = Infinity;
    for (const one of list) {
      let cost = one.ducats * 1.8;
      one.goods.forEach((n, good) => { for (let i = 1; i <= n; i += 1) cost += goodWorth(good, player.goods[good] - i); });
      if (cost < low) { low = cost; best = one; }
    }
    return best;
  }

  /**
   * The best answer to one small question. A question met while trying out an
   * answer (depth above 0) is settled by rule of thumb, or the work would multiply.
   */
  function answer(s, depth = 0) {
    const k = kind(s);
    const all = getValidActions(s);
    if (k === 'discard') return discardChoice(s, all);
    const main = all.filter((a) => !isExtra(a));
    let pool = main.length ? main : all;
    if (k === 'boatsReady' && set.tools) pool = all.filter((a) => a.type !== 'swap');
    if (pool.length === 1) return pool[0];
    if (k === 'pennant') return pennantChoice(s, pool);
    if (k === 'give') return giveChoice(s, pool);
    if (k === 'anyGood') {
      const { goods } = s.players[seat];
      return pool.reduce((best, one) => (goodWorth(one.good, goods[one.good]) > goodWorth(best.good, goods[best.good]) ? one : best));
    }
    if (depth > 0 && (k === 'rewards' || k === 'stroll')) return pool[0];
    if (k === 'stroll') { // a stop is taken only if it leaves things better than they are
      let best = pool.find((a) => a.type === 'walkOn') ?? pool[0];
      let top = raw(s) + 0.01;
      for (const one of pool) {
        if (one.type !== 'stop') continue;
        const worth = value(depth ? step(s, one) : finish(step(s, one), null, depth));
        if (worth > top) { top = worth; best = one; }
      }
      return best;
    }
    let best = pool[0];
    let top = -Infinity;
    for (const one of pool) {
      let after = step(s, one);
      if (!depth) after = finish(after, null, depth, one.type === 'tool');
      if (k === 'walk' && !depth) after = settle(after, []); // switch "walk": judge the whole stroll
      const worth = value(after);
      if (worth > top) { top = worth; best = one; }
    }
    return best;
  }

  // --------------------------------------------------------------- whole turns

  /** At the end of a card: use what tools and swaps help, then end the turn. */
  function leaf(s, path, out) {
    if (!(mine(s) && kind(s) === 'more')) {
      out.push({ value: value(s), path, end: s, more: null });
      return;
    }
    let now = s;
    const trail = path.slice();
    const endOf = (from, list) => {
      const end = step(from, { type: 'end', id: 'end' });
      return settle(end, list);
    };
    let tail = [{ k: 'more', id: 'end' }];
    let end = endOf(now, tail);
    let best = value(end);
    if (set.tools) {
      for (let round = 0; round < 4 && mine(now) && kind(now) === 'more'; round += 1) {
        let found = null;
        for (const one of getValidActions(now).filter(isExtra)) {
          const added = [entry(now, one)];
          const after = finish(step(now, one), added, 0, true);
          if (!(mine(after) && kind(after) === 'more')) continue;
          const rest = [{ k: 'more', id: 'end' }];
          const ended = endOf(after, rest);
          const worth = value(ended);
          if (worth > best + 0.05) { best = worth; found = { after, added, ended, rest }; }
        }
        if (!found) break;
        now = found.after;
        trail.push(...found.added);
        end = found.ended;
        tail = found.rest;
      }
    }
    out.push({ value: best, path: [...trail, ...tail], end, more: now, stem: trail });
  }

  /** Every place a card just played could build. */
  function targets(s, path, out) {
    const all = getValidActions(s);
    const main = all.filter((a) => !isExtra(a));
    for (const one of main.length ? main : all) {
      const trail = [...path, entry(s, one)];
      const after = settle(step(s, one), trail);
      if (mine(after) && kind(after) === 'job' && !main.length) targets(after, trail, out);
      else leaf(after, trail, out);
    }
  }

  /** Every first move from the start of a turn (or of a second card). */
  function moves(s, path, out, downs) {
    const all = getValidActions(s).filter((a) => !isExtra(a));
    const plays = all.filter((a) => a.type === 'play');
    const useful = new Map();
    for (const one of plays) if (one.up) useful.set(one.card, (useful.get(one.card) ?? 0) + 1);
    const rank = (a) => (useful.get(a.card) ?? 0) * 2 + (a.card === 'gather' ? 0 : 1);
    const tried = plays.filter((a) => a.up);
    for (let side = 0; side < 4; side += 1) {
      tried.push(...plays.filter((a) => !a.up && a.side === side).sort((a, b) => rank(a) - rank(b) || (a.card < b.card ? -1 : 1)).slice(0, downs));
    }
    const rest = all.find((a) => a.type === 'rest');
    if (rest) tried.push(rest);
    for (const one of tried) {
      const trail = [...path, entry(s, one)];
      const after = settle(step(s, one), trail);
      const before = out.length;
      if (mine(after) && kind(after) === 'job') targets(after, trail, out);
      else leaf(after, trail, out);
      if (one.type === 'rest') for (let i = before; i < out.length; i += 1) out[i].isRest = true;
    }
  }

  /** The candidates from the best first moves when a second card is paid for. */
  function withSeconds(list) {
    const out = list.slice();
    const open = list.filter((one) => one.more && !one.isRest && getValidActions(one.more).some((a) => a.type === 'second'))
      .sort((a, b) => b.value - a.value).slice(0, set.seconds);
    for (const first of open) {
      if (set.secondChance < 1 && random(rng) >= set.secondChance) continue;
      const choice = getValidActions(first.more).find((a) => a.type === 'second');
      const trail = [...first.stem, entry(first.more, choice)];
      const after = settle(step(first.more, choice), trail);
      const found = [];
      if (mine(after) && kind(after) === 'turn') moves(after, trail, found, 1);
      let best = null;
      for (const one of found) if (!best || one.value > best.value) best = one;
      if (best && best.value > first.value) out.push(best);
    }
    return out;
  }

  /** Plays a whole turn of this seat and returns the state at its end. */
  function turn(state) {
    const found = [];
    moves(state, [], found, set.downs);
    let best = null;
    for (const one of withSeconds(found)) if (!best || one.value > best.value) best = one;
    return best ? best.end : state;
  }

  /**
   * The value of a finished turn after the rivals have moved and this player has
   * had `horizon` more turns, everyone playing simply.
   */
  function playForward(end, others) {
    // Garden tools are put aside while playing forward: the engine tries every
    // order of using them to see what can be paid, which takes far too long here.
    let now = { ...end, players: end.players.map((p) => ({ ...p, tools: [] })) };
    let own = 0;
    for (let i = 0; i < 16 && own < set.horizon; i += 1) {
      if (!now.between || now.between.next === null) break;
      now = continueGame(now).state;
      work.done += 1;
      if (!now.stack.length || kind(now) !== 'turn') break;
      const who = seatToAct(now);
      if (who === seat) own += 1;
      now = others[who].turn(now);
    }
    now = { ...now, players: now.players.map((p, i) => ({ ...p, tools: [...end.players[i].tools, ...p.tools] })) };
    return valueOf(now, seat, style, weights);
  }

  /** The best of the first few candidates once each has been played forward. */
  function lookAhead(state, list) {
    const top = list.slice(0, set.ahead);
    const rest = list.find((one) => one.isRest);
    if (rest && !top.includes(rest)) top[top.length - 1] = rest;
    const others = state.players.map((_, who) => createThinker(who, rng, 'forward', who === seat ? style : 'balanced', work));
    const sums = top.map(() => 0);
    let samples = 0;
    // The budget counts all the work of this plan, so a turn with much to list looks less far.
    while (samples < set.samples && (!samples || work.done < set.budget)) {
      // Every candidate meets the same face-down piles, so that they compare fairly.
      const seed = { ...rng };
      for (let i = 0; i < top.length; i += 1) {
        // The first time through, stop taking on candidates once the budget is spent.
        if (!samples && i >= 3 && work.done >= set.budget) { top.length = i; break; }
        const dice = { ...seed };
        sums[i] += top[i].end.between ? playForward(shuffleHidden(top[i].end, dice), others) : top[i].value;
      }
      random(rng);
      samples += 1;
    }
    let best = top[0];
    let score = -Infinity;
    top.forEach((one, i) => {
      const worth = (1 - set.gamma) * one.value + set.gamma * sums[i] / samples;
      if (worth > score) { score = worth; best = one; }
    });
    return best;
  }

  /** The plan from here: the list of answers for the rest of this turn. */
  function plan(state) {
    const k = kind(state);
    if (!BRANCH.has(k) || state.turn.seat !== seat) {
      const choice = answer(state, 0);
      return [entry(state, choice)];
    }
    const view = shuffleHidden(state, rng);
    let list = [];
    if (k === 'turn') moves(view, [], list, set.downs);
    else if (k === 'job') targets(view, [], list);
    else leaf(view, [], list);
    list = withSeconds(list);
    list.sort((a, b) => b.value - a.value);
    if (set.ahead && list.length > 1) return lookAhead(state, list).path;
    return list[0].path;
  }

  return { plan, answer, turn };
}
