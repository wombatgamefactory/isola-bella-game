// Everything round the four sides: top bar, players, moves, the Count's shared
// goods, your storehouse, hand and pennants, the phone's strips and panels.

import { FETES, VARIANTS, plantPoints, scorePlants, stored, viewOf } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { GOODS, esc, list, shortSide } from './story.js';
import { admirerMarks, button, cardTitle, mark, toolButton, toolColumns } from './board.js';

const hide = { label: '' };
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const FETE_ART = FETES.map((f) => `fete-${f.key}`);
export const plantArt = (config, id) => `plant-${config.plants[config.plantIndex[id]].name.toLowerCase()}`;

/* ---------- top bar ---------- */

export function sundialWords(V) {
  if (V.ctl.phase === 'last') return { text: 'last turns', soon: true };
  const { left } = V.sundial;
  if (V.ctl.phase === 'over') return { text: 'the season is over', soon: false };
  if (left <= 1) return { text: V.sundial.fete === 3 ? 'next Rest: last turns' : 'next Rest brings the fête', soon: true };
  return { text: `in <b>${left}</b> Rests`, soon: false };
}

export function topBar(V) {
  const { fete, done, of } = V.sundial;
  const cal = FETES.map((f, i) => {
    const state = i < fete ? 'done' : i === fete ? 'now' : '';
    const label = i < fete ? 'Done' : i === fete ? `${esc(f.name.replace(' Fête', ''))}<em> Fête</em>` : esc(f.name.replace(' Fête', ''));
    return `<span class="tb-f ${state ? `tb-${state}` : ''}" title="${esc(f.name)}">${M.picture(FETE_ART[i], { alt: f.name })}<span>${label}</span></span>`;
  }).join('');
  const sun = sundialWords(V);
  const pips = of ? Array.from({ length: of }, (_, i) => `<i class="${i < done ? 'tb-on' : ''}"></i>`).join('') : '';
  const changed = VARIANTS.filter((v) => V.state.variants[v.code] !== v.default).length;
  const tag = changed ? `<button type="button" class="tb-rules" data-do="open:rules">${plural(changed, 'playtest rule')}</button>` : '';
  const view = `<span class="ib-seg tb-view" role="group" aria-label="View of the garden"><button type="button" class="${V.walk ? '' : 'ib-on'}" aria-pressed="${!V.walk}" data-do="view:sides">Four sides</button><button type="button" class="${V.walk ? 'ib-on' : ''}" aria-pressed="${V.walk}" data-do="view:walk">Walk round</button></span>`;
  return `<header class="ib-panel tb-top">
<span class="tb-logo ib-head">Isola Bella</span><div class="tb-cal">${cal}</div>
<div class="tb-sun ${sun.soon ? 'tb-soon' : ''} ${V.now.has('sundial') ? 'tb-now' : ''}" data-k="sundial">${M.picture('sundial', { alt: 'Sundial' })}<span class="tb-pips" role="img" aria-label="Sundial ${done} of ${of ?? done}">${pips}</span><span class="tb-sunw">${sun.text}</span></div>
${tag}<span class="tb-sp"></span>${view}
<button type="button" class="ib-btn ib-sm tb-b2 tb-moves" data-do="open:log">Moves</button>
<button type="button" class="ib-btn ib-sm tb-b2" data-do="insight">Insight</button>
<button type="button" class="ib-btn ib-sm tb-b2" data-do="help">How to play</button>
<button type="button" class="ib-btn ib-sm tb-menu" data-do="menu">Menu</button></header>`;
}

/* ---------- players and moves ---------- */

