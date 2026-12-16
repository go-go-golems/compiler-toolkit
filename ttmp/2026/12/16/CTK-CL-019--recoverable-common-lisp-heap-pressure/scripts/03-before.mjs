// Historical 8df03f6 production code only. The post-change expectations differ.
import assert from 'node:assert/strict';
import { backends, charged, emit, withSession } from './session.mjs';

const allowance = 44; // Maximum complete preflight recovery measured in 02-demand.mjs.
for (const backend of backends) {
  const maxWords = withSession(backend, {}, ({ s, heap, world, load, call }) => {
    s.platform().install(world.intern('STAMP'), 1, () => [world.nil]);
    load('02-demand.lisp');
    call('DEMAND', world.keyword('RESTART'), world.keyword('PREFLIGHT'));
    return heap.collect().capacityWords;
  });
  withSession(backend, { maxWords }, ({ s, heap, world, load, call, display }) => {
    let owner, margin, marks;
    s.platform().install(world.intern('STAMP'), 1, ([name]) => {
      const tag = world.symbol(name).name;
      if (tag === 'BEGIN') {
        const room = maxWords - heap.collect().usedWords;
        assert.ok(room > margin);
        owner = world.retain(heap.filled('vector', room - margin - 1, world.nil));
      }
      const state = heap.collect();
      heap.verify();
      if (tag === 'BEGIN') assert.equal(state.usedWords, maxWords - margin);
      marks.push([tag, charged(state), state.usedWords]);
      return [world.nil];
    });
    load('02-demand.lisp');
    // Dropping the padding after each submission lets the next one start normally.
    let writes = 0;
    for (const [space, source] of [[0, 'ARENA'], [0, 'PREFLIGHT'], [0, 'PREPARED'],
        [allowance, 'PREPARED'], [allowance, 'PREFLIGHT']]) {
      margin = space;
      marks = [];
      let words, error;
      const before = s.describe().native.invocations;
      try { words = call('DEMAND', world.keyword('RESTART'), world.keyword(source)); }
      catch (cause) { error = cause.message; }
      finally { owner?.release(); owner = undefined; }
      const invocations = s.describe().native.invocations - before;
      const end = heap.describe();
      const result = words && display(words);
      const state = heap.collect();
      heap.verify();
      const snapshot = display(call('SNAPSHOT'));
      const first = marks[0]?.[1];
      emit('BEFORE', { backend, maxWords, margin, source, error, result, snapshot, invocations,
        words: charged(end) - first, after: state.usedWords,
        marks: marks.map(([name, used, live]) => [name, used - first, live]) });
      assert.equal(invocations > 0, backend === 'native');
      assert.equal(marks[0][0], 'BEGIN');
      assert.equal(marks[0][2], maxWords - margin);
      assert.equal(snapshot[0], ':OUTER');
      assert.equal(snapshot[1], String(++writes));
      if (margin === 0) {
        assert.match(error, /heap word limit exceeded/);
        assert.equal(marks.filter(([name]) => name === 'HANDLER').length, Number(source === 'PREPARED'));
      } else {
        assert.equal(error, undefined);
        assert.deepEqual(result, ['((:SAVED) (STORAGE-CONDITION :INNER) (:INNER :CLEANUP) :OUTER)', ':OUTER']);
        assert.ok(charged(end) - first <= allowance);
      }
    }
  });
}
