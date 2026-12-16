import assert from 'node:assert/strict';
import { backends, emit, withSession } from './session.mjs';

for (const backend of backends) {
  const maxWords = withSession(backend, {}, ({ s, heap, world, load, call }) => {
    s.platform().install(world.intern('TRACK'), 1, () => [world.nil]);
    load('07-exits.lisp');
    call('RESUME-AT', world.keyword('BLOCK'));
    return heap.collect().capacityWords;
  });
  for (const stress of [false, true]) withSession(backend, { maxWords, stress }, ctx => {
    const { s, heap, world, load, call, display } = ctx;
    const ordinary = maxWords - s.describe().recoveryWords;
    let marks, count = 0;
    const held = [];
    const drop = () => { while (held.length) held.pop().release(); };
    s.platform().install(world.intern('TRACK'), 1, ([tag]) => {
      const name = world.symbol(tag).name;
      if (name === 'DROP') drop();
      if (name === 'PAD' || name === 'HARD') {
        const target = name === 'PAD' ? ordinary : maxWords;
        const room = target - heap.collect().usedWords;
        assert.ok(room > 0);
        held.push(world.retain(heap.filled('vector', room - 1, world.nil)));
        assert.equal(heap.collect().usedWords, target);
      }
      const current = heap.collect();
      heap.verify();
      marks.push([name, current.usedWords]);
      return [world.nil];
    });
    load('07-exits.lisp');

    const normal = ['PAD', 'HANDLER', 'CLEANUP', 'DROP'];
    const block = ['PAD', 'HANDLER', 'CLEANUP', 'SELECTED', 'DROP'];
    const trials = [
      ['SEQUENCE', [...block, ...normal, ...normal, ...block]],
      ['HANDLER-LIMIT', ['PAD', 'HANDLER', 'HARD', 'CLEANUP']],
      ['BLOCK', block],
      ['CLEANUP-LIMIT', ['PAD', 'HANDLER', 'CLEANUP', 'DROP', 'HARD']],
      ['CATCH', normal],
    ];
    for (const [mode, expected] of trials) {
      marks = [];
      const before = s.describe().native.invocations;
      let error, packet;
      try {
        packet = mode === 'SEQUENCE' ? call('SEQUENCE-OF-EXITS') : call('RESUME-AT', world.keyword(mode));
      } catch (e) { error = e.message; }
      finally { drop(); }
      const invocations = s.describe().native.invocations - before;
      heap.collect();
      heap.verify();
      const result = packet && display(packet);
      const state = display(call('STATE-OF-EXITS'));
      emit('EXIT', { backend, stress, mode, maxWords, ordinary, marks, result, error, state, invocations });
      assert.equal(invocations > 0, backend === 'native');
      assert.deepEqual(marks.map(([name]) => name), expected);
      count += expected.filter(name => name === 'PAD').length;
      const visits = String(count);
      assert.deepEqual(state, [visits, visits, visits, ':OUTER', 'STORAGE-CONDITION']);
      if (mode.endsWith('-LIMIT')) {
        assert.match(error, /heap word limit exceeded/);
        assert.equal(marks.find(([tag]) => tag === 'HARD')[1], maxWords);
      } else {
        assert.equal(error, undefined);
        assert.deepEqual(result, ['STORAGE-CONDITION', ':OUTER']);
      }
    }
  });
}
