// What a player may do, and why not. One set of checks builds the list of legal
// choices and explains the illegal ones, so the two can't disagree.
//
// Every choice is a plain object with a `type` and a text `id`.
// A block is null (allowed) or { code, text }: the first thing in the way, in the
// order of the rules, with real numbers.

import { GOODS, RULES, SIDES, TERRACES } from './constants.js';
import { configOf } from './config.js';
import { COUNT, cardsPlayed, stored, terracesSkipped } from './state.js';
import { readyAdmirer, shortfall, toolUsesLeft, walletOf } from './wallet.js';

export const block = (code, text) => ({ code, text });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const cardName = (cfg, card) => (card === 'build' ? 'Build' : cfg.jobs[card]?.name ?? card);
const JOB_VERB = { lay: 'Laying a plinth', raise: 'Raising a statue', feature: 'Adding a feature', peacock: 'Releasing a peacock', landing: 'Building a landing stage' };

/** '1 soil and 2 marble' */
export function goodsText(goods, ducats = 0) {
  const parts = goods.map((n, i) => (n ? `${n} ${GOODS[i]}` : null)).filter(Boolean);
  if (ducats) parts.push(plural(ducats, 'ducat'));
  if (!parts.length) return 'nothing';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** The same choice always has the same id. */
export function actionId(a) {
  switch (a.type) {
    case 'play': return ['play', a.card, ...(a.card === 'build' && a.up ? [a.as] : []), a.side, a.up ? 'up' : 'down'].join(':');
    case 'build': return ['build', a.job, ...(a.job === 'peacock' ? [a.admirer] : a.job === 'feature' ? [a.tile, a.space] : [a.space])].join(':');
    case 'pay': case 'give': return `${a.type}:${[...a.goods, a.ducats].join(',')}`;
    case 'good': case 'discard': return `${a.type}:${a.good}`;
    case 'plant': return `plant:${a.slot}`;
    case 'token': return `token:${a.token}`;
    case 'takeTool': case 'tool': return `${a.type}:${a.tool}`;
    case 'pennant': return `pennant:${a.cell}`;
    case 'freeStatue': case 'freePlinth': case 'stop': return `${a.type}:${a.space}`;
    case 'offBoat': return `offBoat:${a.side}`;
    case 'walk': return `walk:${a.sides}`;
    case 'take': return `take:${a.index}`;
    default: return a.type; // rest, second, end, sail, done, skip, walkOn, gift, swap, twice
  }
}
const withId = (a) => ({ id: actionId(a), ...a });

// ------------------------------------------------------------------- help

/** Help for a card played to a side now (6.1 step 2): { goods, plinths, guest, statues, cavalier }. */
export function helpFor(state, seat, side) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const max = cfg.setup.helpMaxPerSide;
  let bare = 0;
  let statues = 0;
  for (const space of cfg.plinths) {
    if (space.side !== side || state.plinthOwner[space.index] !== seat) continue;
    if (state.statue[space.index]) statues += 1; else bare += 1;
  }
  const guest = cfg.variants.guest === 'on' && player.guest === side + 1 ? 1 : 0; // switch "guest"
  const plain = Math.min(max, bare + guest);
  const cavalier = plain < max && statues ? readyAdmirer(state, seat, 'STATUES_HELP') : null;
  const goods = cavalier ? Math.min(max, bare + guest + statues) : plain;
  return { goods, plinths: Math.min(max, bare), guest: Math.max(0, plain - Math.min(max, bare)), statues: goods - plain, cavalier };
}

// ---------------------------------------------------------------- targets

const shareOf = (player, what) => ({
  plinths: 'You have no plinths left.', statues: 'You have no statues left.', pennants: 'You have no pennants left.',
})[what];

