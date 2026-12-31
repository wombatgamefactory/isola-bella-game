// Every picture is asked for by id. An id whose picture is missing, or fails to
// load, gives a labelled placeholder of the right shape instead.
//
//   await loadArt();
//   parent.append(artElement(ART.good('marble')));
//   parent.append(artElement(ART.side("Sculptors' Yard"), { className: 'side-mark' }));
//   parent.append(artElement('stag', { alt: 'Charles, stag statue' }));
//
// Fonts are in assets/fonts/fonts.css: 'Atkinson Hyperlegible' and 'Cinzel'.

const ASSETS = new URL('../../assets/', import.meta.url);

/** 'Potting shed' -> 'potting-shed'; "Sculptors' Yard" -> 'sculptors-yard'. */
const slug = (name) => String(name).toLowerCase().replace(/'/g, '').replace(/\s+/g, '-');

const sideKey = (side) => (slug(side) === 'sculptors-yard' ? 'yard' : slug(side));

// Icon names used in the rules data (icon_1, icon_2) that have a picture under another id.
// Names with no entry here and no picture of their own are drawn by the screens:
// points, any_good, side_good, plus_3, times_2, action_card, audience, stop, help,
// admirer, plinth_or_statue, storehouse.
const ICON_ART = {
  landing_stage: 'landing',
  rare_plant: 'plant',
  boat: 'side-harbour',
  garden_tool: 'tool-shears',
};

const CARD_ART = {
  'AC-LAY': 'plinth',
  'AC-RAISE': 'statue',
  'AC-FEATURE': 'feature',
  'AC-PEACOCK': 'peacock',
  'AC-LANDING': 'landing',
};

/** Picture ids for things in the game. Each takes the rules data's name or id. */
export const ART = {
  good: (good) => slug(good), // soil, marble, grain, timber, ducat
  side: (side) => `side-${sideKey(side)}`,
  scene: (side) => `scene-${sideKey(side)}`,
  statue: (animal) => slug(animal), // stag, hare, fox, hound
  town: (town) => `town-${slug(town)}`,
  /** 'Potting shed' or 'GF-POTTING-SHED-L'. */
  feature: (nameOrId) => `feature-${slug(String(nameOrId).replace(/^GF-/, '').replace(/-[LMU]$/, ''))}`,
  /** 'Camphor' or 'RP-CAMPHOR'. */
  plant: (nameOrId) => `plant-${slug(String(nameOrId).replace(/^RP-/, ''))}`,
  /** 'camellia' or 'Camellia Fête'. */
  fete: (name) => `fete-${slug(String(name).split(' ')[0])}`,
  /** 'Watering can' or 'GT-WATERING-CAN'. */
  tool: (nameOrId) => `tool-${slug(String(nameOrId).replace(/^GT-/, ''))}`,
  /** 'AD-ORA-N1'. */
  admirer: (id) => `admirer-${String(id).replace(/^AD-/, '').toLowerCase()}`,
  /** The main picture of an action card; null for Gather, which shows the side's good. */
  card: (id) => CARD_ART[id] ?? null,
  icon: (name) => ICON_ART[name] ?? String(name).replace(/_/g, '-'),
};

let images = {};

/** Reads the list once, and no pictures: each one loads when it is first used. If it cannot be read, everything is a placeholder. */
export async function loadArt() {
  try {
    const response = await fetch(new URL('manifest.json', ASSETS));
    if (response.ok) images = (await response.json()).images ?? {};
  } catch {
    images = {};
  }
  return images;
}

/** For tests and for screens that already hold the manifest. */
export function useManifest(manifest) {
  images = manifest.images ?? {};
}

export function artEntry(id) {
  return images[id] ?? null;
}

/** The address of a picture, or null when a placeholder is needed. For CSS backgrounds. */
export function artUrl(id) {
  const entry = images[id];
  return entry?.ready ? new URL(entry.file, ASSETS).href : null;
}

export function placeholder(id, className = '') {
  const entry = images[id];
  const box = document.createElement('span');
  box.className = `art-placeholder ${className}`.trim();
  box.dataset.art = id;
  box.textContent = entry?.label ?? id;
  box.style.aspectRatio = entry?.ready ? `${entry.width} / ${entry.height}` : (entry?.aspect ?? '1:1').replace(':', ' / ');
  return box;
}

export function artElement(id, { className = '', alt } = {}) {
  const url = artUrl(id);
  if (!url) return placeholder(id, className);
  const img = document.createElement('img');
  img.src = url;
  img.alt = alt ?? images[id].label;
  img.className = className;
  img.dataset.art = id;
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => img.replaceWith(placeholder(id, className)), { once: true });
  return img;
}
