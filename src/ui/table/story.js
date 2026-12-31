// Turning events into what the player reads and sees: the result line before a
// choice, the numbered steps after it, and the table as it stood before the steps
// that have not yet been shown. Nothing here works out a rule: amounts come from
// the events, and the value of a statue from the engine's own forecast.

import { FETES, SIDES, feteForecast, helpFor, plantPoints } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { peek, restOutcome } from './peek.js';

export const GOODS = ['soil', 'marble', 'grain', 'timber'];
export const shortSide = (side) => (side === 2 ? 'Yard' : SIDES[side].name);
export const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const clone = (value) => JSON.parse(JSON.stringify(value));

/* ---------- names ---------- */

/** "You" for the only person at the screen, names if there are more. */
export function namer({ names, viewer, sole }) {
  const you = (seat) => sole && seat === viewer;
  return {
    you,
    who: (seat) => (seat === -1 ? 'the Count' : you(seat) ? 'You' : names[seat]),
    them: (seat) => (seat === -1 ? 'the Count' : you(seat) ? 'you' : names[seat]),
    whose: (seat) => (seat === -1 ? 'the Count’s' : you(seat) ? 'your' : `${names[seat]}’s`),
    /** A caption of the controller, said to the player it is about. */
    say: (text) => (sole && viewer != null ? youify(text, names[viewer]) : text),
  };
}

const VERBS = { plays: 'play', pays: 'pay', takes: 'take', gains: 'gain', scores: 'score', lays: 'lay', raises: 'raise', adds: 'add', builds: 'build', releases: 'release', empties: 'empty', reaches: 'reach', Rests: 'Rest', uses: 'use', discards: 'discard', gets: 'get', wins: 'win', walks: 'walk', has: 'have', goes: 'go' };

export function youify(text, name) {
  if (!text || !name) return text;
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = (offset, all) => offset === 0 || /[.!?] $/.test(all.slice(0, offset));
  let out = text
    .replace(new RegExp(`(?<![\\w-])${safe}['’]s(?![\\w-])`, 'g'), (m, offset, all) => (start(offset, all) ? 'Your' : 'your'))
    .replace(new RegExp(`(?<![\\w-])${safe}(?![\\w-])`, 'g'), (m, offset, all) => (start(offset, all) ? 'You' : 'you'));
  out = out.replace(new RegExp(`\\b([Yy]ou) (${Object.keys(VERBS).join('|')})\\b`, 'g'), (m, you, verb) => `${you} ${VERBS[verb]}`);
  if (/^You release/.test(out)) out = out.replace(' and takes ', ' and take ');
  if (/^You have the garden key/.test(out)) out = out.replace(' and goes ', ' and go ');
  if (/\b[Yy]our guest stops at their own\b/.test(out)) out = out.replace('their own', 'your own');
  return out;
}

/* ---------- the table before the steps not yet shown ---------- */

const indexOf = (items, id) => items.findIndex((one) => one.id === id);

/** Notes on the events what rewind needs from the state before them. */
export function annotate(events, before) {
  for (const event of events) if (event.type === 'cardsBack') event.slots = clone(before.players[event.seat].slots);
  // Cards played and collected in the same run of events are in restStarted.
  const rested = events.find((event) => event.type === 'restStarted');
  if (rested) for (const event of events) if (event.type === 'cardsBack' && event.seat === rested.seat) event.slots = clone(rested.slots);
  return events;
}

