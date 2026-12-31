// What the table says at each moment: the prompt with its buttons, the chooser
// panels, the list of steps and the fête's table. Markup only, from the view.

import { FETES } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { GOODS, esc, shortSide } from './story.js';
import { admirerMarks, mark } from './board.js';

const hide = { label: '' };
const sideClass = (side) => `ib-side-${['ora', 'avi', 'yar', 'har'][side]}`;

/* ---------- prompt ---------- */

export function promptHtml(V, p) {
  const colour = p.seat != null ? V.colour(p.seat) : null;
  const buttons = p.buttons.map((b) => {
    const cls = `ib-btn ${b.main ? 'ib-main' : ''} ${b.off ? 'ib-off' : ''} ${b.cls ?? ''}`;
    const inner = `${b.html ?? esc(b.label)}${b.small ? `<small>${b.small}</small>` : ''}`;
    if (b.key) {
      const m = mark(V, b.key, { base: cls });
      return `<button type="button" class="${m.cls.replace('tb-lit', '')}" ${m.attrs}${b.off ? ' aria-disabled="true"' : ''}>${inner}</button>`;
    }
    return `<button type="button" class="${cls}" data-do="${b.do}"${b.off ? ' aria-disabled="true"' : ''}>${inner}</button>`;
  }).join('');
  const lines = p.lines.filter(Boolean).slice(0, 2).map((line) => `<div class="tb-line">${line}</div>`).join('');
  const crumb = p.crumb && p.lines.filter(Boolean).length < 2 ? `<div class="tb-crumb">${p.crumb}</div>` : '';
  return `<section class="ib-panel tb-prompt ${p.buttons.length > 3 ? 'tb-many' : ''} ${p.wrap ? 'tb-wrap tb-tight' : ''} ${colour ? `tb-p-${colour}` : ''}"><span class="tb-who"></span>
<div class="tb-tx" role="status" aria-live="polite">${crumb}<h1 class="ib-head ib-h-prompt">${p.heading}</h1>${lines}${p.more ? '<button type="button" class="tb-link tb-more" data-do="open:result">more ›</button>' : ''}${p.sr ? `<span class="ib-sr">${esc(p.sr)}</span>` : ''}</div>
<div class="tb-bt">${buttons}</div></section>`;
}

/* ---------- the chooser ---------- */

/** One big row or card in a chooser. `key` makes it a choice; `no` greys it with a reason. */
export function item(V, { key, head = '', band = '', body = '', foot = '', no = '', selected = false, data = '' }) {
  const m = key ? mark(V, key) : { cls: '', attrs: data, chosen: false };
  const sel = m.chosen || selected ? 'tb-sel' : '';
  return `<button type="button" class="tb-item ${m.cls} ${sel} ${no ? 'tb-noway' : ''}" ${m.attrs}${no ? ' aria-disabled="true"' : ''}>
${head ? `<span class="tb-ih ${band ? `${sideClass(band.side)} ib-band` : ''}">${head}</span>` : ''}<span class="tb-ib2">${body}</span>${foot || no ? `<span class="tb-if">${foot}${no ? ` <span class="tb-why2">${esc(no)}</span>` : ''}</span>` : ''}</button>`;
}

export function chooserHtml(V, c) {
  if (!c) return '';
  return `<div class="ib-panel tb-chooser tb-ch-${c.kind}" data-key="chooser-${c.kind}" role="group" aria-label="${esc(c.title)}">
<div class="tb-ch-head"><h2 class="ib-head">${esc(c.title)}</h2>${c.close ? '<button type="button" class="ib-btn ib-sm" data-do="back">Back</button>' : ''}</div>
<div class="tb-cs ${c.row ? 'tb-crow' : ''}">${c.items.join('')}</div>${c.note ? `<p class="tb-ch-note">${c.note}</p>` : ''}${c.extra ? `<div class="tb-ch-extra">${c.extra}</div>` : ''}</div>`;
}

