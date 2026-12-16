import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';
import { Generics } from '../src/world/generics.ts';
import { Machine } from '../src/world/machine.ts';
import { MacroRuntime } from '../src/world/expand.ts';
import { definition, fields, slotNames, suppliedValue } from '../src/world/class-forms.ts';
import { ConditionClasses } from '../src/world/condition-classes.ts';
import { printer } from '../src/world/printer.ts';
import { Session, restore } from '../src/world/session.ts';

const stress = () => new World(new Heap({ stress: true, verify: true }));

test('condition families preserve both paths through multiple inheritance', () => {
  const w = stress(), t = w.types;
  assert(t.derives(w.cl('READER-ERROR'), w.cl('PARSE-ERROR')));
  assert(t.derives(w.cl('READER-ERROR'), w.cl('STREAM-ERROR')));
  for (const ancestor of ['CONDITION', 'SERIOUS-CONDITION', 'SIMPLE-CONDITION', 'TYPE-ERROR', 'ERROR'])
    assert(t.derives(w.cl('SIMPLE-TYPE-ERROR'), w.cl(ancestor)), ancestor);
  assert(!t.derives(w.cl('SIMPLE-WARNING'), w.cl('ERROR')));
  assert(!t.derives(w.uninterned('ERROR'), w.cl('ERROR')));
  const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map(name => w.intern(name));
  t.define(a, [w.cl('ERROR')]);
  t.define(b, [w.cl('ERROR')]);
  t.define(c, [a, b]);
  t.define(d, [b, a]);
  assert.deepEqual(t.precedence(c), [c, a, b, w.cl('ERROR'), w.cl('SERIOUS-CONDITION'), w.cl('CONDITION'), w.cl('STANDARD-OBJECT')]);
  assert.throws(() => t.define(e, [c, d]), /inconsistent class precedence/);
  assert.throws(() => t.define(a, [c]), /cyclic type inheritance/);
});

test('TYPEP primitives recognize intersections, exact interval endpoints and typed literals', () => {
  const w = stress();
  for (const [source, expected] of [
    ['nil (and symbol boolean list atom null)', true],
    ['-129 (signed-byte 8)', false], ['-128 (signed-byte 8)', true],
    ['255 (unsigned-byte 8)', true], ['256 (unsigned-byte 8)', false],
    ['1/10 (real 0 (0.1d0))', true], ['1/10 (real 0 (1/10))', false],
    ['3 (and integer (not (member 0 2)) (or cons (eql 3)))', true],
    ['#C(2.0 3.0) (complex single-float)', true],
    ['(1 . :x) (cons (integer 0 2) keyword)', true],
    ['#*010 (simple-array bit (3))', true],
    ['"a🦉" (vector character 2)', true],
    ['#(1 2) (vector bit *)', false],
  ] as const) {
    const input = reader(w, '(' + source + ')');
    try {
      const [x, type] = input.read()!.children.map(form => form.value);
      assert(w.types.matches(x, w.types.of(x)), source);
      assert.equal(w.types.matches(x, type), expected, source);
    } finally { input.close(); }
  }
});

