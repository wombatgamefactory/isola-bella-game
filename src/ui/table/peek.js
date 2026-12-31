// Looks ahead without changing the game: plays one or more choices on a copy that
// does not know what is face down, as controller.preview does for one choice.
// The engine does all the working out.

import { applyAction, findAction, getValidActions, blockedActions, viewFor } from '../../engine/index.js';
import { captionOf, describeChoice, promptOf } from '../../game/text.js';

/** Events that would give away what was face down. */
const HIDDEN = new Set(['displayFilled', 'admirerTurned', 'toolTurned', 'nurseryFilled']);
const cache = new WeakMap();

const idOf = (choice) => (typeof choice === 'string' ? choice : `${choice.id}@${choice.space ?? ''}`);

function stepOf(state, names) {
  const frame = state.stack.at(-1);
  if (!frame) return null;
  const dress = (a) => ({ ...a, ...describeChoice(state, a) });
  const all = getValidActions(state).map(dress);
  const extra = (a) => a.type === 'swap' || a.type === 'tool';
  return {
    name: frame.k, seat: frame.seat, prompt: promptOf(state, names),
    choices: all.filter((a) => !extra(a)), extras: all.filter(extra),
    get blocked() { return blockedActions(state).map(({ block, ...a }) => ({ ...dress(a), reason: block })); },
  };
}

/**
 * What a run of choices would do. A choice that is answered automatically on the
 * way is skipped. Returns { ok, events (with captions), after, next, turnEnds, auto }.
 * `auto` lists the choices the engine made by itself: [{ step, choice }].
 */
export function peek(ctl, seq) {
  let byKey = cache.get(ctl.state);
  if (!byKey) cache.set(ctl.state, byKey = new Map());
  const key = seq.map((one) => idOf(one) + (one.type === 'play' && one.space ? `@${one.space}` : '')).join('>');
  if (byKey.has(key)) return byKey.get(key);

  const names = ctl.seats.map((one) => one.name);
  let view = viewFor(ctl.state, ctl.seat);
  const all = [];
  let ok = true;
  let ends = false;
  for (const wanted of seq) {
    if (!view.stack.length || view.between) break;
    const action = findAction(getValidActions(view), wanted);
    if (!action) continue;
    const placed = action.type === 'play' && wanted.space ? { ...action, space: wanted.space } : action;
    const result = applyAction(view, placed, { stopAtTurnEnd: true });
    view = result.state;
    all.push(...result.events);
  }
  if (!all.length) ok = false;
  ends = Boolean(view.between);
  const events = all.filter((event) => !HIDDEN.has(event.type) && event.type !== 'chose');
  for (const event of events) {
    const caption = captionOf(event, view, names);
    if (caption) event.caption = caption;
  }
  const out = {
    ok, events, after: view, turnEnds: ends,
    auto: all.filter((event) => event.type === 'chose' && event.auto).map((event) => ({ step: event.step, choice: event.choice })),
    next: view.stack.length && !ends ? stepOf(view, names) : null,
  };
  byKey.set(key, out);
  return out;
}

/** Words for a choice the engine made by itself, as if it had been offered. */
export const dressOn = (state, choice) => ({ ...choice, ...describeChoice(state, choice) });

/** Events that change something a player would want to see before agreeing to it. */
const MATERIAL = new Set([
  'points', 'influence', 'favour', 'goods', 'ducats', 'spent', 'loaded', 'plinthLaid', 'statueRaised', 'featureAdded', 'stageBuilt',
  'peacockReleased', 'viewChanged', 'boatSailed', 'plantTaken', 'toolTaken', 'tokenTaken', 'pennantTaken', 'restStarted', 'discarded',
  'goodOffBoat', 'feteStarted', 'lineCleared', 'toolUsed',
]);
export const changesSomething = (events) => events.some((event) => MATERIAL.has(event.type));

/** Plays on through the rest of a Rest without stopping anywhere, to see whether it brings a fête. */
export function restOutcome(ctl) {
  const names = ctl.seats.map((one) => one.name);
  let view = viewFor(ctl.state, ctl.seat);
  const events = [];
  let wanted = 'rest';
  for (let guard = 0; guard < 24 && view.stack.length && !view.between; guard += 1) {
    const list = getValidActions(view);
    const action = findAction(list, wanted)
      ?? findAction(list, 'walkOn') ?? findAction(list, 'skip') ?? findAction(list, 'sail') ?? findAction(list, 'end')
      ?? list.find((one) => one.type !== 'swap' && one.type !== 'tool');
    if (!action) break;
    const result = applyAction(view, action, { stopAtTurnEnd: true });
    view = result.state;
    events.push(...result.events);
    wanted = 'walkOn';
  }
  for (const event of events) {
    const caption = captionOf(event, view, names);
    if (caption) event.caption = caption;
  }
  const first = (type) => events.find((event) => event.type === type) ?? null;
  return { fete: first('feteStarted'), last: first('lastTurns'), sundial: first('sundialMoved') };
}