export function admirerItem(V, side, terrace) {
  const id = V.state.admirerUp[side * 3 + terrace];
  if (!id) return item(V, { head: `${M.terrace(terrace, hide)} None left`, body: 'No admirer is left on this terrace.', no: ' ' });
  const admirer = V.config.admirers[id];
  const key = `adm:${id}`;
  const no = V.model.marks.has(key) ? '' : V.model.blocked.get(key) ?? 'Not possible now';
  const price = admirer.price.map((n, g) => (n ? `${M.good(g)}${n > 1 ? `×${n}` : ''}` : '')).join('');
  return item(V, {
    key, band: { side }, head: `${M.terrace(terrace, hide)} <span>${esc(admirer.name)}</span>`,
    body: `<span class="tb-gl">${admirerMarks(admirer)}</span>${esc(admirer.text)}`, foot: price, no,
  });
}

/** Rows of goods for the Count, a swap or the Ledger: add one at a time until it matches a choice. */
export function giveBody(V, choices, counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  const player = V.state.players[V.viewer];
  const have = [...player.goods, player.ducats];
  const size = choices[0] ? choices[0].goods.reduce((a, b) => a + b, 0) + choices[0].ducats : 0;
  const usable = [0, 1, 2, 3, 4].filter((g) => choices.some((c) => (g === 4 ? c.ducats : c.goods[g]) > 0));
  const buttons = usable.map((g) => {
    const name = g === 4 ? 'ducat' : GOODS[g];
    const can = choices.some((c) => [...c.goods, c.ducats].every((n, i) => n >= counts[i] + (i === g ? 1 : 0)));
    return `<button type="button" class="ib-btn tb-give ${can ? '' : 'ib-off'}" data-do="give:${g}"${can ? '' : ' aria-disabled="true"'} aria-label="Add 1 ${name}: ${counts[g]} of ${have[g]} chosen">${M.good(name, hide)} ${counts[g]} of ${have[g]}</button>`;
  }).join('');
  return `${buttons}<span class="tb-eq">= ${total} of ${size} ${size === 1 ? 'good' : 'goods'}</span>${total ? '<button type="button" class="ib-btn ib-sm" data-do="giveclear">Start again</button>' : ''}`;
}

/* ---------- the list of steps ---------- */

export function stepList(V, title, rows, current, top = false) {
  const items = rows.map((row, i) => `<li class="${i === current ? 'tb-cur' : ''} ${i === current + 1 ? 'tb-next' : ''}"><span class="tb-no">${i + 1}</span><span>${row.seat != null && row.seat >= 0 ? `${M.shape(V.colour(row.seat), hide)} ` : ''}${esc(row.text)}</span>${row.gain ? `<span class="tb-d">${esc(row.gain)}</span>` : ''}</li>`).join('');
  return `<div class="ib-panel tb-ev ${top ? 'tb-ev-top' : ''}" data-key="ev"><h2 class="ib-head">${esc(title)}</h2><ol class="tb-steps">${items}</ol></div>`;
}

/* ---------- the fête ---------- */

