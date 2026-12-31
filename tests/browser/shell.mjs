// The screens round the table, in a real browser, served from a sub-folder as the
// published site is. Needs Playwright. Not part of `npm test`.
//
//   node tests/browser/shell.mjs [--part <name>]... [--shots <folder>] [--stand-in]
//
// Parts: first, rules, howto, game, end, whole, storage. Each stands alone; with
// no --part they all run. --stand-in hides the table, the computer players and the
// insight panel, to check what happens without them.

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createController } from '../../src/game/controller.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(join(process.env.NODE_PATH ?? join(process.env.APPDATA ?? '', 'npm', 'node_modules'), 'playwright')); }

const args = process.argv.slice(2);
const parts = args.flatMap((a, i) => (args[i - 1] === '--part' ? [a] : []));
const shots = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;
const standIn = args.includes('--stand-in');
if (shots) await mkdir(shots, { recursive: true });

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const BASE = '/isola-bella-game';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const HIDDEN = ['/src/ui/table/index.js', '/src/bots/index.js', '/src/ui/insight/index.js'];
// A part that is missing shows its stand-in.
const ABSENT = standIn ? HIDDEN : HIDDEN.filter((path) => !existsSync(join(ROOT, path)));
const server = createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (!path.startsWith(`${BASE}/`)) return response.writeHead(404).end();
  path = path.slice(BASE.length);
  const file = resolve(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  try {
    if (!file.startsWith(ROOT + sep) || (standIn && HIDDEN.includes(path))) throw new Error('not served');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
  return undefined;
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const address = `${origin}${BASE}/`;

const browser = await playwright.chromium.launch();
const problems = [];
const outside = [];
const SIZES = [[1440, 900], [1024, 768], [390, 844]];

function check(truth, what) {
  if (!truth) throw new Error(what);
  console.log(`ok  ${what}`);
}
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
const SAVE = 'isola-bella.save.v1';

/** options: { before(context), seed: { key: value } } */
async function open(width, height, { before, seed } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await context.route((url) => url.origin !== origin, (route) => { outside.push(route.request().url()); route.abort(); });
  if (seed) {
    await context.addInitScript((values) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value));
    }, seed);
  }
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  const expected = (text) => ABSENT.length > 0 && /could not be loaded|Failed to load resource/.test(text);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !expected(m.text())) problems.push(`${m.type()}: ${m.text()} ${m.location().url}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message} ${e.stack}`));
  page.on('response', (r) => { if (r.status() >= 400 && !ABSENT.some((h) => r.url().endsWith(h))) problems.push(`${r.status()} ${r.url()}`); });
  await page.goto(address);
  await page.waitForSelector('.sh-land', { timeout: 15000 });
  return page;
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  await page.waitForLoadState('networkidle');
}
async function shot(page, name, fullPage = false) {
  await settle(page);
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage });
}

/** Sideways scrolling, text under 13 px, and controls off the window, on the shell's own screens. */
async function sound(page, label) {
  const bad = await page.evaluate(() => {
    const small = [];
    for (const node of document.querySelectorAll('#app *, dialog *')) {
      if (node.closest('.sh-table, .sh-model') || node instanceof SVGElement || !node.checkVisibility()) continue;
      const own = [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && parseFloat(getComputedStyle(node).fontSize) < 13) small.push(node.textContent);
    }
    const off = [...document.querySelectorAll('.sh-land button, .sh-land input, .sh-land select, .sh-end button, dialog button')]
      .filter((b) => b.checkVisibility() && !b.closest('.sh-model, .sh-rules-list'))
      .filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; })
      .map((b) => b.textContent);
    return { wide: document.documentElement.scrollWidth > innerWidth, small, off };
  });
  check(!bad.wide && !bad.small.length && !bad.off.length, `${label}: no sideways scroll, small text or control off the edge ${JSON.stringify(bad)}`);
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}

