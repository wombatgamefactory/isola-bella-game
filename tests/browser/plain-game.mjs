// Plays whole games on the plain screen with real clicks in a headless browser:
// 2, 3 and 4 players, one with every seat a person and one with changed rules.
// Needs Playwright. Not part of `npm test`.
//
//   node tests/browser/plain-game.mjs [--shots <folder>]

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng, random, randomInt } from '../../src/engine/index.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = resolve(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/index.html?plain=1&delay=0`;

const GAMES = [
  { name: '2 players', seats: ['human', 'bot'] },
  { name: '3 players', seats: ['human', 'bot', 'bot'] },
  { name: '4 people', seats: ['human', 'human', 'human', 'human'] },
  { name: 'changed rules', seats: ['bot', 'human'], rules: 'build-on+rest-3+fete-once+walk-split+sundial-turns' },
];

const browser = await chromium.launch();
let failed = false;
try {
  for (const game of GAMES) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const problems = [];
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', (answer) => { if (answer.status() >= 400) problems.push(`${answer.status()} ${answer.url()}`); });
    await page.goto(`${address}&seed=${encodeURIComponent(game.name)}${game.rules ? `&rules=${encodeURIComponent(game.rules)}` : ''}`);
    for (const [i, value] of game.seats.entries()) await page.selectOption(`#seat${i}`, value);
    await page.click('#start');

    const rng = createRng(game.name);
    const steps = new Set();
    let clicks = 0;
    let refusals = 0;
    let undone = 0;
    for (; clicks < 4000; clicks += 1) {
      await page.waitForFunction(() => document.querySelector('#prompt').dataset.waiting !== 'bot');
      const { step, waiting } = await page.evaluate(() => ({ ...document.querySelector('#prompt').dataset }));
      if (waiting === 'nobody') break;
      steps.add(step);
      if (randomInt(rng, 12) === 0) { // a choice that is not allowed must say why
        await page.click('summary');
        const blocked = page.locator('#blocked button');
        if (await blocked.count()) {
          await blocked.nth(randomInt(rng, await blocked.count())).click({ force: true }); // aria-disabled, but it can be clicked
          if (!(await page.textContent('#refusal'))) throw new Error(`no reason given at ${step}`);
          refusals += 1;
        }
      }
      if (randomInt(rng, 15) === 0 && await page.locator('#undo').isEnabled()) { await page.click('#undo'); undone += 1; continue; }
      const kinds = await page.$$eval('#choices button', (list) => list.map((one) => one.dataset));
      if (!kinds.length) { // goods must be swapped, or a tool used, before paying
        await page.locator('#extras button').first().click();
        continue;
      }
      const up = kinds.map((one, i) => (one.id.endsWith(':up') ? i : -1)).filter((i) => i >= 0);
      const at = up.length && random(rng) < 0.8 ? up[randomInt(rng, up.length)] : randomInt(rng, kinds.length);
      const button = page.locator('#choices button').nth(at);
      if (clicks % 10 === 0) {
        await button.hover();
        if ((await page.textContent('#preview')).startsWith('Point at')) throw new Error(`no preview at ${step}`);
      }
      await button.click();
    }
    const rows = await page.locator('#result tr').count() - 1;
    if (rows !== game.seats.length) throw new Error(`${game.name}: the game did not end`);
    if (shots) await page.screenshot({ path: join(shots, `plain-${game.name.replace(/ /g, '-')}.png`), fullPage: true });
    if (problems.length) throw new Error(`${game.name}: ${problems.join(' | ')}`);
    console.log(`ok  ${game.name}: ${clicks} clicks, ${refusals} refusals explained, ${undone} undone, ${steps.size} kinds of question; ${await page.locator('#result tr').nth(1).innerText()}`.replace(/\t/g, ', '));
    await page.close();
  }
} catch (error) {
  failed = true;
  console.error(`FAIL  ${error.message}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
