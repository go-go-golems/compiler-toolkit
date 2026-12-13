import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile } from '../src/index.ts';
import type { Source } from '../src/index.ts';

const source: Source = JSON.parse(readFileSync(new URL('upstream/kernel.json', import.meta.url), 'utf8'));
const program = compile(source);

for (const [i, example] of ['reassignment', 'list', 'keyword list', 'call', 'multi-argument call', 'signed literals'].entries()) {
  test('Elixir v1.15.1 Kernel — ' + example, () => {
    assert.equal(program.run('example' + i), 'ok');
  });
}
