// The tabs, as markup. Everything here is made from the model of data.js.

import * as M from '../shared/marks.js';
import { FETES, SIDES, VARIANTS } from '../../engine/index.js';
import {
  CARD_KINDS, boatRows, cardCounts, feteRows, pointSeries, pointsAt, restRows, sourceRows, terraceViews, usage, viewSeries,
} from './data.js';

export const TABS = [
  { id: 'points', label: 'Points' },
  { id: 'fete', label: 'Next fête' },
  { id: 'view', label: 'The view' },
  { id: 'boats', label: 'Boats' },
  { id: 'cards', label: 'Cards' },
  { id: 'built', label: 'Built and used' },
  { id: 'rules', label: 'Rules' },
];

export const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NO_TURN = 'The charts start when the first turn ends.';
const sum = (list) => list.reduce((a, b) => a + b, 0);
const n = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
const dash = (value) => (value ? value : '–');
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

const shape = (model, seat, label = '') => M.shape(model.seats[seat].colour, { label });
const who = (model, seat) => `<span class="ins-who">${shape(model, seat)}<span>${esc(model.seats[seat].name)}</span></span>`;
/** A player as a column heading: the shape, and the name under it. */
const headCell = (model, seat) => `<th scope="col" class="ins-pl">${shape(model, seat)}<span class="ins-plname">${esc(model.seats[seat].name)}</span></th>`;
/** The narrow form: the shape alone, named for a screen reader. */
const markCell = (model, seat) => `<th scope="col" class="ins-num">${shape(model, seat, model.seats[seat].name)}</th>`;
const sideHead = (side) => `<th scope="col" class="ins-num">${M.sideMark(side)}</th>`;

const panel = (title, sub, body, cls = '') => `<section class="ins-box ${cls}"><h3 class="ins-h">${title}</h3>${sub ? `<p class="ins-sub">${sub}</p>` : ''}${body}</section>`;
const table = (head, body, cls = '') => `<div class="ins-scroll"><table class="ins-table ${cls}"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
const say = (text) => (text ? `<p class="ins-say">${text}</p>` : '');

const bar = (value, max) => (value ? `<i class="ins-bar" style="width:${Math.max(2, Math.round((value / max) * 100) * 0.38)}px" aria-hidden="true"></i>${value}` : '–');
const heat = (value, max) => `<td class="ins-num ins-heat ins-g${value ? Math.min(5, 1 + Math.ceil((value / max) * 4)) : 1}">${dash(value)}</td>`;

/* ---------- step charts ---------- */

/**
 * A line that holds its value until it changes. values[0] is the start, values[i]
 * the value after the i-th turn. `marks` are the positions of the fêtes.
 */
export function stepChart({ values, labels, max, ticks, marks = [], name }) {
  const last = Math.max(1, values.length - 1);
  const path = values.map((v, i) => (i ? `H${i}V${max - v}` : `M0 ${max - v}`)).join('') + (values.length === 1 ? `H${last}` : '');
  const grid = ticks.map((t) => `<line class="ins-grid" x1="0" x2="${last}" y1="${max - t}" y2="${max - t}"/>`).join('');
  const fetes = marks.map((at) => `<line class="ins-fete" x1="${at}" x2="${at}" y1="0" y2="${max}"/>`).join('');
  const now = values.at(-1);
  return `<div class="ins-chart" data-values="${values.join(' ')}" data-labels="${labels.join('|')}">
