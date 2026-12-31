// Used until the insight panel exists, or if it can't be loaded: points by source.

import { button, el } from './dom.js';
import { sourceRows } from './model.js';

export function mountInsight(root, controller, { onClose } = {}) {
  function draw() {
    const rows = controller.standings();
    root.replaceChildren(el('div', { class: 'sh-insight ib-root ib-panel', role: 'region', 'aria-label': 'Insight' },
      el('header', { class: 'sh-dialog-head' }, el('h2', { class: 'ib-head' }, 'Insight'),
        button('Close', () => onClose?.(), { class: 'ib-main ib-sm', 'data-action': 'insight-close' })),
      el('p', {}, 'The full panel could not be loaded. Points by source so far:'),
      el('div', { class: 'sh-scroll' }, el('table', { class: 'sh-points' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Points from'), rows.map((row) => el('th', { scope: 'col' }, row.name)))),
        el('tbody', {}, sourceRows(rows).map((line) => el('tr', {}, el('th', { scope: 'row' }, line.label), line.values.map((n) => el('td', {}, String(n))))),
          el('tr', { class: 'sh-total' }, el('th', { scope: 'row' }, 'Total'), rows.map((row) => el('td', {}, String(row.points)))))))));
  }
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose?.();
  };
  root.addEventListener('keydown', onKey);
  draw();
  const stop = controller.subscribe(draw);
  return {
    refresh: draw,
    destroy() {
      stop();
      root.removeEventListener('keydown', onKey);
      root.replaceChildren();
    },
  };
}
