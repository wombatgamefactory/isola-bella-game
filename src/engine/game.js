// The rules in motion. Rule numbers are those of the rules, v1.
//
//   getValidActions(state)      every legal choice of the player to act
//   applyAction(state, choice)  plays one and returns { state, events }
//
// `state.stack` holds the decisions still to be made, the current one last. A
// frame is { k: kind, seat, ... }. Some kinds are not decisions but steps the
// engine takes by itself (AUTOMATIC below). After each choice the engine runs on
// until somebody has a real choice, so getValidActions gives nothing (the game is
// over) or at least two choices. A choice with one answer is played for the
// player and reported with auto: true.
//
// Swaps (8.3) and garden tools (11.7) are allowed at any point in a turn. They
// are listed with the other choices, but alone they do not stop the game: see
// `forcedChoice` and setPause.

import { FETES, GOODS, RULES } from './constants.js';
import { configOf } from './config.js';
import {
  block, freePlinthSpaces, goodsText, actionId, helpFor, mainChoices, playsOf, playBlock, plantSlots, restBlock, secondBlock, secondCost,
  sideChoices, stopsOf, swapBlock, targetsOf, toolBlock,
} from './moves.js';
import { ambassadorScores, feteForecast, scorePlants, standings } from './scoring.js';
import { allViews, cardsPlayed, cloneState, countStatues, startTurn, stored, viewOf } from './state.js';
import { readyAdmirer, shortfall, toolUsesLeft, walletOf } from './wallet.js';

// The list events are being added to, or null when nobody wants them.
let log = null;
const emit = (type, fields) => { if (log) log.push({ type, ...fields }); };

const top = (s) => s.stack.at(-1);
const GOOD_CODES = { SOIL: 0, MARBLE: 1, GRAIN: 2, TIMBER: 3 };

// ================================================================== gains

function gainPoints(s, seat, amount, source) {
  if (!amount) return;
  const p = s.players[seat];
  p.points += amount;
  p.sources[source] = (p.sources[source] ?? 0) + amount;
  emit('points', { seat, amount, source, total: p.points });
}

function gainInfluence(s, seat, amount, source) { // 11.15: beyond the end of the track is lost
  if (!amount) return;
  const p = s.players[seat];
  const max = configOf(s).setup.influenceMax;
  const gained = Math.min(max - p.influence, amount);
  p.influence += gained;
  emit('influence', { seat, amount: gained, lost: amount - gained, source, total: p.influence });
}

function gainGoods(s, seat, goods, source) {
  if (!goods.some(Boolean)) return;
  const p = s.players[seat];
  goods.forEach((n, i) => { p.goods[i] += n; });
  emit('goods', { seat, goods, source });
}

function gainFavour(s, seat, amount, source) { // 11.11 to 11.13
  const cfg = configOf(s);
  const p = s.players[seat];
  const from = p.favour;
  p.favour = Math.min(cfg.setup.favourMax, from + amount);
  emit('favour', { seat, amount: p.favour - from, lost: from + amount - p.favour, source, total: p.favour });
  const frames = [];
  cfg.favourSteps.forEach((mark, step) => {
    if (!(from < mark && mark <= p.favour)) return;
    if (s.tokens[step].length) frames.push({ k: 'token', seat, step });
    else emit('noToken', { seat, step });
  });
  s.stack.push(...frames.reverse()); // lower step first
}

/** Gives a coded reward. `source` is a key of POINT_SOURCES. */
function giveEffect(s, seat, effect, amount, source, extra = {}) {
  const cfg = configOf(s);
  const p = s.players[seat];
  if (effect in GOOD_CODES) { gainGoods(s, seat, [0, 1, 2, 3].map((i) => (i === GOOD_CODES[effect] ? amount : 0)), source); return; }
  switch (effect) {
    case 'POINTS': gainPoints(s, seat, amount, source); break;
    case 'INFLUENCE': gainInfluence(s, seat, amount, source); break;
    case 'FAVOUR': gainFavour(s, seat, amount, source); break;
    case 'DUCATS':
      p.ducats += amount;
      emit('ducats', { seat, amount, source });
      break;
    case 'ANY_GOOD': s.stack.push({ k: 'anyGood', seat, left: amount, source }); break;
    case 'BUY_PLANT': s.stack.push({ k: 'plant', seat, discount: amount, free: false, left: 1, source, ...extra }); break;
    case 'FREE_PLANT': s.stack.push({ k: 'plant', seat, discount: 0, free: true, left: amount, source }); break;
    case 'TAKE_TOOL': // 10.3
      if (s.toolsUp.length) s.stack.push({ k: 'takeTool', seat });
      else {
        emit('nothing', { seat, what: 'tool' });
        gainPoints(s, seat, RULES.noToolPoints, 'spare');
      }
      break;
    case 'PENNANT': s.stack.push({ k: 'pennant', seat }); break;
    case 'FREE_STATUE': // 10.7, 10.9, 10.11
      if (p.statues && s.plinthOwner.some((owner, i) => owner === seat && !s.statue[i])) s.stack.push({ k: 'freeStatue', seat });
      else {
        emit('nothing', { seat, what: 'freeStatue' });
        gainPoints(s, seat, RULES.freePiecePoints, 'spare');
      }
      break;
    case 'FREE_PLINTH': // 10.7, 10.8, 10.11
      if (p.plinths && freePlinthSpaces(s, seat).length) s.stack.push({ k: 'freePlinth', seat });
      else {
        emit('nothing', { seat, what: 'freePlinth' });
        gainPoints(s, seat, RULES.freePiecePoints, 'spare');
      }
      break;
    case 'GOODS_OFF_BOATS': s.stack.push({ k: 'offBoats', seat, left: amount, taken: 0 }); break; // 11.8
    case 'STROLL': s.stack.push({ k: 'stroll', seat, left: amount, stops: [], times: 1 }); break; // 11.9
    default: throw new Error(`The engine does not know the reward "${effect}".`);
  }
}

