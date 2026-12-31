// What the table says: the prompt with its buttons, step by step, and the
// chooser panel for choices that have no place on the board. Pure: from the view
// to plain descriptions and markup.

import { stored } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { payChoices, sequenceOf, shownOption } from './frame.js';
import { jobNow, sameElements, verbOf } from './model.js';
import * as P from './panels.js';
import { peek } from './peek.js';
import { GOODS, esc, list, resultOf, shortSide } from './story.js';
import * as W from './view.js';

export const SPEED_WORDS = { step: 'Step', normal: 'Normal', fast: 'Fast', skip: 'Skip' };
const FETE_NAMES = ['Camellia', 'Rhododendron', 'Rose', 'Lemon'];

/** The longer words for the prompt's heading, by the step. */
const HEADINGS = {
  give: (x) => (x.job === 'swap' ? 'swap 3 goods for a ducat' : x.job === 'gift' ? 'give the Count any 3 goods for 1 favour' : 'give 1 good for the Ledger'),
  rewards: () => 'take which first?',
  anyGood: () => 'take any 1 good',
  plant: () => 'you may buy a rare plant',
  token: () => 'take a favour token',
  takeTool: () => 'take a garden tool',
  pennant: () => 'take a pennant',
  freeStatue: () => 'raise a free statue',
  freePlinth: () => 'lay a free plinth',
  offBoats: () => 'take 1 good off a boat',
  twice: () => 'use the Hourglass again?',
  boatsReady: () => 'a full boat is ready. Use a tool first?',
  discard: () => 'keep 8 goods: discard 1',
};
export const CHOOSER_STEPS = new Set(['pay', 'give', 'rewards', 'token', 'takeTool', 'pennant', 'discard']);
export const PHONE_CHOOSERS = new Set(['audience', 'plant', 'offBoats']);

const cardWords = (card) => ({ gather: 'Gather', lay: 'Lay a plinth', raise: 'Raise a statue', build: 'Build', feature: 'Add a feature', peacock: 'Release a peacock', landing: 'Build a landing stage' })[card] ?? 'Play';
const jobHeading = (job) => ({ lay: 'Lay a plinth: choose a marked space', raise: 'Raise a statue: choose a plinth', feature: 'Add a feature: choose a tile and a space', peacock: 'Release a peacock: choose an admirer', landing: 'Build a landing stage: choose one' })[job] ?? 'Choose';
const unNamed = (prompt) => prompt.replace(/^[^:]+: /, '').replace(/^\w/, (c) => c.toUpperCase());

function words(v, seat) {
  const you = v.name.you(seat);
  return { Who: you ? 'You' : esc(v.names[seat]), them: you ? 'you' : esc(v.names[seat]), you };
}

function headingFor(v, option, w) {
  const { config } = v;
  const prefix = w.you ? '' : `${w.Who}: `;
  const c = option.build ?? option.choice;
  if (c.type === 'play' && !c.up) return `${prefix}An Audience at the ${esc(config.sides[c.side].name)}?`;
  if (c.type === 'play') return `${prefix}Gather at the ${esc(config.sides[c.side].name)}?`;
  const side = esc(config.sides[c.side ?? option.side]?.name ?? '');
  const terrace = ['Lower', 'Middle', 'Upper'][c.terrace];
  if (c.job === 'lay') return `${prefix}Lay a plinth at the ${side}, ${terrace} Terrace?`;
  if (c.job === 'raise') return `${prefix}Raise a statue at the ${side}, ${terrace} Terrace?`;
  if (c.job === 'feature') return `${prefix}Add the ${esc(config.tiles[c.tile].name)} at the ${side}, ${terrace} Terrace?`;
  if (c.job === 'peacock') return `${prefix}Release a peacock for ${esc(config.admirers[c.admirer].name)}?`;
  if (c.job === 'landing') return `${prefix}Build stage ${c.number} to ${esc(config.sides[c.side].town)}?`;
  return `${prefix}${esc(c.label ?? '')}?`;
}

