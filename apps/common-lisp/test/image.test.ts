import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World } from '../src/index.ts';
import { fromCore } from '../src/world/bytecode.ts';
import { reindexTable } from '../src/world/hash-tables.ts';
import { Machine } from '../src/world/machine.ts';
import { BUCKETS, HASH } from '../src/world/table-storage.ts';

test('publishing a pool for restored closures performs no top-level calls', () => {
  const h = new Heap({ stress: true, verify: true }), world = new World(h);
  const m = new Machine(world);
  const graph = fromCore({ bindings: [], lambdas: [{
    params: { required: [], optional: [], aux: [], allowOtherKeys: false }, captures: [],
    body: { tag: 'literal', value: h.integer(42n), context: 'all', span: { file: 'image.lisp', start: 0, end: 1 } },
  }] });
  try {
    h.scope(keep => {
      const pool = keep(h.allocate('vector', graph.get('bytecode').literals));
      m.installPool(pool, graph);
      h.collect();
      assert.deepEqual(m.definitions().pools.map(p => p.pool), [pool]);
      assert.equal(m.describe().instructions, 0);
      const closure = keep(h.allocate('closure', [0n, pool]));
      assert.deepEqual(m.call(closure, []), [h.integer(42n)]);
    });
    h.collect();
    assert.deepEqual(m.definitions().pools, []);
  } finally { m.close(); }
});

test('host bindings follow names across different registration orders', () => {
  for (const order of [['LEFT','RIGHT'], ['RIGHT','LEFT']]) {
    const w = new World(), m = new Machine(w);
    try {
      for (const x of order) m.procedure(() => [w.intern(x)], x);
      const host = m.hostCode().get('RIGHT')!;
      assert.deepEqual(m.call(host.procedure!, []), [w.intern('RIGHT')]);
      assert.equal(w.heap.get(host.procedure!, 0), host.code);
    } finally { m.close(); }
  }
});

test('rehash restores identity lookup and retains the original table and nodes', () => {
  const s = new Session();
  try {
    const w = s.world, h = w.heap;
    const [table] = s.evaluate(`
      (defparameter *key* (list :key))
      (defparameter *table* (make-hash-table :test 'eq :size 1))
      (setf (gethash *key* *table*) 42)
      *table*`);
    const buckets = h.get(table, BUCKETS), node = h.get(buckets, 0);
    h.set(node, HASH, h.integer(-1n));
    assert.deepEqual(s.evaluate('(gethash *key* *table*)'), [w.nil,w.nil]);
    reindexTable(w, table);
    assert.deepEqual(s.evaluate('(gethash *key* *table*)'), [h.integer(42n), w.t]);
    assert.equal(h.get(table, BUCKETS), buckets);
    assert.equal(h.get(buckets, 0), node);
    h.verify();
  } finally { s.close(); }
});
