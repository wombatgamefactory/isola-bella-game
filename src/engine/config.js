// Everything about one ruleset, worked out once from data.js, the player count
// and the rule switches. The engine reads numbers only from here and constants.js.

import { DATA } from './data.js';
import { GOODS, SIDES, TERRACES } from './constants.js';
import { resolveVariants, rulesCode } from './variants.js';

const JOB_OF_CODE = {
  GATHER: 'gather', LAY_PLINTH: 'lay', RAISE_STATUE: 'raise', ADD_FEATURE: 'feature', RELEASE_PEACOCK: 'peacock', BUILD_STAGE: 'landing',
};
const sideOf = (name) => SIDES.findIndex((side) => side.name === name);
const terraceOf = (name) => TERRACES.indexOf(name);

function priceOf(row, cardGood = row.priceCardGood) {
  const price = [0, 0, 0, 0];
  if (row.priceSideGood) price[GOODS.indexOf(row.priceSideGood)] += row.priceSideGoodCount;
  if (cardGood) price[GOODS.indexOf(cardGood)] += row.priceCardGoodCount; // 6.5: the same good adds up
  return price;
}
const reward = (row) => ({ effect: row.effectCode, amount: row.effectAmount });
const byId = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]));

function build(players, variants) {
  const setup = DATA.setupByPlayerCount.find((row) => row.players === players);
  if (!setup) throw new Error(`Isola Bella is for 2 to 4 players, not ${players}.`);
  const on = (code) => variants[code] === 'on';

  // 3.2: what each side gives and charges
  const sides = SIDES.map((side, i) => {
    const stage = DATA.landingStages.find((row) => row.side === side.name);
    const space = DATA.gardenSpaces.find((row) => row.side === side.name);
    return { ...side, index: i, gives: GOODS.indexOf(stage.boatGood), charges: GOODS.indexOf(space.priceSideGood), town: stage.routeTown };
  });

  const jobs = {};
  for (const row of DATA.actionCards) {
    jobs[JOB_OF_CODE[row.jobCode]] = { name: row.name, home: row.homeSide ? sideOf(row.homeSide) : null, good: row.cardGood ? GOODS.indexOf(row.cardGood) : null, text: row.faceUpText };
  }
  const laySoil = variants.lay === 'soil';
  if (laySoil) Object.assign(jobs.lay, { home: 0, good: GOODS.indexOf('soil') });
  const hand = DATA.actionCards.flatMap((row) => Array(row.copiesPerPlayer).fill(JOB_OF_CODE[row.jobCode]))
    .map((job) => (on('build') && (job === 'lay' || job === 'raise') ? 'build' : job));

  const plinths = DATA.gardenSpaces.map((row, index) => ({
    id: row.id, index, side: sideOf(row.side), terrace: terraceOf(row.terrace), number: row.spaceNumber,
    value: row.viewValue, favour: row.favourWhenRaised,
    layPrice: priceOf(row, laySoil ? 'soil' : row.priceCardGood), raisePrice: priceOf(row),
    count: row[`countPlinth${players}p`],
  }));
  const features = DATA.featureSpaces.map((row, index) => ({
    id: row.id, index, side: sideOf(row.side), terrace: terraceOf(row.terrace), number: row.spaceNumber,
    price: priceOf(row), count: row[`countFeature${players}p`],
  }));
  const nearPoints = [3, 2, 1, 4, 3, 5];
  const stages = DATA.landingStages.map((row, index) => ({
    id: row.id, index, side: sideOf(row.side), terrace: terraceOf(row.terrace), number: row.spaceNumber,
    points: variants.stages === 'near' ? nearPoints[row.spaceNumber - 1] : row.points, price: priceOf(row),
  }));

  // Better features: 1 more good, Influence or point. The Count's stay as printed.
  const better = ['SOIL', 'MARBLE', 'GRAIN', 'TIMBER', 'INFLUENCE', 'POINTS'];
  const tiles = byId(DATA.gardenFeatures.map((row) => {
    const amount = row.effectAmount + (on('features') && better.includes(row.effectCode) ? 1 : 0);
    return {
      id: row.id, name: row.name, terrace: terraceOf(row.terrace), effect: row.effectCode, copies: row.copies,
      amount, printed: row.effectAmount, printedText: row.tileText,
      text: amount === row.effectAmount ? row.tileText : row.tileText.replace(String(row.effectAmount), String(amount)).replace('point.', 'points.'),
    };
  }));

  const raiseOnly = variants.yard === 'raise';
  const admirers = byId(DATA.admirers.map((row) => ({
    id: row.id, name: row.name, side: sideOf(row.deckSide), terrace: terraceOf(row.terrace), level: row.level,
    trigger: raiseOnly && row.triggerCode === 'LAY_OR_RAISE' ? 'RAISE' : row.triggerCode,
    effect: row.effectCode,
    amount: raiseOnly && row.triggerCode === 'RELEASE_PEACOCK' && row.effectCode === 'POINTS' ? 4 : row.effectAmount,
    text: raiseOnly && row.triggerCode === 'LAY_OR_RAISE' ? row.cardText.replace('lay a plinth or raise a statue', 'raise a statue')
      : raiseOnly && row.triggerCode === 'RELEASE_PEACOCK' && row.effectCode === 'POINTS' ? row.cardText.replace(String(row.effectAmount), '4') : row.cardText,
    price: priceOf(row), copies: row.copies,
  })));

  const tools = byId(DATA.gardenTools.map((row) => ({
    id: row.id, name: row.name, pay: row.payType, cost: row.payAmount, effect: row.effectCode, amount: row.effectAmount, text: row.cardText, copies: row.copies,
  })));
  const tokens = byId(DATA.favourTokens.map((row) => ({ id: row.id, name: row.name, effect: row.effectCode, amount: row.effectAmount, text: row.tokenText, copies: row.copies })));

  // 10.2: what a column pays at a Rest, by the number of peacocks that have left
  const columns = sides.map((side) => {
    const rows = DATA.workshopBoard.filter((row) => row.side === side.name);
    const always = rows.filter((row) => row.area === 'column_reward').map(reward);
    const peacocks = rows.filter((row) => row.area === 'peacock_space').sort((a, b) => a.position - b.position).map((row) => [reward(row)]);
    const empty = reward(rows.find((row) => row.area === 'column_empty'));
    if (variants.tools === 'first') peacocks.unshift([], [...peacocks.shift(), ...peacocks.shift()]);
    return { always, peacocks, tool: { ...empty, afterPeacock: variants.tools === 'first' ? 1 : peacocks.length } };
  });

  // 10.6: the pennant lines, keyed row0 to row2 and col0 to col2
  const lines = {};
  for (const row of DATA.workshopBoard.filter((one) => one.area === 'pennant_line')) {
    const rewards = [reward(row)];
    if (row.effect2Code) rewards.push({ effect: row.effect2Code, amount: row.effect2Amount });
    lines[row.gridRow ? `row${row.gridRow - 1}` : `col${row.gridColumn - 1}`] = { rewards, text: row.printedText };
  }

  return {
    players, variants, rulesCode: rulesCode(variants), setup, sides, jobs, hand, plinths, features, stages, tiles, admirers, tools, tokens, columns, lines,
    sideOfGood: GOODS.map((_, good) => sides.findIndex((side) => side.gives === good)),
    plants: DATA.rarePlants.map((row) => ({ id: row.id, name: row.name, copies: row.copies })),
    plantIndex: Object.fromEntries(DATA.rarePlants.map((row, i) => [row.id, i])),
    peacocksPerColumn: setup.peacocksPerPlayer / SIDES.length,
    minCards: Number(variants.rest),
    boatSize: setup.boatSize,
    sundial: [setup.sundialCamellia, setup.sundialRhododendron, setup.sundialRose, setup.sundialLemon],
    favourSteps: [setup.favourStep1, setup.favourStep2, setup.favourStep3],
    nurseryPrices: [1, 2, 3, 4, 5].map((i) => setup[`nurseryPrice${i}`]),
    setPoints: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (i ? setup[`setPoints${i}`] : 0)),
    seatInfluence: [1, 2, 3, 4].map((i) => setup[`influenceSeat${i}`]),
    shown: [setup.featuresShownLower, setup.featuresShownMiddle, setup.featuresShownUpper],
  };
}

const cache = new Map();

/** The ruleset for a player count and a set of rule switches. Do not change what it returns. */
export function getConfig(players, variants = {}) {
  const full = resolveVariants(variants, players);
  const key = `${players}|${rulesCode(full)}`;
  if (!cache.has(key)) cache.set(key, build(players, full));
  return cache.get(key);
}

const byState = new WeakMap();
/** The ruleset of a game. */
export function configOf(state) {
  let cfg = byState.get(state.variants);
  if (!cfg) {
    cfg = getConfig(state.players.length, state.variants);
    byState.set(state.variants, cfg); // the variants object is shared by every copy of the state
  }
  return cfg;
}
