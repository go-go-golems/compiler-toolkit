import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer, reader } from '../src/index.ts';
import { primitives } from '../src/world/primitives.ts';

function fixture(t: test.TestContext, stress = false) {
  const w = new World(new Heap({ stress, verify: stress }));
  const session = new Session(w), display = printer(w);
  t.after(() => session.close());
  const check = (form: string, ...expected: string[]) => {
    const packet = session.evaluate(form, 'packages.lisp');
    assert.deepEqual(packet.map(x => display.print(x)), expected, form);
  };
  return { w, session, check };
}

test('package handles are lazy, canonical across renames, retained through deletion and eventually released', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const p = w.makePackage('INITIAL', 'OLD'), q = w.makePackage('CLIENT').use(p);
  const x = p.intern('X');
  p.export(x);
  q.import(x);
  assert.equal(h.describe().objects, 0);
  assert.equal(Array.from(primitives(w).keys()).some(name => name.startsWith('CTK:')), false);
  const word = w.packageWord(p), release = h.roots(() => [word]);
  w.renamePackage(p, 'AFTER', 'NEW');
  assert.equal(w.packageWord(w.package('NEW')), word);
  assert.equal(w.findPackage('OLD'), undefined);
  assert.equal(w.deletePackage(p), true);
  assert.equal(w.packageObject(word), p);
  assert.deepEqual(q.used(), []);
  assert.equal(w.symbol(x).home, undefined);
  assert.equal(q.find('X'), x);
  const replacement = w.makePackage('AFTER');
  assert.notEqual(w.packageWord(replacement), word);
  h.collect();
  assert.equal(w.packageObject(word), p);
  release();
  h.collect();
  assert.equal(w.packageObject(word), undefined);
  q.unintern(x);
  h.collect();
  assert.throws(() => w.symbol(x), /unknown symbol/);
});

test('all incoming names are checked before a use, import or late export batch is published', () => {
  const w = new World(), a = w.makePackage('A'), b = w.makePackage('B'), c = w.makePackage('C');
  const x = a.intern('X'), y = b.intern('X'), z = b.intern('Z');
  a.export(x);
  b.export(y);
  assert.throws(() => c.useAll([a, b]), /name conflict/);
  assert.deepEqual(c.used(), []);
  assert.deepEqual(a.usedBy(), []);
  c.use(a);
  assert.throws(() => c.importAll([z, y]), /name conflict/);
  assert.equal(c.find('Z'), undefined);
  b.unexport(y);
  c.use(b);
  assert.throws(() => b.exportAll([z, y]), /name conflict/);
  assert.equal(c.find('Z'), undefined);
  assert.equal(b.status('Z'), 'internal');
  assert.throws(() => w.renamePackage(c, 'D', 'B'), /duplicate package/);
  assert.equal(w.package('C'), c);
  assert.equal(w.findPackage('D'), undefined);
});

test('recoverable package conflicts report the affected package and continue with explicit shadowing', t => {
  const { session, check } = fixture(t);
  session.evaluate('(defpackage :a (:use) (:export :x)) (defpackage :b (:use) (:export :x)) (defpackage :c (:use :a))');
  check("(handler-case (use-package :b :c) (package-error (e) (eq (package-error-package e) (find-package :c))))", 'T');
  check('(length (package-use-list :c))', '1');
  check("(handler-bind ((package-error #'continue)) (use-package :b :c))", 'T');
  check("(values (eq (find-symbol \"X\" :c) 'a:x) (length (package-shadowing-symbols :c)))", 'T', '1');
  check("(handler-case (unintern 'a:x :c) (package-error (e) (eq (package-error-package e) (find-package :c))))", 'T');
  check("(handler-bind ((package-error #'continue)) (import 'b:x :c))", 'T');
  check("(eq (find-symbol \"X\" :c) 'b:x)", 'T');
  check("(handler-bind ((package-error #'continue)) (delete-package :b))", 'T');
  check("(values (length (package-use-list :c)) (symbol-package (find-symbol \"X\" :c)))", '1', 'NIL');
  check("(handler-bind ((package-error #'continue)) (delete-package :absent))", 'NIL');
});

