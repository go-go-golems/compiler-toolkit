import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileSource } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';
import { ansiCases } from '../../../../../../apps/common-lisp/test/ansi.ts';

const revision = 'b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b';
const archive = join(process.argv[2], 'archives', 'ansi-test-' + revision + '.tar.gz');
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
  '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9');

const first = n => Array.from({ length: n }, (_, i) => i + 1);
const selected = {
  values: [0, 1, 2, 3, 4, 10, 15, 19, 'a'], if: [...first(7), 'order.1'],
  'multiple-value-prog1': [1, 4, 5, 9], 'multiple-value-bind': [5, 10, 11, 12, 13],
  progn: first(6), prog1: first(5), prog2: first(6), let: [1, 2, 4, 9], 'let*': [1, 2, 4, 8, 9, 10, 12],
  catch: [1, 2, 3, 4, 5, 7, 8, 11], 'unwind-protect': [11], block: [1, 2, 4, 6, 7, 8, 9],
  return: first(2), 'return-from': first(2), cond: first(14), when: first(7), unless: [...first(7), 9],
  and: [...first(9), 'order.1', 'order.2'], or: first(9), null: first(2), not: first(2),
};
const names = new Set(Object.entries(selected).flatMap(([group, suffixes]) => suffixes.map(s => group + '.' + s)));
const files = [...Object.keys(selected).filter(g => !['let*', 'not', 'null'].includes(g)), 'letstar', 'not-and-null'];
const cwd = mkdtempSync(join(tmpdir(), 'ctk-ansi-source-'));

// Locate the unmodified expression within these reviewed files. They use no
// string literals or read-time syntax in selected bodies. Preserve comments.
function body(text, name) {
  const header = '(deftest ' + name;
  const at = text.toLowerCase().indexOf(header);
  assert.ok(at >= 0, name);
  const tail = text.slice(at + header.length).trimStart();
  let depth = 0;
  for (const { 0: token, index } of tail.matchAll(/;.*|[()]|[^\s();]+/g)) {
    if (token.startsWith(';')) continue;
    if (token === '(') depth++;
    if (token === ')') depth--;
    if (depth === 0) return tail.slice(0, index + token.length);
  }
  throw Error('missing body for ' + name);
}

try {
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd]);
  const input = '(' + files.map(f => JSON.stringify(f)).join(' ') + ')\n(' + [...names].join(' ') + ')\n';
  const rows = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script',
    join(import.meta.dirname, '02-source.lisp')], { cwd, input, encoding: 'utf8' }).trim().split('\n');
  const total = rows.pop();
  const overlap = new Set(ansiCases.map(c => c.name));
  console.log(revision, execFileSync('sbcl', ['--version'], { encoding: 'utf8' }).trim(), total);
  for (const row of rows) {
    const [file, name, ...raw] = row.split(' ');
    assert.ok(names.delete(name), name);
    overlap.delete(name);
    const text = readFileSync(join(cwd, 'data-and-control-flow', file + '.lsp'), 'utf8');
    const helper = name === 'catch.11' ? text.match(/^\(defun catch\.11-fn .*$/mi)[0] + '\n' : '';
    const result = compileSource(helper + body(text, name), { file: name });
    const values = result.decode(instantiate(result.program).invoke('run', [])).values;
    assert.deepEqual(values, raw.map(x => /^-?\d+$/.test(x) ? BigInt(x) : x), name);
    console.log('ok', row);
  }
  assert.deepEqual([...names], []);
  assert.deepEqual([...overlap], []);
  console.log('PASS', rows.length, 'direct source expressions including all', ansiCases.length, 'previous translations');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