function targetBlock(state, seat, job, side, target, wallet) {
  const cfg = configOf(state);
  const player = state.players[seat];
  if (wallet.canPay(target.price, target.influence)) return null;
  const where = `${job === 'landing' ? `stage ${target.number}` : `the ${TERRACES[target.terrace]} Terrace`}`;
  if (target.influence && !wallet.canPay([0, 0, 0, 0], target.influence)) {
    return block('terrace', `${JOB_VERB[job]} on ${where} costs ${target.influence} Influence extra, because you skip ${plural(target.influence / RULES.skipInfluence, 'terrace')}. You have ${wallet.influence}.`);
  }
  const missing = shortfall(wallet.goods, wallet.ducats, target.price);
  const cost = goodsText(target.price) + (target.influence ? `, and ${target.influence} Influence` : '');
  const start = `${JOB_VERB[job]} on ${where} at the ${cfg.sides[side].name} costs ${cost}.`;
  if (!missing) return block('price', `${start} You can't find both the goods and the Influence.`);
  const more = wallet.goods.some((n, i) => n !== player.goods[i]) ? 'With your help you have' : 'You have';
  return block('price', `${start} ${more} ${goodsText(wallet.goods, wallet.ducats)}: ${plural(missing, 'good')} short.`);
}

/**
 * Every place or piece a job could be done with on a side, legal or not.
 * Spaces that make no difference (same side, same terrace) are one entry:
 * `space` is the first, `alsoSpaces` the others.
 */
export function targetsOf(state, seat, job, side, wallet) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const out = [];
  const add = (target, blocked) => {
    out.push({
      ...withId({ type: 'build', job, side, ...target }),
      block: blocked ?? targetBlock(state, seat, job, side, target, wallet),
    });
  };
  const skip = [0, 1, 2].map((terrace) => RULES.skipInfluence * terracesSkipped(state, seat, terrace)); // 6.6, 6.7
  const none = (terrace, code, text) => out.push({ ...withId({ type: 'build', job, side, terrace, space: null, price: null, influence: skip[terrace] }), id: `build:${job}:none:${side}:${terrace}`, block: block(code, text) });
  const place = (terrace) => `on the ${TERRACES[terrace]} Terrace of the ${cfg.sides[side].name}`;

  for (let terrace = 0; terrace < 3; terrace += 1) {
    const influence = skip[terrace];
    if (job === 'lay' || job === 'raise') {
      const spaces = cfg.plinths.filter((space) => space.side === side && space.terrace === terrace
        && (job === 'lay' ? state.plinthOwner[space.index] === null : state.plinthOwner[space.index] === seat && !state.statue[space.index]));
      const pieces = job === 'lay' ? 'plinths' : 'statues';
      if (!player[pieces]) { none(terrace, 'pieces', shareOf(player, pieces)); continue; }
      if (!spaces.length) {
        none(terrace, 'space', job === 'lay' ? `Every plinth space ${place(terrace)} is taken.` : `You have no bare plinth ${place(terrace)}.`);
        continue;
      }
      const [space, ...rest] = spaces;
      add({ space: space.id, alsoSpaces: rest.map((one) => one.id), terrace, number: space.number, price: job === 'lay' ? space.layPrice : space.raisePrice, influence });
    } else if (job === 'feature') {
      const [space, ...rest] = cfg.features.filter((one) => one.side === side && one.terrace === terrace && !state.featureTile[one.index]);
      if (!player.pennants.includes(1)) { none(terrace, 'pieces', shareOf(player, 'pennants')); continue; }
      if (!space) { none(terrace, 'space', `Every feature space ${place(terrace)} is taken.`); continue; }
      const tiles = [...new Set(state.display[terrace].filter(Boolean))];
      if (!tiles.length) { none(terrace, 'display', `No ${TERRACES[terrace]} feature tile is left.`); continue; } // 7.5
      for (const tile of tiles) add({ tile, space: space.id, alsoSpaces: rest.map((one) => one.id), terrace, number: space.number, price: space.price, influence });
    } else if (job === 'peacock') {
      if (!player.peacocks[side]) { none(terrace, 'pieces', `Both peacocks have left your ${cfg.sides[side].name} column.`); continue; } // 7.6
      const admirer = state.admirerUp[side * 3 + terrace];
      if (!admirer) { none(terrace, 'space', `No admirer is left ${place(terrace)}.`); continue; }
      add({ admirer, terrace, price: cfg.admirers[admirer].price, influence });
    } else if (job === 'landing') {
      const spaces = cfg.stages.filter((one) => one.side === side && one.terrace === terrace);
      if (!player.pennants.includes(1)) { none(terrace, 'pieces', shareOf(player, 'pennants')); continue; }
      if (spaces.every((one) => state.stageOwner[one.index] !== null)) { none(terrace, 'space', `Every ${TERRACES[terrace]} landing stage to ${cfg.sides[side].town} is taken.`); continue; }
      for (const one of spaces) { // 7.7: any empty one
        const taken = state.stageOwner[one.index] !== null;
        add({ space: one.id, terrace, number: one.number, points: one.points, price: one.price, influence }, taken ? block('space', `Stage ${one.number} to ${cfg.sides[side].town} is taken.`) : null);
      }
    }
  }
  return out;
}

