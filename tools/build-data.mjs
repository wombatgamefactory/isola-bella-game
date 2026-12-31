// Turns the component spreadsheets into src/engine/data.js.
//
//   node tools/build-data.mjs <csv folder> [--version 1] [--out <file>] [--check]
//
// The highest version of each file (name-v2.csv beats name-v1.csv) is used, or
// the highest up to --version. --check compares and writes nothing.
// Stops with a message if a file is missing, a column is missing or a code is
// one the engine does not know.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAMILIES = {
  'action-cards': ['id', 'name', 'card_good', 'home_side', 'job_code', 'price_side_good', 'price_card_good_lower', 'price_card_good_middle', 'price_card_good_upper'],
  admirers: ['id', 'name', 'deck_side', 'terrace', 'trigger_code', 'effect_code', 'effect_amount', 'card_text', 'price_side_good', 'price_side_good_count', 'price_card_good', 'price_card_good_count', 'copies'],
  'favour-tokens': ['id', 'name', 'effect_code', 'effect_amount', 'copies'],
  'feature-spaces': ['id', 'side', 'terrace', 'space_number', 'price_side_good', 'price_side_good_count', 'price_card_good', 'price_card_good_count', 'count_feature_2p', 'count_feature_3p', 'count_feature_4p'],
  'garden-features': ['id', 'name', 'terrace', 'effect_code', 'effect_amount', 'tile_text', 'copies'],
  'garden-spaces': ['id', 'side', 'terrace', 'space_number', 'view_value', 'favour_when_raised', 'price_side_good', 'price_side_good_count', 'price_card_good', 'price_card_good_count', 'count_plinth_2p', 'count_plinth_3p', 'count_plinth_4p'],
  'garden-tools': ['id', 'name', 'pay_type', 'pay_amount', 'effect_code', 'effect_amount', 'card_text', 'copies'],
  'landing-stages': ['id', 'side', 'route_town', 'boat_good', 'space_number', 'terrace', 'points', 'price_side_good', 'price_side_good_count', 'price_card_good', 'price_card_good_count'],
  'rare-plants': ['id', 'name', 'copies'],
  'setup-by-player-count': ['id', 'players', 'view_start', 'boat_size', 'sundial_camellia', 'second_card_cost', 'storehouse_size'],
  'workshop-board': ['id', 'area', 'side', 'grid_row', 'grid_column', 'position', 'effect_code', 'effect_amount', 'effect_2_code', 'effect_2_amount'],
};

const SIDES = ['Orangery', 'Aviary', "Sculptors' Yard", 'Harbour'];
const TERRACES = ['Lower', 'Middle', 'Upper'];
const GOODS = ['soil', 'marble', 'grain', 'timber'];
const JOBS = ['GATHER', 'LAY_PLINTH', 'RAISE_STATUE', 'ADD_FEATURE', 'RELEASE_PEACOCK', 'BUILD_STAGE'];
const REWARDS = ['POINTS', 'INFLUENCE', 'FAVOUR', 'SOIL', 'MARBLE', 'GRAIN', 'TIMBER', 'ANY_GOOD', 'DUCATS', 'BUY_PLANT', 'FREE_PLANT'];
const EFFECTS = {
  admirers: [...REWARDS, 'EXTRA_STOP', 'TOOL_TWICE', 'STATUES_HELP', 'POINTS_PER_FEATURE', 'POINTS_PER_ADMIRER', 'POINTS_PER_STATUE', 'POINTS_PER_STAGE'],
  'favour-tokens': REWARDS,
  'garden-features': REWARDS,
  'garden-tools': [...REWARDS, 'SECOND_CARD_COST', 'AUDIENCE_INFLUENCE', 'STROLL', 'GOODS_OFF_BOATS'],
  'workshop-board': [...REWARDS, 'TAKE_TOOL', 'FREE_STATUE', 'FREE_PLINTH'],
};
const TRIGGERS = ['ADD_FEATURE', 'RELEASE_PEACOCK', 'LAY_OR_RAISE', 'BUILD_STAGE', 'YOUR_STROLL', 'USE_TOOL', 'HELP', 'BOAT_SAILS', 'GAME_END'];
const KNOWN = {
  side: SIDES, deck_side: SIDES, home_side: SIDES, terrace: TERRACES,
  card_good: GOODS, boat_good: GOODS, price_card_good: GOODS,
  job_code: JOBS, trigger_code: TRIGGERS, pay_type: ['INFLUENCE', 'GOOD', 'NONE'],
};