export function playerRow(V, seat) {
  const p = V.state.players[seat];
  const colour = V.colour(seat);
  const cfg = V.config;
  const active = V.turnSeat === seat;
  const cycle = [0, 1, 2, 3].map((k) => `<i class="${p.slots[k] ? 'tb-on' : ''}">${p.slots[k] ? M.sideMark(k, hide) : ''}</i>`).join('');
  const amount = (g, n) => `<span class="${n ? '' : 'tb-z'}">${M.good(g, hide)}${n}<span class="ib-sr">${g}</span></span>`;
  const floats = V.floats.filter((f) => f.key === `player:${seat}`);
  return `<button type="button" class="tb-pl tb-p-${colour} ${active ? 'tb-act' : ''} ${floats.length ? 'tb-has-float' : ''}" data-do="player:${seat}" data-k="player:${seat}"${floats.length ? ` data-float="${esc(floats.map((f) => f.text).join(' '))}"` : ''}>
<span class="tb-r1">${M.shape(colour)}<b>${esc(V.name.who(seat))}</b>${V.state.first === seat ? M.picture('key', { cls: 'tb-key', alt: 'garden key: first player' }) : ''}${active ? '<span class="ib-tag">Turn</span>' : ''}<span class="tb-big">${V.points[seat]} <small>${V.points[seat] === 1 ? 'point' : 'points'}</small></span></span>
<span class="tb-r2"><span title="Influence">${M.influence(null, { label: 'Influence' })}${p.influence}</span><span title="Favour">${M.favour(hide)}<span class="ib-sr">favour </span>${p.favour}</span><span class="tb-cyc" title="Sides used since the last Rest" aria-label="${p.slots.filter(Boolean).length} of 4 sides used" role="img">${cycle}</span><span class="tb-lng tb-held">${p.admirers.length ? `${M.admirerBadge(hide)}${p.admirers.length}<span class="ib-sr">admirers</span>` : ''}</span></span>
<span class="tb-r2">${GOODS.map((g, i) => amount(g, p.goods[i])).join('')}${amount('ducat', p.ducats)}</span></button>`;
}

export function players(V) {
  return `<section class="ib-panel tb-players" aria-label="Players"><h2 class="ib-panel-head">Players</h2>${V.state.players.map((_, seat) => playerRow(V, seat)).join('')}</section>`;
}

export function movesList(V, n) {
  const history = V.history;
  const items = history.slice(-n).reverse().map((h) => {
    const colour = h.seat != null && h.seat >= 0 ? V.colour(h.seat) : null;
    return `<p>${colour ? M.shape(colour, hide) : '<span class="tb-dot"></span>'}<span>${esc(V.name.say(h.text))}</span></p>`;
  }).join('');
  return items || '<p><span class="tb-dot"></span><span>Nothing yet.</span></p>';
}

export function logPanel(V) {
  return `<section class="ib-panel tb-log" aria-label="What happened"><h2 class="ib-panel-head">What happened <button type="button" class="tb-link" data-do="open:log">All moves ›</button></h2><div class="tb-loglines">${movesList(V, 12)}</div></section>`;
}

/* ---------- the Count's shared goods ---------- */

export function nursery(V) {
  const { state, config } = V;
  const slots = state.nursery.map((id, i) => {
    const price = config.nurseryPrices[i];
    if (!id) return `<span class="tb-pt tb-none" data-k="nur:${i}">None</span>`;
    const name = config.plants[config.plantIndex[id]].name;
    return button(V, `nur:${i}`, `${M.picture(plantArt(config, id), { alt: name })}${M.influence(price, { label: `costs ${price} Influence` })}`, { base: 'tb-pt', label: `${name}, ${price} Influence` });
  }).join('');
  const table = config.setPoints.slice(1);
  return `<section class="ib-panel tb-nur tb-tabbed" data-tab="nursery"><h2 class="ib-panel-head">Nursery <small>${V.plantsLeft} plants to come</small></h2><div class="tb-in ${V.now.has('nursery') ? 'tb-now' : ''}">${slots}</div>
<div class="tb-setl"><span>Set of</span>${table.map((_, i) => `<span>${i + 1}</span>`).join('')}<b>Points</b>${table.map((n) => `<b>${n}</b>`).join('')}</div>
<p class="tb-setnote">A set is all different or all the same.</p></section>`;
}