async function first() {
  for (const [width, height] of SIZES) {
    const page = await open(width, height);
    await shot(page, `first-screen-${width}`, width < 700);
    await sound(page, `first ${width}`);
    const text = await page.locator('.sh-land').innerText();
    check(text.includes('Raise your statues early, before your rivals build across the view.') && /in development/i.test(text), `${width}: pitch and "In development"`);
    check(text.includes('© 2026 Dean Morris. All rights reserved.') && !/rule ?book|minutes|ages? \d/i.test(text), `${width}: credit; no rule book, time or age`);
    check(await page.evaluate(() => document.querySelector('[data-action=start]').getBoundingClientRect().bottom <= innerHeight), `${width}: Start is in view`);
    await page.context().close();
  }
  const page = await open(1440, 900);
  check(await page.locator('.sh-seat').count() === 4, 'four seats to start with');
  check(await page.locator('.sh-seat input').evaluateAll((list) => list.map((i) => i.value).join()) === 'Player,Charles,Loretta,Jean', 'the names');
  await page.click('.sh-animal[data-seat="0"]');
  await shot(page, 'first-screen-animals-1440');
  await page.click('.sh-animals [data-colour=hound]');
  check(await page.locator('.sh-seat').first().getAttribute('class') === 'sh-seat ib-p-hound', 'an animal can be taken, and seats swap');
  check(await page.locator('.sh-seat').nth(3).getAttribute('class') === 'sh-seat ib-p-stag', 'the other seat got the old one');
  await page.fill('.sh-seat input >> nth=0', 'Alan');
  await page.press('.sh-seat input >> nth=0', 'Tab');
  await page.selectOption('select[data-seat="1"]', 'hard');
  await page.click('[data-players="2"]');
  check(await page.locator('.sh-seat').count() === 2, 'two seats');
  await page.reload();
  await page.waitForSelector('.sh-land');
  check(await page.locator('.sh-seat').count() === 2 && await page.inputValue('.sh-seat input >> nth=0') === 'Alan' && await page.inputValue('select[data-seat="1"]') === 'hard', 'the set-up is remembered');
  await page.context().close();
}

async function rules() {
  for (const [width, height] of SIZES) {
    const page = await open(width, height);
    check(await page.locator('.sh-rules-toggle').getAttribute('aria-expanded') === 'false', `${width}: the rules start closed`);
    await page.click('.sh-rules-toggle');
    check(await page.locator('.sh-rule').count() === 14, `${width}: fourteen switches`);
    check(await page.locator('[data-rule="sundial:turns"]').isDisabled(), `${width}: the two-player switch is greyed at four`);
    await page.click('[data-rule="guest:on"]');
    await page.click('[data-rule="fete:once"]');
    check((await page.locator('.sh-rules-summary').innerText()) === '2 changed', `${width}: two changed`);
    check((await page.locator('[data-action=start]').innerText()) === 'Start with 2 changed rules', `${width}: the button says so`);
    check(!/problem \d/i.test(await page.locator('.sh-rules').innerText()), `${width}: no problem numbers`);
    await page.locator('.sh-rules-list').evaluate((n) => { n.scrollTop = 0; });
    await page.waitForTimeout(100);
    await shot(page, `playtest-rules-${width}`, width < 700);
    await sound(page, `rules ${width}`);
    await page.click('[data-action=standard-rules]');
    check((await page.locator('.sh-rules-summary').innerText()) === 'Standard rules', `${width}: back to standard`);
    await page.context().close();
  }
  const page = await open(1440, 900);
  await page.click('.sh-rules-toggle');
  await page.click('[data-rule="rest:3"]');
  await page.click('.sh-rules-toggle');
  await page.click('[data-players="2"]');
  await page.click('.sh-rules-toggle');
  await page.click('[data-rule="sundial:turns"]');
  await page.click('[data-action=start]');
  await page.waitForFunction((key) => localStorage.getItem(key), SAVE);
  const save = await stored(page, SAVE);
  check(save.game.rulesCode === 'rest-3+sundial-turns' && save.game.state.variants.rest === '3' && save.game.state.variants.sundial === 'turns', 'the switches reached the engine');
  await page.context().close();
}

