// The rule switches. This table drives the set-up panel, the tools and rules_code.
// The default of every switch is the rules, v1, exactly as written.
//
// code      short name, used in rules_code and in state.variants
// label     for the panel
// values    [{ value, label }]; the first is the default
// text      the changed rule in one sentence
// problem   a number that groups the switches that try the same thing
// rules     the rule numbers it changes
// players   only for these player counts (absent: all)
// details   the finer points, in full

const OFF = { value: 'off', label: 'Off' };
const ON = { value: 'on', label: 'On' };

export const VARIANTS = [
  {
    code: 'build', label: 'Two Build cards', values: [OFF, ON], default: 'off', problem: 1, rules: ['7.1', '7.3', '7.4'],
    text: 'Lay and Raise become two identical Build cards: lay a plinth, or raise a statue on your bare plinth.',
    details: 'You say whether you will lay or raise when you play the card face up, so the home side bonus is known at once. The hand is still six cards.',
  },
  {
    code: 'rest', label: 'Rest after', values: [{ value: '2', label: '2 to 4 cards' }, { value: '3', label: '3 or 4 cards' }], default: '2', problem: 2, rules: ['5.3', '14.3'],
    text: 'You may Rest only after 3 or 4 cards.',
    details: 'This also holds on a last turn.',
  },
  {
    code: 'guest', label: 'Your guest helps', values: [OFF, ON], default: 'off', problem: 3, rules: ['6.1', '12.5'],
    text: 'Your guest counts as one of your bare plinths for help on the side where it stands.',
    details: 'It stands on the side it walked last. At the gate, which is also where it is after the Harbour, it helps nowhere. Help is still at most 2 goods a side.',
  },
  {
    code: 'features', label: 'Better features', values: [OFF, ON], default: 'off', problem: 3, rules: ['7.8', '12.6'],
    text: 'Every feature gives 1 more good, Influence or point.',
    details: "The Count's features still give what is printed on them. Flower beds do not change.",
  },
  {
    code: 'fete', label: 'Favour at a fête', values: [
      { value: 'floor', label: 'The least a statue scores' },
      { value: 'floor6', label: 'The least a statue scores, up to 6', text: 'At a fête, each statue scores the view on its side, or its owner\'s favour if that is higher, but favour counts for at most 6.' },
      { value: 'once', label: 'Scored once by each player', text: 'At a fête, each statue scores only the view on its side. Then each player scores their favour once, with or without a statue.' },
    ], default: 'floor', problem: 4, rules: ['11.14', '13.3'],
    text: 'At a fête, favour counts for at most 6 for each statue; or each statue scores only the view and each player then scores their favour once.',
    details: 'How you gain favour, and its tokens, do not change.',
  },
  {
    code: 'height', label: 'Height bonus', values: [OFF, ON], default: 'off', problem: 5, rules: ['13.3'],
    text: 'At a fête, a statue scores 1 more on the Middle Terrace and 2 more on the Upper.',
    details: 'The bonus is added after the view and favour have been compared.',
  },
  {
    code: 'look', label: 'A statue sees', values: [{ value: 'side', label: 'Its whole side' }, { value: 'down', label: 'Its terrace and below' }], default: 'side', problem: 5, rules: ['3.6', '13.3'],
    text: 'A statue scores only the empty plinth spaces on its own terrace and those below.',
    details: 'The view markers still show the whole side.',
  },
  {
    code: 'walk', label: 'The stroll', values: [{ value: 'stops', label: 'A stop on every side' }, { value: 'split', label: 'Stop once, for double' }], default: 'stops', problem: 3, rules: ['12.1', '12.6'],
    text: 'Walk 1 side or more, up to the cards you took back, and make one stop, on the last side you walk, for double its reward.',
    details: 'Double means the reward twice; the 1 Influence for a stop that is not yours is paid once. The Lantern is unchanged. The Baron allows a second stop on that same side, also for double.',
  },
  {
    code: 'lay', label: 'Laying costs', values: [{ value: 'marble', label: 'Marble' }, { value: 'soil', label: 'Soil' }], default: 'marble', problem: 6, rules: ['6.4', '6.8', '7.1'],
    text: "The card's good for laying a plinth is soil, and its home side is the Orangery.",
    details: 'Raising a statue still costs marble and is at home at the Sculptors\' Yard.',
  },
  {
    code: 'stages', label: 'Landing stage points', values: [{ value: 'std', label: '1, 1, 1, 3, 3, 5' }, { value: 'near', label: '3, 2, 1, 4, 3, 5' }], default: 'std', problem: 6, rules: ['7.7'],
    text: 'Stages near the garden score more: 3, 2, 1, 4, 3 and 5 points for spaces 1 to 6.',
    details: 'Prices do not change.',
  },
  {
    code: 'filler', label: 'Filling a boat pays', values: [{ value: 'off', label: 'Nothing' }, { value: 'on', label: '1 good' }], default: 'off', problem: 6, rules: ['9.4'],
    text: 'When a boat sails on your turn, first take 1 good from it.',
    details: 'It counts for every boat that sails on your turn, including one filled by a garden tool. The rest is then unloaded as usual.',
  },
  {
    code: 'tools', label: 'Garden tool with', values: [{ value: 'second', label: 'The second peacock' }, { value: 'first', label: 'The first peacock' }], default: 'second', problem: 7, rules: ['10.2', '10.3'],
    text: 'Take a garden tool when the first peacock leaves a column.',
    details: '"Any 1 good" at a Rest moves under the second peacock, beside the reward already there.',
  },
  {
    code: 'yard', label: 'Yard admirers work', values: [{ value: 'both', label: 'When you lay or raise' }, { value: 'raise', label: 'When you raise only' }], default: 'both', problem: 7, rules: ['11.4'],
    text: "The Sculptors' Yard admirers work only when you raise a statue, and the Bird Keeper scores 4 points.",
    details: 'This is the Stonecutter, the Carter, the Sketching Student and the Dowager. The Cavalier and the Austrian Ambassador do not change.',
  },
  {
    code: 'sundial', label: 'The Sundial', values: [{ value: 'std', label: 'Moves at every Rest' }, { value: 'turns', label: 'Players must alternate' }], default: 'std', problem: 8, rules: ['12.1', '12.4', '13.1'], players: [2],
    text: 'With two players, a Rest moves the Sundial only if the other player moved it last.',
    details: 'The first Rest always moves it. A fête does not reset this.',
  },
];