// =============================================================== admirers

const useAdmirer = (s, seat, admirer) => {
  s.turn.admirersUsed.push(`${seat}:${admirer}`);
  emit('admirerWorked', { seat, admirer });
};

/** Rewards of the player's admirers that work on one of these triggers (11.1 to 11.3). */
function admirerItems(s, seat, ...triggers) {
  const cfg = configOf(s);
  return s.players[seat].admirers.map((id) => cfg.admirers[id])
    .filter((one) => triggers.includes(one.trigger) && one.id !== s.turn.newAdmirer && !s.turn.admirersUsed.includes(`${seat}:${one.id}`))
    .map((one) => ({ effect: one.effect, amount: one.amount, source: 'admirers', admirer: one.id }));
}

// ======================================================= rewards in any order

const pushRewards = (s, seat, items) => { if (items.length) s.stack.push({ k: 'rewards', seat, items }); };

// True if taking this reward before the others can never cost the player anything,
// so there is no need to ask about the order (6.1 step 3, 10.6, 12.1).
function orderIsFree(s, frame, item) {
  const p = s.players[frame.seat];
  if (item.effect === 'TAKE_TOOL') return true; // 10.3: at once
  if (p.pause === 'always') return false;
  if (item.effect in GOOD_CODES || ['POINTS', 'DUCATS', 'ANY_GOOD'].includes(item.effect)) return true;
  const { favourSteps, setup } = configOf(s);
  const crosses = (n) => favourSteps.some((mark, step) => p.favour < mark && mark <= p.favour + n && s.tokens[step].length);
  if (item.effect === 'FAVOUR') return !crosses(item.amount);
  if (item.effect === 'INFLUENCE') { // near the end of the track, spending first may be better
    const coming = frame.items.reduce((sum, one) => sum + (one.effect === 'INFLUENCE' ? one.amount : 0), 0);
    const canSpend = frame.items.some((one) => !(one.effect in GOOD_CODES) && !['POINTS', 'DUCATS', 'ANY_GOOD', 'INFLUENCE'].includes(one.effect));
    return !canSpend || p.influence + coming <= setup.influenceMax;
  }
  return false;
}

function takeReward(s, frame, index) {
  const item = frame.items[index];
  frame.items = frame.items.filter((_, i) => i !== index);
  if (!frame.items.length) s.stack.splice(s.stack.indexOf(frame), 1);
  if (item.admirer) {
    if (s.turn.admirersUsed.includes(`${frame.seat}:${item.admirer}`)) return;
    if (item.effect !== 'BUY_PLANT') useAdmirer(s, frame.seat, item.admirer); // a plant not bought leaves it free to work later
  }
  giveEffect(s, frame.seat, item.effect, item.amount, item.source, item.admirer ? { admirer: item.admirer } : {});
}

// ================================================================= building

function layPlinth(s, seat, id, free) { // 7.3
  const cfg = configOf(s);
  const p = s.players[seat];
  const space = cfg.plinths.find((one) => one.id === id);
  const from = viewOf(s, space.side);
  s.plinthOwner[space.index] = seat;
  p.plinths -= 1;
  emit('plinthLaid', { seat, space: id, side: space.side, terrace: space.terrace, free });
  emit('viewChanged', { side: space.side, from, to: from - space.value });
  gainPoints(s, seat, space.value, 'plinths');
  pushRewards(s, seat, admirerItems(s, seat, 'LAY_OR_RAISE')); // 10.10
}

function raiseStatue(s, seat, id, free) { // 7.4
  const cfg = configOf(s);
  const p = s.players[seat];
  const space = cfg.plinths.find((one) => one.id === id);
  s.statue[space.index] = 1;
  p.statues -= 1;
  emit('statueRaised', { seat, space: id, side: space.side, terrace: space.terrace, free });
  pushRewards(s, seat, [
    ...(space.favour ? [{ effect: 'FAVOUR', amount: space.favour, source: 'statue' }] : []),
    ...admirerItems(s, seat, 'LAY_OR_RAISE', 'RAISE'),
  ]);
}

