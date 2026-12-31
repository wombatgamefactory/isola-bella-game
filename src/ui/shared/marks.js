// Markup for every mark and piece, shared by all the screens. Each function returns
// an HTML string; shared.css sets its look and size. No rules and no game state:
// the caller says what to draw. Call `await loadArt()` once before the first use.
//
// Arguments take the names or ids of the rules data, or the engine's numbers:
// goods 0 to 3 or 'grain' or 'ducat'; sides 0 to 3, 'AVI', 'aviary' or 'Aviary';
// terraces 0 to 2 or 'Lower'; owners 'stag', 'hare', 'fox', 'hound', or 'count' / null.
// The last argument of most functions is { label, cls, attrs }: the screen reader
// text ('' hides the mark from screen readers), extra classes, and extra attributes.

import { ART, artEntry, artUrl, loadArt } from '../art.js';

export { loadArt };

const GOODS = ['soil', 'marble', 'grain', 'timber'];
const TERRACES = ['Lower', 'Middle', 'Upper'];

/** The four sides in walking order. `cls` sets --ib-band, --ib-onband and --ib-tint. */
export const SIDES = [
  { index: 0, code: 'ORA', key: 'orangery', name: 'Orangery', short: 'Orangery', cls: 'ib-side-ora' },
  { index: 1, code: 'AVI', key: 'aviary', name: 'Aviary', short: 'Aviary', cls: 'ib-side-avi' },
  { index: 2, code: 'SCU', key: 'yard', name: "Sculptors' Yard", short: 'Yard', cls: 'ib-side-yar' },
  { index: 3, code: 'HAR', key: 'harbour', name: 'Harbour', short: 'Harbour', cls: 'ib-side-har' },
];

/** Colour, shape and animal of each set of pieces, and of the Count's grey ones. */
export const PLAYERS = {
  stag: { id: 'stag', animal: 'Stag', shape: 'diamond', colour: 'var(--stag)', cls: 'ib-p-stag' },
  hare: { id: 'hare', animal: 'Hare', shape: 'circle', colour: 'var(--hare)', cls: 'ib-p-hare' },
  fox: { id: 'fox', animal: 'Fox', shape: 'triangle', colour: 'var(--fox)', cls: 'ib-p-fox' },
  hound: { id: 'hound', animal: 'Hound', shape: 'square', colour: 'var(--hound)', cls: 'ib-p-hound' },
  count: { id: 'count', animal: null, shape: null, colour: 'var(--count)', cls: 'ib-p-count' },
};

const SHAPES = {
  diamond: '<path d="M10 1.5 18.5 10 10 18.5 1.5 10Z"/>',
  circle: '<circle cx="10" cy="10" r="8"/>',
  triangle: '<path d="M10 2 19 17.5H1Z"/>',
  square: '<path d="M2.5 2.5h15v15h-15z"/>',
};

const CARDS = {
  gather: { name: 'Gather', side: null },
  lay: { name: 'Lay', side: 2 },
  raise: { name: 'Raise', side: 2 },
  build: { name: 'Build', side: 2 },
  feature: { name: 'Feature', side: 0 },
  peacock: { name: 'Peacock', side: 1 },
  landing: { name: 'Landing', side: 3 },
};

/* ---------- helpers ---------- */

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cap = (word) => word[0].toUpperCase() + word.slice(1);
const bad = (what, value) => { throw new Error(`There is no ${what} "${value}".`); };

export function goodName(good) {
  const name = typeof good === 'number' ? GOODS[good] : String(good).toLowerCase();
  return name === 'ducat' || GOODS.includes(name) ? name : bad('good', good);
}

export function sideInfo(side) {
  if (typeof side === 'object' && side) return side;
  const text = String(side).toLowerCase();
  return SIDES.find((s) => s.index === side || [s.code, s.key, s.name, s.cls.slice(8)].some((v) => v.toLowerCase() === text)) ?? bad('side', side);
}

export function playerInfo(owner) {
  if (owner == null || owner === -1) return PLAYERS.count;
  const id = String(owner.colour ?? owner).toLowerCase();
  return PLAYERS[id] ?? bad('player', id);
}

