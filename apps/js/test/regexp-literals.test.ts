import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { capture, compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import { NO_CAPTURE } from './corpus.ts';

test('literal matchers and word fallback agree with Node on spans, captures and lastIndex', { skip: NO_CAPTURE }, () => {
  const file = fileURLToPath(new URL('./regexp-literals.js', import.meta.url));
  const { listing, stdout, status } = capture(file);
  assert.equal(status, 0);
  const { module, skipped } = translate(importProgram(listing, readFileSync(file, 'utf8')));
  assert.deepEqual(skipped, []);
  const p = compileWhole(module);
  assert.equal(p.rejected.size, 0);
  assert.ok(p.ir.fns.some(f => f.name.startsWith('LiteralMatch')));
  assert.equal(runWhole(p, 'wasm').stdout, stdout);
});
