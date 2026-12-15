import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';
import { MacroRuntime } from '../src/world/expand.ts';
import { Generics } from '../src/world/generics.ts';
import { Machine } from '../src/world/machine.ts';

test('system methods are ordinary callable generic objects with traced captures and replaceable ownership', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const machine = new Machine(w);
  const macros = new MacroRuntime(w, machine, () => { throw Error('no source evaluation expected'); });
  w.types.bootstrap();
  const table = new Generics(w, machine, macros);
  try {
    const name = w.intern('DESCRIBE-WORD'), x = h.integer(12n);
    const integer = w.types.requireClass(w.cl('INTEGER'));
    table.builtin(name, [w.types.requireClass(w.t)], () => [w.nil]);
    const word = h.string('traced');
    const original = table.builtin(name, [integer], args => [word, ...args], { captures: [word] });
    const fn = machine.fn(name);
    h.scope(keep => {
      keep(original);
      h.collect();
      assert.equal(w.types.of(fn), w.cl('STANDARD-GENERIC-FUNCTION'));
      assert.equal(w.types.of(original), w.cl('STANDARD-METHOD'));
      assert.equal(h.text(table.call(name, [x])[0]), 'traced');
      assert.deepEqual(machine.call(w.cl('FUNCALL'), [fn, w.nil]), [w.nil]);
      const specs = keep(h.cons(integer, w.nil));
      assert.deepEqual(machine.call(w.cl('FIND-METHOD'), [fn, w.nil, specs]), [original]);
      table.builtin(name, [integer], () => [w.t]);
      table.remove(original);
      h.collect();
      assert.deepEqual(table.call(name, [x]), [w.t]);
      assert.deepEqual(machine.call(w.cl('ADD-METHOD'), [fn, original]), [fn]);
      assert.equal(h.text(table.call(name, [x])[0]), 'traced');
      machine.call(w.cl('REMOVE-METHOD'), [fn, original]);
      assert.deepEqual(table.call(name, [x]), [w.nil]);
    });
    h.collect();
    h.verify();
  } finally { table.close(); }
});

function fixture(stress = false) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  const { world } = session;
  function run(input: string) {
    const packet = session.evaluate(input);
    world.heap.collect();
    return packet.map(value => printer(world).print(value));
  }
  return { session, run };
}

test('EQL and multiple class specializers obey argument precedence with first-class methods', t => {
  const { session, run } = fixture(true);
  t.after(() => session.close());
  assert.deepEqual(run(`(defparameter *count* 0)
    (defgeneric dispatch (a b) (:argument-precedence-order b a))
    (defmethod dispatch ((x integer) y) :left)
    (defmethod dispatch (x (y integer)) :right)
    (defparameter *m* (defmethod dispatch (x (y (eql (progn (incf *count*) :x)))) :literal))
    (let ((gf #'dispatch))
      (values (dispatch 1 2) (dispatch 1 :x) (funcall gf 2 :x) *count*
              (typep gf 'generic-function) (typep *m* 'method) (functionp gf)
              (eq *m* (find-method gf nil (list (find-class t) '(eql :x))))
              (length (compute-applicable-methods gf '(1 2)))))`),
    [':RIGHT', ':LITERAL', ':LITERAL', '1', 'T', 'T', 'T', 'T', '2']);
  assert.deepEqual(run(`(defgeneric dispatch (a b))
    (values (dispatch 1 2) (dispatch 1 :x) (dispatch nil :x))`), [':LEFT', ':LEFT', ':LITERAL']);
});

