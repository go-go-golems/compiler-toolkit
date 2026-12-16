import assert from 'node:assert/strict';
import test from 'node:test';
import { makeArray } from '../src/world/arrays.ts';
import { equal, equivalent } from '../src/world/equality.ts';
import { hashCode } from '../src/world/hashing.ts';
import { tableStats } from '../src/world/hash-tables.ts';
import { Heap, type Word } from '../src/world/heap.ts';
import { list } from '../src/world/list.ts';
import { Machine } from '../src/world/machine.ts';
import { standardNames } from '../src/world/names.ts';
import { printer } from '../src/world/printer.ts';
import { Session } from '../src/world/session.ts';
import type { TableTest } from '../src/world/table-storage.ts';
import { World } from '../src/world/world.ts';

function fixture(stress = false) {
  const h = new Heap({ stress, verify: stress }), w = new World(h), machine = new Machine(w);
  const call = (name: string, ...args: Word[]) => machine.call(w.cl(name), args);
  const set = w.setter(w.cl('GETHASH'));
  const put = (table: Word, key: Word, value: Word) => machine.call(set, [value, key, table])[0];
  const get = (table: Word, key: Word) => call('GETHASH', key, table);
  const table = (name: TableTest, ...opts: Word[]) =>
    call('MAKE-HASH-TABLE', w.keyword('TEST'), w.cl(name), ...opts)[0];
  const i = (x: number) => h.integer(BigInt(x));
  return { h, w, machine, call, put, get, table, i };
}

test('four tests distinguish identity, numeric type, exact projection and case folding', () => {
  const { h, w, table, put, get, i } = fixture(true);
  h.scope(keep => {
    const entries = [
      [keep(h.integer(1n << 130n)), keep(h.integer(1n << 130n)), 'EQL'],
      [keep(h.ratio(-3n, 7n)), keep(h.ratio(6n, -14n)), 'EQL'],
      [keep(h.float(-0, 'double')), keep(h.float(0, 'double')), 'EQUALP'],
      [keep(h.float(2, 'single')), keep(h.float(2, 'double')), 'EQUALP'],
      [keep(h.string('Hello')), keep(h.string('Hello')), 'EQUAL'],
      [keep(h.string('aBc')), keep(h.string('ABC')), 'EQUALP'],
      [keep(h.bits('110')), keep(h.bits('110')), 'EQUAL'],
      [keep(h.cons(i(1), w.nil)), keep(h.cons(i(1), w.nil)), 'EQUAL'],
      [keep(h.complex(keep(h.float(2, 'double')), h.float(-0, 'double'))), i(2), 'EQUALP'],
      [keep(h.float(0.1, 'double')), keep(h.ratio(1n, 10n)), 'NEVER'],
      [w.cl('EQ'), w.cl('EQ'), 'EQ'],
      [keep(w.uninterned('X')), keep(w.uninterned('X')), 'NEVER'],
    ] as const;
    const tests = ['EQ', 'EQL', 'EQUAL', 'EQUALP', 'NEVER'];
    for (const test of ['EQ', 'EQL', 'EQUAL', 'EQUALP'] as const) {
      for (const [a, b, first] of entries) {
        const t = keep(table(test)), matches = tests.indexOf(first) <= tests.indexOf(test);
        put(t, a, w.t);
        assert.deepEqual(get(t, b), matches ? [w.t, w.t] : [w.nil, w.nil], test + ' / ' + first);
        if (matches) assert.equal(hashCode(w, test, a), hashCode(w, test, b));
      }
    }
  });
});