test('dynamic package lookup is per token and per print, and feature selection leaves the binding alone', t => {
  const { session, w, check } = fixture(t);
  session.evaluate('(defpackage :p (:use :cl) (:shadow :list) (:export :foo))');
  const pkg = w.package('P'), user = w.current;
  const input = reader(w, '#+ctk foo #+ctk foo');
  let selected = pkg;
  input.bindings(name => name === w.cl('*PACKAGE*') ? w.packageWord(selected) : w.symbol(name).value.get());
  try {
    assert.equal(input.read()?.value, pkg.find('FOO'));
    selected = user;
    assert.equal(input.read()?.value, user.find('FOO'));
    assert.equal(w.current, user);
  } finally { input.close(); }
  check("(let ((*package* (find-package 'p))) (values (prin1-to-string 'p:foo) (prin1-to-string 'list)))",
    '"FOO"', '"COMMON-LISP:LIST"');
  check("(prin1-to-string 'p:foo)", '"P:FOO"');
  session.evaluate('(in-package :p)');
  assert.equal(w.current, pkg);
  check("(eq 'foo (find-symbol \"FOO\" :p))", 'T');
  assert.throws(() => session.compile('(in-package :cl-user) ('));
  assert.equal(w.current, pkg);
  const file = session.compile('(in-package :cl-user) (error "expected")');
  assert.throws(() => session.load(file));
  assert.equal(w.current, pkg);
});

test('ordered declarations can reexport an imported name and relocate into a fresh loader', t => {
  const { session } = fixture(t);
  const file = session.compile([
    '(defpackage "Ab" (:use) (:export #:|lower| #:list))',
    '(defpackage #:dst (:export #:|lower| #:list) (:use :cl) (:documentation "client")',
    ' (:import-from "Ab" #:|lower|) (:intern #:private) (:size 200)',
    ' (:shadowing-import-from "Ab" #:list) (:nicknames :d))',
    '(in-package :d)',
    "(defun ref () (values 'list '|lower| 'private))",
  ].join('\n'));
  const { session: loader, check } = fixture(t);
  loader.load(file);
  check("(values (eq 'd:list '|Ab|:list) (eq 'd:|lower| '|Ab|:|lower|) (documentation (find-package :d) t))",
    'T', 'T', '"client"');
  check('(d::ref)', '|Ab|:LIST', '|Ab|:|lower|', 'DST::PRIVATE');
  check("(setf (documentation (find-package :d) t) \"revised\")", '"revised"');
  check("(documentation (find-package :dst) t)", '"revised"');
  assert.throws(() => loader.evaluate('(defpackage :wrong (:intern :x) (:shadow :x))'), /conflicting DEFPACKAGE/);
});

test('iteration has distinct owner and origin, tracks symbol kinds, and evaluates the designator once', t => {
  const { session, check } = fixture(t);
  session.evaluate('(defpackage :a (:use) (:export #:target-id)) (defpackage :b (:use :a))');
  check("(let ((n 0)) (with-package-iterator (next (progn (incf n) '(:b :a)) :external :inherited)" +
        " (multiple-value-bind (more x k p) (next)" +
        " (multiple-value-bind (again y j q) (next)" +
        " (values n more again (eq x y) k j (eq (symbol-package x) q) (eq p (find-package :b)) (next))))))",
    '1', 'T', 'T', 'T', ':INHERITED', ':EXTERNAL', 'T', 'T', 'NIL');
  check("(let ((n 0)) (do-all-symbols (s n) (when (eq s 'a:target-id) (incf n))))", '1');
  check("(do-symbols (s :b :missing) (return (eq s 'a:target-id)))", 'T');
  check("(do-external-symbols (s :b (null s)) (error \"unexpected\"))", 'T');
  check("(length (find-all-symbols 'a:target-id))", '1');
  assert.throws(() => session.evaluate('(with-package-iterator (next :b) (next))'), /iterator symbol types/);
});

test('property lists, copied cells and uninterned names survive collection without aliasing the spine', t => {
  const { w, session, check } = fixture(t, true);
  session.evaluate("(defparameter *obj* (make-symbol \"A\")) (set *obj* nil)" +
    " (setf (symbol-function *obj*) #'1+ (get *obj* :a) (list 1) (get *obj* :b) nil)" +
    " (defparameter *copy* (copy-symbol *obj* t)) (setf (documentation *copy* 'variable) \"retained\")");
  w.heap.collect();
  check("(values (boundp *copy*) (symbol-value *copy*) (funcall *copy* 2) (documentation *copy* 'variable)" +
    " (eq (get *obj* :a) (get *copy* :a)) (eq (symbol-plist *obj*) (symbol-plist *copy*)))",
    'T', 'NIL', '3', '"retained"', 'T', 'NIL');
  check("(get-properties (symbol-plist *copy*) '(:a :b))", ':B', 'NIL', '(:B NIL :A (1))');
  check("(values (remprop *copy* :b) (get *copy* :b :missing) (get *obj* :b :missing))", 'T', ':MISSING', 'NIL');
  check("(values (fboundp 'if) (fboundp 'dolist) (fboundp *obj*))", 'T', 'T', 'T');
});

