import assert from 'node:assert/strict';
import test from 'node:test';
import { arrayDimensionLimit, arrayInfo, arrayRankLimit, makeArray, rowMajorRef } from '../src/world/arrays.ts';
import { Heap, type Word } from '../src/world/heap.ts';
import { list } from '../src/world/list.ts';
import { primitives } from '../src/world/primitives.ts';
import { printer } from '../src/world/printer.ts';
import { Session } from '../src/world/session.ts';
import { World } from '../src/world/world.ts';

function fixture() {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const fns = primitives(w);
  // A direct primitive caller must root its argument packet as the VM does.
  const packet = (op: string, ...args: Word[]) => h.scope(keep => fns.get(op)!(args.map(keep)));
  function call(op: string, ...args: Word[]) {
    const result = packet(op, ...args);
    assert.equal(result.length, 1, op);
    return result[0];
  }
  const i = (n: number) => h.integer(BigInt(n));
  return { h, w, packet, call, i };
}

// The model enumerates tuples in nested iteration order. It never computes
// an index with the implementation's linearization or stride arithmetic.
function tuples(shape: readonly number[]) {
  let result: number[][] = [[]];
  for (const d of shape)
    result = result.flatMap(prefix => Array.from({ length: d }, (_, i) => [...prefix, i]));
  return result;
}

test('coordinate retention agrees with the tuple model across seeded adjustments under stress', t => {
  const { w, h, i, call } = fixture();
  const seed = 0x014a;
  let state = seed;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  // Rank 0 through 3 covers scalar, vector, matrix and a second changing
  // stride. Each source axis covers zero, singleton and two different strides.
  const shapes = [0, 1, 2, 3].flatMap(rank => tuples(Array<number>(rank).fill(4)));
  let transitions = 0, writes = 0, reads = 0;
  for (const before of shapes) for (const adjustable of [false, true]) {
    h.scope(keep => {
      const after = before.map(() => next() % 4);
      const id = JSON.stringify({ seed, before, after, adjustable });
      const dims = (shape: number[]) => keep(list(h, shape.map(i)));
      const original = keep(call('MAKE-ARRAY', dims(before), w.keyword('ADJUSTABLE'), adjustable ? w.t : w.nil));
      const items = new Map<string, Word>();
      for (const [j, coords] of tuples(before).entries()) {
        const value = i(next()), args = coords.map(i);
        items.set(String(coords), value);
        assert.equal(call('ARRAY-ROW-MAJOR-INDEX', original, ...args), i(j), id);
        assert.equal(call('SETF:AREF', value, original, ...args), value, id);
        assert.equal(call('ROW-MAJOR-AREF', original, i(j)), value, id);
        writes++;
      }
      const result = keep(call('ADJUST-ARRAY', original, dims(after), w.keyword('INITIAL-ELEMENT'), i(-1)));
      h.collect();
      assert.equal(result === original, adjustable, id);
      assert.deepEqual(arrayInfo(h, result)!.dimensions, after, id);
      for (const [j, coords] of tuples(after).entries()) {
        const expected = items.get(String(coords)) ?? i(-1);
        assert.equal(call('AREF', result, ...coords.map(i)), expected, id);
        assert.equal(call('ROW-MAJOR-AREF', result, i(j)), expected, id);
        reads++;
      }
      if (!adjustable) {
        assert.deepEqual(arrayInfo(h, original)!.dimensions, before, id);
        for (const coords of tuples(before))
          assert.equal(call('AREF', original, ...coords.map(i)), items.get(String(coords)), id);
      }
      transitions++;
    });
  }
  h.verify();
  t.diagnostic(JSON.stringify({ seed, transitions, writes, reads }));
});

