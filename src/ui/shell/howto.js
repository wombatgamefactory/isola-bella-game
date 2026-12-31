// How to play: nine short boxes in a panel over whatever is on screen.

import { getConfig } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { RULEBOOK_URL } from './config.js';
import { el, marks, openDialog } from './dom.js';
import { changedRules } from './model.js';

const box = (title, ...content) => el('section', { class: 'sh-how-box' }, el('h3', { class: 'ib-head' }, title), content);
const p = (...parts) => el('p', {}, parts);
const b = (text) => el('b', {}, text);
const row = (html, ...words) => el('div', { class: 'sh-how-row' }, marks(html), el('p', {}, words));

/** The nine boxes. Numbers that the rules data holds are taken from it. */
export function howToBoxes(config) {
  const { secondCardCost, helpMaxPerSide } = config.setup;
  // Favour is the least a statue scores, unless a playtest rule says otherwise.
  const floor = { floor: ' It never scores less than your favour.', floor6: ' It never scores less than your favour, counted up to 6.' }[config.variants.fete] ?? '';
  return [
    box('The race', p('Lay a plinth, then raise a statue on it. At each of four fêtes, every statue scores ', b('the view'), `: the numbers still uncovered on its side. Every new plinth covers one.${floor}`)),
    box('Your turn', p(`Play one card to one side of the garden, or Rest. A side is then shut to you until you Rest. For ${secondCardCost} Influence you can play a second card.`)),
    box('The price',
      row(M.plate('grain'), '1 of the good the side ', b('charges')),
      row(M.plate('marble'), 'and the card’s good: 1 on the Lower Terrace, 2 on the Middle, 3 on the Upper')),
    box('Gives and charges',
      row(M.gives('marble'), b('Gives:'), ' round, gold, plus. You take it with Gather and from bare plinths'),
      row(M.charges('grain'), b('Charges:'), ' square, red, minus. You pay it to build')),
    box('Bare plinths help', p(`Each of your plinths with no statue gives you 1 good when you play a card there, up to ${helpMaxPerSide}. Raise the statue and the help stops.`)),
    box('Boats', p('Goods you spend go on boats. A full boat sails and pays the landing stages on its route, far ones first.')),
    box('Face down: an Audience', p('Any card can be played face down for 3 Influence. You may then buy a plant, and give 3 goods for 1 favour.')),
    box('Rest', p(`After ${config.minCards} to 4 cards. Used columns pay you, your cards come back, and your guest walks one side for each card. The Sundial moves. When it is full, there is a fête.`)),
    box('The end', p('After the fourth Sundial, everyone else has one last turn. Then the Lemon Fête, your rare plants and your Ambassadors score. Most points wins.')),
  ];
}

/** `controller` is the game under the panel, or null. */
export function openHowTo({ controller = null, players = 4, variants = {}, onReport, still } = {}) {
  const config = controller?.config ?? getConfig(players, variants);
  const changed = changedRules(config.variants);
  return openDialog('sh-howto', 'How to play', () => [
    changed.length ? el('div', { class: 'sh-how-changed' },
      el('b', {}, `This game uses ${changed.length} playtest ${changed.length === 1 ? 'rule' : 'rules'}:`),
      el('ul', {}, changed.map((rule) => el('li', {}, el('b', {}, `${rule.label}: ${rule.valueLabel}. `), rule.text)))) : null,
    el('div', { class: 'sh-how' }, howToBoxes(config)),
    el('p', { class: 'sh-links' },
      RULEBOOK_URL ? el('a', { href: RULEBOOK_URL, target: '_blank', rel: 'noopener', 'data-action': 'rulebook' }, 'Rule book (PDF)') : null,
      onReport ? el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem') : null),
  ], { still });
}
