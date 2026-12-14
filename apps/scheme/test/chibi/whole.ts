import assert from 'node:assert/strict';
import { compile, decode } from '../../src/index.ts';
import { cases, fixture } from './cases.ts';
import { harness, judge } from './survey.ts';

const library = harness + `
(define (test-begin . group) #f)
(define (test-end . group) #f)
`;

export function verifyWholeFile(compiler = compile) {
  const suite = cases();
  const app = compiler(fixture('r7rs-tests.scm'), 'r7rs-tests.scm', new Map([['chibi test', library]]));
  let count = 0;
  const vm = app.instantiate((raw, memory, raised) => {
    const entry = suite[count++];
    assert.ok(entry, 'unexpected observation ' + count);
    const result = judge(entry.expected, { raw, raised, value: decode(raw, memory, true) });
    assert.equal(result.status, 'pass', entry.id + ' ' + result.detail);
  }, { environment: new Map([['PATH', '/usr/bin:/bin']]) });
  vm.invoke('main', []);
  assert.equal(count, suite.length, 'missing observation ' + suite[count]?.id);
  const midValues = app.program.ir.fns.reduce((n, fn) => n + fn.values().length, 0);
  return { events: count, procedures: app.core.procedures.length, bytes: vm.mem0().dv.byteLength, midValues };
}
