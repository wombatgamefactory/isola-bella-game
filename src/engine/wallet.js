// Can a player pay for something, using every means the rules allow?
//
// Goods and ducats in hand come first, then swaps of 3 goods for a ducat (8.3),
// then the garden tools, which may be used at any point in a card turn (11.7).
// A Watering can finds a missing good, a Ledger the Influence for a higher
// terrace, and even a Lantern or an Invitation can lead to goods. So with tools
// in hand every order of using them is tried, on a small model of the player.

import { RULES } from './constants.js';
import { configOf } from './config.js';

const GOOD_CODES = { SOIL: 0, MARBLE: 1, GRAIN: 2, TIMBER: 3 };

/** Goods still missing for a price after ducats and swaps. */
export function shortfall(goods, ducats, price) {
  let missing = 0;
  let spare = 0;
  for (let i = 0; i < 4; i += 1) {
    if (goods[i] < price[i]) missing += price[i] - goods[i];
    else spare += goods[i] - price[i];
  }
  return Math.max(0, missing - ducats - Math.floor(spare / RULES.swapGoods) * RULES.swapDucats);
}

/** An admirer of this kind that may still work this turn (11.1, 11.2). */
export function readyAdmirer(state, seat, effect) {
  const cfg = configOf(state);
  const { turn } = state;
  return state.players[seat].admirers.find((id) => cfg.admirers[id].effect === effect
    && id !== turn.newAdmirer && !turn.admirersUsed.includes(`${seat}:${id}`)) ?? null;
}

/** How many more times a tool may be used this turn (11.7, and the Viscount). */
export function toolUsesLeft(state, seat, id) {
  const used = state.turn.toolUses[id] ?? 0;
  if (used === 0) return 1;
  return used === 1 && readyAdmirer(state, seat, 'TOOL_TWICE') ? 1 : 0;
}

/**
 * The player's means at this moment, changed by `extra` (help and home side
 * Influence still to come, or goods about to leave).
 * Returns { goods, ducats, influence, canPay(price, influence) }.
 */
