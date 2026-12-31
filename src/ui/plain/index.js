// The plain screen: the state as text and every legal choice as a button. It
// shows what the controller says and nothing else, so it is also a small example
// of how to use the controller.
//
// Address: index.html?plain=1. Also: &seed= , &delay= (a computer player's pause
// in milliseconds), &rules= (a rules code such as rest-3+build-on).

import { FETES, GOODS, SIDES, TERRACES, VARIANTS, POINT_SOURCES, allViews, cardName, stored, variantsFromCode } from '../../engine/index.js';
import { createController } from '../../game/controller.js';
import { COLOURS } from '../../game/text.js';

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { data, ...rest } = props;
  Object.assign(node, rest);
  Object.assign(node.dataset, data ?? {});
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

const table = (head, rows) => el('table', {}, el('tr', {}, head.map((text) => el('th', {}, text))), rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, String(cell))))));

/** The set-up form, then the game. */
export function mountPlain(root) {
  const params = new URLSearchParams(location.search);
  const rules = variantsFromCode(params.get('rules'));
  const seats = [0, 1, 2, 3].map((seat) => el('select', { id: `seat${seat}` },
    [['human', 'Person'], ['bot', 'Computer (random)'], ...(seat > 1 ? [['none', 'Nobody']] : [])].map(([value, label]) => el('option', { value, selected: value === (seat ? (seat > 1 ? 'none' : 'bot') : 'human') }, label))));
  const seed = el('input', { id: 'seed', value: params.get('seed') ?? String(Date.now() % 1000000) });
  const switches = VARIANTS.map((one) => ({
    one,
    select: el('select', { id: `rule-${one.code}` }, one.values.map((v) => el('option', { value: v.value, selected: v.value === rules[one.code] }, v.label))),
  }));
  const problem = el('p', { className: 'refusal', id: 'setup-problem' });
  const start = () => {
    try {
      const ctl = createController({
        seed: seed.value,
        players: seats.filter((one) => one.value !== 'none').map((one) => ({ type: one.value })),
        variants: Object.fromEntries(switches.map(({ one, select }) => [one.code, select.value])),
      });
      mountPlainGame(root, ctl, { botDelay: Number(params.get('delay') ?? 300), onNewGame: () => mountPlain(root) });
    } catch (error) { problem.textContent = error.message; }
  };
  root.replaceChildren(el('div', { className: 'setup' },
    el('h1', {}, 'Isola Bella'),
    el('p', {}, 'In development. This is the plain test screen.'),
    seats.map((select, seat) => el('label', {}, `Seat ${seat + 1} `, select)),
    el('label', {}, 'Game number ', seed),
    el('details', { open: params.has('rules') }, el('summary', {}, 'Playtest rules'),
      switches.map(({ one, select }) => el('label', { title: one.text }, `${one.label} `, select, el('small', {}, ` ${one.text}`)))),
    problem,
    el('button', { id: 'start', onclick: start }, 'Start')));
}

