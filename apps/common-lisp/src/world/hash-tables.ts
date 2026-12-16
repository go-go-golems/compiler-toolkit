import { realValue } from './arithmetic.ts';
import { integer, integerValue } from './bounds.ts';
import { equivalent } from './equality.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import { hashCode } from './hashing.ts';
import { storageLengthLimit, type Heap, type Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list } from './list.ts';
import type { Machine } from './machine.ts';
import type { Registration } from './primitives.ts';
import { asFraction } from './real.ts';
import { BUCKETS, COUNT, GROWTH, HASH, KEY, NEXT, TEST, THRESHOLD, VALUE, isTable, nextEntry, slot, tableTest } from './table-storage.ts';
import type { World } from './world.ts';

function checked(w: World, x: Word): Word {
  if (!isTable(w, x)) typeFault(w, x, 'HASH-TABLE', 'expected a hash table');
  return x;
}

function capacity(n: bigint) {
  if (n >= BigInt(storageLengthLimit)) fault('hash table exceeds bucket storage limit', 'STORAGE-CONDITION');
  return Math.max(1, Number(n));
}

function make(w: World, machine: Machine, args: Word[]) {
  const h = w.heap;
  const testKey = w.keyword('TEST'), sizeKey = w.keyword('SIZE');
  const growthKey = w.keyword('REHASH-SIZE'), thresholdKey = w.keyword('REHASH-THRESHOLD');
  const opts = parseKeywords(w, args, 0, [testKey, sizeKey, growthKey, thresholdKey]);
  const fn = opts.get(testKey) ?? w.cl('EQL');
  const name = ['EQ', 'EQL', 'EQUAL', 'EQUALP'].map(s => w.cl(s)).find(s => s === fn || machine.fn(s) === fn);
  if (name === undefined) fault('expected EQ, EQL, EQUAL or EQUALP as the hash-table test');
  const size = opts.get(sizeKey) ?? 0n;
  const n = integerValue(w, size);
  if (n < 0n) typeFault(w, size, 'UNSIGNED-BYTE', 'expected a nonnegative hash table size');
  return h.scope(keep => {
    // Start at the smallest usable table and double at capacity. A size hint
    // reserves space immediately and may avoid repeated cold rehashes.
    const growth = keep(opts.get(growthKey) ?? h.float(2, 'single'));
    const threshold = keep(opts.get(thresholdKey) ?? h.float(1, 'single'));
    if (!(integer(h.kind(growth)) && h.integerValue(growth) > 0n) &&
        !(h.kind(growth) === 'float' && h.floatValue(growth) > 1)) {
      const additive = keep(list(h, [w.cl('INTEGER'), h.integer(1n)]));
      const exclusive = keep(list(h, [h.float(1, 'single')]));
      const factor = keep(list(h, [w.cl('FLOAT'), exclusive]));
      typeFault(w, growth, list(h, [w.cl('OR'), additive, factor]),
        'expected a positive integer or float above one for rehash size');
    }
    const kind = h.kind(threshold);
    const fraction = integer(kind) || kind === 'ratio' || kind === 'float'
      ? asFraction(realValue(h, threshold)) : undefined;
    if (!fraction || fraction[0] < 0n || fraction[0] > fraction[1])
      typeFault(w, threshold, list(h, [w.cl('REAL'), 0n, h.integer(1n)]),
        'expected a rehash threshold between zero and one');
    const buckets = h.filled('vector', capacity(n), w.nil);
    return h.allocate('record', [w.cl('HASH-TABLE'), name, 0n, growth, threshold, buckets]);
  });
}

/** Find a node and its incoming link. The first link is in the bucket vector,
 * subsequent ones are in the previous node. No predecessor sentinel needed. */
function find(w: World, table: Word, key: Word) {
  const h = w.heap, test = tableTest(w, table);
  const hash = h.integer(hashCode(w, test, key));
  let owner = h.get(table, BUCKETS), field = slot(h, owner, hash);
  let entry = h.get(owner, field);
  while (entry !== w.nil) {
    if (h.get(entry, HASH) === hash && equivalent(w, test, key, h.get(entry, KEY))) break;
    owner = entry;
    field = NEXT;
    entry = h.get(owner, field);
  }
  return { owner, field, entry, hash };
}

function link(h: Heap, buckets: Word, entry: Word) {
  const i = slot(h, buckets, h.get(entry, HASH));
  h.set(entry, NEXT, h.get(buckets, i));
  h.set(buckets, i, entry);
}

/** The cached hash of a key may include a heap identity. A restored
 * table has the same nodes and capacity, but every key needs a new hash. */
export function reindexTable(w: World, table: Word) {
  const h = w.heap, buckets = h.get(table, BUCKETS), test = tableTest(w, table);
  const entries = new Set<Word>();
  for (let i = 0; i < h.length(buckets); i++) {
    for (let e = h.get(buckets, i); e !== w.nil; e = h.get(e, NEXT)) {
      if (entries.has(e)) throw Error('repeated table entry in image');
      entries.add(e);
    }
  }
  if (h.get(table, COUNT) !== h.integer(BigInt(entries.size))) throw Error('invalid table count in image');
  // Same as reserve: hashCode is allocation-free in the Lisp heap and
  // every hash is a fixnum. Keep the existing vector and all aliases.
  for (let i = 0; i < h.length(buckets); i++) h.set(buckets, i, w.nil);
  for (const e of entries) {
    h.set(e, HASH, h.integer(hashCode(w, test, h.get(e, KEY))));
    link(h, buckets, e);
  }
}

/** Trigger on a positive threshold crossing or at capacity. Growing at
 * count zero would let one repeatedly inserted and removed key double the
 * buckets on every cycle with a zero or vanishingly small threshold. */