const terraceIndex = (t) => {
  const i = typeof t === 'number' ? t : TERRACES.findIndex((n) => n.toLowerCase() === String(t).toLowerCase());
  return TERRACES[i] ? i : bad('terrace', t);
};

/** A span (or `tag`) that a screen reader reads as one labelled picture. */
function wrap(cls, inner, { label = '', cls: extra = '', attrs = '', tag = 'span' } = {}, style = '') {
  const named = tag === 'span'
    ? (label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"')
    : `type="button"${label ? ` aria-label="${esc(label)}"` : ''}`;
  return `<${tag} class="${`${cls} ${extra}`.trim()}" ${named}${style}${attrs ? ` ${attrs}` : ''}>${inner}</${tag}>`;
}

/** A picture by art id, or its label when there is none. Decorative unless given `alt`. */
export function picture(id, { cls = '', alt = '' } = {}) {
  const url = artUrl(id);
  const name = `ib-img ${cls}`.trim();
  if (url) return `<img class="${name}" src="${esc(url)}" alt="${esc(alt)}" data-ib-art="${esc(id)}" draggable="false" decoding="async">`;
  return `<span class="ib-ph ${cls}" data-ib-art="${esc(id)}">${esc(artEntry(id)?.label ?? id)}</span>`;
}

// A picture that fails to load gives way to its label, as art.js does for elements.
globalThis.document?.addEventListener('error', (event) => {
  const img = event.target;
  if (!img.matches?.('img[data-ib-art]')) return;
  const box = document.createElement('span');
  box.className = img.className.replace('ib-img', 'ib-ph');
  box.textContent = artEntry(img.dataset.ibArt)?.label ?? img.dataset.ibArt;
  img.replaceWith(box);
}, true);

const CREAM = ['soil', 'favour', 'plant', 'side-yard', 'side-harbour'];
const PIECE = ['plinth', 'statue', 'feature', 'peacock', 'landing'];

/** A square plate with any picture of the art list on it. */
export function plate(id, o = {}) {
  const tone = CREAM.includes(id) || id.startsWith('plant-') ? ' ib-gd-cream' : PIECE.includes(id) ? ' ib-gd-piece' : id === 'ducat' ? ' ib-gd-ducat' : '';
  return wrap(`ib-gd${tone}`, picture(id), { ...o, label: o.label ?? artEntry(id)?.label ?? id });
}

/* ---------- goods, money, scores ---------- */

export const good = (name, o = {}) => { const g = goodName(name); return plate(g, { label: cap(g), ...o }); };
export const anyGood = (o = {}) => wrap('ib-anyg', '<i>?</i>', { label: 'Any good', ...o });
export const influence = (n, o = {}) => wrap('ib-inf', n ?? '', { label: n == null ? 'Influence' : `${n} Influence`, ...o });
export const favour = (o = {}) => plate('favour', { label: 'Favour', ...o });
export const points = (n, o = {}) => wrap('ib-pts', n ?? '', { label: n == null ? 'Points' : `${n} ${n === 1 ? 'point' : 'points'}`, ...o });

/** `was` draws the change: the old number struck through, then the new one. */
export function view(n, { was, ...o } = {}) {
  const changed = was != null && was !== n;
  return wrap(changed ? 'ib-view ib-chg' : 'ib-view', changed ? `<s>${was}</s><b>${n}</b>` : `<small>View</small><b>${n}</b>`,
    { label: changed ? `View ${was}, now ${n}` : `View ${n}`, ...o });
}

/** A reward, from an effect code of the data ('SOIL', 'POINTS', 'BUY_PLANT' ...) and its amount. */
export function reward(effect, amount = 1, o = {}) {
  const plus = `+${amount}`;
  const hide = { label: '' };
  const [inner, words] = {
    SOIL: () => [good('soil', hide) + plus, `${amount} soil`],
    MARBLE: () => [good('marble', hide) + plus, `${amount} marble`],
    GRAIN: () => [good('grain', hide) + plus, `${amount} grain`],
    TIMBER: () => [good('timber', hide) + plus, `${amount} timber`],
    DUCATS: () => [good('ducat', hide) + plus, `${amount} ${amount === 1 ? 'ducat' : 'ducats'}`],
    ANY_GOOD: () => [anyGood(hide) + plus, `any ${amount} ${amount === 1 ? 'good' : 'goods'}`],
    FAVOUR: () => [favour(hide) + plus, `${amount} favour`],
    INFLUENCE: () => [influence(null, hide) + plus, `${amount} Influence`],
    POINTS: () => [points(null, hide) + amount, `${amount} ${amount === 1 ? 'point' : 'points'}`],
    BUY_PLANT: () => [plate('plant', hide) + (amount ? `\u2212${amount}` : 'buy'), amount ? `a rare plant for ${amount} less` : 'buy a rare plant'],
    FREE_PLANT: () => [plate('plant', hide) + (amount > 1 ? `\u00d7${amount} free` : 'free'), `${amount} free rare ${amount === 1 ? 'plant' : 'plants'}`],
    FREE_STATUE: () => [plate('statue', hide) + 'free', 'a free statue'],
    FREE_PLINTH: () => [plate('plinth', hide) + 'free', 'a free plinth'],
    TAKE_TOOL: () => [plate('tool-shears', hide), 'a garden tool'],
    PENNANT: () => [plate('pennant', hide), 'a pennant'],
  }[effect]?.() ?? bad('effect', effect);
  return wrap('ib-rew', inner, { label: words, ...o });
}

/**
 * A price, to put after the words "You pay". `goods` is the engine's four counts,
 * or { grain: 1, marble: 2 }, or a list of names.
 */
export function price(goods, { ducats = 0, influence: seals = 0, ...o } = {}) {
  const count = {};
  const add = (name, n) => { if (n) count[goodName(name)] = (count[goodName(name)] ?? 0) + n; };
  if (!Array.isArray(goods)) Object.entries(goods).forEach(([name, n]) => add(name, n));
  else goods.forEach((g, i) => (typeof g === 'number' ? add(i, g) : add(g, 1)));
  add('ducat', ducats);
  const hide = { label: '' };
  const parts = Object.entries(count).map(([name, n]) => good(name, hide) + (n > 1 ? `\u00d7${n}` : ''));
  const words = Object.entries(count).map(([name, n]) => `${n} ${name}`);
  if (seals) { parts.push(influence(seals, hide)); words.push(`${seals} Influence`); }
  return wrap('ib-price', parts.join(''), { label: words.join(', ') || 'nothing', ...o });
}

/* ---------- a side's own marks ---------- */

/** The side's picture on a plate: its mark in tabs, cards and lists. */
export const sideMark = (side, o = {}) => { const s = sideInfo(side); return plate(ART.side(s.name), { label: s.name, ...o }); };

function rule(kind, word, name, { cls = '', attrs = '' } = {}) {
  const g = goodName(name);
  const mark = `<span class="ib-${kind}${g === 'soil' ? ' ib-gd-cream' : ''}" aria-hidden="true">${picture(g)}</span>`;
  return `<span class="ib-gc ib-gc-${kind} ${cls}" ${attrs}>${mark}<span class="ib-gc-word"><small>${word}</small> ${g}</span></span>`;
}
/** Only for a side's own strip and How to play. The word is always shown. */
export const gives = (name, o) => rule('gives', 'Gives', name, o);
export const charges = (name, o) => rule('charges', 'Charges', name, o);
/** Gives on the left, charges on the right. */
export const sideStrip = (givesGood, chargesGood, { cls = '', attrs = '' } = {}) =>
  `<div class="ib-strip ${cls}" ${attrs}>${gives(givesGood)}${charges(chargesGood)}</div>`;

export function terrace(level, o = {}) {
  const t = terraceIndex(level);
  const bars = [6, 11, 16].slice(2 - t).map((w) => `<i style="width:${w}px"></i>`).join('');
  return wrap('ib-bars', bars, { label: `${TERRACES[t]} Terrace`, ...o });
}

/* ---------- players' marks and pieces ---------- */

const whose = (p, thing) => (p.id === 'count' ? `The Count's ${thing}` : `${p.animal} ${thing}`);

function shapeSvg(p, cls) {
  const path = SHAPES[p.shape];
  return `<svg class="ib-mk ${p.cls} ${cls}" viewBox="0 0 20 20"><g class="ib-mk-out">${path}</g><g class="ib-mk-in">${path}</g></svg>`;
}

/** The player's shape. Nothing for the Count, who has the hat. */
export function shape(owner, o = {}) {
  const p = playerInfo(owner);
  if (!p.shape) return plate('favour', { label: 'The Count', ...o });
  const { label = `${p.animal}, ${p.shape}`, cls = '', attrs = '' } = o;
  return shapeSvg(p, cls).replace('<svg ', `<svg ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'} ${attrs} `);
}

/** A pennant. */
export function flag(owner, o = {}) {
  const p = playerInfo(owner);
  const emblem = p.shape ? `<g class="ib-emblem" transform="translate(4.2 5) scale(.36)">${SHAPES[p.shape]}</g>` : '';
  const svg = `<svg class="ib-flag" viewBox="0 0 20 22"><path class="ib-pole" d="M2.5 1.5V21"/><path class="ib-cloth" d="M3 2.5 19 8.5 3 15Z"/>${emblem}</svg>`;
  return wrap(`ib-marks ${p.cls}`, svg, { label: whose(p, 'pennant'), ...o });
}

export function guest(owner, o = {}) {
  const p = playerInfo(owner);
  return wrap(`ib-gst ${p.cls}`, picture('guest') + (p.shape ? shapeSvg(p, '') : ''), { label: whose(p, 'guest'), ...o });
}

function piece(owner, kind, inner, thing, { state = '', ...o } = {}) {
  const p = playerInfo(owner);
  const states = { '': '', lit: 'ib-lit', ghost: 'ib-ghost', chosen: 'ib-chosen' };
  const extra = states[state] ?? bad('piece state', state);
  const block = `<span class="ib-blk">${p.shape ? shapeSvg(p, '') : ''}</span>`;
  return wrap(`ib-pc ${kind} ${p.cls} ${extra}`, inner(p) + block, { label: whose(p, thing), ...o });
}
/** A bare plinth. owner 'count' draws the Count's grey one. state: '', 'lit', 'ghost', 'chosen'. */
export const plinth = (owner, o) => piece(owner, 'ib-bare', (p) => picture(p.id === 'count' ? 'favour' : 'plinth', { cls: 'ib-tl' }), 'plinth', o);
/** A statue: the player's animal on a narrower block. */
export function statue(owner, o) {
  if (playerInfo(owner).id === 'count') bad('statue for', 'the Count');
  return piece(owner, 'ib-st', (p) => picture(p.id, { cls: 'ib-an' }), 'statue', o);
}

/* ---------- places ---------- */

/** An empty plinth space; the number is its view. state: '', 'lit' (can choose), 'chosen'. A button. */
export function space(value, { state = '', ...o } = {}) {
  const extra = state ? { lit: 'ib-lit', chosen: 'ib-chosen' }[state] ?? bad('space state', state) : '';
  return wrap(`ib-space ${extra}`, value, { tag: 'button', label: `Empty plinth space, ${value}`, ...o });
}

export const emptyFeature = (o = {}) => wrap('ib-fs', picture('feature-fountain'), { label: 'Empty feature space', ...o });

/**
 * A feature tile. `tile` is a name or id, or the engine's tile ({ name, effect, amount }),
 * or a data row ({ name, effectCode, effectAmount }). `owner`: a player, 'count', or
 * leave it out for a tile on offer. `button: true` makes it pressable.
 */
export function featureTile(tile, { owner, lit = false, button = false, ...o } = {}) {
  const t = typeof tile === 'string' ? { id: tile } : tile;
  const art = ART.feature(t.name ?? t.id);
  const name = artEntry(art)?.label ?? t.name ?? t.id;
  const effect = t.effect ?? t.effectCode;
  const paid = effect ? reward(effect, t.amount ?? t.effectAmount, { label: '' }) : '';
  const p = owner === undefined ? null : playerInfo(owner);
  const mark = !p ? '' : p.id === 'count'
    ? `<span class="ib-ft-count">${picture('favour')}</span>`
    : `<span class="ib-ft-own">${flag(p.id, { label: '' })}</span>`;
  const rewardWords = effect ? reward(effect, t.amount ?? t.effectAmount).match(/aria-label="([^"]*)"/)[1] : '';
  const label = [name, rewardWords, p && (p.id === 'count' ? "the Count's" : `${p.animal}'s`)].filter(Boolean).join(', ');
  return wrap(`ib-ft ${lit ? 'ib-lit' : ''}`, `${mark}${picture(art)}<span class="ib-ft-rw">${paid}</span>`, { tag: button ? 'button' : 'span', label, ...o });
}