function doBuild(s, seat, target) {
  const cfg = configOf(s);
  const p = s.players[seat];
  const { job, side, terrace } = target;
  if (job === 'lay') layPlinth(s, seat, target.space, false);
  if (job === 'raise') raiseStatue(s, seat, target.space, false);
  if (job === 'feature') { // 7.5
    const space = cfg.features.find((one) => one.id === target.space);
    const tile = cfg.tiles[target.tile];
    s.featureTile[space.index] = tile.id;
    s.featureOwner[space.index] = seat;
    emit('featureAdded', { seat, space: space.id, side, terrace, tile: tile.id });
    const gap = s.display[terrace].indexOf(tile.id);
    s.display[terrace][gap] = s.tilePiles[terrace].pop() ?? null;
    emit('displayFilled', { terrace, index: gap, tile: s.display[terrace][gap] });
    pushRewards(s, seat, [
      { effect: tile.effect, amount: tile.amount, source: 'features' },
      { effect: 'PENNANT', amount: 1, source: 'pennants' },
      ...admirerItems(s, seat, 'ADD_FEATURE'),
    ]);
  }
  if (job === 'peacock') { // 7.6
    const pile = side * 3 + terrace;
    const items = admirerItems(s, seat, 'RELEASE_PEACOCK'); // before the new one arrives (11.2)
    p.peacocks[side] -= 1;
    p.admirers.push(target.admirer);
    s.turn.newAdmirer = target.admirer;
    emit('peacockReleased', { seat, side, left: p.peacocks[side], admirer: target.admirer });
    s.admirerUp[pile] = s.admirerPiles[pile].pop() ?? null;
    emit('admirerTurned', { side, terrace, admirer: s.admirerUp[pile] });
    const { tool } = cfg.columns[side];
    if (cfg.peacocksPerColumn - p.peacocks[side] === tool.afterPeacock) items.unshift({ effect: tool.effect, amount: tool.amount, source: 'workshop' }); // 10.3
    pushRewards(s, seat, items);
  }
  if (job === 'landing') { // 7.7
    const space = cfg.stages.find((one) => one.id === target.space);
    s.stageOwner[space.index] = seat;
    emit('stageBuilt', { seat, space: space.id, side, number: space.number });
    gainPoints(s, seat, space.points, 'stages');
    pushRewards(s, seat, [{ effect: 'PENNANT', amount: 1, source: 'pennants' }, ...admirerItems(s, seat, 'BUILD_STAGE')]);
  }
}

// =================================================================== goods

/** Takes goods and ducats from a player. Goods load their boats; ducats load nothing (8.4, 8.5). */
function spend(s, seat, { goods, ducats, influence = 0 }, purpose, loads = true) {
  const cfg = configOf(s);
  const p = s.players[seat];
  goods.forEach((n, i) => { p.goods[i] -= n; });
  p.ducats -= ducats;
  p.influence -= influence;
  emit('spent', { seat, goods, ducats, influence, purpose });
  if (!loads) return;
  goods.forEach((amount, good) => {
    if (!amount) return;
    const side = cfg.sideOfGood[good];
    s.boats[side] += amount;
    emit('loaded', { seat, side, good, amount, load: s.boats[side], full: cfg.boatSize });
  });
}

function sail(s, side) { // 9.3 to 9.6
  const cfg = configOf(s);
  const { gives } = cfg.sides[side];
  let load = cfg.boatSize;
  s.boats[side] -= load;
  const payments = [];
  const pay = (seat, space, reason) => {
    s.players[seat].goods[gives] += 1;
    payments.push({ seat, space, reason });
    load -= 1;
  };
  if (cfg.variants.filler === 'on') pay(s.turn.seat, null, 'filler'); // switch "filler"
  const stages = cfg.stages.filter((one) => one.side === side && s.stageOwner[one.index] !== null).sort((a, b) => b.number - a.number);
  for (const one of stages) if (load) pay(s.stageOwner[one.index], one.id, 'stage'); // farthest first
  if (load && stages.length) pay(s.stageOwner[stages[0].index], stages[0].id, 'farthest');
  emit('boatSailed', { side, good: gives, load: cfg.boatSize, payments, lost: load, aboard: s.boats[side] });
  for (const { seat } of s.players) { // the Baroness: on anyone's turn, once a turn
    if (!stages.some((one) => s.stageOwner[one.index] === seat)) continue;
    for (const item of admirerItems(s, seat, 'BOAT_SAILS')) {
      useAdmirer(s, seat, item.admirer);
      giveEffect(s, seat, item.effect, item.amount, item.source);
    }
  }
}

function sailFullBoats(s) { // 9.2: soil, marble, grain, timber
  const cfg = configOf(s);
  for (let good = 0; good < 4; good += 1) {
    const side = cfg.sideOfGood[good];
    while (s.boats[side] >= cfg.boatSize) sail(s, side);
  }
}

// ==================================================== the Sundial and fêtes

function moveSundial(s, seat) { // 12.1 step 4, 12.4
  const cfg = configOf(s);
  if (s.phase === 'last') { emit('sundialStill', { seat, reason: 'lastTurn' }); return; } // 14.3
  if (cfg.variants.sundial === 'turns' && s.sundial.last === seat) { // switch "sundial"
    emit('sundialStill', { seat, reason: 'samePlayer' });
    return;
  }
  s.sundial.last = seat;
  s.sundial.done += 1;
  const of = cfg.sundial[s.sundial.fete];
  emit('sundialMoved', { seat, done: s.sundial.done, of, fete: s.sundial.fete });
  if (s.sundial.done < of) return;
  if (s.sundial.fete === 3) { // 14.1, 14.2
    s.phase = 'last';
    s.lastLeft = s.players.slice(1).map((_, i) => (seat + 1 + i) % s.players.length);
    emit('lastTurns', { seat, seats: s.lastLeft.slice() });
    return;
  }
  holdFete(s);
  s.sundial.fete += 1; // 13.5
  s.sundial.done = 0;
}

