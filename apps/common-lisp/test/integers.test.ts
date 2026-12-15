import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, Session, World } from '../src/index.ts';
import { primitives } from '../src/world/primitives.ts';

function fixture() {
  const w = new World(new Heap({ stress: true, verify: true }));
  const s = new Session(w), p = printer(w);
  return { w, s, run: (source: string) => s.evaluate(source).map(x => p.print(x)) };
}

test('BOOLE and LOG names agree on every truth table entry and on signed extensions', () => {
  const w = new World(), h = w.heap, functions = primitives(w);
  const call = (op: string, ...xs: bigint[]) => h.integerValue(functions.get(op)!(xs.map(x => h.integer(x)))[0]);
  const expected = {
    CLR: '0000', SET: '1111', '1': '0011', '2': '0101', C1: '1100', C2: '1010',
    AND: '0001', IOR: '0111', EQV: '1001', XOR: '0110', ANDC1: '0100', ANDC2: '0010',
    NAND: '1110', NOR: '1000', ORC1: '1101', ORC2: '1011',
  };
  const codes = new Set<bigint>();
  for (const [name, bits] of Object.entries(expected)) {
    const op = h.integerValue(w.symbol(w.cl('BOOLE-' + name)).value.get());
    codes.add(op);
    for (const a of [0n, -1n]) for (const b of [0n, -1n]) {
      const wanted = -BigInt(bits[Number(-2n * a - b)]);
      assert.equal(call('BOOLE', op, a, b), wanted, name);
      if (functions.has('LOG' + name)) assert.equal(call('LOG' + name, a, b), wanted, name);
    }
  }
  assert.equal(codes.size, Object.keys(expected).length);
  assert.equal(call('LOGEQV'), -1n);
  assert.equal(call('LOGEQV', -11n, 16n, 3n), -11n ^ 16n ^ 3n);
});

test('integer square root brackets exact squares across immediate and limb boundaries', () => {
  const { s, w } = fixture();
  const power = [0n, 1n, 31n, 62n, 63n, 64n, 127n, 128n, 255n, 1024n];
  for (const shift of power) {
    const root = (1n << shift) + (shift >> 1n);
    for (const n of [root * root - 1n, root * root, root * root + 1n, (root + 1n) ** 2n - 1n]) {
      const v = w.heap.integerValue(s.evaluate('(isqrt ' + n + ')')[0]);
      assert(v * v <= n && (v + 1n) ** 2n > n);
    }
  }
  assert.deepEqual(s.evaluate('(handler-case (isqrt -1) (type-error (c) (type-error-datum c)))'), [-2n]);
  s.close();
});

test('integer length, sign extension and zero-width bytes need no position-sized mask', () => {
  const { s, run } = fixture();
  assert.deepEqual(run(`
    (values (integer-length -1) (integer-length 0) (integer-length -2)
            (integer-length (ash -1 129)) (integer-length (ash 1 129))
            (logcount (ash -1 129)) (logcount -1) (logcount -2)
            (logtest (ash 1 130) (lognot (ash 1 129))))`),
    ['0', '0', '1', '129', '130', '129', '0', '1', 'T']);
  assert.deepEqual(run(`
    (let* ((high (ash 1 128)) (spec (byte 0 high)))
      (values (logbitp high -3) (logbitp high 9)
              (ldb (byte 3 high) -2) (ldb-test (byte high 129) -1)
              (ldb (byte high 0) 17) (ldb-test spec -1)
              (dpb 88 spec 19) (deposit-field -1 spec 19)))`),
    ['T', 'NIL', '7', 'T', '17', 'NIL', '19', '19']);
  s.close();
});

test('byte operations cover sign changes, position boundaries and single evaluation through SETF', () => {
  const { s, run } = fixture();
  for (const pos of [0n, 1n, 61n, 63n, 64n, 127n]) {
    const mask = 15n << pos;
    const original = -301n;
    const next = (original & ~mask) | 5n << pos;
    assert.deepEqual(run(`
      (let* ((a ${original}) (n 0) (b (byte 4 ${pos})))
        (values (setf (ldb (progn (incf n) b) a) 21) a n
                (mask-field b a) (deposit-field ${5n << pos} b ${original})
                (byte-size b) (byte-position b)))`),
      ['21', String(next), '1', String(5n << pos), String(next), '4', String(pos)]);
  }
  s.close();
});

test('integer parsing returns a scalar index and stops at the first unaccepted character', () => {
  const { run, s } = fixture();
  const big = (1n << 103n) + 7187n;
  assert.deepEqual(run('(parse-integer "🐙  -ff  !" :start 1 :end 8 :radix 16)'), ['-255', '8']);
  assert.deepEqual(run('(parse-integer "  -x" :junk-allowed t)'), ['NIL', '3']);
  assert.deepEqual(run('(parse-integer "+" :junk-allowed t)'), ['NIL', '1']);
  assert.deepEqual(run('(parse-integer "   " :junk-allowed t)'), ['NIL', '3']);
  assert.deepEqual(run('(parse-integer "  22  " :junk-allowed t)'), ['22', '4']);
  assert.deepEqual(run('(parse-integer "  22  ")'), ['22', '6']);
  assert.deepEqual(run('(parse-integer "AbC" :radix 16 :radix 10 :end nil)'), ['2748', '3']);
  for (let radix = 2; radix <= 36; radix++) {
    const digits = big.toString(radix);
    assert.deepEqual(run(`(parse-integer "+${digits}." :radix ${radix} :junk-allowed t)`),
      [String(big), String(digits.length + 1)]);
  }
  for (const bad of ['', '-', '3.', '#xA', '4x']) {
    assert.deepEqual(run(`(handler-case (parse-integer "${bad}") (parse-error () :bad))`), [':BAD']);
  }
  s.close();
});