test('standard condition slots preserve their object identity, NIL defaults and inheritance under GC', () => {
  const w = stress(), h = w.heap;
  const m = new Machine(w);
  const macros = new MacroRuntime(w, m, () => { throw Error('unexpected evaluation'); });
  w.types.bootstrap();
  const methods = new Generics(w, m, macros);
  const classes = new ConditionClasses(w, m, macros, methods);
  try {
    h.scope(keep => {
      const datum = keep(h.string('x'));
      const type = keep(h.cons(w.cl('OR'), w.nil));
      const control = keep(h.string('wrong input'));
      const c = keep(classes.make(w.cl('SIMPLE-TYPE-ERROR'), [
        w.keyword('DATUM'), datum, w.keyword('EXPECTED-TYPE'), type, w.keyword('FORMAT-CONTROL'), control,
      ]));
      const field = (name: string) => m.call(w.cl(name), [c])[0];
      h.collect();
      assert.equal(field('TYPE-ERROR-DATUM'), datum);
      assert.equal(field('TYPE-ERROR-EXPECTED-TYPE'), type);
      assert.equal(field('SIMPLE-CONDITION-FORMAT-ARGUMENTS'), w.nil);
      assert.equal(field('SIMPLE-CONDITION-FORMAT-CONTROL'), control);
      assert.equal(classes.slot(c, 'DATUM'), datum);
      assert.equal(classes.report(c), undefined);
    });
    for (const [name, owner, fields] of [
      ['UNBOUND-VARIABLE', 'CELL-ERROR', ['NAME']],
      ['UNBOUND-SLOT', 'UNBOUND-SLOT', ['INSTANCE']],
      ['UNDEFINED-FUNCTION', 'CELL-ERROR', ['NAME']],
      ['DIVISION-BY-ZERO', 'ARITHMETIC-ERROR', ['OPERATION', 'OPERANDS']],
      ['FILE-ERROR', 'FILE-ERROR', ['PATHNAME']],
      ['PACKAGE-ERROR', 'PACKAGE-ERROR', ['PACKAGE']],
      ['READER-ERROR', 'STREAM-ERROR', ['STREAM']],
      ['END-OF-FILE', 'STREAM-ERROR', ['STREAM']],
      ['PRINT-NOT-READABLE', 'PRINT-NOT-READABLE', ['OBJECT']],
    ] as const) {
      const args = fields.flatMap(k => [w.keyword(k), w.uninterned(k)]);
      const c = classes.make(w.cl(name), args);
      fields.forEach((k, i) => assert.equal(m.call(w.cl(owner + '-' + k), [c])[0], args[2 * i + 1]));
    }
  } finally {
    classes.close();
    methods.close();
    m.close();
  }
});

function show(session: Session, source: string) {
  const output = printer(session.world);
  return session.evaluate(source).map(value => output.print(value));
}

test('definition and construction obey distinct dynamic environments and share lexical captures', () => {
  const session = new Session(stress());
  try {
    session.evaluate(`
      (defparameter *counter* 0)
      (defparameter *place* :outside)
      (let ((prefix (list :saved)) (*place* :definition))
        (define-condition measured ()
          ((shared :allocation :class :initform (list *place*) :accessor shared-place)
           (local :initarg :x :initarg :y :initform (list prefix *place*) :reader detail :writer write-detail)
           (tag :initarg :tag :reader tag))
          (:default-initargs :tag (list (incf *counter*)))
          (:report (lambda (c out) (format out "Tag ~A" (car (tag c)))))))
      (defparameter *a* (let ((*place* :creation)) (make-condition 'measured)))
      (defparameter *b* (make-condition 'measured :y :left :x :right :tag '(99)))`);
    session.world.heap.collect();
    assert.deepEqual(show(session, `
      (values (detail *a*) (detail *b*) (shared-place *b*) *counter* (princ-to-string *a*))`),
      ['((:SAVED) :CREATION)', ':LEFT', '(:DEFINITION)', '1', '"Tag 1"']);
    assert.deepEqual(show(session, `
      (setf (shared-place *b*) :edited)
      (write-detail :changed *a*)
      (values (shared-place *a*) (detail *a*) (tag (make-condition 'measured)))`),
      [':EDITED', ':CHANGED', '(2)']);
  } finally { session.close(); }
});

test('condition definitions are usable while compiling and relocate defaults, accessors and reports', () => {
  const compiler = new Session(stress());
  const file = compiler.compile(`
    (define-condition root-error (error)
      ((item :initarg :item :initform (list 3) :reader original))
      (:report "Root report"))
    (define-condition detail-error (root-error)
      ((item :initarg :alias :accessor detail :writer (setf replace-detail))))
    (eval-when (:compile-toplevel)
      (defparameter *during* (original (make-condition 'detail-error))))
    (defparameter *loaded* (make-condition 'detail-error :item (list 4)))
    (defun inspect-loaded ()
      (values (detail *loaded*) (original *loaded*)
              (typep *loaded* '(and error (not warning)))
              (princ-to-string *loaded*)))`, 'definitions.lisp');
  try { assert.deepEqual(show(compiler, '*during*'), ['(3)']); }
  finally { compiler.close(); }
  for (const world of [stress(), stress()]) {
    const session = new Session(world);
    try {
      session.load(file);
      world.heap.collect();
      assert.deepEqual(show(session, '(inspect-loaded)'), ['(4)', '(4)', 'T', '"Root report"']);
      assert.deepEqual(show(session, `
        (setf (replace-detail *loaded*) :updated)
        (values (original *loaded*) (detail (make-condition 'detail-error :alias :a))
                (detail (make-condition 'detail-error))
                (boundp '*during*))`), [':UPDATED', ':A', '(3)', 'NIL']);
    } finally { session.close(); }
  }
});