test('method order, replacement arguments, repeated next and complete packets', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(defvar *log*)
    (defun note (item) (push item *log*))
    (defmethod measure (n) (note :p) (values n :unit))
    (defmethod measure ((n integer)) (note :i) (call-next-method (1+ n)))
    (defmethod measure :after (n) (note :a))
    (defmethod measure :after ((n integer)) (note :ai))
    (defmethod measure :before (n) (note :b))
    (defmethod measure :before ((n integer)) (note :bi))
    (defmethod measure :around (n)
      (note :enter)
      (multiple-value-prog1 (call-next-method) (note :leave)))
    (let ((*log* nil))
      (values (multiple-value-list (measure 8)) (reverse *log*)))`),
    ['(9 :UNIT)', '(:ENTER :BI :B :I :P :A :AI :LEAVE)']);
  assert.deepEqual(run(`(defmethod sum-twice (n) n)
    (defmethod sum-twice ((n integer))
      (setq n 99)
      (values (next-method-p) (call-next-method) (call-next-method 8) (call-next-method)))
    (sum-twice 7)`), ['T', '7', '8', '7']);
});

test('generic keyword union is validated before dispatch and does not rewrite the rest list', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(defgeneric f (x &key a))
    (defparameter *seen* nil)
    (defmethod f :before ((x integer) &key a b) (push b *seen*))
    (defparameter *method* (defmethod f (x &rest args &key a) (values args a)))
    (values (multiple-value-list (f 3 :a 1 :b 7 :a 8)) *seen*
            (handler-case (f 'other :b 2) (error () :bad))
            (multiple-value-list (function-keywords *method*)))`),
    ['((:A 1 :B 7 :A 8) 1)', '(7)', ':BAD', '((:A) NIL)']);
  assert.throws(() => run('(defmethod f (x &key b) b)'), /keyword/);
  assert.throws(() => run('(defmethod f (x) nil)'), /incongruent/);
});

test('lexical next methods retain old ordered methods and arguments after redefinition and collection', t => {
  const { session, run } = fixture(true);
  t.after(() => session.close());
  session.evaluate(`(let ((v (list :old))) (defmethod retain (x) (values v x)))
    (defmethod retain ((x cons)) (values #'call-next-method #'next-method-p))
    (defvar *next* (retain (list :original)))
    (defmethod retain (x) :changed)`);
  assert.deepEqual(run('(funcall *next*)'), ['(:OLD)', '(:ORIGINAL)']);
  assert.deepEqual(run(`(handler-case (funcall *next* (list :new)) (error () :changed-set))`), [':CHANGED-SET']);
});

test('inline methods, canonical writer names and load-time lexical captures', t => {
  const compiler = new Session(), { session, run } = fixture();
  t.after(() => { compiler.close(); session.close(); });
  session.load(compiler.compile(`(let ((increment 4))
      (defgeneric increase (n) (:method ((x integer)) (+ x increment))))
    (defmethod increase ((x string)) (length x))
    (defmethod (setf value) (v (x cons)) (setf (car x) v))`));
  assert.deepEqual(run(`(let ((a (list 0))) (setf (value a) 3)
    (values (increase (car a)) (increase "five")))`), ['7', '4']);
  assert.deepEqual(run(`(defgeneric increase (n) (:method (x) :base))
    (values (increase 3) (increase "five"))`), [':BASE', '4']);
});

test('every entry follows the selected method list, even when its own binding is replaced', t => {
  const { session, run } = fixture(true);
  t.after(() => session.close());
  assert.deepEqual(run(`(defmethod rev (x) (list :old x))
    (defmethod rev :before ((x integer)) (defmethod rev (x) (list :new x)))
    (values (rev 1) (rev 2))`), ['(:OLD 1)', '(:NEW 2)']);
  assert.deepEqual(run(`(defgeneric missing (x))
    (defmethod no-applicable-method ((gf (eql #'missing)) &rest args)
      (values :none (car args)))
    (defmethod missing ((x integer)) (call-next-method))
    (defmethod no-next-method ((gf (eql #'missing)) method &rest args)
      (values :last (eq method (find-method gf nil (list (find-class 'integer)))) (car args)))
    (values (multiple-value-list (missing :x)) (multiple-value-list (missing 9)))`),
    ['(:NONE :X)', '(:LAST T 9)']);
  assert.deepEqual(run(`(defmethod boundary (x) :base)
    (defmethod boundary ((x (eql :a))) (call-next-method :b))
    (handler-case (boundary :a) (error () :changed))`), [':CHANGED']);
  assert.deepEqual(run(`(defmethod early (x) (throw 'done (values x :stop)))
    (defmethod early :after (x) (error "must skip"))
    (catch 'done (early 8))`), ['8', ':STOP']);
});

test('recursive generic calls redirect through the same explicit stack as DEFUN', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  const n = 16384; // Same recursion test and stack depth as session.test.ts.
  assert.deepEqual(run(`(defmethod descend ((x integer)) (1+ (descend (1- x))))
                        (defmethod descend ((x (eql 0))) 0)
                        (descend ${n})`), [String(n)]);
  assert.equal(session.describe().maximumDepth, n + 2);
});
