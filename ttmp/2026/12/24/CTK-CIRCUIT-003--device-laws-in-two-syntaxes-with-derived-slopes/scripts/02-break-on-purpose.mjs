// Break the laws on purpose, one place at a time, and see whether
// the tests notice. Each break is made in a copy of the app, so the
// working tree stays as it is, and several copies run at once. The
// tests of the laws go first; the others only if those see nothing.
//
//   batch node 02-break-on-purpose.mjs [WORKERS [ONLY]] > ../sources/02-break-on-purpose.txt
//
// ONLY is a pattern: the places whose description matches it. A
// run that is stopped has not noticed anything: it is `undecided`.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACES as ALL } from './02-places.mjs';

const ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url));
const APP = join(ROOT, 'apps/circuit');
const QUICK = ['laws', 'slopes', 'own-law'];
const REST = ['compile', 'random', 'kernels', 'circuits'];
const PLACES = ALL.filter(([, what]) => new RegExp(process.argv[3] ?? '').test(what));
const work = mkdtempSync(join(tmpdir(), 'laws-'));

const run = (cwd, names) =>
  new Promise((done) => {
    const files = names.map((n) => `test/${n}.test.ts`);
    const p = spawn('node', ['--conditions=ctk-source', '--test', '--test-reporter=tap', '--test-concurrency=2', ...files], { cwd });
    let text = '';
    p.stdout.on('data', (d) => (text += d));
    let stopped = false;
    const late = setTimeout(() => p.kill((stopped = true) && 'SIGTERM'), 300_000);
    p.on('close', (code) => {
      clearTimeout(late);
      done({ ok: code === 0, stopped, failed: [...text.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]) });
    });
  });

const results = [];
let next = 0;
async function worker(n) {
  const root = join(work, String(n));
  const app = join(root, 'apps/circuit');
  mkdirSync(join(root, 'apps'), { recursive: true });
  cpSync(APP, app, { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  if (n === 0) {
    const r = await run(app, QUICK);
    if (!r.ok) throw new Error(`the tests fail as they are: ${r.failed}`);
  }
  while (next < PLACES.length) {
    const i = next++;
    const [file, what, from, to] = PLACES[i];
    const path = join(app, 'src', file);
    const text = readFileSync(path, 'utf8');
    const times = text.split(from).length - 1;
    if (times !== 1) throw new Error(`${file}: "${what}" is there ${times} times`);
    writeFileSync(path, text.replace(from, () => to));
    let r = await run(app, QUICK);
    let by = 'laws';
    if (r.ok) [r, by] = [await run(app, REST), 'the rest'];
    writeFileSync(path, text);
    const word = r.failed.length ? 'noticed' : r.ok ? 'MISSED' : 'undecided';
    const why = r.failed.length ? ` By ${by}: ${r.failed[0]}` : r.stopped ? ` Stopped, by ${by}` : '';
    results[i] = `${word.padEnd(9)} ${file}: ${what}.${why}`;
  }
}
try {
  await Promise.all(Array.from({ length: Number(process.argv[2] ?? 4) }, (_, n) => worker(n)));
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(`${results.length} places, ${results.filter((r) => !r.startsWith('noticed')).length} not noticed`);