function holdFete(s) { // 13.3
  const { fete, statues, favour, totals } = feteForecast(s);
  const { key } = FETES[fete];
  emit('feteStarted', { fete, views: allViews(s) });
  for (const p of s.players) {
    const mine = statues.filter((one) => one.seat === p.seat);
    for (const one of mine) emit('statueScored', { fete, ...one });
    gainPoints(s, p.seat, mine.reduce((sum, one) => sum + one.points, 0), key);
    gainPoints(s, p.seat, favour[p.seat], 'favour');
  }
  emit('feteEnded', { fete, totals });
}

function finalScoring(s) { // 14.4
  const cfg = configOf(s);
  holdFete(s);
  s.sundial.fete = 4;
  for (const p of s.players) {
    const { points, sets } = scorePlants(p.plants, cfg.setPoints);
    emit('plantsScored', { seat: p.seat, sets, points });
    gainPoints(s, p.seat, points, 'plants');
  }
  for (const p of s.players) {
    for (const one of ambassadorScores(s, p.seat)) {
      emit('ambassadorScored', { seat: p.seat, ...one });
      gainPoints(s, p.seat, one.points, 'ambassadors');
    }
  }
  s.phase = 'over';
  s.stack = [];
  const ranking = standings(s);
  s.result = { ranking, winners: ranking.filter((row) => row.rank === 1).map((row) => row.seat) };
  emit('gameEnded', s.result);
}

// =================================================================== turns

function finishTurn(s, stop) {
  const { number, seat, rest } = s.turn;
  emit('turnEnded', {
    seat, turn: number, rest, views: allViews(s), boats: s.boats.slice(), sundial: { ...s.sundial },
    players: s.players.map((p) => ({
      points: p.points, sources: { ...p.sources }, influence: p.influence, favour: p.favour, goods: p.goods.slice(), ducats: p.ducats,
      statues: countStatues(s, p.seat), plinths: p.plinths, rests: p.rests, turns: p.turns, cards: cardsPlayed(p),
    })),
  });
  const next = s.phase === 'last' ? s.lastLeft.shift() ?? null : (seat + 1) % s.players.length;
  s.stack = [];
  if (stop) s.between = { next };
  else goOn(s, next);
}

function goOn(s, next) {
  if (next === null) { finalScoring(s); return; }
  startTurn(s, next);
  emit('turnStarted', { seat: next, turn: s.turn.number, last: s.turn.last });
}

// Takes one step that needs no choice. False if the player has to choose.
function step(s, stop) {
  const frame = top(s);
  if (!frame) return false;
  const { seat } = frame;
  const cfg = configOf(s);
  switch (frame.k) {
    case 'boats': // 6.1 step 4
      s.stack.pop();
      sailFullBoats(s);
      s.turn.newAdmirer = null; // from the next card it may work (11.2)
      return true;
    case 'takeBack': // 12.1 step 2
      s.stack.pop();
      s.players[seat].hand = cfg.hand.slice();
      s.players[seat].slots = [null, null, null, null];
      emit('cardsBack', { seat, cards: frame.cards });
      return true;
    case 'startStroll': // 12.1 step 3
      s.stack.pop();
      s.stack.push(cfg.variants.walk === 'split' ? { k: 'walk', seat, max: frame.cards } : { k: 'stroll', seat, left: frame.cards, stops: [], times: 1 });
      return true;
    case 'stroll':
      if (!frame.pass) return false;
      walkOn(s, frame); // switch "walk": sides passed without a stop
      return true;
    case 'sundial':
      s.stack.pop();
      moveSundial(s, seat);
      return true;
    case 'endTurn': { // 6.3
      s.stack.pop();
      sailFullBoats(s);
      s.stack.push({ k: 'limit', seat });
      return true;
    }
    case 'limit': { // 6.3: clockwise from the player whose turn it is
      const n = s.players.length;
      for (let i = 0; i < n; i += 1) {
        const who = (seat + i) % n;
        const over = stored(s.players[who]) - cfg.setup.storehouseSize;
        if (over > 0) { s.stack.push({ k: 'discard', seat: who, over }); return true; }
      }
      s.stack.pop();
      finishTurn(s, stop);
      return true;
    }
    case 'discard': // 6.3: a swap may have made room
      frame.over = stored(s.players[seat]) - cfg.setup.storehouseSize;
      if (frame.over > 0) return false;
      s.stack.pop();
      return true;
    case 'rewards': {
      frame.items = frame.items.filter((item) => !item.admirer || !s.turn.admirersUsed.includes(`${seat}:${item.admirer}`));
      if (!frame.items.length) { s.stack.pop(); return true; }
      const index = frame.items.length === 1 ? 0 : frame.items.findIndex((item) => orderIsFree(s, frame, item));
      if (index < 0) return false;
      takeReward(s, frame, index);
      return true;
    }
    case 'plant':
      if (s.nursery.some(Boolean)) return false;
      s.stack.pop(); // 11.21
      emit('nothing', { seat, what: 'plant' });
      return true;
    default: return false;
  }
}