test('logical array hashes observe active vector elements, full ranks and equalp specialization rules', () => {
  const { h, w, i, table, put, get } = fixture(true);
  h.scope(keep => {
    const bits = keep(h.bits('01100'));
    const active = keep(makeArray(w, [4], 'BIT', { displacedTo: bits, offset: 1, fillPointer: 2 }));
    const simple = keep(h.bits('11'));
    const general = keep(h.allocate('vector', [i(1), i(1)]));
    const chars = keep(h.allocate('vector', [h.character('A'), h.character('b')]));
    const text = keep(h.string('aB'));
    const t = keep(table('EQUALP'));
    put(t, active, i(5));
    assert.deepEqual(get(t, general), [i(5), w.t]);
    assert.equal(equal(w, 'EQUAL', active, simple), true);
    assert.equal(hashCode(w, 'SXHASH', active), hashCode(w, 'SXHASH', simple));
    assert.equal(equal(w, 'EQUAL', active, general), false);
    put(t, chars, i(7));
    assert.deepEqual(get(t, text), [i(7), w.t]);
    const matrix = keep(makeArray(w, [1, 2], 'T', { initialElement: i(1) }));
    const transposed = keep(makeArray(w, [2, 1], 'T', { initialElement: i(1) }));
    put(t, matrix, i(8));
    assert.deepEqual(get(t, transposed), [w.nil, w.nil]);
    assert.deepEqual(get(t, general), [i(5), w.t]);
    const matrix2 = keep(makeArray(w, [1, 2], 'BIT', { initialElement: i(1) }));
    assert.deepEqual(get(t, matrix2), [i(8), w.t]);
  });
});

test('empty NIL vectors have string equality and hash even with an inactive tail', () => {
  const { h, w, table, put, get } = fixture(true);
  h.scope(keep => {
    const text = keep(h.string('')), bits = keep(h.bits('')), t = keep(table('EQUAL'));
    put(t, text, w.t);
    for (const empty of [keep(makeArray(w, [0], 'NIL')), keep(makeArray(w, [1], 'NIL', { fillPointer: 0 }))]) {
      assert.equal(equal(w, 'EQUAL', empty, text), true);
      assert.equal(equal(w, 'EQUAL', empty, bits), false);
      assert.equal(equal(w, 'EQUALP', empty, bits), true);
      assert.deepEqual(get(t, empty), [w.t, w.t]);
      assert.equal(hashCode(w, 'SXHASH', empty), hashCode(w, 'SXHASH', text));
      assert.equal(hashCode(w, 'EQUALP', empty), hashCode(w, 'EQUALP', bits));
    }
    const inaccessible = keep(makeArray(w, [1], 'NIL'));
    assert.throws(() => hashCode(w, 'SXHASH', inaccessible), /no accessible elements/);
    assert.throws(() => equal(w, 'EQUAL', inaccessible, h.string('x')), /no accessible elements/);
  });
});

test('rehash, current-entry removal, clearing and loss of the owner release exactly the expected edges', () => {
  const { h, w, table, put, get, i, call } = fixture(true);
  const t = table('EQL', w.keyword('SIZE'), i(1), w.keyword('REHASH-SIZE'), i(1));
  const release = h.roots(() => [t]);
  const key = h.string('only root through a key'), value = h.scope(keep => {
    keep(key);
    return h.cons(w.nil, t);
  });
  put(t, key, value);
  for (const symbol of ['KEY', 'VALUE', 'COUNT', 'LIST']) put(t, w.keyword(symbol), w.nil);
  h.collect();
  assert.ok(h.alive(key) && h.alive(value));
  assert.deepEqual(get(t, key), [value, w.t]);
  put(t, key, w.nil);
  h.collect();
  assert.equal(h.alive(value), false);
  assert.deepEqual(get(t, key), [w.nil, w.t]);
  assert.deepEqual(call('REMHASH', key, t), [w.t]);
  assert.deepEqual(call('REMHASH', key, t), [w.nil]);
  h.collect();
  assert.equal(h.alive(key), false);
  const item = h.string('temporary');
  put(t, w.nil, item);
  assert.deepEqual(call('CLRHASH', t), [t]);
  h.collect();
  assert.equal(h.alive(item), false);
  assert.equal(tableStats(w, t).count, 0);
  put(t, t, t);
  assert.deepEqual(get(t, t), [t, w.t]);
  release();
  h.collect();
  assert.equal(h.alive(t), false);
});