/** What brought the goods that are now too many, from the record of this turn. */
export function whyFull(v, seat) {
  const { ctl, names } = v;
  const you = v.name.you(seat);
  const turn = ctl.state.turn.number;
  const safe = names[seat].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boats = [];
  const other = [];
  for (const line of ctl.history) {
    if (line.turn !== turn) continue;
    if (line.type === 'boatSailed') {
      const boat = /^The boat to (\S+) sails with \d+ (\w+)\./.exec(line.text);
      const paid = new RegExp(`(?<![\\w-])${safe} gets (\\d+)`).exec(line.text);
      if (boat && paid) boats.push(`The ${boat[1]} boat paid ${you ? 'you' : names[seat]} ${paid[1]} ${boat[2]}.`);
    } else if (line.type === 'goods' && line.seat === seat) other.push(v.name.say(line.text));
  }
  return (boats.length ? boats : other.slice(-1)).join(' ');
}

/** What the swap on offer would leave still to discard: asked of the engine. */
export function swapOutcome(v) {
  const { ctl, config } = v;
  const swap = ctl.step.extras.find((e) => e.type === 'swap');
  if (!swap) return null;
  const give = peek(ctl, [swap]).next?.choices.find((c) => c.type === 'give');
  if (!give) return null;
  const after = peek(ctl, [swap, give]);
  const still = after.next?.name === 'discard' && after.next.seat === ctl.seat;
  const more = still ? stored(after.after.players[ctl.seat]) - config.setup.storehouseSize : 0;
  return `3 goods become 1 ducat: ${still ? `then discard ${more}` : 'nothing to discard'}`;
}

/** The storehouse is over its limit, perhaps on a rival's turn: whose, why, and both ways out. */
function fullStore(v, p, armed) {
  const { ctl, config, names } = v;
  const seat = ctl.seat;
  const you = v.name.you(seat);
  const whose = you ? 'Your' : `${esc(names[seat])}’s`;
  const have = stored(ctl.state.players[seat]);
  const size = config.setup.storehouseSize;
  const turn = ctl.turnSeat === seat ? '' : `It is ${esc(names[ctl.turnSeat])}’s turn. `;
  const why = whyFull(v, seat);
  p.crumb = '';
  p.wrap = true;
  p.heading = `${whose} storehouse is too full: discard ${have - size}`;
  const holds = `${you ? 'You have' : `${esc(names[seat])} has`} <b>${have} goods</b> and can keep <b>${size}</b>.`;
  const outcome = swapOutcome(v);
  const then = armed ? `${esc(armed.choice.label)}: the good is lost.` : outcome ? `Or swap first: ${outcome}.` : '';
  p.lines = [`${turn}${esc(why)} ${holds}`.trim(), then];
  if (outcome && !armed) p.buttons.push({ key: 'swap', label: 'Swap 3 for a ducat' });
}