test('chained displacement follows replacement storage, detachment and retargeting under collection', () => {
  const { w, h, i, call, packet } = fixture();
  h.scope(keep => {
    const displace = w.keyword('DISPLACED-TO'), offset = w.keyword('DISPLACED-INDEX-OFFSET');
    const initial = w.keyword('INITIAL-ELEMENT');
    const base = keep(makeArray(w, [4], 'T', { adjustable: true, initialElement: i(4) }));
    const view = keep(makeArray(w, [3], 'T', { adjustable: true, displacedTo: base, offset: 1 }));
    const leaf = keep(makeArray(w, [2], 'T', { displacedTo: view, offset: 1 }));
    assert.deepEqual(packet('ARRAY-DISPLACEMENT', leaf), [view, i(1)]);
    assert.deepEqual(packet('ARRAY-DISPLACEMENT', base), [w.nil, i(0)]);
    assert.equal(call('ADJUST-ARRAY', base, i(5), initial, i(8)), base);
    call('SETF:AREF', i(9), leaf, i(0));
    h.collect();
    assert.equal(rowMajorRef(h, base, 2), i(9));
    assert.throws(() => call('ADJUST-ARRAY', base, i(2), displace, leaf), /circular/);
    assert.equal(call('ADJUST-ARRAY', view, i(4), initial, i(3)), view);
    assert.deepEqual(packet('ARRAY-DISPLACEMENT', view), [w.nil, i(0)]);
    assert.equal(rowMajorRef(h, view, 3), i(3));
    call('SETF:AREF', i(0), base, i(2));
    assert.equal(rowMajorRef(h, leaf, 0), i(9));
    call('ADJUST-ARRAY', view, i(4), displace, base, offset, i(1));
    assert.equal(rowMajorRef(h, leaf, 0), i(0));
    assert.equal(rowMajorRef(h, view, 3), i(8));
    call('ADJUST-ARRAY', view, i(4), displace, base);
    assert.deepEqual(packet('ARRAY-DISPLACEMENT', view), [base, i(0)]);
    assert.equal(rowMajorRef(h, leaf, 0), i(4));
    assert.throws(() => call('ADJUST-ARRAY', base, i(1), displace, base), /circular/);
  });
});

test('rank, axis, element, dimension and subscript contracts are checked separately', () => {
  const { w, h, i, call } = fixture();
  const dims = list(h, [i(2), i(3)]);
  const a = call('MAKE-ARRAY', dims, w.keyword('ELEMENT-TYPE'), w.cl('BIT'));
  h.roots(() => [dims, a]);
  assert.equal(call('ARRAY-RANK', a), i(2));
  assert.equal(call('ARRAY-DIMENSION', a, i(1)), i(3));
  assert.equal(call('ARRAY-TOTAL-SIZE', a), i(6));
  assert.equal(call('ARRAY-IN-BOUNDS-P', a, i(0), i(3)), w.nil);
  assert.equal(call('ARRAY-IN-BOUNDS-P', a, i(1), i(2)), w.t);
  assert.equal(call('ARRAY-IN-BOUNDS-P', a, i(-1), i(2)), w.nil);
  assert.equal(call('ARRAY-IN-BOUNDS-P', a, h.integer(1n << 80n), i(0)), w.nil);
  assert.equal(call('ARRAYP', a), w.t);
  assert.equal(call('BIT-VECTOR-P', a), w.nil);
  assert.equal(call('VECTORP', a), w.nil);
  assert.equal(call('SETF:SBIT', i(1), a, i(0), i(2)), i(1));
  assert.equal(call('BIT', a, i(0), i(2)), i(1));
  assert.equal(call('ARRAY-HAS-FILL-POINTER-P', a), w.nil);
  assert.equal(call('ARRAY-ELEMENT-TYPE', a), w.cl('BIT'));
  assert.equal(call('UPGRADED-ARRAY-ELEMENT-TYPE', list(h, [w.cl('UNSIGNED-BYTE'), i(1)])), w.cl('BIT'));
  assert.equal(w.symbol(w.cl('ARRAY-RANK-LIMIT')).value.get(), i(arrayRankLimit));
  for (const name of ['ARRAY-DIMENSION-LIMIT', 'ARRAY-TOTAL-SIZE-LIMIT'])
    assert.equal(w.symbol(w.cl(name)).value.get(), i(arrayDimensionLimit));
  assert.throws(() => call('ARRAY-DIMENSION', a, i(2)), /bounds/);
  assert.throws(() => call('AREF', a, i(0), i(3)), /bounds/);
  assert.throws(() => call('AREF', a, i(1)), /subscripts/);
  assert.throws(() => call('SETF:ROW-MAJOR-AREF', i(1), a, i(-1)), /bounds/);
  assert.throws(() => call('SETF:BIT', i(2), a, i(0), i(0)), /expected a bit/);
  assert.throws(() => call('SETF:SBIT', i(1), a, i(0), w.t), /integer/);
  assert.throws(() => call('SVREF', a, i(0)), /simple vector/);
  assert.throws(() => call('ADJUST-ARRAY', a, i(2)), /rank/);
  assert.throws(() => call('ADJUST-ARRAY', a, dims, w.keyword('ELEMENT-TYPE'), w.t), /element type/);
  assert.throws(() => call('MAKE-ARRAY', dims, w.keyword('FILL-POINTER'), w.t), /fill pointer/);
  assert.throws(() => call('MAKE-ARRAY', h.integer(1n << 80n)), /bounds/);
  assert.throws(() => call('MAKE-ARRAY', i(1), w.keyword('ADJUSTABLE')), /odd/);
  assert.throws(() => call('MAKE-ARRAY', i(1), w.keyword('UNSUPPORTED'), w.t), /unknown/);
  assert.throws(() => call('MAKE-ARRAY', i(1), w.keyword('INITIAL-CONTENTS'), w.nil), /dimensions/);
  assert.throws(() => call('MAKE-ARRAY', i(1), w.keyword('INITIAL-CONTENTS'), w.nil,
    w.keyword('INITIAL-ELEMENT'), w.nil), /both/);
  assert.throws(() => call('MAKE-ARRAY', dims, w.keyword('INITIAL-CONTENTS'),
    h.scope(keep => list(h, [keep(h.string('abc')), h.string('xy')]))), /dimensions/);
});

