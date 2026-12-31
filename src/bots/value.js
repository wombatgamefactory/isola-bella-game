// What a position is worth to one player, in points. A statue is worth the sum, over
// the fêtes still to come, of what it would score at each. Everything else is a
// rough estimate of the points it will lead to. Reads the state, changes nothing.

import { ambassadorScores, configOf, feteForecast, plantPoints, viewOf } from '../engine/index.js';

export const WEIGHTS = {
  decline: 0.5, //   share of the starting view expected to vanish over the whole game
  favRate: 1.2, //   favour gained per own Rest
  praise: 0.25, //   chance a bare plinth becomes a statue
  praiseCost: 5, //  goods value of raising it
  help: 0.42, //     value per bare plinth of help per own cycle
  sailRate: 0.4,  // sailings per route per Rest
  boatGood: 1.2,
  selfStop: 0.45, // own stops per feature per own cycle
  visit: 0.2,
  favValue: 0.35,
  col1: 1.2,
  col2: 1.8,
  toolValue: 1.2,
  admValue: 1,
  ambGrow: 0.3,
  lineValue: 0.5,
  plant: 0.5,
  good: 1.2,
  influence: 1.25,
  rival: 0.4, //     weight on the rivals' position
};

/** A computer player's plan for the game: multipliers on parts of the value. */
export const STYLES = {
  balanced: {},
  statues: { statue: 1.1, plinth: 1.25 },
  favour: { favour: 3, high: 1 },
  lake: { lake: 1.2 },
  promenade: { promenade: 1.25 },
  peacocks: { garden: 1.5 },
};

const GOOD_CURVE = [1.8, 1.6, 1.2, 0.8, 0.5, 0.35, 0.25, 0.2];
const DEMAND = [1, 1.25, 1, 1];
export const TOOL_WORTH = {
  POINTS: 6, SECOND_CARD_COST: 5, FAVOUR: 3.5, ANY_GOOD: 3, STROLL: 3.5, AUDIENCE_INFLUENCE: 3, BUY_PLANT: 3.2, INFLUENCE: 3.1, GOODS_OFF_BOATS: 2.6,
};
const ADM_RATE = {
  LAY_OR_RAISE: 1.1, RAISE: 0.6, ADD_FEATURE: 0.55, BUILD_STAGE: 0.65, RELEASE_PEACOCK: 0.35, USE_TOOL: 0.5, HELP: 0.8, YOUR_STROLL: 0.8, BOAT_SAILS: 1,
};
const UNIT = { POINTS: 1, INFLUENCE: 0.5, DUCATS: 1.6, BUY_PLANT: 2, EXTRA_STOP: 1.6, TOOL_TWICE: 1.5, STATUES_HELP: 1.3 };
const LINE_WORTH = [[[0, 1, 2], 6], [[3, 4, 5], 8], [[6, 7, 8], 9], [[0, 3, 6], 2.5], [[1, 4, 7], 5], [[2, 5, 8], 3.5]];

/** Good number `k` (from 0) of one kind in a storehouse. */
export const goodWorth = (good, k) => GOOD_CURVE[Math.max(0, Math.min(GOOD_CURVE.length - 1, k))] * DEMAND[good];

const rewardWorth = (effect, amount) => {
  if (effect === 'POINTS') return amount;
  if (effect === 'INFLUENCE') return 0.5 * amount;
  if (effect === 'BUY_PLANT') return 1.5 + 0.5 * amount;
  if (effect === 'FREE_PLANT') return 3.5;
  return 1.2 * amount;
};

/** Landing stage owners on each side, farthest first. */
function routesOf(state, cfg) {
  const routes = [[], [], [], []];
  for (const stage of cfg.stages) {
    const owner = state.stageOwner[stage.index];
    if (owner !== null) routes[stage.side].push([stage.number, owner]);
  }
  for (const route of routes) route.sort((a, b) => b[0] - a[0]);
  return routes;
}

/** Goods one sailing of a route would bring a player. */
function perSail(route, seat, boatSize) {
  let load = boatSize;
  let mine = 0;
  for (const [, owner] of route) {
    if (!load) break;
    load -= 1;
    if (owner === seat) mine += 1;
  }
  if (load && route.length && route[0][1] === seat) mine += 1;
  return mine;
}

function finalValue(state, me, weights) {
  const cfg = configOf(state);
  const totals = state.phase === 'over' ? null : feteForecast(state).totals;
  const score = (p) => p.points + (totals
    ? totals[p.seat] + plantPoints(p.plants, cfg.setPoints) + ambassadorScores(state, p.seat).reduce((sum, one) => sum + one.points, 0)
    : 0);
  let others = 0;
  for (const p of state.players) if (p.seat !== me) others += score(p);
  return score(state.players[me]) - weights.rival * others / (state.players.length - 1);
}

