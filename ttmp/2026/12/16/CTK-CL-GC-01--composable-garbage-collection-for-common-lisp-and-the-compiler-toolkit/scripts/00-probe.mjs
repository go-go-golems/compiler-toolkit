// Verify the ticket's private observation seam before running a service.
import assert from 'node:assert/strict';
import { Documented, Collection } from '@go-go-golems/compiler-toolkit';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
const h = new NativeHeap({initialWords:3});
const w = h.cons(0n, 1n);
let n = 0;
const scan = h.scan;
assert.equal(typeof h.compact, 'function');
assert.equal(typeof scan, 'function');
h.scan = graph => {
  ++n;
  assert.equal(graph.slot(w), 0);
  const marked = scan(graph);
  assert.equal(marked.slots[0], 1);
  return marked;
};
h.roots(() => [w]);
class Probe extends Documented { describe() { return 'probe'; } }
const ps = new Collection('probe', [new Probe().doc(({stage}) => ({summary:stage}))], p=>p.describe());
assert.deepEqual(ps.describe(), ['probe']);
assert.equal(ps.get('probe').help({stage:'observe'}).summary, 'observe');
assert.equal(n,0);
assert.equal(h.collect().objects,1);
assert.equal(n,1);
console.log('Verified Collection, help, compact, scan, slot, one marked pair');

import {study, source, census} from './01-study.mjs';
let built = 0, evaluated = 0;
const first = source('first', t => { ++evaluated; return t.roots; });
const plan = study('probe')
  .variant('a', v => { ++built; v.use(first); })
  .variant('b', v => v.use(first));
const run = plan.build();
plan.variant('c', v => v.use(first));
assert.equal(built,1);
assert.equal(plan.describe().variants.length,3);
assert.equal(evaluated,0);
assert.match(census().variants().get('observed').help().summary, /copies, side/);
const trace = {fields:[[0,1],[1,0]], roots:[[null,0]], live:new Map([[0,3],[1,3]])};
const result = run(trace);
assert.deepEqual(Object.keys(result),['a','b']);
assert.deepEqual(result.a,{missing:0, missingWords:0, extra:0});
assert.deepEqual(result.a,result.b);
assert.equal(evaluated,1);
assert.equal(run({...trace,roots:[]}).b.missingWords,6);
assert.equal(evaluated,2);
console.log('Verified build snapshot, shared DAG node, contextual docs, cycle, invalidation');

import './02-controls.mjs';

import { Session, World } from '@go-go-golems/ctk-common-lisp';
const session = new Session(new World());
try {
  const host = session.world.heap;
  session.evaluate('(defun twice (a) (+ a a))');
  const code = session.machine.programs;
  assert(code instanceof Map && code.size > 0);
  assert(host.metadata instanceof Map);
  const pools = [...code.keys()].filter(w => host.metadata.has(w));
  assert(pools.length > 0);
  let fields = 0;
  for (const w of pools) {
    const entry = host.metadata.get(w);
    assert.equal(entry.retire,undefined);
    const original = entry.edges;
    const distinct = [...new Set(original())];
    entry.edges = () => distinct;
    fields += distinct.length;
    assert.deepEqual([...new Set(original())],entry.edges());
  }
  host.collect();
  assert.equal(session.evaluate('(twice 21)')[0],84n);
  assert(fields > 0);
  console.log('Verified explicit program ownership and names after projection and collection');
} finally { session.close(); }

import { collision } from './07-index.mjs';
collision();