const legal = (list) => list.filter((one) => !one.block).map(({ block: _, ...one }) => one);

// ------------------------------------------------------------ playing a card

/** What the player will have when the job starts: help and home side Influence come first (6.1 step 2). */
export function walletForJob(state, seat, job, side) {
  const cfg = configOf(state);
  const goods = [0, 0, 0, 0];
  goods[cfg.sides[side].gives] = helpFor(state, seat, side).goods;
  return walletOf(state, seat, { goods, influence: cfg.jobs[job].home === side ? RULES.homeInfluence : 0 });
}

/** Why this card can't be played this way, or null. `as` is 'lay' or 'raise' for a face-up Build card. */
export function playBlock(state, seat, { card, as = card, side, up }, wallets = null) {
  const cfg = configOf(state);
  const player = state.players[seat];
  if (!player.hand.includes(card)) return block('card', `${cardName(cfg, card)} is not in your hand. Your cards come back when you Rest.`);
  if (cardsPlayed(player) >= RULES.maxCards) return block('mustRest', `You have played ${RULES.maxCards} cards, so you must Rest.`); // 5.3
  if (player.slots[side]) return block('side', `You have already played ${cardName(cfg, player.slots[side].card)} to the ${cfg.sides[side].name}. It opens again when you Rest.`); // 6.1
  if (!up) return null; // 6.9
  if (card === 'build' && as !== 'lay' && as !== 'raise') return block('job', 'Say whether you will lay a plinth or raise a statue.');
  if (as === 'gather') return null;
  // C3: face up only if you can pay for the job and do it
  const key = `${side}:${cfg.jobs[as].home === side}`;
  let wallet = wallets?.get(key);
  if (!wallet) {
    wallet = walletForJob(state, seat, as, side);
    wallets?.set(key, wallet);
  }
  const targets = targetsOf(state, seat, as, side, wallet);
  if (targets.some((one) => !one.block)) return null;
  // The most useful reason: a price that falls short before a space that isn't there.
  return (targets.find((one) => one.block.code === 'price') ?? targets.find((one) => one.block.code === 'terrace') ?? targets[0]).block;
}

/** Every way to play every card, legal or not. */
export function playsOf(state, seat) {
  const cfg = configOf(state);
  const wallets = new Map();
  const out = [];
  for (const up of [true, false]) {
    for (const card of [...new Set(cfg.hand)]) {
      for (const as of card === 'build' && up ? ['lay', 'raise'] : [card]) {
        for (let side = 0; side < SIDES.length; side += 1) {
          const play = withId({ type: 'play', card, ...(up ? { as } : {}), side, up });
          out.push({ ...play, block: playBlock(state, seat, { ...play, as }, wallets) });
        }
      }
    }
  }
  return out;
}

