import assert from 'node:assert/strict';
import test from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { compiler, resolvedCompiler } from '../src/index.ts';

test('resolved and source routes observe actual count and fixed special offsets', () => {
  const raw = resolvedCompiler({
    entry: 'main', specials: { '*state*': 77 },
    functions: [{ name: 'main', params: ['n'], body:
      ['if', ['=', 'n', 0], ['values'], ['values', 'n', 42]] }],
  });
  assert.equal(raw.get('layout').capacity, 2);
  assert.equal(raw.runs('mid'), 0);
  const compiled = raw.get('mid');
  const vm = instantiate(compiled.program);
  assert.deepEqual(compiled.decode(vm.invoke('run', [0n])), { values: [], specials: { '*state*': 77n } });
  assert.deepEqual(compiled.decode(vm.invoke('run', [1n])), { values: [1n, 42n], specials: { '*state*': 77n } });

  const g = compiler(`(defparameter *state* 77)
    (defun main () (values 0))
    (defun other () (values nil 1))`);
  assert.ok(g.stages().every(s => s.help().summary && s.runs === 0));
  assert.equal(g.get('resolved').source.entry, 'MAIN');
  assert.equal(g.get('layout').capacity, 2);
  assert.equal(g.runs('raw'), 0);
  const one = g.get('mid');
  const two = g.set('entry', 'other').get('mid');
  assert.equal(g.runs('resolved'), 2);
  assert.equal(g.runs('layout'), 2);
  assert.deepEqual(two.decode(instantiate(two.program).invoke('run', [])), { values: ['NIL', 1n], specials: { '*STATE*': 77n } });
  assert.deepEqual(one.decode(instantiate(one.program).invoke('run', [])), { values: [0n], specials: { '*STATE*': 77n } });
});

test('creating another symbol table leaves cached literals and previous observations intact', () => {
  const g = compiler(`(defparameter *held* nil)
    (defun main (x)
      (setq *held* (cons x '(2 . 3)))
      (values *held* (cdr *held*) (symbol-name :example)))`);
  const { atoms } = g.get('resolved');
  const size = atoms.image(false).bytes.length;
  const first = g.get('mid');
  const second = g.invalidate('raw').get('mid');
  assert.equal(g.runs('resolved'), 1);
  assert.equal(g.runs('layout'), 1);
  assert.equal(atoms.image(false).bytes.length, size);
  for (const bundle of [second, first]) {
    const vm = instantiate(bundle.program);
    const invoke = (n: bigint) => {
      const raw = vm.invoke('run', bundle.encode(n));
      return bundle.decode(raw, vm.mem0().dv);
    };
    const before = invoke(42n);
    const after = invoke(7n);
    assert.equal(before.specials['*HELD*'], before.values[0]);
    const pair = before.values[0];
    assert.ok(typeof pair === 'object' && 'car' in pair);
    assert.equal(pair.cdr, before.values[1]);
    assert.deepEqual(before.values, [{ car: 42n, cdr: { car: 2n, cdr: 3n } }, { car: 2n, cdr: 3n }, { string: 'EXAMPLE' }]);
    assert.deepEqual(after.values[0], { car: 7n, cdr: { car: 2n, cdr: 3n } });
  }
});