/** A copy of the state with these events (the latest ones) taken back, newest first. */
export function rewind(state, events, config) {
  if (!events.length) return state;
  const s = clone(state);
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i];
    const p = e.seat != null && e.seat >= 0 ? s.players[e.seat] : null;
    switch (e.type) {
      case 'points': p.points -= e.amount; p.sources[e.source] = (p.sources[e.source] ?? 0) - e.amount; break;
      case 'influence': p.influence -= e.amount; break;
      case 'favour': p.favour -= e.amount; break;
      case 'goods': e.goods.forEach((n, g) => { p.goods[g] -= n; }); break;
      case 'ducats': p.ducats -= e.amount; break;
      case 'spent': e.goods.forEach((n, g) => { p.goods[g] += n; }); p.ducats += e.ducats; p.influence += e.influence; break;
      case 'discarded': if (e.good === 'ducat') p.ducats += 1; else p.goods[e.good] += 1; break;
      case 'loaded': s.boats[e.side] -= e.amount; break;
      case 'boatSailed': s.boats[e.side] = e.load + e.aboard; for (const pay of e.payments) s.players[pay.seat].goods[e.good] -= 1; break;
      case 'goodOffBoat': s.boats[e.side] = e.load + 1; p.goods[e.good] -= 1; break;
      case 'plinthLaid': s.plinthOwner[indexOf(config.plinths, e.space)] = null; p.plinths += 1; break;
      case 'statueRaised': s.statue[indexOf(config.plinths, e.space)] = 0; p.statues += 1; break;
      case 'featureAdded': { const k = indexOf(config.features, e.space); s.featureTile[k] = null; s.featureOwner[k] = null; break; }
      case 'stageBuilt': s.stageOwner[indexOf(config.stages, e.space)] = null; break;
      case 'peacockReleased':
        p.peacocks[e.side] = e.left + 1;
        if (e.admirer) {
          s.admirerUp[e.side * 3 + config.admirers[e.admirer].terrace] = e.admirer;
          p.admirers = p.admirers.filter((id) => id !== e.admirer);
        }
        break;
      case 'pennantTaken': p.pennants[e.cell] = 1; break;
      case 'toolTaken': p.tools = p.tools.filter((id) => id !== e.tool); if (!s.toolsUp.includes(e.tool)) s.toolsUp.push(e.tool); break;
      case 'tokenTaken': s.tokens[e.step].push(e.token); break;
      case 'plantTaken': p.plants[config.plantIndex[e.plant]] -= 1; p.influence += e.price; if (e.slot >= 0 && e.slot < s.nursery.length) s.nursery[e.slot] = e.plant; break;
      case 'cardPlayed': p.slots[e.side] = null; p.hand.push(e.card); break;
      case 'restStarted': p.slots = clone(e.slots); break;
      case 'cardsBack':
        // The event doesn't say which cards: annotate() notes where they lay.
        if (e.slots) {
          p.slots = clone(e.slots);
          for (const slot of e.slots) if (slot) { const at = p.hand.indexOf(slot.card); if (at >= 0) p.hand.splice(at, 1); }
        }
        break;
      case 'strolled': p.guest = e.side; break;
      case 'sundialMoved': s.sundial = { ...s.sundial, done: e.done - 1, fete: e.fete }; break;
      default: break;
    }
  }
  return s;
}

/* ---------- the result line ---------- */

const hide = { label: '' };
const word = (n, name) => `<span class="ib-sr">${esc(`${n} ${name}`)}</span>`;
export function goodsHtml(goods, ducats = 0) {
  const parts = goods.map((n, g) => (n ? `<span class="tb-amt">${M.good(g, hide)}${n > 1 ? `<b aria-hidden="true">×${n}</b>` : ''}${word(n, GOODS[g])}</span>` : ''));
  if (ducats) parts.push(`<span class="tb-amt">${M.good('ducat', hide)}${ducats > 1 ? `<b aria-hidden="true">×${ducats}</b>` : ''}${word(ducats, ducats > 1 ? 'ducats' : 'ducat')}</span>`);
  return parts.join('');
}
const inf = (n, sign = '') => `<span class="tb-amt">${sign}${M.influence(Math.abs(n), { label: `${sign === '−' ? 'minus ' : ''}${Math.abs(n)} Influence` })}</span>`;
const lab = (cls, text) => `<span class="ib-lab ib-lab-${cls}">${text}</span>`;
const seg = (html) => `<span class="tb-seg">${html}</span>`;

