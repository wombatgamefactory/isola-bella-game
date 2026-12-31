// The words for choices, questions and events. Screens use these and write none
// of their own about the rules.

import {
  FETES, GOODS, POINT_SOURCES, SIDES, TERRACES, cardName, configOf, goodsText,
} from '../engine/index.js';

/** The four sets of pieces (2.3). Colour is never the only cue: each has its animal. */
export const COLOURS = {
  stag: { animal: 'Stag', name: 'Lake blue', hex: '#2F5F86' },
  hare: { animal: 'Hare', name: 'Rose madder', hex: '#CC6B72' },
  fox: { animal: 'Fox', name: 'Lantern yellow', hex: '#F5D77A' },
  hound: { animal: 'Hound', name: 'Ink green', hex: '#20241F' },
};
export const DEFAULT_NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'];

const count = (n, word, plural = `${word}s`) => `${n} ${n === 1 ? word : plural}`;
const points = (n) => count(n, 'point');
const good = (g) => (g === 'ducat' ? 'ducat' : GOODS[g]);
const sideName = (side) => `the ${SIDES[side].name}`;
const place = (terrace, side) => `the ${TERRACES[terrace]} Terrace of ${sideName(side)}`;
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function spaceOf(cfg, id) {
  const space = [...cfg.plinths, ...cfg.features, ...cfg.stages].find((one) => one.id === id);
  if (!space) throw new Error(`There is no space ${id}.`);
  return space;
}

/** A reward in words: 'Take 2 soil', 'Buy a rare plant for 2 less'. */
export function rewardText(effect, amount) {
  switch (effect) {
    case 'POINTS': return `Score ${points(amount)}`;
    case 'INFLUENCE': return `Gain ${amount} Influence`;
    case 'FAVOUR': return `Gain ${amount} favour`;
    case 'ANY_GOOD': return amount === 1 ? 'Take any 1 good' : `Take any ${amount} goods`;
    case 'DUCATS': return `Take ${count(amount, 'ducat')}`;
    case 'BUY_PLANT': return amount ? `Buy a rare plant for ${amount} less` : 'Buy a rare plant';
    case 'FREE_PLANT': return amount === 1 ? 'Take a free rare plant' : `Take ${amount} free rare plants`;
    case 'TAKE_TOOL': return 'Take a garden tool';
    case 'PENNANT': return 'Take a pennant from your grid';
    case 'FREE_STATUE': return 'Raise a free statue';
    case 'FREE_PLINTH': return 'Lay a free plinth';
    default: return `Take ${amount} ${effect.toLowerCase()}`;
  }
}

/** What a player pays for a build: '1 soil and 2 marble, and 3 Influence'. */
export const priceText = (price, influence = 0) => `${goodsText(price)}${influence ? `, and ${influence} Influence` : ''}`;

const plantName = (cfg, id) => cfg.plants[cfg.plantIndex[id]].name;

