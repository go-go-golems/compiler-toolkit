import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Readtable, Session, World, printer, reader } from '../src/index.ts';

function fixture() {
  const w = new World(new Heap({ stress: true, verify: true })), s = new Session(w);
  const output = printer(w);
  const run = (source: string) => s.evaluate(source).map(word => output.print(word));
  return { w, s, run };
}

test('host and Lisp readtable selection agree, including destructive copy and explicit reader selection', () => {
  const { w, s, run } = fixture();
  try {
    const a = w.readtable;
    a.macro('!', () => w.t);
    assert.deepEqual(run(`
      (defparameter *saved* *readtable*)
      (setq *readtable* (copy-readtable))
      (values ! (readtablep *readtable*) (typep *readtable* 'readtable)
              (eq *saved* *readtable*) (readtable-case *readtable*))`), ['T', 'T', 'T', 'NIL', ':UPCASE']);
    assert.notEqual(a, w.readtable);
    assert.deepEqual(run(`
      (values (eq *readtable* (copy-readtable nil *readtable*))
              (readtablep nil)
              (let ((*readtable* (copy-readtable)))
                (setf (readtable-case *readtable*) :preserve)
                (readtable-case (copy-readtable)))
              (readtable-case *readtable*))`), ['T', 'NIL', ':PRESERVE', ':UPCASE']);
    assert.equal(w.readtable.entry('!'), undefined);
    assert.deepEqual(run('(setq *readtable* *saved*) !'), ['T']);
    assert.equal(w.readtable, a);
    w.readtable = new Readtable().case('preserve');
    assert.deepEqual(run('(READTABLE-CASE *READTABLE*)'), [':PRESERVE']);
    const input = reader(w, 'Fresh').using(a);
    try { assert.equal(w.symbol(input.read()!.value).name, 'FRESH'); }
    finally { input.close(); }
  } finally { s.close(); }
});

test('file binding retains a replaced table during reading and restores the caller in either world', () => {
  const compiler = fixture(), target = fixture();
  try {
    const before = compiler.w.readtable, after = target.w.readtable;
    const file = compiler.s.compile(`
      (eval-when (:compile-toplevel :load-toplevel)
        (setq *readtable* (copy-readtable nil))
        (setf (readtable-case *readtable*) :preserve))
      (LET ((VALUE (LIST 1 2 3))) (LENGTH VALUE))
      (VALUES (SYMBOL-NAME 'Mixed) (READTABLE-CASE *READTABLE*))`);
    assert.equal(compiler.w.readtable, before);
    compiler.s.close();
    const values = target.s.load(file), output = printer(target.w);
    assert.deepEqual(values.map(word => output.print(word)), ['"Mixed"', ':PRESERVE']);
    assert.equal(target.w.readtable, after);
    assert.deepEqual(target.run("(symbol-name 'Mixed)"), ['"MIXED"']);
  } finally { compiler.s.close(); target.s.close(); }
});

test('a failed compile or load releases file bindings and unreachable syntax tables', () => {
  const { w, s, run } = fixture();
  try {
    const table = w.readtable;
    assert.throws(() => s.compile('(eval-when (:compile-toplevel) (setq *readtable* (copy-readtable))) ('));
    assert.equal(w.readtable, table);
    const broken = s.compile('(setq *readtable* (copy-readtable)) (error "bad load")');
    assert.throws(() => s.load(broken), /bad load/i);
    assert.equal(w.readtable, table);
    const [temporary] = s.evaluate('(copy-readtable)');
    assert.equal(w.heap.alive(temporary), true);
    run('nil');
    w.heap.collect();
    assert.equal(w.heap.alive(temporary), false);
    assert.deepEqual(run('(readtable-case *readtable*)'), [':UPCASE']);
  } finally { s.close(); }
});

test('constant definitions cross compiler phases with their identities and primary values', () => {
  const c = fixture(), t = fixture();
  try {
    const file = c.s.compile(`
      (defconstant answer (values (+ 17 25) :ignored) "An exact result")
      (defmacro embedded (&environment env)
        (if (constantp 'answer env) answer :missing))
      (defun read-answer () (values answer (embedded) (symbol-value 'answer)))
      (read-answer)`);
    assert.deepEqual(c.run("(values (constantp 'answer) answer)"), ['T', '42']);
    c.s.close();
    const output = printer(t.w);
    assert.deepEqual(t.s.load(file).map(x => output.print(x)), ['42', '42', '42']);
    assert.deepEqual(t.run("(defconstant answer 42) (read-answer)"), ['42', '42', '42']);
    assert.throws(() => t.run('(setq answer 5)'), /expected a variable/);
    assert.deepEqual(t.run(`
      (let ((n 0))
        (values (constantp :x) (constantp 'pi) (constantp #(1)) (constantp ''(a))
                (constantp (make-symbol "ANSWER")) (constantp '(incf n)) n))`),
      ['T', 'T', 'T', 'T', 'NIL', 'NIL', '0']);
  } finally { c.s.close(); t.s.close(); }
});

test('special operator classification uses CL identities and macro functions check their call protocol', () => {
  const { s, run } = fixture();
  try {
    assert.deepEqual(run(`
      (values (special-operator-p 'let*)
              (special-operator-p 'multiple-value-call)
              (special-operator-p 'and)
              (special-operator-p (make-symbol "IF"))
              (handler-case (special-operator-p 4) (type-error () :caught))
              (handler-case (funcall (macro-function 'defconstant)) (program-error () :caught)))`),
      ['T', 'T', 'NIL', 'NIL', ':CAUGHT', ':CAUGHT']);
    assert.deepEqual(run(`
      (let ((x 12))
        (defconstant nested (+ 1 x))
        (symbol-value 'nested))`), ['13']);
  } finally { s.close(); }
});

test('package selection spans top-level forms and is restored after successful and interrupted file visits', () => {
  const c = fixture(), t = fixture();
  try {
    const head = `
      (defpackage "PHASES" (:use "COMMON-LISP") (:export "WHO"))
      (in-package "PHASES")`;
    const file = c.s.compile(head + `
      (defun who () (values (eq 'item (intern "ITEM")) (package-name (symbol-package 'item))))
      (who)`);
    assert.equal(c.w.current, c.w.package('CL-USER'));
    assert.deepEqual(c.run('(package-name *package*)'), ['"COMMON-LISP-USER"']);
    assert.equal(t.w.packages().describe().some(item => item.name === 'PHASES'), false);
    const result = t.s.load(file), output = printer(t.w);
    assert.deepEqual(result.map(x => output.print(x)), ['T', '"PHASES"']);
    assert.deepEqual(t.run('(phases:who)'), ['NIL', '"PHASES"']);
    assert.deepEqual(t.run('(let ((*package* (find-package :phases))) (phases:who))'), ['T', '"PHASES"']);
    assert.throws(() => c.s.compile('(in-package "PHASES") ('));
    assert.equal(c.w.current, c.w.package('CL-USER'));
    const broken = c.s.compile('(in-package "PHASES") (error "visit failed")');
    assert.throws(() => t.s.load(broken), /visit failed/i);
    assert.equal(t.w.current, t.w.package('CL-USER'));
    assert.deepEqual(t.run('(in-package "PHASES") (who)'), ['T', '"PHASES"']);
    assert.equal(t.w.current, t.w.package('PHASES'));
  } finally { c.s.close(); t.s.close(); }
});