export function features(V) {
  const { state, config } = V;
  const rows = [2, 1, 0].map((t) => {
    const tiles = state.display[t].map((id, i) => {
      if (!id) return `<span class="ib-fs tb-gap" title="Gap">${M.picture('feature-fountain', hide)}</span>`;
      const key = `tile:${t}:${id}`;
      const m = mark(V, key, { base: V.tile === id ? 'tb-chosen' : '' });
      return M.featureTile(config.tiles[id], { button: true, lit: m.lit, cls: m.cls, attrs: `${m.attrs} data-key="${key}:${i}"` });
    }).join('');
    return `<div class="tb-fr"><span>${M.terrace(t, hide)}${['Lower', 'Middle', 'Upper'][t]}</span>${tiles}</div>`;
  }).join('');
  return `<section class="ib-panel tb-feat tb-tabbed" data-tab="features"><h2 class="ib-panel-head">Garden features</h2>${rows}</section>`;
}

const TOOL_SHORT = {
  FAVOUR: () => M.favour(hide), POINTS: (t) => M.points(t.amount, hide), SECOND_CARD_COST: (t) => `2nd card ${M.influence(t.amount, hide)}`,
  STROLL: (t) => `${t.amount} side`, AUDIENCE_INFLUENCE: (t) => `Audience ${M.influence(t.amount, hide)}`, ANY_GOOD: () => M.anyGood(hide),
  GOODS_OFF_BOATS: (t) => `${t.amount} off boats`, BUY_PLANT: (t) => `${M.plate('plant', hide)}−${t.amount}`, INFLUENCE: (t) => M.influence(t.amount, hide),
};
export function toolShort(tool) {
  const paid = tool.pay === 'INFLUENCE' ? M.influence(tool.cost, hide) : tool.pay === 'GOOD' ? M.anyGood(hide) : '';
  return `${paid}${paid ? '<span aria-hidden="true">→</span>' : ''}${TOOL_SHORT[tool.effect]?.(tool) ?? ''}`;
}

export function toolsShop(V) {
  const { state, config } = V;
  const tools = state.toolsUp.map((id) => {
    const tool = config.tools[id];
    return button(V, `shop:${id}`, `<b>${esc(tool.name)}</b><span class="tb-ef">${toolShort(tool)}</span>`, { base: 'tb-tl1', label: `${tool.name}, a garden tool. ${tool.text}` });
  }).join('') || '<p class="tb-setnote">No garden tool is left.</p>';
  return `<section class="ib-panel tb-tls tb-tabbed" data-tab="tools"><h2 class="ib-panel-head">Garden tools <small>for 2 peacocks</small></h2><div class="tb-in">${tools}</div></section>`;
}

export function favourPanel(V) {
  const { state, config } = V;
  const max = config.setup.favourMax;
  const track = Array.from({ length: max + 1 }, (_, n) => {
    const who = state.players.map((p, seat) => (p.favour === n ? M.shape(V.colour(seat), { label: V.names[seat] }) : '')).join('');
    return `<div class="${config.favourSteps.includes(n) ? 'tb-st' : ''}"><b>${n}</b><span class="tb-ms">${who}</span></div>`;
  }).join('');
  const steps = state.tokens.map((ids, i) => {
    const kinds = [...new Set(ids)];
    const chips = kinds.map((id) => button(V, `tok:${id}`, M.reward(config.tokens[id].effect, config.tokens[id].amount), { base: 'tb-tokchip', label: `${config.tokens[id].name}. ${config.tokens[id].text} ${ids.filter((x) => x === id).length} left.` })).join('');
    return `<div>At ${config.favourSteps[i]}<span class="tb-rowx">${chips || '<small>none left</small>'}</span></div>`;
  }).join('');
  return `<section class="ib-panel tb-fav tb-tabbed" data-tab="favour"><h2 class="ib-panel-head">The Count’s favour</h2><div class="tb-track" style="--n:${max + 1}">${track}</div><div class="tb-tk">${steps}</div></section>`;
}

