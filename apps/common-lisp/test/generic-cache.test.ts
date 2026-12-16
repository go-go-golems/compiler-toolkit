import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, mode: 'last' | 'two' | 'direct' = 'last') {
  const world = new World(new Heap({ stress: true, verify: true }));
  const session = new Session(world);
  t.after(() => session.close());
  const dispatch = session.dispatch().policy(mode);
  const show = printer(world);
  const run = (source: string) => session.evaluate(source, 'dispatch.lisp').map(x => show.print(x));
  return { world, session, dispatch, run };
}

test('selection hits compare class and matched EQL specializers but use the current values', t => {
  for (const mode of ['last', 'two', 'direct'] as const) {
    const { session, dispatch, run } = fixture(t, mode);
    session.evaluate(`
      (defgeneric query (x tag &key))
      (defmethod query ((x integer) tag &key (other 1)) (values tag (+ x other)))
      (defmethod query ((x integer) (tag (eql :raw)) &key (factor 1)) (* x factor))
      (defmethod query ((x (eql (ash 1 75))) tag &key) :big)
      (defmethod query (x tag &key) :other)`);
    dispatch.clear();
    assert.deepEqual(run(`(list (query 5 :raw :factor 2) (query 6 :raw :factor 3)
        (multiple-value-list (query 7 :scaled :other 2))
        (multiple-value-list (query 8 :normal :other 1))
        (query (expt 2 75) :normal) (query (1+ (1- (expt 2 75))) :scaled)
        (query 4.0 :raw) (query 4 :raw))`), ['(10 18 (:SCALED 9) (:NORMAL 9) :BIG :BIG :OTHER 4)']);
    const stats = dispatch.describe();
    assert.equal(stats.hits + stats.misses, 8);
    assert.equal(stats.hits, mode === 'direct' ? 0 : 3);
    assert.equal(stats.comparisons, stats.misses * 4);
    assert.equal(stats.retained, { direct: 0, last: 1, two: 2 }[mode]);
    assert.deepEqual(run(`(handler-case (query 9 :raw :absent 2)
      (program-error () :rejected))`), [':REJECTED']);
    assert.deepEqual(run('(values (query 4 :raw :other 2) (query 4 :raw :absent 2 :allow-other-keys t))'), ['4', '4']);
  }
});

test('an unmatched argument is never a cache root, even with identity specializers', t => {
  const { world, session, dispatch, run } = fixture(t);
  session.evaluate(`(defparameter *key* (copy-seq "same"))
    (defmethod check-key ((x (eql *key*))) :identical)
    (defmethod check-key ((x string)) :distinct)`);
  const [temporary] = session.evaluate('(defparameter *tmp* (copy-seq *key*)) *tmp*');
  assert.deepEqual(run('(values (check-key *key*) (check-key *tmp*) (check-key (copy-seq *key*)))'),
    [':IDENTICAL', ':DISTINCT', ':DISTINCT']);
  run('(makunbound \'*tmp*)');
  world.heap.collect();
  assert.ok(!world.heap.alive(temporary));
  assert.ok(dispatch.describe().hits > 0);
  assert.deepEqual(run('(check-key *key*)'), [':IDENTICAL']);
});

test('method replacement, removal, changes to class precedence and recursive calls invalidate selection', t => {
  const { session, dispatch, run, world } = fixture(t);
  session.evaluate(`
    (defclass first-kind () ()) (defclass second-kind () ())
    (defclass ancestor (first-kind second-kind) ())
    (defclass descendant (ancestor) ())
    (defparameter *target* (make-instance 'descendant))
    (defgeneric classify (a))
    (defmethod classify ((a first-kind)) :first)
    (defmethod classify ((a second-kind)) :second)
    (defun twice () (values (classify *target*) (classify *target*)))`);
  dispatch.clear();
  assert.deepEqual(run('(twice)'), [':FIRST', ':FIRST']);
  assert.equal(dispatch.describe().hits, 1);
  session.evaluate('(defclass ancestor (second-kind first-kind) ())');
  world.heap.collect();
  assert.deepEqual(run('(twice)'), [':SECOND', ':SECOND']);
  session.evaluate('(defparameter *saved* (defmethod classify ((a second-kind)) :replacement))');
  assert.deepEqual(run('(twice)'), [':REPLACEMENT', ':REPLACEMENT']);
  session.evaluate("(remove-method #'classify *saved*)");
  assert.deepEqual(run('(twice)'), [':FIRST', ':FIRST']);
  assert.equal(dispatch.describe().invalidations, 3);
  // An active invocation holds its own next methods. Nested dispatch may
  // update the same entry without rewriting that invocation's selection.
  assert.deepEqual(run(`
    (defmethod classify ((a (eql :inner))) :other)
    (defmethod classify ((a ancestor))
      (let ((value (classify :inner)))
        (list value (call-next-method))))
    (twice)`), ['(:OTHER :FIRST)', '(:OTHER :FIRST)']);
});