function reserve(w: World, table: Word, count: bigint): Word {
  const h = w.heap, old = h.get(table, BUCKETS), size = BigInt(h.length(old));
  if (count === 0n) return old;
  const [a, b] = asFraction(realValue(h, h.get(table, THRESHOLD)));
  if (count < size && count !== size * a / b) return old;
  const growth = realValue(h, h.get(table, GROWTH));
  const [n, d] = asFraction(growth);
  const next = 'format' in growth ? (size * n + d - 1n) / d : size + n;
  const fresh = h.filled('vector', capacity(next), w.nil);
  // No callback or allocation until the replacement has been published.
  for (let i = 0; i < h.length(old); i++) {
    let entry = h.get(old, i);
    while (entry !== w.nil) {
      const following = h.get(entry, NEXT);
      link(h, fresh, entry);
      entry = following;
    }
  }
  h.set(table, BUCKETS, fresh);
  return fresh;
}

function store(w: World, table: Word, key: Word, value: Word) {
  const h = w.heap, { entry, hash } = find(w, table, key);
  if (entry !== w.nil) {
    h.set(entry, VALUE, value);
  } else h.scope(keep => {
    const count = h.integerValue(h.get(table, COUNT));
    const node = keep(h.allocate('vector', [key, value, w.nil, hash]));
    link(h, reserve(w, table, count), node);
    h.set(table, COUNT, h.integer(count + 1n));
  });
  return value;
}

// The iterator's traced slots hold the buckets, next bucket index and next
// chain entry. Advance before a callback can remove the current association.
function cursor(w: World, table: Word) {
  return w.heap.allocate('vector', [w.heap.get(checked(w, table), BUCKETS), 0n, w.nil]);
}

function advance(w: World, state: Word) {
  const h = w.heap, buckets = h.get(state, 0);
  const { index, entry } = nextEntry(h, buckets, Number(h.integerValue(h.get(state, 1))), h.get(state, 2), w.nil);
  h.set(state, 1, h.integer(BigInt(index)));
  h.set(state, 2, entry === w.nil ? w.nil : h.get(entry, NEXT));
  return entry;
}

/** Detached observations for the distribution and capacity experiments. */
export function tableStats(w: World, table: Word) {
  const h = w.heap, buckets = h.get(checked(w, table), BUCKETS), size = h.length(buckets);
  let occupied = 0, longest = 0;
  for (let i = 0; i < size; i++) {
    let n = 0;
    for (let e = h.get(buckets, i); e !== w.nil; e = h.get(e, NEXT)) n++;
    if (n) occupied++;
    longest = Math.max(longest, n);
  }
  return { count: Number(h.integerValue(h.get(table, COUNT))), size, occupied, longest };
}

export function installTables(w: World, machine: Machine, { test, one, define }: Registration) {
  const h = w.heap;
  one('MAKE-HASH-TABLE', [0], args => make(w, machine, args));
  test('HASH-TABLE-P', 1, ([x]) => isTable(w, x));
  for (const [name, field] of [['TEST', TEST], ['COUNT', COUNT], ['REHASH-SIZE', GROWTH],
    ['REHASH-THRESHOLD', THRESHOLD]] as const)
    one('HASH-TABLE-' + name, 1, ([x]) => h.get(checked(w, x), field));
  one('HASH-TABLE-SIZE', 1, ([x]) => h.integer(BigInt(h.length(h.get(checked(w, x), BUCKETS)))));
  one('SXHASH', 1, ([x]) => h.integer(hashCode(w, 'SXHASH', x)));
  define('GETHASH', [2, 3], ([key, table, fallback = w.nil]) => {
    const { entry } = find(w, checked(w, table), key);
    return entry === w.nil ? [fallback, w.nil] : [h.get(entry, VALUE), w.t];
  });
  one('SETF:GETHASH', [3, 4], ([value, key, table]) => store(w, checked(w, table), key, value));
  test('REMHASH', 2, ([key, table]) => {
    const { owner, field, entry } = find(w, checked(w, table), key);
    if (entry === w.nil) return false;
    h.set(owner, field, h.get(entry, NEXT));
    h.set(table, COUNT, h.get(table, COUNT) - 2n);
    return true;
  });
  one('CLRHASH', 1, ([table]) => {
    const buckets = h.get(checked(w, table), BUCKETS);
    for (let i = 0; i < h.length(buckets); i++) h.set(buckets, i, w.nil);
    h.set(table, COUNT, 0n);
    return table;
  });
  one('MAPHASH', 2, ([fn, table]) => h.scope(keep => {
    const state = keep(cursor(w, table));
    for (let e = advance(w, state); e !== w.nil; e = advance(w, state))
      machine.call(fn, [h.get(e, KEY), h.get(e, VALUE)]);
    return w.nil;
  }));
  one('CTK:HASH-ITERATOR', 1, ([x]) => cursor(w, x));
  define('CTK:NEXT-HASH-ENTRY', 1, ([state]) => {
    const e = advance(w, state);
    return e === w.nil ? [w.nil] : [w.t, h.get(e, KEY), h.get(e, VALUE)];
  });
}

export function installTableMacros(macros: MacroRuntime) {
  macros.macro('WITH-HASH-TABLE-ITERATOR', (s, [binding, ...body]) => {
    if (binding === undefined) fault('missing hash table iterator binding');
    const args = s.items(binding);
    if (args.length !== 2 || s.world.heap.kind(args[0]) !== 'symbol') fault('invalid hash table iterator binding');
    return s.iterator(args[0], s.internal('HASH-ITERATOR', args[1]), 'NEXT-HASH-ENTRY', body);
  });
}
