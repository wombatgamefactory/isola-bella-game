// The computer players. See BOT_LEVELS and chooseAction.
// The Hard level thinks in a Web Worker when the page has one; if the Worker
// can't be used it plays as Medium. In Node everything runs where it is called.

import { think } from './think.js';

/** Shown on the set-up screen. */
export const BOT_LEVELS = [
  { id: 'easy', name: 'Easy', description: 'Plays sensibly but carelessly, and pays little heed to you.' },
  { id: 'medium', name: 'Medium', description: 'Plans each turn with care and follows its own plan for the game.' },
  { id: 'hard', name: 'Hard', description: 'As Medium, and also thinks about its following turn.' },
];

let worker = null;
let failed = false;
let nextId = 0;
const waiting = new Map();

function giveUp() {
  failed = true;
  worker?.terminate();
  worker = null;
  for (const job of waiting.values()) job.fallBack();
  waiting.clear();
}

function getWorker() {
  if (failed || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    // Found relative to this file, so the site may live in any folder.
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  } catch {
    failed = true;
    return null;
  }
  worker.onerror = giveUp;
  worker.onmessageerror = giveUp;
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    if (!job) return;
    waiting.delete(data.id);
    if (data.error) job.fallBack();
    else job.done(data);
  };
  return worker;
}

/** Sends what changed in `from` back into `into`, which the controller keeps. */
function replace(into, from) {
  for (const key of Object.keys(into)) if (!(key in from)) delete into[key];
  Object.assign(into, from);
}

function askWorker(helper, view, rng, memory) {
  return new Promise((resolve, reject) => {
    const id = (nextId += 1);
    const fallBack = () => {
      try { resolve(think(view, rng, 'medium', memory)); } catch (error) { reject(error); }
    };
    waiting.set(id, {
      fallBack,
      done(data) {
        replace(memory, data.memory);
        replace(rng, data.rng);
        resolve(data.choice);
      },
    });
    try {
      helper.postMessage({ id, view, rng, level: 'hard', memory });
    } catch {
      waiting.delete(id);
      fallBack();
    }
  });
}

/**
 * One decision for the seat to act.
 *   view    what that seat may know (viewFor)
 *   rng     the seat's own generator
 *   level   'easy', 'medium' or 'hard'
 *   memory  the seat's own plain object, changed in place
 * Returns the id of a choice, or a promise of one.
 */
export function chooseAction(view, rng, level, memory = {}) {
  if (level === 'hard') {
    const helper = getWorker();
    if (helper) return askWorker(helper, view, rng, memory);
    // A page without a working Worker would freeze on the longer thought.
    if (typeof window !== 'undefined') return think(view, rng, 'medium', memory);
  }
  return think(view, rng, level, memory);
}
