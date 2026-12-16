// One warmup, two complete forward/reverse pairs as in CTK-LANG-001.
// Each batch has one call per exported name in the language bootstrap.
import assert from 'node:assert/strict';
import { Session, World } from '@go-go-golems/ctk-common-lisp';

const commit = process.argv[2];
const count = new World().package('CL').describe().external.length;
const code = '(handler-bind ((error (lambda (c) (declare (ignore c)) (invoke-restart \'use)))) ' +
  '(restart-case (error "try") (use () (1+ 41))))';
function sample(name) {
  const session = new Session(), w = session.world;
  const source = name === 'restart' ? code : '(1+ 41)';
  session.evaluate(source);
  w.heap.collect();
  const before = w.heap.describe();
  let total = 0;
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    if (name === 'bootstrap') {
      const s = new Session();
      total += s.world.package('CL').describe().external.length;
      s.close();
    } else {
      total += Number(w.heap.integerValue(session.evaluate(source)[0]));
      if (name === 'collect') w.heap.collect();
    }
  }
  const ms = performance.now() - start;
  const after = w.heap.describe();
  assert.equal(total, count * (name === 'bootstrap' ? count : 42));
  w.heap.collect();
  const live = w.describe().symbols;
  session.close();
  return { commit, name, count, total, ms, live, collections: name === 'bootstrap' ? null : after.collections - before.collections };
}
const order = ['bootstrap', 'direct', 'restart', 'collect'];
for (const key of order) sample(key);
const reversed = order.slice().reverse();
for (const keys of [order, reversed, order, reversed]) {
  for (const key of keys) console.log(JSON.stringify(sample(key)));
}