/** One game on the plain screen. */
export function mountPlainGame(root, ctl, { botDelay = 300, onNewGame = null } = {}) {
  let refusal = '';
  let timer = null;
  const box = el('div', { className: 'game' });
  root.replaceChildren(box);

  function act(result) {
    refusal = result && !result.ok && result.reason ? result.reason.text : '';
    render();
    clearTimeout(timer);
    if (ctl.waitingFor === 'bot') timer = setTimeout(() => act(ctl.playBot()), botDelay);
  }

  function button(choice) {
    const blocked = Boolean(choice.reason);
    return el('button', {
      data: { id: choice.id, kind: choice.type },
      onclick: () => act(ctl.choose(choice.id)),
      onmouseenter: () => showPreview(choice.id),
      onfocus: () => showPreview(choice.id),
      ariaDisabled: blocked ? 'true' : null,
    }, choice.label, el('small', {}, blocked ? choice.reason.text : choice.detail));
  }

  function showPreview(id) {
    const node = box.querySelector('#preview');
    if (!node || ctl.waitingFor !== 'human') return;
    const seen = ctl.preview(id);
    node.textContent = seen.ok ? `${seen.text || 'Nothing changes yet.'}${seen.turnEnds ? ' Your turn ends.' : ''}` : seen.reason.text;
  }

  const name = (seat) => (seat === null ? '' : seat === -1 ? 'the Count' : ctl.seats[seat].name);

  function board() {
    const { state, config } = ctl;
    const views = allViews(state);
    const forecast = ctl.forecast();
    const spaces = (list, side, terrace, show) => list.filter((one) => one.side === side && one.terrace === terrace).map(show).join(' | ');
    return el('div', {}, SIDES.map((side, i) => el('section', {},
      el('h3', {}, `${side.name}: view ${views[i]}`),
      el('p', {}, `Gives ${GOODS[config.sides[i].gives]}, charges ${GOODS[config.sides[i].charges]}. Boat to ${config.sides[i].town}: ${state.boats[i]} of ${config.boatSize} ${GOODS[config.sides[i].gives]}.`),
      table(['Terrace', 'Plinths', 'Features', 'Landing stages', 'Admirer'], [2, 1, 0].map((terrace) => [
        TERRACES[terrace],
        spaces(config.plinths, i, terrace, (one) => {
          const owner = state.plinthOwner[one.index];
          if (owner === null) return `(${one.value})`;
          const scores = forecast.statues.find((row) => row.space === one.id);
          return `${name(owner)}${scores ? ` STATUE, ${scores.points} at a fête` : ''}`;
        }),
        spaces(config.features, i, terrace, (one) => (state.featureTile[one.index] ? `${config.tiles[state.featureTile[one.index]].name}, ${name(state.featureOwner[one.index])}` : '-')),
        spaces(config.stages, i, terrace, (one) => `${one.number}: ${state.stageOwner[one.index] === null ? '-' : name(state.stageOwner[one.index])}`),
        state.admirerUp[i * 3 + terrace] ? `${config.admirers[state.admirerUp[i * 3 + terrace]].name}: ${config.admirers[state.admirerUp[i * 3 + terrace]].text}` : 'none left',
      ])))));
  }

  function players() {
    const { state, config } = ctl;
    return table(['Player', 'Points', 'Soil', 'Marble', 'Grain', 'Timber', 'Ducats', 'Stored', 'Influence', 'Favour', 'Guest', 'Hand', 'Played', 'Peacocks', 'Pieces', 'Pennants', 'Tools', 'Admirers', 'Plants'], state.players.map((p) => [
      `${p.seat === ctl.seat ? '> ' : ''}${name(p.seat)} (${COLOURS[ctl.seats[p.seat].colour].animal})`, p.points, ...p.goods, p.ducats, stored(p), p.influence, p.favour,
      p.guest ? `after the ${SIDES[p.guest - 1].name}` : 'the gate',
      p.hand.map((card) => cardName(config, card)).join(', '),
      p.slots.map((slot, side) => (slot ? `${SIDES[side].name}: ${cardName(config, slot.card)}${slot.up ? '' : ' (down)'}` : null)).filter(Boolean).join(', '),
      p.peacocks.join(' '), `${p.plinths} plinths, ${p.statues} statues`, [0, 3, 6].map((i) => p.pennants.slice(i, i + 3).join('')).join(' '),
      p.tools.map((id) => config.tools[id].name).join(', '), p.admirers.map((id) => config.admirers[id].name).join(', '),
      p.plants.map((n, i) => (n ? `${n} ${config.plants[i].name}` : null)).filter(Boolean).join(', '),
    ]));
  }

  function shared() {
    const { state, config } = ctl;
    const sundial = ctl.sundial();
    return el('div', {},
      el('p', {}, sundial.name && state.phase === 'play' ? `Sundial: ${sundial.done} of ${sundial.of} Rests to the ${sundial.name}.` : state.phase === 'last' ? `Last turns, then the ${FETES[3].name}.` : ''),
      el('p', {}, `Features: ${state.display.map((row, t) => `${TERRACES[t]}: ${row.map((id) => (id ? `${config.tiles[id].name} (${config.tiles[id].text})` : 'gap')).join(' ')}`).join(' | ')}`),
      el('p', {}, `Nursery: ${state.nursery.map((id, i) => `${config.nurseryPrices[i]}: ${id ? config.plants[config.plantIndex[id]].name : '-'}`).join(', ')}`),
      el('p', {}, `Garden tools: ${state.toolsUp.map((id) => `${config.tools[id].name} (${config.tools[id].text})`).join(' ')}`),
      el('p', {}, `Favour tokens: ${state.tokens.map((step, i) => `${config.favourSteps[i]}: ${step.map((id) => config.tokens[id].name).join(', ') || 'none'}`).join(' | ')}`));
  }

  function render() {
    const { step } = ctl;
    const human = ctl.waitingFor === 'human';
    const log = el('div', { className: 'log', id: 'log' }, ctl.history.slice(-60).map((one) => el('p', {}, `${one.turn}. ${one.text}`)));
    const parts = [
      el('p', { className: 'prompt', id: 'prompt', data: { step: step.name, waiting: ctl.waitingFor, seat: step.seat ?? '' } }, step.prompt),
      el('p', { className: 'refusal', id: 'refusal', role: 'status' }, refusal),
      human ? el('div', { className: 'choices', id: 'choices' }, step.choices.map(button)) : null,
      human && step.extras.length ? el('div', { className: 'choices', id: 'extras' }, 'At any time: ', step.extras.map(button)) : null,
      human ? el('p', { id: 'preview', className: 'note' }, 'Point at a choice to see what it does.') : null,
      human ? el('details', {}, el('summary', {}, 'Not allowed now, and why'), el('div', { className: 'choices', id: 'blocked' }, step.blocked.map(button))) : null,
      el('div', { className: 'choices' },
        el('button', { id: 'undo', disabled: !ctl.canUndo, onclick: () => { ctl.undo(); act(); } }, 'Undo'),
        el('button', { id: 'undo-turn', disabled: !ctl.canUndo, onclick: () => { ctl.undoTurn(); act(); } }, 'Undo this turn'),
        el('button', { id: 'new', onclick: () => { clearTimeout(timer); onNewGame?.(); } }, 'New game')),
      ctl.phase === 'over' ? el('div', { id: 'result' }, el('h2', {}, 'Result'), table(['Rank', 'Player', 'Points', 'Statues', 'Favour', 'Points from'], ctl.standings().map((row) => [
        row.rank, row.name, row.points, row.statues, row.favour, Object.entries(row.sources).map(([key, n]) => `${POINT_SOURCES[key]} ${n}`).join(', ')]))) : null,
      el('p', {}, `Rules: ${ctl.rulesCode}`),
      players(), shared(), log, board(),
    ];
    box.replaceChildren(...parts.filter(Boolean));
    log.scrollTop = log.scrollHeight;
  }

  act();
}