function sum(events, type, seat, pick = () => true) {
  return events.filter((e) => e.type === type && e.seat === seat && pick(e)).reduce((n, e) => n + (e.amount ?? 1), 0);
}
function sumGoods(events, type, seat, pick = () => true) {
  const out = [0, 0, 0, 0];
  for (const e of events) if (e.type === type && e.seat === seat && pick(e)) e.goods.forEach((n, g) => { out[g] += n; });
  return out;
}
const any = (goods) => goods.some(Boolean);

/** Who is paid by a boat, in words. */
function paidBy(event, name) {
  const by = new Map();
  for (const pay of event.payments) by.set(pay.seat, (by.get(pay.seat) ?? 0) + 1);
  const parts = [...by].map(([seat, n]) => `${name.you(seat) ? 'you take' : `${name.them(seat)} takes`} ${n}`);
  return parts.length ? list(parts) : 'nobody is paid';
}

export function boatWords(events, config, state, name) {
  const out = [];
  for (let side = 0; side < 4; side += 1) {
    const sailed = events.filter((e) => e.type === 'boatSailed' && e.side === side);
    const loaded = events.filter((e) => e.type === 'loaded' && e.side === side);
    const off = events.filter((e) => e.type === 'goodOffBoat' && e.side === side);
    const town = config.sides[side].town;
    const good = GOODS[config.sides[side].gives];
    for (const e of sailed) {
      const paid = paidBy(e, name);
      out.push(`${town} ${loaded.length ? 'fills and sails' : 'sails'}: ${paid} ${good}${e.lost ? `, ${e.lost} lost` : ''}`);
    }
    if (!sailed.length && loaded.length) {
      const last = loaded.at(-1);
      out.push(`${town} ${last.load - loaded.reduce((n, e) => n + e.amount, 0)} → ${last.load} of ${last.full}${last.load >= last.full ? ', full' : ''}`);
    }
    if (!sailed.length && off.length) out.push(`${town} ${off[0].load + 1} → ${off.at(-1).load}`);
  }
  return out;
}

/** Whose statues are worth less, or more, after a change: from the engine's forecast. */
export function statueShifts(before, after) {
  const was = feteForecast(before).statues;
  const now = feteForecast(after).statues;
  const out = [];
  for (const statue of was) {
    const later = now.find((one) => one.space === statue.space);
    if (later && later.points !== statue.points) out.push({ seat: statue.seat, side: statue.side, by: later.points - statue.points });
  }
  return out;
}

function shiftWords(shifts, name) {
  const by = new Map();
  for (const one of shifts) {
    const key = `${one.seat}|${one.by}`;
    const item = by.get(key) ?? { ...one, n: 0 };
    item.n += 1;
    by.set(key, item);
  }
  return [...by.values()].map((one) => `${name.whose(one.seat)} ${one.n > 1 ? `${one.n} statues` : 'statue'}: ${Math.abs(one.by)} ${one.by < 0 ? 'less' : 'more'}${one.n > 1 ? ' each' : ''} at a fête`);
}

const NEXT_WORDS = {
  pennant: 'then take a pennant', token: 'then take a favour token', anyGood: 'then take any good', plant: 'then you may buy a rare plant',
  rewards: 'then choose your rewards', takeTool: 'then take a garden tool', freeStatue: 'then raise a free statue', freePlinth: 'then lay a free plinth',
  give: 'then choose the goods', offBoats: 'then choose the goods', boatsReady: 'then the boats may sail', discard: 'then discard down to 8',
};

/**
 * What a run of choices would do, as two short lines and the full list.
 * Returns { lines: [html, html], all: [sentences], turnEnds, nothing }.
 */