export function restBlock(state, seat) {
  const cfg = configOf(state);
  const n = cardsPlayed(state.players[seat]);
  if (state.turn.second) return block('second', 'You have paid for a second card, so play one.');
  if (state.turn.toolUsed) return block('tool', 'You used a garden tool this turn, so you must play a card. Tools can\'t be used on a Rest turn.'); // 11.7
  if (n < cfg.minCards) return block('tooSoon', `You may Rest after ${cfg.minCards} cards. You have played ${n}.`); // 5.3
  return null;
}

/** Influence for a second card (6.1 step 5), and the tool that makes it cheaper. */
export function secondCost(state, seat) {
  const cfg = configOf(state);
  const tool = state.players[seat].tools.find((id) => cfg.tools[id].effect === 'SECOND_CARD_COST' && toolUsesLeft(state, seat, id));
  return tool ? { influence: cfg.tools[tool].amount, tool } : { influence: cfg.setup.secondCardCost, tool: null };
}

export function secondBlock(state, seat) {
  const player = state.players[seat];
  if (state.turn.rest) return block('rest', 'A Rest is a whole turn.'); // 5.4
  if (state.turn.second) return block('second', 'You have already played a second card this turn.');
  if (cardsPlayed(player) >= RULES.maxCards) return block('mustRest', `You have played ${RULES.maxCards} cards in this cycle.`);
  const { influence } = secondCost(state, seat);
  if (player.influence < influence) return block('influence', `A second card costs ${influence} Influence. You have ${player.influence}.`);
  return null;
}

// ------------------------------------------------------- swaps and garden tools

/** Decisions at which the active player may stop to swap goods or use a tool. */
const OPEN_FRAMES = new Set(['turn', 'job', 'pay', 'audience', 'rewards', 'pennant', 'plant', 'stroll', 'walk', 'freeStatue', 'freePlinth', 'boatsReady', 'more']);

export function swapBlock(state, seat) {
  const frame = state.stack.at(-1);
  const discarding = frame?.k === 'discard' && frame.seat === seat; // 6.3: before a discard, on anyone's turn
  if (!discarding && (state.turn.seat !== seat || frame?.seat !== seat)) return block('turn', 'You may swap goods only on your own turn, or before you discard.'); // 8.3
  if (!discarding && !OPEN_FRAMES.has(frame.k)) return block('now', 'Finish this choice first.');
  const have = stored(state.players[seat]);
  if (have < RULES.swapGoods) return block('goods', `A swap takes ${RULES.swapGoods} goods. You have ${have}.`);
  return null;
}

export function toolBlock(state, seat, id) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const tool = cfg.tools[id];
  const frame = state.stack.at(-1);
  if (!tool) return block('tool', 'There is no such garden tool.');
  if (!player.tools.includes(id)) return block('tool', `You don't have the ${tool.name}.`);
  if (state.turn.seat !== seat || frame?.seat !== seat) return block('turn', 'You may use garden tools only on your own turn.');
  if (frame.k === 'discard') return block('now', "Garden tools can't be used once storehouses are checked."); // 6.3
  if (state.turn.rest) return block('rest', "Garden tools can't be used on a Rest turn."); // 11.7
  if (frame.k === 'turn' && cardsPlayed(player) >= RULES.maxCards) return block('mustRest', "You must Rest this turn, and garden tools can't be used on a Rest turn.");
  if (tool.pay === 'NONE') return block('passive', `The ${tool.name} works by itself.`);
  if (!toolUsesLeft(state, seat, id)) return block('used', `You have used the ${tool.name} this turn.`);
  if (!OPEN_FRAMES.has(frame.k)) return block('now', 'Finish this choice first.');
  if (tool.pay === 'INFLUENCE' && player.influence < tool.cost) return block('influence', `The ${tool.name} costs ${tool.cost} Influence. You have ${player.influence}.`);
  if (tool.pay === 'GOOD' && stored(player) < tool.cost) return block('goods', `The ${tool.name} costs ${plural(tool.cost, 'good')}. You have none.`);
  // Nothing in the rules stops a player paying for nothing; it is left out as never useful.
  if (tool.effect === 'GOODS_OFF_BOATS' && !state.boats.some(Boolean)) return block('empty', 'Every boat is empty.');
  if (tool.effect === 'FAVOUR' && player.favour >= cfg.setup.favourMax) return block('full', `You already have ${cfg.setup.favourMax} favour, the most there is.`);
  if (tool.effect === 'BUY_PLANT' && !plantSlots(state, player.influence - tool.cost, tool.amount, false).length) return block('plants', 'There is no plant you could pay for.');
  return null;
}

