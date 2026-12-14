import assert from 'node:assert/strict';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { instantiate } from '@go-go-golems/ctk-run';
import { cases } from '../../../../../../apps/scheme/test/chibi/cases.ts';
import { survey } from '../../../../../../apps/scheme/test/chibi/survey.ts';

const input = '(let ((x 40)) ((lambda (y) (+ x y)) 2))';
const build = compile(input, 'capture.scm');
const instance = instantiate(build.program);
const word = instance.invoke('main', [])[0];
const value = decode(word, instance.mem0().dv);
console.log(JSON.stringify({ input, raw: String(word), value, core: build.core },
  (_, obj) => obj instanceof Set ? [...obj] : obj));
assert.equal(value, 42);
assert.equal(word, 168n);

// A source definition exercises the current compiler without changing the
// runtime or installing a library entry. R7RS 6.3 accepts two or more Booleans.
const prelude = `(define (boolean=? a b . rest)
  (and (eq? a b)
       (let loop ((xs rest))
         (or (null? xs)
             (and (eq? a (car xs))
                  (loop (cdr xs)))))))`;
const original = cases().filter(c => c.program.includes('(boolean=? '));
assert.equal(original.length, 5);
for (const item of original) {
  const before = survey(item);
  const withDefinition = survey({ ...item, program: prelude + '\n' + item.program });
  console.log(JSON.stringify({ id: item.id, before, withDefinition }));
  assert.equal(withDefinition.status, 'pass');
}
const negative = survey({ ...original[0], expected: '#f', program: prelude + '\n' + original[0].program });
console.log(JSON.stringify({ negative }));
assert.equal(negative.status, 'fail');
