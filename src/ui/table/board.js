// The garden unrolled: the four sides next to each other, each one column.
// Everything here returns markup from a "view": the state to draw, what may be
// pressed, what is chosen and what has just changed.

import { TERRACES, viewOf } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { GOODS, esc } from './story.js';

const hide = { label: '' };

/** data-k, the classes for "may be chosen", "chosen" and "just changed", and a place for the float. */
export function mark(V, key, { base = '', label = '', title = '' } = {}) {
  const lit = V.model.marks.has(key);
  const chosen = V.chosen.has(key);
  const now = V.now.has(key);
  const floats = V.floats.filter((one) => one.key === key);
  const classes = [base, 'tb-t', lit ? 'tb-lit' : '', chosen ? 'tb-chosen' : '', now ? 'tb-now' : '', floats.length ? 'tb-has-float' : ''].filter(Boolean).join(' ');
  const attrs = `data-k="${esc(key)}"${label ? ` aria-label="${esc(label)}"` : ''}${title ? ` title="${esc(title)}"` : ''}${chosen ? ' aria-pressed="true"' : ''}${floats.length ? ` data-float="${esc(floats.map((f) => f.text).join(' '))}"` : ''}`;
  return { cls: classes, attrs, lit, chosen, now };
}

export const button = (V, key, inner, options = {}) => {
  const m = mark(V, key, options);
  return `<button type="button" class="${m.cls}" ${m.attrs}>${inner}</button>`;
};

const priceWords = (price, influence) => [price.map((n, g) => (n ? `${n} ${GOODS[g]}` : '')).filter(Boolean).join(' and '), influence ? `${influence} Influence` : ''].filter(Boolean).join(' and ');

function spaceCost(V, side, terrace) {
  const found = V.model.prices?.[side]?.[terrace];
  return found ? ` Costs ${priceWords(found.price, found.influence)}.` : '';
}

/* ---------- plinth, feature and stage spaces ---------- */

export function plinthCell(V, space) {
  const { state } = V;
  const key = `sp:${space.id}`;
  const owner = state.plinthOwner[space.index];
  const where = `${TERRACES[space.terrace]} Terrace, ${V.config.sides[space.side].name}`;
  const ghost = V.ghosts.get(key);
  if (owner === null && ghost) {
    const piece = ghost.kind === 'statue' ? M.statue(V.colour(ghost.seat), { state: 'ghost', label: 'Your statue would stand here' }) : M.plinth(V.colour(ghost.seat), { state: 'ghost', label: 'Your plinth would stand here' });
    return button(V, key, piece, { base: 'tb-cell tb-ghost-cell', label: `${where}: here, not yet done.${spaceCost(V, space.side, space.terrace)}` });
  }
  if (owner === null) {
    const m = mark(V, key, { base: 'tb-empty' });
    return M.space(space.value, { state: m.chosen ? 'chosen' : m.lit ? 'lit' : '', cls: m.cls, attrs: m.attrs, label: `Empty plinth space, ${space.value}, ${where}.${spaceCost(V, space.side, space.terrace)}` });
  }
  const colour = V.colour(owner);
  const whose = owner === -1 ? "The Count's" : `${V.names[owner]}'s`;
  const stands = state.statue[space.index];
  const piece = ghost ? M.statue(colour, { state: 'ghost', label: '' }) : stands ? M.statue(colour, { label: '' }) : M.plinth(colour, { label: '' });
  const score = V.scores.get(space.id);
  return button(V, key, `${piece}${score ? `<span class="tb-score">${score.uses === 'favour' ? M.plate('favour', hide) : ''}+${score.points}</span>` : ''}`, {
    base: `tb-cell ${ghost ? 'tb-ghost-cell' : ''}`, label: `${whose} ${stands ? 'statue' : 'bare plinth'}, ${where}${score ? `, scores ${score.points}` : ''}`,
  });
}