/** The words for a choice: { label, detail }. `state` is the state in which it is offered. */
export function describeChoice(state, a) {
  const cfg = configOf(state);
  const frame = state.stack.at(-1);
  const player = state.players[frame.seat];
  const say = (label, detail = '') => ({ label, detail });
  switch (a.type) {
    case 'play': {
      const as = a.as ?? a.card;
      const what = a.up ? cardName(cfg, a.card) + (a.card === 'build' ? `: ${as === 'lay' ? 'lay a plinth' : 'raise a statue'}` : '') : `${cardName(cfg, a.card)} face down, for an Audience`;
      return say(`${what}, at ${sideName(a.side)}`, a.up ? cfg.jobs[as]?.text ?? '' : 'Gain Influence. You may buy a rare plant and give a gift.');
    }
    case 'rest': {
      const n = player.slots.filter(Boolean).length;
      return say('Rest', `Collect from ${count(n, 'column')}, take back your cards and stroll${cfg.variants.walk === 'split' ? ' up to' : ''} ${count(n, 'side')}.`);
    }
    case 'build': {
      if (!a.price) return say(`${TERRACES[a.terrace]} Terrace`);
      const price = `Costs ${priceText(a.price, a.influence)}.`;
      if (a.job === 'peacock') return say(`${cfg.admirers[a.admirer].name}, ${TERRACES[a.terrace]} Terrace`, `${price} ${cfg.admirers[a.admirer].text}`);
      if (a.job === 'feature') return say(`${cfg.tiles[a.tile].name}, ${TERRACES[a.terrace]} Terrace`, `${price} ${cfg.tiles[a.tile].text}`);
      if (a.job === 'landing') return say(`Stage ${a.number} to ${cfg.sides[a.side].town}`, `${price} Scores ${points(a.points)}.`);
      const space = spaceOf(cfg, a.space);
      if (a.job === 'lay') return say(`A plinth on the ${TERRACES[a.terrace]} Terrace`, `${price} Scores ${points(space.value)} and lowers the view by ${space.value}.`);
      return say(`A statue on the ${TERRACES[a.terrace]} Terrace`, `${price}${space.favour ? ` Gains ${space.favour} favour.` : ''}`);
    }
    case 'pay': if (!a.goods) return say('Pay');
      return say(`Pay ${goodsText(a.goods, a.ducats)}${a.influence ? ` and ${a.influence} Influence` : ''}`, a.ducats ? 'Ducats load no boat.' : '');
    case 'give': return say(`${frame.purpose === 'swap' ? 'Swap' : 'Give'} ${goodsText(a.goods, a.ducats)}`, frame.purpose === 'swap' ? 'For 1 ducat. Swapped goods load no boat.' : 'Goods load their boats.');
    case 'gift': return say('Give the Count a gift', 'Any 3 goods for 1 favour.');
    case 'done': return say('Finish the Audience');
    case 'good': return say(`Take 1 ${good(a.good)}`);
    case 'plant': return say(plantName(cfg, a.plant), a.price ? `Costs ${a.price} Influence.` : 'Free.');
    case 'token': return say(cfg.tokens[a.token].name, cfg.tokens[a.token].text);
    case 'takeTool': return say(cfg.tools[a.tool].name, cfg.tools[a.tool].text);
    case 'tool': return say(`Use the ${cfg.tools[a.tool].name}`, cfg.tools[a.tool].text);
    case 'swap': return say('Swap 3 goods for a ducat');
    case 'pennant': return say(`Pennant in row ${Math.floor(a.cell / 3) + 1}, column ${(a.cell % 3) + 1}`, pennantHint(cfg, player, a.cell));
    case 'freeStatue': return say(`On ${place(a.terrace, a.side)}`);
    case 'freePlinth': return say(`On ${place(a.terrace, a.side)}`, `Scores ${points(spaceOf(cfg, a.space).value)}.`);
    case 'offBoat': return say(`1 ${good(a.good)} from the ${cfg.sides[a.side].town} boat`);
    case 'walk': return say(`Walk ${count(a.sides, 'side')}`, `Stop at ${sideName((player.guest + a.sides - 1) % 4)}.`);
    case 'stop': {
      const tile = cfg.tiles[a.tile];
      const whose = a.owner === -1 ? "The Count's" : a.owner === frame.seat ? 'Your' : "A rival's";
      const text = a.owner === -1 ? tile.printedText : tile.text;
      return say(`${whose} ${tile.name}, ${TERRACES[tile.terrace]} Terrace`, `${a.fee ? `Pay ${a.fee} Influence. ` : ''}${text}${frame.times > 1 ? ' Twice.' : ''}`);
    }
    case 'walkOn': return say(frame.stops?.length ? 'Walk on' : 'No stop here, walk on');
    case 'take': return say(rewardText(a.effect, a.amount), a.admirer ? cfg.admirers[a.admirer].name : '');
    case 'twice': return say('Use the Hourglass again', 'Gains 2 more Influence. The Viscount allows one tool twice in a turn.');
    case 'sail': return say('Let the boats sail');
    case 'end': return say('End your turn');
    case 'second': return say('Play a second card', `Costs ${a.influence} Influence.`);
    case 'discard': return say(`Discard 1 ${good(a.good)}`);
    case 'skip': return say({ plant: 'No plant', freeStatue: 'No free statue', freePlinth: 'No free plinth', offBoats: 'That is enough', twice: 'No' }[frame.k] ?? 'No, thank you');
    default: throw new Error(`No words for the choice "${a.type}".`);
  }
}

