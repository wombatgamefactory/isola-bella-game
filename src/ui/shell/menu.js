// The menu the table asks for: speed, motion, presses, and the other panels.

import { button, el, openDialog } from './dom.js';
import { PAUSES, SPEEDS } from './model.js';

const SPEED_WORDS = {
  step: ['Step', 'Waits for you after each event.'],
  normal: ['Normal', 'Shows each event in turn.'],
  fast: ['Fast', 'Shows each event quickly.'],
  skip: ['Skip', 'Goes straight to your turn.'],
};

const PAUSE_WORDS = {
  quick: ['Rarely', 'Asks about a swap only if goods would be thrown away. Never stops just for a garden tool.'],
  normal: ['When useful', 'Also stops if you have a garden tool to use before your turn ends.'],
  always: ['Every time', 'Stops wherever a swap or a tool is possible, even when there is only one way to pay.'],
};

/** A row of joined buttons with a line under it that explains the chosen one. */
function choice(title, className, key, values, words, current, onPick) {
  const note = el('p', { class: 'ib-small' }, words[current][1]);
  const row = el('div', { class: `ib-seg ${className}`, role: 'group', 'aria-label': title }, values.map((value) => el('button', {
    type: 'button', [`data-${key}`]: value, 'aria-pressed': String(value === current),
    onclick: () => {
      onPick(value);
      for (const node of row.children) node.setAttribute('aria-pressed', String(node.dataset[key] === value));
      note.textContent = words[value][1];
    },
  }, words[value][0])));
  return el('div', {}, el('b', {}, title), row, note);
}

/** options: { settings, onChange(patch), onInsight, onHistory, onHelp, onReport, onLeave, still } */
export function openMenu({ settings, onChange, onInsight, onHistory, onHelp, onReport, onLeave, still }) {
  return openDialog('sh-menu', 'Menu', (close) => {
    const check = (key, label) => el('label', { class: 'sh-check' },
      el('input', { type: 'checkbox', 'data-setting': key, checked: settings[key], onchange: (event) => onChange({ [key]: event.target.checked }) }),
      el('span', {}, label));
    const then = (action) => () => { close(); action(); };
    return [
      choice('Speed', 'sh-speeds', 'speed', SPEEDS, SPEED_WORDS, settings.speed, (speed) => onChange({ speed })),
      choice('Stop for swaps and tools', 'sh-speeds', 'pause', PAUSES, PAUSE_WORDS, settings.pause, (pause) => onChange({ pause })),
      check('reducedMotion', 'Reduced motion'),
      check('firstPress', 'Play on the first press'),
      el('div', { class: 'sh-menu-buttons' },
        button('Insight', then(onInsight), { 'data-action': 'menu-insight' }),
        button('All moves', then(onHistory), { 'data-action': 'menu-history' }),
        button('How to play', then(onHelp), { 'data-action': 'menu-help' }),
        button('Report a problem', then(onReport), { 'data-action': 'menu-report' }),
        button('Save and leave', then(onLeave), { 'data-action': 'menu-leave' })),
    ];
  }, { still });
}

export function openHistory(history, { still } = {}) {
  return openDialog('sh-history', 'All moves', () => el('ol', { tabindex: '0' }, history.map((line) => el('li', {}, line.text))), { still });
}