test('compiled effective methods survive collection while valid and use new combination definitions', t => {
  const { world, session, dispatch, run } = fixture(t);
  session.evaluate(`
    (define-method-combination collect-steps :operator list)
    (defgeneric composed (arg) (:method-combination collect-steps))
    (defmethod composed collect-steps ((arg number)) arg)
    (defmethod composed collect-steps (arg) :fallback)`);
  dispatch.clear();
  assert.deepEqual(run('(composed 1)'), ['(1 :FALLBACK)']);
  world.heap.collect();
  assert.deepEqual(run('(composed 2)'), ['(2 :FALLBACK)']);
  assert.equal(dispatch.describe().hits, 1);
  session.evaluate('(define-method-combination collect-steps :operator vector)');
  world.heap.collect();
  assert.equal(dispatch.describe().retained, 0);
  assert.deepEqual(run('(composed 3)'), ['#(3 :FALLBACK)']);
  assert.equal(dispatch.describe().invalidations, 1);
  const fn = world.symbol(world.intern('COMPOSED')).function.get();
  run("(fmakunbound 'composed)");
  world.heap.collect();
  assert.equal(world.heap.alive(fn), false);
  assert.equal(dispatch.describe().retained, 0);
});

test('a long effective method is shared by class, never by actual argument value or supplied optionals', t => {
  const { session, world, dispatch, run } = fixture(t);
  session.evaluate(`
    (define-method-combination call-record ()
       ((entries () :required t))
       (:arguments a &optional (b 99 supplied))
       \`(list ,a ,b ,supplied (call-method ,(car entries))))
    (defgeneric record-call (a &optional b) (:method-combination call-record))
    (defmethod record-call ((a integer) &optional (b 3)) (+ a b))`);
  dispatch.clear();
  assert.deepEqual(run('(record-call 1)'), ['(1 99 NIL 4)']);
  world.heap.collect();
  assert.deepEqual(run('(record-call 2 8)'), ['(2 8 T 10)']);
  assert.equal(dispatch.describe().hits, 1);
  session.evaluate('(defmethod record-call ((a integer) &optional (b 3)) (- a b))');
  world.heap.collect();
  assert.deepEqual(run('(record-call 1)'), ['(1 99 NIL -2)']);
  assert.equal(dispatch.describe().invalidations, 1);
});

test('a second selection reuses alternating classes and EQL matches but a third key evicts', t => {
  const { session, dispatch, run } = fixture(t, 'two');
  session.evaluate(`
    (defmethod route ((x number)) 1)
    (defmethod route ((x (eql :special))) 2)
    (defmethod route (x) 3)`);
  function check(input: string, expected: string, hits: number, misses: number, replacements: number) {
    dispatch.clear();
    assert.deepEqual(run(input), [expected]);
    const stats = dispatch.describe();
    assert.equal(stats.hits, hits);
    assert.equal(stats.misses, misses);
    assert.equal(stats.comparisons, misses * 3);
    assert.equal(stats.replacements, replacements);
    assert.equal(stats.retained, 2);
  }
  // The shortest alternating traces that show reuse of both keys.
  check('(list (route 1) (route :a) (route 2) (route :b))', '(1 3 1 3)', 2, 2, 0);
  check('(list (route :a) (route :special) (route :b) (route :special))', '(3 2 3 2)', 2, 2, 0);
  // Two complete rotations through a working set larger than the cache.
  check('(list (route 1) (route :a) (route :special) (route 2) (route :b) (route :special))',
    '(1 3 2 1 3 2)', 0, 6, 4);
  // Accessing the older key promotes it, so the third key evicts :a.
  check('(list (route 1) (route :a) (route 2) (route :special) (route 3))', '(1 3 1 2 1)', 2, 3, 1);
});