export function featureCell(V, space) {
  const { state, config } = V;
  const key = `fs:${space.id}`;
  const id = state.featureTile[space.index];
  const where = `${TERRACES[space.terrace]} Terrace, ${config.sides[space.side].name}`;
  const ghost = V.ghosts.get(key);
  if (!id && !ghost) {
    const m = mark(V, key, { base: 'tb-fcell' });
    return `<button type="button" class="${m.cls}" ${m.attrs.includes('aria-label') ? m.attrs : `${m.attrs} aria-label="${esc(`Empty feature space, ${where}`)}"`}>${M.emptyFeature(hide)}</button>`;
  }
  const tile = config.tiles[id ?? ghost.tile];
  const owner = id ? state.featureOwner[space.index] : ghost.seat;
  const m = mark(V, key, { base: `tb-fcell ${ghost ? 'tb-ghost-cell' : ''}` });
  const data = owner === -1 ? { id: tile.id, name: tile.name, effect: tile.effect, amount: tile.printed } : tile;
  return M.featureTile(data, { owner: owner === -1 ? 'count' : V.colour(owner), lit: m.lit, button: true, cls: m.cls, attrs: m.attrs });
}

export function stageCell(V, space) {
  const key = `ls:${space.id}`;
  const ghost = V.ghosts.get(key);
  const owner = ghost ? ghost.seat : V.state.stageOwner[space.index];
  const m = mark(V, key, { base: ghost ? 'tb-ghost-cell' : '' });
  return M.landingStage(space.number, space.points, {
    owner: owner === null ? null : V.colour(owner), lit: m.lit, fresh: m.now, cls: m.cls, attrs: m.attrs,
  });
}

/* ---------- admirers ---------- */

const TRIGGERS = { ADD_FEATURE: 'feature', RELEASE_PEACOCK: 'peacock', LAY_OR_RAISE: 'plinth', RAISE: 'statue', BUILD_STAGE: 'landing', USE_TOOL: 'tool-shears', HELP: 'statue', BOAT_SAILS: 'side-harbour' };
const PER = { POINTS_PER_FEATURE: 'feature', POINTS_PER_STATUE: 'statue', POINTS_PER_STAGE: 'landing' };

/** What sets an admirer off, then what she or he pays. */
export function admirerMarks(admirer) {
  const { trigger, effect, amount } = admirer;
  if (trigger === 'GAME_END') return `${PER[effect] ? M.plate(PER[effect], hide) : M.admirerBadge(hide)}<span class="tb-ar2">=</span>${M.points(amount, hide)}`;
  const off = trigger === 'YOUR_STROLL' ? M.guest(null, hide) : M.plate(TRIGGERS[trigger], hide);
  const pays = {
    POINTS: () => M.points(amount, hide), INFLUENCE: () => M.influence(amount, hide), BUY_PLANT: () => M.plate('plant', hide), DUCATS: () => M.good('ducat', hide),
    EXTRA_STOP: () => '<b class="tb-note">+1</b>', TOOL_TWICE: () => '<b class="tb-note">×2</b>', STATUES_HELP: () => `<b class="tb-note">=</b>${M.plate('plinth', hide)}`,
  }[effect]?.() ?? '';
  return `${off}<span class="tb-ar2">→</span>${pays}`;
}

function admirerRow(V, side, terrace) {
  const id = V.state.admirerUp[side * 3 + terrace];
  if (!id) return `<div class="tb-ar tb-gone">${M.terrace(terrace)}<span>None<span class="tb-lng"> left</span></span></div>`;
  const admirer = V.config.admirers[id];
  const short = admirer.name.replace('The ', '').replace(' Ambassador', ' Amb.');
  return button(V, `adm:${id}`, `${M.terrace(terrace, hide)}<span class="tb-nm">${esc(short)}</span><span class="tb-marks">${admirerMarks(admirer)}</span>`, {
    base: 'tb-ar', label: `${admirer.name}, ${TERRACES[terrace]} Terrace of the ${V.config.sides[side].name}. ${admirer.text}`,
  });
}

/* ---------- your column of the workshop board ---------- */

export const cardTitle = (config, card) => config.jobs[card]?.name ?? 'Build';

