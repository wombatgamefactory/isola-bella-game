// What can be pressed now, and what each press would choose. It turns the
// controller's choices into "options" (a run of choices) and ties each option to
// the things on the screen, by element key. No rules are worked out here: the
// choices, their reasons and their results all come from the controller and the
// engine's look-ahead.
//
// Element keys:
//   sp:<space>  fs:<space>  ls:<space>      plinth, feature and landing spaces
//   adm:<id>    tile:<terrace>:<id>         admirers, features on offer
//   act:<side>  aud:<side>                  the two buttons in your column
//   card:<i>    b:<type>                    your hand, the buttons of the prompt
//   nur:<slot>  shop:<tool>  tool:<tool>    Nursery, tools on offer, your tools
//   boat:<side> walk:<side>  swap           boats, the Promenade, the swap button
//   store:<g>   pen:<cell>   tok:<id>       storehouse, pennant grid, favour tokens
//   pick:<optionKey>                        a row or button in a chooser panel

import { dressOn, peek } from './peek.js';

const GOODS = ['soil', 'marble', 'grain', 'timber'];

export const keyOf = (seq) => seq.map((c) => c.id).join('>');

/** The elements a choice sits on. `guest` is the side the player's guest walks next. */
export function elementsOf(choice, { guest = 0 } = {}) {
  const spaces = choice.space ? [choice.space, ...(choice.alsoSpaces ?? [])] : [];
  switch (choice.type) {
    case 'build':
      if (choice.job === 'peacock') return [`adm:${choice.admirer}`];
      if (choice.job === 'landing') return spaces.map((id) => `ls:${id}`);
      if (choice.job === 'feature') return spaces.map((id) => `fs:${id}`);
      return spaces.map((id) => `sp:${id}`);
    case 'freeStatue': case 'freePlinth': return spaces.map((id) => `sp:${id}`);
    case 'stop': return [`fs:${choice.space}`];
    case 'plant': return [`nur:${choice.slot}`];
    case 'takeTool': return [`shop:${choice.tool}`];
    case 'tool': return [`tool:${choice.tool}`];
    case 'swap': return ['swap'];
    case 'offBoat': return [`boat:${choice.side}`];
    case 'walk': return [`walk:${(guest + choice.sides - 1) % 4}`];
    case 'discard': return [`store:${choice.good}`];
    case 'pennant': return [`pen:${choice.cell}`];
    case 'token': return [`tok:${choice.token}`];
    case 'rest': case 'end': case 'second': case 'gift': case 'done': case 'skip': case 'sail': case 'walkOn': case 'twice':
      return [`b:${choice.type}`];
    default: return [];
  }
}

const SKIP_WORDS = { plant: 'No plant', freeStatue: 'Don’t use it', freePlinth: 'Don’t use it', offBoats: 'That is enough', twice: 'No' };