test('a shared reader dispatches on the actual condition and the most specific slot', () => {
  const session = new Session(stress());
  try {
    assert.deepEqual(show(session, `
      (define-condition first-error (error) ((x :initform 1 :reader payload)))
      (define-condition second-error (error) ((y :initform 2 :reader payload)))
      (define-condition both-errors (first-error second-error) ((x :initform 3)))
      (values (payload (make-condition 'first-error))
              (payload (make-condition 'second-error))
              (payload (make-condition 'both-errors))
              (type-of (make-condition '(and first-error both-errors))))`),
      ['1', '2', '3', 'BOTH-ERRORS']);
  } finally { session.close(); }
});

test('condition intersections preserve built-in precedence and reuse their class across image restore', () => {
  const s = new Session(stress());
  const inspect = `(let* ((type '(and simple-error type-error))
      (c (make-condition type :datum 27 :expected-type 'symbol :format-control "bad"))
      (class (class-of c)))
    (values (typep c type) (subtypep (type-of c) type)
            (not (subtypep 'simple-type-error 'simple-error))
            (simple-condition-format-control c) (type-error-datum c) (type-error-expected-type c)
            (eq class (class-of *saved*)) (eq class (find-class (type-of c)))
            (null (symbol-package (type-of c)))))`;
  const expected = ['T','T','T','"bad"','27','SYMBOL','T','T','T'];
  try {
    s.evaluate(`(defparameter *saved* (make-condition '(and simple-error type-error)))`);
    assert.deepEqual(show(s, inspect), expected);
    s.world.heap.collect();
    const reopened = restore(s.image().save());
    try {
      assert.deepEqual(show(reopened, inspect), expected);
      reopened.world.heap.verify();
    } finally { reopened.close(); }
  } finally { s.close(); }
});

test('positive conjunctions reuse inherited slots and respect requested local order and predicate timing', () => {
  const s = new Session(stress());
  try {
    assert.deepEqual(show(s, `
      (defvar *events* nil)
      (define-condition left-issue (error)
        ((a :reader left-value :initform (progn (push :init *events*) (list 3)))))
      (define-condition right-issue (error) ((b :reader right-value :initarg :b)))
      (define-condition unrelated (left-issue right-issue)
        ((z :initform (push :unrelated *events*))))
      (defmethod direction ((c left-issue)) :left)
      (defmethod direction ((c right-issue)) :right)
      (defun valid-pair (c) (push :check *events*) (= (car (left-value c)) (right-value c)))
      (deftype two-issues () '(and (and left-issue error) right-issue left-issue))
      (let ((l (make-condition '(and two-issues (satisfies valid-pair)) :b 3))
            (r (make-condition '(and right-issue left-issue) :b 5)))
        (values (left-value l) (right-value r) (direction l) (direction r) *events*
                (typep l 'unrelated) (eq (class-of l) (class-of r))
                (eq (class-of l) (class-of (make-condition (list 'and (find-class 'left-issue) 'right-issue) :b 3)))))`),
    ['(3)','5',':LEFT',':RIGHT','(:INIT :CHECK :INIT)','NIL','NIL','T']);
    assert.deepEqual(show(s, `(handler-case
        (make-condition '(and two-issues (satisfies valid-pair)) :b 5)
        (type-error (c) (right-value (type-error-datum c))))`), ['5']);
    s.world.heap.verify();
  } finally { s.close(); }
});