export function feteTable(V, fete) {
  const name = FETES[fete.index].name;
  const seats = V.state.players.map((_, i) => i);
  const head = `<tr><th></th>${seats.map((s) => `<th>${M.shape(V.colour(s))}<br>${esc(V.name.who(s))}</th>`).join('')}</tr>`;
  const favour = `<tr class="tb-past"><td>Favour</td>${seats.map((s) => `<td>${V.state.players[s].favour}</td>`).join('')}</tr>`;
  const rows = [0, 1, 2, 3].map((side) => {
    const state = fete.done || side < fete.side ? 'tb-past' : side === fete.side ? 'tb-cur' : 'tb-wait';
    const shownRow = state !== 'tb-wait';
    const cells = seats.map((s) => {
      const mine = fete.statues.filter((st) => st.side === side && st.seat === s);
      if (!shownRow) return '<td>·</td>';
      if (!mine.length) return '<td>–</td>';
      const by = new Map();
      for (const st of mine) by.set(`${st.points}|${st.uses}`, [...(by.get(`${st.points}|${st.uses}`) ?? []), st]);
      return `<td>${[...by.values()].map((group) => `${group.length > 1 ? `<span class="tb-times">${group.length} × </span>` : ''}${group[0].uses === 'favour' ? `<span class="tb-hatv" title="Favour used">${group[0].points}${M.plate('favour', { label: 'favour used' })}</span>` : group[0].points}`).join('<br>')}</td>`;
    }).join('');
    const view = fete.views[side];
    return `<tr class="${state}"><td>${shortSide(side)}<br><span class="tb-sm">view ${view}</span></td>${cells}</tr>`;
  }).join('');
  const sums = seats.map((s) => fete.statues.filter((st) => st.seat === s && (fete.done || st.side <= fete.side)).reduce((a, st) => a + st.points, 0) + (fete.favourShown ? fete.favour[s] : 0));
  const favourRow = fete.favourShown ? `<tr class="tb-cur"><td>Favour, once</td>${seats.map((s) => `<td>+${fete.favour[s]}</td>`).join('')}</tr>` : '';
  const total = `<tr class="tb-tot"><td>Fête</td>${sums.map((n) => `<td>+${n}</td>`).join('')}</tr>`;
  const points = `<tr><td>Points</td>${seats.map((s) => `<td>${V.points[s]}</td>`).join('')}</tr>`;
  const note = V.config.variants.fete === 'once'
    ? 'Each statue scores the view on its side. Then each player scores their favour once. Bare plinths score nothing.'
    : `Each statue scores the view on its side. If your favour is higher, it scores that instead${V.config.variants.fete === 'floor6' ? ', up to 6' : ''}. Bare plinths score nothing.`;
  return `<section class="ib-panel tb-fete" data-key="fete"><h2 class="ib-panel-head">${esc(name)}</h2><table><thead>${head}</thead><tbody>${favour}${rows}${favourRow}${total}${points}</tbody></table><p class="tb-fnote">${note}</p></section>`;
}

export function plantTable(V, events) {
  const seats = V.state.players.map((_, i) => i);
  const rows = seats.map((s) => {
    const e = events.find((x) => x.type === 'plantsScored' && x.seat === s);
    const sets = (e?.sets ?? []).map((set) => `${set.plants.length} ${set.kind === 'same' ? 'alike' : 'different'}: ${set.points}`).join(', ');
    return `<tr><td>${M.shape(V.colour(s), hide)} ${esc(V.name.who(s))}<br><span class="tb-sm">${esc(sets || 'no plants')}</span></td><td class="tb-tot">+${e?.points ?? 0}</td><td>${V.points[s]}</td></tr>`;
  }).join('');
  return `<section class="ib-panel tb-fete" data-key="fete"><h2 class="ib-panel-head">Rare plants</h2><table><thead><tr><th></th><th>Plants</th><th>Points</th></tr></thead><tbody>${rows}</tbody></table><p class="tb-fnote">A set is all different or all the same.</p></section>`;
}

export function ambassadorTable(V, events) {
  const seats = V.state.players.map((_, i) => i);
  const rows = seats.map((s) => {
    const mine = events.filter((x) => x.type === 'ambassadorScored' && x.seat === s);
    const words = mine.map((e) => `${V.config.admirers[e.admirer].name}: ${e.count} × ${V.config.admirers[e.admirer].amount}`).join(', ');
    return `<tr><td>${M.shape(V.colour(s), hide)} ${esc(V.name.who(s))}<br><span class="tb-sm">${esc(words || 'no Ambassador')}</span></td><td class="tb-tot">+${mine.reduce((a, e) => a + e.points, 0)}</td><td>${V.points[s]}</td></tr>`;
  }).join('');
  return `<section class="ib-panel tb-fete" data-key="fete"><h2 class="ib-panel-head">Ambassadors</h2><table><thead><tr><th></th><th>Score</th><th>Points</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}
