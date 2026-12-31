// Whole games through the real page, as published: from the first screen to the
// end screen, served from a sub-folder, with real pointer presses. Needs
// Playwright (set NODE_PATH if it is installed globally). Not part of `npm test`.
// Run one part at a time, or a few light ones side by side.
//
//   node tests/qa/play.mjs <part> [--shots <folder>]
//
//   load      size of the first load, and no sideways scrolling on a phone
//   medium    2 players against Medium; save, reload and carry on; 1440
//   easy      3 players against Easy; Walk round and Insight; 1024
//   hard      4 players against Hard, Medium and Easy; Hard thinks in its Web Worker
//   computers 4 computers and several rule switches set in the panel
//   people    2 people on one screen with rule switches; 1024
//   phone     2 players at 390 x 844 by touch, with menu, Insight and Walk round
//   blocked   a whole game with browser storage blocked
//   speed     the table's Speed button is shown by the menu and kept

import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createRng, random, randomInt } from '../../src/engine/rng.js';
import { serve } from './server.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(join(process.env.NODE_PATH ?? join(process.env.APPDATA ?? '', 'npm/node_modules'), 'playwright')); }

const args = process.argv.slice(2);
const PART = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'load';
const SHOTS = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const SAVE = 'isola-bella.save.v1';
const SETTINGS = 'isola-bella.settings.v1';
const SETUP = 'isola-bella.setup.v1';
const COLOURS = ['stag', 'hare', 'fox', 'hound'];
const seats = (...who) => COLOURS.map((colour, i) => ({ colour, who: who[i] ?? 'medium', name: '' }));

const site = await serve();
const browser = await playwright.chromium.launch();
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
const must = (truth, message) => { if (!truth) throw new Error(message); };
const say = (text) => console.log(`ok  ${text}  (${seconds()} s)`);
const problems = [];
const outside = [];

/** `blocked`: every use of browser storage throws. `set`: values put in storage before the first load. */
async function open({ width = 1440, height = 900, touch = false, set = null, blocked = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  await context.route((url) => url.origin !== site.origin, (route) => { outside.push(route.request().url()); route.abort(); });
  // counts what goes to and from the Web Worker
  await context.addInitScript(() => {
    const Real = window.Worker;
    const seen = { made: 0, sent: 0, got: 0, errors: 0, slowest: 0 };
    window.qaWorker = seen;
    window.Worker = class extends Real {
      constructor(...given) {
        super(...given);
        seen.made += 1;
        const at = new Map();
        this.addEventListener('message', ({ data }) => {
          seen.got += 1;
          if (data.error) seen.errors += 1;
          seen.slowest = Math.max(seen.slowest, performance.now() - at.get(data.id));
        });
        this.addEventListener('error', () => { seen.errors += 1; });
        const post = this.postMessage.bind(this);
        this.postMessage = (message) => { seen.sent += 1; at.set(message.id, performance.now()); post(message); };
      }
    };
  });
  if (blocked) {
    await context.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
      }
    });
  } else if (set) {
    await context.addInitScript((values) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value));
    }, set);
  }
  const page = await context.newPage();
  page.touch = touch;
  page.loaded = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()} ${m.location().url}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.stack ?? e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) problems.push(`${r.status()} ${r.url()}`);
    else if (r.url().startsWith(site.origin)) page.loaded.push(r.body().then((body) => [r.url().slice(site.address.length), body.length]).catch(() => null));
  });
  await page.goto(site.address);
  await page.waitForSelector('.sh-land', { timeout: 20000 });
  return page;
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}

async function shot(page, name, options = {}) {
  if (!SHOTS) return;
  await settle(page);
  await page.waitForTimeout(600);
  let path = join(SHOTS, `${name}.png`);
  for (let v = 2; existsSync(path); v += 1) path = join(SHOTS, `${name}-v${v}.png`);
  await page.screenshot({ path, ...options });
}

async function narrow(page, where) {
  const wide = await page.evaluate(() => {
    const root = document.querySelector('.tb-root');
    return document.documentElement.scrollWidth > innerWidth || (root && root.scrollWidth > root.clientWidth + 1);
  });
  must(!wide, `sideways scrolling: ${where}`);
}

