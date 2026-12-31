// Serves the repo as it will be published: under /isola-bella-game/, only the
// files git would publish, and with upper and lower case respected.
//
//   node tests/qa/server.mjs [port]     to look at it by hand

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BASE = '/isola-bella-game/';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
};

/** Every file git would publish, as paths from the root with forward slashes. */
export function publishable(root = ROOT) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean);
}

export async function serve(port = 0) {
  const files = new Set(publishable());
  const missing = [];
  const server = createServer(async (request, response) => {
    const url = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let path = url.startsWith(BASE) ? url.slice(BASE.length) : null;
    if (path === '') path = 'index.html';
    if (path === null || !files.has(path)) {
      if (url !== '/favicon.ico') missing.push(url);
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(await readFile(join(ROOT, path)));
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, address: `${origin}${BASE}`, missing, close: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { address } = await serve(Number(process.argv[2] ?? 8477));
  console.log(address);
}