export function resultOf(ctl, seq, context) {
  const p = peek(ctl, seq);
  const name = namer(context);
  const config = ctl.config;
  const seat = ctl.seat;
  const before = ctl.state;
  const { events, after } = p;
  const first = [];
  const gains = [];
  const second = [];
  const last = seq.at(-1);

  const help = events.filter((e) => e.type === 'help' && e.seat === seat);
  const home = sum(events, 'influence', seat, (e) => e.source === 'home');
  if (help.length || home) {
    const parts = [];
    const helped = sumGoods(events, 'goods', seat, (e) => e.source === 'help');
    if (any(helped)) parts.push(`${goodsHtml(helped)} help from your ${help.some((e) => e.guest) ? 'plinth and guest' : 'bare plinth'}`);
    if (home) parts.push(`${inf(home, '+')} at home`);
    first.push(seg(`${lab('get', 'First')} ${parts.join(', ')}`));
  }

  const spent = sumGoods(events, 'spent', seat, (e) => e.purpose !== 'swap');
  const ducats = events.filter((e) => e.type === 'spent' && e.seat === seat && e.purpose !== 'swap').reduce((n, e) => n + e.ducats, 0);
  const influence = events.filter((e) => e.type === 'spent' && e.seat === seat).reduce((n, e) => n + e.influence, 0)
    + events.filter((e) => e.type === 'plantTaken' && e.seat === seat).reduce((n, e) => n + e.price, 0);
  const swapped = sumGoods(events, 'spent', seat, (e) => e.purpose === 'swap');
  if (any(swapped)) first.push(seg(`${lab('pay', 'Swap')} ${goodsHtml(swapped)} for ${goodsHtml([0, 0, 0, 0], 1)}`));
  if (any(spent) || ducats || influence) first.push(seg(`${lab('pay', 'You pay')} ${goodsHtml(spent, ducats)}${influence ? inf(influence) : ''}`));

  const got = sumGoods(events, 'goods', seat, (e) => e.source !== 'help');
  const coins = sum(events, 'ducats', seat, (e) => e.source !== 'swap');
  const gained = sum(events, 'influence', seat, (e) => e.source !== 'home');
  const favour = sum(events, 'favour', seat);
  const points = sum(events, 'points', seat);
  if (any(got) || coins) gains.push(goodsHtml(got, coins));
  if (gained) gains.push(inf(gained, '+'));
  if (favour) gains.push(`<span class="tb-amt">+${favour}${M.favour(hide)}<span class="ib-sr">${favour} favour</span></span>`);
  if (points) gains.push(`<span class="tb-amt">${M.points(points)} <b>${before.players[seat].points} → ${before.players[seat].points + points}</b> points</span>`);
  for (const e of events.filter((one) => one.type === 'peacockReleased' && one.seat === seat && one.admirer)) gains.push(esc(config.admirers[e.admirer].name));
  for (const e of events.filter((one) => one.type === 'plantTaken' && one.seat === seat)) {
    gains.push(`${M.plate(`plant-${config.plants[config.plantIndex[e.plant]].name.toLowerCase()}`, hide)} ${esc(config.plants[config.plantIndex[e.plant]].name)}`);
  }
  for (const e of events.filter((one) => one.type === 'toolTaken' && one.seat === seat)) gains.push(`the ${esc(config.tools[e.tool].name)}`);
  for (const e of events.filter((one) => one.type === 'tokenTaken' && one.seat === seat)) gains.push(esc(config.tokens[e.token].name));
  if (last?.type === 'takeTool' && !events.some((e) => e.type === 'toolTaken')) gains.push(esc(config.tools[last.tool].name));
  if (gains.length) first.push(seg(`${lab('get', 'You get')} ${gains.join(' ')}`));

  const views = events.filter((e) => e.type === 'viewChanged');
  for (const e of views) first.push(seg(`${lab('', 'View')} <b>${e.from} → ${e.to}</b>${views.length > 1 ? ` ${shortSide(e.side)}` : ''}`));
  if (events.some((e) => e.type === 'plinthLaid' || e.type === 'statueRaised')) {
    const shifts = statueShifts(before, after).filter((one) => one.by < 0);
    if (shifts.length) second.push(seg(`${lab('pay', 'Hurts')} ${esc(shiftWords(shifts, name).join('; '))}`));
  }
  const raised = events.find((e) => e.type === 'statueRaised' && e.seat === seat);
  if (raised && !raised.free && helpFor(after, seat, raised.side).goods < helpFor(before, seat, raised.side).goods) second.unshift(seg('This plinth stops helping you.'));
  const stage = events.find((e) => e.type === 'stageBuilt' && e.seat === seat);
  if (stage && stage.number > 1) second.push(seg(`Stage ${stage.number} is paid before stages 1${stage.number > 2 ? ` to ${stage.number - 1}` : ''}.`));

  const boats = boatWords(events, config, before, name);
  if (boats.length) second.unshift(seg(`${lab('', 'Boat')} ${esc(boats.join('. '))}`));

  if (events.some((e) => e.type === 'plantTaken')) {
    const was = plantPoints(before.players[seat].plants, config.setPoints);
    const now = plantPoints(after.players[seat].plants, config.setPoints);
    second.push(seg(`Your plants: <b>${was} → ${now}</b> points at the end`));
  }

  if (last?.type === 'rest') {
    const cards = before.players[seat].slots.filter(Boolean).length;
    const from = before.players[seat].guest;
    const walk = config.variants.walk === 'split' ? 'up to ' : '';
    second.unshift(seg(`${plural(cards, 'card')} back, so you walk ${walk}${plural(cards, 'side')}: ${esc(Array.from({ length: cards }, (_, i) => shortSide((from + i) % 4)).join(', '))}`));
    const outcome = restOutcome(ctl);
    // the fête first, where it can't be cut off
    if (outcome.fete) first.unshift(seg(`<b class="tb-fete-word">This Rest brings the ${FETES[outcome.fete.fete].name}</b>`));
    else if (outcome.last) first.unshift(seg('<b class="tb-fete-word">This Rest starts the last turns</b>'));
    else if (outcome.sundial) second.push(seg(`Sundial ${outcome.sundial.done} of ${outcome.sundial.of}`));
  }
  if (last?.type === 'takeTool') second.push(seg(esc(config.tools[last.tool].text)));
  if (last?.type === 'tool' && !first.length && !second.length) second.push(seg(esc(config.tools[last.tool].text)));
  if (last?.type === 'token') second.push(seg(esc(config.tokens[last.token].text)));
  if (p.next && p.next.seat === seat && NEXT_WORDS[p.next.name] && !events.some((e) => e.type === 'turnEnded')) second.push(seg(NEXT_WORDS[p.next.name]));
  if (p.next?.name === 'pay') second.push(seg(p.next.choices.length ? 'then choose how to pay' : 'first swap goods or use a tool to pay'));
  if (p.next?.name === 'stroll') second.push(seg(`then stroll the ${esc(SIDES[after.players[seat].guest].name)}`));

  const lines = [first.join(''), second.join('')];
  if (!lines[0]) { lines[0] = lines[1]; lines[1] = ''; }
  return {
    lines, turnEnds: p.turnEnds,
    all: events.map((e) => e.caption && name.say(e.caption)).filter(Boolean),
  };
}

