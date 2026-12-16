import assert from 'node:assert/strict';
import { Heap } from '@go-go-golems/ctk-common-lisp';
import { backends, charged, emit, withSession } from './session.mjs';

// One pair and one single-element vector exactly fill this standalone heap.
const pairWords = 1 + 2, vectorWords = 1 + 1;
const heap = new Heap({ maxWords: pairWords + vectorWords, verify: true });
const pair = heap.cons(0n, 0n);
assert.equal(charged(heap.describe()), pairWords);
const releasePair = heap.roots(() => [pair]);
const vector = heap.filled('vector', 1, 0n);
const releaseVector = heap.roots(() => [vector]);
const full = heap.collect();
assert.equal(full.usedWords, full.maxWords);
assert.throws(() => heap.filled('vector', 0, 0n), /heap word limit exceeded/);
const refused = heap.describe();
assert.equal(charged(refused), charged(full));
assert.equal(refused.allocations, full.allocations);
releasePair();
const moved = heap.collect();
assert.equal(moved.usedWords, vectorWords);
assert.equal(moved.reclaimedWords, pairWords);
assert.equal(charged(moved), charged(full));
assert.equal(heap.get(vector, 0), 0n);
releaseVector();
const empty = heap.collect();
assert.equal(empty.usedWords, 0);
assert.equal(charged(empty), charged(full));
emit('ACCOUNT', { full, refused, moved, empty });

for (const backend of backends) withSession(backend, {}, ({ s, heap, world, call, display, load }) => {
  const visits = [];
  s.platform().install(world.intern('STAMP'), 1, ([name]) => {
    heap.collect();
    heap.verify();
    visits.push(world.symbol(name).name);
    return [world.nil];
  });
  load('01-probe.lisp');
  const prepared = world.symbol(world.intern('*PREPARED-STORAGE*')).value.get();
  assert.equal(heap.length(prepared), 1);
  const existing = display(call('CONTROL', world.t));
  const preflight = display(call('CONTROL', world.nil));
  assert.deepEqual(existing, ['STORAGE-CONDITION', 'T']);
  assert.deepEqual(preflight, ['STORAGE-CONDITION', 'NIL']);
  assert.deepEqual(visits, ['STORAGE-CONDITION', 'STORAGE-CONDITION']);
  emit('CONTROL', { backend, existing, preflight, visits, recordWords: heap.length(prepared) + 1,
    native: s.describe().native.invocations, heap: heap.collect() });
});
