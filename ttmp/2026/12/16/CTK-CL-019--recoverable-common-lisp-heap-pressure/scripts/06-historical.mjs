import assert from 'node:assert/strict';
import { backends, emit, source, withSession } from './session.mjs';

// Keep the CL-018 inputs intact. The old harness deliberately expected no
// STORAGE-CONDITION visit for an array that was legal but too large to fit.
const prior = '../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/';
const fixture = file => source(prior + file);
const warm = ({ s, call, display, heap }) => {
  s.evaluate(fixture('92-budget.lisp'), '92-budget.lisp');
  assert.deepEqual(display(call('PRESSURE', heap.integer(2n))), ['2']);
  assert.deepEqual(display(call('SNAPSHOT')), [':TOP', '1', '0', '(:INSIDE 1)']);
  return heap.collect().capacityWords;
};

for (const backend of backends) {
  const maxWords = withSession(backend, {}, warm);
  withSession(backend, { maxWords }, ctx => {
    const { s, heap, call, display } = ctx;
    warm(ctx);
    const stops = [];
    s.debug(stop => {
      const { type, frames } = stop.describe();
      assert.equal(type, 'STORAGE-CONDITION');
      assert.ok(frames.some(frame => frame.name === 'PRESSURE' && frame.file === '92-budget.lisp'));
      assert.equal(stop.report(), 'heap word limit exceeded');
      heap.collect();
      heap.verify();
      stops.push(type);
    });
    const initial = heap.collect(), n = maxWords - initial.usedWords + 1;
    const before = s.describe().native.invocations;
    let error;
    try { call('PRESSURE', heap.integer(BigInt(n))); }
    catch (e) { error = e.message; }
    const invocations = s.describe().native.invocations - before;
    assert.match(error, /92-budget\.lisp:\d+: heap word limit exceeded/);
    assert.equal(invocations > 0, backend === 'native');
    const declined = display(call('SNAPSHOT'));
    assert.deepEqual(declined, [':TOP', '2', '1', '(:INSIDE 2)']);
    assert.deepEqual(display(call('PRESSURE', heap.integer(2n))), ['2']);
    const next = display(call('SNAPSHOT'));
    assert.deepEqual(next, [':TOP', '3', '1', '(:INSIDE 3)']);
    const preflight = display(s.evaluate(fixture('92-limit.lisp'), '92-limit.lisp'));
    assert.deepEqual(preflight, ['STORAGE-CONDITION', '2']);
    assert.deepEqual(stops, ['STORAGE-CONDITION']);
    emit('HISTORICAL', { backend, maxWords, recoveryWords: s.describe().recoveryWords,
      used: initial.usedWords, n, error, declined, next, preflight, stops, invocations });
  });
}