/** A landing stage: its number and points, or the pennant of whoever has it. A button. */
export function landingStage(number, value, { owner, lit = false, fresh = false, ...o } = {}) {
  const p = owner === undefined || owner === null ? null : playerInfo(owner);
  const inner = p ? flag(p.id, { label: '' }) : `<span class="ib-stg-n">${number}</span><span class="ib-stg-v">+${value}</span>`;
  const label = `Landing stage ${number}, ${value} ${value === 1 ? 'point' : 'points'}${p ? `, ${p.animal || 'the Count'}'s` : ', empty'}`;
  return wrap(`ib-stg ${p ? 'ib-stg-own' : ''} ${lit ? 'ib-lit' : ''} ${fresh ? 'ib-new' : ''}`, inner, { tag: 'button', label, ...o });
}

/** A boat with a box for each good it needs (3, 4 or 5), `filled` of them holding `name`. */
export function boat(name, size, filled = 0, o = {}) {
  const g = goodName(name);
  const boxes = Array.from({ length: size }, (_, i) => (i < filled ? `<i class="ib-on">${picture(g)}</i>` : '<i></i>')).join('');
  // --ib-n lets the boxes shrink so that five stay inside the hull.
  return wrap('ib-boat', boxes, { label: `Boat: ${filled} of ${size} ${g}`, ...o }, ` style="--ib-n:${size}"`);
}

