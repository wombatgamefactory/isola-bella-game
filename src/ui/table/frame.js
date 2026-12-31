// The "view": everything the markup functions need for one drawing of the table.
// Pure, so that the tests can draw any position without a browser.

import { artUrl } from '../art.js';
import { handOf } from './model.js';
import { peek } from './peek.js';
import { namer } from './story.js';

export const emptyModel = (ctl) => ({
  name: ctl.step.name, human: false, options: new Map(), marks: new Map(), blocked: new Map(), sides: null, prices: null, card: null, hand: [],
});

export const freshUi = () => ({
  card: null, armed: null, pay: 0, tile: null, chooser: null, sheet: null, tab: 'nursery',
  cur: 0, walk: false, facing: 0, hover: null, give: [0, 0, 0, 0, 0], step: '', result: [],
});

/** The side an element key belongs to, or null. */
export function sideOfKey(config, key) {
  const [kind, id] = key.split(':');
  if (['act', 'aud', 'boat', 'walk', 'side'].includes(kind)) return Number(id);
  const spaces = kind === 'sp' ? config.plinths : kind === 'fs' ? config.features : kind === 'ls' ? config.stages : null;
  if (spaces) return spaces.find((s) => s.id === id)?.side ?? null;
  if (kind === 'adm') return config.admirers[id].side;
  return null;
}

/** The option that is armed, or pointed at with a mouse. */
export function shownOption(v) {
  const key = v.ui.armed?.key ?? v.ui.hover;
  return (key ? v.model.options.get(key) : null) ?? null;
}

/** The ways to pay that a run of choices would still have to pick between. */
export function payChoices(ctl, option) {
  if (option.choice.type === 'pay' || ['good', 'take', 'give'].includes(option.choice.type)) return [];
  const after = peek(ctl, option.seq);
  return after.next?.name === 'pay' && after.next.seat === ctl.seat ? after.next.choices : [];
}

/** The run of choices an option stands for, with the space clicked and the payment picked. */
export function sequenceOf(ctl, ui, option, withPay = true) {
  const space = ui.armed?.key === option.key ? ui.armed.space : null;
  const seq = option.seq.map((c) => {
    if (space && c.space !== space && c.alsoSpaces?.includes(space)) return { ...c, space, id: c.id.replace(c.space, space) };
    // A card that leaves one thing to build: the engine finishes it, on the space named here.
    if (space && c.type === 'play' && option.build?.alsoSpaces?.includes(space)) return { ...c, space };
    return c;
  });
  if (withPay) {
    const pays = payChoices(ctl, option);
    if (pays.length) seq.push(pays[Math.min(ui.pay, pays.length - 1)]);
  }
  return seq;
}

function applyArmed(v) {
  const option = shownOption(v);
  if (!option) return;
  const armed = v.ui.armed?.key === option.key;
  const p = peek(v.ctl, sequenceOf(v.ctl, v.ui, option));
  v.armed = armed ? { ...option, side: option.side ?? option.choice.side } : null;
  if (!armed) return;
  const placed = p.events.find((e) => ['plinthLaid', 'statueRaised', 'featureAdded', 'stageBuilt'].includes(e.type));
  const space = v.ui.armed.space ?? placed?.space ?? option.choice.space;
  for (const key of option.elements) {
    const id = key.slice(key.indexOf(':') + 1);
    if (!/^(sp|fs|ls):/.test(key) || id === space) v.chosen.add(key);
  }
  for (const e of p.events) {
    if (e.type === 'plinthLaid') v.ghosts.set(`sp:${e.space}`, { kind: 'plinth', seat: e.seat });
    if (e.type === 'statueRaised') v.ghosts.set(`sp:${e.space}`, { kind: 'statue', seat: e.seat });
    if (e.type === 'featureAdded') v.ghosts.set(`fs:${e.space}`, { kind: 'feature', seat: e.seat, tile: e.tile });
    if (e.type === 'stageBuilt') v.ghosts.set(`ls:${e.space}`, { kind: 'stage', seat: e.seat });
    if (e.type === 'viewChanged') { v.viewNext.set(e.side, e.to); v.hot.add(e.side); }
  }
}