// ------------------------------------------------------------- small choices

/** Plants a player could take: [{ slot, plant, price }] (11.19). */
export function plantSlots(state, influence, discount, free) {
  const { nurseryPrices } = configOf(state);
  return state.nursery.map((plant, slot) => ({ slot, plant, price: free ? 0 : Math.max(0, nurseryPrices[slot] - discount) }))
    .filter((one) => one.plant && one.price <= influence);
}

// Every way to pay a price with goods and ducats (6.4, 8.1), fewest ducats first.
function payments(player, price, influence) {
  const out = [];
  const walk = (i, goods, ducats) => {
    if (ducats > player.ducats) return;
    if (i === 4) { out.push(withId({ type: 'pay', goods, ducats, influence })); return; }
    for (let n = Math.min(price[i], player.goods[i]); n >= 0; n -= 1) walk(i + 1, [...goods, n], ducats + price[i] - n);
  };
  if (player.influence >= influence) walk(0, [], 0);
  return out.sort((a, b) => a.ducats - b.ducats);
}

// Every choice of `count` things from a storehouse, fewest ducats first (6.9, 8.3, 11.10, C10).
function handfuls(player, count) {
  const out = [];
  const walk = (i, goods, left) => {
    if (i === 4) { if (left <= player.ducats) out.push(withId({ type: 'give', goods, ducats: left })); return; }
    for (let n = Math.min(left, player.goods[i]); n >= 0; n -= 1) walk(i + 1, [...goods, n], left - n);
  };
  walk(0, [], count);
  return out.sort((a, b) => a.ducats - b.ducats);
}

/** Stops a guest could make on the side it is walking (12.6), legal or not. */
export function stopsOf(state, seat, frame) {
  const cfg = configOf(state);
  const player = state.players[seat];
  const side = player.guest; // the next side along
  const second = frame.stops.length > 0;
  return cfg.features.filter((space) => space.side === side && state.featureTile[space.index]).map((space) => {
    const owner = state.featureOwner[space.index];
    const fee = owner === seat ? 0 : RULES.stopFee;
    const { name } = cfg.tiles[state.featureTile[space.index]];
    let blocked = null;
    if (frame.stops.includes(space.id)) blocked = block('again', `You have already stopped at this ${name}.`);
    else if (second && (frame.stops.length > 1 || !readyAdmirer(state, seat, 'EXTRA_STOP'))) blocked = block('stops', 'You may make one stop on each side.');
    else if (player.influence < fee) blocked = block('influence', `A stop at ${owner === COUNT ? "the Count's" : "a rival's"} ${name} costs ${fee} Influence. You have none.`);
    return { ...withId({ type: 'stop', space: space.id, tile: state.featureTile[space.index], owner, fee, side }), block: blocked };
  });
}