/** Which column shows which of a player's tools: emptied columns first, in order. */
export function toolColumns(V, seat) {
  const player = V.state.players[seat];
  const cfg = V.config;
  const per = cfg.peacocksPerColumn;
  const out = [null, null, null, null];
  const open = [0, 1, 2, 3].filter((k) => per - player.peacocks[k] >= cfg.columns[k].tool.afterPeacock);
  const spare = [];
  player.tools.forEach((id) => { const k = open.shift(); if (k === undefined) spare.push(id); else out[k] = id; });
  spare.forEach((id) => { const k = out.indexOf(null); if (k >= 0) out[k] = id; });
  return out;
}

export function toolButton(V, seat, id) {
  const tool = V.config.tools[id];
  const used = /^You have used/.test(V.model.blocked.get(`tool:${id}`) ?? '');
  return button(V, `tool:${id}`, `${esc(tool.name)}`, { base: `tb-tool tb-has ${used ? 'tb-used-tool' : ''}`, label: `Your ${tool.name}. ${tool.text}${used ? ' Used this turn.' : ''}` });
}

function columnBox(V, side) {
  const seat = V.viewer;
  const player = V.state.players[seat];
  const cfg = V.config;
  const column = cfg.columns[side];
  const slot = player.slots[side];
  const own = V.sole;
  const whose = own ? 'you' : V.names[seat];
  const good = cfg.sides[side].gives;
  const card = !slot ? M.cardSlot(null) : !slot.up ? M.cardSlot(slot.card, { faceDown: true }) : M.cardSlot(slot.card, { good });
  const gone = cfg.peacocksPerColumn - player.peacocks[side];
  const boxes = column.always.map((one) => `<span class="tb-bx">${M.reward(one.effect, one.amount)}</span>`);
  column.peacocks.forEach((rewards, i) => {
    const locked = gone <= i;
    boxes.push(`<span class="tb-bx ${locked ? 'tb-lock' : ''}">${locked ? M.picture('peacock', { cls: 'tb-pea', alt: 'peacock' }) : ''}${rewards.map((one) => M.reward(one.effect, one.amount)).join('') || '<span class="ib-sr">nothing</span>'}</span>`);
  });
  const tool = toolColumns(V, seat)[side];
  const spot = tool ? toolButton(V, seat, tool) : `<span class="tb-tool">Tool at ${column.tool.afterPeacock} <span class="tb-lng">${column.tool.afterPeacock === 1 ? 'peacock' : 'peacocks'}</span></span>`;
  const words = slot ? (whose === 'you' ? 'You get when you Rest:' : `${whose} gets at a Rest:`) : 'Pays if a card is here:';
  return `<div class="tb-own tb-p-${V.colour(seat)}">${card}<div class="tb-rest"><span class="tb-wr">${esc(words)}</span><div class="tb-rr">${boxes.join('')}</div>${spot}</div></div>`;
}

const ACT_WORDS = { gather: 'Gather here', lay: 'Lay here', raise: 'Raise here', feature: 'Add here', peacock: 'Admirers', landing: 'Build here' };
const CANT_WORDS = { gather: 'Can’t gather', lay: 'Can’t lay yet', raise: 'Can’t raise yet', feature: 'No feature', peacock: 'No peacock', landing: 'No stage' };