/* ---------- the steps after it ---------- */

const PIECES = new Set(['plinthLaid', 'statueRaised', 'featureAdded', 'stageBuilt']);
const GAINS = new Set(['goods', 'ducats', 'influence', 'favour', 'points']);
const KEY = { plinthLaid: 'sp', statueRaised: 'sp', featureAdded: 'fs', stageBuilt: 'ls' };

/** Sorts events into steps. Every event is in exactly one step, in order. */
export function groupEvents(events) {
  const beats = [];
  let beat = null;
  const open = (kind, seat) => { beat = { kind, seat: seat ?? null, events: [] }; beats.push(beat); return beat; };
  for (const e of events) {
    if (beat?.kind === 'fete' && !beat.done) {
      beat.events.push(e);
      if (e.type === 'feteEnded') beat.done = true;
      continue;
    }
    const same = beat && (e.seat === undefined || e.seat === beat.seat);
    if (e.type === 'feteStarted') { open('fete', null); beat.events.push(e); continue; }
    if (e.type === 'chose') { if (beat) beat.events.push(e); else open('quiet').events.push(e); continue; }
    if (e.type === 'cardPlayed') open('card', e.seat);
    else if (e.type === 'spent') { if (!(beat?.kind === 'stroll' && same)) open('pay', e.seat); }
    else if (e.type === 'loaded') { if (!beat || beat.kind !== 'pay') open('pay', e.seat); }
    else if (PIECES.has(e.type)) open('piece', e.seat);
    else if (e.type === 'viewChanged' && beat?.kind === 'piece') { /* stays with its plinth */ }
    else if (e.type === 'boatSailed') open('boat', null);
    else if (e.type === 'restStarted') open('rest', e.seat);
    else if (e.type === 'strolled') open('stroll', e.seat);
    else if (e.type === 'sundialMoved' || e.type === 'sundialStill') open('sundial', e.seat);
    else if (e.type === 'turnStarted') open('turn', e.seat);
    else if (e.type === 'turnEnded') { if (!beat) open('quiet', e.seat); }
    else if (e.type === 'gameEnded' || e.type === 'plantsScored' || e.type === 'ambassadorScored' || e.type === 'lastTurns') open(e.type, e.seat);
    else if (GAINS.has(e.type)) {
      const joins = beat && same && (beat.kind === 'gain' || beat.kind === 'rest' || beat.kind === 'stroll' || beat.kind === 'card' && (e.source === 'help' || e.source === 'home' || e.source === 'audience' || e.source === 'gather')
        || beat.kind === 'piece' && (e.source === 'plinths' || e.source === 'stages' || e.source === 'statue' || e.source === 'free')
        || (beat.kind === 'plantsScored' || beat.kind === 'ambassadorScored'));
      if (!joins) open('gain', e.seat);
    } else if (e.type === 'help') { if (beat?.kind !== 'card') open('card', e.seat); }
    else if (e.type === 'peacockReleased' || e.type === 'plantTaken' || e.type === 'toolTaken' || e.type === 'tokenTaken' || e.type === 'toolUsed' || e.type === 'goodOffBoat' || e.type === 'discarded' || e.type === 'lineCleared') open('take', e.seat);
    else if (!beat) open('quiet', e.seat);
    beat.events.push(e);
  }
  // Steps with nothing to say run together with their neighbours.
  const out = [];
  let held = [];
  for (const one of beats) {
    if (one.kind !== 'fete' && !one.events.some((e) => e.caption)) { held.push(...one.events); continue; }
    one.events.unshift(...held);
    held = [];
    out.push(one);
  }
  if (held.length) {
    if (out.length) out.at(-1).events.push(...held);
    else out.push({ kind: 'quiet', seat: null, events: held });
  }
  return out;
}