test('shared dags and deep lists hash without recursion, and equal cycles of different periods agree', () => {
  const { h, w, table, i, get, put, call } = fixture();
  const heads = [w.nil, w.nil], roots: Word[] = [];
  h.roots(() => heads);
  h.roots(() => roots);
  // A 64-level binary DAG unfolds to more nodes than a 64-bit counter can index.
  for (let k = 0; k < 64; k++) heads[0] = h.cons(heads[0], heads[0]);
  const shared = heads[0];
  const unfolded = h.cons(h.get(shared, 0), h.get(shared, 1));
  assert.equal(hashCode(w, 'SXHASH', shared), hashCode(w, 'SXHASH', unfolded));
  for (let k = 0; k < 1 << 16; k++) {
    heads[0] = h.cons(i(k), heads[0]);
    heads[1] = h.cons(i(k), heads[1]);
  }
  assert.equal(equal(w, 'EQUAL', heads[0], heads[1]), false);
  assert.ok(hashCode(w, 'SXHASH', heads[0]) >= 0n);
  const cycle = (n: number, period: number) => {
    let last = h.cons(i(n), w.nil);
    roots.push(last);
    const root = last;
    for (let j = 1; j < period; j++) {
      const next = h.cons(i(n), w.nil);
      h.set(last, 1, next);
      last = next;
    }
    h.set(last, 1, root);
    return root;
  };
  const keys = [1, 2, 3, 4].map(x => cycle(x, 1));
  const t = table('EQUAL', w.keyword('SIZE'), i(keys.length));
  roots.push(t);
  keys.forEach((x, n) => put(t, x, i(n)));
  assert.equal(tableStats(w, t).longest, keys.length);
  for (const [n, x] of keys.entries()) {
    const alternate = cycle(n + 1, 2);
    assert.equal(hashCode(w, 'SXHASH', x), hashCode(w, 'SXHASH', alternate));
    assert.deepEqual(get(t, alternate), [i(n), w.t]);
  }
  // Remove middle, head and tail of a single collision chain.
  for (const k of [1, 3, 0]) assert.deepEqual(call('REMHASH', keys[k], t), [w.t]);
  assert.deepEqual(get(t, keys[2]), [i(2), w.t]);
});

test('EQUALP table searches roll back failed cyclic candidate pairs and compare values by content', () => {
  const { h, w, table, i, put, get } = fixture(true);
  h.scope(keep => {
    const a = keep(table('EQUALP')), b = keep(table('EQUALP'));
    const x = keep(h.cons(i(1), w.nil)), y = keep(h.cons(i(2), w.nil));
    const key = (shared: Word, n: number) => {
      const k = keep(h.allocate('vector', [shared, w.nil, i(n)]));
      h.set(k, 1, k);
      return k;
    };
    // All keys have a structural cycle. When (x,1) is checked against (y,2)
    // and then (y,1), a stale tentative (x,y) pair would admit the second.
    const z = key(y, 2), bad = key(y, 1), good = key(x, 1);
    put(a, z, a); put(a, good, a);
    put(b, bad, b); put(b, z, b);
    assert.equal(equal(w, 'EQUALP', a, b), false);
    const c = keep(table('EQUALP'));
    put(c, key(keep(h.cons(i(1), w.nil)), 1), c);
    put(c, key(y, 2), c);
    assert.equal(equal(w, 'EQUALP', a, c), true);
    const owner = keep(table('EQUALP'));
    put(owner, a, i(9));
    assert.deepEqual(get(owner, c), [i(9), w.t]);
    assert.deepEqual(get(owner, b), [w.nil, w.nil]);
    assert.equal(equal(w, 'EQUALP', a, h.allocate('record', [w.cl('CONDITION')])), false);
    const eq = keep(table('EQ')), eql = keep(table('EQL'));
    assert.equal(equal(w, 'EQUALP', eq, eql), false);
  });
});