export function rightColumn(V) {
  const tabs = [['nursery', `Nursery ${V.state.nursery.filter(Boolean).length}`], ['features', `Features ${V.state.display.flat().filter(Boolean).length}`], ['tools', `Tools ${V.state.toolsUp.length}`], ['favour', 'Favour']];
  return `<div class="tb-tabs" role="tablist">${tabs.map(([key, label]) => `<button type="button" role="tab" class="${V.tab === key ? 'tb-on' : ''} ${V.tabDots.has(key) ? 'tb-dotted' : ''}" aria-selected="${V.tab === key}" data-do="tab:${key}">${label}</button>`).join('')}</div>
<div class="tb-market" data-open="${V.tab}">${nursery(V)}${features(V)}${toolsShop(V)}${favourPanel(V)}</div>`;
}

/* ---------- your storehouse, hand, holdings and pennants ---------- */

function held(p) {
  return [...p.goods.flatMap((n, g) => Array(n).fill(GOODS[g])), ...Array(p.ducats).fill('ducat')];
}

export function storehouse(V) {
  const p = V.state.players[V.viewer];
  const size = V.config.setup.storehouseSize;
  const goods = held(p);
  const boxes = Array.from({ length: Math.max(size, goods.length) }, (_, i) => {
    const g = goods[i];
    if (!g) return '<i></i>';
    const over = i >= size ? 'tb-overfull' : '';
    const key = `store:${g === 'ducat' ? 'ducat' : GOODS.indexOf(g)}`;
    const m = mark(V, key, { base: `tb-box ${over}` });
    return `<button type="button" class="${m.cls}" ${m.attrs} data-key="store${i}" aria-label="${g} in your storehouse">${M.good(g, hide)}</button>`;
  }).join('');
  const max = V.config.setup.influenceMax;
  const track = Array.from({ length: max }, (_, i) => `<i class="${i < p.influence ? 'tb-on' : ''} ${i % 5 === 4 ? 'tb-five' : ''}"></i>`).join('');
  const swap = mark(V, 'swap', { base: 'ib-btn ib-sm tb-swap' });
  const can = V.model.marks.has('swap');
  const title = V.sole ? 'Your storehouse' : `${V.names[V.viewer]}’s store`;
  return `<section class="ib-panel tb-store" aria-label="${esc(title)}"><h2 class="ib-panel-head">${esc(title)} <small>${stored(p)} of ${size}</small></h2><div class="tb-sl" style="--n:${Math.max(size, goods.length)}">${boxes}</div>
<div class="tb-ib">${M.influence(p.influence)}<span class="tb-w"><b>Influence</b></span><span class="tb-tk2" style="--n:${max}">${track}</span></div>
<div class="tb-btm"><button type="button" class="${swap.cls} ${can ? '' : 'ib-off'}" ${swap.attrs}${can ? '' : ' aria-disabled="true"'}>Swap any 3 for ${M.good('ducat', { label: 'a ducat' })}</button></div></section>`;
}

