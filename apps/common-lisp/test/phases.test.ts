import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Heap, printer, Session, World, type Word } from '../src/index.ts';

function fixture(stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: stress })));
  const print = printer(s.world);
  const show = (packet: readonly Word[]) => packet.map(x => print.print(x));
  const run = (text: string) => show(s.evaluate(text));
  return { s, show, run };
}

test('a file installs expanders without re-expanding its source or capturing the original session', () => {
  const source = readFileSync(new URL('../examples/macro-counter.lisp', import.meta.url), 'utf8');
  const a = fixture(true), b = fixture(true);
  const events: string[] = [];
  a.s.observe(event => events.push(event.operator));
  const file = a.s.compile(source, 'counter.lisp');
  assert.deepEqual(a.run("(values (fboundp 'factory) (boundp '*counter*))"), ['NIL', 'NIL']);
  assert.equal(events.filter(x => x === 'WITH-COUNTER').length, 1);
  const count = events.length;
  assert.equal(file.describe().units, 4);
  assert.equal(file.describe().file, 'counter.lisp');
  file.help();
  assert.equal(events.length, count);
  a.s.close();
  a.s.world.heap.collect();
  b.s.observe(event => events.push(event.operator));
  assert.deepEqual(b.show(b.s.load(file)), ['11', '16']);
  assert.equal(events.length, count);
  assert.deepEqual(b.run('(with-counter (another 3) (another 4))'), ['7']);
  assert.deepEqual(b.run('(funcall *counter* 2)'), ['18']);
  b.s.world.heap.collect();
  assert.deepEqual(b.show(b.s.load(file)), ['11', '16']);
  assert.deepEqual(fixture(true).run(source), ['11', '16']);
});

test('file, immediate, nested and non-top-level actions cover every EVAL-WHEN row', () => {
  // Each row gives the ordinary, compile-time-too, load and execute effects.
  const table: [string, boolean, boolean, boolean, boolean][] = [
    ['', false, false, false, false],
    [':execute', false, true, false, true],
    [':load-toplevel', false, false, true, false],
    [':load-toplevel :execute', false, true, true, true],
    [':compile-toplevel', true, true, false, false],
    [':compile-toplevel :execute', true, true, false, true],
    [':compile-toplevel :load-toplevel', true, true, true, false],
    [':compile-toplevel :load-toplevel :execute', true, true, true, true],
  ];
  const a = fixture(), b = fixture();
  for (const [keys, ordinary, both, load, execute] of table) {
    const form = '(eval-when (' + keys + ') (incf *count*))';
    const reset = '(defparameter *count* 0)';
    for (const [prefix, now] of [['progn', ordinary],
      ['eval-when (:compile-toplevel :load-toplevel)', both]] as const) {
      a.run(reset);
      b.run(reset);
      const file = a.s.compile('(' + prefix + ' ' + form + ')');
      assert.deepEqual(a.run('*count*'), [now ? '1' : '0'], prefix + ' NOW ' + keys);
      b.s.load(file);
      assert.deepEqual(b.run('*count*'), [load ? '1' : '0'], prefix + ' LOAD ' + keys);
    }
    for (const prefix of ['progn', 'let ()']) {
      assert.deepEqual(a.run(reset + '(' + prefix + ' ' + form + ') *count*'), [execute ? '1' : '0'], keys);
    }
    a.run(reset);
    b.run(reset);
    b.s.load(a.s.compile('(let () ' + form + ')'));
    assert.deepEqual(a.run('*count*'), ['0']);
    assert.deepEqual(b.run('*count*'), [execute ? '1' : '0'], keys);
  }
});

test('compile-only bodies use evaluation semantics and top-level groups preserve lexical bindings', () => {
  const a = fixture(true), b = fixture(true);
  a.run('(defparameter *n* 0)');
  const file = a.s.compile(`
    (eval-when (:compile-toplevel)
      (eval-when (:execute) (incf *n*))
      (eval-when (:compile-toplevel) (incf *n* 10))
      (eval-when (:load-toplevel) (incf *n* 100))
      (defun bump (x) (+ x *n*)))
    (macrolet ((make (name x) \`(defun ,name () ,(bump x))))
      (progn (make first-value 4) (make second-value 5)))
    (symbol-macrolet ((v (first-value)))
      (locally (declare (notinline first-value))
        (defun answer () (+ v (second-value)))))
    (values (answer) (fboundp 'bump))`);
  assert.deepEqual(a.run('*n*'), ['1']);
  assert.deepEqual(b.show(b.s.load(file)), ['11', 'NIL']);
});

test('definition effects, special proclamations, lexical masking and compiler macro declines happen once', () => {
  const a = fixture(true), b = fixture(true);
  const file = a.s.compile(`
    (eval-when (:compile-toplevel) (defparameter *expanded* 0))
    (defmacro mark () (incf *expanded*))
    (defun saved () (mark))
    (defun keep (x) x)
    (define-compiler-macro keep (&whole form x)
      (declare (ignore x)) (incf *expanded*) form)
    (keep 1)
    (defparameter *dyn* 7)
    (defun current () *dyn*)
    (defun call-dynamically (*dyn*) (current))
    (values (saved) (call-dynamically 12) *dyn*)`);
  assert.deepEqual(a.run("(values *expanded* (boundp '*dyn*))"), ['2', 'NIL']);
  b.run('(defmacro mark () 99) (defvar *expanded* 41)');
  assert.deepEqual(b.show(b.s.load(file)), ['1', '12', '7']);
  assert.deepEqual(b.run('*expanded*'), ['41']);
  assert.deepEqual(b.run('(values (saved) (mark))'), ['1', '42']);
});

test('compound function names and generated SETF functions relocate through the accessor identity', () => {
  const a = fixture(true), b = fixture(true);
  const file = a.s.compile(`
    (defun get-item (x) (car x))
    (defun (setf get-item) (v x) (rplaca x v) (return-from get-item v))
    (defsetf first-item (x) (v) \`(progn (rplaca ,x ,v) ,v))
    (defun adjust (x) (incf (get-item x)) (setf (first-item x) (1+ (car x))))
    (let ((x (list 1))) (values (adjust x) (car x) (eq #'(setf get-item) (fdefinition '(setf get-item)))))`);
  assert.deepEqual(b.show(b.s.load(file)), ['3', '3', 'T']);
  assert.deepEqual(b.run('(let ((x (list 4))) (setf (first-item x) 7) x)'), ['(7)']);
});