function feteMarks(v) {
  const { fete } = v;
  if (!fete.done) {
    for (const statue of fete.statues) if (statue.side === fete.side) v.scores.set(statue.space, statue);
    v.hot.add(fete.side);
    v.sundial = { fete: fete.index, done: v.config.sundial[fete.index], of: v.config.sundial[fete.index], left: 0 };
  }
  const extra = (s) => (fete.done ? 0 : fete.statues.filter((st) => st.side <= fete.side && st.seat === s).reduce((a, st) => a + st.points, 0) + (fete.favourShown ? fete.favour[s] : 0));
  v.points = v.state.players.map((p, s) => p.points + extra(s));
}

/**
 * ctl, state (to draw), model, ui, viewer, humans, size, settings, beat (the step on
 * show), fete, unshown (events not yet shown), turnViews, since.
 */
export function frameView({ ctl, state, model, ui, viewer, humans, size, settings = {}, beat = null, fete = null, unshown = [], turnViews = null, since = [], turnOf = null, canUndo = false }) {
  const config = ctl.config;
  const names = ctl.seats.map((one) => one.name);
  const context = { names, viewer, sole: humans.length === 1 };
  const sundial = ctl.sundial();
  const shown = state === ctl.state ? sundial : {
    fete: state.sundial.fete, done: state.sundial.done, of: config.sundial[state.sundial.fete] ?? sundial.of, left: (config.sundial[state.sundial.fete] ?? 0) - state.sundial.done,
  };
  const toCome = fete ? [...(fete.done ? [] : fete.beat.events), ...fete.hold, ...unshown] : unshown;
  const hiddenLines = toCome.filter((e) => e.caption).length;
  const v = {
    ctl, config, state, model, ui, viewer, humans, sole: context.sole, names, seats: ctl.seats, name: namer(context), context, size, settings,
    beat, fete, turnOf, canUndo,
    sundial: shown,
    history: ctl.history.slice(0, ctl.history.length - hiddenLines),
    colour: (seat) => (seat === -1 || seat == null ? 'count' : ctl.seats[seat].colour),
    scene: (side) => artUrl(`scene-${['orangery', 'aviary', 'yard', 'harbour'][side]}`) ?? '',
    turnSeat: beat?.seat ?? (fete ? null : state.turn.seat),
    chosen: new Set(), now: new Set(), floats: [], ghosts: new Map(), scores: new Map(),
    viewWas: new Map(), viewNext: new Map(), hot: new Set(), needSwap: new Set(), litSides: new Set(),
    points: state.players.map((p) => p.points), since, tab: ui.tab, tile: ui.tile, sheet: ui.sheet,
    plantsLeft: state.plantPile?.length ?? 0, armed: null, walk: ui.walk, cur: ui.cur,
    tabDots: new Set(), navDots: new Set(),
  };
  v.hand = model.name === 'turn' && model.human ? model.hand : handOf(state, config, viewer);
  turnViews?.forEach((n, side) => v.viewWas.set(side, n));
  if (beat) {
    beat.places.forEach((key) => v.now.add(key));
    v.floats = beat.floats;
    for (const key of beat.places) {
      const side = sideOfKey(config, key);
      if (side != null) v.hot.add(side);
    }
  }
  if (model.card != null) {
    model.sides.forEach((info, side) => {
      if (info.options.length && model.hand[model.card].swap) v.needSwap.add(side);
    });
  }
  applyArmed(v);
  for (const key of model.marks.keys()) {
    const side = sideOfKey(config, key);
    if (side != null) v.litSides.add(side);
    const tab = key.startsWith('nur:') ? 'nursery' : key.startsWith('tile:') ? 'features' : key.startsWith('shop:') ? 'tools' : key.startsWith('tok:') ? 'favour' : null;
    if (tab) { v.tabDots.add(tab); v.navDots.add('market'); }
    if (key.startsWith('pen:')) v.navDots.add('board');
  }
  if (fete) feteMarks(v);
  return v;
}
