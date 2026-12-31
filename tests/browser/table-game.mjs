// Plays the game table in a headless browser with real pointer events and keys.
// Needs Playwright (set NODE_PATH if it is installed globally). Not part of `npm test`.
// Run it in parts, one at a time, each about a minute:
//
//   node tests/browser/table-game.mjs 2|3|4        a whole game at that many players
//   node tests/browser/table-game.mjs phone        a whole two-player game by touch at 390 x 844
//   node tests/browser/table-game.mjs switches     whole games with every rule switch changed
//   node tests/browser/table-game.mjs keys         turns played with the keyboard alone
//   node tests/browser/table-game.mjs checks       two presses, reasons, speeds, the fête, sizes
//   node tests/browser/table-game.mjs moments [--shots <folder>]   pictures of the main states
//
// Screenshots are never written over: a second run adds -v2, -v3 and so on.

import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng, random, randomInt } from '../../src/engine/rng.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(join(process.env.NODE_PATH ?? join(process.env.APPDATA ?? '', 'npm/node_modules'), 'playwright')); }

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null;
const WHAT = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '2';
const SIZES = [[1440, 900], [1024, 768], [390, 844]];
const EVERY_SWITCH = 'build-on+rest-3+guest-on+features-on+fete-once+height-on+look-down+walk-split+lay-soil+stages-near+filler-on+tools-first+yard-raise';

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = resolve(join(ROOT, path));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/tests/browser/table.html`;
const browser = await playwright.chromium.launch();

const must = (truth, message) => { if (!truth) throw new Error(message); };
const started = Date.now();
const say = (text) => console.log(`ok  ${text}  (${Math.round((Date.now() - started) / 1000)} s)`);

async function open(query, { width = 1440, height = 900, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.problems = [];
  page.touch = touch;
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) page.problems.push(message.text()); });
  page.on('pageerror', (error) => page.problems.push(error.stack ?? error.message));
  page.on('response', (answer) => { if (answer.status() >= 400) page.problems.push(`${answer.status()} ${answer.url()}`); });
  page.on('crash', () => { console.error(`FAILED: the page crashed (${query})`); process.exit(1); });
  await page.goto(`${address}?${query}`);
  await page.waitForSelector('.tb-side .tb-gar', { state: 'attached' });
  await page.evaluate(() => window.table.ready);
  return page;
}

async function close(page) {
  must(!page.problems.length, `browser problems: ${page.problems.slice(0, 4).join('; ')}`);
  const stats = await page.evaluate(() => ({ ...window.table.stats, bots: window.ctl.botRefusals }));
  must(stats.bots === 0, 'a computer move was refused');
  must(stats.refused === 0, 'the table sent a choice that was refused');
  must(stats.fallbacks === 0, `fallback buttons: ${stats.fallbacks} (${stats.fallbackIds.slice(0, 5).join(', ')})`);
  await page.context().close();
  return stats;
}

/** Waits until the table waits for a press: your choice, a step of the fête, or the end. */
const idle = (page) => page.waitForFunction(() => {
  const root = document.querySelector('.tb-root');
  if (window.finished) return true;
  if (root.dataset.turning) return false; // the model is on its way round
  if (root.dataset.fete) return Boolean(root.querySelector('.tb-a-prompt [data-do="fete-next"]'));
  return root.dataset.busy === '';
}, null, { timeout: 30000, polling: 30 });

const look = (page) => page.evaluate(() => {
  const root = document.querySelector('.tb-root');
  return { step: root.dataset.step, armed: root.dataset.armed, fete: root.dataset.fete, history: window.ctl.history.length, state: JSON.stringify(window.ctl.state).length, finished: window.finished };
});

/** Everything on the screen that a press would do something with, and where to press it. */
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
      if (at) out.push({ ...at, kind, key: node.getAttribute('data-k') ?? node.getAttribute('data-do') ?? node.textContent.trim().slice(0, 40) });
    }
  };
  add('.tb-chooser button.tb-item:not(.tb-noway)', 'item');
  add('.tb-chooser [data-do^="give:"]', 'item');
  add('.tb-chooser [data-do^="opt:"]', 'extra');
  add('.tb-a-prompt button[data-k]', 'prompt');
  add('.tb-a-prompt [data-do="all"], .tb-a-prompt [data-do^="fete-"]', 'prompt');
  add('.tb-a-prompt [data-do="confirm"]', 'confirm');
  add('.tb-a-prompt [data-do="back"]', 'back');
  add('.tb-sides .tb-t.tb-lit', 'board');
  add('.tb-sides [data-do^="admirers:"]', 'board');
  add('.tb-a-foot .tb-t.tb-lit, .tb-a-right .tb-t.tb-lit', 'board');
  add('.tb-card.tb-can', 'card');
  add('.tb-a-stab button.tb-lit', 'tab');
  add('.tb-tabs button.tb-dotted:not(.tb-on)', 'tab');
  add('.tb-a-nav button.tb-dotted', 'tab');
  add('.tb-sheet [data-do="close"]', 'close');
  add('.tb-garden .ibg-side.ibg-marked', 'model-tab');
  // a model under an open panel can't be pressed
  if (!root.querySelector('.tb-garden').hidden && !root.querySelector('.tb-sheet')) {
    const frame = root.querySelector('.tb-garden .ibg');
    if (frame) {
      const base = frame.getBoundingClientRect();
      for (const button of frame.querySelectorAll('button[data-space][tabindex="0"]')) {
        out.push({ x: base.left + Number(button.dataset.x), y: base.top + Number(button.dataset.y), kind: 'garden', key: button.dataset.space });
      }
    }
  }
  return out;
});

const tap = (page, at) => (page.touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));

const WEIGHTS = { 'model-tab': 3, card: 10, board: 10, garden: 10, item: 10, prompt: 4, confirm: 30, back: 0.4, tab: 3, extra: 0.6, close: 100 };

function choose(list, rng, state) {
  const weight = (one) => {
    if (one.key === 'b:rest') return 3;
    if (one.key === 'b:end') return 12;
    if (one.key === 'b:second') return 2;
    if (one.key === 'swap' || one.key?.startsWith('tool:')) return state.step === 'pay' ? 4 : 0.3;
    if (one.key?.startsWith('aud:')) return 1.5;
    if (one.key === 'fete-skip' || one.key === 'fete-again') return 0.3;
    if (one.key === 'fete-next') return 8;
    return WEIGHTS[one.kind] ?? 1;
  };
  let left = random(rng) * list.reduce((n, one) => n + weight(one), 0);
  return list.find((one) => (left -= weight(one)) <= 0) ?? list.at(-1);
}

/** Press something that can't be chosen: the table must say why, and do nothing. */
async function pressWrong(page, rng, counts) {
  const at = await page.evaluate((r) => {
    const nodes = [...document.querySelectorAll('.tb-card:not(.tb-can), .tb-sides .tb-empty:not(.tb-lit), .tb-sides .ib-stg:not(.tb-lit), .tb-sides .tb-ar.tb-t:not(.tb-lit), .tb-btm .ib-off, .tb-a-prompt .ib-off')]
      .filter((n) => { if (!n.getClientRects().length) return false; const b = n.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return hit && (n === hit || n.contains(hit)); });
    if (!nodes.length) return null;
    const node = nodes[Math.floor(r * nodes.length)];
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, what: node.getAttribute('data-k') };
  }, random(rng));
  if (!at) return;
  const before = await look(page);
  await tap(page, at);
  const after = await look(page);
  if (after.armed !== before.armed) return; // it turned out to be a choice
  const words = await page.evaluate(() => { const b = document.querySelector('.tb-bubble'); return b.hidden ? '' : b.textContent; });
  must(words.length > 8, `no reason given for ${at.what} at ${before.step}`);
  must(after.history === before.history, `${at.what} did something`);
  counts.reasons += 1;
}

/** One whole game, pressing what a player could press. */
async function play(query, seed, options = {}) {
  const page = await open(`${query}&tempo=${options.tempo ?? 0}&seed=${seed}`, options);
  const rng = createRng(`clicks-${seed}`);
  const counts = { presses: 0, previews: 0, reasons: 0, steps: new Set(), fetes: new Set(), garden: 0, undone: 0 };
  let stuck = 0;
  let last = '';
  for (; counts.presses < 4000; counts.presses += 1) {
    await idle(page);
    const state = await look(page);
    if (state.finished) break;
    counts.steps.add(state.step);
    if (state.fete) counts.fetes.add(state.fete);
    const mark = `${state.history}|${state.state}|${state.fete}`;
    stuck = mark === last ? stuck + 1 : 0;
    last = mark;
    if (stuck === 59 && process.env.TB_DEBUG) await page.screenshot({ path: join(process.env.TB_DEBUG, 'stuck.png') });
    must(stuck < 60, `no progress at ${state.step}: ${JSON.stringify((await pressable(page)).map((one) => `${one.kind} ${one.key}`).slice(0, 30))}`);
    if (!state.fete && randomInt(rng, 25) === 0) await pressWrong(page, rng, counts);
    // (a panel open over a phone covers the view buttons, as it should)
    if (!state.fete && options.walk && randomInt(rng, 30) === 0 && !await page.locator('.tb-sheet').count()) {
      const button = page.locator(`[data-do="view:${randomInt(rng, 2) ? 'walk' : 'sides'}"]`).locator('visible=true').first();
      if (await button.count()) await button.click();
    }
    if (!state.fete && randomInt(rng, 40) === 0 && await page.locator('.tb-a-prompt [data-do="undo"]').count()) {
      await page.locator('.tb-a-prompt [data-do="undo"]').click();
      counts.undone += 1;
      continue;
    }
    let list = await pressable(page);
    // with something armed, mostly say yes to it
    if (state.armed && list.some((one) => one.kind === 'confirm') && randomInt(rng, 6)) list = list.filter((one) => one.kind === 'confirm');
    if (stuck > 15) list = list.filter((one) => one.kind !== 'extra' && one.key !== 'swap');
    // with a card chosen, do something with it (or go back) rather than change card
    if (await page.locator('.tb-card.ib-card-sel').count() && list.some((one) => one.kind !== 'card')) list = list.filter((one) => one.kind !== 'card');
    if (!list.length) {
      const sheet = page.locator('.tb-sheet [data-do="close"]');
      if (await sheet.count()) { await sheet.first().click(); continue; }
      const next = await page.evaluate(() => ({ html: document.querySelector('.tb-a-prompt').textContent, tabs: document.querySelectorAll('.tb-a-stab button').length }));
      throw new Error(`nothing to press at ${state.step}: ${next.html} ${page.problems.slice(0, 3).join(' | ')}`);
    }
    const one = choose(list, rng, state);
    if (one.kind === 'garden') counts.garden += 1;
    if (!page.touch && one.kind !== 'garden' && one.kind !== 'model-tab') {
      await page.mouse.move(one.x, one.y);
      const under = await page.evaluate(({ x, y }) => { const n = document.elementFromPoint(x, y)?.closest('[data-k], [data-do]'); return n ? n.getAttribute('data-k') ?? n.getAttribute('data-do') : ''; }, one);
      // goods buttons and storehouse boxes share a name, so only a different name is a fault
      must(under === one.key || one.kind === 'item', `pointing at ${one.key} moved it away (now over "${under}")`);
    }
    await tap(page, one);
    // the first press shows, it doesn't do
    const after = await look(page);
    if (after.armed && after.armed !== state.armed) {
      must(after.history === state.history && after.state === state.state, `the first press on ${one.key} already did it`);
      const words = await page.textContent('.tb-a-prompt .tb-tx');
      must(words.length > 20, `no price or result for ${one.key}`);
      counts.previews += 1;
    }
  }
  const state = await look(page);
  must(state.finished === 1, `${query}: the game did not end (${state.step})`);
  if (options.check) await options.check(page);
  const stats = await close(page);
  return { ...counts, beats: stats.beats };
}

async function wholeGame(players) {
  const out = await play(`players=${players}`, `game-${players}`, { walk: true });
  say(`${players} players: a whole game, ${out.presses} presses, ${out.previews} shown before being done, ${out.reasons} refusals explained, ${out.undone} undone, ${out.garden} presses on the model, ${out.steps.size} kinds of question (${[...out.steps].join(' ')}), fête stages ${[...out.fetes].join(' ')}; fallback buttons 0`);
}

async function phone() {
  const out = await play('players=2', 'phone-game', { width: 390, height: 844, touch: true, walk: true, check: (page) => layout(page, 'the end on a phone') });
  say(`phone, by touch: a whole two-player game, ${out.presses} presses, ${out.previews} shown first, ${out.reasons} refusals explained; fallback buttons 0`);
}

async function switches() {
  const a = await play(`players=3&humans=1&rules=${encodeURIComponent(EVERY_SWITCH)}`, 'switches-3', { walk: true });
  say(`every switch, 3 players: a whole game, ${a.presses} presses, steps ${[...a.steps].join(' ')}; fallback buttons 0`);
  const b = await play(`players=2&humans=2&rules=${encodeURIComponent('sundial-turns+fete-floor6+look-down+height-on')}`, 'switches-2');
  say(`two people, alternating Sundial: a whole game, ${b.presses} presses; fallback buttons 0`);
}

/** Nothing scrolls sideways, leaves the window, is cut off or is too small to read. */
async function layout(page, where, { scrolls = false } = {}) {
  const faults = await page.evaluate((mayScroll) => {
    const out = [];
    const root = document.querySelector('.tb-root');
    if (root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways');
    if (!mayScroll && root.scrollHeight > root.clientHeight + 1) out.push(`scrolls down (${root.scrollHeight} in ${root.clientHeight})`);
    const name = (n) => `${n.className.toString().split(' ').filter((c) => c.startsWith('tb-') || c.startsWith('ib-')).join('.') || n.tagName}`;
    for (const node of root.querySelectorAll('.tb-a-top, .tb-a-prompt, .tb-side, .tb-a-foot > *, .tb-card, .tb-a-left > *, .tb-nur, .tb-feat, .tb-tls, .tb-fav, .tb-chooser, .tb-ev')) {
      if (!node.getClientRects().length) continue;
      const box = node.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || (!mayScroll && box.bottom > innerHeight + 1)) out.push(`${name(node)} leaves the window (${Math.round(box.right)} x ${Math.round(box.bottom)})`);
    }
    // parts that must show all they hold
    for (const node of root.querySelectorAll('.tb-tx, .tb-side, .tb-store, .tb-pen, .tb-have > button, .tb-card, .tb-pt, .tb-a-top .tb-top')) {
      if (!node.getClientRects().length) continue;
      const scroller = node.classList.contains('tb-side') && getComputedStyle(node).overflowY === 'auto';
      if (!scroller && node.scrollHeight > node.clientHeight + 3) out.push(`${name(node)} is cut off below (${node.scrollHeight} in ${node.clientHeight})`);
      if (node.scrollWidth > node.clientWidth + 3) out.push(`${name(node)} is cut off at the side (${node.scrollWidth} in ${node.clientWidth})`);
    }
    for (const node of root.querySelectorAll('.tb-side .tb-own, .tb-side .tb-adm, .tb-side .tb-lake')) {
      if (!node.getClientRects().length) continue;
      const side = node.closest('.tb-side');
      if (getComputedStyle(side).overflowY !== 'auto' && node.getBoundingClientRect().bottom > side.getBoundingClientRect().bottom + 2) out.push(`${name(node)} falls out of its side`);
      for (const part of node.querySelectorAll('button, .ib-slot, .tb-bx, .ib-stg')) {
        if (!part.getClientRects().length) continue;
        const a = part.getBoundingClientRect();
        const b = side.getBoundingClientRect();
        if (a.right > b.right + 1 || a.left < b.left - 1) out.push(`${name(part)} sticks out of the side`);
      }
    }
    // every button of the prompt is wholly inside it
    const prompt = root.querySelector('.tb-prompt');
    for (const button of prompt.querySelectorAll('button')) {
      const a = button.getBoundingClientRect();
      const b = prompt.getBoundingClientRect();
      if (a.top < b.top - 1 || a.bottom > b.bottom + 1 || a.right > b.right + 1) out.push(`the prompt cuts off "${button.textContent.slice(0, 24)}"`);
    }
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode;
      const node = text.parentElement;
      if (!text.nodeValue.trim() || !node.getClientRects().length || node.closest('.ib-sr, .tb-garden, svg')) continue;
      const size = parseFloat(getComputedStyle(node).fontSize);
      if (size > 0 && size < 13) out.push(`text of ${size}px: "${text.nodeValue.trim().slice(0, 20)}" in ${name(node)}`);
    }
    return [...new Set(out)];
  }, scrolls);
  must(!faults.length, `layout, ${where}: ${faults.slice(0, 8).join('; ')}`);
}

function file(name) {
  mkdirSync(SHOTS, { recursive: true });
  let path = join(SHOTS, `${name}.png`);
  for (let v = 2; existsSync(path); v += 1) path = join(SHOTS, `${name}-v${v}.png`);
  return path;
}

async function snap(page, name, options = {}) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete));
  await page.waitForTimeout(650); // the longest animation is 0.6 s
  if (SHOTS) await page.screenshot({ path: file(name) });
  await layout(page, name, options);
}

const visible = (page, selector) => page.locator(selector).locator('visible=true').first();

/** Picks a card that has a place, then a place, so that its price and result show. */
async function arm(page) {
  const count = await page.locator('.tb-card.tb-can').count();
  for (let i = 0; i < count; i += 1) {
    const card = page.locator('.tb-card.tb-can').nth(i);
    if (!/To|Any side/.test(await card.textContent()) && !(await card.locator('.ib-card-foot .ib-gd').count())) continue;
    await card.click();
    const spot = visible(page, '.tb-sides [data-k^="sp:"].tb-lit, .tb-sides [data-k^="ls:"].tb-lit, .tb-sides [data-k^="act:"].tb-lit');
    if (await spot.count()) {
      await spot.click();
      if (await page.getAttribute('.tb-root', 'data-armed')) return true;
    }
    await page.locator('.tb-a-prompt [data-do="back"]').click();
  }
  return false;
}

async function moments() {
  for (const [width, height] of SIZES) {
    const size = `${width}x${height}`;
    const phoneSize = { width, height, touch: width < 700 };

    let page = await open('players=4&seed=shots&warm=260&until=turn&speed=step&garden=1', phoneSize);
    await idle(page);
    if (await visible(page, '.tb-sheet-since').count()) await page.click('.tb-sheet-since [data-do="close"]');
    await snap(page, `1-your-turn-${size}`);
    must(await arm(page), 'a position with something to show');
    await snap(page, `2-result-preview-${size}`);
    await close(page);

    // a rival's turn, stopped a few steps in
    page = await open('players=4&seed=shots&warm=200&until=rival&speed=step&garden=1', phoneSize);
    await page.waitForSelector('[data-do="next"]');
    for (let i = 0; i < 40; i += 1) {
      const said = await page.locator('.tb-ev li').count();
      if (said >= 3 && await page.evaluate(() => window.ctl.turnSeat !== 0)) break;
      await page.locator('[data-do="next"]').click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(60);
    }
    await snap(page, `3-rival-turn-${size}`);
    await close(page);

    page = await open('players=4&seed=rest-1&until=rest1&tempo=0', phoneSize);
    await idle(page);
    if (await visible(page, '.tb-sheet-since').count()) await page.click('.tb-sheet-since [data-do="close"]');
    await page.click('[data-k="b:rest"]');
    await snap(page, `4-rest-${size}`);
    await page.click('.tb-a-prompt [data-do="confirm"]');
    let fete = false;
    for (let i = 0; i < 40 && !fete; i += 1) {
      await idle(page);
      const state = await look(page);
      if (state.fete) { fete = true; break; }
      if (state.step === 'stroll' && !(await page.locator('.tb-a-prompt [data-do="confirm"]').count())) {
        if (i === 0) await snap(page, `4b-stroll-${size}`);
        await page.click('[data-k="b:walkOn"]');
      } else await page.locator('.tb-a-prompt button[data-k], .tb-chooser .tb-item, .tb-a-prompt [data-do="confirm"]').first().click();
    }
    must(fete, 'the Rest brought the fête');
    must(await page.locator('[data-do="fete-skip"]').count(), 'a fête with statues to walk past');
    await snap(page, `5-fete-${size}`);
    // the fête's table can be read: the side now being walked, the total and the points
    const readable = await page.evaluate(() => [...document.querySelectorAll('.tb-fete tr.tb-cur, .tb-fete tr.tb-tot, .tb-fete tbody tr:last-child')].every((row) => {
      const r = row.getBoundingClientRect();
      const box = document.querySelector('.tb-a-right').getBoundingClientRect();
      return r.height > 0 && r.top >= box.top - 1 && r.bottom <= Math.min(box.bottom, innerHeight) + 1;
    }));
    must(readable, `the fête table can be read at ${size}`);
    await page.click('[data-do="fete-skip"]');
    await idle(page);
    await snap(page, `5b-fete-result-${size}`);
    await close(page);
    say(`pictures and layout at ${size}: your turn, result preview, rival’s turn, Rest, fête`);
  }
}

/** Too many goods, on your own turn and on a rival's: the swap beside the discards. */
async function storehouseLimit() {
  const cases = [['your own turn', 'full-0', 'discard-own', true], ['a rival’s turn', 'full-2', 'discard-rival', false]];
  for (const [what, seed, until, own] of cases) {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const size = `${width}x${height}`;
      const query = `players=2&seed=${seed}&until=${until}&tempo=0`;
      const at = { width, height, touch: width < 700 };

      // Swap: beside the discards, with what it would do.
      let page = await open(query, at);
      await idle(page);
      must((await look(page)).step === 'discard', `a discard on ${what}`);
      must(await page.evaluate(() => window.ctl.turnSeat === window.ctl.seat) === own, `it is ${what}`);
      must(await page.evaluate(() => window.ctl.step.extras.some((one) => one.id === 'swap')), 'the engine offers the swap');
      const words = await page.textContent('.tb-a-prompt');
      must(/storehouse is too full/.test(words) && /can keep 8/.test(words), `whose storehouse and why: ${words}`);
      must(own ? !/It is .*’s turn/.test(words) : /It is Charles’s turn/.test(words), `whose turn: ${words}`);
      must(own || /The \S+ boat paid you \d/.test(words), `what brought the goods: ${words}`);
      const swap = page.locator('.tb-chooser [data-k="swap"]');
      must(/3 goods become 1 ducat: (nothing to discard|then discard \d)/.test(await swap.textContent()), 'the swap says what it would do');
      await snap(page, `9-storehouse-full-${own ? 'own' : 'rival'}-${size}`, { scrolls: false });
      let before = await look(page);
      await swap.click();
      await idle(page);
      must((await look(page)).step === 'give', 'the swap asks for three goods');
      for (let i = 0; i < 6 && !(await look(page)).armed; i += 1) await visible(page, '.tb-chooser [data-do^="give:"]:not(.ib-off)').click();
      must((await look(page)).armed && (await look(page)).history === before.history, 'three goods chosen, nothing done yet');
      must(/for/.test(await page.textContent('.tb-a-prompt')), 'the swap is said before it is done');
      await page.click('.tb-a-prompt [data-do="confirm"]');
      await idle(page);
      must((await look(page)).history > before.history, 'the swap is done');
      await close(page);

      // Discard: the first press shows, the second does.
      page = await open(query, at);
      await idle(page);
      before = await look(page);
      const good = page.locator('.tb-chooser [data-k^="pick:discard"]').first();
      await good.click();
      let now = await look(page);
      must(now.armed && now.history === before.history, 'the first press only shows');
      must(/the good is lost/.test(await page.textContent('.tb-a-prompt')), 'and says the good is lost');
      await page.click('.tb-a-prompt [data-do="confirm"]');
      await idle(page);
      must((await look(page)).history > before.history, 'the second press discards');
      await close(page);
    }
  }
  say('too many goods on your own turn and on a rival’s: whose, why, the swap and its result, at 1440 and 390');
}

async function checks() {
  // Two presses, keeping the price in words; Back undoes the choice, not the game.
  let page = await open('players=4&seed=alpha&first=0&tempo=0');
  await idle(page);
  await page.click('[data-do="card:1"]');
  const before = await look(page);
  await page.click('[data-k="sp:GS-AVI-L2"]');
  let now = await look(page);
  must(now.armed && now.history === before.history, 'the first press only shows');
  const words = await page.textContent('.tb-a-prompt');
  must(/You pay/.test(words) && /0 → 3/.test(words) && /20 → 17/.test(words), `price and result: ${words}`);
  must(await page.locator('.tb-side[data-side="1"] .tb-sh .ib-view.ib-chg').count() === 1, 'the view shows old and new at its place');
  must(await page.locator('[data-k="sp:GS-AVI-L1"] .ib-ghost, [data-k="sp:GS-AVI-L2"] .ib-ghost').count() >= 1, 'a ghost plinth');
  await page.click('.tb-a-prompt [data-do="back"]');
  now = await look(page);
  must(!now.armed && now.history === before.history, 'Back takes back the pointing only');
  await page.mouse.move(5, 5);
  await page.hover('[data-k="sp:GS-AVI-L1"]');
  must(/You pay/.test(await page.textContent('.tb-a-prompt')), 'pointing shows the result');
  await page.click('[data-k="sp:GS-AVI-L1"]');
  await page.click('[data-k="sp:GS-AVI-L1"]');
  must((await look(page)).history > before.history, 'the second press does it');
  await idle(page);
  await page.click('[data-do="card:1"]');
  must(/This card is at the Aviary/.test(await page.textContent('.tb-bubble')), 'a used card says where it is');
  await close(page);
  say('first press shows, second does; pointing shows; a used card says why');

  // Every step of a turn is shown in words and can be hurried; a press finishes a step.
  page = await open('players=3&seed=speeds&first=0&speed=step&firstpress=1');
  await idle(page);
  await page.click('[data-do="card:0"]');
  await page.click('[data-k="act:0"]');
  await page.waitForSelector('[data-do="next"]');
  let nexts = 0;
  for (; nexts < 80 && await page.locator('[data-do="next"]').count(); nexts += 1) {
    must((await page.textContent('.tb-a-prompt h1')).length > 6, 'each step is said');
    await page.locator('[data-do="next"]').click({ timeout: 1000 }).catch(() => {}); // the last one may just have gone
  }
  must(nexts >= 2, 'at Step speed it waits for Next');
  await close(page);
  page = await open('players=4&seed=speeds-4&first=1&speed=normal');
  await page.waitForSelector('[data-do="speed"]');
  await page.click('[data-do="speed"]');
  must(/Fast/.test(await page.textContent('[data-do="speed"]')), 'the speed button goes round');
  must((await page.evaluate(() => window.calls.settings)).at(-1)?.speed === 'fast', 'the shell is told of the new speed');
  await page.click('[data-do="skip"]');
  await idle(page);
  must((await look(page)).step === 'turn', 'Skip goes straight to your turn');
  await close(page);
  say('Step waits, the speed button goes round, Skip goes to your turn');

  // All computers: the game runs by itself to the end, fêtes and all.
  page = await open('players=2&humans=0&seed=watch&speed=skip');
  await page.waitForFunction(() => window.finished === 1, null, { timeout: 40000 });
  await close(page);
  page = await open('players=3&humans=0&seed=watch-3&tempo=0');
  await page.waitForFunction(() => window.finished === 1, null, { timeout: 60000 });
  await close(page);
  say('all computers: games run to the end by themselves');

  // Insight holds the game; Menu and How to play are asked for.
  page = await open('players=4&seed=alpha&first=1&speed=fast');
  await page.click('[data-do="insight"]');
  const held = (await look(page)).history;
  await page.waitForTimeout(1500);
  must((await look(page)).history <= held + 12, 'the insight panel holds the game');
  const still = (await look(page)).history;
  await page.waitForTimeout(800);
  must((await look(page)).history === still, 'and it stays held');
  await page.click('.stand-close');
  await idle(page);
  await page.click('[data-do="menu"]');
  await page.click('[data-do="help"]');
  const calls = await page.evaluate(() => window.calls);
  must(calls.menu === 1 && calls.help === 1 && calls.insight === 1, `buttons: ${JSON.stringify(calls)}`);
  await close(page);
  say('Insight holds the game; Menu and How to play ask the shell');

  // A window under 768 high uses the middle layout and scrolls; wider windows stay centred.
  page = await open('players=2&humans=2&seed=low&warm=40&until=turn', { width: 1280, height: 700 });
  await idle(page);
  await layout(page, '1280 x 700', { scrolls: true });
  must(await page.getAttribute('.tb-root', 'data-size') === 'mid', 'the middle layout');
  if (SHOTS) await page.screenshot({ path: file('6-two-people-1280x700') });
  await page.setViewportSize({ width: 2560, height: 1200 });
  await page.waitForTimeout(200);
  await layout(page, '2560 x 1200');
  await page.setViewportSize({ width: 360, height: 700 });
  await page.waitForTimeout(200);
  await layout(page, '360 x 700', { scrolls: true });
  await close(page);
  page = await open('players=3&humans=3&seed=three&warm=200&until=turn&rules=look-down%2Bheight-on%2Bfete-once');
  await idle(page);
  await snap(page, '7-three-players-switches-1440x900');
  must(/’s turn|play a card|played 4/.test(await page.textContent('.tb-a-prompt')), 'whose turn, by name');
  must(!/Your turn/.test(await page.textContent('.tb-a-prompt h1')), 'several people: by name');
  await close(page);
  say('1280 x 700, 2560 x 1200 and 360 x 700; three people, named');

  // The phone's panels.
  page = await open('players=4&seed=shots&warm=260&until=turn', { width: 390, height: 844, touch: true });
  await idle(page);
  if (await visible(page, '.tb-sheet-since').count()) await page.click('.tb-sheet-since [data-do="close"]');
  for (const [do_, name] of [['open:rivals', '8-phone-rivals-390x844'], ['open:market', '8-phone-market-390x844'], ['open:board', '8-phone-board-390x844']]) {
    await page.tap(`.tb-a-nav [data-do="${do_}"]`);
    await snap(page, name, { scrolls: true });
    await page.tap('.tb-sheet [data-do="close"]');
  }
  await close(page);
  say('phone panels: Rivals, Nursery and features, My board');

  await storehouseLimit();
}

/** Tab to the wanted thing, then Enter: everything must be reachable so. */
async function focusKey(page, key) {
  const focused = () => page.evaluate(() => { const n = document.activeElement; return n?.getAttribute('data-k') ?? n?.getAttribute('data-do') ?? ''; });
  for (let i = 0; i < 400; i += 1) {
    if (await focused() === key) return true;
    await page.keyboard.press('Tab');
  }
  return false;
}

async function keys() {
  const page = await open('players=3&seed=keys&first=0&tempo=0');
  const rng = createRng('keys');
  let turns = 0;
  let presses = 0;
  let cards = 0;
  const trail = [];
  for (let guard = 0; guard < 500 && turns < 10; guard += 1) {
    await idle(page);
    const state = await look(page);
    if (state.finished) break;
    if (state.fete) { must(await focusKey(page, 'fete-next'), 'Walk on by keyboard'); await page.keyboard.press('Enter'); continue; }
    if (state.armed) {
      // the main button, or Enter on the thing pointed at again
      must(await focusKey(page, 'confirm'), 'the main button is reached by keyboard');
      await page.keyboard.press('Enter');
      presses += 1;
      continue;
    }
    const list = await pressable(page);
    trail.push(`${state.step}:${state.history} [${list.map((one) => one.key).join(' ').slice(0, 90)}]`);
    const card = state.step === 'turn' && !(await page.locator('.tb-card.ib-card-sel').count());
    if (card) {
      turns += 1;
      if (list.some((one) => one.key === 'b:rest') && randomInt(rng, 3) === 0) { await page.keyboard.press('r'); continue; }
      const playable = list.filter((one) => one.kind === 'card');
      const index = Number(playable[randomInt(rng, playable.length)].key.split(':')[1]);
      await page.keyboard.press(String(index + 1));
      cards += 1;
      continue;
    }
    if (list.some((one) => one.key === 'b:end') && randomInt(rng, 4)) { await page.keyboard.press('e'); continue; }
    let choices = list.filter((one) => ['board', 'item', 'prompt', 'confirm'].includes(one.kind) && one.key !== 'swap');
    if (!choices.length) choices = list.filter((one) => one.kind !== 'card');
    if (!choices.length) { await page.keyboard.press('Escape'); continue; }
    const one = choose(choices, rng, state);
    const name = one.key;
    // arrows move among the marked spaces
    if (one.kind === 'board' && randomInt(rng, 2)) await page.keyboard.press('ArrowRight');
    must(await focusKey(page, name), `the keyboard does not reach ${name} at ${state.step}`);
    await page.keyboard.press('Enter');
    presses += 1;
    const after = await look(page);
    if (after.armed) {
      must(after.history === state.history, 'the first Enter only shows');
      const focus = await page.evaluate(() => document.activeElement?.getAttribute('data-k') ?? document.activeElement?.getAttribute('data-do'));
      if (focus !== name) must(await focusKey(page, 'confirm'), 'focus is kept or the main button is near');
    }
  }
  if (turns < 10 && process.env.TB_DEBUG) await page.screenshot({ path: join(process.env.TB_DEBUG, 'stuck.png') });
  must(turns >= 10, `keyboard: only ${turns} turns; last: ${trail.slice(-12).join(' | ')}`);
  await page.keyboard.press('v');
  await page.waitForSelector('.tb-garden .ibg:not(.ibg-loading)');
  await page.keyboard.press('v');
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  must((await page.evaluate(() => window.calls)).help === 1, 'H asks for How to play');
  await page.click('.stand-close');
  await close(page);
  say(`keyboard alone: ${turns} turns, ${cards} cards chosen by number, ${presses} presses, V, H and I`);
}

let failed = false;
try {
  if (['2', '3', '4'].includes(WHAT)) await wholeGame(Number(WHAT));
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'switches') await switches();
  else if (WHAT === 'keys') await keys();
  else if (WHAT === 'checks') await checks();
  else if (WHAT === 'moments') await moments();
  else throw new Error(`There is no part "${WHAT}".`);
} catch (error) {
  failed = true;
  console.error(`FAIL  ${error.stack}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
