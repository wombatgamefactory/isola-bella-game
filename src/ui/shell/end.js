// The end screen: the finished garden, who won, where every point came from,
// the plants and the rules used.

import { DATA_FILES, scorePlants } from '../../engine/index.js';
import { ART } from '../art.js';
import * as M from '../shared/marks.js';
import { button, el, marks } from './dom.js';
import { changedRules, resultText, sourceRows } from './model.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function pointsTable(rows, humans) {
  const lines = sourceRows(rows);
  const most = Math.max(1, ...lines.flatMap((line) => line.values));
  const name = (row) => (humans.length === 1 && row.seat === humans[0] ? 'You' : row.name);
  return el('div', { class: 'sh-box sh-scroll' }, el('table', { class: 'sh-points' },
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Points from'),
      rows.map((row) => el('th', { scope: 'col' }, el('span', { class: 'sh-who' }, marks(M.shape(row.colour, { label: '' })), name(row)))))),
    el('tbody', {},
      lines.map((line) => el('tr', { 'data-source': line.label }, el('th', { scope: 'row' }, line.label),
        line.values.map((n) => el('td', {}, n ? el('span', { class: 'sh-bar', 'aria-hidden': 'true', style: `width:${Math.max(2, Math.round((n / most) * 54))}px` }) : null, el('span', {}, n ? String(n) : '–'))))),
      el('tr', { class: 'sh-total' }, el('th', { scope: 'row' }, 'Total'), rows.map((row) => el('td', {}, String(row.points)))))));
}

/** One player's plants in their best sets (14.5). */
function plantSets(controller, row, humans) {
  const { plants } = controller.state.players[row.seat];
  const config = controller.config;
  const { sets, points } = scorePlants(plants, config.setPoints);
  const count = plants.reduce((a, b) => a + b, 0);
  const whose = humans.length === 1 && row.seat === humans[0] ? 'Your' : `${row.name}’s`;
  return el('section', { class: 'sh-box sh-plants', 'data-seat': row.seat },
    el('h3', { class: 'ib-head' }, count ? `${whose} ${plural(count, 'plant')}: ${plural(points, 'point')}` : `${whose} plants: none`),
    count ? el('div', { class: 'sh-sets' }, sets.map((set) => {
      const names = set.plants.map((i) => config.plants[i].name);
      return el('span', { class: 'sh-set', role: 'img', 'aria-label': `${plural(set.plants.length, 'plant')}, ${set.plants.length > 1 ? set.kind : 'alone'}: ${names.join(', ')}. ${plural(set.points, 'point')}` },
        marks(names.map((n) => M.picture(ART.plant(n))).join('')),
        el('b', { 'aria-hidden': 'true' }, set.plants.length > 1 ? `${set.plants.length} ${set.kind}: ${set.points}` : String(set.points)));
    })) : null);
}

function rulesUsed(controller, turns) {
  const version = DATA_FILES[0].match(/-v(\d+)\./)?.[1] ?? '1';
  const changed = changedRules(controller.config.variants);
  if (!changed.length) return el('p', { class: 'sh-rules-used' }, `Standard rules, version ${version}. ${plural(turns, 'turn')}.`);
  return el('div', { class: 'sh-rules-used' },
    el('p', {}, `${plural(changed.length, 'playtest rule')} changed from version ${version} (${controller.rulesCode}). ${plural(turns, 'turn')}.`),
    el('ul', {}, changed.map((rule) => el('li', {}, el('b', {}, `${rule.label}: ${rule.valueLabel}.`), ` ${rule.text}`))));
}

/**
 * options: { controller, onAgain, onSetup, onInsight, onSaveResults, onReport }
 * Returns { node, model }, where `model` is the empty box for the garden.
 */
export function endScreen({ controller, onAgain, onSetup, onInsight, onSaveResults, onReport }) {
  const rows = controller.standings();
  const humans = controller.seats.filter((seat) => seat.type === 'human').map((seat) => seat.seat);
  const text = resultText(rows, humans);
  // Plants are shown for each person, or for everyone when nobody is at the screen.
  const shown = rows.filter((row) => !humans.length || humans.includes(row.seat));
  const model = el('div', { class: 'sh-model', 'aria-label': 'The finished garden', role: 'region' });
  const node = el('main', { class: 'sh-end' },
    model,
    el('section', { class: 'sh-result ib-panel', 'aria-labelledby': 'sh-winner' },
      el('h1', { id: 'sh-winner', class: 'ib-head', tabindex: '-1' }, text.heading),
      el('p', { class: 'sh-order' }, `${text.order} ${text.rule}`),
      text.tie ? el('p', { class: 'sh-tie' }, text.tie) : null,
      pointsTable(rows, humans),
      shown.map((row) => plantSets(controller, row, humans)),
      rulesUsed(controller, controller.insight().turns.length),
      el('div', { class: 'sh-buttons' },
        button('Play again', onAgain, { class: 'ib-main', 'data-action': 'again' }),
        button('Change set-up', onSetup, { 'data-action': 'setup' }),
        button('Insight', onInsight, { 'data-action': 'insight' }),
        button('Save results', onSaveResults, { 'data-action': 'save-results' })),
      el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem')));
  return { node, model };
}