const fail = (message) => { console.error(message); process.exit(1); };

function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const push = () => { rows.at(-1).push(cell); cell = ''; };
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') push();
    else if (c === '\n') { push(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1).length) push();
  const [head, ...body] = rows.filter((row) => row.length > 1 || row[0]);
  return body.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i] ?? ''])));
}

const camel = (name) => name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

function value(text) {
  if (text === '') return null;
  if (text === 'yes') return true;
  if (text === 'no') return false;
  return /^-?\d+$/.test(text) ? Number(text) : text;
}

export function buildData(folder, maxVersion = Infinity) {
  const files = [];
  const out = {};
  const seen = new Set();
  for (const [family, columns] of Object.entries(FAMILIES)) {
    const versions = readdirSync(folder)
      .map((name) => ({ name, match: name.match(new RegExp(`^${family}-v(\\d+)\\.csv$`)) }))
      .filter((one) => one.match && Number(one.match[1]) <= maxVersion)
      .sort((a, b) => Number(b.match[1]) - Number(a.match[1]));
    if (!versions.length) throw new Error(`No ${family}-v*.csv in the folder.`);
    const { name } = versions[0];
    files.push(name);
    const rows = parseCsv(readFileSync(join(folder, name), 'utf8'));
    for (const column of columns) if (!(column in (rows[0] ?? {}))) throw new Error(`${name}: the column ${column} is missing.`);
    for (const row of rows) {
      if (seen.has(row.id)) throw new Error(`${name}: the id ${row.id} is used twice.`);
      seen.add(row.id);
      for (const [column, allowed] of Object.entries(KNOWN)) {
        if (columns.includes(column) && row[column] && !allowed.includes(row[column])) {
          throw new Error(`${name}: ${row.id} has an unknown ${column}, "${row[column]}".`);
        }
      }
      for (const column of ['effect_code', 'effect_2_code']) {
        if (row[column] && !EFFECTS[family]?.includes(row[column])) {
          throw new Error(`${name}: ${row.id} has a code the engine does not know, "${row[column]}". Add it to src/engine/game.js first.`);
        }
      }
    }
    out[camel(family.replace(/-/g, '_'))] = rows.map((row) =>
      Object.fromEntries(Object.entries(row).map(([key, text]) => [camel(key), value(text)])));
  }
  return { files, tables: out };
}

export function render({ files, tables }) {
  const lines = [
    '// Generated by tools/build-data.mjs from the component spreadsheets. Do not edit.',
    '',
    `export const DATA_FILES = ${JSON.stringify(files)};`,
    '',
    'export const DATA = {',
  ];
  for (const [name, rows] of Object.entries(tables)) {
    lines.push(`  ${name}: [`);
    for (const row of rows) lines.push(`    ${JSON.stringify(row)},`);
    lines.push('  ],');
  }
  lines.push('};', '');
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
  const version = option('--version');
  const target = option('--out') ?? fileURLToPath(new URL('../src/engine/data.js', import.meta.url));
  const check = args.includes('--check');
  const folder = args.find((one) => !one.startsWith('--'));
  if (!folder) fail('Usage: node tools/build-data.mjs <csv folder> [--version 1] [--out <file>] [--check]');
  try {
    const data = buildData(folder, version ? Number(version) : Infinity);
    const text = render(data);
    if (check) {
      if (readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== text) fail('data.js does not match the spreadsheets.');
      console.log('data.js matches the spreadsheets.');
    } else {
      writeFileSync(target, text);
      console.log(`Wrote data.js from ${data.files.join(', ')}. Now run the tests.`);
    }
  } catch (error) {
    fail(error.message);
  }
}
