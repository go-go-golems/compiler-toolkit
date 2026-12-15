import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const input = readFileSync('apps/common-lisp/examples/counter.lisp');
const text = execFileSync(process.execPath, ['--conditions=ctk-source', 'apps/common-lisp/src/repl.ts'], {
  input, encoding: 'utf8',
});
console.log(text);
assert.deepEqual(text.trimEnd().split('\n'), ['MAKE-COUNTER', '*OLD*', '11', 'MAKE-COUNTER', '16', '5']);