export function hand(V) {
  const { config } = V;
  const jobGood = (job) => (config.jobs[job]?.good != null ? M.good(config.jobs[job].good, hide) : '');
  const p = V.state.players[V.viewer];
  const cards = V.hand.map((one) => {
    const { card } = one;
    const job = {
      gather: 'Take 3 of the side’s good', lay: `Lay a plinth. ${p.plinths} left`, raise: `Raise a statue. ${p.statues} left`,
      build: 'Lay or raise', feature: 'Add a feature', peacock: 'Peacock out, admirer in', landing: 'Build a landing stage',
    }[card];
    let price = 'No price';
    if (card !== 'gather') {
      const goods = card === 'build' ? [...new Set([config.jobs.lay.good, config.jobs.raise.good])].map((g) => M.good(g, hide)).join('/') : jobGood(card);
      price = `side + ${goods}×1–3`;
    }
    let state = 'ready';
    let foot = '';
    let words = job;
    if (!one.inHand) {
      state = 'used';
      foot = one.side != null ? `<span class="tb-w">At </span>${shortSide(one.side)}` : 'Played';
    } else if (V.model.card === one.index) {
      state = 'sel';
      foot = 'Chosen';
    } else if (one.up) {
      if (!one.up.length) {
        state = 'no';
        foot = one.down.length ? 'Audience<span class="tb-w"> only</span>' : 'No side open';
      } else if (one.swap) {
        state = 'no';
        foot = 'Swap first';
      } else {
        foot = one.up.length === 4 ? 'Any side' : `<span class="tb-w tb-to">To</span>${one.up.map((k) => M.sideMark(k, hide)).join('')}`;
        words = `${job}. Possible at ${list(one.up.map((k) => shortSide(k)))}`;
      }
    }
    const lit = V.model.name === 'turn' && V.model.human && one.inHand;
    const label = `${cardTitle(config, card)} card. ${one.inHand ? words : `Used at the ${shortSide(one.side ?? 0)}`}`;
    return M.actionCard(card, {
      state, job, price, foot, label,
      good: card === 'gather' ? [0, 1, 2, 3] : undefined,
      cls: `tb-card tb-t ${lit ? 'tb-can' : ''}`,
      attrs: `data-k="card:${one.index}" data-do="card:${one.index}" data-key="card${one.index}"`,
    });
  }).join('');
  return cards;
}

export function holdings(V) {
  const p = V.state.players[V.viewer];
  const cfg = V.config;
  const n = p.plants.reduce((a, b) => a + b, 0);
  const pics = p.plants.flatMap((count, i) => Array(count).fill(cfg.plants[i].name.toLowerCase())).slice(0, 5).map((name) => M.picture(`plant-${name}`, { alt: name })).join('');
  const adm = p.admirers.slice(0, 3).map((id) => `<span class="tb-marks">${admirerMarks(cfg.admirers[id])}</span>`).join('') + (p.admirers.length > 3 ? `+${p.admirers.length - 3}` : '');
  return `<div class="tb-have"><button type="button" class="ib-panel" data-do="open:holdings"><b>${plural(n, 'plant')}</b> <span class="tb-lng">worth ${plantPoints(p.plants, cfg.setPoints)}</span><span class="tb-im">${pics}</span></button>
<button type="button" class="ib-panel" data-do="open:holdings"><b>${plural(p.admirers.length, 'admirer')}</b>${p.tools.length ? `<span class="tb-lng">, ${plural(p.tools.length, 'tool')}</span>` : ''}<span class="tb-im">${adm}</span></button></div>`;
}

export function pennantGrid(V, seat, { rewards = true, interactive = true } = {}) {
  const p = V.state.players[seat];
  const lines = V.config.lines;
  const words = (line) => lines[line].rewards.map((r) => M.reward(r.effect, r.amount)).join('');
  const cell = (i) => {
    const inner = p.pennants[i] ? M.flag(V.colour(seat), hide) : '';
    const cls = p.pennants[i] ? '' : 'tb-e';
    const label = `Pennant space, row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}${p.pennants[i] ? '' : ', taken'}`;
    return interactive ? button(V, `pen:${i}`, inner, { base: `tb-pcell ${cls}`, label }) : `<span class="tb-pcell ${cls}" role="img" aria-label="${label}">${inner}</span>`;
  };
  const row = (r) => `${cell(r * 3)}${cell(r * 3 + 1)}${cell(r * 3 + 2)}${rewards ? `<span class="tb-rwd">→ ${words(`row${r}`)}</span>` : ''}`;
  return `<div class="tb-pg ${rewards ? 'tb-rewards' : ''}">${row(0)}${row(1)}${row(2)}${rewards ? `<span class="tb-cc">${words('col0')}</span><span class="tb-cc">${words('col1')}</span><span class="tb-cc">${words('col2')}</span><span class="tb-cc">Empty a line</span>` : ''}</div>`;
}

