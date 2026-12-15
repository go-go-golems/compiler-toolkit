import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, World } from '../src/index.ts';
import { MacroRuntime } from '../src/world/expand.ts';
import { Generics } from '../src/world/generics.ts';
import { Machine } from '../src/world/machine.ts';

test('system methods are ordinary callable generic objects with traced captures and replaceable ownership', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const machine = new Machine(w);
  const macros = new MacroRuntime(w, machine, () => { throw Error('no source evaluation expected'); });
  w.types.bootstrap();
  const table = new Generics(w, machine, macros);
  try {
    const name = w.intern('DESCRIBE-WORD'), x = h.integer(12n);
    const integer = w.types.requireClass(w.cl('INTEGER'));
    table.builtin(name, [w.types.requireClass(w.t)], () => [w.nil]);
    const word = h.string('traced');
    const original = table.builtin(name, [integer], args => [word, ...args], { captures: [word] });
    const fn = machine.fn(name);
    h.scope(keep => {
      keep(original);
      h.collect();
      assert.equal(w.types.of(fn), w.cl('STANDARD-GENERIC-FUNCTION'));
      assert.equal(w.types.of(original), w.cl('STANDARD-METHOD'));
      assert.equal(h.text(table.call(name, [x])[0]), 'traced');
      assert.deepEqual(machine.call(w.cl('FUNCALL'), [fn, w.nil]), [w.nil]);
      const specs = keep(h.cons(integer, w.nil));
      assert.deepEqual(machine.call(w.cl('FIND-METHOD'), [fn, w.nil, specs]), [original]);
      table.builtin(name, [integer], () => [w.t]);
      table.remove(original);
      h.collect();
      assert.deepEqual(table.call(name, [x]), [w.t]);
      assert.deepEqual(machine.call(w.cl('ADD-METHOD'), [fn, original]), [fn]);
      assert.equal(h.text(table.call(name, [x])[0]), 'traced');
      machine.call(w.cl('REMOVE-METHOD'), [fn, original]);
      assert.deepEqual(table.call(name, [x]), [w.nil]);
    });
    h.collect();
    h.verify();
  } finally { table.close(); }
});