function walkOn(s, frame) { // 12.5, 12.9
  const p = s.players[frame.seat];
  const side = p.guest;
  p.guest = (p.guest + 1) % 4;
  frame.left -= 1;
  frame.stops = [];
  if (frame.pass) frame.pass -= 1;
  if (!frame.left) s.stack.splice(s.stack.indexOf(frame), 1);
  emit('strolled', { seat: frame.seat, side, guest: p.guest, gate: p.guest === 0 });
  if (p.guest === 0) gainFavour(s, frame.seat, RULES.gateFavour, 'gate');
}

// ================================================================= choices

// Carries out one choice, already known to be legal. Leaves the stack ready for step().
function perform(s, a) {
  const cfg = configOf(s);
  const frame = top(s);
  const { seat } = frame;
  const p = s.players[seat];
  const pop = () => s.stack.pop();
  switch (a.type) {
    case 'play': { // 6.1
      const { card, side, up } = a;
      const as = up ? a.as ?? card : null;
      pop();
      p.hand.splice(p.hand.indexOf(card), 1);
      p.slots[side] = { card, as, up };
      s.turn.cards += 1;
      s.turn.newAdmirer = null;
      emit('cardPlayed', { seat, card, as, side, up, second: s.turn.second, inCycle: cardsPlayed(p) });
      s.stack.push({ k: 'more', seat }, { k: 'boats', seat }, { k: 'boatsReady', seat });
      const help = helpFor(s, seat, side); // step 2
      if (help.cavalier) useAdmirer(s, seat, help.cavalier);
      if (help.goods) {
        const goods = [0, 0, 0, 0];
        goods[cfg.sides[side].gives] = help.goods;
        emit('help', { seat, side, amount: help.goods, plinths: help.plinths, guest: help.guest, statues: help.statues });
        gainGoods(s, seat, goods, 'help');
      }
      if (up && cfg.jobs[as].home === side) gainInfluence(s, seat, RULES.homeInfluence, 'home'); // 6.8
      if (as === 'gather') { // 7.2
        const goods = [0, 0, 0, 0];
        goods[cfg.sides[side].gives] = RULES.gatherGoods;
        gainGoods(s, seat, goods, 'gather');
      } else if (up) s.stack.push({ k: 'job', seat, job: as, side });
      else { // 6.9: an Audience
        s.stack.push({ k: 'audience', seat, plant: true, gift: true });
        const hourglass = p.tools.find((id) => cfg.tools[id].effect === 'AUDIENCE_INFLUENCE');
        if (hourglass && !s.turn.toolUses[hourglass]) {
          s.turn.toolUses[hourglass] = 1;
          emit('toolUsed', { seat, tool: hourglass });
          gainInfluence(s, seat, cfg.tools[hourglass].amount, 'audience');
        } else {
          gainInfluence(s, seat, RULES.audienceInfluence, 'audience');
          if (hourglass && toolUsesLeft(s, seat, hourglass)) s.stack.push({ k: 'twice', seat, tool: hourglass }); // the Viscount may double it
        }
      }
      break;
    }
    case 'twice': {
      pop();
      s.turn.toolUses[frame.tool] += 1;
      useAdmirer(s, seat, readyAdmirer(s, seat, 'TOOL_TWICE'));
      emit('toolUsed', { seat, tool: frame.tool });
      gainInfluence(s, seat, cfg.tools[frame.tool].amount - RULES.audienceInfluence, 'audience');
      break;
    }
    case 'build': pop(); s.stack.push({ k: 'pay', seat, target: a }); break;
    case 'pay':
      pop();
      spend(s, seat, a, frame.target.job);
      doBuild(s, seat, frame.target);
      break;
    case 'done': case 'sail': pop(); break;
    case 'end': pop(); s.stack.push({ k: 'endTurn', seat }); break;
    case 'second': { // 6.1 step 5
      const { influence, tool } = secondCost(s, seat);
      pop();
      if (tool) {
        s.turn.toolUses[tool] = (s.turn.toolUses[tool] ?? 0) + 1;
        emit('toolUsed', { seat, tool });
      }
      s.turn.second = true;
      spend(s, seat, { goods: [0, 0, 0, 0], ducats: 0, influence }, 'second');
      s.stack.push({ k: 'turn', seat });
      break;
    }
    case 'rest': { // 12.1
      const cards = cardsPlayed(p);
      pop();
      s.turn.rest = true;
      p.rests += 1;
      emit('restStarted', { seat, cards, slots: p.slots.slice() });
      s.stack.push({ k: 'more', seat }, { k: 'sundial', seat }, { k: 'startStroll', seat, cards }, { k: 'takeBack', seat, cards });
      const items = [];
      p.slots.forEach((slot, side) => { // step 1, 10.2
        if (!slot) return;
        const column = cfg.columns[side];
        const gone = cfg.peacocksPerColumn - p.peacocks[side];
        for (const one of [...column.always, ...column.peacocks.slice(0, gone).flat()]) items.push({ ...one, source: 'workshop', side });
      });
      pushRewards(s, seat, items);
      break;
    }
    case 'walk': pop(); s.stack.push({ k: 'stroll', seat, left: a.sides, stops: [], times: 2, pass: a.sides - 1 }); break;
    case 'walkOn': walkOn(s, frame); break;
    case 'stop': { // 12.6, 12.8
      if (frame.stops.length) useAdmirer(s, seat, readyAdmirer(s, seat, 'EXTRA_STOP')); // the Baron
      frame.stops = [...frame.stops, a.space];
      emit('stopMade', { seat, side: a.side, space: a.space, tile: a.tile, owner: a.owner, fee: a.fee, times: frame.times });
      if (a.fee) {
        p.influence -= a.fee;
        emit('spent', { seat, goods: [0, 0, 0, 0], ducats: 0, influence: a.fee, purpose: 'stop' });
        if (a.owner >= 0) gainInfluence(s, a.owner, a.fee, 'visitor');
      }
      const tile = cfg.tiles[a.tile];
      const item = { effect: tile.effect, amount: a.owner === -1 ? tile.printed : tile.amount, source: 'features' };
      pushRewards(s, seat, Array(frame.times).fill(item));
      break;
    }
    case 'gift': frame.gift = false; s.stack.push({ k: 'give', seat, count: RULES.giftGoods, purpose: 'gift' }); break;
    case 'swap': s.stack.push({ k: 'give', seat, count: RULES.swapGoods, purpose: 'swap' }); break;
    case 'give': {
      pop();
      if (frame.purpose === 'swap') { // 8.3, 8.5
        spend(s, seat, a, 'swap', false);
        giveEffect(s, seat, 'DUCATS', RULES.swapDucats, 'swap');
      } else {
        spend(s, seat, a, frame.purpose);
        if (frame.purpose === 'gift') giveEffect(s, seat, 'FAVOUR', RULES.giftFavour, 'gift');
        else giveEffect(s, seat, cfg.tools[frame.tool].effect, cfg.tools[frame.tool].amount, 'tools');
      }
      break;
    }
    case 'tool': { // 11.7
      const tool = cfg.tools[a.tool];
      if (s.turn.toolUses[a.tool]) useAdmirer(s, seat, readyAdmirer(s, seat, 'TOOL_TWICE')); // the Viscount
      s.turn.toolUses[a.tool] = (s.turn.toolUses[a.tool] ?? 0) + 1;
      s.turn.toolUsed = true;
      emit('toolUsed', { seat, tool: a.tool });
      if (tool.pay === 'GOOD') s.stack.push({ k: 'give', seat, count: tool.cost, purpose: 'tool', tool: a.tool }); // 11.10
      else {
        spend(s, seat, { goods: [0, 0, 0, 0], ducats: 0, influence: tool.cost }, 'tool');
        giveEffect(s, seat, tool.effect, tool.amount, 'tools');
      }
      break;
    }
    case 'offBoat': {
      const { gives } = cfg.sides[a.side];
      s.boats[a.side] -= 1;
      p.goods[gives] += 1;
      frame.left -= 1;
      frame.taken += 1;
      if (!frame.left || !s.boats.some(Boolean)) pop();
      emit('goodOffBoat', { seat, side: a.side, good: gives, load: s.boats[a.side] });
      break;
    }
    case 'take': takeReward(s, frame, a.index); break;
    case 'good':
      frame.left -= 1;
      if (!frame.left) pop();
      gainGoods(s, seat, [0, 1, 2, 3].map((i) => (i === a.good ? 1 : 0)), frame.source);
      break;
    case 'plant': { // 11.19, 11.20
      const plant = s.nursery[a.slot];
      if (frame.k === 'audience') frame.plant = false;
      else {
        frame.left -= 1;
        if (!frame.left) pop();
      }
      if (frame.admirer) useAdmirer(s, seat, frame.admirer);
      p.plants[cfg.plantIndex[plant]] += 1;
      p.influence -= a.price;
      s.nursery.splice(a.slot, 1);
      s.nursery.unshift(s.plantPile.pop() ?? null);
      emit('plantTaken', { seat, plant, slot: a.slot, price: a.price, source: frame.source ?? 'audience' });
      emit('nurseryFilled', { plant: s.nursery[0] });
      break;
    }
    case 'skip':
      pop();
      emit('declined', { seat, what: frame.k });
      break;
    case 'token': { // 11.13
      pop();
      const step = s.tokens[frame.step];
      step.splice(step.indexOf(a.token), 1);
      emit('tokenTaken', { seat, step: frame.step, token: a.token });
      giveEffect(s, seat, cfg.tokens[a.token].effect, cfg.tokens[a.token].amount, 'tokens');
      break;
    }
    case 'takeTool': { // 10.3
      pop();
      const at = s.toolsUp.indexOf(a.tool);
      const next = s.toolPile.pop() ?? null;
      if (next) s.toolsUp[at] = next; else s.toolsUp.splice(at, 1);
      p.tools.push(a.tool);
      emit('toolTaken', { seat, tool: a.tool });
      emit('toolTurned', { tool: next });
      break;
    }
    case 'pennant': { // 10.5, 10.6
      pop();
      p.pennants[a.cell] = 0;
      emit('pennantTaken', { seat, cell: a.cell });
      const row = Math.floor(a.cell / 3);
      const col = a.cell % 3;
      const items = [];
      const clear = (cells, line) => {
        if (cells.some((cell) => p.pennants[cell])) return;
        emit('lineCleared', { seat, line });
        for (const one of cfg.lines[line].rewards) items.push({ ...one, source: 'pennants' });
      };
      clear([0, 1, 2].map((i) => row * 3 + i), `row${row}`);
      clear([0, 1, 2].map((i) => i * 3 + col), `col${col}`);
      pushRewards(s, seat, items);
      break;
    }
    case 'freeStatue': pop(); raiseStatue(s, seat, a.space, true); break;
    case 'freePlinth': pop(); layPlinth(s, seat, a.space, true); break;
    case 'discard': // 6.3: discards load nothing
      if (a.good === 'ducat') p.ducats -= 1; else p.goods[a.good] -= 1;
      frame.over -= 1;
      if (!frame.over) pop();
      emit('discarded', { seat, good: a.good });
      break;
    default: throw new Error(`Unknown choice "${a.type}".`);
  }
}