function humanPrompt(v) {
  const { ctl, config, ui, model, names } = v;
  const step = ctl.step;
  const seat = ctl.seat;
  const player = ctl.state.players[seat];
  const w = words(v, seat);
  const p = { seat, lines: [], buttons: [], sr: step.prompt, crumb: '' };
  const option = shownOption(v);
  const armed = ui.armed && option && ui.armed.key === option.key ? option : null;
  const played = player.slots.filter(Boolean).length;
  const job = jobNow(ctl.state);
  const others = ctl.turnSeat !== seat;
  const has = (type) => step.choices.some((c) => c.type === type);
  const verb = (o) => verbOf(o.choice, { config, step: step.name, job: o.job ?? job });

  // the result of what is armed or pointed at
  let swapped = null;
  if (option) {
    const result = resultOf(ctl, sequenceOf(ctl, ui, option), v.context);
    swapped = result.lines.filter(Boolean)[0] ?? null;
    v.resultAll = result.all;
    p.lines = result.lines.filter(Boolean);
    if (!p.lines.length) p.lines = [esc(option.choice.type === 'end' ? 'Your turn ends.' : option.choice.detail || option.choice.label)];
    if (option.choice.type === 'end') p.lines.push('End turn cannot be undone.');
  }

  if (step.name === 'turn') {
    const second = ctl.state.turn.second;
    p.crumb = ui.card != null ? '1 Card › <b>2 Place</b> › 3 Finish' : '<b>1 Card</b> › 2 Place › 3 Finish';
    const rest = step.choices.find((c) => c.type === 'rest');
    if (ui.card != null && model.card != null) {
      const card = model.cardName;
      const open = model.sides.filter((s) => s.up).length;
      const places = { gather: 'where will you gather?', lay: 'choose a marked space', raise: 'choose a plinth of yours', build: 'choose a marked space', feature: 'choose a tile and a space', peacock: 'choose an admirer', landing: 'choose a landing stage' }[card];
      const who = w.you ? '' : `${w.Who}: `;
      p.heading = open ? `${who}${cardWords(card)}: ${places}` : `${who}${cardWords(card)}: face down only, for an Audience`;
      if (armed) p.heading = headingFor(v, armed, w);
      if (!option) {
        p.lines = [open ? `Open: ${model.sides.map((s, k) => (s.up ? shortSide(k) : null)).filter(Boolean).join(', ')}.` : 'Its job can’t be done on any side now.', model.sides.some((s) => s.down) ? 'Or play it face down, for an Audience.' : ''];
        if (model.hand[ui.card].swap) p.lines[1] = 'To pay, you must swap goods or use a tool first.';
      }
      p.buttons.push({ do: 'back', label: 'Back' });
    } else {
      const must = played >= 4;
      const whose = w.you ? 'Your turn' : `${w.Who}’s turn`;
      p.heading = second ? (w.you ? 'Play your second card' : `${w.Who}: play a second card`) : must ? `${w.Who} ${w.you ? 'have' : 'has'} played 4 cards: Rest` : rest ? `${whose}: play a card, or Rest` : `${whose}: play a card`;
      if (armed) p.heading = w.you ? 'Rest?' : `${w.Who}: Rest?`;
      if (!option) {
        p.lines = [must ? 'Take your cards back. Your columns pay and your guest walks.' : `Choose a card below. Cards since ${w.you ? 'your' : `${w.Who}’s`} last Rest: ${played}, and 4 at most.`,
          ctl.phase === 'last' ? '<b>Last turns.</b> Then the Lemon Fête.' : v.sundial.left <= 1 ? `<b class="tb-fete-word">${v.sundial.fete === 3 ? 'The next Rest starts the last turns.' : 'The next Rest brings the fête.'}</b>` : `Next fête in <b>${v.sundial.left}</b> Rests.`];
      }
    }
    if (rest) p.buttons.push({ key: 'b:rest', label: 'Rest', small: armed ? '' : `take back ${played} ${played === 1 ? 'card' : 'cards'}`, main: played >= 4 && !armed });
    else if (ui.card == null && !second && model.blocked.has('b:rest')) p.buttons.push({ key: 'b:rest', label: 'Rest', off: true });
  } else {
    p.crumb = '1 Card › 2 Place › <b>3 Finish</b>';
    // "Take a pennant", or "Loretta: take a pennant" when there are several people
    const said = HEADINGS[step.name]?.({ job });
    p.heading = said ? (w.you ? said[0].toUpperCase() + said.slice(1) : `${w.Who}: ${said}`) : esc(unNamed(step.prompt));
  }

  if (step.name === 'job') {
    p.crumb = '1 Card › <b>2 Place</b> › 3 Finish';
    p.heading = armed ? headingFor(v, armed, w) : `${w.you ? '' : `${w.Who}: `}${jobHeading(job)}`;
  }
  if (step.name === 'pay') {
    p.crumb = '1 Card › <b>2 Place</b> › 3 Finish';
    p.heading = `${w.you ? '' : `${w.Who}: `}${step.choices.length ? 'How will you pay?' : 'To pay, first swap goods or use a tool'}`;
  }
  if (step.name === 'audience') {
    p.crumb = 'Audience';
    const gained = ctl.history.slice(-6).reverse().map((h) => /gains (\d+) Influence \(the Audience\)/.exec(h.text)?.[1]).find(Boolean);
    p.heading = `The Count sees ${w.them}${gained ? `: +${gained} Influence` : ''}`;
    const gift = step.choices.find((c) => c.type === 'gift');
    const buy = step.choices.some((c) => c.type === 'plant');
    const may = [buy && 'buy a rare plant from the Nursery', gift && 'give 3 goods for 1 favour'].filter(Boolean);
    if (!option) p.lines = [may.length ? `${w.you ? 'You' : w.Who} may ${may.join(', and ')}.` : ''];
    p.buttons.push({ key: 'b:gift', html: `Give 3 goods ${M.favour({ label: 'for 1 favour' })}`, off: !gift });
    p.buttons.push({ key: 'b:done', label: 'Done', main: !armed });
  }
  if (step.name === 'more') {
    const ask = ctl.state.turn.rest || ctl.state.turn.second ? 'anything else?' : `play a second card, or end ${w.you ? 'your' : 'the'} turn`;
    p.heading = w.you ? ask[0].toUpperCase() + ask.slice(1) : `${w.Who}: ${ask}`;
    const second = step.choices.find((c) => c.type === 'second');
    const no = step.blocked.find((c) => c.type === 'second');
    if (!option) p.lines = [second ? `A second card costs ${M.influence(second.influence)}. ${w.you ? 'You have' : `${w.Who} has`} ${player.influence}.` : no ? esc(no.reason.text) : ''];
    if (second) p.buttons.push({ key: 'b:second', html: `Second card ${M.influence(second.influence, { label: `costs ${second.influence} Influence` })}` });
    p.buttons.push({ key: 'b:end', label: 'End turn', main: armed?.choice.type !== 'second' });
  }
  if (step.name === 'stroll') {
    p.crumb = 'Rest: collected › cards back › <b>stroll</b> › Sundial';
    p.heading = `${w.you ? 'Your' : `${w.Who}’s`} guest walks the ${esc(config.sides[player.guest].name)}. Make ${step.choices.filter((c) => c.type === 'stop').length > 1 ? 'one stop' : 'a stop'}?`;
    if (!option) p.lines = [step.choices.filter((c) => c.type === 'stop').map((c) => esc(`${c.label}: ${c.detail}`)).join(' ') || 'There is no stop to make here.'];
    p.buttons.push({ key: 'b:walkOn', label: 'No stop' });
  }
  if (step.name === 'walk') {
    p.heading = `How far will ${w.you ? 'your' : `${w.Who}’s`} guest walk?`;
    for (const c of step.choices.filter((x) => x.type === 'walk')) p.buttons.push({ key: `pick:${c.id}`, label: `${c.sides} ${c.sides === 1 ? 'side' : 'sides'}` });
    if (!option) p.lines = ['You stop once, on the last side you walk, for double.'];
  }
  if (step.name === 'anyGood') for (const c of step.choices) p.buttons.push({ key: `pick:${c.id}`, html: `${M.good(c.good, { label: '' })} ${GOODS[c.good]}`, cls: 'tb-goodbtn' });
  if (step.name === 'twice') p.buttons.push({ key: 'b:skip', label: 'No' }, { key: 'b:twice', label: 'Use it', main: !armed });
  if (step.name === 'boatsReady') p.buttons.push({ key: 'b:sail', label: 'Let it sail', main: !armed });
  if (step.name === 'discard') fullStore(v, p, armed);
  if (step.name === 'give' && job === 'swap' && stored(player) > config.setup.storehouseSize) {
    p.wrap = true;
    p.lines = [`${w.you ? 'You have' : `${w.Who} has`} <b>${stored(player)} goods</b> and can keep <b>${config.setup.storehouseSize}</b>.`,
      swapped ?? 'Swapped goods load no boat.'];
  }
  if (has('skip') && ['freeStatue', 'freePlinth', 'offBoats', 'plant'].includes(step.name)) p.buttons.push({ key: 'b:skip', label: verbOf({ type: 'skip' }, { step: step.name, config }) });
  if (step.name === 'rewards' && step.choices.length > 1) p.buttons.push({ do: 'all', label: 'In this order' });
  if (!p.lines.filter(Boolean).length) {
    if (step.name === 'freeStatue' || step.name === 'freePlinth') p.lines = ['Choose a marked space. If you don’t use it, you may get nothing.'];
    else p.lines = [others ? `On ${esc(names[ctl.turnSeat])}’s turn. ${esc(unNamed(step.prompt))}` : esc(unNamed(step.prompt))];
  }

  // In the walk-round view the columns are away: their buttons for the side in front come here.
  if (v.walkShown && model.card != null) {
    if (model.cardName === 'gather' && model.marks.has(`act:${v.facing}`)) p.buttons.push({ key: `act:${v.facing}`, label: 'Gather here' });
    if (model.marks.has(`aud:${v.facing}`)) p.buttons.push({ key: `aud:${v.facing}`, label: 'Audience here' });
  }
  // A garden tool whose own button is out of sight.
  for (const id of v.hiddenTools ?? []) p.buttons.push({ key: `tool:${id}`, label: `Use the ${config.tools[id].name}` });

  // The main button does what is armed. A prompt button that is itself armed
  // becomes it; otherwise it is added.
  if (armed) {
    const onButton = p.buttons.findIndex((b) => b.key && (model.marks.get(b.key) ?? []).includes(armed.key));
    p.buttons = p.buttons.map((b) => ({ ...b, main: false }));
    if (onButton >= 0) {
      const b = p.buttons[onButton];
      p.buttons[onButton] = { do: 'confirm', covers: b.key, label: b.label, html: b.html, main: true };
    } else p.buttons.push({ do: 'confirm', label: verb(armed), main: true });
    if (!p.buttons.some((b) => b.do === 'back')) p.buttons.unshift({ do: 'back', label: 'Back' });
  }
  if (v.canUndo && !armed && ui.card == null) p.buttons.unshift({ do: 'undo', label: 'Undo' });
  return p;
}