/** The value of a position to the player in seat `me`. */
export function valueOf(state, me, style = 'balanced', weights = WEIGHTS) {
  if (state.phase === 'over' || (state.between && state.between.next === null)) return finalValue(state, me, weights);
  const w = weights;
  const m = STYLES[style] ?? {};
  const cfg = configOf(state);
  const { variants, setup } = cfg;
  const n = state.players.length;
  const p = state.players[me];
  const final = state.phase !== 'play';

  const cumulative = [];
  cfg.sundial.reduce((sum, one, i) => (cumulative[i] = sum + one), 0);
  const total = cumulative[3];
  const { fete, done } = state.sundial;
  const passed = (fete > 0 ? cumulative[fete - 1] : 0) + done;
  // With the switch "sundial" a Rest often leaves it where it is, so there are more to come.
  const left = final ? 0 : (total - passed) * (variants.sundial === 'turns' ? 1.2 : 1);
  const rc = left / n; // own Rests to come
  const tf = rc < 2 ? rc / 2 : 1;

  const look = variants.look === 'down';
  const views = [];
  let full = 0;
  for (let side = 0; side < 4; side += 1) {
    const whole = viewOf(state, side, 2);
    views.push(look ? [viewOf(state, side, 0), viewOf(state, side, 1), whole] : [whole, whole, whole]);
  }
  for (const space of cfg.plinths) if (space.side === 0 && !space.count) full += space.value;
  const decline = w.decline * full / total;

  // The fêtes to come: how far off each is, and what each side will show then.
  const fetes = [];
  for (let k = fete; k < 4; k += 1) {
    const dist = final ? 0 : Math.max(0, cumulative[k] - passed);
    fetes.push({ dist, views: views.map((side) => side.map((v) => Math.max(0, v - decline * dist * (v / Math.max(1, full))))) });
  }
  const nf = fetes.length;
  const rate = w.favRate / n;
  const favMax = setup.favourMax;
  const once = variants.fete === 'once';
  const cap = variants.fete === 'floor6' ? 6 : favMax;
  const bonus = variants.height === 'on';
  // What a statue of this player on each of the 12 places will score over all of them.
  const statueValues = (q) => {
    const sum = new Array(12).fill(0);
    const first = new Array(12).fill(0);
    for (let k = 0; k < nf; k += 1) {
      const { dist, views: then } = fetes[k];
      const floor = once ? 0 : Math.min(cap, favMax, q.favour + rate * dist);
      for (let i = 0; i < 12; i += 1) {
        const t = i % 3;
        const v = Math.max(then[(i - t) / 3][t], floor) + (bonus ? t : 0);
        sum[i] += v;
        if (k === 0) first[i] = v;
      }
    }
    return { sum, first };
  };

  const stat = state.players.map(() => new Array(12).fill(0));
  const bare = state.players.map(() => new Array(12).fill(0));
  for (const space of cfg.plinths) {
    const owner = state.plinthOwner[space.index];
    if (owner === null || owner < 0) continue;
    (state.statue[space.index] ? stat : bare)[owner][space.side * 3 + space.terrace] += 1;
  }
  const favourToCome = (q) => {
    let sum = 0;
    for (const { dist } of fetes) sum += Math.min(favMax, q.favour + rate * dist);
    return sum;
  };

  const routes = routesOf(state, cfg);
  const mine = statueValues(p);
  let v = p.points;
  if (once) v += favourToCome(p);

  const candidates = [];
  const near = nf && fetes[0].dist <= 1 && !final;
  const soon = Math.min(1, rc / 1.5);
  const helpMax = setup.helpMaxPerSide;
  for (let side = 0; side < 4; side += 1) {
    let bareHere = 0;
    for (let t = 0; t < 3; t += 1) {
      const i = side * 3 + t;
      v += (m.statue ?? 1) * stat[me][i] * mine.sum[i];
      const b = bare[me][i];
      if (!b) continue;
      bareHere += b;
      const worth = mine.sum[i] - (near ? 0.6 * mine.first[i] : 0) - w.praiseCost;
      if (worth > 0) for (let k = 0; k < b; k += 1) candidates.push(worth);
    }
    if (bareHere) v += w.help * Math.min(bareHere, helpMax) * rc * w.good;
    if (variants.guest === 'on' && p.guest === side + 1 && bareHere < helpMax) v += w.help * w.good * Math.min(1, rc);
  }
  if (candidates.length && p.statues) {
    candidates.sort((a, b) => b - a);
    let sum = 0;
    for (let i = 0; i < Math.min(p.statues, candidates.length); i += 1) sum += candidates[i];
    v += (m.plinth ?? 1) * w.praise * soon * sum;
  }
  if (m.high) {
    for (let side = 0; side < 4; side += 1) v += m.high * (4 * stat[me][side * 3 + 1] + 8 * stat[me][side * 3 + 2]) * tf;
  }
  v += (m.favour ?? 1) * w.favValue * p.favour * tf;

  const sails = w.sailRate * left;
  for (let side = 0; side < 4; side += 1) {
    const got = perSail(routes[side], me, cfg.boatSize);
    if (got) v += (m.lake ?? 1) * w.boatGood * got * (sails + (final ? 0 : state.boats[side] / cfg.boatSize));
    // A nearly full boat is a present to whoever plays next, when filling it pays.
    if (variants.filler === 'on' && !final) v -= 0.3 * Math.max(0, state.boats[side] - cfg.boatSize + 3) / 3;
  }

  if (rc) {
    let own = 0;
    for (const space of cfg.features) {
      if (state.featureOwner[space.index] !== me) continue;
      const tile = cfg.tiles[state.featureTile[space.index]];
      own += rewardWorth(tile.effect, tile.amount) * w.selfStop * 2 + (n - 1) * w.visit;
    }
    v += (m.promenade ?? 1) * own * rc * 0.6 * (variants.walk === 'split' ? 0.7 : 1);
  }

  let garden = 0;
  for (let side = 0; side < 4; side += 1) {
    const gone = cfg.peacocksPerColumn - p.peacocks[side];
    if (!gone) continue;
    garden += w.col1 * rc;
    garden += gone >= 2 ? w.col2 * rc : tf;
  }
  for (const id of p.tools) garden += w.toolValue * rc * (TOOL_WORTH[cfg.tools[id].effect] ?? 2.5) / 3;
  for (const id of p.admirers) {
    const one = cfg.admirers[id];
    if (one.trigger === 'GAME_END') {
      let count = p.admirers.length;
      if (one.effect === 'POINTS_PER_FEATURE') count = state.featureOwner.filter((o) => o === me).length;
      if (one.effect === 'POINTS_PER_STAGE') count = state.stageOwner.filter((o) => o === me).length;
      if (one.effect === 'POINTS_PER_STATUE') count = stat[me].reduce((a, b) => a + b, 0);
      garden += one.amount * (count + w.ambGrow * rc);
    } else {
      if (one.trigger === 'BOAT_SAILS' && !routes.some((route) => route.some(([, owner]) => owner === me))) continue;
      let uses = ADM_RATE[one.trigger] * rc;
      if (one.trigger === 'RELEASE_PEACOCK') uses = Math.min(uses, p.peacocks.reduce((a, b) => a + b, 0));
      const size = one.effect === 'POINTS' || one.effect === 'INFLUENCE' || one.effect === 'DUCATS' ? one.amount : 1;
      garden += w.admValue * uses * UNIT[one.effect] * size;
    }
  }
  v += (m.garden ?? 1) * garden;

  if (tf) {
    for (const [cells, worth] of LINE_WORTH) {
      const have = 3 - p.pennants[cells[0]] - p.pennants[cells[1]] - p.pennants[cells[2]];
      if (have > 0 && have < 3) v += w.lineValue * worth * have * have / 9 * tf;
    }
  }

  let plants = 0;
  for (const count of p.plants) plants += count;
  if (plants) v += plantPoints(p.plants, cfg.setPoints) + w.plant * plants * tf;

  if (tf) {
    const worths = [];
    for (let g = 0; g < 4; g += 1) for (let k = 0; k < Math.min(p.goods[g], 8); k += 1) worths.push(goodWorth(g, k));
    for (let k = 0; k < p.ducats; k += 1) worths.push(1.8);
    worths.sort((a, b) => b - a);
    let sum = 0;
    for (let i = 0; i < Math.min(worths.length, setup.storehouseSize); i += 1) sum += worths[i];
    v += w.good * sum * tf;
    const x = p.influence;
    v += w.influence * (0.65 * Math.min(x, 5) + 0.45 * Math.max(0, Math.min(x, 10) - 5) + 0.25 * Math.max(0, x - 10)) * tf;
  }

  let opp = 0;
  for (const q of state.players) {
    if (q.seat === me) continue;
    const theirs = statueValues(q).sum;
    let o = q.points;
    if (once) o += q.favour * nf;
    for (let i = 0; i < 12; i += 1) o += (stat[q.seat][i] + 0.3 * bare[q.seat][i] * soon) * theirs[i];
    for (let side = 0; side < 4; side += 1) o += w.boatGood * perSail(routes[side], q.seat, cfg.boatSize) * sails;
    o += 0.7 * (q.goods[0] + q.goods[1] + q.goods[2] + q.goods[3] + q.ducats) * tf + 0.3 * q.influence * tf;
    opp += o;
  }
  return v - w.rival * opp / (n - 1);
}