test('SXHASH is stable across worlds, differing allocations, sharing and changes invisible to EQUAL', () => {
  function hashes(extra: boolean) {
    const { h, w, call } = fixture(true);
    return h.scope(keep => {
      if (extra) keep(h.string('unrelated'));
      const symbol = keep(w.uninterned('same name'));
      const left = keep(h.cons(symbol, keep(h.string('abc'))));
      const right = extra ? keep(h.cons(symbol, keep(h.string('abc')))) : left;
      const tree = keep(list(h, [left, right, keep(h.bits('10010')), keep(h.integer(1n << 130n)),
        keep(h.ratio(1n, 3n)), keep(h.float(-0, 'double')), keep(h.complex(2n, 4n))]));
      const general = keep(h.allocate('vector', [w.nil]));
      const old = call('SXHASH', general)[0];
      h.set(general, 0, w.t);
      assert.equal(call('SXHASH', general)[0], old);
      const hash = call('SXHASH', tree)[0];
      assert.equal(h.kind(hash), 'fixnum');
      assert.ok(hash >= 0n);
      h.collect();
      assert.equal(call('SXHASH', tree)[0], hash);
      return [hash, call('SXHASH', symbol)[0]];
    });
  }
  assert.deepEqual(hashes(true), hashes(false));
  const source = new Session(), target = new Session();
  try {
    const file = source.compile(`(sxhash '(abc 1/3 #:foo (1 . 2) "hi" #*01))`, 'hash.lisp');
    target.evaluate(`(list 'extra 'symbols 'before 'loading)`);
    assert.deepEqual(target.load(file), source.load(file));
  } finally { source.close(); target.close(); }
});

test('standard names and structured keys measure bucket distribution and survive each growth mode', t => {
  const { h, w, table, i, put, get, call } = fixture();
  const names = standardNames.map(name => w.cl(name));
  const entries = [w.nil], keys: Word[] = [];
  h.roots(() => entries);
  h.roots(() => keys);
  for (const [family, initial, additive] of [
    ['symbol', 0, false], ['symbol', names.length, false],
    ['pair', names.length, false], ['pair', 0, true],
  ] as const) {
    const t0 = table('EQUAL', w.keyword('SIZE'), i(initial), w.keyword('REHASH-SIZE'),
      additive ? i(standardNames.length) : h.float(2, 'single'));
    entries[0] = t0;
    keys.length = 0;
    for (const name of names) keys.push(family === 'symbol' ? name : h.cons(name, w.t));
    let size = tableStats(w, t0).size, changes = 0;
    for (const [j, key] of keys.entries()) {
      put(t0, key, i(j));
      const next = Number(h.integerValue(call('HASH-TABLE-SIZE', t0)[0]));
      if (size !== next) changes++;
      size = next;
    }
    const stats = tableStats(w, t0);
    assert.equal(stats.count, keys.length);
    for (const [j, key] of keys.entries()) {
      const other = family === 'symbol' ? key : h.cons(h.get(key, 0), w.t);
      assert.equal(equivalent(w, 'EQUAL', key, other), true);
      assert.deepEqual(get(t0, other), [i(j), w.t]);
      put(t0, key, i(-j));
      assert.deepEqual(get(t0, key), [i(-j), w.t]);
      assert.deepEqual(call('REMHASH', key, t0), [w.t]);
      assert.deepEqual(get(t0, key), [w.nil, w.nil]);
    }
    t.diagnostic(JSON.stringify({ family, initial, additive, changes, ...stats }));
    assert.equal(tableStats(w, t0).count, 0);
  }
});