function pennantHint(cfg, player, cell) {
  const row = Math.floor(cell / 3);
  const col = cell % 3;
  const left = (cells) => cells.filter((one) => player.pennants[one] && one !== cell).length;
  const parts = [[`row${row}`, `row ${row + 1}`, left([0, 1, 2].map((i) => row * 3 + i))], [`col${col}`, `column ${col + 1}`, left([0, 1, 2].map((i) => i * 3 + col))]]
    .map(([line, name, n]) => (n ? `${name[0].toUpperCase()}${name.slice(1)} then needs ${n} more.` : `Empties ${name}: ${cfg.lines[line].text}`));
  return parts.join(' ');
}

/** The question put to the player to act. */
export function promptOf(state, names) {
  const frame = state.stack.at(-1);
  if (!frame) return 'The game is over.';
  const cfg = configOf(state);
  const who = names[frame.seat];
  const player = state.players[frame.seat];
  const at = frame.side !== undefined ? ` at ${sideName(frame.side)}` : '';
  switch (frame.k) {
    case 'turn': {
      if (state.turn.second) return `${who}: play your second card.`;
      const n = player.slots.filter(Boolean).length;
      return n >= cfg.minCards ? `${who}: play a card, or Rest.` : `${who}: play a card.`;
    }
    case 'job': return `${who}: ${{ lay: 'where will you lay the plinth', raise: 'which plinth gets the statue', feature: 'which feature will you add', peacock: 'which admirer will you take', landing: 'which landing stage will you build' }[frame.job]}${at}?`;
    case 'pay': {
      const { price, influence } = frame.target;
      const missing = price.reduce((n, want, i) => n + Math.max(0, want - player.goods[i]), 0) - player.ducats;
      if (missing > 0 || player.influence < influence) return `${who}: to pay ${priceText(price, influence)}, first swap goods or use a garden tool.`;
      return `${who}: how will you pay ${priceText(price, influence)}?`;
    }
    case 'give': return `${who}: ${frame.purpose === 'swap' ? 'which 3 goods will you swap for a ducat' : frame.purpose === 'gift' ? 'which 3 goods will you give the Count' : `which good will you give for the ${cfg.tools[frame.tool].name}`}?`;
    case 'audience': return `${who}: you have an Audience with the Count. ${frame.plant && frame.gift ? 'Buy a rare plant, give a gift, or finish.' : frame.plant ? 'Buy a rare plant, or finish.' : 'Give a gift, or finish.'}`;
    case 'rewards': return `${who}: which reward will you take first?`;
    case 'anyGood': return `${who}: take any ${frame.left === 1 ? '1 good' : `${frame.left} goods, one at a time`}.`;
    case 'plant': return `${who}: ${frame.free ? `take ${frame.left === 1 ? 'a free rare plant' : `${frame.left} free rare plants`}` : `buy a rare plant${frame.discount ? ` for ${frame.discount} less` : ''}, or not`}.`;
    case 'token': return `${who}: you reached ${cfg.favourSteps[frame.step]} favour. Take a favour token.`;
    case 'takeTool': return `${who}: take a garden tool.`;
    case 'pennant': return `${who}: which pennant will you take from your grid?`;
    case 'freeStatue': return `${who}: raise a free statue on one of your bare plinths.`;
    case 'freePlinth': return `${who}: lay a free plinth.`;
    case 'offBoats': return `${who}: take ${frame.left === 1 ? '1 good' : `up to ${frame.left} goods`} off a boat.`;
    case 'walk': return `${who}: how far will your guest walk?`;
    case 'stroll': return `${who}: your guest walks along ${sideName(player.guest)}. ${frame.stops.length ? 'Make a second stop, or walk on.' : 'Make a stop, or walk on.'}`;
    case 'twice': return `${who}: use the Hourglass a second time?`;
    case 'boatsReady': return `${who}: a full boat is ready to sail. Use a tool first?`;
    case 'more': return state.turn.rest || state.turn.second ? `${who}: anything else before your turn ends?` : `${who}: play a second card, or end your turn.`;
    case 'discard': return `${who}: your storehouse holds ${cfg.setup.storehouseSize}. Discard ${count(frame.over, 'good')}, or first swap 3 goods for a ducat.`;
    default: return `${who}: choose.`;
  }
}

