// Opens the insight panel on real games in a headless browser, at three sizes,
// live and after the game: no errors, no sideways scrolling, text of 13 px or
// more, the buttons work and the saved files are right. Needs Playwright.
//
//   node tests/browser/insight.mjs [--shots <folder>]

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null;
if (shots) await mkdir(shots, { recursive: true });

const server = createServer(async (request, response) => {
  const file = resolve(join(ROOT, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/tests/browser/insight.html`;

const SIZES = [[1440, 900], [1024, 768], [390, 844]];
const TABS = ['points', 'fete', 'view', 'boats', 'cards', 'built', 'rules'];
const GAMES = [
  { name: 'live', query: 'players=4&seed=insight&choices=300' },
  { name: 'over', query: 'players=4&seed=insight&choices=all&mode=summary' },
  { name: 'switches', query: 'players=2&seed=two&choices=170&bot=random&rules=fete-once+look-down+height-on+build-on+rest-3' },
  { name: 'three', query: 'players=3&seed=three&choices=30' },
];

const browser = await chromium.launch();
let failed = false;
try {
  for (const game of GAMES) {
    for (const [width, height] of SIZES) {
      const page = await browser.newPage({ viewport: { width, height }, acceptDownloads: true });
      const problems = [];
      page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('response', (answer) => { if (answer.status() >= 400 && !answer.url().endsWith('favicon.ico')) problems.push(`${answer.status()} ${answer.url()}`); });
      await page.goto(`${address}?${game.query}`);
      await page.waitForFunction(() => window.demo?.ready, null, { timeout: 40000 });
      await page.waitForLoadState('networkidle');
      const saved = await page.evaluate(() => JSON.stringify(window.demo.ctl.save()));
      const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${game.name}-${name}-${width}.png`) }); };

      const check = async (where) => {
        const found = await page.evaluate(() => {
          const body = document.querySelector('.ins-body');
          const wide = [body, ...body.querySelectorAll('.ins-scroll')].filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => `${one.className} ${one.scrollWidth}>${one.clientWidth}: ${one.textContent.slice(0, 40)}`);
          const panel = document.querySelector('.ins-panel').getBoundingClientRect();
          if (panel.right > innerWidth + 1 || panel.bottom > innerHeight + 1 || panel.left < 0) wide.push('the panel leaves the window');
          const small = [...document.querySelectorAll('.ins-layer *')]
            .filter((one) => one.offsetParent && [...one.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(one).fontSize) < 13)
            .map((one) => `small text: ${one.textContent.trim().slice(0, 30)}`);
          return [...wide, ...small];
        });
        if (found.length) problems.push(`${where}: ${found.join('; ')}`);
      };

      const whole = await page.locator('[role="tab"]').count() === 0;
      if (whole !== (game.name === 'over')) problems.push('the game is not at the stage this check needs');
      for (const tab of TABS) {
        await page.click(`[data-tab="${tab}"]`);
        await check(tab);
        if (game.name !== 'three') await shot(tab);
      }

      await page.click('[data-tab="points"]');
      const slider = page.locator('#ins-turn');
      if (await slider.count()) {
        await slider.fill('3');
        const text = await page.textContent('[data-part="points"]');
        if (!text.includes('After turn 3')) problems.push('the slider does not go back');
        await page.click('[data-act="now"]');
        const plot = page.locator('.ins-plot').first();
        await plot.scrollIntoViewIfNeeded();
        await plot.hover();
        if (!(await page.locator('.ins-read').first().textContent())) problems.push('pointing at a chart reads nothing');
      }
      await page.click('[data-tab="cards"]');
      await page.click('[data-who="1"]');
      if (await page.getAttribute('[data-who="1"]', 'aria-pressed') !== 'true') problems.push('one player\'s cards are not shown');

      for (const [act, ending] of [['csv', '.csv'], ['json', '.json']]) {
        await page.click('[data-act="save"]');
        const [download] = await Promise.all([page.waitForEvent('download'), page.click(`[data-act="${act}"]`)]);
        const text = await readFile(await download.path(), 'utf8');
        if (!download.suggestedFilename().endsWith(ending) || text.length < 50) problems.push(`no ${act}`);
        if (act === 'json') JSON.parse(text);
      }

      // the keyboard: along the tabs, round the panel, and out
      if (!whole) {
        await page.click('[data-tab="points"]');
        await page.keyboard.press('ArrowRight');
        if (await page.evaluate(() => document.activeElement.dataset.tab) !== 'fete') problems.push('the arrow keys do not move along the tabs');
      }
      for (let i = 0; i < 30; i += 1) await page.keyboard.press('Tab');
      if (!await page.evaluate(() => Boolean(document.activeElement.closest('.ins-layer')))) problems.push('the focus left the panel');
      if (await page.evaluate(() => JSON.stringify(window.demo.ctl.save())) !== saved) problems.push('the panel changed the game');
      await page.keyboard.press('Escape');
      if (await page.locator('.ins-layer').count() || await page.locator('link[href$="insight.css"]').count()) problems.push('Escape leaves the panel behind');

      // it follows the game while open
      if (game.name === 'live') {
        await page.click('#open');
        const followed = await page.evaluate(async () => {
          const before = document.querySelector('.ins-status').textContent;
          for (let i = 0; i < 60; i += 1) await window.demo.ctl.playBotAsync();
          return before !== document.querySelector('.ins-status').textContent;
        });
        if (!followed) problems.push('the open panel does not follow the game');
      }

      if (problems.length) { failed = true; console.error(`FAIL  ${game.name} at ${width}: ${problems.join(' | ')}`); } else console.log(`ok  ${game.name} at ${width} x ${height}`);
      await page.close();
    }
  }
} catch (error) {
  failed = true;
  console.error(`FAIL  ${error.stack}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