test('zero and fractional thresholds are hints, additive and multiplicative growth preserve settings', () => {
  const { h, w, i, call, put, table } = fixture(true);
  h.scope(keep => {
    const tiny = keep(h.ratio(1n, 1n << 128n)), half = keep(h.ratio(1n, 2n));
    const factor = keep(h.float(1.5, 'double'));
    for (const threshold of [0n, tiny, half, i(1)]) for (const rehash of [i(2), factor]) {
      const x = keep(table('EQL', w.keyword('REHASH-THRESHOLD'), threshold, w.keyword('REHASH-SIZE'), rehash));
      // Repeating a single key with an effective threshold of zero must
      // not force unbounded growth, even if the table empties each time.
      put(x, w.t, w.nil);
      const afterFirst = call('HASH-TABLE-SIZE', x)[0];
      call('REMHASH', w.t, x);
      put(x, w.t, w.nil);
      assert.equal(call('HASH-TABLE-SIZE', x)[0], afterFirst);
      call('REMHASH', w.t, x);
      // Unconditional multiplicative growth across the word width would
      // overflow the bucket limit for a factor as small as 1.5.
      for (let k = 0; k < 64; k++) put(x, i(k), i(k));
      assert.equal(call('HASH-TABLE-REHASH-THRESHOLD', x)[0], threshold);
      assert.equal(call('HASH-TABLE-REHASH-SIZE', x)[0], rehash);
      assert.equal(tableStats(w, x).count, 64);
    }
    assert.throws(() => call('MAKE-HASH-TABLE', w.keyword('TEST'), w.cl('CAR')), /hash-table test/);
    assert.throws(() => call('MAKE-HASH-TABLE', w.keyword('SIZE'), i(-1)), /size/);
    assert.throws(() => call('MAKE-HASH-TABLE', w.keyword('REHASH-SIZE'), h.float(1, 'double')), /rehash/);
    assert.throws(() => call('MAKE-HASH-TABLE', w.keyword('REHASH-THRESHOLD'), i(2)), /threshold/);
    assert.throws(() => call('MAKE-HASH-TABLE', w.keyword('SIZE')), /odd/);
    assert.throws(() => call('GETHASH', i(0), w.nil), /expected a hash table/);
  });
});

test('a compiled iterator evaluates the source once, visits NIL, supports removal and returns a single final NIL', () => {
  const source = new Session(), target = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    const file = source.compile(`
      (let ((table (make-hash-table :test #'equalp)) (calls 0) (sum 0))
        (setf (gethash nil table) 7 (gethash t table) 8)
        (with-hash-table-iterator (step (progn (incf calls) table))
          (dotimes (i 2)
            (multiple-value-bind (present key value) (step)
              (when present (incf sum value) (remhash key table))))
          (values sum calls (hash-table-count table) (multiple-value-list (step)))))`, 'iterator.lisp');
    const out = printer(target.world);
    assert.deepEqual(target.load(file).map(x => out.print(x)), ['15', '1', '0', '(NIL)']);
    const run = (s: string) => target.evaluate(s).map(x => out.print(x));
    assert.deepEqual(run(`(let ((h (make-hash-table)) (sum 0))
      (dotimes (k 8) (setf (gethash k h) (list k)))
      (maphash (lambda (k v) (remhash k h) (incf sum (car (copy-list v)))) h)
      (values sum (hash-table-count h)))`), ['28', '0']);
    assert.deepEqual(run(`(let ((h (make-hash-table)))
      (setf (gethash nil h) 5)
      (block done (maphash (lambda (k v) (return-from done (values k v))) h) :missed))`), ['NIL', '5']);
  } finally { source.close(); target.close(); }
});