<div class="ins-y" aria-hidden="true">${ticks.map((t) => `<span style="bottom:${(t / max) * 100}%">${t}</span>`).join('')}</div>
<div class="ins-plot" role="img" aria-label="${esc(name)}: from ${values[0]} to ${now}">
<svg viewBox="0 0 ${last} ${max}" preserveAspectRatio="none" aria-hidden="true">${grid}${fetes}<path class="ins-line" d="${path}"/></svg>
<i class="ins-cross" hidden></i><i class="ins-dot" style="left:100%;bottom:${(now / max) * 100}%"></i></div>
<div class="ins-x" aria-hidden="true"><span>Start</span><span class="ins-read"></span><span>${esc(labels.at(-1))}</span></div></div>`;
}

const turnLabels = (model, extra = false) => ['the start', ...model.info.turns.map((t) => `turn ${t.turn}`), ...(extra ? ['final scoring'] : [])];

/* ---------- Points ---------- */

function pointsWhen(model, k) {
  if (k === null) return model.over ? 'At the end, final scoring included.' : 'As things stand.';
  if (k === 0) return 'At the start.';
  const turn = model.info.turns[k - 1];
  return `After turn ${turn.turn} (${esc(model.seats[turn.seat].name)}).`;
}

/** The part of the Points tab that the slider redraws. */
export function pointsTable(model, k) {
  const at = pointsAt(model, k);
  const { rows, none } = sourceRows(at);
  const max = Math.max(1, ...rows.flatMap((row) => row.values));
  const head = `<tr><th scope="col">Points from</th>${at.map((_, seat) => headCell(model, seat)).join('')}</tr>`;
  const body = rows.map((row) => `<tr><th scope="row">${row.label}</th>${row.values.map((v) => `<td>${bar(v, max)}</td>`).join('')}</tr>`).join('')
    + `<tr class="ins-total"><th scope="row">Total</th>${at.map((p) => `<td data-total>${p.points}</td>`).join('')}</tr>`;
  const biggest = at.map((p, seat) => {
    const top = rows.reduce((best, row) => (!best || row.values[seat] > best.values[seat] ? row : best), null);
    return top && top.values[seat] ? `${esc(model.seats[seat].name)}: ${top.label.toLowerCase()} (${Math.round((top.values[seat] / p.points) * 100)}%)` : null;
  }).filter(Boolean);
  return `<p class="ins-sub">${pointsWhen(model, k)} One bar scale for everybody.</p>${table(head, body, 'ins-points')}${
    say(biggest.length ? `<b>Biggest source${k === null && model.over ? '' : ' so far'}</b> ${biggest.join('; ')}.` : '')}${
    say(none.length && rows.length ? `<b>Nobody has scored from</b> ${list(none.map((label) => label.toLowerCase()))}.` : '')}`;
}

export function pointsTab(model, ui) {
  const max = model.info.turns.length;
  const value = ui.at === null || ui.at > max ? max + 1 : ui.at;
  const slider = max ? `<div class="ins-slide"><label for="ins-turn">Go back</label>
