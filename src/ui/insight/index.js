// The insight panel: what the design is doing in the game on the table. It opens
// over a game, or over the end screen, and only ever reads the controller.
//
//   const panel = mountInsight(element, controller, { mode: 'live' | 'summary', onClose });
//   panel.refresh(), panel.destroy()

import { loadArt } from '../shared/marks.js';
import { artEntry } from '../art.js';
import { readModel } from './data.js';
import { fileName, toCsv, toJson } from './export.js';
import { TAB_VIEWS, TABS, cardGrid, pointsTable, statusLine } from './views.js';

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function mountInsight(root, controller, { mode = 'live', onClose } = {}) {
  const style = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('insight.css', import.meta.url).href });
  document.head.append(style);

  const layer = document.createElement('div');
  layer.className = 'ins-layer ib-root';
  layer.innerHTML = `<div class="ins-panel" role="dialog" aria-label="Insight">
<header class="ins-head">
<h2 class="ins-title">Insight</h2>
<div class="ins-tabs"></div>
<div class="ins-actions">
<button type="button" class="ib-btn" data-act="save" data-k="save" aria-expanded="false">Save data</button>
<button type="button" class="ib-btn ib-main" data-act="close" data-k="close">Close</button>
</div>
<div class="ins-save" hidden>
<button type="button" class="ib-btn ib-sm" data-act="csv" data-k="csv">Spreadsheet (CSV)</button>
<button type="button" class="ib-btn ib-sm" data-act="json" data-k="json">Everything (JSON)</button>
</div>
<p class="ins-status"></p>
</header>
<div class="ins-body"></div></div>`;
  root.append(layer);

  const at = (name) => layer.querySelector(`.ins-${name}`);
  const tabs = at('tabs');
  const body = at('body');
  const saveBox = at('save');
  const ui = { tab: 'points', at: null, who: null };
  let model = null;
  let onePage = null;
  let dead = false;

  function drawTabs() {
    tabs.setAttribute('role', onePage ? 'navigation' : 'tablist');
    tabs.setAttribute('aria-label', onePage ? 'Parts of the page' : 'Subjects');
    tabs.innerHTML = TABS.map((tab) => {
      const label = tab.id === 'fete' && onePage ? 'Fêtes' : tab.label;
      const state = onePage ? '' : ` role="tab" id="ins-tab-${tab.id}" aria-controls="ins-panel-${tab.id}" aria-selected="${tab.id === ui.tab}" tabindex="${tab.id === ui.tab ? 0 : -1}"`;
      return `<button type="button" class="ib-btn" data-act="tab" data-tab="${tab.id}" data-k="tab-${tab.id}"${state}>${label}</button>`;
    }).join('');
  }

  const content = (tab) => `<div class="ins-grid2">${TAB_VIEWS[tab.id](model, ui)}</div>`;

  function render() {
    if (dead) return;
    const scroll = body.scrollTop;
    const focused = layer.contains(document.activeElement) ? document.activeElement.dataset?.k : null;
    model = readModel(controller);
    const whole = mode === 'summary' || model.over;
    onePage = whole;
    drawTabs();
    at('status').innerHTML = statusLine(model);
    body.innerHTML = onePage
      ? TABS.map((tab) => `<div class="ins-section" id="ins-panel-${tab.id}" tabindex="-1"><h2>${tab.id === 'fete' ? 'Fêtes' : tab.label}</h2>${content(tab)}</div>`).join('')
      : `<div class="ins-section" role="tabpanel" id="ins-panel-${ui.tab}" aria-labelledby="ins-tab-${ui.tab}">${content(TABS.find((t) => t.id === ui.tab))}</div>`;
    body.scrollTop = scroll;
    if (focused) layer.querySelector(`[data-k="${focused}"]`)?.focus({ preventScroll: true });
  }

  function showTab(id) {
    ui.tab = id;
    closeSave();
    if (onePage) {
      const section = body.querySelector(`#ins-panel-${id}`);
      section.scrollIntoView({ block: 'start' });
      section.focus({ preventScroll: true });
      return;
    }
    render();
    body.scrollTop = 0;
  }

  function closeSave() {
    saveBox.hidden = true;
    layer.querySelector('[data-act="save"]').setAttribute('aria-expanded', 'false');
  }

  function onClick(event) {
    event.stopPropagation();
    const target = event.target.closest('[data-act]');
    if (!target) { closeSave(); return; }
    switch (target.dataset.act) {
      case 'close': onClose?.(); break;
      case 'tab': showTab(target.dataset.tab); break;
      case 'save':
        saveBox.hidden = !saveBox.hidden;
        target.setAttribute('aria-expanded', String(!saveBox.hidden));
        break;
      case 'csv': model = readModel(controller); download(fileName(model, 'csv'), toCsv(model), 'text/csv;charset=utf-8'); closeSave(); break;
      case 'json': model = readModel(controller); download(fileName(model, 'json'), toJson(model), 'application/json'); closeSave(); break;
      case 'now': ui.at = null; render(); break;
      case 'who':
        ui.who = target.dataset.who === 'null' ? null : Number(target.dataset.who);
        render();
        break;
      default:
    }
  }

  function onInput(event) {
    if (event.target.id !== 'ins-turn') return;
    const value = Number(event.target.value);
    ui.at = value > model.info.turns.length ? null : value;
    const part = body.querySelector('[data-part="points"]');
    part.innerHTML = pointsTable(model, ui.at);
    event.target.setAttribute('aria-valuetext', ui.at === null ? 'Now' : ui.at ? `After turn ${model.info.turns[ui.at - 1].turn}` : 'The start');
  }

  // Pointing at a chart (or touching it) reads off the value at that turn.
  function onPoint(event) {
    const plot = event.target.closest?.('.ins-plot');
    if (!plot) return;
    const chart = plot.closest('.ins-chart');
    const values = chart.dataset.values.split(' ');
    const box = plot.getBoundingClientRect();
    const i = Math.max(0, Math.min(values.length - 1, Math.round(((event.clientX - box.left) / box.width) * (values.length - 1))));
    const cross = plot.querySelector('.ins-cross');
    cross.hidden = false;
    cross.style.left = `${(i / Math.max(1, values.length - 1)) * 100}%`;
    const label = chart.dataset.labels.split('|')[i];
    chart.querySelector('.ins-read').textContent = `${label[0].toUpperCase()}${label.slice(1)}: ${values[i]}`;
  }

  function onLeave(event) {
    if (!event.target.classList?.contains('ins-plot')) return;
    event.target.querySelector('.ins-cross').hidden = true;
    event.target.closest('.ins-chart').querySelector('.ins-read').textContent = '';
  }

  function onKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return; // the browser's, and the problem report's
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (!saveBox.hidden) closeSave(); else onClose?.();
      return;
    }
    const tab = event.target.closest?.('[role="tab"]');
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (tab && step) {
      event.preventDefault();
      const i = TABS.findIndex((t) => t.id === ui.tab);
      showTab(TABS[(i + step + TABS.length) % TABS.length].id);
      tabs.querySelector('[aria-selected="true"]').focus();
    } else if (event.key === 'Tab') { // the focus stays inside the panel
      const all = [...layer.querySelectorAll('button, input')].filter((one) => one.offsetParent && one.tabIndex >= 0);
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge || !layer.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? all.at(-1) : all[0])?.focus();
      }
    }
  }

  layer.addEventListener('click', onClick);
  layer.addEventListener('input', onInput);
  layer.addEventListener('pointermove', onPoint);
  layer.addEventListener('pointerdown', onPoint);
  layer.addEventListener('pointerleave', onLeave, true);
  layer.addEventListener('keydown', onKey);
  const unsubscribe = controller.subscribe(render);

  render();
  // The shell has usually read the picture list already; if not, read it and draw again.
  if (!artEntry('soil')) loadArt().then(render);

  return {
    refresh: render,
    destroy() {
      dead = true;
      unsubscribe();
      layer.remove();
      style.remove();
    },
  };
}