test('logical strings, character designators, inherited NIL and the newly interned status', t => {
  const { check } = fixture(t);
  check("(package-name (make-package #\\x :use '(:cl)))", '"x"');
  check("(find-symbol \"NIL\" #\\x)", 'NIL', ':INHERITED');
  check("(find-symbol \"ABC\" #\\x)", 'NIL', 'NIL');
  check("(intern (make-array 3 :element-type 'character :initial-contents \"ABC\" :fill-pointer 2) #\\x)", '|x|::AB', 'NIL');
  check("(find-symbol \"AB\" #\\x)", '|x|::AB', ':INTERNAL');
  check("(values (keywordp :fresh) (eq :fresh (symbol-value :fresh)) (nth-value 1 (intern \"FRESH\" :keyword)))",
    'T', 'T', ':EXTERNAL');
  check("(handler-case (symbol-name 123) (type-error (e) (type-error-datum e)))", '123');
});

test('nickname and import recovery have local continuations and leave unrelated packages intact', t => {
  const { check, w } = fixture(t, true);
  check('(package-name (make-package :a :nicknames (list :alias) :use nil))', '"A"');
  check("(handler-bind ((package-error #'continue)) (package-name (make-package :new :nicknames '(:alias :other))))",
    '"NEW"');
  assert.equal(w.package('ALIAS').name, 'A');
  assert.equal(w.package('OTHER').name, 'NEW');
  check("(handler-bind ((package-error #'continue)) (package-name (make-package :alias)))", '"A"');
  check("(handler-bind ((package-error #'continue)) (package-name (defpackage :n (:import-from :a #:fresh))))", '"N"');
  check('(values (eq (find-symbol "FRESH" :a) (find-symbol "FRESH" :n)) (nth-value 1 (find-symbol "FRESH" :n)))',
    'T', ':INTERNAL');
  check('(handler-case (defpackage :bad (:use :missing)) (package-error (e) (package-error-package e)))', '"MISSING"');
  assert.equal(w.findPackage('BAD'), undefined);
});

test('symbol operations validate datum and expected type, preserve counters and avoid inherited names', t => {
  const { check, session } = fixture(t);
  for (const expr of ["(gensym t)", "(gensym -1)", "(let ((*gensym-counter* -10)) (gensym))",
    "(let ((*gensym-counter* 'x)) (gensym))", "(setf (symbol-function 'mine) :other)", "(make-symbol :foo)"]) {
    check('(handler-case ' + expr + ' (type-error (e) (typep (type-error-datum e) (type-error-expected-type e))))', 'NIL');
  }
  check('(let ((*gensym-counter* 123456789012345678901234567890))' +
    ' (values (symbol-name (gensym "T")) (symbol-name (gensym 0)) *gensym-counter*))',
    '"T123456789012345678901234567890"', '"G0"', '123456789012345678901234567891');
  session.evaluate('(defpackage :a (:use) (:export :t1 :t2)) (defpackage :b (:use :a))');
  check('(let ((*package* (find-package :b)) (*gensym-counter* 17)) (let ((x (gentemp)))' +
    ' (values (eq (symbol-package x) *package*) (nth-value 1 (find-symbol (symbol-name x))) *gensym-counter*)))',
    'T', ':INTERNAL', '17');
});

test('late exports select the conflicting user, preserving the accessible name on continuation', t => {
  const { check, session } = fixture(t);
  session.evaluate('(defpackage :a (:use) (:intern :x)) (defpackage :b (:use :a) (:intern :x))');
  check("(handler-case (export 'a::x :a) (package-error (e) (eq (find-package :b) (package-error-package e))))", 'T');
  check("(handler-bind ((package-error #'continue)) (export 'a::x :a))", 'T');
  check("(values (eq 'a:x 'b::x) (length (package-shadowing-symbols :b)) (nth-value 1 (find-symbol \"X\" :a)))",
    'NIL', '1', ':EXTERNAL');
  check("(values (unexport 'a:x :a) (unuse-package :a :b) (package-used-by-list :a) (package-use-list :b))",
    'T', 'T', 'NIL', 'NIL');
});

