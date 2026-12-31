// The Web Worker in which the Hard level thinks. It sends the memory and the
// generator back with each answer, as they are copies here.

import { think } from './think.js';

self.onmessage = ({ data }) => {
  const { id, view, rng, level, memory } = data;
  try {
    const choice = think(view, rng, level, memory);
    self.postMessage({ id, choice, rng, memory });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