test('generated update, remove and lookup traces agree with a linear association list', () => {
  const { h, w, table, put, i, call } = fixture();
  h.scope(keep => {
    const keys = [
      w.nil, w.t, keep(w.uninterned('T')), keep(w.uninterned('T')),
      i(0), keep(h.float(0, 'single')), keep(h.float(-0, 'single')), keep(h.float(0, 'double')),
      keep(h.ratio(1n, 2n)), keep(h.ratio(2n, 4n)), keep(h.float(0.5, 'double')),
      keep(h.string('abc')), keep(h.string('abc')), keep(h.string('Abc')),
      keep(h.bits('0')), keep(h.allocate('vector', [i(0)])),
      keep(h.cons(i(1), w.nil)), keep(h.cons(i(1), w.nil)), keep(h.cons(keep(h.float(1, 'single')), w.nil)),
    ];
    for (const test of ['EQ', 'EQL', 'EQUAL', 'EQUALP'] as const) {
      const t = keep(table(test));
      const alist: [Word, Word][] = [];
      const position = (key: Word) => alist.findIndex(([x]) => equivalent(w, test, x, key));
      function write(key: Word, value: Word) {
        const index = position(key);
        if (index < 0) alist.push([key, value]);
        else alist[index][1] = value;
        assert.equal(put(t, key, value), value);
      }
      function read(key: Word) {
        const entry = alist[position(key)];
        assert.deepEqual(call('GETHASH', key, t, w.t), entry ? [entry[1], w.t] : [w.t, w.nil]);
      }
      // Every ordered key pair participates in an overwrite, removal
      // and possible reinsertion.
      for (const x of keys) {
        write(x, x);
        for (const y of keys) {
          write(x, y);
          read(y);
          const j = position(y);
          assert.deepEqual(call('REMHASH', y, t), [j < 0 ? w.nil : w.t]);
          if (j >= 0) alist.splice(j, 1);
          read(x);
          write(y, w.nil);
          assert.deepEqual(call('HASH-TABLE-COUNT', t), [i(alist.length)]);
        }
        h.collect();
        for (const y of keys) read(y);
      }
      assert.deepEqual(call('CLRHASH', t), [t]);
      alist.length = 0;
      for (const y of keys) read(y);
    }
  });
});

test('tables used as keys use their own test, including deeply nested structural probes', () => {
  const { h, w, table, put, i } = fixture();
  const heads = [i(1), h.float(1, 'single'), i(2)];
  h.roots(() => heads);
  for (const name of standardNames) {
    for (const j of heads.keys()) {
      const owner = table('EQUALP');
      put(owner, heads[j], w.cl(name));
      heads[j] = owner;
    }
  }
  assert.equal(equal(w, 'EQUALP', heads[0], heads[1]), true);
  assert.equal(equal(w, 'EQUALP', heads[0], heads[2]), false);
  h.scope(keep => {
    for (const test of ['EQ', 'EQL', 'EQUAL', 'EQUALP'] as const) {
      const a = keep(table(test)), b = keep(table(test));
      put(a, h.string('same'), i(2));
      put(b, keep(h.string('same')), h.float(2, 'double'));
      assert.equal(equal(w, 'EQUALP', a, b), test === 'EQUAL' || test === 'EQUALP');
    }
  });
});

test('invalid growth and threshold conditions describe their exact domains', () => {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    const output = printer(s.world);
    for (const [option, invalid, valid] of [
      ['rehash-size', ['0', '1d0', '3/2', 'nil'], ['1', '1.5d0']],
      ['rehash-threshold', ['-1/3', '2', 'nil'], ['0', '1/2', '1d0']],
    ] as const) {
      for (const x of invalid) {
        const form = `(handler-case (make-hash-table :${option} ${x})
          (type-error (e)
            (let ((spec (type-error-expected-type e)))
              (values (typep (type-error-datum e) spec) ${valid.map(v => '(typep ' + v + ' spec)').join(' ')}))))`;
        assert.deepEqual(s.evaluate(form).map(x => output.print(x)), ['NIL', ...valid.map(() => 'T')], form);
      }
    }
  } finally { s.close(); }
});