export function pennants(V) {
  const p = V.state.players[V.viewer];
  return `<section class="ib-panel tb-pen" aria-label="Pennants"><h2 class="ib-panel-head"><button type="button" class="tb-link" data-do="open:pennants">Pennants</button> <small>${p.pennants.filter(Boolean).length}<span class="tb-lng"> left</span></small></h2>${pennantGrid(V, V.viewer, { rewards: V.size === 'wide' })}</section>`;
}

export function foot(V) {
  return `${storehouse(V)}<section class="tb-hand" aria-label="Your cards">${hand(V)}${holdings(V)}</section>${pennants(V)}`;
}

/* ---------- phone strips ---------- */

export function playerStrip(V) {
  return V.state.players.map((_, seat) => `<button type="button" class="tb-p-${V.colour(seat)} ${V.turnSeat === seat ? 'tb-on' : ''}" data-do="player:${seat}" data-k="player:${seat}">${M.shape(V.colour(seat), hide)}<span>${esc(V.name.who(seat))}</span><b>${V.points[seat]}</b><span class="ib-sr">points</span></button>`).join('');
}

export function sideTabs(V) {
  return [0, 1, 2, 3].map((side) => {
    const view = V.viewNext.get(side) ?? viewOf(V.state, side);
    const elsewhere = side !== V.cur && V.litSides.has(side);
    return `<button type="button" role="tab" aria-selected="${side === V.cur}" class="${side === V.cur ? 'tb-on' : ''} ${elsewhere ? 'tb-lit' : ''} ${V.now.has(`side:${side}`) ? 'tb-now' : ''}" data-do="side:${side}">${M.sideMark(side, hide)}<b>${view}</b><span>${shortSide(side)}</span></button>`;
  }).join('');
}

export function phoneNav(V) {
  const items = [['garden', 'Garden', 'view:sides'], ['walk', 'Walk round', 'view:walk'], ['rivals', 'Rivals', 'open:rivals'], ['market', 'Nursery, features', 'open:market'], ['board', 'My board', 'open:board']];
  const on = V.sheet === 'rivals' || V.sheet === 'market' || V.sheet === 'board' ? V.sheet : V.walk ? 'walk' : 'garden';
  return items.map(([key, label, act]) => `<button type="button" class="${on === key ? 'tb-on' : ''} ${V.navDots.has(key) ? 'tb-dotted' : ''}" data-do="${act}">${label}</button>`).join('');
}

/* ---------- panels opened on demand ---------- */