const TIMES = { card: 250, pay: 450, piece: 750, boat: 600, gain: 500, take: 400, stroll: 500, rest: 500, sundial: 350, turn: 0, quiet: 0 };

/**
 * The steps with their words and places. `final` is the state after all of them,
 * so the state before and after any step can be found by taking events back.
 */
export function beatsOf(events, final, config, context) {
  const name = namer(context);
  const beats = groupEvents(events);
  let left = events.length;
  const offsets = beats.map((one) => (left -= one.events.length)); // events after each step
  beats.forEach((beat, i) => {
    const lines = [];
    const places = new Set();
    const floats = [];
    const flights = [];
    let ms = TIMES[beat.kind] ?? 350;
    let alarm = false;
    for (const e of beat.events) {
      if (e.caption && e.type !== 'boatSailed' && e.type !== 'statueScored') {
        lines.push({ seat: e.seat ?? null, text: name.say(e.caption), gain: gainOf(e) });
      }
      if (PIECES.has(e.type)) places.add(`${KEY[e.type]}:${e.space}`);
      if (e.type === 'viewChanged') places.add(`side:${e.side}`);
      if (e.type === 'loaded') places.add(`boat:${e.side}`);
      if (e.type === 'spent' && e.seat === context.viewer) {
        e.goods.forEach((n, g) => { for (let k = 0; k < n; k += 1) flights.push({ from: `store:${g}`, to: e.purpose === 'swap' ? 'swap' : `boat:${config.sides.findIndex((s) => s.gives === g)}`, art: GOODS[g] }); });
        for (let k = 0; k < e.ducats; k += 1) flights.push({ from: 'store:ducat', to: 'swap', art: 'ducat' });
        ms = Math.max(ms, 350 + 80 * Math.max(0, flights.length - 1));
      }
      if (e.type === 'peacockReleased') places.add(`act:${e.side}`);
      if (e.type === 'strolled') places.add(`walk:${e.side}`);
      if (e.type === 'stopMade') places.add(`fs:${e.space}`);
      if (e.type === 'plantTaken') places.add('nursery');
      if (e.type === 'sundialMoved') places.add('sundial');
      if (e.type === 'boatSailed') {
        places.add(`boat:${e.side}`);
        const town = config.sides[e.side].town;
        const good = GOODS[e.good];
        lines.push({ seat: null, text: `The boat to ${town} sails with ${e.load} ${good}.`, gain: '' });
        for (const pay of e.payments) {
          if (pay.space) places.add(`ls:${pay.space}`);
          const stage = pay.space ? config.stages.find((s) => s.id === pay.space)?.number : null;
          const what = pay.reason === 'filler' ? `${name.who(pay.seat)} filled the boat` : pay.reason === 'farthest' ? 'One more for the farthest stage' : `${name.whose(pay.seat)} stage ${stage}`;
          lines.push({ seat: pay.seat, text: `${what[0].toUpperCase()}${what.slice(1)}`, gain: `${name.who(pay.seat)} +1 ${good}` });
          if (name.you(pay.seat) || pay.seat === context.viewer) alarm = alarm || beat.events.every((x) => x.type !== 'cardPlayed');
        }
        if (!e.payments.length) lines.push({ seat: null, text: 'Nobody has a stage here', gain: `${e.lost} lost` });
        else if (e.lost) lines.push({ seat: null, text: 'Nobody else has a stage here', gain: `${e.lost} lost` });
        ms = 600 + 500 * e.payments.length;
      }
      if (e.type === 'points') {
        const at = [...places].find((key) => key.startsWith('sp:') || key.startsWith('fs:') || key.startsWith('ls:')) ?? `player:${e.seat}`;
        floats.push({ key: at, text: `+${e.amount}` });
        ms = Math.max(ms, 500);
      }
    }
    if (beat.kind === 'piece' && beat.events.some((e) => e.type === 'viewChanged')) {
      const now = rewind(final, events.slice(events.length - offsets[i]), config);
      const then = rewind(final, events.slice(events.length - offsets[i] - beat.events.length), config);
      const shifts = statueShifts(then, now).filter((one) => one.by < 0 && one.seat !== beat.seat);
      if (shifts.length) {
        for (const text of shiftWords(shifts, name)) lines.push({ seat: null, text: `${text[0].toUpperCase()}${text.slice(1)}`, gain: '' });
        if (shifts.some((one) => one.seat === context.viewer)) alarm = true;
      }
    }
    Object.assign(beat, { after: offsets[i], lines, places: [...places], floats, flights, ms, alarm: alarm && beat.seat !== context.viewer });
  });
  return beats;
}

function gainOf(e) {
  if (e.type === 'points') return `+${e.amount} ${e.amount === 1 ? 'point' : 'points'}`;
  if (e.type === 'influence') return `+${e.amount} Influence`;
  if (e.type === 'favour') return `+${e.amount} favour`;
  if (e.type === 'ducats') return `+${e.amount} ${e.amount === 1 ? 'ducat' : 'ducats'}`;
  if (e.type === 'goods') return e.goods.map((n, g) => (n ? `+${n} ${GOODS[g]}` : '')).filter(Boolean).join(', ');
  return '';
}

/** True for a line that changed this seat's points, goods or views: for "Since your last turn". */
export function touches(beat, seat, shiftsMine) {
  return beat.events.some((e) => (e.seat === seat && ['points', 'goods', 'ducats', 'favour', 'influence', 'discarded'].includes(e.type))
    || (e.type === 'boatSailed' && e.payments.some((p) => p.seat === seat))) || shiftsMine;
}