/** What the main button says for a choice. */
export function verbOf(choice, { config, step = '', job = '' } = {}) {
  const plant = (id) => config.plants[config.plantIndex[id]].name.toLowerCase();
  switch (choice.type) {
    case 'play':
      if (!choice.up) return 'Have an Audience';
      return { gather: 'Gather', lay: 'Lay it', raise: 'Raise it', feature: 'Add it', peacock: 'Take this admirer', landing: 'Build it' }[choice.as ?? choice.card] ?? 'Play it';
    case 'build': return { lay: 'Lay it', raise: 'Raise it', feature: 'Add it', peacock: 'Take this admirer', landing: 'Build it' }[choice.job];
    case 'pay': return { lay: 'Pay and lay it', raise: 'Pay and raise it', feature: 'Pay and add it', peacock: 'Pay and take the admirer', landing: 'Pay and build it' }[job] ?? 'Pay';
    case 'rest': return 'Rest';
    case 'end': return 'End turn';
    case 'second': return 'Second card';
    case 'gift': return 'Give 3 goods';
    case 'done': return 'Done';
    case 'give': return job === 'swap' ? 'Swap them' : 'Give them';
    case 'take': return 'Take this first';
    case 'good': return `Take 1 ${GOODS[choice.good]}`;
    case 'plant': return choice.price ? `Buy the ${plant(choice.plant)} for ${choice.price}` : `Take the ${plant(choice.plant)}`;
    case 'token': return 'Take it';
    case 'takeTool': return `Take the ${config.tools[choice.tool].name}`;
    case 'tool': return `Use the ${config.tools[choice.tool].name}`;
    case 'swap': return 'Swap';
    case 'pennant': return 'Take it';
    case 'freeStatue': return 'Raise it';
    case 'freePlinth': return 'Lay it';
    case 'offBoat': return `Take 1 ${GOODS[choice.good]}`;
    case 'walk': return `Walk ${choice.sides} ${choice.sides === 1 ? 'side' : 'sides'}`;
    case 'stop': return `Stop at the ${config.tiles[choice.tile].name.toLowerCase()}`;
    case 'walkOn': return 'No stop';
    case 'twice': return 'Use it';
    case 'skip': return SKIP_WORDS[step] ?? 'No, thank you';
    case 'sail': return 'Let it sail';
    case 'discard': return choice.good === 'ducat' ? 'Discard a ducat' : `Discard ${GOODS[choice.good]}`;
    default: return choice.label ?? 'Do it';
  }
}

function collector() {
  const options = new Map();
  const marks = new Map();
  const blocked = new Map();
  return {
    options, marks, blocked,
    add(seq, elements, extra = {}) {
      const key = keyOf(seq);
      const option = options.get(key) ?? { key, seq, choice: seq.at(-1), elements: [], ...extra };
      options.set(key, option);
      for (const el of elements) {
        if (!option.elements.includes(el)) option.elements.push(el);
        const list = marks.get(el) ?? [];
        if (!list.includes(key)) list.push(key);
        marks.set(el, list);
      }
      return option;
    },
    block(el, text) { if (text && !blocked.has(el)) blocked.set(el, text); },
  };
}

/** The job that the question of this state is about, for the words on the button. */
export function jobNow(state) {
  const frame = state.stack.at(-1);
  if (!frame) return '';
  if (frame.k === 'give') return frame.purpose;
  if (frame.job) return frame.job;
  const slot = state.turn.side != null ? state.players[frame.seat].slots[state.turn.side] : null;
  return slot?.as ?? '';
}

/**
 * The hand as it looks to a seat: one entry for each card of the set, saying
 * whether it is still held and, if not, where it went.
 */
export function handOf(state, config, seat) {
  const player = state.players[seat];
  const held = {};
  for (const card of player.hand) held[card] = (held[card] ?? 0) + 1;
  const played = {};
  player.slots.forEach((slot, side) => { if (slot) (played[slot.card] ??= []).push({ side, up: slot.up }); });
  return config.hand.map((card, index) => {
    if (held[card]) { held[card] -= 1; return { index, card, inHand: true }; }
    const at = played[card]?.shift() ?? null;
    return { index, card, inHand: false, side: at?.side ?? null, up: at?.up ?? true };
  });
}

/** For each card held: the sides where its job can be done, and the sides open to it at all. */
export function cardSides(choices, card) {
  const mine = choices.filter((c) => c.type === 'play' && c.card === card);
  return { up: [...new Set(mine.filter((c) => c.up).map((c) => c.side))], down: mine.filter((c) => !c.up).map((c) => c.side), all: mine };
}

/** True if every way of doing this card's job first needs a swap or a garden tool. */
export function needsSwap(ctl, ups) {
  if (!ups.length) return false;
  return ups.every((play) => {
    const first = peek(ctl, [play]);
    if (first.next?.name === 'pay') return first.next.choices.length === 0;
    if (first.next?.name !== 'job') return false;
    return first.next.choices.every((build) => {
      const after = peek(ctl, [play, build]);
      return after.next?.name === 'pay' && after.next.choices.length === 0;
    });
  });
}

