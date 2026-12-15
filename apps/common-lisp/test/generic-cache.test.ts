import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, mode: 'last' | 'direct' = 'last') {
  const world = new World(new Heap({ stress: true, verify: true }));
  const session = new Session(world);
  t.after(() => session.close());
  const dispatch = session.dispatch().policy(mode);
  const show = printer(world);
  const run = (source: string) => session.evaluate(source, 'dispatch.lisp').map(x => show.print(x));
  return { world, session, dispatch, run };
}

test('selection hits compare class and matched EQL specializers but use the current values', t => {
  for (const mode of ['last', 'direct'] as const) {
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
    assert.equal(stats.hits, mode === 'last' ? 3 : 0);
    assert.equal(stats.comparisons, stats.misses * 4);
    assert.equal(stats.retained, mode === 'last' ? 1 : 0);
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
