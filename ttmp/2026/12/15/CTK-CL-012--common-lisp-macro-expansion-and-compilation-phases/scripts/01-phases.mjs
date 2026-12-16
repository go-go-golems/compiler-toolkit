import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const cwd = mkdtempSync(join(tmpdir(), 'ctk-cl-012-'));
function reference(stage, forms, observation) {
  writeFileSync(join(cwd, stage + '.lisp'), forms +
    '\n(let ((*print-pretty* nil)) (format t "RESULT ~S~%" ' + observation + '))\n');
  const stdout = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger',
    '--script', stage + '.lisp'], { cwd, encoding: 'utf8' });
  const line = stdout.split('\n').find(s => s.startsWith('RESULT '));
  assert(line, stdout);
  return line.slice(7);
}

const compile = '(multiple-value-bind (path warnings failed) (compile-file "input.lisp" :output-file "compiled.fasl")' +
  ' (declare (ignore path warnings)) (assert (not failed)))';

try {
  writeFileSync(join(cwd, 'input.lisp'), '(defmacro plus-one (x) `(+ ,x 1)) (defun probe () (plus-one 41))');
  assert.equal(reference('build', compile, '(macro-function \'plus-one)') !== 'NIL', true);
  assert.equal(reference('load', '(load "compiled.fasl")', '(probe)'), '42');
  console.log('PROBE compile-file, independent load, macro visibility and output 42 passed');

  // Enumerate the full power set of the three situations under each outer
  // processing mode, plus nested evaluation contexts where only execute applies.
  const keys = [':compile-toplevel', ':load-toplevel', ':execute'];
  const forms = [];
  for (const prefix of ['progn', 'eval-when (:compile-toplevel :load-toplevel :execute)',
      'eval-when (:compile-toplevel)', 'let ()']) {
    for (let mask = 0; mask < 2 ** keys.length; mask++) {
      const set = keys.filter((_, i) => mask & (1 << i)).join(' ');
      forms.push('(' + prefix + ' (eval-when (' + set + ') (push ' + forms.length + ' *seen*)))');
    }
  }
  const preamble = '(eval-when (:compile-toplevel :load-toplevel :execute) (defparameter *seen* nil))';
  const workload = [
    '(defmacro around ((x initial) &body body) `(let ((,x ,initial)) ,@body))',
    '(defmacro plus (&whole call (x y) &optional (z 0)) (declare (ignore call)) `(+ ,x ,y ,z))',
    '(defmacro inspect-call (form &environment env) (macroexpand form env))',
    '(defmacro declare-pair (name) `(defun ,name (a b) (values b a)))',
    '(declare-pair exchange-pair)',
    '(defun compute (n) (around (x n) (incf x) (plus (x x) 7)))',
    '(defun read-entry (x) (car x))',
    '(defsetf read-entry (x) (value) `(progn (rplaca ,x ,value) ,value))',
    '(defun bound (xs k) (mapcar (lambda (x) (when (> x k) (return-from bound (values x k))) x) xs))',
    '(defun use-local (x) (macrolet ((double (z) `(+ ,z ,z))) (inspect-call (double x))))',
    '(defun update (n) (let ((x (list n))) (symbol-macrolet ((p (read-entry x))) (incf p (compute p)) p)))',
  ];
  // The arguments straddle zero and the signed fixnum boundary. Operations
  // above and below that boundary use the same macro-expanded functions.
  const args = [-1n, 0n, 1n, (1n << 62n) - 1n, 1n << 62n, -(1n << 62n), -(1n << 62n) - 1n];
  const experiments = args.flatMap(x => ['(compute X)', '(update X)', '(use-local X)',
    '(multiple-value-list (exchange-pair X (- X)))',
    '(multiple-value-list (bound (list (- X 1) X (+ X 1)) X))',
    '(destructuring-bind ((a b) &key (z 0)) (list (list X 4) :z 3) (list a b z))',
    "(let ((x (list X X))) (rotatef (car x) (cadr x)) (shiftf (car x) (cadr x) 9) x)",
  ].map(expr => '(push ' + expr.replaceAll('X', String(x)) + ' *seen*)'));
  const source = [preamble, ...forms, ...workload, ...experiments].join('\n');
  writeFileSync(join(cwd, 'input.lisp'), source);
  const observations = [
    reference('eval', '(load "input.lisp")', '*seen*'),
    reference('build', compile, '*seen*'),
    reference('load', '(load "compiled.fasl")', '*seen*'),
  ];
  const interactive = new Session(), compiler = new Session(), target = new Session();
  function observe(session) {
    const [result] = session.evaluate('*seen*');
    return printer(session.world).print(result);
  }
  try {
    interactive.evaluate(source, 'input.lisp');
    assert.equal(observe(interactive), observations[0], 'immediate observation');
    const expansions = [];
    compiler.observe(e => expansions.push(e.operator));
    const file = compiler.compile(source, 'input.lisp');
    const { units, literals } = file.describe();
    assert.equal(observe(compiler), observations[1], 'compile-time observation');
    const counts = Object.fromEntries([...new Set(expansions)].map(x => [x, expansions.filter(op => x === op).length]));
    compiler.close();
    compiler.world.heap.collect();
    const duringLoad = [];
    target.observe(e => duringLoad.push(e.operator));
    target.load(file);
    assert.deepEqual(duringLoad, [], 'compiled instructions must not replay macro effects');
    assert.equal(observe(target), observations[2], 'fresh load observation');
    console.log('PHASES', JSON.stringify({ situations: forms.length, expressions: experiments.length,
      units, literals, expansions: counts, duringLoad, immediate: observations[0], compile: observations[1], load: observations[2] }));
  } finally {
    interactive.close();
    compiler.close();
    target.close();
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