/* ---------- your workshop board and the Count ---------- */

function cardInfo(card) {
  const id = String(card?.id ?? card).replace(/^AC-/i, '').toLowerCase();
  return CARDS[id] ? { id, ...CARDS[id] } : bad('card', card);
}
const cardPicture = (info) => picture(ART.card(`AC-${info.id.toUpperCase()}`) ?? 'plinth');

/** A card slot: empty, holding a card, or face down (an Audience). Gather needs the side's good. */
export function cardSlot(card = null, { faceDown = false, good: gathered, ...o } = {}) {
  if (faceDown) return wrap('ib-slot ib-slot-down', `${picture('favour')}Audi&shy;ence`, { label: 'Audience: a card face down', ...o });
  if (card == null) return wrap('ib-slot', 'Your card', { label: 'Empty card slot', ...o });
  const info = cardInfo(card);
  const art = info.id === 'gather' ? good(gathered, { label: '' }) : cardPicture(info);
  return wrap('ib-slot ib-slot-used', `${art}${info.name}`, { label: `${info.name} card`, ...o });
}

/** Eight boxes and "4 of 8". `held` lists what is in them, for example ['soil', 'soil', 'ducat']. */
export function storehouse(held, { capacity = 8, ...o } = {}) {
  const boxes = Array.from({ length: Math.max(capacity, held.length) }, (_, i) => `<i>${held[i] != null ? good(held[i], { label: '' }) : ''}</i>`).join('');
  const what = [...GOODS, 'ducat'].map((g) => [g, held.filter((h) => goodName(h) === g).length]).filter(([, n]) => n).map(([g, n]) => `${n} ${g}`);
  return wrap('ib-store', `<span class="ib-store-boxes">${boxes}</span><span>${held.length} of ${capacity}</span>`,
    { label: `Storehouse, ${held.length} of ${capacity}${what.length ? `: ${what.join(', ')}` : ''}`, ...o });
}

