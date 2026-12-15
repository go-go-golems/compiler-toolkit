import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';
import { compileForm } from '../src/world/resolve.ts';
import { kernel, lowerKernel, type Kernel } from '../src/world/kernel.ts';

const min = -(1n << 62n), max = -min - 1n;
function candidate(source: string, w = new World()) {
  const input = reader(w, source, 'kernel.lisp');
  try {
    return kernel(w, compileForm(w, input.read()!));
  } finally {
    input.close();
  }
}

function eligible(source: string, w?: World) {
  const k = candidate(source, w);
  assert(k, source);
  return k;
}

function web(k: Kernel) {
  const program = lowerKernel(k);
  return instantiateWeb(wasmBinary(program)).exports.run as (...args: bigint[]) => bigint;
}

test('integer limits include the negative endpoint, with no narrowing through host number', () => {
  for (const n of [min, max]) {
    const k = eligible('(defun literal () ' + n + ')');
    assert.equal(k.arity, 0);
    assert.equal(web(k)(), n);
  }
  for (const n of [min - 1n, max + 1n]) assert.equal(candidate('(defun big () ' + n + ')'), undefined);
  const k = eligible('(defun identity-fixnum (x) x)');
  assert.equal(k.bound, max);
  assert.equal(web(k)(-max), -max);
});

test('bound search tracks the first unsafe magnitude for both signs and each partial operation', () => {
  const square = eligible('(defun square (x) (* x x))');
  const b = square.bound;
  assert.equal(b, (1n << 31n) - 1n);
  assert(b * b <= max && (b + 1n) * (b + 1n) > max);
  const run = web(square);
  for (const v of [-b, 0n, b]) assert.equal(run(v), v * v);
  const cases: [string, bigint | undefined][] = [
    ['(- x x)', max / 2n], // interval subtraction forgets correlation
    ['(* -3 x 0)', max / 3n],
    ['(+ x ' + max + ' -1)', 0n],
    ['(+ ' + max + ' 1 -1)', undefined],
    ['(- ' + min + ')', undefined],
    ['(* ' + min + ' -1 0)', undefined],
    ['(let ((unused (1+ ' + max + '))) x)', undefined],
    ['(- x)', max], ['(1+ x)', max - 1n], ['(1- x)', max],
    ['(- (* x x) x)', b],
  ];
  const w = new World();
  for (const [body, expected] of cases) {
    assert.equal(candidate('(defun f (x) ' + body + ')', w)?.bound, expected, body);
  }
});

test('asymmetric products use all four endpoints and lower exact variadic arithmetic', () => {
  const k = eligible('(defun product (x y) (* (+ x 7) (- y 11) -2))');
  const run = web(k);
  const b = k.bound;
  let beyond = false;
  for (const signX of [-1n, 1n]) for (const signY of [-1n, 1n]) {
    const f = (bound: bigint) => (signX * bound + 7n) * (signY * bound - 11n) * -2n;
    assert.equal(run(b * signX, b * signY), f(b));
    assert(f(b) >= min && f(b) <= max);
    beyond ||= f(b + 1n) < min || f(b + 1n) > max;
  }
  assert(beyond);
});

test('parallel and sequential lexical slots respect shadowing without re-resolving names', () => {
  const world = new World();
  for (const [op, expected] of [['let', 13n], ['let*', 6n]] as const) {
    const k = eligible('(defun f (x) (' + op + ' ((x 3) (y x)) (+ x y)))', world);
    assert.equal(web(k)(10n), expected);
  }
  // 62 doublings exceed the positive fixnum bound even for input 1.
  // Textual expansion would produce 2^62 occurrences of the original x.
  const defs: string[] = [];
  for (let i = 1; i <= 62; i++) defs.push('(x' + i + ' (+ x' + (i - 1) + ' x' + (i - 1) + '))');
  const k = eligible('(defun chain (x0) (let* (' + defs.join(' ') + ') x62))');
  assert.equal(k.bound, 0n);
  assert.equal(k.operations.length, defs.length);
  assert.equal(web(k)(0n), 0n);
});

test('all referenced intrinsic names remain dependencies even when the operation is an identity', () => {
  const w = new World();
  const k = eligible('(defun f (x) (- (1+ (* x)) (1- (+ x)) (+) (*) (- x)))', w);
  assert.equal(k.arity, 1);
  assert.equal(k.id, 1);
  assert.deepEqual(new Set(k.dependencies), new Set(['+', '-', '*', '1+', '1-'].map(s => w.cl(s))));
  assert.equal(k.dependencies.length, 5);
  // (x + 1) - (x - 1) - 0 - 1 - (-x)
  assert.equal(web(k)(27n), 28n);
  for (const name of ['+', '*']) {
    const identity = eligible('(defun f (x) (' + name + ' x))', w);
    assert.deepEqual(identity.dependencies, [w.cl(name)]);
    assert.equal(web(identity)(max), max);
  }
});

test('non-kernel definitions and lookalike operators are declined before lowering', () => {
  const w = new World();
  w.makePackage('PRIVATE');
  const cases = [
    '(+ 2 3)', '(lambda (x) (* x x))', '(let ((x 4)) (defun f () x))',
    '(defun f (&optional x) x)', '(defun f (&rest args) 1)', '(defun f (&key) 1)',
    '(defun f (x &aux (a 2)) (+ x a))', '(defun f (x) (declare (special x)) 1)',
    '(defun f (x) (let ((v x)) (declare (special v)) x))',
    '(defun f (x) (setq x 1))', '(defun f (x) (return-from f x))',
    '(defun f (x) (values x x))', '(defun f (x) (let ((y (print x))) x))',
    '(defun f (x) (private::+ x x))', '(defun f (x) (/ x 3))', '(defun f (x) (* x global))',
    '(defun f (x) (lambda () x))', '(defun f (x) (flet ((g () 2)) (g)))',
    '(defun f () (-))', '(defun f () (1+))', '(defun f () (1- 4 5))',
    '(defun f () 1/2)', '(defun f () #\\A)', '(defun f () "x")',
  ];
  for (const source of cases) assert.equal(candidate(source, w), undefined, source);
});

test('Mid plans applied to fresh programs preserve simple, repeated and shared products', t => {
  for (const [name, body, expected] of [
    ['simple', '(* x x)', 49n],
    ['repeated', '(+ (* x x) (* x x))', 98n],
    ['shared', '(let ((u (* x x))) (+ u u))', 98n],
  ] as const) {
    const k = eligible('(defun f (x) ' + body + ')');
    for (const plan of [mid.baseline, mid.standard]) {
      const changes: string[] = [];
      const p = lowerKernel(k);
      plan.derive('inspect').observe(e => { if (e.changed) changes.push(e.slot); }).run(p.ir);
      p.ir.apply(verifyMid);
      const ops = p.ir.fns[0].values().map(x => x.kind);
      const run = instantiateWeb(wasmBinary(p)).exports.run as (x: bigint) => bigint;
      assert.equal(run(7n), expected);
      t.diagnostic(JSON.stringify({ name, plan: plan === mid.baseline ? 'baseline' : 'standard',
        slots: k.operations.length, ops, changes }));
    }
  }
});
