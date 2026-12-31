// Storage that never throws. A blocked or full store only means that things are
// not kept after the page is closed: a copy stays in memory for this visit.

// `localStorage` itself can throw when it is read, so it is only touched inside try.
const pick = (storage) => storage ?? globalThis.localStorage;

/** What could not be written, so that "Carry on" still works on this visit. */
const spare = new Map();

export function readJson(key, storage) {
  try {
    if (!storage && spare.has(key)) return JSON.parse(spare.get(key));
    const raw = pick(storage).getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** True if it was kept in the browser. */
export function writeJson(key, value, storage) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    return false;
  }
  try {
    pick(storage).setItem(key, text);
    spare.delete(key);
    return true;
  } catch {
    if (!storage) spare.set(key, text);
    return false;
  }
}

export function removeKey(key, storage) {
  if (!storage) spare.delete(key);
  try {
    pick(storage).removeItem(key);
  } catch {
    // Nothing to do.
  }
}

/** False when the browser will not keep anything. */
export function storageWorks(storage) {
  try {
    const store = pick(storage);
    store.setItem('isola-bella.probe', '1');
    store.removeItem('isola-bella.probe');
    return true;
  } catch {
    return false;
  }
}