/* ---------- playing by pressing what a player could press ---------- */

const idle = (page) => page.waitForFunction(() => {
  if (document.querySelector('.sh-end')) return true;
  const root = document.querySelector('.tb-root');
  if (!root || root.dataset.turning) return false;
  if (root.dataset.fete) return Boolean(root.querySelector('.tb-a-prompt [data-do="fete-next"]'));
  return root.dataset.busy === '' && root.dataset.waiting === 'human';
}, null, { timeout: 45000, polling: 30 });

const look = (page) => page.evaluate(() => {
  if (document.querySelector('.sh-end')) return { over: true };
  const root = document.querySelector('.tb-root');
  return { step: root.dataset.step, armed: root.dataset.armed, fete: root.dataset.fete, words: root.textContent, seat: root.dataset.seat };
});

const pressable = (page) => page.evaluate(() => {
  const root = document.querySelector('.tb-root');
  const out = [];
  const seen = (node) => {
    if (!node.getClientRects().length) return null;
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const box = node.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.7], [0.7, 0.3], [0.2, 0.2]]) {
      const x = box.left + box.width * fx;
      const y = box.top + box.height * fy;
      const hit = document.elementFromPoint(x, y);
      if (hit && (node === hit || node.contains(hit))) return { x, y };
    }
    return null;
  };
  const add = (selector, kind) => {
    for (const node of root.querySelectorAll(selector)) {
      if (node.getAttribute('aria-disabled') === 'true' && kind !== 'card') continue;
      const at = seen(node);
      if (at) out.push({ ...at, kind, key: node.getAttribute('data-k') ?? node.getAttribute('data-do') ?? '' });
    }
  };
  add('.tb-chooser button.tb-item:not(.tb-noway)', 'item');
  add('.tb-chooser [data-do^="give:"]', 'item');
  add('.tb-chooser [data-do^="opt:"]', 'extra');
  add('.tb-a-prompt button[data-k]', 'prompt');
  add('.tb-a-prompt [data-do="all"], .tb-a-prompt [data-do^="fete-"]', 'prompt');
  add('.tb-a-prompt [data-do="confirm"]', 'confirm');
  add('.tb-a-prompt [data-do="back"]', 'back');
  add('.tb-sides .tb-t.tb-lit, .tb-sides [data-do^="admirers:"]', 'board');
  add('.tb-a-foot .tb-t.tb-lit, .tb-a-right .tb-t.tb-lit', 'board');
  add('.tb-card.tb-can', 'card');
  add('.tb-a-stab button.tb-lit, .tb-tabs button.tb-dotted:not(.tb-on), .tb-a-nav button.tb-dotted', 'tab');
  add('.tb-sheet [data-do="close"]', 'close');
  add('.tb-garden .ibg-side.ibg-marked', 'model-tab');
  // a model under an open panel can't be pressed
  const frame = root.querySelector('.tb-sheet') ? null : root.querySelector('.tb-garden:not([hidden]) .ibg');
  if (frame) {
    const base = frame.getBoundingClientRect();
    for (const button of frame.querySelectorAll('button[data-space][tabindex="0"]')) {
      out.push({ x: base.left + Number(button.dataset.x), y: base.top + Number(button.dataset.y), kind: 'garden', key: button.dataset.space });
    }
  }
  return out;
});

const WEIGHTS = { 'model-tab': 3, card: 10, board: 10, garden: 10, item: 10, prompt: 4, confirm: 30, back: 0.4, tab: 3, extra: 0.6, close: 100 };

function choose(list, rng, state) {
  const weight = (one) => {
    if (one.key === 'b:rest') return 3;
    if (one.key === 'b:end') return 12;
    if (one.key === 'b:second') return 2;
    if (one.key === 'swap' || one.key.startsWith('tool:')) return state.step === 'pay' ? 4 : 0.3;
    if (one.key.startsWith('aud:')) return 1.5;
    if (one.key === 'fete-skip' || one.key === 'fete-again') return 0.3;
    if (one.key === 'fete-next') return 8;
    return WEIGHTS[one.kind] ?? 1;
  };
  let left = random(rng) * list.reduce((n, one) => n + weight(one), 0);
  return list.find((one) => (left -= weight(one)) <= 0) ?? list.at(-1);
}