const SPENT_ON = { stop: 'for the stop', tool: 'for the tool', second: 'for a second card', swap: 'for a swap', gift: 'as a gift' };
const FROM = { help: 'help', gather: 'Gather', home: 'its home side', audience: 'the Audience', visitor: 'a visitor', gate: 'reaching the gate', statue: 'the statue', gift: 'the gift', swap: 'the swap' };

/** One sentence for an event, or null for events that need none. */
export function captionOf(event, state, names) {
  const cfg = configOf(state);
  const e = event;
  const who = names[e.seat];
  const from = (source) => FROM[source] ?? POINT_SOURCES[source]?.toLowerCase() ?? source;
  switch (e.type) {
    case 'gameStarted': return `${names[e.first]} has the garden key and goes first.`;
    case 'turnStarted': return e.last ? `${who} takes a last turn.` : null;
    case 'cardPlayed': return `${who} plays ${e.up ? cardName(cfg, e.card) : 'a card face down'} to ${sideName(e.side)}${e.second ? ', as a second card' : ''}.`;
    case 'goods': return `${who} takes ${goodsText(e.goods)} (${from(e.source)}).`;
    case 'ducats': return `${who} takes ${count(e.amount, 'ducat')} (${from(e.source)}).`;
    case 'influence': return `${who} gains ${e.amount} Influence (${from(e.source)})${e.lost ? `; ${e.lost} is lost, because the track is full` : ''}.`;
    case 'favour': return `${who} gains ${e.amount} favour (${from(e.source)})${e.lost ? `; ${e.lost} is lost, because the track is full` : ''}.`;
    case 'spent': return e.goods.some(Boolean) || e.ducats || e.influence ? `${who} pays ${[e.goods.some(Boolean) || e.ducats ? goodsText(e.goods, e.ducats) : '', e.influence ? `${e.influence} Influence` : ''].filter(Boolean).join(' and ')}${SPENT_ON[e.purpose] ? ` ${SPENT_ON[e.purpose]}` : ''}.` : null;
    case 'loaded': return `The ${cfg.sides[e.side].town} boat now holds ${e.load} of ${e.full} ${good(e.good)}.`;
    case 'points': return `${who} scores ${points(e.amount)} (${from(e.source)}).`;
    case 'plinthLaid': return `${who} lays a ${e.free ? 'free ' : ''}plinth on ${place(e.terrace, e.side)}.`;
    case 'viewChanged': return `The view at ${sideName(e.side)} falls from ${e.from} to ${e.to}.`;
    case 'statueRaised': return `${who} raises a ${e.free ? 'free ' : ''}statue on ${place(e.terrace, e.side)}.`;
    case 'featureAdded': return `${who} adds a ${cfg.tiles[e.tile].name} on ${place(e.terrace, e.side)}.`;
    case 'peacockReleased': return `${who} releases a peacock from the ${SIDES[e.side].name} column and takes ${cfg.admirers[e.admirer].name}.`;
    case 'stageBuilt': return `${who} builds landing stage ${e.number} to ${cfg.sides[e.side].town}.`;
    case 'pennantTaken': return null;
    case 'lineCleared': return `${who} empties ${e.line.startsWith('row') ? 'row' : 'column'} ${Number(e.line.at(-1)) + 1} of the pennant grid.`;
    case 'noToken': return `${who} reaches ${cfg.favourSteps[e.step]} favour, but no token is left there.`;
    case 'tokenTaken': return `${who} takes a ${cfg.tokens[e.token].name}: ${cfg.tokens[e.token].text}`;
    case 'toolTaken': return `${who} takes the ${cfg.tools[e.tool].name}.`;
    case 'toolUsed': return `${who} uses the ${cfg.tools[e.tool].name}.`;
    case 'admirerWorked': return `${cfg.admirers[e.admirer].name} works for ${who}.`;
    case 'plantTaken': return `${who} takes a ${plantName(cfg, e.plant)}${e.price ? ` for ${e.price} Influence` : ' for nothing'}.`;
    case 'goodOffBoat': return `${who} takes 1 ${good(e.good)} off the ${cfg.sides[e.side].town} boat.`;
    case 'boatSailed': {
      const paid = names.map((name, seat) => ({ name, n: e.payments.filter((one) => one.seat === seat).length })).filter((one) => one.n);
      const got = paid.length ? `${list(paid.map((one) => `${one.name} gets ${one.n}`))}` : 'Nobody gets anything';
      return `The boat to ${cfg.sides[e.side].town} sails with ${e.load} ${good(e.good)}. ${got}${e.lost ? `; ${e.lost} ${e.lost === 1 ? 'is' : 'are'} lost` : ''}.`;
    }
    case 'restStarted': return `${who} Rests after ${count(e.cards, 'card')}.`;
    case 'strolled': return `${who}'s guest walks along ${sideName(e.side)}${e.gate ? ' and reaches the gate' : ''}.`;
    case 'stopMade': return `${who}'s guest stops at ${e.owner === -1 ? "the Count's" : e.owner === e.seat ? 'their own' : `${names[e.owner]}'s`} ${cfg.tiles[e.tile].name}${e.times > 1 ? ', for double' : ''}.`;
    case 'sundialMoved': return `The Sundial moves to ${e.done} of ${e.of}.`;
    case 'sundialStill': return e.reason === 'lastTurn' ? null : `The Sundial does not move: ${who} moved it last.`;
    case 'feteStarted': return `The ${FETES[e.fete].name} begins.`;
    case 'statueScored': return `${who}'s statue at ${sideName(e.side)} scores ${e.points}: ${e.uses === 'view' ? `the view of ${e.view}` : `favour of ${e.favour}, because the view is only ${e.view}`}${e.height ? `, plus ${e.height} for its height` : ''}.`;
    case 'feteEnded': return `The ${FETES[e.fete].name}: ${list(names.map((name, seat) => `${name} ${e.totals[seat]}`))}.`;
    case 'lastTurns': return `The Sundial is full. ${list(e.seats.map((seat) => names[seat]))} ${e.seats.length === 1 ? 'takes' : 'take'} one last turn${e.seats.length === 1 ? '' : ' each'}, and then comes the Lemon Fête.`;
    case 'discarded': return `${who} discards 1 ${good(e.good)}.`;
    case 'plantsScored': return e.sets.length ? `${who}'s rare plants score ${e.points}, in ${count(e.sets.length, 'set')}.` : null;
    case 'ambassadorScored': return `${cfg.admirers[e.admirer].name} scores ${e.points} for ${who}.`;
    case 'nothing': return { tool: `No garden tool is left for ${who}.`, plant: 'The Nursery is empty.', freeStatue: `${who} can't use the free statue.`, freePlinth: `${who} can't use the free plinth.` }[e.what];
    case 'gameEnded': return e.winners.length === 1 ? `${names[e.winners[0]]} wins with ${points(e.ranking[0].points)}.` : `${list(e.winners.map((seat) => names[seat]))} share the win with ${points(e.ranking[0].points)}.`;
    default: return null;
  }
}