function beatPrompt(v) {
  const { beat, names, settings } = v;
  const seat = beat.seat ?? v.turnSeat ?? v.turnOf;
  const own = seat === v.viewer && v.sole;
  const lines = beat.lines.map((l) => l.text);
  const heading = lines[0] ? esc(lines[0]) : seat != null && !own ? `${esc(names[seat])}’s turn` : 'Your turn';
  const rest = lines.slice(1);
  const second = rest.length ? esc(rest.join(' ')) : beat.floats.length ? esc(beat.floats.map((f) => `${f.text} points`).join(', ')) : '';
  const buttons = [];
  if (settings.speed === 'step') buttons.push({ do: 'next', label: 'Next', main: true });
  buttons.push({ do: 'speed', label: `Speed: ${SPEED_WORDS[settings.speed]}` }, { do: 'skip', label: 'Skip' });
  return { seat, heading, lines: [second], buttons, wrap: true };
}

function fetePrompt(v) {
  const { fete, config, names, humans } = v;
  const name = FETE_NAMES[fete.index];
  const people = humans.length > 0;
  const walkOn = (label) => [{ do: 'fete-skip', label: 'Skip to result' }, { do: 'fete-next', label, main: true }];
  const whose = (s) => (v.name.you(s) ? 'Your' : `${esc(names[s])}’s`);
  if (fete.stage === 'side') {
    const mine = fete.statues.filter((s) => s.side === fete.side);
    const side = config.sides[fete.side];
    const scores = v.state.players.map((_, s) => [s, mine.filter((st) => st.seat === s).reduce((a, st) => a + st.points, 0)]).filter(([, n]) => n);
    const favoured = mine.find((s) => s.uses === 'favour');
    const passed = fete.passed.length ? `No statues at the ${list(fete.passed.map((k) => shortSide(k)))}. ` : '';
    const lines = [`${esc(passed)}<span class="ib-lab">View</span> <b>${fete.views[fete.side]}</b>. ${scores.map(([s, n]) => `${esc(v.name.who(s))} ${M.points(n)}`).join(' ')}`];
    if (favoured) lines.push(`${whose(favoured.seat)} favour is ${favoured.favour}, so ${v.name.you(favoured.seat) ? 'your' : 'the'} statue scores <b>${favoured.points}</b>.`);
    return { seat: null, heading: `The ${name} Fête: the guests reach the ${esc(side.name)}`, lines, buttons: people ? walkOn('Walk on') : [] };
  }
  if (fete.stage === 'favour') return { seat: null, heading: `The ${name} Fête: each player scores favour once`, lines: [v.state.players.map((_, s) => `${esc(v.name.who(s))} ${M.points(fete.favour[s])}`).join(' ')], buttons: people ? walkOn('See the result') : [] };
  const next = people ? [{ do: 'fete-next', label: 'Next', main: true }] : [];
  if (fete.stage === 'plants') return { seat: null, heading: 'Rare plants are scored', lines: ['Plants in sets: all different, or all the same.'], buttons: next };
  if (fete.stage === 'ambassadors') return { seat: null, heading: 'Ambassadors are scored', lines: ['Each scores for what their player has.'], buttons: next };
  const totals = fete.totals;
  const best = Math.max(...totals);
  const top = totals.map((n, s) => (n === best ? s : null)).filter((s) => s !== null);
  const who = top.length === totals.length ? 'Everyone' : list(top.map((s) => v.name.who(s)));
  const heading = best ? `${esc(who)} scored ${top.length > 1 ? '' : 'most: '}${best} at the ${name} Fête` : `No statues yet: the ${name} Fête scores nothing`;
  const lead = Math.max(...v.points);
  const leaders = v.points.map((n, s) => (n === lead ? s : null)).filter((s) => s !== null);
  const then = fete.index < 3 ? `The Sundial starts again. The ${FETE_NAMES[fete.index + 1]} Fête is next.` : 'The last fête is over.';
  return {
    seat: null, heading, lines: [then, leaders.length === 1 ? `${esc(v.name.who(leaders[0]))} ${v.name.you(leaders[0]) ? 'lead' : 'leads'} with ${lead}.` : `${esc(list(leaders.map((s) => v.name.who(s))))} share the lead.`],
    buttons: people ? [{ do: 'fete-again', label: 'See it again' }, { do: 'fete-next', label: fete.index < 3 ? 'Back to the game' : 'Next', main: true }] : [],
  };
}