/** The tokens on a favour step (3, 6 or 9). `tokens`: the engine's token objects or data rows. */
export function favourToken(step, tokens, o = {}) {
  const row = tokens.map((t) => reward(t.effect ?? t.effectCode, t.amount ?? t.effectAmount)).join('');
  return `<span class="ib-ftok ${o.cls ?? ''}" ${o.attrs ?? ''}>At ${step}<span class="ib-ftok-row">${row}</span></span>`;
}

/** The gold oval: only for "each admirer you have". */
export const admirerBadge = (o = {}) => wrap('ib-adk', picture('guest'), { label: 'Admirer', ...o });

/* ---------- marks for actions ---------- */

/** A card played face down. */
export const audience = (o = {}) => wrap('ib-aud', picture('favour'), { label: 'Audience', ...o });

/** A bare plinth, an arrow, the side's good, "+1". */
export function help(name, { count = 1, ...o } = {}) {
  const g = goodName(name);
  const hide = { label: '' };
  return wrap('ib-help', `${plate('plinth', hide)}\u2192 ${good(g, hide)}+${count}`, { label: `Help from a bare plinth: ${count} ${g}`, ...o });
}

/** A guest and the word "Stop". The place to stop at gets featureTile(..., { lit: true }). */
export const stop = (owner, o = {}) => wrap('ib-stop', `${guest(owner, { label: '' })}Stop`, { label: 'Stop', ...o });