// ===================================================== keeping a job possible

// C3: a face-up card must do its job. Once one is played, no swap, tool or choice
// inside a tool may leave the player unable to finish it.

const jobFrame = (s) => s.stack.find((frame) => frame.k === 'job' || frame.k === 'pay') ?? null;

function jobStillPayable(s, frame, wallet) {
  if (frame.k === 'pay') return wallet.canPay(frame.target.price, frame.target.influence);
  return targetsOf(s, frame.seat, frame.job, frame.side, wallet).some((one) => !one.block);
}

function givingKeepsJob(s, job, frame, a) { // handing over goods for a swap or to the Ledger
  const swap = frame.purpose === 'swap';
  const cfg = configOf(s);
  return jobStillPayable(s, job, walletOf(s, frame.seat, {
    goods: a.goods.map((n) => -n),
    ducats: -a.ducats + (swap ? RULES.swapDucats : 0),
    influence: swap ? 0 : cfg.tools[frame.tool].amount,
    boats: swap ? null : cfg.sides.map((side) => a.goods[side.gives]),
  }));
}

function jobIsPossible(s) {
  while (step(s, true));
  const job = jobFrame(s);
  if (!job) return true;
  if (top(s) === job) return jobStillPayable(s, job, walletOf(s, job.seat));
  return mainChoices(s).some((a) => keepsJob(s, job, a));
}

