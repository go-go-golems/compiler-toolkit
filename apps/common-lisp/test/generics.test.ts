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
    const fallback = table.builtin(name, [w.types.requireClass(w.t)], () => [w.nil]);
    assert.equal(table.overridden(name, [x], fallback), false);
    const word = h.string('traced');
    const capture = machine.binder((held, args) => [held, ...args], 'DESCRIBE-WORD');
    const original = table.builtin(name, [integer], capture(word));
    const fn = machine.fn(name);
    h.scope(keep => {
      keep(original);
      assert.equal(table.overridden(name, [x], fallback), true);
      assert.equal(table.overridden(name, [x], [original, fallback]), false);
      assert.equal(table.overridden(name, [w.nil], fallback), false);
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
      assert.equal(table.overridden(name, [x], fallback), false);
    });
    const restOnly = w.intern('FORWARD');
    table.builtin(restOnly, [w.types.requireClass(w.t)], args => args, { rest: true });
    table.builtin(restOnly, [integer], args => args, { keys: [w.keyword('ACCEPTED')] });
    assert.throws(() => table.call(restOnly, [x, w.keyword('EXTRA'), x]), /unknown keyword argument/);
    assert.deepEqual(table.call(restOnly, [x, w.keyword('ACCEPTED'), x]), [x, w.keyword('ACCEPTED'), x]);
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

test('a rest argument list becomes keyword syntax only for calls with an applicable key declaration', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(defgeneric route-arg (x &rest args))
    (defmethod route-arg ((x integer) &rest args) args)
    (route-arg 1 42)`), ['(42)']);
  assert.deepEqual(run(`(defmethod route-arg ((x string) &key foo) foo)
    (values (route-arg 1 42) (route-arg "s" :foo 9) (route-arg 1 42 7 6))`),
    ['(42)', '9', '(42 7 6)']);
  assert.deepEqual(run(`(defmethod route-arg :before ((x integer) &key bar) nil)
    (values (route-arg 1 :bar 7)
            (handler-case (route-arg 1 42) (error () :odd))
            (handler-case (route-arg 1 :foo 9) (error () :unknown)))`),
    ['(:BAR 7)', ':ODD', ':UNKNOWN']);
  assert.deepEqual(run(`(defmethod route-arg :before ((x integer) &rest args) nil)
    (route-arg 1 42)`), ['(42)']);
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

test('built-in operators preserve ordering, evaluation control and around behavior', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(defvar *calls* nil)
    (defgeneric any-match (x) (:method-combination or))
    (defmethod any-match or (x) (error "not reached"))
    (defmethod any-match or ((x integer)) (push x *calls*) :hit)
    (defmethod any-match :around (x) (values (call-next-method (1+ x)) :after))
    (values (multiple-value-list (any-match 3)) *calls*)`), ['(:HIT :AFTER)', '(4)']);
  assert.deepEqual(run(`(defgeneric collect-tags (x) (:method-combination list :most-specific-last))
    (defmethod collect-tags list ((x integer)) :integer)
    (defmethod collect-tags list (x) :any)
    (collect-tags 1)`), ['(:ANY :INTEGER)']);
  assert.deepEqual(run(`(define-method-combination collect-singly :operator list :identity-with-one-argument t)
    (defgeneric collect-value (x) (:method-combination collect-singly))
    (defmethod collect-value collect-singly (x) (values x 9))
    (collect-value 1)`), ['1', '9']);
});