test('two effective plans own their literals only until eviction, invalidation or retirement', t => {
  const { world, session, dispatch, run } = fixture(t, 'two');
  session.evaluate(`
    (define-method-combination fresh-mark ()
      ((methods ()))
      (let ((mark (list :original)))
        \`(values ',mark (call-method ,(first methods)))))
    (defgeneric mark (x) (:method-combination fresh-mark))
    (defmethod mark (x) x)`);
  dispatch.clear();
  const [a] = session.evaluate('(mark 1)');
  const [b] = session.evaluate('(mark :x)');
  const [a2, arg] = session.evaluate('(mark 2)');
  assert.equal(a2, a);
  assert.notEqual(a, b);
  assert.equal(world.heap.integerValue(arg), 2n);
  const [c] = session.evaluate("(mark '(x))");
  run('nil');
  const alive = (...values: bigint[]) => {
    world.heap.collect();
    return values.map(x => world.heap.alive(x));
  };
  assert.deepEqual(alive(a, b, c), [true, false, true]);
  assert.equal(dispatch.describe().replacements, 1);
  session.evaluate(`(define-method-combination fresh-mark ()
    ((methods ())) (let ((mark (list :updated))) \`',mark))`);
  assert.deepEqual(alive(a, c), [false, false]);
  assert.equal(dispatch.describe().retained, 0);
  const [d] = session.evaluate('(mark 3)');
  const [e] = session.evaluate('(mark :y)');
  assert.equal(dispatch.describe().invalidations, 1);
  assert.deepEqual(run('(mark 4)'), ['(:UPDATED)']);
  assert.deepEqual(alive(d, e), [true, true]);
  run("(fmakunbound 'mark)");
  assert.deepEqual(alive(d, e), [false, false]);
  assert.equal(dispatch.describe().retained, 0);
});

test('an effective generator can evict its own selection without replacing either nested plan', t => {
  const { session, dispatch, run, world } = fixture(t, 'two');
  session.evaluate(`
    (defvar *nested* nil)
    (define-method-combination visit ()
      ((methods ()))
      (:generic-function gf)
      (unless *nested*
        (let ((*nested* t))
          (funcall gf :nested)
          (funcall gf '(nested))))
      \`(list ,*nested* (call-method ,(first methods))))
    (defgeneric visit-key (x) (:method-combination visit))
    (defmethod visit-key ((x integer)) :integer)
    (defmethod visit-key ((x symbol)) :symbol)
    (defmethod visit-key ((x cons)) :cons)`);
  dispatch.clear();
  assert.deepEqual(run('(visit-key 1)'), ['(NIL :INTEGER)']);
  world.heap.collect();
  assert.deepEqual(run("(values (visit-key :again) (visit-key '(again)))"), ['(T :SYMBOL)', '(T :CONS)']);
  const { hits, misses, replacements, retained } = dispatch.describe();
  assert.deepEqual([hits, misses, replacements, retained], [2, 3, 1, 2]);
});

test('new sessions start with the experimentally selected two-entry policy', t => {
  const session = new Session();
  t.after(() => session.close());
  const dispatch = session.dispatch();
  assert.equal(dispatch.describe().mode, 'two');
  session.evaluate(`(defmethod tags ((x symbol)) :symbol)
                    (defmethod tags ((x integer)) :integer)`);
  dispatch.clear();
  session.evaluate('(list (tags 1) (tags :a) (tags 2) (tags :b))');
  const { hits, misses, retained } = session.describe().dispatch;
  assert.deepEqual([hits, misses, retained], [2, 2, 2]);
});

test('dispatch controls have passive contextual help and keep selection private', t => {
  const { session, dispatch, run } = fixture(t, 'two');
  run('(defmethod mark ((x integer)) x) (mark 1) (mark 2)');
  const before = dispatch.describe();
  assert.match(dispatch.help().detail!, /two most recent/);
  assert.deepEqual(session.describe().dispatch, before);
  assert.match(dispatch.policy('direct').help().detail!, /every call/);
  let requests = 0;
  const control = dispatch.doc(({ params, fn }) => {
    requests++;
    return { summary: [params.mode, fn ?? 'all'].join('/') };
  }).policy('last');
  assert.equal(requests, 0);
  assert.equal(control.help().summary, 'last/all');
  assert.equal(control.help({ fn: 'MARK' }).summary, 'last/MARK');
  assert.equal(control.describe().hits, 0);
  assert.equal(control.describe().misses, 0);
  if (false) {
    // @ts-expect-error Only explicit lookup policies are supported.
    control.policy('many');
    // @ts-expect-error Chaining keeps the selector internal.
    control.select;
  }
});