function keepsJob(s, job, a) {
  const frame = top(s);
  if (a.type === 'give') return givingKeepsJob(s, job, frame, a);
  const copy = cloneState(s);
  const kept = log;
  log = null;
  try {
    perform(copy, a);
    return jobIsPossible(copy);
  } finally {
    log = kept;
  }
}

/** The choices at this moment: `main` answers the decision, `side` is swaps and tools. */
function choicesNow(s) {
  let main = mainChoices(s);
  let side = sideChoices(s);
  const job = jobFrame(s);
  if (job && (side.length || top(s) !== job)) {
    side = side.filter((a) => keepsJob(s, job, a));
    if (top(s) !== job) main = main.filter((a) => keepsJob(s, job, a));
  }
  return { main, side };
}

// ================================================================ the engine

/**
 * How often a player wants to be asked about swaps and tools. This is a setting,
 * not a move, and can be changed at any time.
 *   'normal'  their turn stops before it ends if a tool can be used, or if a tool
 *             could stop a full boat sailing
 *   'quick'   never stops only for a tool
 *   'always'  stops at every point where a swap or a tool is possible, and asks for
 *             the order of rewards even when it can't matter
 * Whatever the setting, a player who must discard is always asked, because a swap
 * is possible first (6.3).
 */
export function setPause(state, seat, pause) {
  if (!['normal', 'quick', 'always'].includes(pause)) throw new Error(`Unknown setting "${pause}".`);
  const next = cloneState(state);
  next.players[seat].pause = pause;
  return next;
}

// The choice the engine makes for the player because there is only one, or null.
function forcedChoice(s, { main, side }) {
  if (!main.length) return side.length === 1 ? side[0] : null;
  if (main.length > 1) return null;
  if (!side.length) return main[0];
  const frame = top(s);
  const p = s.players[frame.seat];
  if (p.pause === 'always' || frame.k === 'discard') return null; // 6.3: swap or discard is a real choice
  const cfg = configOf(s);
  const tools = side.filter((a) => a.type === 'tool');
  if (frame.k === 'more' && p.pause === 'normal' && tools.length) return null;
  if (frame.k === 'boatsReady' && p.pause === 'normal' && s.boats.some((load) => load >= cfg.boatSize)
    && tools.some((a) => cfg.tools[a.tool].effect === 'GOODS_OFF_BOATS')) return null; // 11.8
  return main[0];
}

// `space`: where the player wants the piece, if the card just played leaves one thing to build.
function run(s, stop, space = null) {
  for (;;) {
    while (step(s, stop));
    if (!top(s)) return;
    const choices = choicesNow(s);
    let forced = forcedChoice(s, choices);
    if (!forced) {
      if (!choices.main.length && !choices.side.length) throw new Error(`No legal choice at "${top(s).k}". This is a fault in the engine.`);
      return;
    }
    if (space && forced.type === 'build') forced = findAction([forced], { ...forced, space }) ?? forced;
    emit('chose', { seat: top(s).seat, step: top(s).k, auto: true, choice: forced });
    perform(s, forced);
  }
}

/** Every legal choice of the player to act: none when the game is over, otherwise at least two. */
export function getValidActions(state) {
  if (!top(state)) return [];
  const { main, side } = choicesNow(state);
  return [...main, ...side];
}

/**
 * Finds a choice in a list by its id, or by an object with the same type and
 * fields. `space` may be any of the choice's `alsoSpaces`.
 */
