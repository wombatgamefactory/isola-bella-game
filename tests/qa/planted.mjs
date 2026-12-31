// Proves that the sweep fails. Copies the publishable files to a new folder in
// the system's temporary folder, checks that the copy passes, then plants one
// leak of each kind and checks that each is found.
//
//   node tests/qa/planted.mjs [--words <file>]

import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, publishable } from './server.mjs';

const sweep = fileURLToPath(new URL('./sweep.mjs', import.meta.url));
const words = process.argv.includes('--words') ? process.argv[process.argv.indexOf('--words') + 1] : null;

const copy = mkdtempSync(join(tmpdir(), 'isola-bella-sweep-'));
for (const file of publishable()) {
  mkdirSync(dirname(join(copy, file)), { recursive: true });
  copyFileSync(join(ROOT, file), join(copy, file));
}
const run = () => {
  const done = spawnSync(process.execPath, [sweep, copy, ...(words ? ['--words', words] : [])], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return { status: done.status, text: `${done.stdout}${done.stderr}` };
};

const clean = run();
console.log(`${clean.status === 0 ? 'ok ' : 'FAIL'} the clean copy passes: ${clean.text.trim().split('\n').at(-1)}`);

// The leaks are put together here, so that the sweep does not find them in this file.
const leaks = [
  ['local path', 'planted/path.txt', `see ${['C:', 'Users', 'someone', 'notes'].join('/')}`],
  ['email address', 'planted/mail.txt', `write to someone${'@'}example.com`],
  ['internal document', 'planted/doc.js', `// see ${'design-'}spec`],
  ['task number', 'planted/task.js', `// left for ${'T'}12`],
  ['file over 500 KB', 'planted/large.txt', 'x\n'.repeat(300 * 1024)],
  ['CRLF line endings', 'planted/crlf.txt', 'one\r\ntwo\r\n'],
  ...(words ? readFileSync(words, 'utf8').split(/\r?\n/).filter((one) => one.trim() && !one.startsWith('#'))
    .map((word, i) => ['listed word', `planted/word-${i}.txt`, `about ${word.trim()} here`]) : []),
];
mkdirSync(join(copy, 'planted'), { recursive: true });
for (const [, file, body] of leaks) writeFileSync(join(copy, file), body);
// and one inside an existing file
appendFileSync(join(copy, 'README.md'), `\nSee ${['api', 'md'].join('.')}\n`);
leaks.push(['internal document', 'README.md', '']);

const planted = run();
let failed = clean.status !== 0 || planted.status === 0;
for (const [rule, file] of leaks) {
  const found = planted.text.split('\n').some((line) => line.startsWith(`FAIL ${rule}: ${file}`));
  if (!found) { failed = true; console.log(`FAIL not found: ${rule} in ${file}`); }
}
console.log(`ok  ${leaks.length} planted leaks; the sweep on the planted copy exits ${planted.status}: ${planted.text.trim().split('\n').at(-1)}`);
console.log(`copy left at ${copy}`);
console.log(failed ? 'FAILED' : 'PASSED');
process.exitCode = failed ? 1 : 0;
