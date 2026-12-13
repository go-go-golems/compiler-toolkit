import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, tuple } from '../src/index.ts';
import type { Source } from '../src/index.ts';
import { example } from './samples.ts';

const source: Source = JSON.parse(example('closures.json'));
const a = compile(source);

test('closure equality depends only on free bindings, including nested reads and guards', () => {
  for (const name of ['make', 'shadow', 'rebind', 'captured', 'siblings', 'in_guard']) {
    const same = a.run('same', a.run(name, 1n), a.run(name, 2n));
    assert.equal(same, ['make', 'shadow', 'rebind'].includes(name) ? 'true' : 'false', name);
  }
  assert.deepEqual(a.run('invoke', a.run('siblings', 7n)), tuple(2n, 7n));
  assert.equal(a.run('invoke', a.run('invoke', a.run('captured', 8n))), 8n);
});

test('a closure keeps its module when passed to a program with the same lifted function names', () => {
  const b = compile({ ...source, name: 'Other', clauses: source.clauses.map(row =>
    row.name === 'make' ? { ...row, body: [{ kind: 'fn', at: row.at, clauses: [
      { at: row.at, patterns: [], body: [{ kind: 'atom', name: 'other', at: row.at }] },
    ] }] } : row) });
  const f = a.run('make', 2n);
  assert.equal(b.run('invoke', f), 'ok');
  assert.equal(b.run('invoke', b.run('make', 2n)), 'other');
  assert.equal(b.run('same', f, b.run('make', 2n)), 'false');
});