/** The column when a card is chosen: what can be done with it here. */
function actionBox(V, side) {
  const { model } = V;
  const info = model.sides[side];
  const card = model.cardName;
  const slot = V.state.players[V.viewer].slots[side];
  if (slot || (!info.up && !info.down && !model.blocked.has(`act:${side}`) && !model.blocked.has(`aud:${side}`))) return columnBox(V, side);
  const armedHere = V.armed && V.armed.side === side;
  if (armedHere) {
    // What is armed, and the other things this card could still do here.
    const audience = V.armed.job === 'audience';
    const what = audience ? '<b>Audience</b> here.' : `<b>${esc(cardTitle(V.config, card))}</b> goes here.`;
    const mine = info.options.map((key) => model.options.get(key)).filter(Boolean);
    const other = [];
    if (info.down) other.push(button(V, `aud:${side}`, 'Audience', { base: 'ib-btn ib-sm' }));
    if (mine.length === 1 && mine[0].elements.includes(`act:${side}`) && (audience || card === 'gather')) other.push(button(V, `act:${side}`, ACT_WORDS[mine[0].job ?? card], { base: 'ib-btn ib-sm' }));
    return `<div class="tb-own tb-act2 tb-armed"><div class="tb-why">${what} Shut until you Rest.</div><div class="tb-two tb-n${other.length}">${other.join('')}</div></div>`;
  }
  const jobs = card === 'build' ? ['lay', 'raise'] : [card];
  const buttons = jobs.map((job) => {
    const mine = info.options.map((key) => model.options.get(key)).filter((o) => o && (o.job ?? card) === job);
    const label = ACT_WORDS[job];
    if (!mine.length) {
      return `<button type="button" class="ib-btn ib-off tb-t" aria-disabled="true" data-do="why:act:${side}">${CANT_WORDS[job]}</button>`;
    }
    if (mine.length === 1) return button(V, `act:${side}`, label, { base: 'ib-btn ib-act', label: `${label}, ${V.config.sides[side].name}` });
    const action = job === 'peacock' ? `admirers:${side}` : `spaces:${side}`;
    return `<button type="button" class="ib-btn ib-act tb-t" data-do="${action}">${label}<small>${job === 'peacock' ? 'choose one' : 'pick a space'}</small></button>`;
  });
  if (info.down) buttons.push(button(V, `aud:${side}`, `Audience<small>+3 Influence</small>`, { base: 'ib-btn ib-act', label: `Play it face down at the ${V.config.sides[side].name} for an Audience` }));
  else if (model.blocked.has(`aud:${side}`)) buttons.push(`<button type="button" class="ib-btn ib-off" aria-disabled="true" data-do="why:aud:${side}">Audience</button>`);
  let why = '';
  if (V.needSwap.has(side)) why = 'Swap goods or use a tool first';
  else if (!info.up && model.blocked.has(`act:${side}`)) why = model.blocked.get(`act:${side}`);
  return `<div class="tb-own tb-act2"><div class="tb-two tb-n${buttons.length}">${buttons.join('')}</div>${why ? `<button type="button" class="tb-why" data-do="why:act:${side}">${esc(why)}</button>` : ''}</div>`;
}

/* ---------- one side ---------- */

function terraceLabel(V, side, terrace) {
  const { config } = V;
  const cost = V.model.sides?.[side]?.up ? V.model.prices?.[side]?.[terrace] : null;
  const bonus = config.variants.height === 'on' && terrace ? `<b class="tb-bonus">+${terrace}</b>` : '';
  const view = config.variants.look === 'down' ? `<b class="tb-tv" title="View for a statue on this terrace">view ${viewOf(V.state, side, terrace)}</b>` : '';
  let words = TERRACES[terrace];
  if (cost) {
    words = `${cost.price.map((n, g) => (n ? `${M.good(g, hide)}${n > 1 ? `×${n}` : ''}` : '')).join('')}${cost.influence ? `<b class="tb-no">+${M.influence(cost.influence, hide)}</b>` : ''}<span class="ib-sr">${esc(`${TERRACES[terrace]}: costs ${priceWords(cost.price, cost.influence)}`)}</span>`;
  }
  return `<div class="tb-wl"><span>${M.terrace(terrace, hide)} ${words} ${bonus}${view}</span></div>`;
}

const mix = (a, b) => { const out = []; a.forEach((x, i) => { out.push(x); if (b[i]) out.push(b[i]); }); return out.join(''); };

function garden(V, side) {
  const { config } = V;
  const plinths = (t) => config.plinths.filter((s) => s.side === side && s.terrace === t).map((s) => plinthCell(V, s));
  const features = (t) => config.features.filter((s) => s.side === side && s.terrace === t).map((s) => featureCell(V, s));
  const low = V.size === 'phone'
    ? `<div class="tb-row">${mix(plinths(0), features(0))}</div>`
    : `<div class="tb-row">${plinths(0).join('')}</div><div class="tb-row tb-f">${features(0).join('')}</div>`;
  return `<div class="tb-gar" style="background-image:url('${V.scene(side)}')">
<div class="tb-ter tb-u"><div class="tb-row">${mix(plinths(2), features(2))}</div>${terraceLabel(V, side, 2)}</div>
<div class="tb-ter tb-m"><div class="tb-row">${mix(plinths(1), features(1))}</div>${terraceLabel(V, side, 1)}</div>
<div class="tb-ter tb-l">${low}${terraceLabel(V, side, 0)}</div></div>`;
}

