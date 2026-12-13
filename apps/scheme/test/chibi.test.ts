import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile } from '../src/index.ts';

// Each original assertion has one literal oracle and one expression. Keep its
// lexical context intact. Scheme expands the test form to the expression, while
// Node independently reads the expected integer or Boolean from the fixture.
const harness = '(define-syntax test (syntax-rules () ((_ expected expression) expression)))\n';
const source = readFileSync(new URL('chibi/r7rs.scm', import.meta.url), 'utf8');
const cases = source.split(/^;; L/m).slice(1);
assert.equal(cases.length, 27, 'Chibi fixture count, see the pinned extraction manifest');

for (const entry of cases) {
  const line = entry.slice(0, entry.indexOf('\n'));
  const program = entry.slice(entry.indexOf('\n') + 1);
  test('Chibi R7RS L' + line, () => {
    const literal = program.match(/^\s*\(test (#t|#f|-?\d+)\s/m)?.[1];
    assert.ok(literal, 'expected an upstream integer or Boolean oracle');
    const expected = literal === '#t' ? true : literal === '#f' ? false : Number(literal);
    assert.equal(compile(harness + program, 'r7rs-tests.scm:L' + line).run(), expected);
  });
}
