import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ansiCases, runAnsiCase } from '../../../../../../apps/common-lisp/test/ansi.ts';

const pin = JSON.parse(readFileSync(new URL('./ansi.json', import.meta.url), 'utf8'));
const files = Object.keys(pin.files).map(f => resolve(process.argv[2], 'ctk-cl-ansi-' + pin.revision, f));
const names = ansiCases.map(row => row.name);
assert.equal(new Set(names).size, names.length);
const input = '(' + files.map(f => JSON.stringify(f)).join(' ') + ')\n(' + names.join(' ') + ')\n';
const script = fileURLToPath(new URL('./read-ansi.lisp', import.meta.url));
const replies = execFileSync('sbcl', ['--script', script], { input, encoding: 'utf8' }).trim().split('\n');
assert.equal(replies.length, names.length);
console.log(execFileSync('sbcl', ['--version'], {encoding: 'utf8'}).trim(), pin.repository, pin.revision);
for (const [i, row] of ansiCases.entries()) {
  const [name, ...payload] = replies[i].split(' ');
  assert.equal(name, row.name);
  const expected = payload.map(BigInt);
  assert.deepEqual(row.expected.map(BigInt), expected, name + ' offline expectation');
  assert.deepEqual(runAnsiCase(row), expected, name + ' Mid execution');
  console.log('ok', name, 'count', payload.length, 'payload', payload.join(' ') || 'empty');
}
console.log('PASS', names.length, 'upstream expectations, SBCL and CTK Mid translations agree');