/** A mark for an icon name of the data (icon_1, icon_2). `amount` goes in Influence and points. */
export function icon(name, { amount, ...o } = {}) {
  if (GOODS.includes(name) || name === 'ducat') return good(name, o);
  if (name.startsWith('plant_')) return plate(ART.plant(name.slice(6)), o);
  switch (name) {
    case 'points': return points(amount, o);
    case 'influence': return influence(amount, o);
    case 'favour': return favour(o);
    case 'any_good': return anyGood(o);
    case 'side_good': return anyGood({ label: "The side's good", ...o });
    case 'feature': case 'plinth': case 'statue': case 'peacock': return plate(name, o);
    case 'plinth_or_statue': return plate('plinth', { label: 'Plinth or statue', ...o });
    case 'landing_stage': return plate('landing', o);
    case 'rare_plant': return plate('plant', o);
    case 'garden_tool': return plate('tool-shears', { label: 'Garden tool', ...o });
    case 'boat': return plate('side-harbour', { label: 'Boat', ...o });
    case 'action_card': return plate('plinth', { label: 'Action card', ...o });
    case 'guest': return guest(null, { label: 'Guest', ...o });
    case 'stop': return stop(null, o);
    case 'admirer': return admirerBadge(o);
    case 'audience': return audience(o);
    case 'help': return plate('plinth', { label: 'Help', ...o });
    case 'storehouse': return wrap('ib-marks', '8 boxes', { label: 'Storehouse', ...o });
    case 'plus_3': return wrap('ib-marks', '+3', { label: '+3', ...o });
    case 'times_2': return wrap('ib-marks', '\u00d72', { label: 'twice', ...o });
    default: return bad('icon', name);
  }
}

/* ---------- cards with words ---------- */

/**
 * A card in hand. state: 'ready', 'sel', 'used', 'no'. `job`, `price` and `foot` are
 * markup or text from the caller. `good` is for Gather: one good, or a list of them.
 */
export function actionCard(card, { state = 'ready', job = '', price: cost = '', foot = '', good: gathered, cls = '', attrs = '', label = '' } = {}) {
  const info = cardInfo(card);
  if (!['ready', 'sel', 'used', 'no'].includes(state)) bad('card state', state);
  const side = info.side == null ? null : SIDES[info.side];
  const art = info.id === 'gather'
    ? `<span class="ib-card-goods">${[gathered ?? GOODS].flat().map((g) => good(g)).join('')}</span>`
    : cardPicture(info);
  return `<button type="button" class="ib-card ib-card-${state} ${side?.cls ?? ''} ${cls}" ${label ? `aria-label="${esc(label)}" ` : ''}${state === 'sel' ? 'aria-pressed="true" ' : ''}${attrs}>`
    + `<span class="ib-card-name ib-band">${info.name}</span>${art}`
    + `${job ? `<span class="ib-card-job">${job}</span>` : ''}${cost ? `<span class="ib-card-price">${cost}</span>` : ''}`
    + `<span class="ib-card-foot">${foot}</span></button>`;
}