test('bad slots, missing readers and invalid class options report structured conditions', () => {
  const session = new Session(stress());
  try {
    session.evaluate("(define-condition missing () ((x :type integer :accessor item :initarg :x)))");
    assert.deepEqual(show(session, `
      (let ((c (make-condition 'missing)))
        (values
          (handler-case (item c) (unbound-slot (problem)
            (list (cell-error-name problem) (eq (unbound-slot-instance problem) c))))
          (handler-case (setf (item c) :wrong) (type-error (problem)
            (list (type-error-datum problem) (type-error-expected-type problem))))
          (handler-case (make-condition 'missing :unknown 1) (program-error () :unknown))
          (handler-case (make-condition 'missing :x) (program-error () :odd))))`),
      ['(X T)', '(:WRONG INTEGER)', ':UNKNOWN', ':ODD']);
    for (const form of [
      '(define-condition bad (unknown-parent) ())',
      '(define-condition bad () ((x :allocation :thread)))',
      '(define-condition bad () ((x :initform 1 :initform 2)))',
      '(define-condition bad () (x x))',
      '(define-condition bad () () (:report "a") (:report "b"))',
    ]) assert.throws(() => session.evaluate(form), /condition/);
  } finally { session.close(); }
});

test('slot operations distinguish missing, unbound, bound NIL and inherited shared slots', () => {
  const session = new Session(stress());
  try {
    session.evaluate(`
      (define-condition base () ((x :reader get-x) (tag :allocation :class :accessor get-tag)))
      (define-condition child (base) ())
      (defparameter *a* (make-condition 'base))
      (defparameter *b* (make-condition 'child))`);
    assert.deepEqual(show(session, `
      (values (slot-exists-p *b* 'missing) (slot-exists-p *b* 'x)
              (slot-boundp *b* 'x) (slot-boundp *b* 'tag))`), ['NIL', 'T', 'NIL', 'NIL']);
    assert.deepEqual(show(session, `
      (setf (slot-value *a* 'tag) (list 42) (slot-value *b* 'x) nil)
      (values (slot-boundp *b* 'x) (get-x *b*) (slot-boundp *a* 'x)
              (get-tag *b*) (eq (slot-value *a* 'tag) (slot-value *b* 'tag)))`),
      ['T', 'NIL', 'NIL', '(42)', 'T']);
    assert.deepEqual(show(session, `
      (values (eq (slot-makunbound *b* 'tag) *b*)
              (slot-boundp *a* 'tag)
              (handler-case (get-tag *a*) (unbound-slot (c) (cell-error-name c))))`),
      ['T', 'NIL', 'TAG']);
  } finally { session.close(); }
});

test('a redefinition drops old class roots and leaves same-spelled types in another world alone', () => {
  const a = new Session(stress()), b = new Session(stress());
  try {
    const source = `
      (define-condition replaceable (warning)
        ((data :allocation :class :initform (list :before) :reader content)))`;
    a.evaluate(source);
    b.evaluate(source);
    const [old] = a.evaluate("(content (make-condition 'replaceable))");
    a.world.heap.collect();
    assert(a.world.heap.alive(old));
    a.evaluate(`
      (define-condition replaceable (error)
        ((data :allocation :class :initform (list :after) :reader content)))`);
    a.world.heap.collect();
    assert(!a.world.heap.alive(old));
    const inspect = `(let ((c (make-condition 'replaceable)))
                       (values (content c) (typep c 'warning) (typep c 'error)))`;
    assert.deepEqual(show(a, inspect), ['(:AFTER)', 'NIL', 'T']);
    assert.deepEqual(show(b, inspect), ['(:BEFORE)', 'T', 'NIL']);
  } finally { a.close(); b.close(); }
});

test('inherited default initargs, repeated keys and a lexical report function use Lisp evaluation rules', () => {
  const s = new Session(stress());
  try {
    s.evaluate(`
      (defparameter *calls* 0)
      (define-condition parent ()
        ((a :initarg :a :reader first-part) (b :initarg :b :reader second-part))
        (:default-initargs :a (incf *calls*) :b (incf *calls*)))
      (flet ((render (c stream) (format stream "~A/~A" (first-part c) (second-part c))))
        (define-condition child (parent) ()
          (:default-initargs :a :child)
          (:report render)))`);
    assert.deepEqual(show(s, `
      (values (princ-to-string (make-condition 'child))
              (princ-to-string (make-condition 'child :a 5 :a 6 :b 7))
              *calls*)`), ['"CHILD/1"', '"5/7"', '1']);
  } finally { s.close(); }
});

