// The first screen: the picture, the pitch, the seats and the Playtest rules.

import { ART, artUrl } from '../art.js';
import * as M from '../shared/marks.js';
import { CREDIT, PITCH, RULEBOOK_URL } from './config.js';
import { button, el, marks } from './dom.js';
import { COLOURS, NAME_LENGTH, PLAYER_COUNTS, chooseColour, seatNames, variantsFor } from './model.js';
import { rulesPanel } from './rules-panel.js';

/**
 * options: { setup, levels, saved: { words } | null, blocked, results, rulesOpen,
 *            onStart, onResume, onHelp, onReport, onSaveResults, onChange, onRulesOpen }
 */
export function landingPage({ setup, levels, saved, blocked, results, rulesOpen, onStart, onResume, onHelp, onReport, onSaveResults, onChange, onRulesOpen }) {
  const hero = artUrl('hero');
  const picture = () => el('div', {
    class: 'sh-hero', role: 'img', 'aria-label': 'The stepped garden of Isola Bella at dusk, on a lake with mountains behind',
    style: hero ? `background-image:url("${hero}")` : null,
  });
  const pitch = (where) => el('p', { class: `sh-pitch ${where}` }, PITCH);

  const counts = el('div', { class: 'sh-counts', role: 'group', 'aria-label': 'Players' });
  const seatsBox = el('div', { class: 'sh-seats' });
  let openPicker = null;

  const panel = rulesPanel({
    setup,
    open: rulesOpen,
    onToggle: (open) => { form.classList.toggle('sh-rules-open', open); onRulesOpen(open); },
    onChange: () => { startWords(); onChange(); },
  });

  const start = button('', () => onStart(setup), { 'data-action': 'start', class: saved ? '' : 'ib-main' });
  function startWords() {
    const n = Object.keys(variantsFor(setup)).length;
    start.textContent = n ? `Start with ${n} changed ${n === 1 ? 'rule' : 'rules'}` : 'Start the game';
  }

  function seatRow(seat, i, name) {
    const id = `sh-seat-${i}`;
    const picker = el('button', {
      type: 'button', class: `sh-animal ib-p-${seat.colour}`, 'data-action': 'animal', 'data-seat': i,
      'aria-label': `Seat ${i + 1}: ${M.playerInfo(seat.colour).animal} pieces. Change`, 'aria-expanded': String(openPicker === i),
      onclick: () => { openPicker = openPicker === i ? null : i; draw(); seatsBox.querySelector(`.sh-animal[data-seat="${i}"]`).focus(); },
    }, marks(`${M.picture(ART.statue(seat.colour))}${M.shape(seat.colour, { label: '' })}`));
    const input = el('input', {
      type: 'text', id: `${id}-name`, value: name, maxlength: NAME_LENGTH, autocomplete: 'off', spellcheck: 'false', 'aria-label': `Seat ${i + 1} name`,
      oninput: (event) => { seat.name = event.target.value; onChange(); },
      onchange: () => { seat.name = seat.name.trim(); draw(); onChange(); },
    });
    const who = el('select', {
      'aria-label': `Seat ${i + 1}: who plays`, 'data-seat': i,
      onchange: (event) => { seat.who = event.target.value; draw(); onChange(); seatsBox.querySelector(`select[data-seat="${i}"]`).focus(); },
    }, el('option', { value: 'human' }, 'Person'), levels.map((level) => el('option', { value: level.id, title: level.description || null }, `Computer: ${level.name}`)));
    who.value = seat.who;
    const animals = openPicker === i
      ? el('div', { class: 'sh-animals', role: 'group', 'aria-label': 'Choose an animal' }, COLOURS.map((colour) => el('button', {
        type: 'button', class: `sh-animal ib-p-${colour}`, 'data-colour': colour, 'aria-pressed': String(colour === seat.colour),
        'aria-label': M.playerInfo(colour).animal,
        onclick: () => { chooseColour(setup, i, colour); openPicker = null; draw(); onChange(); seatsBox.querySelector(`.sh-animal[data-seat="${i}"]`).focus(); },
      }, marks(`${M.picture(ART.statue(colour))}${M.shape(colour, { label: '' })}`))))
      : null;
    return el('div', { class: `sh-seat ib-p-${seat.colour}`, onkeydown: (event) => {
      if (event.key === 'Escape' && openPicker === i) { openPicker = null; draw(); seatsBox.querySelector(`.sh-animal[data-seat="${i}"]`).focus(); }
    } }, picker, input, who, animals);
  }

  function draw() {
    counts.replaceChildren(...PLAYER_COUNTS.map((n) => el('button', {
      type: 'button', class: `ib-btn${setup.players === n ? ' ib-main' : ''}`, 'aria-pressed': String(setup.players === n), 'data-players': n,
      onclick: () => { setup.players = n; draw(); panel.redraw(); startWords(); onChange(); counts.querySelector(`[data-players="${n}"]`).focus(); },
    }, `${n} players`)));
    const names = seatNames(setup);
    seatsBox.replaceChildren(...setup.seats.slice(0, setup.players).map((seat, i) => seatRow(seat, i, seat.name || names[i])));
  }
  draw();
  startWords();

  const carry = saved
    ? el('button', { type: 'button', class: 'ib-btn ib-main sh-carry', 'data-action': 'resume', onclick: onResume }, saved.words)
    : null;

  const form = el('div', { class: `sh-form${rulesOpen ? ' sh-rules-open' : ''}` },
    el('div', { class: 'sh-intro' }, el('span', { class: 'ib-dev' }, 'In development'), pitch('sh-pitch-form')),
    el('div', { class: 'sh-people' }, counts, seatsBox),
    panel.node,
    el('div', { class: 'sh-start' }, start, button('How to play', onHelp, { 'data-action': 'help' })),
    carry,
    blocked ? el('p', { class: 'sh-warn', role: 'status' }, 'Your browser is blocking storage, so games and settings are not kept after you close this page.') : null,
    el('footer', { class: 'sh-foot' },
      el('p', {}, CREDIT),
      el('p', { class: 'sh-links' },
        RULEBOOK_URL ? el('a', { href: RULEBOOK_URL, target: '_blank', rel: 'noopener', 'data-action': 'rulebook' }, 'Rule book (PDF)') : null,
        results ? el('button', { type: 'button', class: 'sh-link', 'data-action': 'save-results', onclick: onSaveResults }, `Save results (${results} ${results === 1 ? 'game' : 'games'})`) : null,
        el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem'))));

  const node = el('main', { class: 'sh-land' },
    el('h1', { class: 'ib-sr' }, 'Isola Bella'),
    el('div', { class: 'sh-art' }, picture(), pitch('sh-pitch-art')),
    form);
  return { node, onResize: () => panel.more() };
}
