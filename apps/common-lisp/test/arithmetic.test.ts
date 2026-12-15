import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, World, Session, printer, reader } from '../src/index.ts';
import { eql } from '../src/world/equality.ts';

function fixture() {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const s = new Session(w), p = printer(w);
  const run = (text: string) => s.evaluate(text).map(x => p.print(x));
  return { h, s, w, run };
}

test('a deferred constant owns one heap value and never allocates during tracing', () => {
  // A single float object fits into three words, including its header.
  const h = new Heap({ maxWords: 3, verify: true, stress: true }), w = new World(h);
  const sym = w.symbol(w.cl('PI')), cell = sym.value;
  const version = cell.version;
  assert(cell.bound && cell.constant);
  assert.equal(h.collect().objects, 0);
  const value = cell.get();
  assert.equal(h.collect().objects, 1);
  assert.equal(cell.get(), value);
  assert.equal(h.floatValue(value), Math.PI);
  assert.equal(cell.version, version);
  assert.throws(() => cell.set(0n), /cannot set constant/);
  assert.throws(() => cell.clear(), /cannot clear constant/);
  const other = w.symbol(w.uninterned('LAZY'));
  other.value.defineConstant(() => h.float(1, 'single'));
  const keep = w.retain(other.word);
  assert.equal(h.collect().objects, 1);
  keep.release();
});

test('named constants distinguish their value from their symbol in all four spellings', () => {
  const { s, run } = fixture();
  assert.deepEqual(run("(values 'pi (type-of pi) (eq 'pi pi) (float-digits pi))"),
    ['PI', 'DOUBLE-FLOAT', 'NIL', '53']);
  assert.throws(() => run('(setq pi 3)'), /expected a variable|constant/);
  assert.throws(() => run('(let ((pi 3)) pi)'), /expected a variable|constant/);
  for (const [type, p] of [['short', 24], ['single', 24], ['long', 53], ['double', 53]] as const) {
    const f = type + '-float';
    assert.deepEqual(run(`
      (let ((hi most-positive-${f}) (lo least-positive-${f})
            (normal least-positive-normalized-${f}) (eps ${f}-epsilon)
            (neg ${f}-negative-epsilon))
        (values (typep hi '${f}) (float-digits hi)
                (float-precision lo) (float-precision normal)
                (< 0 lo normal hi)
                (= (- hi) most-negative-${f})
                (= (- normal) least-negative-normalized-${f})
                (= (- lo) least-negative-${f})
                (> (+ 1 eps) 1) (< (- 1 neg) 1)
                (= (+ 1 (scale-float 1${type[0]}0 -${p})) 1)
                (= (- 1 (scale-float 1${type[0]}0 -${p + 1})) 1)))`),
      ['T', String(p), '1', String(p), 'T', 'T', 'T', 'T', 'T', 'T', 'T', 'T']);
  }
  s.close();
});

test('decimal literals round once at destination precision and observe active reader bindings', () => {
  const { s, run, w } = fixture();
  // At 1 the first 24 bits choose the single midpoint. A 54th bit can
  // distinguish the sides of that midpoint but binary64 would lose it.
  const mid = (1n << 54n) + (1n << 30n);
  const decimal = (n: bigint) => (n * 5n ** 54n) + 'f-54';
  assert.deepEqual(run(`(values (= 1 ${decimal(mid - 1n)}) (= 1 ${decimal(mid)})
    (> ${decimal(mid + 1n)} 1) (< -${decimal(mid + 1n)} -1))`), ['T', 'T', 'T', 'T']);
  assert.deepEqual(run(`(setq *read-default-float-format* 'long-float)
    (values (type-of .1) (type-of 7e1) (type-of 1s0) (type-of 1f0)
            (type-of 1d0) (type-of 1l0) (type-of 1.) -0e5)`),
    ['DOUBLE-FLOAT', 'DOUBLE-FLOAT', 'SINGLE-FLOAT', 'SINGLE-FLOAT',
      'DOUBLE-FLOAT', 'DOUBLE-FLOAT', 'FIXNUM', '-0d0']);
  const setting = w.cl('*READ-DEFAULT-FLOAT-FORMAT*');
  let format = w.cl('SHORT-FLOAT');
  const input = reader(w, '0.5 0.5').bindings(name => name === setting ? format : w.symbol(name).value.get());;
  assert.equal(w.heap.floatFormat(input.read()!.value), 'single');
  format = w.cl('LONG-FLOAT');
  assert.equal(w.heap.floatFormat(input.read()!.value), 'double');
  input.close();
  const huge = '9'.repeat(64);
  assert.throws(() => run('1f' + huge), /overflow/);
  assert.throws(() => run('1d-' + huge), /underflow/);
  assert.deepEqual(run('-0d' + huge), ['-0d0']);
  s.close();
});

test('the shortest printed decimal recovers subnormals, normal boundaries and signed zero', () => {
  const { s, w, h } = fixture();
  const p = printer(w);
  for (const name of ['single', 'double']) {
    for (const term of ['most-positive-', 'most-negative-', 'least-positive-', 'least-negative-',
      'least-positive-normalized-', 'least-negative-normalized-']) {
      const [x] = s.evaluate(term + name + '-float');
      const r = reader(w, p.print(x));
      assert(eql(h, x, r.read()!.value), term + name);
      r.close();
    }
    for (const sign of ['', '-']) {
      const [x] = s.evaluate(sign + '0' + (name === 'single' ? 'f' : 'd') + '0');
      const r = reader(w, p.print(x));
      assert(eql(h, x, r.read()!.value));
      r.close();
    }
  }
  s.close();
});

