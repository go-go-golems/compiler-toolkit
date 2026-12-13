import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, list, tuple } from '../src/index.ts';
import type { Source } from '../src/index.ts';
import { example } from './samples.ts';

const source: Source = JSON.parse(example('siblings.json'));

test('tuple, list and call arguments see the incoming bindings, subsequent forms see their writes', () => {
  assert.deepEqual(compile(source).run('siblings', 1n),
    tuple(tuple(2n, 1n), list(3n, 2n), tuple(4n, 3n), 4n));
});