const BY_CODE = Object.fromEntries(VARIANTS.map((one) => [one.code, one]));

export const DEFAULT_VARIANTS = Object.freeze(Object.fromEntries(VARIANTS.map((one) => [one.code, one.default])));

/** Fills in the defaults. Throws on an unknown switch, an unknown value or an impossible combination. */
export function resolveVariants(chosen = {}, players = null) {
  const out = { ...DEFAULT_VARIANTS };
  for (const [code, value] of Object.entries(chosen ?? {})) {
    const variant = Object.hasOwn(BY_CODE, code) ? BY_CODE[code] : null;
    if (!variant) throw new Error(`Unknown rule switch "${code}".`);
    if (!variant.values.some((one) => one.value === value)) {
      throw new Error(`The rule switch "${code}" can't be ${JSON.stringify(value)}. It can be ${variant.values.map((one) => `"${one.value}"`).join(' or ')}.`);
    }
    if (value !== variant.default && variant.players && players !== null && !variant.players.includes(players)) {
      throw new Error(`The rule switch "${code}" is only for ${variant.players.join(' or ')} players, not ${players}.`);
    }
    out[code] = value;
  }
  return out;
}

/** 'std' for the rules as written, or the changed switches: 'build-on+rest-3'. */
export function rulesCode(variants = {}) {
  const changed = VARIANTS.filter((one) => (variants[one.code] ?? one.default) !== one.default);
  return changed.length ? changed.map((one) => `${one.code}-${variants[one.code]}`).join('+') : 'std';
}

/** The reverse of rulesCode. Throws on anything it does not know. */
export function variantsFromCode(code) {
  if (!code || code === 'std') return { ...DEFAULT_VARIANTS };
  return resolveVariants(Object.fromEntries(code.split('+').map((part) => {
    const cut = part.indexOf('-');
    return [part.slice(0, cut), part.slice(cut + 1)];
  })));
}