test('all orderings of two use edges and two exports agree with a one-name reference model', () => {
  // Use and export each edge once. The four operations can occur in 24
  // orders. Both sources may export the same identity or distinct ones,
  // with or without a pre-existing shadow in the consumer.
  function* orders(remaining: string): Generator<string> {
    if (!remaining.length) yield '';
    for (const ch of remaining) {
      for (const tail of orders(remaining.replace(ch, ''))) yield ch + tail;
    }
  }
  const w = new World();
  for (const order of orders('AaBb')) for (const shadow of [false, true]) for (const shared of [false, true]) {
    const a = w.makePackage('A'), b = w.makePackage('B'), c = w.makePackage('C');
    const x = a.intern('X'), y = shared ? x : b.intern('X');
    if (shared) b.import(x);
    const own = shadow ? c.shadow('X').find('X') : undefined;
    const apply = new Map([
      ['A', () => c.use(a)], ['B', () => c.use(b)], ['a', () => a.export(x)], ['b', () => b.export(y)],
    ]);
    let seen = '';
    for (const op of order) {
      const proposed = seen + op;
      const fromA = proposed.includes('A') && proposed.includes('a');
      const fromB = proposed.includes('B') && proposed.includes('b');
      if (fromA && fromB && !shared && !shadow) {
        assert.throws(apply.get(op)!, /name conflict/, order);
        break;
      }
      apply.get(op)!();
      seen = proposed;
      const visible = own ?? (fromA ? x : fromB ? y : undefined);
      assert.equal(c.find('X'), visible, order);
      assert.deepEqual([...c.accessible()], visible === undefined ? [] : [[visible, shadow ? 'internal' : 'inherited']]);
    }
    w.deletePackage(c);
    w.deletePackage(a);
    w.deletePackage(b);
    w.heap.collect();
  }
});

test('traversing the keyword package does not intern private iterator tags in it', t => {
  const { w, session, check } = fixture(t);
  const pkg = w.package('KEYWORD');
  session.evaluate("(defun sorted-exports () (let ((out nil)) (do-external-symbols (s :keyword) (push s out))" +
    " (sort out #'string< :key #'symbol-name))) (defun sorted-all () (let ((out nil))" +
    " (do-symbols (s :keyword) (push s out)) (sort out #'string< :key #'symbol-name)))");
  const names = () => [...pkg.accessible()].map(([symbol]) => w.symbol(symbol).name);
  const prior = names();
  session.evaluate("(sorted-exports)");
  assert.deepEqual(names(), prior);
  check("(equal (sorted-exports) (sorted-all))", 'T');
  session.evaluate("(remove-duplicates (sorted-all)) (count-if #'keywordp (sorted-exports))");
  assert.deepEqual(names(), prior);
  assert.equal(pkg.find('DO-EXTERNAL-SYMBOLS'), undefined);
  assert.equal(pkg.find('DO-SYMBOLS'), undefined);
  check("(remove-duplicates '(1 2 1) :from-end t)", '(1 2)');
  check("(count 1 '(1 2 1) :unknown t :allow-other-keys t)", '2');
});

test('package-qualified output preserves exact identity across readtable cases, escaping and renaming', t => {
  const { w, check } = fixture(t);
  const pkg = w.makePackage('CHILD'), publicName = pkg.intern('THING'), privateName = pkg.intern('a|b');
  pkg.export(publicName);
  check("(let ((*readtable* (copy-readtable))) (setf (readtable-case *readtable*) :downcase)" +
    " (prin1-to-string 'child:thing))", '"|CHILD|:|THING|"');
  w.renamePackage(pkg, 'New Name');
  const output = printer(w);
  for (const mode of ['upcase', 'downcase', 'preserve', 'invert'] as const) {
    w.readtable.case(mode);
    for (const word of [publicName, privateName, w.cl('LIST'), w.keyword('AUTO')]) {
      const input = reader(w, output.print(word));
      try { assert.equal(input.read()?.value, word, mode); }
      finally { input.close(); }
    }
  }
});

test('empty NIL-element strings and displaced names use the same logical spelling', t => {
  const { check } = fixture(t);
  check("(let* ((z (make-array 0 :element-type nil)) (x (make-symbol z)) (y (intern z)))" +
    " (values (symbol-name x) (eq x y) (eq (find-symbol z) y)))", '""', 'NIL', 'T');
  check("(let* ((s (make-array 3 :element-type 'character :displaced-to \"-NEW-\" :displaced-index-offset 1))" +
    " (p (make-package s :use nil))) (values (eq (find-package \"NEW\") p) (package-name s)))", 'T', '"NEW"');
});
