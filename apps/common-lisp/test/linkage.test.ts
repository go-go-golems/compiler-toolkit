import assert from 'node:assert/strict';
import { test } from 'node:test';
import { native, onEntry, restore, Session, type Backend, type Linkage } from '../src/index.ts';
import { web } from './native-web.ts';

test('a backend sees every relocated code pool when linking the first forward call', t => {
  const producer = new Session();
  t.after(() => producer.close());
  producer.evaluate(`(defun first-user (x) (last-user x))
    (defun last-user (x) (* x x))`, 'saved.lisp');
  const old = producer.world.symbol(producer.world.intern('LAST-USER')).function.get();
  const image = producer.image().entry('COMMON-LISP-USER','FIRST-USER').save();
  const order: string[] = [];
  const backend: Backend = {
    compile(graph, w, linkage) {
      const def = graph.get('core').lambdas[0].body;
      if (def.tag !== 'defun' || def.span.file !== 'saved.lisp') return;
      const name = w.intern('LAST-USER');
      order.push(w.symbol(def.name).name);
      const resolved = linkage.resolve(name);
      assert.ok(resolved);
      assert.equal(resolved.target, w.symbol(name).function.get());
      assert.notEqual(resolved.target, old);
      assert.equal(resolved.core.lambdas[resolved.id].name, name);
      assert.equal(linkage.matches(name, resolved.target, old), false);
      assert.equal(linkage.resolve(w.cl('*')), undefined);
      assert.equal(linkage.matches(w.cl('*'), w.symbol(w.cl('*')).function.get()), true);
      w.heap.collect();
      return undefined;
    },
  };
  const s = restore(image, receiver => receiver.use(backend));
  t.after(() => s.close());
  assert.deepEqual(order, ['FIRST-USER','LAST-USER']);
  assert.deepEqual(s.start(s.world.heap.integer(5n)), [s.world.heap.integer(25n)]);
});

test('resolving a call is passive and permission changes with activation, tracing and replacement', t => {
  const s = new Session();
  t.after(() => s.close());
  const w = s.world, name = w.intern('LEAF');
  let calls = 0;
  s.use(onEntry(native(web)).when(e => { calls++; return e.id !== 0; }))
    .evaluate('(defun leaf (x) (* x x))');
  const views: Linkage[] = [];
  s.use({ compile(_g, _w, bindings) { views.push(bindings); return undefined; } }).evaluate('42');
  s.use();
  const linkage = views[0], target = linkage.resolve(name)!.target;
  const matches = () => linkage.matches(name, w.symbol(name).function.get(), target);
  assert.equal(matches(), false);
  assert.equal(calls, 1);
  s.call(name, w.heap.integer(2n));
  assert.equal(calls, 2);
  assert.equal(matches(), true);
  s.evaluate('(trace leaf)');
  assert.equal(matches(), false);
  s.evaluate('(untrace leaf)');
  assert.equal(matches(), true);
  s.evaluate('(defun leaf (x) (- x))');
  w.heap.collect();
  assert.equal(w.heap.alive(target), false);
  assert.equal(matches(), false);
  assert.equal(calls, 2);
  s.use(native(web).observe(() => {})).evaluate('(defun leaf (x) (1+ x))');
  const current = linkage.resolve(name)!.target;
  assert.equal(linkage.matches(name, current, current), false);
});
