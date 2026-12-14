import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { compileSource } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

const [cache, coverage, previous] = process.argv.slice(2);
const baseline = JSON.parse(readFileSync(join(coverage, 'sources/ansi-registry.json')));
const archive = join(cache, 'archives', 'ansi-test-' + baseline.revision + '.tar.gz');
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
  '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9');
const old = new Set(readFileSync(join(previous, 'sources/ansi-output.txt'), 'utf8')
  .split('\n').filter(x => x.startsWith('ok ')).map(x => x.split(' ')[2].toUpperCase()));
const cwd = mkdtempSync(join(tmpdir(), 'ctk-cl-004-'));
const lines = path => readFileSync(join(cwd, path), 'utf8').trimEnd().split('\n');
const sbcl = (file, ...args) => execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', join(import.meta.dirname, file), ...args],
  { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const count = (groups, name) => groups[name] = (groups[name] ?? 0) + 1;
const sorted = map => Object.fromEntries(Object.entries(map).sort(([a,n],[b,m]) => m - n || a.localeCompare(b)));

try {
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd]);
  const files = readdirSync(cwd, { recursive: true }).filter(f => f.endsWith('.lsp')).sort();
  writeFileSync(join(cwd, 'files.txt'), files.join('\n') + '\n');
  sbcl('02-register.lisp', resolve(coverage, 'scripts/registry.lisp'));
  const rows = lines('inventory.tsv').map(line => line.split('\t'));
  const bodies = lines('expressions.ndjson').map(line => JSON.parse(line));
  assert.equal(rows.length, baseline.registered);
  assert.equal(bodies.length, rows.length);
  assert.equal(new Set(rows.map(x => x[2])).size, rows.length);
  const helper = readFileSync(join(cwd, 'data-and-control-flow/catch.lsp'), 'utf8')
    .match(/^\(defun catch\.11-fn .*$/mi)[0] + '\n';
  const states = {}, origins = {}, diagnostics = {};
  for (const [i, [path, state, name]] of rows.entries()) {
    const [id, file, raw, printed, expected] = bodies[i];
    assert.equal(id, name);
    const chapter = path.split('/')[0];
    const original = raw && file.startsWith(chapter + '/');
    const source = original ? Buffer.from(raw, 'latin1').toString('utf8') : printed;
    const origin = original ? 'original' : 'registered';
    count(states, state);
    count(origins, origin);
    let compiled;
    try {
      compiled = compileSource((name === 'CATCH.11' ? helper : '') + source);
    } catch (error) {
      const msg = error.message.replace(/^<input>:\d+:\d+: /, '').replace(/^#ENTRY: /, '');
      count(diagnostics, msg.replace(/^unsupported token .*/s, 'unsupported token'));
      continue;
    }
    console.log('ACCEPT', name, origin, state, expected, old.has(name) ? 'previous' : 'new');
    if (!old.has(name)) console.log('REVIEW', name, printed);
    old.delete(name);
  }
  console.log('SUMMARY', JSON.stringify({ states, origins, diagnostics: Object.entries(sorted(diagnostics)).slice(0, 60), missing: [...old] }));
  assert.deepEqual(states, baseline.counts);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
