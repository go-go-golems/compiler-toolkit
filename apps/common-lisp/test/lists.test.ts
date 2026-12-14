import assert from 'node:assert/strict';
import test from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileSource } from '../src/index.ts';
import type { Value } from '../src/index.ts';

const pair = (car: Value, cdr: Value = 'NIL') => ({ car, cdr });
const cases: [string, Value[]][] = [
  // The four-level selectors visit the leaves of this binary tree from
  // left to right. Every path has a distinct result, including dotted tails.
  [`(let ((x '((((0 . 1) . (2 . 3)) . ((4 . 5) . (6 . 7))) .
                 (((8 . 9) . (10 . 11)) . ((12 . 13) . (14 . 15))))))
      (values (caaaar x) (cdaaar x) (cadaar x) (cddaar x)
              (caadar x) (cdadar x) (caddar x) (cdddar x)
              (caaadr x) (cdaadr x) (cadadr x) (cddadr x)
              (caaddr x) (cdaddr x) (cadddr x) (cddddr x)))`,
   Array.from({ length: 16 }, (_, i) => BigInt(i))],
  [`(let ((x '(1 2 3 4 5 6 7 8 9 10)))
      (values (first x) (second x) (third x) (fourth x) (fifth x)
              (sixth x) (seventh x) (eighth x) (ninth x) (tenth x)))`,
   [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n]],
  [`(defparameter *base* 44)
    (defun delta (x) (1- (- *base* x)))
    (let ((x (delta 1))) (values x (integerp x) (numberp x)))`, [42n, 'T', 'T']],
  ["'(a (b . c) . d)", [pair('A', pair(pair('B', 'C'), 'D'))]],
  ["(list* 'a '(b . c) 'd)", [pair('A', pair(pair('B', 'C'), 'D'))]],
  ["(list (values) (values :first :second) (list))", [pair('NIL', pair(':FIRST', pair('NIL')))]],
  ["(let ((x 0)) (list x (incf x) (incf x)))", [pair(0n, pair(1n, pair(2n)))]],
  ["(values (car nil) (cdr nil) (cadr '(x)) (cadar '((x y))))", ['NIL', 'NIL', 'NIL', 'Y']],
  ["(values (first '(a)) (rest '(a . b)) (tenth '(0 1 2 3 4 5 6 7 8 9)))", ['A', 'B', 9n]],
  ["(values (atom 0) (atom nil) (atom '(a)) (consp '(a . b)) (listp nil) (listp 'a))",
    ['T', 'T', 'NIL', 'T', 'T', 'NIL']],
  ["(values (symbolp :ok) (symbolp '(1)) (integerp -1) (numberp 'foo))", ['T', 'NIL', 'T', 'NIL']],
  ["(values (equal '(a b) '(a b)) (equal '(a . 2) '(a 2)) (equal '(a) 'b))", ['T', 'NIL', 'NIL']],
  ["(defun lit () '(a b)) (values (eq (lit) (lit)) (eq (list 1) (list 1)))", ['T', 'NIL']],
  ["(defparameter *x* '(a . b)) (values (car *x*) (cdr *x*))", ['A', 'B']],
  ["(let ((x '(a b))) (values (equal (copy-list x) x) (eq (copy-list x) x)))", ['T', 'NIL']],
  ["(values (length '(1 2 3)) (reverse '(3 2 1)) (append '(a) '(b) 'c))",
    [3n, pair(1n, pair(2n, pair(3n))), pair('A', pair('B', 'C'))]],
  ["(catch :a (list 1 (throw :a (cons -9 :yes)) 3))", [pair(-9n, ':YES')]],
  ["(copy-list '(1 . 2))", [pair(1n, 2n)]],
  ["(let ((xs '(2))) (push 1 xs) (values (pop xs) xs (pop xs) (pop xs)))", [1n, pair(2n), 2n, 'NIL']],
  ["(values (endp nil) (endp '(1)) (tree-equal '(x) (list 'x)))", ['T', 'NIL', 'T']],
  ["(multiple-value-list (values))", ['NIL']],
  ["(multiple-value-list (values 1 2 3))", [pair(1n, pair(2n, pair(3n)))]],
  ["(catch :k (multiple-value-list (throw :k (values 7 9))))", [7n, 9n]],
  ["(values (list* 9))", [9n]],
];
for (const [text, expected] of cases) {
  test(text, () => {
    const app = compileSource(text);
    const vm = instantiate(app.program);
    const raw = vm.invoke('run', []);
    assert.deepEqual(app.decode(raw, vm.mem0().dv).values, expected);
    const { exports } = instantiateWeb(wasmBinary(app.program));
    const result = (exports.run as () => unknown[])();
    const data = new DataView((exports.memory as { buffer: ArrayBuffer }).buffer);
    assert.deepEqual(app.decode(result, data).values, expected);
  });
}

test('identity survives decoding and each invocation starts at the same allocation frontier', () => {
  const app = compileSource("(defun main (n) (let ((x (list n))) (values x (cons 9 x) (list n))))");
  const vm = instantiate(app.program);
  for (const n of [7n, -4n]) {
    const raw = vm.invoke('run', app.encode(n));
    const [x, y, z] = app.decode(raw, vm.mem0().dv).values;
    assert.deepEqual(x, pair(n));
    assert.ok(typeof y === 'object' && 'cdr' in y);
    assert.equal(y.cdr, x);
    assert.notEqual(z, x);
  }
});

test('literal image fills a whole page before dynamic allocation', () => {
  const words = '1 '.repeat(65536 / 16);
  const app = compileSource("(cons (car '(" + words + ")) 2)");
  const vm = instantiate(app.program);
  const raw = vm.invoke('run', []);
  assert.deepEqual(app.decode(raw, vm.mem0().dv).values, [pair(1n, 2n)]);
});

test('malformed dotted pairs are diagnosed at the source', () => {
  assert.throws(() => compileSource("'(a . b c)"), /expected a dotted pair/);
  assert.throws(() => compileSource('(list*)'), /wrong argument count/);
});
