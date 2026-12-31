// What the screens show, worked out without a page: the set-up, the rule
// switches, the settings and the words of the end screen.

import { DEFAULT_NAMES } from '../../game/text.js';
import { DEFAULT_VARIANTS, VARIANTS } from '../../engine/index.js';

export const COLOURS = ['stag', 'hare', 'fox', 'hound'];
export const PLAYER_COUNTS = [2, 3, 4];
export const LEVELS = ['easy', 'medium', 'hard'];
export const WHO = ['human', ...LEVELS];
export const NAME_LENGTH = 16;
export const SPEEDS = ['step', 'normal', 'fast', 'skip'];
/** How often the game stops to offer swaps and garden tools: the controller's setPause. */
export const PAUSES = ['quick', 'normal', 'always'];

/* ---------- settings ---------- */

export function readSettings(stored) {
  return {
    speed: SPEEDS.includes(stored?.speed) ? stored.speed : 'normal',
    reducedMotion: stored?.reducedMotion === true,
    firstPress: stored?.firstPress === true,
    pause: PAUSES.includes(stored?.pause) ? stored.pause : 'normal',
  };
}

/* ---------- set-up ---------- */

export function defaultSetup() {
  return {
    players: 4,
    seats: COLOURS.map((colour, seat) => ({ colour, name: '', who: seat ? 'medium' : 'human' })),
    variants: {},
  };
}

/** A stored set-up made safe: anything unknown gives the default. */
export function readSetup(stored) {
  const setup = defaultSetup();
  if (!stored || typeof stored !== 'object') return setup;
  if (PLAYER_COUNTS.includes(stored.players)) setup.players = stored.players;
  const seats = Array.isArray(stored.seats) ? stored.seats : [];
  const colours = seats.map((one) => one?.colour);
  const coloursFine = colours.length === 4 && COLOURS.every((colour) => colours.includes(colour));
  setup.seats.forEach((seat, i) => {
    const from = seats[i];
    if (!from) return;
    if (coloursFine) seat.colour = from.colour;
    if (typeof from.name === 'string') seat.name = from.name.slice(0, NAME_LENGTH);
    if (WHO.includes(from.who)) seat.who = from.who;
  });
  for (const variant of VARIANTS) {
    const value = stored.variants?.[variant.code];
    if (value !== variant.default && variant.values.some((one) => one.value === value)) setup.variants[variant.code] = value;
  }
  return setup;
}

/** The names the seats in play will have. An empty name is filled in. */
export function seatNames(setup) {
  const seats = setup.seats.slice(0, setup.players);
  const typed = seats.map((seat) => seat.name.trim());
  const free = DEFAULT_NAMES.filter((name) => !typed.some((one) => one.toLowerCase() === name.toLowerCase()));
  let people = 0;
  return seats.map((seat, i) => {
    if (seat.who === 'human') people += 1;
    if (typed[i]) return typed[i];
    if (seat.who === 'human') return people === 1 ? 'Player' : `Player ${people}`;
    return free.shift();
  });
}

/** Gives a seat an animal; whoever had it takes the seat's old one. */
export function chooseColour(setup, seat, colour) {
  const other = setup.seats.find((one) => one.colour === colour);
  if (other) other.colour = setup.seats[seat].colour;
  setup.seats[seat].colour = colour;
}

export function playersFor(setup) {
  const names = seatNames(setup);
  return setup.seats.slice(0, setup.players).map((seat, i) => ({
    type: seat.who === 'human' ? 'human' : 'bot',
    name: names[i],
    colour: seat.colour,
    ...(seat.who === 'human' ? {} : { level: seat.who }),
  }));
}

/** The set-up that would start a game like this one again. */
export function setupFrom(seats, variants) {
  const spare = COLOURS.filter((colour) => !seats.some((seat) => seat.colour === colour));
  return readSetup({
    players: seats.length,
    seats: [
      ...seats.map((seat) => ({ colour: seat.colour, name: seat.name, who: seat.type === 'human' ? 'human' : seat.level })),
      ...spare.map((colour) => ({ colour, name: '', who: 'medium' })),
    ],
    variants,
  });
}

/* ---------- rule switches ---------- */

export const applies = (variant, players) => !variant.players || variant.players.includes(players);

/** The switches that will be used: those changed that work at this player count. */
export function variantsFor(setup) {
  return Object.fromEntries(VARIANTS
    .filter((one) => applies(one, setup.players) && (setup.variants[one.code] ?? one.default) !== one.default)
    .map((one) => [one.code, setup.variants[one.code]]));
}

export function setVariant(setup, code, value) {
  if (value === DEFAULT_VARIANTS[code]) delete setup.variants[code];
  else setup.variants[code] = value;
}

/** The changed switches with their words, from the codes and values in use. */
export function changedRules(values) {
  return VARIANTS.filter((one) => values[one.code] !== undefined && values[one.code] !== one.default).map((one) => {
    const value = one.values.find((each) => each.value === values[one.code]);
    return { code: one.code, label: one.label, valueLabel: value.label, text: value.text ?? one.text, details: one.details };
  });
}

/* ---------- the end screen ---------- */

export const SOURCE_ROWS = [
  ['Plinths', ['plinths']],
  ['Fêtes', ['camellia', 'rhododendron', 'rose', 'lemon']],
  ['Favour at fêtes', ['favour'], true],
  ['Landing stages', ['stages']],
  ['Workshop, at a Rest', ['workshop']],
  ['Admirers', ['admirers']],
  ['Features', ['features']],
  ['Pennant lines', ['pennants']],
  ['Favour tokens', ['tokens']],
  ['Garden tools', ['tools']],
  ['Instead of a piece or tool', ['spare'], true],
  ['Rare plants', ['plants']],
  ['Ambassadors', ['ambassadors']],
];

/** Rows of the points table: [{ label, values: [by row of standings] }]. Rare rows show only if used. */
export function sourceRows(standings) {
  return SOURCE_ROWS.map(([label, keys, rare]) => ({
    label,
    rare: Boolean(rare),
    values: standings.map((row) => keys.reduce((sum, key) => sum + (row.sources[key] ?? 0), 0)),
  })).filter((row) => !row.rare || row.values.some(Boolean));
}

const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const points = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

/** The heading and the line under it. `humans` is the seats played by people. */
export function resultText(standings, humans) {
  const you = humans.length === 1 ? humans[0] : null;
  const who = (row) => (row.seat === you ? 'You' : row.name);
  const winners = standings.filter((row) => row.rank === 1);
  const [first] = standings;
  const second = standings[winners.length];
  let heading;
  let tie = '';
  if (winners.length > 1) heading = `${list(winners.map(who))} share the win`;
  else {
    const name = who(first);
    const verb = name === 'You' ? 'win' : 'wins';
    if (second && second.points === first.points) {
      const statues = first.statues !== second.statues;
      heading = `${name} ${verb} on ${statues ? 'statues' : 'favour'}`;
      const [a, b] = statues ? [first.statues, second.statues] : [first.favour, second.favour];
      tie = `${name} and ${who(second)} both have ${points(first.points)}. ${statues ? 'Statues standing' : 'Favour'}: ${a} to ${b}.`;
    } else heading = second ? `${name} ${verb} by ${points(first.points - second.points)}` : `${name} ${verb}`;
  }
  const order = `${standings.map((row) => `${who(row)} ${row.points}`).join(', ')}.`;
  return { heading, order, tie, rule: 'Ties go to most statues, then most favour.' };
}