/** The options of the card chosen at the start of a turn: every place on every open side. */
function cardOptions(ctl, out, card, config) {
  const { step } = ctl;
  const guest = ctl.state.players[ctl.seat].guest;
  const prices = [0, 1, 2, 3].map(() => [null, null, null]);
  const sides = [0, 1, 2, 3].map(() => ({ up: false, down: false, options: [], choose: false }));

  for (const blocked of step.blocked.filter((one) => one.type === 'play' && one.card === card)) {
    out.block(blocked.up ? `act:${blocked.side}` : `aud:${blocked.side}`, blocked.reason.text);
  }
  for (const play of step.choices.filter((one) => one.type === 'play' && one.card === card)) {
    const side = play.side;
    if (!play.up) {
      out.add([play], [`aud:${side}`], { side, job: 'audience' });
      sides[side].down = true;
      continue;
    }
    sides[side].up = true;
    const job = play.as ?? play.card;
    const first = peek(ctl, [play]);
    const note = (build) => {
      if (build.price && prices[side][build.terrace] === null) prices[side][build.terrace] = { price: build.price, influence: build.influence };
    };
    if (first.next?.name === 'job' && first.next.seat === ctl.seat) {
      for (const build of first.next.choices) {
        note(build);
        sides[side].options.push(out.add([play, build], elementsOf(build, { guest }), { side, job }).key);
        if (job === 'feature') {
          const option = out.options.get(keyOf([play, build]));
          const tile = `tile:${build.terrace}:${build.tile}`;
          if (!option.elements.includes(tile)) option.elements.push(tile);
          out.marks.set(tile, [...(out.marks.get(tile) ?? []), option.key]);
        }
      }
      for (const no of first.next.blocked.filter((one) => one.type === 'build')) {
        note(no);
        if (no.space || no.admirer) {
          for (const el of elementsOf(no, { guest })) out.block(el, no.reason.text);
          if (no.tile) out.block(`tile:${no.terrace}:${no.tile}`, no.reason.text);
        } else {
          // Nothing on this terrace: every empty place there gives the reason.
          const list = job === 'landing' ? config.stages : job === 'feature' ? config.features : config.plinths;
          const prefix = job === 'landing' ? 'ls' : job === 'feature' ? 'fs' : 'sp';
          if (job !== 'peacock') {
            for (const space of list.filter((s) => s.side === side && s.terrace === no.terrace)) out.block(`${prefix}:${space.id}`, no.reason.text);
          } else {
            const admirer = ctl.state.admirerUp[side * 3 + no.terrace];
            if (admirer) out.block(`adm:${admirer}`, no.reason.text);
          }
        }
      }
    } else {
      // One way only, or a job with no target: the engine does the choosing.
      const auto = first.auto.find((one) => one.step === 'job');
      if (auto) {
        const build = dressOn(ctl.state, auto.choice);
        note(build);
        // Identical empty spaces are all marked. The one pressed goes with the card (see sequenceOf).
        const elements = elementsOf(build, { guest });
        if (job === 'feature') elements.push(`tile:${build.terrace}:${build.tile}`);
        sides[side].options.push(out.add([play], elements, { side, job, build }).key);
      } else {
        sides[side].options.push(out.add([play], [`act:${side}`], { side, job }).key);
      }
    }
  }

  // The button in a column: it does the thing if there is only one, else it asks which.
  sides.forEach((side, k) => {
    if (side.options.length !== 1) return;
    const option = out.options.get(side.options[0]);
    if (!option.elements.includes(`act:${k}`)) {
      option.elements.push(`act:${k}`);
      out.marks.set(`act:${k}`, [option.key]);
    }
  });
  return { sides, prices };
}

/**
 * The model of the present question. `ui` holds what the player has pointed out so
 * far: { card: index in the hand or null }.
 */