export function boardOf(V, seat) {
  const p = V.state.players[seat];
  const cfg = V.config;
  const own = seat === V.viewer;
  const plants = p.plants.map((n, i) => (n ? `<span class="tb-chip">${M.picture(`plant-${cfg.plants[i].name.toLowerCase()}`, hide)}${n} ${esc(cfg.plants[i].name)}</span>` : '')).join('') || 'None yet.';
  const scored = scorePlants(p.plants, cfg.setPoints);
  const admirers = p.admirers.map((id) => M.admirerCard(cfg.admirers[id], { attrs: 'tabindex="0"' })).join('') || '<p>None yet.</p>';
  const tools = p.tools.map((id) => M.toolCard(cfg.tools[id])).join('') || '<p>None yet.</p>';
  const column = toolColumns(V, seat);
  const cards = [0, 1, 2, 3].map((k) => `<span class="tb-chip">${M.sideMark(k, hide)}${shortSide(k)}: ${p.slots[k] ? (p.slots[k].up ? esc(cardTitle(cfg, p.slots[k].card)) : 'Audience') : 'free'}, ${plural(p.peacocks[k], 'peacock')}${column[k] ? `, ${esc(cfg.tools[column[k]].name)}` : ''}</span>`).join('');
  const toolButtons = own ? p.tools.map((id) => toolButton(V, seat, id)).join('') : '';
  return `<div class="tb-boardof tb-p-${V.colour(seat)}">
<h3 class="ib-head">${M.shape(V.colour(seat), hide)} ${esc(V.name.who(seat))}: ${plural(V.points[seat], 'point')}</h3>
<p>${p.plinths} plinths and ${p.statues} statues left to build. Favour ${p.favour}, Influence ${p.influence}. Goods: ${held(p).length ? held(p).map((g) => M.good(g)).join('') : 'none'}</p>
<p class="tb-chips">${cards}</p>${toolButtons ? `<p class="tb-chips">${toolButtons}</p>` : ''}
<h4 class="ib-head">Rare plants: ${scored.points} points at the end</h4><p class="tb-chips">${plants}</p>
<h4 class="ib-head">Admirers</h4><div class="tb-cards">${admirers}</div>
<h4 class="ib-head">Garden tools</h4><div class="tb-cards">${tools}</div>
<h4 class="ib-head">Pennants</h4>${pennantGrid(V, seat, { interactive: false })}</div>`;
}

export function rulesList(V) {
  return VARIANTS.filter((v) => V.state.variants[v.code] !== v.default).map((v) => {
    const value = v.values.find((one) => one.value === V.state.variants[v.code]);
    return `<p><b>${esc(v.label)}: ${esc(value.label)}.</b> ${esc(value.text ?? v.text)} ${esc(v.details)}</p>`;
  }).join('');
}

export function sheet(V) {
  const kind = V.sheet;
  if (!kind) return '';
  let title = '';
  let body = '';
  if (kind === 'log') { title = 'All moves'; body = `<div class="tb-loglines">${movesList(V, 400)}</div>`; }
  else if (kind === 'since') { title = 'Since your last turn'; body = `<ol class="tb-steps">${V.since.map((line, i) => `<li><span class="tb-no">${i + 1}</span><span>${line.seat != null && line.seat >= 0 ? M.shape(V.colour(line.seat), hide) : ''} ${esc(line.text)}</span>${line.gain ? `<span class="tb-d">${esc(line.gain)}</span>` : ''}</li>`).join('')}</ol>`; }
  else if (kind === 'rules') { title = 'Playtest rules in this game'; body = rulesList(V); }
  else if (kind === 'holdings') { title = V.sole ? 'Your board' : `${V.names[V.viewer]}’s board`; body = boardOf(V, V.viewer); }
  else if (kind === 'pennants') { title = 'Pennants and their lines'; body = `${pennantGrid(V, V.viewer, { interactive: false })}<p>Taking the last pennant of a row or column empties the line and pays its reward.</p>`; }
  else if (kind === 'board') { title = 'My board'; body = boardOf(V, V.viewer); }
  else if (kind === 'rivals') { title = 'Rivals'; body = V.state.players.map((_, seat) => (seat === V.viewer ? '' : boardOf(V, seat))).join(''); }
  else if (kind === 'market') { title = 'Nursery, features, tools and favour'; body = `<div class="tb-market tb-all">${nursery(V)}${features(V)}${toolsShop(V)}${favourPanel(V)}</div>`; }
  else if (kind.startsWith('player:')) { const seat = Number(kind.slice(7)); title = `${V.name.who(seat)}`; body = boardOf(V, seat); }
  return `<div class="ib-panel tb-sheet tb-sheet-${kind.split(':')[0]}" role="dialog" aria-modal="false" aria-label="${esc(title)}" data-key="sheet-${esc(kind)}"><div class="tb-sheet-head"><h2 class="ib-head">${esc(title)}</h2><button type="button" class="ib-btn ib-sm" data-do="close">Close</button></div><div class="tb-sheet-body">${body}</div></div>`;
}