test('push-extend grows from zero, honors a requested extension and detaches displaced storage', () => {
  const { w, h, i, call } = fixture();
  h.scope(keep => {
    const a = keep(makeArray(w, [0], 'T', { adjustable: true, fillPointer: 0 }));
    assert.equal(call('VECTOR-PUSH', i(2), a), w.nil);
    assert.equal(call('VECTOR-PUSH-EXTEND', i(2), a), i(0));
    assert.equal(call('VECTOR-PUSH-EXTEND', i(3), a, i(5)), i(1));
    assert.ok(call('ARRAY-TOTAL-SIZE', a) >= i(6));
    assert.equal(call('FILL-POINTER', a), i(2));
    assert.equal(call('VECTOR-POP', a), i(3));
    assert.equal(call('AREF', a, i(1)), i(3));
    const displaced = keep(makeArray(w, [1], 'T', { displacedTo: a, adjustable: true, fillPointer: 1 }));
    assert.equal(call('VECTOR-PUSH-EXTEND', i(5), displaced), i(1));
    assert.equal(arrayInfo(h, displaced)!.displacedTo, undefined);
    assert.equal(call('AREF', displaced, i(0)), i(2));
    assert.equal(call('AREF', a, i(1)), i(3));
    assert.equal(call('SETF:FILL-POINTER', i(0), a), i(0));
    assert.throws(() => call('VECTOR-POP', a), /empty/);
    assert.throws(() => call('SETF:FILL-POINTER', i(-1), a), /bounds/);
    const fixed = keep(makeArray(w, [1], 'BIT', { fillPointer: 1 }));
    assert.throws(() => call('VECTOR-PUSH-EXTEND', i(0), fixed), /nonadjustable/);
    const plain = keep(makeArray(w, [1], 'T'));
    assert.throws(() => call('FILL-POINTER', plain), /fill pointer/);
    assert.throws(() => call('ADJUST-ARRAY', plain, i(3), w.keyword('FILL-POINTER'), w.t), /fill pointer/);
  });
});

test('compiled array constructors and SETF expressions preserve value identity and evaluate subscripts once', () => {
  const source = new Session(), target = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    const file = source.compile(`
      (let* ((counter -1) (shared (list 7))
             (table (make-array '(2 3) :initial-element shared :adjustable t))
             (cell (make-array nil :initial-contents table)))
        (setf (aref table (incf counter) (incf counter)) 'item)
        (values counter (eq (aref cell) table) (eq (aref table 1 1) shared)
                (aref table 0 1) (array-row-major-index table 1 2)
                (eq (setf (aref cell) shared) shared) (aref cell)))`, 'storage.lisp');
    const output = printer(target.world);
    assert.deepEqual(target.load(file).map(x => output.print(x)), ['1', 'T', 'T', 'ITEM', '5', 'T', '(7)']);
  } finally { source.close(); target.close(); }
});

