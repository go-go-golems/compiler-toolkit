import assert from 'node:assert/strict';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { cases, fixture } from '../../../../../../apps/scheme/test/chibi/cases.ts';
import { harness, judge } from '../../../../../../apps/scheme/test/chibi/survey.ts';

const library = harness + `
(define (test-begin . group) #f)
(define (test-end . group) #f)
`;
const suite = cases();
const app = compile(fixture('r7rs-tests.scm'), 'r7rs-tests.scm', new Map([['chibi test', library]]));
console.log('compiled', app.core.procedures.length, 'procedures');
let count = 0;
const errors = [];
const vm = app.instantiate((raw, memory, raised) => {
  const entry = suite[count++];
  assert.ok(entry, 'extra observation');
  const result = judge(entry.expected, {raw, raised, value: decode(raw, memory, true)});
  if (result.status !== 'pass') {
    errors.push(entry.id);
    if (errors.length <= 10) console.log(entry.id, result);
  }
  console.log(count, entry.id, memory.byteLength);
}, { environment: new Map([['PATH', '/usr/bin:/bin']]) });
try { vm.invoke('main', []); }
finally { console.log('events', count, 'failures', errors.length, 'next', suite[count]?.id); }
assert.equal(count, suite.length);
assert.deepEqual(errors, []);