test('redeclaring shared allocation inherits an initializer without sharing the parent cell', () => {
  const s = new Session(stress());
  try {
    s.evaluate(`
      (defparameter *ticks* 0)
      (define-condition counted ()
        ((x :allocation :class :initform (incf *ticks*) :type integer :accessor tick)))
      (define-condition subclass (counted) ((x :allocation :class)))
      (define-condition inherits (subclass) ())`);
    assert.deepEqual(show(s, `
      (values (tick (make-condition 'counted))
              (tick (make-condition 'subclass))
              (tick (make-condition 'inherits))
              *ticks*)`), ['1', '2', '2', '2']);
    assert.deepEqual(show(s, `
      (setf (tick (make-condition 'inherits)) 99)
      (values (tick (make-condition 'counted)) (tick (make-condition 'subclass)))`), ['1', '99']);
  } finally { s.close(); }
});

test('old condition locals keep their original offsets across inherited changes and current shared cells', () => {
  const s = new Session(stress()), h = s.world.heap;
  try {
    s.evaluate(`
      (define-condition history ()
        ((a :accessor first-value :initform (list :a))
         (b :accessor second-value :initform nil)
         (cell :allocation :class :reader common :initform (list :old))))
      (define-condition detail (history) ((own :initform :mine)))
      (defparameter *older* (make-condition 'detail))`);
    const [previous] = s.evaluate('(common *older*)');
    s.evaluate(`
      (define-condition history ()
        ((cell :allocation :class :reader common :initform (list :new))
         (b :accessor second-value :initform :b)
         (c :initform :c)
         (a :accessor first-value :initform :a)))
      (defparameter *newer* (make-instance (find-class 'detail)))`);
    h.collect();
    assert(!h.alive(previous), 'retaining offsets must not pin old shared values');
    assert.deepEqual(show(s, `
      (values (first-value *older*) (second-value *older*) (slot-boundp *older* 'b)
              (slot-value *older* 'own) (common *older*) (eq (common *older*) (common *newer*))
              (slot-exists-p *older* 'c) (slot-boundp *older* 'c)
              (slot-value *newer* 'c) (first-value *newer*) (second-value *newer*))`),
      ['(:A)', 'NIL', 'T', ':MINE', '(:NEW)', 'T', 'T', 'NIL', ':C', ':A', ':B']);
    assert.deepEqual(show(s, `
      (setf (second-value *older*) (list :changed))
      (slot-makunbound *older* 'a)
      (values (handler-case (setf (slot-value *older* 'c) :bad) (program-error () :missing))
              (second-value *older*) (slot-boundp *older* 'a) (first-value *newer*))`),
      [':MISSING', '(:CHANGED)', 'NIL', ':A']);
    s.evaluate("(define-condition history () ((b :reader second-value)))");
    h.collect();
    assert.deepEqual(show(s, `
      (values (second-value *older*) (second-value *newer*) (slot-exists-p *newer* 'c))`),
      ['(:CHANGED)', ':B', 'NIL']);
  } finally { s.close(); }
});

test('condition readers, writers and handlers share ordered inherited keys and all slot type checks', () => {
  const s = new Session(stress());
  try {
    s.evaluate(`
      (define-condition problem (error)
        ((n :initarg :n :type (integer 1 10) :initform 3 :accessor read-n))
        (:report (lambda (c out) (format out "n=~A" (read-n c)))))
      (define-condition specific (problem)
        ((n :type (integer 2 20) :initarg :alias :writer set-n)))
      (defparameter *problem* (make-instance 'specific :alias 7 :n 6 :alias 5))`);
    assert.deepEqual(show(s, `
      (values (handler-case (error *problem*) (specific (c) (list (read-n c) (princ-to-string c))))
              (handler-case (set-n 15 *problem*) (type-error (c) (type-error-expected-type c)))
              (handler-case (setf (read-n *problem*) 1) (type-error (c) (type-error-expected-type c)))
              (read-n *problem*) (read-n (make-condition 'specific))
              (slot-boundp (allocate-instance (find-class 'specific)) 'n))`),
      ['(7 "n=7")', '(INTEGER 1 10)', '(INTEGER 2 20)', '7', '3', 'NIL']);
  } finally { s.close(); }
});