test('long method combination projects actual arguments into lexical generated code', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(let ((prefix :prefix))
    (define-method-combination chain (&optional (order :most-specific-first))
      ((around (:around)) (primary () :required t :order order))
      (:arguments &whole all a &optional (b 9 bp) &rest more &key x &aux (z (+ a b)))
      (:generic-function gf)
      (let ((value \`(list ',prefix ,a ,b ,bp ,z ,x ,more ,all
                       ,(eq gf #'long-example)
                       (call-method ,(car primary) ,(cdr primary)))))
        (if around
            \`(call-method ,(car around) (,@(cdr around) (make-method ,value)))
            value))))
    (defgeneric long-example (a &optional b &key x) (:method-combination chain))
    (defmethod long-example (a &optional b &key x) a)
    (defmethod long-example ((a integer) &optional b &key x) (1+ (call-next-method)))
    (defmethod long-example :around (a &optional b &key x) (call-next-method))
    (values (long-example 4) (long-example 2 3 :x 7))`),
    ['(:PREFIX 4 9 NIL 13 NIL NIL (4) T 5)', '(:PREFIX 2 3 T 5 7 (:X 7) (2 3 :X 7) T 3)']);
});

test('short and long definitions relocate into a fresh receiving world', t => {
  const compiler = new Session(), { session, run } = fixture(true);
  t.after(() => { compiler.close(); session.close(); });
  session.load(compiler.compile(`(define-method-combination collect-using :operator list :documentation "Group them")
    (defgeneric simple (a) (:method-combination collect-using))
    (defmethod simple collect-using (x) x)
    (defun collect-all (q) (eq (car q) :tag))
    (define-method-combination vectorize ()
      ((head (:before * . *)) (middle collect-all :required t) (tail *))
      (declare (optimize speed))
      \`(vector ,@(loop for m in (append head middle tail) collect \`(call-method ,m))))
    (defgeneric composite (x) (:method-combination vectorize))
    (defmethod composite :tag ((x integer)) (simple x))
    (defmethod composite :before a b ((x number)) :marker)
    (defmethod composite (x) :last)`));
  assert.deepEqual(run("(documentation 'collect-using 'method-combination)"), ['"Group them"']);
  assert.deepEqual(run('(composite 42)'), ['#(:MARKER (42) :LAST)']);
  assert.deepEqual(run('(handler-case (composite :a) (error () :required))'), [':REQUIRED']);
});

test('before and after methods use VM frames and keep each primary packet', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  const n = 16384; // Same depth as the primary-only check.
  assert.deepEqual(run(`(defvar *arrivals* 0) (defvar *returns* 0)
    (defmethod down :before (x) (incf *arrivals*))
    (defmethod down :after (x) (incf *returns*) (values))
    (defmethod down ((x integer)) (down (1- x)))
    (defmethod down ((x (eql 0))) (values :done :second))
    (values (multiple-value-list (down ${n})) *arrivals* *returns*)`),
    ['(:DONE :SECOND)', String(n + 1), String(n + 1)]);
  assert.equal(session.describe().maximumDepth, 1 + 2 * (n + 1)); // Top level, series and primary per call.
});

test('a saved continuation keeps a detached generic alive only while referenced', t => {
  const { session, run } = fixture(true);
  t.after(() => session.close());
  const h = session.world.heap;
  const [method] = session.evaluate('(let ((x (list :before))) (defmethod preserve (n) (values x n)))');
  const [fn] = session.evaluate("#'preserve");
  session.evaluate(`(defmethod preserve ((n integer)) #'call-next-method)
    (defvar *saved* (preserve 4))
    (defmethod preserve (n) :after)
    (fmakunbound 'preserve)`);
  h.collect();
  assert(h.alive(method) && h.alive(fn));
  assert.deepEqual(run('(funcall *saved*)'), ['(:BEFORE)', '4']);
  session.evaluate('(setq *saved* nil)');
  h.collect();
  assert(!h.alive(method) && !h.alive(fn));
  h.verify();
});

test('qualifier agreement is EQUAL and omitted next lists signal CONTROL-ERROR', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  assert.deepEqual(run(`(define-method-combination tagged ()
      ((methods ("tag") :required t))
      \`(call-method ,(first methods)))
    (defgeneric note (x) (:method-combination tagged))
    (defmethod note "tag" (x) :old)
    (defmethod note "tag" (x)
      (values (next-method-p) (handler-case (call-next-method) (control-error () :unavailable))))
    (let ((m (find-method #'note (list (copy-seq "tag")) (list (find-class t)))))
      (values (method-qualifiers m) (length (compute-applicable-methods #'note '(1)))
              (multiple-value-list (note 1))))`), ['("tag")', '1', '(NIL :UNAVAILABLE)']);
});

test('nested MAKE-METHOD uses the replacement arguments at the inner CALL-METHOD', t => {
  const { session, run } = fixture(true);
  t.after(() => session.close());
  assert.deepEqual(run(`(define-method-combination nest ()
      ((around (:around)) (primary ()))
      \`(call-method ,(car around) ((make-method (call-method ,(car primary))))))
    (defgeneric wrapper (x) (:method-combination nest))
    (defmethod wrapper (x) (values :got x))
    (defmethod wrapper :around (x) #'call-next-method)
    (defvar *k* (wrapper 7))
    (values (multiple-value-list (funcall *k* 10))
            (multiple-value-list (funcall *k*)))`), ['(:GOT 10)', '(:GOT 7)']);
});

test('method groups describe ambiguous roles and reject unassigned qualifiers', t => {
  const { session, run } = fixture();
  t.after(() => session.close());
  session.evaluate(`(define-method-combination specific ()
      ((main (:first) (:second) :description "role ~S"))
      \`(call-method ,(first main)))
    (defgeneric candidate (x) (:method-combination specific))
    (defmethod candidate :first ((x integer)) :one)
    (defmethod candidate :second ((x integer)) :two)
    (defmethod candidate :other ((x string)) :other)`);
  assert.throws(() => run('(candidate 1)'), /ambiguous order.*role :/);
  assert.throws(() => run('(candidate "a")'), /INVALID-METHOD-ERROR.*no group matches qualifiers.*:OTHER/);
  assert.throws(() => run(`(define-method-combination deny ()
      ((all *)) (method-combination-error "denied ~D" (length all)))
    (defgeneric rejected (x) (:method-combination deny))
    (defmethod rejected (x) x)
    (rejected 3)`), /METHOD-COMBINATION-ERROR.*denied 1/);
});