async function howto() {
  for (const [width, height] of SIZES) {
    const page = await open(width, height);
    await page.click('[data-action=help]');
    await page.waitForSelector('.sh-howto[open]');
    check(await page.locator('.sh-how-box').count() === 9, `${width}: nine boxes`);
    await shot(page, `how-to-play-${width}`);
    await sound(page, `how to play ${width}`);
    if (width >= 1024) check(await page.locator('.sh-howto .sh-dialog-body').evaluate((n) => n.scrollHeight <= n.clientHeight + 1), `${width}: all on one screen`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.sh-howto', { state: 'detached', timeout: 5000 });
    check(true, `${width}: Escape closes it`);
    check(await page.evaluate(() => document.activeElement?.dataset.action) === 'help', `${width}: focus goes back`);
    await page.context().close();
  }
}

async function game() {
  const table = standIn ? '.sh-standin' : '.tb-root';
  for (const [width, height] of SIZES) {
    const page = await open(width, height, { seed: { 'isola-bella.settings.v1': { speed: 'fast' } } });
    await page.click('[data-players="2"]');
    await page.click('[data-action=start]');
    await page.waitForSelector(table);
    await settle(page);
    if (width === 1440) check(true, `the ${standIn ? 'stand-in' : 'table'} is mounted`);
    await page.click(standIn ? '[data-do=menu]' : '[data-do=menu]:visible');
    await page.waitForSelector('.sh-menu[open]');
    await shot(page, `menu-${width}`);
    await sound(page, `menu ${width}`);
    await page.click('[data-pause=always]');
    check((await stored(page, SAVE)).game.state.players.some((p) => p.pause === 'always') || (await page.evaluate(() => document.querySelector('.tb-root')?.dataset.waiting)) !== 'human', `${width}: the stop setting reaches the game`);
    await page.click('[data-speed=skip]');
    await page.check('[data-setting=reducedMotion]');
    await page.check('[data-setting=firstPress]');
    check(JSON.stringify(await stored(page, 'isola-bella.settings.v1')) === JSON.stringify({ speed: 'skip', reducedMotion: true, firstPress: true, pause: 'always' }), `${width}: settings are kept`);
    await page.click('[data-action=menu-history]');
    check(await page.locator('.sh-history li').count() > 0, `${width}: all moves`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.click('[data-do=menu]:visible');
    await page.click('[data-action=menu-help]');
    await page.waitForSelector('.sh-howto[open]');
    await page.click('.sh-howto [data-action=close]');
    await page.click('[data-do=menu]:visible');
    await page.click('[data-action=menu-insight]');
    await page.waitForTimeout(500);
    await shot(page, `menu-insight-${width}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.click('[data-do=menu]:visible');
    await page.click('[data-action=menu-report]');
    await page.fill('.sh-report textarea >> nth=0', 'A test.');
    const report = await download(page, '.sh-report button[type=submit]');
    const json = JSON.parse(report.text);
    check(/^IB-\d{14}\.json$/.test(report.name) && json.game.game === 'isola-bella' && json.words.happened === 'A test.', `${width}: the problem report is saved as a file`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.click('[data-do=menu]:visible');
    await page.click('[data-action=menu-leave]');
    await page.waitForSelector('.sh-land');
    const before = await stored(page, SAVE);
    const words = await page.locator('[data-action=resume]').innerText();
    check(words.startsWith(`Carry on: turn ${before.game.state.turn.number}, you have`), `${width}: "${words}"`);
    await page.reload();
    await page.waitForSelector('[data-action=resume]');
    await shot(page, `first-screen-carry-on-${width}`, width < 700);
    await page.click('[data-action=resume]');
    await page.waitForSelector(table);
    const after = await stored(page, SAVE);
    check(after.game.state.turn.number >= before.game.state.turn.number && after.game.history.length >= before.game.history.length, `${width}: reload and carry on`);
    await page.context().close();
  }
  // Four computers play on by themselves; a reload in the middle loses nothing.
  const page = await open(1440, 900, { seed: { 'isola-bella.settings.v1': { speed: 'skip' }, 'isola-bella.setup.v1': { players: 4, seats: ['stag', 'hare', 'fox', 'hound'].map((colour) => ({ colour, who: 'easy', name: '' })) } } });
  await page.click('[data-action=start]');
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key))?.game.state.turn.number > 4, SAVE, { timeout: 30000 });
  await page.reload();
  await page.waitForSelector('[data-action=resume]');
  check(/computers only/.test(await page.locator('[data-action=resume]').innerText()), 'a game of computers can be carried on');
  await page.context().close();
}

/** A saved game at the start of its last turns, with a person in the seat that has none left. */
async function nearlyOver(variants) {
  const controller = createController({
    seed: 'end-screen', variants,
    players: [{ type: 'bot', level: 'easy' }, { type: 'bot', level: 'easy' }, { type: 'bot', level: 'easy' }, { type: 'bot', level: 'easy' }],
  });
  while (controller.phase === 'play') controller.playBot();
  // Finish the turn that brought the last turns: its player has no further turn.
  const seat = controller.turnSeat;
  while (controller.phase !== 'over' && controller.turnSeat === seat) controller.playBot();
  const save = controller.save();
  save.seats[seat] = { ...save.seats[seat], type: 'human', level: null };
  return { game: save, seconds: 100, abandonSent: false };
}

async function end() {
  for (const [width, height] of SIZES) {
    const record = await nearlyOver({ height: 'on' });
    const page = await open(width, height, { seed: { [SAVE]: record, 'isola-bella.settings.v1': { speed: 'skip' } } });
    await page.click('[data-action=resume]');
    try {
      // The person may still have goods to throw away on a rival's turn.
      for (let i = 0; standIn && i < 200 && !(await page.locator('.sh-end').count()); i += 1) {
        await page.locator('.sh-standin [data-choice]').first().click({ timeout: 100 }).catch(() => {});
        await page.waitForTimeout(20);
      }
      await page.waitForSelector('.sh-end', { timeout: 20000 });
    } catch (error) {
      await shot(page, `stuck-${width}`);
      console.log(await page.evaluate(() => JSON.stringify({ ...document.querySelector('.tb-root')?.dataset, text: document.querySelector('.tb-a-prompt')?.innerText })));
      throw error;
    }
    await page.waitForSelector('.sh-model .ibg:not(.ibg-loading), .sh-nomodel', { timeout: 15000 });
    await page.waitForTimeout(500);
    const heading = await page.locator('#sh-winner').innerText();
    check(/win/i.test(heading), `${width}: "${heading}"`);
    check(await page.locator('.sh-model .ibg').count() === 1, `${width}: the model of the garden is there`);
    check(/height-on/.test(await page.locator('.sh-rules-used').innerText()), `${width}: the changed rule shows`);
    check(await page.locator('.sh-plants').count() === 1, `${width}: the person's plants`);
    check(await stored(page, SAVE) === null, `${width}: nothing left to carry on`);
    await shot(page, `end-screen-${width}`, width < 700);
    await sound(page, `end ${width}`);
    const csv = await download(page, '.sh-end [data-action=save-results]');
    check(csv.name.endsWith('.csv') && csv.text.split('\n')[1].includes(',height-on,4,'), `${width}: CSV with the rules code`);
    await page.click('.sh-end [data-action=insight]');
    await page.waitForSelector('.sh-insight-layer > *');
    await page.waitForTimeout(400);
    await shot(page, `end-insight-${width}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.sh-insight-layer', { state: 'detached', timeout: 5000 });
    check(true, `${width}: insight closes`);
    await page.click('[data-action=setup]');
    await page.waitForSelector('.sh-land');
    check(/Save results \(1 game\)/.test(await page.locator('.sh-foot').innerText()), `${width}: results can be saved from the first screen`);
    await page.context().close();
  }
}

/** A whole game from the first screen: computers only, one rule changed, to the end screen and the CSV. */
async function whole() {
  const seats = ['stag', 'hare', 'fox', 'hound'].map((colour) => ({ colour, who: 'easy', name: '' }));
  const page = await open(1024, 768, { seed: { 'isola-bella.settings.v1': { speed: 'skip', reducedMotion: true }, 'isola-bella.setup.v1': { players: 2, seats } } });
  await page.click('.sh-rules-toggle');
  await page.click('[data-rule="look:down"]');
  await page.click('[data-action=start]');
  await page.waitForSelector('.sh-end', { timeout: 120000 });
  await page.waitForTimeout(600);
  check(/look-down/.test(await page.locator('.sh-rules-used').innerText()), 'the switch shows on the end screen');
  check(await page.locator('.sh-plants').count() === 2, 'with no person, every player has their plants');
  await shot(page, 'end-screen-computers-1024');
  const csv = await download(page, '.sh-end [data-action=save-results]');
  check(csv.text.split('\n')[1].includes(',look-down,2,'), 'the CSV has the rules code');
  await page.click('[data-action=again]');
  await page.waitForSelector(standIn ? '.sh-standin' : '.tb-root');
  check(true, 'play again');
  await page.context().close();
}

async function storage() {
  const block = () => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
    }
  };
  const full = () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; };
  for (const [label, before] of [['blocked', block], ['full', full]]) {
    const page = await open(1440, 900, { before });
    check(/blocking storage/.test(await page.locator('.sh-form').innerText()), `${label}: says so`);
    if (label === 'blocked') await shot(page, 'first-screen-storage-blocked-1440');
    await page.click('.sh-rules-toggle');
    await page.click('[data-rule="height:on"]');
    await page.click('[data-action=start]');
    await page.waitForSelector(standIn ? '.sh-standin' : '.tb-root');
    await page.click('[data-do=menu]:visible');
    await page.click('[data-speed=fast]');
    await page.click('[data-action=menu-leave]');
    await page.waitForSelector('.sh-land');
    await page.click('[data-action=resume]');
    await page.waitForSelector(standIn ? '.sh-standin' : '.tb-root');
    check(true, `${label}: start, settings, leave and carry on all work`);
    await page.context().close();
  }
}

const ALL = { first, rules, howto, game, end, whole, storage };
let failed = false;
for (const name of parts.length ? parts : Object.keys(ALL)) {
  const since = Date.now();
  try {
    await ALL[name]();
  } catch (error) {
    failed = true;
    console.log(`FAIL ${name}: ${error.message.split('\n').slice(0, 6).join('\n')}`);
  }
  console.log(`--- ${name}: ${Math.round((Date.now() - since) / 1000)} s`);
}
const sent = outside.filter((url) => !url.startsWith('https://www.wombatgamefactory.com/'));
if (sent.length) { failed = true; console.log(`FAIL requests left the machine: ${sent.join(' ')}`); }
if (problems.length) { failed = true; console.log(`FAIL console:\n${[...new Set(problems)].join('\n')}`); }
console.log(failed ? 'FAILED' : 'PASSED');
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