test('arithmetic, comparison and equality have distinct rules for contagion', () => {
  const { s, run } = fixture();
  assert.deepEqual(run(`
    (values (+) (*) (+ -0f0) (* -0d0) (- -0f0)
            (- #c(1 -2)) (/ #c(1 2)) (/ #c(1 2) #c(1 -2))
            (* #c(1 2) #c(1 -2)) (1+ #c(2 3)) (1- #c(1 1))
            (+ 16777216f0 1 0d0) (expt 3/2 -3))`),
    ['0', '1', '-0f0', '-0d0', '0f0', '#C(-1 2)', '#C(1/5 -2/5)', '#C(-3/5 4/5)',
      '5', '#C(3 3)', '#C(0 1)', '16777217d0', '8/27']);
  assert.deepEqual(run(`
    (values (= 1/10 0.1d0) (< 1/10 0.1d0) (= 0 -0f0 0d0 #c(0d0 -0d0))
            (eql 0f0 -0f0) (zerop #c(0d0 -0d0)) (minusp -0f0)
            (/= 1 2 -4 1d0) (/= 1/10 0.1d0 0.1f0)
            (/= 1 #c(3 2) #c(1f0 0)) (equalp 1 #c(1f0 0))
            (min 1/10 0.1d0) (max 1/10 0.1d0)
            (typep 0.1d0 '(real (1/10) *)))`),
    ['NIL', 'T', 'T', 'NIL', 'T', 'NIL', 'NIL', 'T', 'NIL', 'T', '1/10', '0.1d0', 'T']);
  s.close();
});

test('complex parts and explicit coercions preserve signed zero and the requested format', () => {
  const { s, run } = fixture();
  assert.deepEqual(run(`
    (values (complex -2f0) (imagpart -2f0) (imagpart (complex -2f0))
            (complex -1/7 0) (complex 2/3 1/8)
            (complex 3d0 -0f0) (realpart #c(3d0 -0d0))
            (coerce 1/2 'complex) (coerce 1/2 '(complex double-float))
            (coerce #c(3/2 -1/4) '(complex float))
            (coerce -0f0 'long-float) (coerce 2 'float)
            (typep #c(2 1) '(complex integer))
            (upgraded-complex-part-type 'short-float)
            (let ((x (list 1))) (eq x (coerce x 'list))))`),
    ['#C(-2f0 0f0)', '-0f0', '0f0', '-1/7', '#C(2/3 1/8)', '#C(3d0 -0d0)', '3d0',
      '1/2', '#C(0.5d0 0d0)', '#C(1.5f0 -0.25f0)', '-0d0', '2f0', 'T', 'SINGLE-FLOAT', 'T']);
  s.close();
});

test('the original operands and operation remain visible through handlers under collection', () => {
  const { s, run } = fixture();
  for (const [expr, type, op] of [
    ['(/ #c(3 2) 1/2 #c(-0f0 0f0))', 'DIVISION-BY-ZERO', '/'],
    ['(* 2 most-positive-double-float)', 'FLOATING-POINT-OVERFLOW', '*'],
    ['(scale-float least-positive-single-float -1)', 'FLOATING-POINT-UNDERFLOW', 'SCALE-FLOAT'],
    ['(fround 5d0 0f0)', 'DIVISION-BY-ZERO', 'FROUND'],
    ['(float most-positive-double-float 1f0)', 'FLOATING-POINT-OVERFLOW', 'FLOAT'],
    ['(atanh 1)', 'DIVISION-BY-ZERO', 'ATANH'],
  ]) {
    assert.deepEqual(run(`(handler-case ${expr}
      (arithmetic-error (c)
        (values (type-of c) (arithmetic-error-operation c)
                (equal (arithmetic-error-operands c) (list ${expr.slice(expr.indexOf(' ') + 1, -1)})))))`),
    [type, op, 'T'], expr);
  }
  for (const [expr, type] of [
    ['(+ 1 :bad)', 'NUMBER'], ['(min #c(0 1))', 'REAL'], ['(cis #c(0 1))', 'REAL'],
    ['(atan 1 #c(3 2))', 'REAL'], ['(float 2 1)', 'FLOAT'], ['(float-radix 1)', 'FLOAT'],
    ['(numerator 1f0)', 'RATIONAL'], ['(scale-float 1f0 2/3)', 'INTEGER'], ["(coerce 1.1 'rational)", 'RATIONAL'],
  ]) {
    assert.deepEqual(run(`(handler-case ${expr} (type-error (c) (type-error-expected-type c)))`), [type], expr);
  }
  s.close();
});

test('a compiled file relocates named and literal values and publishes full packets in another heap', () => {
  const { s, h } = fixture();
  const file = s.compile(`
    (defun split (x) (values (conjugate (+ x #c(1/7 -1/2))) pi (sqrt -9d0)))
    (split 3/7)`);
  s.close();
  h.collect();
  const target = fixture();
  const p = printer(target.w);
  assert.deepEqual(target.s.load(file).map(x => p.print(x)), ['#C(4/7 1/2)', Math.PI + 'd0', '#C(0d0 3d0)']);
  assert.deepEqual(target.run('(integer-decode-float double-float-negative-epsilon)'),
    ['4503599627370497', '-106', '1']);
  target.s.close();
});
