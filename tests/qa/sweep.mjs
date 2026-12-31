// Fails if anything that should not be public is in the files this repo would
// publish: tracked files, and new files that would be tracked. Also reads the
// commit authors and messages.
//
//   node tests/qa/sweep.mjs [folder] [--words <file>]
//
// The word list is kept outside the repo, one word to a line, and is matched at
// the start of a word. Some patterns here are written with a one-letter class,
// such as Drop[b]ox, so that this file does not find itself.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const wordsAt = args.indexOf('--words');
const WORDS = wordsAt >= 0 ? args[wordsAt + 1] : null;
const folder = args.find((a, i) => !a.startsWith('--') && (wordsAt < 0 || i !== wordsAt + 1));
const ROOT = resolve(folder ?? fileURLToPath(new URL('../../', import.meta.url)));

const STUDIO_EMAIL = 'info@wombatgamefactory.com';
const MAX_BYTES = 500 * 1024;
// The recorded games are large on purpose.
const LARGE_ALLOWED = /^tests\/fixtures\/conformance-v\d+\.json\.gz$/;
const BINARY = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.pdf', '.zip']);

const RULES = [
  ['local path', /(?<![A-Za-z0-9])[A-Za-z]:(?:\\{1,2}|\/(?!\/))(?=[\w .$~-]+)|(?<![\w.])\/(?:Users|home)\/\w|file:\/\/\/\w|Drop[b]ox|App[D]ata[\\/]|[C]ardboard[\\/]/i],
  ['internal document', /ap[i]\.md|design-sp[e]c|rules-sp[e]c|shared-u[i]\b|bot-rep[o]rt|engine-differ[e]nces|best-of-br[e]ed|criti[q]ue|qa-rep[o]rt|art-she[e]t|CLAU[D]E|MEMORY\.[m]d|(?<![\w-])(?!README\.|LICENSE\.)[\w-]+\.m[d]\b/i],
  ['task number', /\b[Tt]as[k]s?\s*#?\s*\d+\b|(?<![\w#.-])T\d{1,2}b?(?![\w-])/],
  ['secret', /AIz[a][0-9A-Za-z_-]{30,}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|github_pa[t]_\w{20,}|AKI[A][0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY/],
];

// The only places a rule is let through: lines that are themselves filters.
const ALLOWED = [
  { file: 'tests/shell.test.mjs', line: /^assert\.doesNotMatch\(text, \// },
];

const EMAIL = /[A-Za-z0-9._%+-]{2,}@[A-Za-z0-9-]{2,}(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
if (WORDS) {
  const words = readFileSync(WORDS, 'utf8').split(/\r?\n/).map((one) => one.trim()).filter((one) => one && !one.startsWith('#'));
  if (!words.length) throw new Error(`No words in ${WORDS}.`);
  RULES.push(['listed word', new RegExp(`(?<![A-Za-z])(?:${words.map(escape).join('|')})`, 'i')]);
  console.log(`${words.length} listed words.`);
} else {
  console.log('No word list given (--words): the listed words are NOT checked.');
}

function listFiles() {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (resolve(top) === ROOT) {
      return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
        .split('\0').filter(Boolean);
    }
  } catch { /* not a repository: walk the folder */ }
  const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((one) => {
    if (one.name === '.git' || one.name === 'node_modules') return [];
    const path = join(at, one.name);
    return one.isDirectory() ? walk(path) : [relative(ROOT, path).replaceAll('\\', '/')];
  });
  return walk(ROOT);
}

const findings = [];
const report = (rule, where, what) => findings.push({ rule, where, what });

function scanLine(file, number, line) {
  if (ALLOWED.some((one) => one.file === file && one.line.test(line.trim()))) return;
  const where = `${file}:${number}`;
  for (const [rule, pattern] of RULES) {
    const hit = pattern.exec(line);
    if (hit) report(rule, where, `"${hit[0]}" in: ${line.slice(Math.max(0, hit.index - 60), hit.index + 80).trim()}`);
  }
  // (only where there is an @: on a very long line the search would take minutes)
  for (const address of (line.includes('@') ? line.match(EMAIL) : null) ?? []) {
    if (address.toLowerCase() !== STUDIO_EMAIL) report('email address', where, address);
  }
}

const files = listFiles().filter((file) => {
  try { return statSync(join(ROOT, file)).isFile(); } catch { return false; }
});

for (const file of files) {
  const path = join(ROOT, file);
  const bytes = statSync(path).size;
  if (bytes > MAX_BYTES && !LARGE_ALLOWED.test(file)) report('file over 500 KB', file, `${Math.round(bytes / 1024)} KB`);
  scanLine(file, 'name', file);
  let body = readFileSync(path);
  const kind = extname(file).toLowerCase();
  if (BINARY.has(kind)) {
    // Compressed bytes make chance matches, so only long runs of text are read
    // (metadata, comments and the like).
    const runs = body.toString('latin1').match(/[\x20-\x7e]{8,}/g) ?? [];
    for (const run of runs) scanLine(file, 'metadata', run);
    continue;
  }
  const packed = kind === '.gz';
  if (packed) body = gunzipSync(body);
  const text = body.toString('utf8');
  if (!packed && text.includes('\r\n')) report('CRLF line endings', file, `${text.split('\r\n').length - 1} line(s)`);
  text.split(/\r?\n/).forEach((line, i) => scanLine(file, i + 1, line));
}

// Commit authors and messages are published with the repo.
let commits = 0;
try {
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  if (resolve(top) === ROOT) {
    const log = execFileSync('git', ['log', '--all', '--format=%h%x1f%ae%x1f%ce%x1f%B%x1e'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const record of log.split('\x1e').map((one) => one.trim()).filter(Boolean)) {
      const [hash, author, committer, message] = record.split('\x1f');
      commits += 1;
      for (const address of [author, committer]) {
        if (!address.endsWith('@users.noreply.github.com') && address !== STUDIO_EMAIL) report('email address', `commit ${hash}`, address);
      }
      message.split('\n').forEach((line) => scanLine(`commit ${hash}`, 'message', line));
    }
  }
} catch { /* no history */ }

for (const one of findings) console.error(`FAIL ${one.rule}: ${one.where}: ${one.what}`);
console.log(`${files.length} files and ${commits} commits read; ${findings.length} finding(s).`);
process.exitCode = findings.length ? 1 : 0;