function choice(cls, head, marks, text, { state = '', foot = '', cls: extra = '', attrs = '' } = {}) {
  const states = { '': '', sel: 'ib-choice-sel', no: 'ib-choice-no' };
  return `<button type="button" class="ib-choice ${cls} ${states[state] ?? bad('choice state', state)} ${extra}" ${attrs}>${head}`
    + `<span class="ib-choice-body"><span class="ib-choice-marks">${marks}</span>${esc(text)}</span>`
    + `${foot ? `<span class="ib-choice-foot">${foot}</span>` : ''}</button>`;
}

const TRIGGERS = { ADD_FEATURE: 'feature', RELEASE_PEACOCK: 'peacock', LAY_OR_RAISE: 'plinth', RAISE: 'statue', BUILD_STAGE: 'landing', USE_TOOL: 'tool-shears', HELP: 'statue', BOAT_SAILS: 'side-harbour' };
const PER = { POINTS_PER_FEATURE: 'feature', POINTS_PER_ADMIRER: null, POINTS_PER_STATUE: 'statue', POINTS_PER_STAGE: 'landing' };
const note = (text) => `<span class="ib-marks">${text}</span>`;

/**
 * An admirer's card: side colour, terrace bars, name, what sets it off, what it pays, text.
 * `admirer` is the engine's object or a data row. state: '', 'sel', 'no'; `foot` is markup.
 */
export function admirerCard(admirer, o = {}) {
  const a = admirer;
  const side = sideInfo(a.side ?? a.deckSide);
  const effect = a.effect ?? a.effectCode;
  const amount = a.amount ?? a.effectAmount;
  const trigger = a.trigger ?? a.triggerCode;
  let marks;
  if (trigger === 'GAME_END') {
    const per = PER[effect] ? plate(PER[effect]) : admirerBadge();
    marks = `${per}${note('=')}${points(amount)}`;
  } else {
    const off = trigger === 'YOUR_STROLL' ? guest(null, { label: 'Your stroll' }) : plate(TRIGGERS[trigger] ?? bad('trigger', trigger), trigger === 'BOAT_SAILS' ? { label: 'Boat' } : {});
    const pays = {
      POINTS: () => points(amount),
      INFLUENCE: () => influence(amount),
      BUY_PLANT: () => plate('plant'),
      DUCATS: () => good('ducat'),
      EXTRA_STOP: () => note('+1 stop'),
      TOOL_TWICE: () => note('\u00d72'),
      STATUES_HELP: () => note('= help'),
    }[effect]?.() ?? bad('effect', effect);
    marks = `${off}${note('\u2192')}${pays}`;
  }
  const head = `<span class="ib-choice-head ib-band">${terrace(a.terrace)}<span>${esc(a.name)}</span></span>`;
  return choice(side.cls, head, marks, a.text ?? a.cardText, o);
}

/** A garden tool's card: what it costs, what it does, its text. `tool`: the engine's object or a data row. */
export function toolCard(tool, o = {}) {
  const pay = tool.pay ?? tool.payType;
  const cost = tool.cost ?? tool.payAmount;
  const effect = tool.effect ?? tool.effectCode;
  const amount = tool.amount ?? tool.effectAmount;
  const paid = pay === 'INFLUENCE' ? influence(cost) : pay === 'GOOD' ? anyGood() : '';
  const got = {
    FAVOUR: () => favour(),
    POINTS: () => points(amount),
    SECOND_CARD_COST: () => note('2nd card') + influence(amount),
    STROLL: () => note(`${amount} side`),
    AUDIENCE_INFLUENCE: () => note('Audience') + influence(amount),
    ANY_GOOD: () => anyGood(),
    GOODS_OFF_BOATS: () => note(`${amount} off ${amount === 1 ? 'a boat' : 'boats'}`),
    BUY_PLANT: () => plate('plant') + note(`\u2212${amount}`),
    INFLUENCE: () => influence(amount),
  }[effect]?.() ?? bad('effect', effect);
  const head = `<span class="ib-choice-head">${esc(tool.name)}</span>`;
  return choice('ib-choice-tool', head, paid ? `${paid}${note('\u2192')}${got}` : got, tool.text ?? tool.cardText, o);
}