test('specialized views distinguish active length from capacity and initialization from subsequent writes', () => {
  const s = new Session(), out = printer(s.world);
  const run = (code: string) => s.evaluate(code).map(x => out.print(x));
  try {
    assert.deepEqual(run(`
      (let* ((base (make-array 4 :element-type 'character :initial-contents "a🌐bc"))
             (v (make-array 3 :element-type 'character :displaced-to base
                            :displaced-index-offset 1 :fill-pointer 1)))
        (values (stringp v) (simple-string-p v) (simple-string-p base)
                (length v) (char-code (char v 0)) (char v 2)
                (setf (char v 1) #\\Q) (schar base 2) (setf (schar base 0) #\\X)))`),
      ['T', 'NIL', 'T', '1', '127760', '#\\c', '#\\Q', '#\\Q', '#\\X']);
    assert.deepEqual(run(`
      (let ((v (make-array 1 :element-type '(integer 1 4) :initial-element 3))
            (general (make-array 1 :element-type '(integer -1 4) :initial-element 3)))
        (values (array-element-type v) (simple-vector-p v) (setf (aref v 0) 9)
                (handler-case (svref v 0) (type-error () :specialized))
                (handler-case (make-array 1 :element-type '(integer 1 4) :initial-element 9)
                  (type-error (e) (type-error-datum e)))
                (array-element-type general) (simple-vector-p general) (setf (svref general 0) :new)))`),
      ['(UNSIGNED-BYTE 8)', 'NIL', '9', ':SPECIALIZED', '9', 'T', 'T', ':NEW']);
    assert.deepEqual(run(`
      (let ((b (make-array '(2 2) :element-type 'bit :initial-contents '(#*10 #*01) :adjustable t)))
        (values (setf (bit b 1 0) 1) (bit b 1 0)
                (handler-case (sbit b 0 0) (type-error () :rejected))
                (handler-case (setf (aref b 0 0) 7) (type-error (e) (type-error-datum e)))))`),
      ['1', '1', ':REJECTED', '7']);
  } finally { s.close(); }
});

test('detaching a ranked view uses both displacement offsets and keeps each row intersection', () => {
  const { h, w, i, call } = fixture();
  h.scope(keep => {
    const text = keep(h.string('_-abcXYZ+'));
    const middle = keep(makeArray(w, [8], 'CHARACTER', { displacedTo: text, offset: 1 }));
    const view = keep(makeArray(w, [2, 3], 'CHARACTER', { adjustable: true, displacedTo: middle, offset: 1 }));
    const dims = keep(list(h, [i(3), i(2)]));
    const result = call('ADJUST-ARRAY', view, dims, w.keyword('INITIAL-ELEMENT'), h.character('!'));
    assert.equal(result, view);
    h.collect();
    const content = () => [0, 1, 2, 3, 4, 5].map(j => h.characterValue(rowMajorRef(h, view, j))).join('');
    assert.equal(content(), 'abXY!!');
    h.set(text, 2, h.character('q'));
    assert.equal(content(), 'abXY!!');
    assert.equal(arrayInfo(h, view)!.displacedTo, undefined);
    const contents = keep(list(h, [keep(h.string('12')), keep(h.string('34')), keep(h.string('56'))]));
    call('ADJUST-ARRAY', view, dims, w.keyword('INITIAL-CONTENTS'), contents);
    assert.equal(content(), '123456');
  });
});

test('bulk retention preserves self references and releases dropped inactive elements', () => {
  const { h, w, i, call } = fixture();
  h.scope(keep => {
    const x = keep(makeArray(w, [3], 'T', { adjustable: true, fillPointer: 0 }));
    call('SETF:AREF', x, x, i(0));
    const saved = h.cons(2n, w.nil);
    call('SETF:AREF', saved, x, i(1));
    const dropped = h.cons(4n, w.nil);
    call('SETF:AREF', dropped, x, i(2));
    call('ADJUST-ARRAY', x, i(2));
    h.collect();
    assert.equal(call('AREF', x, i(0)), x);
    assert.equal(call('AREF', x, i(1)), saved);
    assert.equal(h.alive(saved), true);
    assert.equal(h.alive(dropped), false);
    assert.equal(call('FILL-POINTER', x), i(0));
    call('ADJUST-ARRAY', x, i(2), w.keyword('FILL-POINTER'), w.t);
    assert.equal(call('VECTOR-POP', x), saved);
  });
});