/** Presses until the end screen, or until `stop` says so. `during(presses, state)` runs between presses. */
async function play(page, seed, { during, stop } = {}) {
  const rng = createRng(`qa-${seed}`);
  let stuck = 0;
  let last = '';
  let presses = 0;
  for (; presses < 4000; presses += 1) {
    await idle(page);
    const state = await look(page);
    if (state.over || (stop && await stop(presses, state))) return presses;
    stuck = state.words === last ? stuck + 1 : 0;
    last = state.words;
    must(stuck < 60, `no progress at ${state.step}: ${(await pressable(page)).map((one) => one.key).slice(0, 20).join(' ')}`);
    if (during) await during(presses, state);
    let list = await pressable(page);
    if (state.armed && list.some((one) => one.kind === 'confirm') && randomInt(rng, 6)) list = list.filter((one) => one.kind === 'confirm');
    if (stuck > 15) list = list.filter((one) => one.kind !== 'extra' && one.key !== 'swap');
    if (await page.locator('.tb-card.ib-card-sel').count() && list.some((one) => one.kind !== 'card')) list = list.filter((one) => one.kind !== 'card');
    if (!list.length) {
      const sheet = page.locator('.tb-sheet [data-do="close"]').locator('visible=true');
      if (await sheet.count()) { await sheet.first().click(); continue; }
      if (await page.locator('.sh-end').count()) return presses;
      // the end screen follows the last fête by a moment
      await page.waitForTimeout(150);
      must(stuck < 30, `nothing to press at ${state.step}: ${state.words.slice(0, 300)}`);
      continue;
    }
    const one = choose(list, rng, state);
    if (page.touch) await page.touchscreen.tap(one.x, one.y);
    else await page.mouse.click(one.x, one.y);
  }
  throw new Error('the game did not end');
}

async function start(page) {
  await page.click('[data-action=start]');
  await page.waitForSelector('.tb-root .tb-gar', { state: 'attached', timeout: 20000 });
}

async function ended(page, label, presses) {
  await page.waitForSelector('.sh-end', { timeout: 30000 });
  const winner = await page.locator('#sh-winner').innerText();
  await page.waitForSelector('.sh-model .ibg:not(.ibg-loading)', { timeout: 15000 });
  await narrow(page, `end screen, ${label}`);
  const worker = await page.evaluate(() => window.qaWorker);
  say(`${label}: a whole game, ${presses} presses, "${winner.replace(/\s+/g, ' ')}"${worker.sent ? `; Worker: ${worker.sent} asked, ${worker.got} answered, ${worker.errors} errors, slowest ${Math.round(worker.slowest)} ms` : ''}`);
  return worker;
}

const clickIf = async (page, selector) => {
  const node = page.locator(selector).locator('visible=true').first();
  if (await node.count()) { await node.click(); return true; }
  return false;
};

/** Opens Insight, goes round its tabs, closes it. */
async function insight(page, name) {
  if (!await clickIf(page, '.tb-root [data-do="insight"]')) {
    await clickIf(page, '.tb-root [data-do="menu"]');
    await page.click('[data-action=menu-insight]');
  }
  await page.waitForSelector('.ins-layer');
  const tabs = page.locator('.ins-layer [role=tab]');
  const count = await tabs.count();
  must(count >= 5, `insight has ${count} tabs`);
  for (let i = 0; i < count; i += 1) await tabs.nth(i).click();
  if (name) await shot(page, name);
  await narrow(page, 'insight');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.ins-layer', { state: 'detached' });
}

async function walk(page, on) {
  if (!await clickIf(page, `.tb-root [data-do="view:${on ? 'walk' : 'sides'}"]`)) return false;
  if (on) await page.waitForSelector('.tb-garden:not([hidden]) .ibg:not(.ibg-loading)', { timeout: 15000 }).catch(() => {});
  return true;
}

/* ---------- the parts ---------- */