test('field derivation is passive and combines declarations in precedence order', () => {
  const base = definition(), child = definition(), cell = {};
  base.slots.set(1n, { name: 1n, keys: [3n], init: 4n, type: 5n, shared: cell });
  base.slots.set(6n, { name: 6n, keys: [], shared: cell });
  base.defaults.set(3n, 4n).set(7n, 8n);
  child.slots.set(1n, { name: 1n, keys: [2n, 3n], type: 9n });
  child.defaults.set(3n, 10n);
  assert.equal(fields([base]).size, 0);
  const layout = fields([child, base]), slot = layout.slots.get(1n)!;
  assert.equal(layout.size, 1);
  assert.equal(slot.index, 0);
  assert.equal(slot.init, 4n);
  assert.deepEqual(slot.types, [9n, 5n]);
  assert.equal(slot.shared, undefined);
  assert.equal(layout.slots.get(6n)!.shared, cell);
  assert.deepEqual(layout.initargs, [2n, 3n]);
  assert.deepEqual([...layout.defaults], [[3n, 10n], [7n, 8n]]);
  assert.deepEqual(slotNames(layout, true), [1n]);
  assert.equal(suppliedValue(slot, new Map([[3n, 0n], [2n, 11n]])), 0n);
  assert.deepEqual(cell, {});
});

test('a reentrant default preserves pending inherited lexical initializers only while needed', () => {
  const s = new Session(stress()), h = s.world.heap;
  try {
    s.evaluate(`
      (let ((saved (list :before)))
        (define-condition antecedent ()
          ((head :initform :first) (tail :initform saved))))
      (defun replace-parent ()
        (define-condition antecedent ()
          ((tail :initform (list :after)) (head :initform :last)))
        (list :changed))
      (define-condition message (antecedent)
        ((marker :initarg :marker)) (:default-initargs :marker (replace-parent)))
      (defparameter *outer* (make-condition 'message))`);
    h.collect();
    assert.deepEqual(show(s, `
      (let ((fresh (make-condition 'message :marker nil)))
        (values (slot-value *outer* 'head) (slot-value *outer* 'tail) (slot-value *outer* 'marker)
                (slot-value fresh 'head) (slot-value fresh 'tail) (slot-value fresh 'marker)))`),
      [':FIRST', '(:BEFORE)', '(:CHANGED)', ':LAST', '(:AFTER)', 'NIL']);
    const [retired] = s.evaluate("(slot-value *outer* 'tail)");
    s.evaluate('(setf *outer* nil)');
    h.collect();
    assert(!h.alive(retired));
    h.verify();
  } finally { s.close(); }
});

test('condition storage keeps empty and singleton histories distinct after new declarations', () => {
  const s = new Session(stress()), h = s.world.heap;
  try {
    s.evaluate(`
      (define-condition small () ())
      (defparameter *empty* (make-condition 'small))
      (define-condition small () ((x :initform (list 1))))
      (defparameter *one* (make-condition 'small))
      (define-condition small () ((y :initform (list 2))))
      (defparameter *other* (make-condition 'small))
      (define-condition small () ((y :initform (list 3)) (x :initform nil)))
      (defparameter *two* (make-condition 'small))`);
    h.collect();
    assert.deepEqual(show(s, `
      (values (slot-boundp *empty* 'x) (slot-boundp *one* 'y) (slot-value *one* 'x)
              (slot-value *other* 'y) (slot-boundp *other* 'x)
              (slot-boundp *two* 'x) (slot-value *two* 'x) (slot-value *two* 'y)
              (eq (class-of *two*) (find-class 'small)))`),
      ['NIL', 'NIL', '(1)', '(2)', 'NIL', 'T', 'NIL', '(3)', 'T']);
  } finally { s.close(); }
});
