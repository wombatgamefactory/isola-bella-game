// Used only if the game table can't be loaded: the question as words and every
// choice as a button, so that a game can still be played to the end.

import { button, el } from './dom.js';

export function mountTable(root, controller, { onFinish, onHelp, onInsight, onMenu, settings = {} }) {
  let options = { ...settings };
  let dead = false;
  let timer = 0;
  let finished = false;
  const insightSlot = el('div', { class: 'sh-standin-insight' });
  const prompt = el('h2', { class: 'ib-head ib-h-prompt', 'aria-live': 'polite' });
  const choices = el('div', { class: 'sh-buttons sh-standin-choices' });
  const log = el('ol', { class: 'sh-standin-log' });
  const node = el('div', { class: 'sh-standin ib-root ib-panel' },
    el('p', {}, 'The game table could not be loaded. This simple screen stands in for it.'),
    el('div', { class: 'sh-buttons' },
      button('Menu', () => onMenu?.(), { class: 'ib-sm', 'data-do': 'menu' }),
      button('How to play', () => onHelp?.(), { class: 'ib-sm', 'data-do': 'help' }),
      button('Insight', () => onInsight?.(insightSlot), { class: 'ib-sm', 'data-do': 'insight' })),
    prompt, choices, log);
  root.replaceChildren(node, insightSlot);

  function draw() {
    if (dead) return;
    clearTimeout(timer);
    const { step } = controller;
    prompt.textContent = step.prompt;
    const human = controller.waitingFor === 'human';
    choices.replaceChildren(...(human ? [...step.choices, ...step.extras].map((choice) => button(choice.label, () => {
      controller.choose(choice.id);
      draw();
    }, { class: 'ib-sm', 'data-choice': choice.id })) : []));
    log.replaceChildren(...controller.history.slice(-12).map((line) => el('li', {}, line.text)));
    if (controller.phase === 'over') {
      if (!finished) {
        finished = true;
        onFinish?.();
      }
    } else if (!human) {
      timer = setTimeout(async () => {
        await controller.playBotAsync();
        draw();
      }, options.speed === 'slow' || options.speed === 'step' ? 600 : options.speed === 'skip' ? 0 : 40);
    }
  }
  draw();

  return {
    gardenSlot: null,
    insightSlot,
    refresh: draw,
    setSettings(next) { options = { ...options, ...next }; },
    destroy() {
      dead = true;
      clearTimeout(timer);
      root.replaceChildren();
    },
  };
}
