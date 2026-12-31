// Every file the game refers to must be a published file, with the same upper
// and lower case. Reads imports, addresses built from a module's own place,
// stylesheets, the font list and the picture list.
//
//   node tests/qa/refs.mjs

import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { join } from 'node:path';
import { ROOT, publishable } from './server.mjs';

const files = new Set(publishable());
const PATTERNS = {
  js: [/\bfrom\s+'(\.{1,2}\/[^']+)'/g, /\bimport\(\s*'(\.{1,2}\/[^']+)'\s*\)/g, /\bimport\s+'(\.{1,2}\/[^']+)'/g,
    /new URL\(\s*'([^'$]+\.[a-z0-9]+)'\s*,\s*import\.meta\.url/g, /'(\.{1,2}\/[^'$]+\.(?:css|webp|jpg|woff2|json|js))'/g],
  css: [/url\(\s*['"]?((?!data:|#)[^'")]+)['"]?\s*\)/g, /@import\s+['"]([^'"]+)['"]/g],
  html: [/(?:src|href)=["']((?!https?:|#|data:|mailto:)[^"']+)["']/g, /\.href = '([^']+)'/g, /import\(\s*'([^']+)'\s*\)/g],
};

const found = [];
const faults = [];
const check = (from, to) => {
  found.push(to);
  if (!files.has(to)) faults.push(`${from} refers to ${to}, which is not published under that name`);
};

for (const file of files) {
  const kind = /\.(?:js|mjs)$/.test(file) ? 'js' : file.endsWith('.css') ? 'css' : file.endsWith('.html') ? 'html' : null;
  if (!kind || file.startsWith('tests/') || file.startsWith('tools/')) continue;
  const text = readFileSync(join(ROOT, file), 'utf8');
  for (const pattern of PATTERNS[kind]) {
    for (const [, target] of text.matchAll(pattern)) {
      if (target.endsWith('/')) continue;
      check(file, posix.join(posix.dirname(file), target.split(/[?#]/)[0]));
    }
  }
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'assets/manifest.json'), 'utf8'));
for (const one of Object.values(manifest.images)) {
  if (one.file) check('assets/manifest.json', one.file.startsWith('assets/') ? one.file : `assets/${one.file}`);
}

for (const fault of faults) console.error(`FAIL ${fault}`);
console.log(`${found.length} references read; ${faults.length} finding(s).`);
process.exitCode = faults.length ? 1 : 0;