/** The choices of the current decision itself, without swaps and tools. */
export function mainChoices(state) {
  const cfg = configOf(state);
  const frame = state.stack.at(-1);
  const { seat } = frame;
  const player = state.players[seat];
  switch (frame.k) {
    case 'turn': {
      const plays = legal(playsOf(state, seat));
      return restBlock(state, seat) ? plays : [...plays, withId({ type: 'rest' })];
    }
    case 'job': return legal(targetsOf(state, seat, frame.job, frame.side, walletOf(state, seat)));
    case 'pay': return payments(player, frame.target.price, frame.target.influence);
    case 'give': return handfuls(player, frame.count);
    case 'audience': { // 6.9
      const out = [];
      if (frame.plant) out.push(...plantSlots(state, player.influence, 0, false).map((one) => withId({ type: 'plant', ...one })));
      if (frame.gift && stored(player) >= RULES.giftGoods) out.push(withId({ type: 'gift' }));
      return [...out, withId({ type: 'done' })];
    }
    case 'rewards': return frame.items.map((item, index) => withId({ type: 'take', index, effect: item.effect, amount: item.amount, source: item.source, admirer: item.admirer ?? null }))
      .filter((one, i, all) => all.findIndex((other) => other.effect === one.effect && other.amount === one.amount && other.admirer === one.admirer) === i);
    case 'anyGood': return [0, 1, 2, 3].map((good) => withId({ type: 'good', good })); // 8.6
    case 'plant': {
      const slots = plantSlots(state, player.influence, frame.discount, frame.free).map((one) => withId({ type: 'plant', ...one }));
      return frame.free ? slots : [...slots, withId({ type: 'skip' })];
    }
    case 'token': return [...new Set(state.tokens[frame.step])].map((token) => withId({ type: 'token', token })); // 11.13
    case 'takeTool': return state.toolsUp.map((tool) => withId({ type: 'takeTool', tool })); // 10.3
    case 'pennant': return player.pennants.flatMap((there, cell) => (there ? [withId({ type: 'pennant', cell })] : [])); // 10.5
    case 'freeStatue': { // 10.9: any bare plinth, whatever the terrace
      return [...grouped(cfg.plinths.filter((space) => state.plinthOwner[space.index] === seat && !state.statue[space.index]), 'freeStatue'), withId({ type: 'skip' })];
    }
    case 'freePlinth': return [...grouped(freePlinthSpaces(state, seat), 'freePlinth'), withId({ type: 'skip' })]; // 10.8
    case 'offBoats': return [
      ...[0, 1, 2, 3].filter((side) => state.boats[side] > 0).map((side) => withId({ type: 'offBoat', side, good: cfg.sides[side].gives })),
      ...(frame.taken ? [withId({ type: 'skip' })] : []),
    ];
    case 'walk': return Array.from({ length: frame.max }, (_, i) => withId({ type: 'walk', sides: i + 1 })); // switch "walk"
    case 'stroll': return [...legal(stopsOf(state, seat, frame)), withId({ type: 'walkOn' })]; // 12.7
    case 'twice': return [withId({ type: 'twice' }), withId({ type: 'skip' })];
    case 'boatsReady': return [withId({ type: 'sail' })];
    case 'more': return secondBlock(state, seat) ? [withId({ type: 'end' })] : [withId({ type: 'end' }), withId({ type: 'second', influence: secondCost(state, seat).influence })];
    case 'discard': return [
      ...[0, 1, 2, 3].filter((good) => player.goods[good]).map((good) => withId({ type: 'discard', good })),
      ...(player.ducats ? [withId({ type: 'discard', good: 'ducat' })] : []),
    ];
    default: throw new Error(`Unknown decision "${frame.k}".`);
  }
}

// Plinth spaces that differ only in their number become one choice.
function grouped(spaces, type) {
  const groups = new Map();
  for (const space of spaces) {
    const key = `${space.side}:${space.terrace}`;
    if (groups.has(key)) groups.get(key).alsoSpaces.push(space.id);
    else groups.set(key, { type, space: space.id, side: space.side, terrace: space.terrace, alsoSpaces: [] });
  }
  return [...groups.values()].map(withId);
}

/** Where a free plinth may go: any side, on a terrace that costs no extra Influence (10.8). */
export const freePlinthSpaces = (state, seat) => configOf(state).plinths.filter((space) =>
  state.plinthOwner[space.index] === null && terracesSkipped(state, seat, space.terrace) === 0);

/** Swaps and tools open to the player at this moment. */
export function sideChoices(state) {
  const { seat } = state.stack.at(-1);
  const out = [];
  if (!swapBlock(state, seat)) out.push(withId({ type: 'swap' }));
  for (const tool of state.players[seat].tools) if (!toolBlock(state, seat, tool)) out.push(withId({ type: 'tool', tool }));
  return out;
}