test('plan lifetime follows the actual receiver hierarchy across slot and ancestor edits', t => {
  const { session, world, dispatch, run } = fixture(t, 'two');
  session.evaluate(`
    (defclass first-choice () ()) (defclass second-choice () ())
    (defclass root-choice (first-choice second-choice) ())
    (defclass concrete (root-choice) ())
    (defclass neighbor-choice (first-choice) ())
    (defparameter *receiver* (make-instance 'concrete))
    (defparameter *inits* 0)
    (define-method-combination stamped ()
      ((ordered ()))
      (let ((stamp (list :compiled)))
        \`(values ',stamp (call-method ,(first ordered)))))
    (defgeneric choose (x) (:method-combination stamped))
    (defmethod choose ((x first-choice)) :first)
    (defmethod choose ((x second-choice)) :second)`);
  dispatch.clear();
  const [stamp, answer] = session.evaluate('(choose *receiver*)');
  assert.equal(answer, world.keyword('FIRST'));
  // The stamp is a fresh literal retained by the effective method. No
  // Lisp variable or result packet holds it after the edit.
  session.evaluate('(defclass neighbor-choice (second-choice) ())');
  world.heap.collect();
  assert.ok(world.heap.alive(stamp));
  const before = dispatch.describe();
  assert.deepEqual(dispatch.describe(), before);
  assert.equal(session.evaluate('(choose *receiver*)')[0], stamp);
  assert.equal(dispatch.describe().hits, before.hits + 1);
  session.evaluate("(defclass concrete (root-choice) ((x :initform (incf *inits*))))");
  assert.deepEqual(run("(list *inits* (slot-value *receiver* 'x) *inits*)"), ['(0 1 1)']);
  assert.equal(session.evaluate('(choose *receiver*)')[0], stamp);

  // Neither method mentions root-choice. The change to its local order
  // must still invalidate the choice for its descendant before another call.
  session.evaluate('(defclass root-choice (second-choice first-choice) ())');
  world.heap.collect();
  assert.ok(!world.heap.alive(stamp));
  const [later, second] = session.evaluate('(choose *receiver*)');
  assert.notEqual(later, stamp);
  assert.equal(second, world.keyword('SECOND'));
  assert.equal(dispatch.describe().invalidations, 1);
});

test('an earlier empty selection becomes applicable when an unmentioned ancestor acquires a base', t => {
  for (const mode of ['direct', 'two'] as const) {
    const { session, world, run } = fixture(t, mode);
    session.evaluate(`
      (defclass preferred () ())
      (defclass middle () ())
      (defclass tail-node (middle) ())
      (defparameter *receiver* (make-instance 'tail-node))
      (defmethod outcome ((x preferred)) :found)
      (defmethod no-applicable-method ((g (eql #'outcome)) &rest args) :missing)`);
    const outcome = () => run('(values (outcome *receiver*) (outcome *receiver*))');
    assert.deepEqual(outcome(), [':MISSING', ':MISSING']);
    session.evaluate('(defclass middle (preferred) ())');
    world.heap.collect();
    assert.deepEqual(outcome(), [':FOUND', ':FOUND']);
    session.evaluate("(setf (find-class 'middle) nil) (defclass middle () ())");
    assert.deepEqual(outcome(), [':FOUND', ':FOUND']);
    session.evaluate('(defclass tail-node (middle) ())');
    assert.deepEqual(outcome(), [':MISSING', ':MISSING']);
  }
});

test('an escaped invocation owns its old method and argument through reentry and collection', t => {
  const { session, world, dispatch, run } = fixture(t, 'two');
  session.evaluate(`
    (defclass early () ())
    (defclass late () ())
    (defclass active (early) ())
    (defparameter *receiver* (make-instance 'active))
    (defparameter *saved* nil)
    (let ((kept (list :old)))
      (defmethod revisit ((x early) y) (values kept y)))
    (defmethod revisit ((x late) y) (values :new y))
    (defmethod revisit :around ((x active) y)
      (when (eq y :outer)
        (setf *saved* #'call-next-method)
        (defclass active (late) ())
        (return-from revisit (revisit x :inner)))
      (call-next-method))`);
  dispatch.clear();
  assert.deepEqual(run('(revisit *receiver* :outer)'), [':NEW', ':INNER']);
  session.evaluate('(defmethod revisit ((x early) y) :replaced)');
  world.heap.collect();
  const [held, argument] = session.evaluate('(funcall *saved*)');
  assert.equal(printer(world).print(held), '(:OLD)');
  assert.equal(argument, world.keyword('OUTER'));
  session.evaluate('(setf *saved* nil)');
  world.heap.collect();
  assert.ok(!world.heap.alive(held));
});