const PARTS = {
  async load() {
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      const page = await open({ width, height, touch: width < 700 });
      await settle(page);
      await narrow(page, `first screen ${width}`);
      const first = (await Promise.all(page.loaded)).filter(Boolean);
      const bytes = first.reduce((n, [, size]) => n + size, 0);
      must(bytes <= 2.5 * 1024 * 1024, `first load ${bytes} bytes`);
      await shot(page, `first-screen-${width}`, { fullPage: width < 700 });
      await start(page);
      await settle(page);
      await narrow(page, `table ${width}`);
      const all = (await Promise.all(page.loaded)).filter(Boolean);
      say(`${width}: first load ${first.length} files, ${(bytes / 1024).toFixed(0)} KB; with the table ${all.length} files, ${(all.reduce((n, [, size]) => n + size, 0) / 1024).toFixed(0)} KB`);
      await page.context().close();
    }
  },

  async medium() {
    const page = await open({ set: { [SETTINGS]: { speed: 'skip' } } });
    await page.click('[data-players="2"]');
    await start(page);
    let presses = await play(page, 'medium', { stop: (n) => n >= 60 });
    await idle(page);
    const before = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).game.history.length, SAVE);
    await page.reload();
    await page.waitForSelector('[data-action=resume]');
    const words = await page.locator('[data-action=resume]').innerText();
    await page.click('[data-action=resume]');
    await page.waitForSelector('.tb-root');
    await idle(page);
    const after = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).game.history.length, SAVE);
    must(before > 0 && after >= before, `carry on: ${before} moves before, ${after} after`);
    say(`saved, reloaded and carried on after ${presses} presses ("${words}")`);
    presses += await play(page, 'medium-2');
    await ended(page, '2 players against Medium, 1440', presses);
    await shot(page, 'end-screen-1440', { fullPage: true });
    await page.context().close();
  },

  async easy() {
    const page = await open({ width: 1024, height: 768, set: { [SETTINGS]: { speed: 'skip' }, [SETUP]: { players: 3, seats: seats('human', 'easy', 'easy') } } });
    await start(page);
    let looks = 0;
    let walks = 0;
    const presses = await play(page, 'easy', {
      async during(n, state) {
        if (state.fete || state.armed) return;
        if (n % 37 === 20) { await insight(page, looks ? null : 'insight-1024'); looks += 1; }
        if (n % 23 === 8) { if (await walk(page, true)) { walks += 1; await narrow(page, 'walk round'); if (walks === 1) await shot(page, 'walk-round-1024'); } }
        if (n % 23 === 16) await walk(page, false);
      },
    });
    say(`Insight opened ${looks} times, Walk round ${walks} times`);
    await ended(page, '3 players against Easy, 1024', presses);
    await page.context().close();
  },

  async hard() {
    const page = await open({ set: { [SETTINGS]: { speed: 'skip' }, [SETUP]: { players: 4, seats: seats('human', 'hard', 'medium', 'easy') } } });
    await start(page);
    const presses = await play(page, 'hard');
    const worker = await ended(page, '4 players against Hard, Medium and Easy, 1440', presses);
    must(worker.made === 1 && worker.got > 20 && worker.errors === 0, `Hard did not think in its Worker: ${JSON.stringify(worker)}`);
    await page.context().close();
  },

  async computers() {
    const page = await open({ set: { [SETTINGS]: { speed: 'skip' }, [SETUP]: { players: 4, seats: seats('easy', 'medium', 'hard', 'medium') } } });
    await page.click('.sh-rules-toggle');
    for (const rule of ['build:on', 'rest:3', 'guest:on', 'fete:once', 'walk:split', 'stages:near', 'filler:on']) await page.click(`[data-rule="${rule}"]`);
    await page.click('[data-action=start]');
    await page.waitForSelector('.sh-end', { timeout: 180000 });
    must(/build-on\+rest-3\+guest-on\+fete-once\+walk-split\+stages-near\+filler-on/.test(await page.locator('.sh-rules-used').innerText()), 'the switches show at the end');
    const worker = await ended(page, '4 computers with 7 rule switches', 0);
    must(worker.got > 10 && worker.errors === 0, `Hard did not think in its Worker: ${JSON.stringify(worker)}`);
    await page.context().close();
  },

  async people() {
    const rules = { build: 'on', features: 'on', height: 'on', look: 'down', lay: 'soil', tools: 'first', yard: 'raise', sundial: 'turns', fete: 'floor6' };
    const page = await open({ width: 1024, height: 768, set: { [SETTINGS]: { speed: 'skip' }, [SETUP]: { players: 2, seats: seats('human', 'human'), variants: rules } } });
    await start(page);
    const seen = new Set();
    const presses = await play(page, 'people', { during: (n, state) => { if (state.seat) seen.add(state.seat); } });
    must(seen.size === 2, 'both people were asked');
    await ended(page, '2 people on one screen with 9 rule switches, 1024', presses);
    await page.context().close();
  },

  async phone() {
    const page = await open({ width: 390, height: 844, touch: true, set: { [SETTINGS]: { speed: 'skip' } } });
    await page.click('[data-players="2"]');
    await start(page);
    let looks = 0;
    let walks = 0;
    const presses = await play(page, 'phone', {
      async during(n, state) {
        await narrow(page, `phone, press ${n}, ${state.step}`);
        if (state.fete || state.armed) return;
        if (n === 12) { await insight(page, 'insight-390'); looks += 1; }
        if (n === 25 && await walk(page, true)) { walks += 1; await shot(page, 'walk-round-390'); }
        if (n === 40) await walk(page, false);
      },
    });
    say(`Insight opened ${looks} times, Walk round ${walks} times`);
    await ended(page, '2 players by touch, 390', presses);
    await shot(page, 'end-screen-390', { fullPage: true });
    await page.context().close();
  },

  async blocked() {
    const page = await open({ blocked: true });
    must(/blocking storage/.test(await page.locator('.sh-form').innerText()), 'the first screen says storage is blocked');
    await page.click('[data-players="2"]');
    await start(page);
    await page.click('.tb-root [data-do="menu"]');
    await page.click('[data-speed=skip]');
    await page.click('.sh-menu [data-action=close]');
    const presses = await play(page, 'blocked');
    await ended(page, 'storage blocked, 2 players', presses);
    await page.context().close();
  },

  async speed() {
    const page = await open();
    await start(page);
    const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.speed, SETTINGS);
    await page.click('.tb-root [data-do="speed"]');
    const now = await stored();
    must(now === 'fast', `the Speed button is kept: ${now}`);
    await page.click('.tb-root [data-do="menu"]');
    must(await page.locator('.sh-menu [data-speed=fast][aria-pressed=true], .sh-menu [data-speed=fast][aria-checked=true]').count() === 1, 'the menu shows the new speed');
    await page.click('.sh-menu [data-action=close]');
    await page.reload();
    await page.waitForSelector('[data-action=resume]');
    await page.click('[data-action=resume]');
    await page.waitForSelector('.tb-root [data-do="speed"]');
    must(/Fast/.test(await page.textContent('.tb-root [data-do="speed"]')), 'the speed is kept after a reload');
    say('the table’s Speed button is shown by the menu and kept');
    await page.context().close();
  },
};

let failed = false;
try {
  must(PARTS[PART], `There is no part "${PART}".`);
  await PARTS[PART]();
} catch (error) {
  failed = true;
  console.log(`FAIL ${PART}: ${error.message.split('\n').slice(0, 8).join('\n')}`);
}
if (problems.length) { failed = true; console.log(`FAIL console:\n${[...new Set(problems)].slice(0, 12).join('\n')}`); }
if (site.missing.length) { failed = true; console.log(`FAIL missing files: ${[...new Set(site.missing)].join(' ')}`); }
const sent = outside.filter((url) => !url.startsWith('https://www.wombatgamefactory.com/'));
if (sent.length) { failed = true; console.log(`FAIL requests left the machine: ${sent.join(' ')}`); }
console.log(`${failed ? 'FAILED' : 'PASSED'} ${PART} (${seconds()} s)`);
await browser.close();
site.close();
process.exitCode = failed ? 1 : 0;