/** Guests stand where they will walk next; with "your guest helps" on, on the side walked last. */
function guests(V, side) {
  const { config } = V;
  const back = config.variants.guest === 'on';
  return V.state.players.map((p, seat) => {
    const at = back && p.guest > 0 ? p.guest - 1 : p.guest;
    if (at !== side) return '';
    return M.guest(V.colour(seat), { label: `${V.names[seat]}'s guest`, cls: back && p.guest > 0 ? 'tb-gst-end' : '' });
  }).join('');
}

function promenade(V, side) {
  const inner = `${side === 0 ? '<span class="tb-gate">Gate</span>' : ''}${guests(V, side)}<span class="tb-chev" aria-hidden="true">›››</span>`;
  const tint = `ib-side-${['ora', 'avi', 'yar', 'har'][side]} ib-tint`;
  if (V.model.marks.has(`walk:${side}`) || V.now.has(`walk:${side}`)) return button(V, `walk:${side}`, inner, { base: `tb-prom ${tint}`, label: `Walk to the ${V.config.sides[side].name}` });
  return `<div class="tb-prom ${tint}" data-k="walk:${side}">${inner}</div>`;
}

function lake(V, side) {
  const { config, state } = V;
  const info = config.sides[side];
  const load = state.boats[side];
  const boat = M.boat(info.gives, config.boatSize, Math.min(load, config.boatSize), { label: '' });
  const extra = load > config.boatSize ? ` +${load - config.boatSize}` : '';
  const stages = config.stages.filter((s) => s.side === side).map((s) => stageCell(V, s));
  return `<div class="tb-lake"><div class="tb-lk1">${button(V, `boat:${side}`, boat, { base: 'tb-boat', label: `Boat to ${info.town}: ${load} of ${config.boatSize} ${GOODS[info.gives]}` })}
<div class="tb-town">${info.town}<small>${load} of ${config.boatSize}${extra}</small></div>${M.picture(`town-${info.town.toLowerCase()}`, { cls: 'tb-tn' })}</div>
<div class="tb-lk2">${stages.join('')}</div></div>`;
}

export function sideColumn(V, side) {
  const { config } = V;
  const info = config.sides[side];
  const view = viewOf(V.state, side);
  const was = V.viewWas.get(side);
  const shown = V.viewNext.get(side);
  const band = `ib-side-${['ora', 'avi', 'yar', 'har'][side]} ib-band`;
  const viewMark = shown != null ? M.view(shown, { was: view }) : M.view(view, was != null && was !== view ? { was } : {});
  const hot = V.hot.has(side) ? 'tb-hot' : '';
  return `<section class="tb-side ${V.cur === side ? 'tb-cur' : ''} ${hot}" data-key="side${side}" data-side="${side}" aria-label="${esc(info.name)}">
<div class="tb-sh ${band} ${V.now.has(`side:${side}`) ? 'tb-now' : ''}">${M.sideMark(side, hide)}<h2>${side === 2 && V.size !== 'wide' ? 'Sculptors’ Yard' : esc(info.name)}</h2><span class="tb-t tb-viewbox" data-k="side:${side}">${viewMark}</span></div>
${M.sideStrip(info.gives, info.charges)}
${garden(V, side)}
${promenade(V, side)}
${lake(V, side)}
<div class="tb-adm">${[0, 1, 2].map((t) => admirerRow(V, side, t)).join('')}</div>
${V.model.sides && V.model.card != null ? actionBox(V, side) : columnBox(V, side)}
</section>`;
}

export function board(V) {
  return [0, 1, 2, 3].map((side) => sideColumn(V, side)).join('');
}