export function buildModel(ctl, ui = {}) {
  const config = ctl.config;
  const { step } = ctl;
  const out = collector();
  const human = ctl.waitingFor === 'human';
  const model = {
    name: step.name, seat: step.seat, human,
    options: out.options, marks: out.marks, blocked: out.blocked,
    hand: [], sides: null, prices: null, card: null, cardName: null,
  };
  if (!human || ctl.seat === null) return model;
  const state = ctl.state;
  const guest = state.players[ctl.seat].guest;
  const job = jobNow(state);

  for (const extra of step.extras) out.add([extra], elementsOf(extra));

  if (step.name === 'turn') {
    model.hand = handOf(state, config, ctl.seat).map((one) => {
      if (!one.inHand) return one;
      const sides = cardSides(step.choices, one.card);
      return { ...one, up: sides.up, down: sides.down, swap: needsSwap(ctl, sides.all.filter((c) => c.up)) };
    });
    const rest = step.choices.find((c) => c.type === 'rest');
    if (rest) out.add([rest], ['b:rest']);
    for (const no of step.blocked) {
      if (no.type === 'rest') out.block('b:rest', no.reason.text);
      if (no.type === 'swap') out.block('swap', no.reason.text);
      if (no.type === 'tool') out.block(`tool:${no.tool}`, no.reason.text);
    }
    const chosen = ui.card != null ? model.hand[ui.card] : null;
    if (chosen?.inHand) {
      model.card = ui.card;
      model.cardName = chosen.card;
      const { sides, prices } = cardOptions(ctl, out, chosen.card, config);
      model.sides = sides;
      model.prices = prices;
    }
    return model;
  }

  const blocked = step.blocked;
  for (const choice of step.choices) {
    const elements = elementsOf(choice, { guest });
    elements.push(`pick:${choice.id}`); // its row or button in a chooser
    if (choice.type === 'give') elements.push('give'); // built up one good at a time (data-covers)
    out.add([choice], elements);
    if (choice.job === 'feature') {
      const tile = `tile:${choice.terrace}:${choice.tile}`;
      out.add([choice], [tile]);
    }
  }
  for (const no of blocked) {
    if (no.type === 'build' && !no.space && !no.admirer) {
      const list = no.job === 'landing' ? config.stages : no.job === 'feature' ? config.features : config.plinths;
      const prefix = no.job === 'landing' ? 'ls' : no.job === 'feature' ? 'fs' : 'sp';
      for (const space of list.filter((s) => s.side === no.side && s.terrace === no.terrace)) out.block(`${prefix}:${space.id}`, no.reason.text);
    } else {
      for (const el of elementsOf(no, { guest })) out.block(el, no.reason.text);
      if (no.type === 'gift') out.block('b:gift', no.reason.text);
    }
  }
  if (step.name === 'job') {
    const builds = step.choices.filter((c) => c.type === 'build');
    const prices = [0, 1, 2, 3].map(() => [null, null, null]);
    for (const b of [...builds, ...blocked.filter((c) => c.type === 'build')]) {
      if (b.price && prices[b.side][b.terrace] === null) prices[b.side][b.terrace] = { price: b.price, influence: b.influence };
    }
    model.prices = prices;
    const side = builds[0]?.side ?? blocked.find((c) => c.type === 'build')?.side;
    if (side !== undefined) {
      model.sides = [0, 1, 2, 3].map((k) => ({ up: k === side, down: false, options: k === side ? builds.map((b) => b.id) : [] }));
      if (builds.length === 1) out.add([builds[0]], [`act:${side}`]);
    }
  }
  model.job = job;
  return model;
}

/** Words for an element with nothing to choose, when the player presses it. */
export function sameElements(model, key) {
  return (model.marks.get(key) ?? []).map((id) => model.options.get(id));
}

/** Choices of the present step that no option reaches through an element in `present`. */
export function unreached(model, choices, present) {
  const reached = new Set();
  for (const option of model.options.values()) {
    if (option.elements.some((el) => present.has(el))) for (const c of option.seq) reached.add(c.id);
  }
  return choices.filter((c) => !reached.has(c.id));
}