export function promptFor(v) {
  const { ctl, names } = v;
  if (v.fete) return fetePrompt(v);
  if (v.beat) return beatPrompt(v);
  const seat = ctl.seat ?? ctl.turnSeat;
  if (ctl.phase === 'over') {
    const top = ctl.standings().filter((row) => row.rank === 1);
    const heading = top.length > 1 ? `${esc(list(top.map((r) => v.name.who(r.seat))))} share the win` : `${esc(v.name.who(top[0].seat))} ${v.name.you(top[0].seat) ? 'win' : 'wins'} with ${top[0].points} points`;
    return { seat: top[0].seat, heading, lines: ['The game is over.'], buttons: [] };
  }
  if (ctl.waitingFor === 'bot' || !v.model.human) return { seat, heading: `${esc(names[seat])} is choosing`, lines: [''], buttons: [] };
  return humanPrompt(v);
}

/* ---------- the chooser ---------- */

function payRow(v, seq, pay, extra) {
  const result = resultOf(v.ctl, seq, v.context);
  const goods = pay.goods.map((n, g) => (n ? `${M.good(g)}${n > 1 ? `×${n}` : ''}` : '')).join('') + (pay.ducats ? `${M.good('ducat')}${pay.ducats > 1 ? `×${pay.ducats}` : ''}` : '') + (pay.influence ? M.influence(pay.influence) : '');
  const sails = result.all.filter((line) => /sails/.test(line)).join(' ');
  const boats = result.all.filter((line) => /boat/i.test(line)).join(' ');
  return W.item(v, { ...extra, body: `<span class="tb-paywith">${goods}</span><span class="tb-paydoes">${esc(sails || boats || 'No boat is loaded.')}</span>` });
}