<input id="ins-turn" type="range" min="0" max="${max + 1}" step="1" value="${value}" data-k="turn" aria-valuetext="${esc(value > max ? 'Now' : turnLabels(model)[value])}">
<button type="button" class="ib-btn ib-sm" data-act="now" data-k="now">${model.over ? 'End' : 'Now'}</button></div>` : '';
  const series = pointSeries(model);
  const top = Math.max(10, Math.ceil(Math.max(...series.flat()) / 10) * 10);
  const marks = viewSeries(model).fetes.map((f) => f.at);
  const charts = series.map((values, seat) => `<figure class="ins-fig"><figcaption>${who(model, seat)}<b>${values.at(-1)}</b></figcaption>${
    stepChart({ values, labels: turnLabels(model, model.over), max: top, ticks: [0, top / 2, top], marks, name: `Points of ${model.seats[seat].name}` })}</figure>`).join('');
  return panel('Where the points came from', '', `${slider}<div data-part="points">${pointsTable(model, value > max ? null : value)}</div>`, 'ins-wide')
    + panel('Points after each turn', 'One scale for everybody. Dashed lines are fêtes. Point at a line for any turn.', max ? `<div class="ins-figs">${charts}</div>` : say(NO_TURN), 'ins-wide');
}

/* ---------- Fêtes ---------- */

function forecastPanel(model) {
  const { forecast, sundial } = model.info;
  if (!forecast) return '';
  const name = FETES[forecast.fete].name;
  const once = model.config.variants.fete === 'once';
  const bonus = forecast.statues.some((s) => s.height);
  const when = model.phase === 'last' ? 'These are the last turns: the Lemon Fête comes next.' : `${n(sundial.left, 'Rest')} to go (rules 12.4 and 13.1).`;
  const head = `<tr><th scope="col">Statue</th><th scope="col">Side</th><th scope="col" class="ins-num">View</th>${once ? '' : '<th scope="col" class="ins-num">Favour</th>'}${bonus ? '<th scope="col" class="ins-num">Height</th>' : ''}<th scope="col" class="ins-num">Scores</th></tr>`;
  const body = forecast.statues.map((s) => `<tr><th scope="row">${who(model, s.seat)}</th><td>${SIDES[s.side].name.replace("Sculptors' ", '')}, ${['Lower', 'Middle', 'Upper'][s.terrace]}</td><td class="ins-num">${s.view}</td>${
    once ? '' : `<td class="ins-num">${s.favour}</td>`}${bonus ? `<td class="ins-num">+${s.height}</td>` : ''}<td class="ins-num ins-scores"><b>${s.points}</b> ${s.uses}</td></tr>`).join('');
  const favoured = forecast.statues.filter((s) => s.uses === 'favour').length;
  const totals = table(
    `<tr><th scope="col"></th>${model.seats.map((_, seat) => headCell(model, seat)).join('')}</tr>`,
    `${once ? `<tr><th scope="row">Favour, once</th>${forecast.favour.map((v) => `<td class="ins-num">${v}</td>`).join('')}</tr>` : ''}<tr class="ins-total"><th scope="row">The fête pays</th>${forecast.totals.map((v) => `<td class="ins-num" data-forecast>${v}</td>`).join('')}</tr>`,
  );
  const sentence = !forecast.statues.length ? 'No statue stands yet.' : once ? 'Statues score the view only. Each player then scores their favour once (rule 11.14 changed).'
    : favoured ? `<b>${favoured} of ${n(forecast.statues.length, 'statue')}</b> would score favour, not the view (rule 13.3).`
      : 'No statue would score its favour: every view is at least as high (rule 13.3).';
  return panel('If the fête were now', `${name}. ${when}`, `${forecast.statues.length ? table(head, body) : ''}${say(sentence)}${totals}`);
}

function historyPanel(model) {
  const rows = feteRows(model);
  if (!rows.length) return panel('View or favour at each fête', 'No fête has been held yet.', '');
  const once = rows.some((r) => r.oncePoints);
  const cell = (count, points) => `<td class="ins-num">${count ? `<b>${points}</b> from ${count}` : '–'}</td>`;
  const head = `<tr><th scope="col">Fête</th><th scope="col" class="ins-num">Statues</th><th scope="col" class="ins-num">By view</th><th scope="col" class="ins-num">By favour</th>${once ? '<th scope="col" class="ins-num">Favour, once</th>' : ''}</tr>`;
  const body = rows.map((r) => `<tr><th scope="row">${r.name.replace(' Fête', '')}</th><td class="ins-num">${r.count}</td>${cell(r.viewCount, r.viewPoints)}${cell(r.favourCount, r.favourPoints)}${once ? `<td class="ins-num">${r.oncePoints}</td>` : ''}</tr>`).join('');
  const held = table(
    `<tr><th scope="col">Favour held</th>${model.seats.map((_, seat) => headCell(model, seat)).join('')}</tr>`,
    rows.map((r) => `<tr><th scope="row">${r.name.replace(' Fête', '')}</th>${r.favour.map((v) => `<td class="ins-num">${v}</td>`).join('')}</tr>`).join(''),
  );
  const paid = table(
    `<tr><th scope="col">Fête paid</th>${model.seats.map((_, seat) => headCell(model, seat)).join('')}</tr>`,
    rows.map((r) => `<tr><th scope="row">${r.name.replace(' Fête', '')}</th>${r.totals.map((v) => `<td class="ins-num">${v}</td>`).join('')}</tr>`).join(''),
  );
  return panel('View or favour at each fête', 'For each fête: the points the statues scored, and from how many statues.', table(head, body) + held + paid);
}

export const feteTab = (model) => forecastPanel(model) + historyPanel(model);

/* ---------- The view ---------- */

export function viewTab(model) {
  const series = viewSeries(model);
  const marks = series.fetes.map((f) => f.at);
  const max = Math.max(20, ...series.sides.flat());
  const down = model.config.variants.look === 'down';
  const terraces = down ? terraceViews(model) : null;
  const charts = series.sides.map((values, side) => `<figure class="ins-fig"><figcaption>${M.sideMark(side)}<span>${SIDES[side].name}</span><b>${model.over ? 'end' : 'now'} ${values.at(-1)}</b></figcaption>${
    stepChart({ values, labels: turnLabels(model), max, ticks: [0, 10, 20], marks, name: `The view at the ${SIDES[side].name}` })}${
    down ? `<p class="ins-terraces">A statue sees now: Lower ${terraces[side][0]}, Middle ${terraces[side][1]}, Upper ${terraces[side][2]}</p>` : ''}</figure>`).join('');
  const rows = [['Start', model.info.opening.views], ...series.fetes.map((f) => [FETES[f.fete].name.replace(' Fête', ''), model.info.turns[f.at - 1].fete.views])];
  if (model.info.finalFete) rows.push(['Lemon', model.info.finalFete.views]);
  else rows.push(['Now', series.sides.map((values) => values.at(-1))]);
  const tableView = table(`<tr><th scope="col">View</th>${[0, 1, 2, 3].map(sideHead).join('')}</tr>`,
    rows.map(([label, views]) => `<tr><th scope="row">${label}</th>${views.map((v) => `<td class="ins-num">${v}</td>`).join('')}</tr>`).join(''));
  return panel('The view on each side', `It falls when a plinth is laid (rule 3.6). Dashed lines are fêtes.${down ? ' The lines show the whole side; statues here see their own terrace and below.' : ''}`,
    model.info.turns.length ? `<div class="ins-figs">${charts}</div>` : say(NO_TURN), 'ins-wide')
    + panel('The view at each fête', 'Read along a row to compare the sides.', tableView);
}

/* ---------- Boats ---------- */

export function boatsTab(model) {
  const rows = boatRows(model);
  const all = { sailings: sum(rows.map((r) => r.sailings)), carried: sum(rows.map((r) => r.carried)), lost: sum(rows.map((r) => r.lost)) };
  const head = `<tr><th scope="col">Route</th><th scope="col" class="ins-num">Sailed</th>${model.seats.map((_, seat) => markCell(model, seat)).join('')}<th scope="col" class="ins-num">Lost</th></tr>`;
  const body = rows.map((r) => `<tr><th scope="row"><span class="ins-who">${M.good(r.good)}<span>${r.town}</span></span></th><td class="ins-num">${r.sailings}</td>${r.delivered.map((v) => `<td class="ins-num">${dash(v)}</td>`).join('')}<td class="ins-num"><b>${r.lost}</b></td></tr>`).join('')
    + `<tr class="ins-total"><th scope="row">All</th><td class="ins-num">${all.sailings}</td>${model.seats.map((_, seat) => `<td class="ins-num">${sum(rows.map((r) => r.delivered[seat]))}</td>`).join('')}<td class="ins-num">${all.lost}</td></tr>`;
  const busiest = Math.max(...rows.map((r) => r.sailings));
  const top = rows.filter((r) => r.sailings === busiest);
  const sentence = all.sailings ? `<b>${all.lost} of ${all.carried} goods were lost.</b> ${top.length > 1 ? `${list(top.map((r) => r.town))} sailed most, ${busiest} of ${all.sailings} times each` : `${top[0].town} sailed most, ${busiest} of ${all.sailings} times`}.` : 'No boat has sailed yet.';
  const aboard = table(
    '<tr><th scope="col">Route</th><th scope="col">Aboard now</th></tr>',
    rows.map((r) => `<tr><th scope="row">${r.town}</th><td><i class="ins-bar" style="width:${(r.aboard / r.size) * 60}px" aria-hidden="true"></i>${r.aboard} of ${r.size}</td></tr>`).join(''),
  );
  return panel('Goods by boat', `A full boat is ${model.config.boatSize} goods (rules 9.1 to 9.5). Player columns are goods received.`, table(head, body, 'ins-tight') + say(sentence), 'ins-wide')
    + panel('Waiting at each dock', 'Goods already loaded for the next sailing.', aboard);
}

/* ---------- Cards and Rests ---------- */

function cardRows(model) {
  const { all, bySeat } = cardCounts(model);
  return { all, bySeat, kinds: CARD_KINDS };
}

export function cardGrid(model, seat) {
  const { all, bySeat, kinds } = cardRows(model);
  const grid = seat === null ? all : bySeat[seat];
  const max = Math.max(1, ...kinds.flatMap(([kind]) => grid[kind]));
  const head = `<tr><th scope="col">Card</th>${[0, 1, 2, 3].map(sideHead).join('')}<th scope="col" class="ins-num">All</th></tr>`;
  const body = kinds.map(([kind, label]) => `<tr><th scope="row">${label}</th>${grid[kind].map((v) => heat(v, max)).join('')}<td class="ins-num">${sum(grid[kind])}</td></tr>`).join('')
    + `<tr class="ins-total"><th scope="row">All</th>${[0, 1, 2, 3].map((side) => `<td class="ins-num">${sum(kinds.map(([kind]) => grid[kind][side]))}</td>`).join('')}<td class="ins-num">${sum(kinds.map(([kind]) => sum(grid[kind])))}</td></tr>`;
  return table(head, body, 'ins-tight');
}

export function cardsTab(model, ui) {
  const { bySeat, kinds } = cardRows(model);
  const who0 = ui.who !== null && ui.who < model.seats.length ? ui.who : null;
  const pick = (value, label, text) => `<button type="button" data-act="who" data-who="${value}" data-k="who${value}" aria-pressed="${String(who0) === value}"${label ? ` aria-label="${esc(label)}"` : ''}>${text}</button>`;
  const seg = `<div class="ib-seg ins-seg" role="group" aria-label="Whose cards">${pick('null', '', 'All')}${model.seats.map((s, seat) => pick(String(seat), s.name, shape(model, seat))).join('')}</div>`;

  const max = Math.max(1, ...bySeat.flatMap((grid) => kinds.map(([kind]) => sum(grid[kind]))));
  const totals = bySeat.map((grid) => sum(kinds.map(([kind]) => sum(grid[kind]))));
  const byPlayer = table(
    `<tr><th scope="col">Card</th>${model.seats.map((_, seat) => headCell(model, seat)).join('')}</tr>`,
    kinds.map(([kind, label]) => `<tr><th scope="row">${label}</th>${bySeat.map((grid) => heat(sum(grid[kind]), max)).join('')}</tr>`).join('')
      + `<tr class="ins-total"><th scope="row">All</th>${totals.map((v) => `<td class="ins-num">${v}</td>`).join('')}</tr>`,
    'ins-tight',
  );
  const favourite = bySeat.map((grid, seat) => {
    if (!totals[seat]) return null;
    const [kind, label] = kinds.reduce((best, one) => (sum(grid[one[0]]) > sum(grid[best[0]]) ? one : best));
    return `${esc(model.seats[seat].name)}: ${label} (${Math.round((sum(grid[kind]) / totals[seat]) * 100)}%)`;
  }).filter(Boolean);

  const rests = restRows(model);
  const low = model.config.minCards;
  const lengths = [2, 3, 4].filter((len) => len >= low);
  const restTable = table(
    `<tr><th scope="col">Player</th>${lengths.map((len) => `<th scope="col" class="ins-num">After ${len}</th>`).join('')}<th scope="col" class="ins-num">Average</th><th scope="col" class="ins-num">Out now</th></tr>`,
    rests.map((r) => `<tr><th scope="row">${who(model, r.seat)}</th>${lengths.map((len) => `<td class="ins-num">${dash(r.counts[len])}</td>`).join('')}<td class="ins-num">${r.average === null ? '–' : r.average.toFixed(1)}</td><td class="ins-num">${r.out}</td></tr>`).join(''),
    'ins-tight',
  );
  const order = table(
    '<tr><th scope="col">Player</th><th scope="col">Cards before each Rest, in order</th></tr>',
    rests.map((r) => `<tr><th scope="row">${who(model, r.seat)}</th><td class="ins-wrap">${r.list.length ? r.list.join(', ') : 'No Rest yet'}</td></tr>`).join(''),
  );
  const every = rests.flatMap((r) => r.list);
  const counted = lengths.map((len) => `${every.filter((v) => v === len).length} after ${len} cards`);
  const { sundial } = model.info;
  const toGo = model.info.forecast && model.phase === 'play' ? ` <b>${n(sundial.left, 'Rest')} to go</b> before the ${sundial.name} (rule 12.4).` : '';

  return panel('Which cards each player plays', 'Times played. A face-down card counts as an Audience. Darker means more often.', byPlayer + say(favourite.length ? `<b>Played most</b> ${favourite.join('; ')}.` : ''))
    + panel('Cards and sides', 'Times each card was played to each side.', `${seg}<div data-part="grid">${cardGrid(model, who0)}</div>`)
    + panel('How long the cycles are', `Rule 5.3 allows ${low} to 4 cards before a Rest. “Out now” is the cards since the last Rest.`,
      restTable + say(every.length ? `<b>Rests so far</b> ${list(counted)}.${toGo}` : `No Rest yet.${toGo}`) + order, 'ins-wide');
}

/* ---------- landing stages, features and tools ---------- */

export function builtTab(model) {
  const { stages, features, tools } = usage(model);

  const stageBody = stages.map((row, side) => `<tr><th scope="row">${model.config.sides[side].town}</th>${row.map((s) => `<td class="ins-num">${s.owner === null ? '–' : shape(model, s.owner, model.seats[s.owner].name)}</td>`).join('')}</tr>`).join('');
  const every = stages.flat();
  const empty = every.filter((s) => s.owner === null).length;
  const never = [1, 2, 3, 4, 5, 6].filter((number) => stages.every((row) => row.find((s) => s.number === number)?.owner === null));
  const stageTable = table(`<tr><th scope="col">Route</th>${[1, 2, 3, 4, 5, 6].map((i) => `<th scope="col" class="ins-num">${i}</th>`).join('')}</tr>`, stageBody, 'ins-tight');
  const stageSay = `<b>${empty} of ${every.length} stages are empty.</b>${never.length && never.length < 6 ? ` Nobody has built space ${never.length > 1 ? `${never.slice(0, -1).join(', ')} or ${never.at(-1)}` : never[0]} on any route.` : ''}`;

  const each = (counts, extra = '') => {
    const marks = counts.map((v, seat) => (v ? `<span class="ins-who">${shape(model, seat, model.seats[seat].name)}<span>${v}</span></span>` : '')).join('');
    return `<span class="ins-marks">${marks}${extra}</span>`;
  };
  const featureTable = table(
    '<tr><th scope="col">Feature</th><th scope="col">Added by</th><th scope="col">Stops by</th></tr>',
    features.map((f) => `<tr><th scope="row">${f.name}</th><td>${sum(f.built) || f.count ? each(f.built, f.count ? `<span>Count ${f.count}</span>` : '') : '–'}</td><td>${sum(f.stops) ? each(f.stops) : '–'}</td></tr>`).join(''),
    'ins-tight',
  );
  const notAdded = features.filter((f) => !sum(f.built)).map((f) => f.name);
  const notStopped = features.filter((f) => !sum(f.stops)).map((f) => f.name);

  const toolTable = table(
    '<tr><th scope="col">Tool</th><th scope="col">Now</th><th scope="col">Used by</th></tr>',
    tools.map((t) => `<tr><th scope="row">${t.name}<span class="ins-note">${esc(t.text)}</span></th><td>${t.holders.length ? `<span class="ins-marks">${t.holders.map((seat) => shape(model, seat, `Held by ${model.seats[seat].name}`)).join('')}</span>` : t.offered ? 'On offer' : 'Not turned up'}</td><td>${sum(t.used) ? each(t.used) : '–'}</td></tr>`).join(''),
    'ins-tight',
  );
  const idle = tools.filter((t) => t.holders.length && !sum(t.used)).map((t) => t.name);
  const untaken = tools.filter((t) => !t.holders.length).length;

  return panel('Landing stages', 'Who built each space. 1 is nearest the garden and 6 farthest (rule 7.7).', stageTable + say(stageSay))
    + panel('Garden features', 'Added with the Feature card (rule 7.5) and stopped at on a stroll (rule 12.6).',
      featureTable + say(notAdded.length ? `<b>No player has added</b> ${list(notAdded)}.` : 'Every feature has been added.') + say(notStopped.length ? `<b>No stop yet at</b> ${list(notStopped)}.` : ''))
    + panel('Garden tools', 'Taken when a column empties (rule 10.3), used once a turn (rule 11.7).',
      toolTable + say(`<b>${n(untaken, 'tool')} of ${tools.length}</b> ${untaken === 1 ? 'is' : 'are'} with no player.`) + say(idle.length ? `<b>Held but never used</b> ${list(idle)}.` : ''), 'ins-wide');
}

/* ---------- Rules ---------- */

// One switch has two changed values and one sentence for both, joined by "; or".
export function rulesTab(model) {
  const { rulesCode, changedRules } = model.info;
  const body = changedRules.length ? changedRules.map((rule) => {
    const variant = VARIANTS.find((one) => one.code === rule.code);
    return `<div class="ins-rule"><h4>${esc(rule.label)}: ${esc(rule.valueLabel)}</h4><p>${esc(variant.values.find((one) => one.value === rule.value)?.text ?? rule.text)}</p><p class="ins-sub">${esc(variant.details)} Changes rule${variant.rules.length > 1 ? 's' : ''} ${list(variant.rules)}.</p></div>`;
  }).join('') : '<p>Standard rules, version 1. No playtest rule is changed. When one is, it is listed here with what it changes.</p>';
  return panel('Rules in this game', `Rules code: <b>${esc(rulesCode)}</b>`, body, 'ins-wide');
}

export const TAB_VIEWS = { points: pointsTab, fete: feteTab, view: viewTab, boats: boatsTab, cards: cardsTab, built: builtTab, rules: rulesTab };

/** The line under the heading: where the game is. */
export function statusLine(model) {
  const { info } = model;
  const turns = info.turns.length;
  if (model.over) {
    const best = info.standings.filter((row) => row.rank === 1);
    return `Game over after ${n(turns, 'turn')}. ${best.length > 1 ? `${list(best.map((row) => esc(row.name)))} share the win` : `${esc(best[0].name)} won`} with ${n(best[0].points, 'point')}.`;
  }
  const next = model.phase === 'last' ? 'Last turns, then the Lemon Fête' : `${info.sundial.name} in ${n(info.sundial.left, 'Rest')}`;
  return `${n(turns, 'turn')} played. ${next}. Rules: ${info.rulesCode === 'std' ? 'standard' : esc(info.rulesCode)}.`;
}
