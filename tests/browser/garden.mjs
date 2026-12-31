// The turnable garden in a headless browser, with real pointer events and keys.
// Needs Playwright. Not part of `npm test`.
//
//   node tests/browser/garden.mjs [shots|clicks|input|frames|all]
//        [--shots <folder>] [--browser chromium|firefox|webkit] [--throttle 4]

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(join(process.env.NODE_PATH ?? join(process.env.APPDATA ?? '', 'npm', 'node_modules'), 'playwright')); }

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const ENGINE = arg('--browser', 'chromium');
const SHOTS = arg('--shots', null);
const WHAT = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'all';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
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
const address = `http://127.0.0.1:${server.address().port}/tests/browser/garden.html`;
// Frame times are taken with the graphics card where there is one.
const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' && (WHAT === 'frames' || WHAT === 'all')
  ? { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});

const problems = [];
const failures = [];
const must = (truth, message) => { if (!truth) failures.push(message); };

async function open(query, viewport = { width: 1280, height: 960 }, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  const page = await context.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()} ${m.location().url}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.name} ${e.message} ${e.stack}`));
  page.on('response', (a) => { if (a.status() >= 400) problems.push(`${a.status()} ${a.url()}`); });
  await page.goto(`${address}?bare=1&${query}`);
  await page.waitForFunction(() => window.ready && document.querySelector('.ibg:not(.ibg-loading)'));
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))).then(() => document.fonts.ready));
  await page.waitForTimeout(250);
  return page;
}

const settled = (page) => page.waitForFunction(() => !document.querySelector('.ibg-hits').hidden);
const turn = async (page, side) => { await page.evaluate((s) => window.garden.face(s), side); await settled(page); await page.waitForTimeout(60); };
const pressed = (page) => page.evaluate(() => window.log.spaces.splice(0));
const facingName = (page) => page.evaluate(() => document.querySelector('.ibg').getAttribute('aria-label'));
const NAMES = ['Orangery', 'Aviary', "Sculptors' Yard", 'Harbour'];
const CODES = ['ORA', 'AVI', 'SCU', 'HAR'];

/**
 * The middle of each facing space as the browser drew it: the front wall of its
 * block, or its tile when empty. This does not use the garden's own projection.
 */
const drawn = (page, code) => page.evaluate((c) => {
  const ids = [...window.config.plinths, ...window.config.features].map((s) => s.id).filter((id) => id.split('-')[1] === c);
  return ids.map((id) => {
    const all = [...document.querySelectorAll(`.ibg-stage [data-at="${id}"]`)];
    const node = all.find((n) => n.classList.contains('ibg-wall')) ?? all.find((n) => n.classList.contains('ibg-slot'));
    const r = node.getBoundingClientRect();
    return { id, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
  });
}, code);

/**
 * The facing spaces that are painted over at their middle: what the browser shows
 * there is some other part of the model. This catches a wrong paint order.
 */
const covered = (page, list) => page.evaluate((spots) => {
  const stage = document.querySelector('.ibg-stage');
  const over = [...document.querySelectorAll('.ibg-hits, .ibg-labels, .ibg-sign, .ibg-turn, .ibg-compass')];
  stage.style.pointerEvents = 'auto';
  over.forEach((n) => { n.style.visibility = 'hidden'; });
  const buttons = [...document.querySelectorAll('.ibg-hit')];
  buttons.forEach((n) => { n.style.pointerEvents = 'none'; });
  const wrong = spots.filter((s) => document.elementFromPoint(s.x, s.y)?.closest('[data-at]')?.dataset.at !== s.id).map((s) => s.id);
  stage.style.pointerEvents = '';
  over.forEach((n) => { n.style.visibility = ''; });
  buttons.forEach((n) => { n.style.pointerEvents = ''; });
  return wrong;
}, list);

async function clicks() {
  let tried = 0;
  for (const [query, label] of [['pos=empty', 'empty'], ['pos=full', 'full'], ['pos=full&mirror=0', 'full, printed order'], ['pos=full&w=378&h=390&compact=1', 'full at 378']]) {
    const page = await open(query);
    for (let side = 0; side < 4; side += 1) {
      await turn(page, side);
      const list = await drawn(page, CODES[side]);
      must(list.length === 14, `${label}: 14 spaces on side ${side}, found ${list.length}`);
      const hidden = await covered(page, list);
      must(!hidden.length, `${label}, ${NAMES[side]}: painted over ${hidden.join()}`);
      for (const one of list) {
        await page.mouse.click(one.x, one.y);
        const got = await pressed(page);
        tried += 1;
        must(got.length === 1 && got[0] === one.id, `${label}, ${NAMES[side]}: clicked ${one.id}, got ${got.join() || 'nothing'}`);
      }
    }
    // the screen order of the spaces of one row
    await turn(page, 0);
    const row = (await drawn(page, 'ORA')).filter((s) => /GS-ORA-L/.test(s.id)).sort((a, b) => a.x - b.x).map((s) => s.id.at(-1)).join('');
    must(row === (query.includes('mirror=0') ? '4321' : '1234'), `${label}: lower row reads ${row}`);
    await page.context().close();
  }
  console.log(`clicks: ${tried} spaces pressed and seen on four sides`);
}

async function input() {
  const page = await open('pos=mid&marks=1');
  await turn(page, 0);
  const box = await page.locator('.ibg').boundingBox();
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const is = async (side, what) => { await page.waitForTimeout(700); await settled(page); const got = await facingName(page); must(got.endsWith(NAMES[side]), `${what}: ${got}, wanted the ${NAMES[side]}`); };

  await page.click('.ibg-turn-right');
  await is(1, 'right arrow');
  await page.click('.ibg-turn-left');
  await is(0, 'left arrow');
  await page.click('.ibg-side[data-side="2"]');
  await is(2, 'side button');
  await page.click('.ibg-side[data-side="0"]');
  await is(0, 'side button back');
  must((await page.evaluate(() => window.log.facing.splice(0))).join() === '1,0,2,0', 'onFacing reports each turn once');

  const dragBy = async (dx) => {
    await page.mouse.move(mid.x, mid.y + 40);
    await page.mouse.down();
    await page.mouse.move(mid.x + dx / 2, mid.y + 40, { steps: 4 });
    await page.mouse.move(mid.x + dx, mid.y + 40, { steps: 4 });
    await page.mouse.up();
  };
  await dragBy(-90);
  await is(1, 'drag to the left brings the side on the right');
  await dragBy(90);
  await is(0, 'drag to the right brings the side on the left');
  await dragBy(40);
  await is(0, 'a short drag springs back');
  must(!(await pressed(page)).length, 'a drag presses nothing');

  // a press on the side that shows at the right turns to it and chooses nothing
  const other = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.ibg-stage [data-at="GS-AVI-L2"]')].find((n) => n.classList.contains('ibg-wall') || n.classList.contains('ibg-slot'));
    const b = document.querySelector('.ibg-stage .ibg-prom[data-side="1"]').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, has: !!r };
  });
  await page.mouse.click(other.x, other.y);
  await is(1, 'press on the next side');
  must(!(await pressed(page)).length, 'a press on another side chooses nothing');

  await turn(page, 0);
  await page.focus('.ibg');
  await page.keyboard.press('ArrowRight');
  const onMark = await page.evaluate(() => document.activeElement.dataset.space);
  must(onMark?.startsWith('GS-ORA') || onMark?.startsWith('FS-ORA'), `arrow goes to a marked space, got ${onMark}`);
  await page.keyboard.press('ArrowRight');
  must((await page.evaluate(() => document.activeElement.dataset.space)) !== onMark, 'the next arrow goes on');
  const now = await page.evaluate(() => document.activeElement.dataset.space);
  await page.keyboard.press('Enter');
  must((await pressed(page)).join() === now, `Enter presses the space, ${now}`);
  await page.keyboard.press('Shift+Tab');
  must(!!(await page.evaluate(() => document.activeElement.closest('.ibg'))), 'Tab stays among the marked spaces');
  must((await page.locator('.ibg-side.ibg-marked').count()) === 3, 'the three other sides are ringed');

  // with nothing marked, the arrows turn
  await page.evaluate(() => window.garden.update({ highlights: [] }));
  await page.focus('.ibg');
  await page.keyboard.press('ArrowRight');
  await is(1, 'arrow key');
  await page.keyboard.press('ArrowLeft');
  await is(0, 'arrow key back');

  // update touches only what changed
  const kept = await page.evaluate(() => {
    const before = [...document.querySelector('.ibg-stage').children];
    const state = structuredClone(window.state);
    state.statue[state.plinthOwner.findIndex((o, i) => o >= 0 && !state.statue[i])] = 1;
    window.garden.update({ state });
    const after = new Set(document.querySelector('.ibg-stage').children);
    return { before: before.length, gone: before.filter((n) => !after.has(n)).length };
  });
  must(kept.gone > 0 && kept.gone < 12, `one statue raised replaces a few planes, not ${kept.gone} of ${kept.before}`);

  // places on the promenade, and a two-player game under the look-down rule
  await page.evaluate(() => window.garden.update({ highlights: [{ space: 'WALK-GATE', kind: 'legal' }, { space: 'WALK-AVI', kind: 'legal' }] }));
  await turn(page, 0);
  const centre = (id) => page.locator(`.ibg-walk[data-at="${id}"]`).boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2]);
  await page.mouse.click(...await centre('WALK-GATE'));
  must((await pressed(page)).join() === 'WALK-GATE', 'the gate can be pressed');
  await turn(page, 1);
  await page.mouse.click(...await centre('WALK-AVI'));
  must((await pressed(page)).join() === 'WALK-AVI', 'a Promenade can be pressed');
  const two = await page.evaluate(async () => {
    const { createController } = await import('../../src/game/controller.js');
    const game = createController({ seed: 2, players: [{ type: 'bot' }, { type: 'bot' }], variants: { look: 'down' } });
    window.garden.destroy();
    window.garden = window.mountGarden(document.querySelector('#box'), { state: game.state, config: game.config, seats: game.seats, facing: 0 });
    await new Promise((done) => setTimeout(done, 200));
    return { sign: document.querySelector('.ibg-sign').textContent, guests: document.querySelectorAll('.ibg-guest').length, blocks: document.querySelectorAll('.ibg-top.ibg-block').length, counts: game.state.plinthOwner.filter((o) => o === -1).length };
  });
  must(two.guests === 2 && two.blocks === two.counts && two.counts > 0, `two players: ${JSON.stringify(two)}`);
  must(/Upper \d+.*Middle \d+.*Lower \d+/.test(two.sign), `look down shows three views: ${two.sign}`);
  if (SHOTS) await page.locator('#box').screenshot({ path: join(SHOTS, `two-players-look-down-${ENGINE}.png`) });

  // follows a resize
  const widths = [];
  for (const [w, h] of [[360, 210], [1200, 900]]) {
    await page.setViewportSize({ width: Math.max(w, 400), height: h + 40 });
    await page.evaluate(([a, b]) => Object.assign(document.querySelector('#box').style, { width: `${a}px`, height: `${b}px`, maxWidth: 'none' }), [w, h]);
    await page.waitForTimeout(150);
    widths.push((await page.locator('.ibg-slab.ibg-top').boundingBox()).width / w);
    if (SHOTS) await page.locator('#box').screenshot({ path: join(SHOTS, `size-${w}x${h}-${ENGINE}.png`) });
  }
  must(widths.every((r) => r > 0.4 && r < 1.3), `the model follows the box: ${widths.map((r) => r.toFixed(2))}`);

  const left = await page.evaluate(() => { window.garden.destroy(); return [document.querySelector('#box').childElementCount, document.querySelectorAll('link[href*="garden.css"]').length]; });
  must(left.join() === '0,0', `destroy leaves nothing: ${left}`);
  await page.context().close();

  // reduced motion: the side changes at once
  const calm = await open('pos=full', { width: 1280, height: 960 }, { reducedMotion: 'reduce' });
  await turn(calm, 0);
  await calm.click('.ibg-turn-right');
  must(await calm.evaluate(() => !document.querySelector('.ibg-hits').hidden && document.querySelector('.ibg').getAttribute('aria-label').endsWith('Aviary')), 'reduced motion turns at once');
  await calm.context().close();

  // touch: a tap chooses, a swipe turns
  if (ENGINE === 'chromium') {
    const phone = await open('pos=full&w=378&h=390&compact=1', { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
    await turn(phone, 0);
    const one = (await drawn(phone, 'ORA')).find((s) => s.id === 'GS-ORA-L2');
    await phone.touchscreen.tap(one.x, one.y);
    must((await pressed(phone)).join() === 'GS-ORA-L2', 'a tap chooses');
    const cdp = await phone.context().newCDPSession(phone);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 220 }] });
    await touch('touchStart', 280);
    for (const x of [250, 220, 180, 140]) await touch('touchMove', x);
    await touch('touchEnd');
    await phone.waitForTimeout(800);
    must((await facingName(phone)).endsWith('Aviary'), `a swipe turns: ${await facingName(phone)}`);
    await phone.context().close();
  }
  console.log('input: arrows, buttons, drag, other side, keys, update, resize, destroy, reduced motion, touch');
}

async function shots() {
  if (!SHOTS) return console.log('shots: give --shots <folder>');
  await mkdir(SHOTS, { recursive: true });
  const tag = ENGINE === 'chromium' ? '' : `-${ENGINE}`;
  for (const [w, h, extra] of [[876, 576, ''], [378, 390, '&compact=1']]) {
    for (const pos of ['empty', 'full']) {
      const page = await open(`pos=${pos}&w=${w}&h=${h}${extra}`);
      for (let side = 0; side < 4; side += 1) {
        await turn(page, side);
        await page.locator('#box').screenshot({ path: join(SHOTS, `${pos}-${w}-${side + 1}-${CODES[side].toLowerCase()}${tag}.png`) });
      }
      await page.context().close();
    }
  }
  for (const [name, query] of [['marks-876', 'pos=mid&marks=1'], ['fete-876', 'pos=full&labels=1'], ['printed-order-876', 'pos=full&mirror=0'], ['gate-876', 'pos=gate'], ['mid-732', 'pos=mid&w=732&h=500'], ['fete-378', 'pos=full&labels=1&w=378&h=390&compact=1'], ['end-800x900', 'pos=full&w=800&h=900']]) {
    const page = await open(`${query}&facing=0`);
    await page.locator('#box').screenshot({ path: join(SHOTS, `${name}${tag}.png`) });
    await page.context().close();
  }
  const page = await open('pos=full&facing=0');
  // part of the way round
  await page.evaluate(() => { window.garden.face(1); });
  await page.waitForTimeout(300);
  await page.locator('#box').screenshot({ path: join(SHOTS, `turning-876${tag}.png`) });
  await page.context().close();
  console.log(`shots saved in ${SHOTS}`);
}

async function frames() {
  for (const [query, label] of [['pos=full&marks=1', '876 x 576'], ['pos=full&w=1200&h=900', '1200 x 900'], ['pos=full&w=378&h=390&compact=1', '378 x 390']]) {
    const page = await open(query);
    await turn(page, 0);
    const slow = Number(arg('--throttle', 1));
    if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
    const times = await page.evaluate(async () => {
      const gaps = [];
      let last = null;
      let on = true;
      const tick = (now) => { if (last != null) gaps.push(now - last); last = now; if (on) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      for (const side of [1, 2, 3, 0, 1, 0]) await window.garden.face(side);
      on = false;
      const state = structuredClone(window.state);
      const t0 = performance.now();
      for (let i = 0; i < 20; i += 1) { state.statue[1] = i % 2; window.garden.update({ state }); void document.body.offsetWidth; }
      gaps.sort((a, b) => a - b);
      const at = (q) => gaps[Math.floor(q * (gaps.length - 1))].toFixed(1);
      return { frames: gaps.length, median: at(0.5), p95: at(0.95), max: at(1), slow: gaps.filter((g) => g > 25).length, update: ((performance.now() - t0) / 20).toFixed(1), planes: document.querySelector('.ibg-stage').childElementCount };
    });
    console.log(`frames ${label} ${ENGINE}, CPU slowed ${slow} times: ${JSON.stringify(times)}`);
    await page.context().close();
  }
}

try {
  for (const [name, run] of Object.entries({ shots, clicks, input, frames })) if (WHAT === name || WHAT === 'all') await run();
} finally {
  await browser.close();
  server.close();
}
if (problems.length) console.log('console problems:', [...new Set(problems)].slice(0, 10));
if (failures.length) console.log(`${failures.length} failures:\n${failures.slice(0, 40).join('\n')}`);
else if (!problems.length) console.log('ok');
process.exitCode = failures.length || problems.length ? 1 : 0;
