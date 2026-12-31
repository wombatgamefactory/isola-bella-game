// The simplest computer player: any legal choice, but mostly face-up cards and
// few swaps, so that its games visit most of the rules. It is the default until
// real players are passed to the controller.

import { getValidActions, pick, random } from '../engine/index.js';

/** The same call as chooseAction(view, rng, level, memory); level and memory are not used. */
export function randomAction(view, rng) {
  const all = getValidActions(view);
  const useful = all.filter((a) => a.type !== 'swap' || random(rng) < 0.05);
  const list = useful.length ? useful : all;
  const groups = {};
  for (const a of list) {
    const kind = a.type === 'play' ? (a.up ? (a.card === 'gather' ? 'gather' : 'job') : 'down') : a.type;
    (groups[kind] ??= []).push(a);
  }
  if (groups.job && random(rng) < 0.8) return pick(rng, groups.job);
  return pick(rng, groups[pick(rng, Object.keys(groups))]);
}