export function findAction(list, wanted) {
  const id = typeof wanted === 'string' ? wanted : actionId(wanted);
  for (const one of list) {
    if (one.id === id) return one;
    for (const space of one.alsoSpaces ?? []) {
      const other = { ...one, space };
      other.id = actionId(other);
      if (other.id === id) return other;
    }
  }
  return null;
}

/** Plays a choice on the state itself. For computer players' own copies. Returns events, or null if quiet. */
export function applyInPlace(state, action, { quiet = true, trusted = false, stopAtTurnEnd = false } = {}) {
  if (!top(state)) throw new Error(state.phase === 'over' ? 'The game is over.' : 'The turn has ended. Call continueGame.');
  let chosen = action;
  if (!trusted) {
    chosen = findAction(getValidActions(state), action);
    if (!chosen) throw new Error(whyNot(state, action)?.text ?? 'That is not one of the choices.');
  }
  log = quiet ? null : [];
  try {
    emit('chose', { seat: top(state).seat, step: top(state).k, auto: false, choice: chosen });
    perform(state, chosen);
    run(state, stopAtTurnEnd, action.type === 'play' ? action.space : null);
    return log;
  } finally {
    log = null;
  }
}

/**
 * Plays one choice of the player to act.
 *   action  a choice from getValidActions, or its id
 *   options quiet: no events (events is then null)
 *           trusted: skip the check that the choice is legal
 *           stopAtTurnEnd: stop when this turn has ended; `state.between` is then
 *           set and continueGame goes on
 * Returns { state, events }. The state passed in is not changed. Throws if the choice is illegal.
 */
export function applyAction(state, action, options = {}) {
  const next = cloneState(state);
  const events = applyInPlace(next, action, { quiet: false, ...options });
  return { state: next, events };
}

/** Goes on after stopAtTurnEnd. Returns { state, events }. */
export function continueGame(state) {
  if (!state.between) return { state, events: [] };
  const next = cloneState(state);
  delete next.between;
  log = [];
  try {
    goOn(next, state.between.next);
    run(next, false);
    return { state: next, events: log };
  } finally {
    log = null;
  }
}

// ================================================================== reasons

/**
 * Why a choice is not allowed now: null if it is, otherwise { code, text }.
 * `action` is a choice object or id, legal or not.
 */
export function whyNot(state, action) {
  const frame = top(state);
  if (!frame) return block('over', state.phase === 'over' ? 'The game is over.' : 'The turn has ended.');
  const wanted = typeof action === 'string' ? { id: action } : action;
  const list = getValidActions(state);
  if (findAction(list, typeof action === 'string' ? action : { ...wanted })) return null;
  if (wanted.type === 'play' && frame.k === 'turn') return playBlock(state, frame.seat, { ...wanted, as: wanted.as ?? wanted.card });
  const found = findAction(blockedActions(state), typeof action === 'string' ? action : { ...wanted });
  return found?.block ?? block('notAChoice', 'That is not one of the choices.');
}

const needed = block('job', 'You need those for the card you have played.');

/**
 * The choices that belong to this decision but are not allowed, each with its
 * `block`. For showing them dimmed, with the reason.
 */
export function blockedActions(state) {
  const frame = top(state);
  if (!frame) return [];
  const { seat } = frame;
  const cfg = configOf(state);
  const player = state.players[seat];
  const valid = new Set(getValidActions(state).map((a) => a.id));
  const out = [];
  if (frame.k === 'turn') {
    out.push(...playsOf(state, seat));
    if (!state.turn.second) out.push({ id: 'rest', type: 'rest', block: restBlock(state, seat) });
  }
  if (frame.k === 'job') out.push(...targetsOf(state, seat, frame.job, frame.side, walletOf(state, seat)));
  if (frame.k === 'stroll') out.push(...stopsOf(state, seat, frame));
  if (frame.k === 'more' && !state.turn.rest) out.push({ id: 'second', type: 'second', influence: secondCost(state, seat).influence, block: secondBlock(state, seat) });
  if (frame.k === 'plant' || (frame.k === 'audience' && frame.plant)) {
    for (const one of plantSlots(state, Infinity, frame.discount ?? 0, frame.free ?? false)) {
      if (one.price > player.influence) {
        out.push({ id: `plant:${one.slot}`, type: 'plant', ...one, block: block('influence', `This plant costs ${one.price} Influence. You have ${player.influence}.`) });
      }
    }
  }
  if (frame.k === 'audience' && frame.gift && stored(player) < RULES.giftGoods) {
    out.push({ id: 'gift', type: 'gift', block: block('goods', `A gift takes ${RULES.giftGoods} goods. You have ${stored(player)}.`) });
  }
  if (frame.k === 'pay' && !mainChoices(state).length) {
    const missing = shortfall(player.goods, player.ducats, frame.target.price);
    out.push({ id: 'pay', type: 'pay', block: block('price', missing ? `You are ${missing} short of ${goodsText(frame.target.price)}. A garden tool can help.` : 'Swap goods or use a garden tool first.') });
  }
  if (state.turn.seat === seat) {
    out.push({ id: 'swap', type: 'swap', block: swapBlock(state, seat) ?? needed });
    for (const tool of player.tools) out.push({ id: `tool:${tool}`, type: 'tool', tool, block: toolBlock(state, seat, tool) ?? needed });
  }
  return out.filter((one) => one.block && !valid.has(one.id));
}

export { GOODS };