export function chooserFor(v) {
  const { ctl, config, ui, model } = v;
  if (v.fete || v.beat || !model.human) return null;
  const step = ctl.step;
  const option = ui.armed ? model.options.get(ui.armed.key) : null;
  // A real choice of payment, before anything is done.
  if (option && step.name !== 'pay') {
    const pays = payChoices(ctl, option);
    if (pays.length) {
      return {
        kind: 'pay', title: `${pays.length} ways to pay`, close: true,
        items: pays.map((pay, i) => payRow(v, [...sequenceOf(ctl, ui, option, false), pay], pay, { selected: i === ui.pay, data: `data-do="payrow:${i}"` })),
      };
    }
  }
  if (ui.chooser?.kind === 'admirers') {
    return { kind: 'admirers', title: `Admirers of the ${config.sides[ui.chooser.side].name}`, close: true, row: v.size === 'wide', items: [0, 1, 2].map((t) => W.admirerItem(v, ui.chooser.side, t)), note: 'An admirer works from your next chance on, once a turn.' };
  }
  if (ui.chooser?.kind === 'pick') {
    const options = sameElements(model, ui.chooser.key).filter((o) => !ui.tile || !o.choice.tile || o.choice.tile === ui.tile);
    return { kind: 'pick', title: 'Which one?', close: true, items: options.map((o) => W.item(v, { data: `data-do="opt:${esc(o.key)}"`, head: esc(o.choice.label), body: esc(o.choice.detail) })) };
  }
  const phone = v.size === 'phone';
  if (!CHOOSER_STEPS.has(step.name) && !(phone && PHONE_CHOOSERS.has(step.name))) return null;
  const items = [];
  const c = { kind: step.name, title: '', items, row: false };
  const one = (choice, extra) => W.item(v, { key: `pick:${choice.id}`, ...extra });
  const extras = () => step.extras.map((e) => `<button type="button" class="ib-btn ib-sm ${ui.armed?.key === e.id ? 'ib-act' : ''}" data-do="opt:${e.id}">${esc(e.label)}</button>`).join('');
  const plant = (t) => one(t, { head: esc(t.label), body: `${M.picture(P.plantArt(config, t.plant), { cls: 'tb-plantpic' })} ${esc(t.detail)}` });
  switch (step.name) {
    case 'pay':
      c.title = step.choices.length ? `${step.choices.length} ${step.choices.length === 1 ? 'way' : 'ways'} to pay` : 'You can’t pay yet';
      items.push(...step.choices.map((pay) => payRow(v, [pay], pay, { key: `pick:${pay.id}` })));
      c.extra = extras();
      if (!step.choices.length) c.note = esc(step.blocked.find((b) => b.type === 'pay')?.reason.text ?? 'Swap goods or use a tool.');
      break;
    case 'give': {
      const give = step.choices.filter((x) => x.type === 'give');
      const job = jobNow(ctl.state);
      c.title = job === 'swap' ? 'Choose 3 goods to swap for a ducat' : job === 'gift' ? 'Choose 3 goods for the Count' : 'Choose 1 good for the Ledger';
      items.push(`<div class="tb-gives-row" data-covers="give">${W.giveBody(v, give, ui.give)}</div>`);
      c.note = job === 'swap' ? 'Swapped goods load no boat.' : 'Goods given load their boats.';
      break;
    }
    case 'rewards': c.title = 'Which reward first?'; items.push(...step.choices.map((r) => one(r, { head: esc(r.label), body: esc(r.detail || 'A reward') }))); break;
    case 'token': c.title = 'Take a favour token'; items.push(...step.choices.map((t) => one(t, { head: esc(t.label), body: `<span class="tb-gl">${M.reward(config.tokens[t.token].effect, config.tokens[t.token].amount)}</span>${esc(t.detail)}` }))); break;
    case 'takeTool': c.title = 'Take a garden tool'; c.row = v.size === 'wide'; items.push(...step.choices.map((t) => one(t, { head: esc(t.label), body: `<span class="tb-gl">${P.toolShort(config.tools[t.tool])}</span>${esc(t.detail)}` }))); break;
    case 'pennant': {
      c.title = 'Your pennant grid';
      const cells = Array.from({ length: 9 }, (_, i) => {
        const choice = step.choices.find((x) => x.cell === i);
        if (!choice) return '<span class="tb-pick-none">taken</span>';
        return one(choice, { head: `Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}`, body: esc(choice.detail) });
      });
      items.push(`<div class="tb-pennants">${cells.join('')}</div>`);
      break;
    }
    case 'discard': {
      c.title = `${v.name.you(ctl.seat) ? 'Your' : `${v.names[ctl.seat]}’s`} storehouse: discard 1`;
      c.row = true;
      items.push(...step.choices.map((d) => one(d, { body: `${M.good(d.good, { label: '' })} ${esc(d.label)}` })));
      // the swap sits beside the discards, with what it would do, so that nobody loses goods by missing it
      const outcome = swapOutcome(v);
      if (outcome) items.push(W.item(v, { key: 'swap', head: `Or swap for a ducat ${M.good('ducat', { label: '' })}`, body: `<b>${esc(outcome)}</b>` }));
      break;
    }
    case 'audience':
      c.title = 'The Nursery';
      items.push(...step.choices.filter((x) => x.type === 'plant').map(plant));
      if (!items.length) return null;
      break;
    case 'plant': c.title = 'The Nursery'; items.push(...step.choices.filter((x) => x.type === 'plant').map(plant)); break;
    case 'offBoats': c.title = 'Which boat?'; items.push(...step.choices.filter((x) => x.type === 'offBoat').map((b) => one(b, { body: `${M.good(b.good, { label: '' })} ${esc(b.label)}` }))); break;
    default: return null;
  }
  return c;
}