export function walletOf(state, seat, extra = {}) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const { setup } = cfg;
  const base = {
    goods: player.goods.map((n, i) => n + (extra.goods?.[i] ?? 0)),
    ducats: player.ducats + (extra.ducats ?? 0),
    influence: Math.min(setup.influenceMax, player.influence + (extra.influence ?? 0)),
    boats: state.boats.map((n, i) => n + (extra.boats?.[i] ?? 0)),
    favour: player.favour,
    guest: player.guest,
    tokens: state.tokens,
    uses: state.turn.toolUses,
    twice: Boolean(readyAdmirer(state, seat, 'TOOL_TWICE')),
    baron: Boolean(readyAdmirer(state, seat, 'EXTRA_STOP')),
  };
  if (extra.ledger) base.uses = { ...base.uses, [extra.ledger]: (base.uses[extra.ledger] ?? 0) + 1 };

  const effect = (purse, code, amount) => {
    if (code in GOOD_CODES) return [{ ...purse, goods: purse.goods.map((n, i) => (i === GOOD_CODES[code] ? n + amount : n)) }];
    if (code === 'INFLUENCE') return [{ ...purse, influence: Math.min(setup.influenceMax, purse.influence + amount) }];
    // A good still to be chosen is worth the same as a ducat here: it will be whichever is missing.
    if (code === 'DUCATS' || code === 'ANY_GOOD') return [{ ...purse, ducats: purse.ducats + amount }];
    if (code === 'FAVOUR') {
      const favour = Math.min(setup.favourMax, purse.favour + amount);
      let out = [{ ...purse, favour }];
      cfg.favourSteps.forEach((step, i) => {
        if (!(purse.favour < step && step <= favour)) return;
        out = out.flatMap((one) => {
          const kinds = [...new Set(one.tokens[i])];
          if (!kinds.length) return [one];
          return kinds.flatMap((id) => {
            const left = one.tokens[i].slice();
            left.splice(left.indexOf(id), 1);
            const next = { ...one, tokens: one.tokens.map((t, j) => (j === i ? left : t)) };
            return effect(next, cfg.tokens[id].effect, cfg.tokens[id].amount);
          });
        });
      });
      return out;
    }
    if (code === 'GOODS_OFF_BOATS') {
      const out = [];
      let now = [purse];
      for (let k = 0; k < amount; k += 1) {
        now = now.flatMap((one) => [0, 1, 2, 3].filter((side) => one.boats[side] > 0).map((side) => ({
          ...one,
          boats: one.boats.map((n, i) => (i === side ? n - 1 : n)),
          goods: one.goods.map((n, i) => (i === cfg.sides[side].gives ? n + 1 : n)),
        })));
        out.push(...now);
      }
      return out;
    }
    if (code === 'STROLL') {
      const side = purse.guest;
      const here = cfg.features.filter((space) => space.side === side && state.featureTile[space.index]);
      const stop = (one, space) => {
        const owner = state.featureOwner[space.index];
        const fee = owner === seat ? 0 : RULES.stopFee;
        if (one.influence < fee) return [];
        const tile = cfg.tiles[state.featureTile[space.index]];
        return effect({ ...one, influence: one.influence - fee }, tile.effect, owner === -1 ? tile.printed : tile.amount);
      };
      let out = [purse, ...here.flatMap((space) => {
        const after = stop(purse, space);
        if (!purse.baron) return after;
        return [...after, ...here.filter((other) => other !== space).flatMap((other) => after.flatMap((one) => stop({ ...one, baron: false }, other)))];
      })];
      out = out.map((one) => ({ ...one, guest: (side + 1) % 4 }));
      return side === 3 ? out.flatMap((one) => effect(one, 'FAVOUR', RULES.gateFavour)) : out;
    }
    return [purse]; // points and plants pay for nothing
  };

  const useTool = (purse, id) => {
    const tool = cfg.tools[id];
    const used = purse.uses[id] ?? 0;
    if (tool.pay === 'NONE' || used > 1 || (used === 1 && !purse.twice)) return [];
    const after = { ...purse, uses: { ...purse.uses, [id]: used + 1 }, twice: used === 1 ? false : purse.twice };
    let paid = [];
    if (tool.pay === 'INFLUENCE') {
      if (purse.influence >= tool.cost) paid = [{ ...after, influence: purse.influence - tool.cost }];
    } else { // 11.10: goods load their boats, ducats do not
      paid = [after];
      for (let k = 0; k < tool.cost; k += 1) {
        paid = paid.flatMap((one) => [
          ...[0, 1, 2, 3].filter((g) => one.goods[g] > 0).map((g) => ({
            ...one,
            goods: one.goods.map((n, i) => (i === g ? n - 1 : n)),
            boats: one.boats.map((n, i) => (i === cfg.sideOfGood[g] ? n + 1 : n)),
          })),
          ...(one.ducats > 0 ? [{ ...one, ducats: one.ducats - 1 }] : []),
        ]);
      }
    }
    return paid.flatMap((one) => effect(one, tool.effect, tool.amount));
  };

  // Tools that only cost something can't help to pay.
  const useful = player.tools.filter((id) => ['ANY_GOOD', 'GOODS_OFF_BOATS', 'INFLUENCE', 'STROLL', 'FAVOUR'].includes(cfg.tools[id].effect));
  // The most goods the tools could add, whatever the order: a quick way to say no.
  const mostGoods = () => {
    const tileGoods = Math.max(0, ...cfg.features.filter((space) => space.side === player.guest && state.featureTile[space.index])
      .map((space) => cfg.tiles[state.featureTile[space.index]]).filter((tile) => tile.effect in GOOD_CODES).map((tile) => tile.amount));
    const tokenGoods = Math.max(0, ...state.tokens.flat().map((id) => cfg.tokens[id]).filter((one) => one.effect === 'ANY_GOOD').map((one) => one.amount));
    const most = useful.map((id) => ({ ANY_GOOD: cfg.tools[id].amount, GOODS_OFF_BOATS: cfg.tools[id].amount, INFLUENCE: 0, STROLL: tileGoods * (base.baron ? 2 : 1) + tokenGoods, FAVOUR: tokenGoods })[cfg.tools[id].effect]);
    return most.reduce((a, b) => a + b, 0) + (base.twice ? Math.max(0, ...most) : 0);
  };
  let most = null;
  let reachable = null;
  const explore = () => {
    // Two positions are the same if what is in hand and what can still be used are.
    const unload = useful.some((id) => cfg.tools[id].effect === 'GOODS_OFF_BOATS');
    const key = (p) => `${p.goods}|${p.ducats}|${p.influence}|${unload ? p.boats : ''}|${p.favour}|${p.guest}|${p.tokens.join('/')}|${useful.map((id) => p.uses[id] ?? 0)}|${p.twice}${p.baron}`;
    const seen = new Map([[key(base), base]]);
    const queue = [base];
    while (queue.length && seen.size < 20000) {
      const purse = queue.pop();
      for (const id of useful) {
        for (const next of useTool(purse, id)) {
          const k = key(next);
          if (!seen.has(k)) { seen.set(k, next); queue.push(next); }
        }
      }
    }
    return [...seen.values()];
  };

  const covers = (purse, price, influence) => purse.influence >= influence && shortfall(purse.goods, purse.ducats, price) === 0;
  return {
    goods: base.goods,
    ducats: base.ducats,
    influence: base.influence,
    canPay(price, influence = 0) {
      if (covers(base, price, influence)) return true;
      if (!useful.length) return false;
      most ??= mostGoods();
      if (shortfall(base.goods, base.ducats, price) > most) return false;
      reachable ??= explore();
      return reachable.some((purse) => covers(purse, price, influence));
    },
  };
}
