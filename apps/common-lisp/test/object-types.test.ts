import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';
import { Machine } from '../src/world/machine.ts';

const stress = () => new World(new Heap({ verify: true, stress: true }));

test('both precedence domains honor parent order, diamonds, ties and cycles', () => {
  const w = stress(), t = w.types;
  assert.equal(w.heap.collect().objects, 0);
  t.bootstrap();
  const [a, b, c, d, e, f, x, y] = 'ABCDEFXY'.split('').map(k => w.intern(k));
  const ca = t.defineStandard(a, []), cb = t.defineStandard(b, [a]), cc = t.defineStandard(c, [a]);
  const cd = t.defineStandard(d, [b, c]);
  const root = t.requireClass(w.cl('STANDARD-OBJECT')), top = t.requireClass(w.t);
  assert.deepEqual(t.classPrecedence(cd), [cd, cb, cc, ca, root, top]);
  const ce = t.defineStandard(e, []);
  assert.equal(t.defineStandard(c, [e]), cc);
  assert.deepEqual(t.classPrecedence(cd), [cd, cb, ca, cc, ce, root, top]);
  const cf = t.defineStandard(f, [c, b]);
  assert.throws(() => t.defineStandard(x, [d, f]), /inconsistent class precedence/);
  assert.throws(() => t.defineStandard(e, [f]), /inconsistent class precedence/);
  assert.throws(() => t.defineStandard(y, [a, a]), /duplicate direct superclass/);
  assert.deepEqual(t.classPrecedence(cf), [cf, cc, ce, cb, ca, root, top]);
});

test('a forward name resolves once, detached identities and existing subtype edges survive collection', () => {
  const w = stress(), h = w.heap, t = w.types;
  t.bootstrap();
  const a = w.intern('A'), b = w.intern('B'), c = w.intern('C');
  const derived = t.defineStandard(b, [a]);
  assert.equal(t.classResolved(derived), false);
  assert.throws(() => t.classPrecedence(derived), /unresolved superclass A/);
  h.collect();
  const base = t.defineStandard(a, []);
  assert.equal(t.classResolved(derived), true);
  assert.equal(t.classPrecedence(derived)[1], base);
  h.scope(keep => {
    const receiver = keep(h.allocate('record', [t.instanceTag, derived]));
    t.bindClass(a, w.nil);
    t.bindClass(b, w.nil);
    h.collect();
    assert.equal(t.classOf(receiver), derived);
    assert.equal(t.typeOf(receiver), derived);
    assert(t.matches(receiver, base));
    assert(t.matches(receiver, w.cl('STANDARD-OBJECT')));
    assert.equal(t.subtype(derived, base), 'yes');
    const replacement = t.defineStandard(a, []);
    assert.notEqual(base, replacement);
    assert.equal(t.classPrecedence(derived)[1], base);
    assert(!t.matches(receiver, a));
    t.bindClass(c, derived);
    assert(t.matches(receiver, c));
    assert.equal(t.className(derived), b);
    t.setClassName(derived, c);
    assert.equal(t.typeOf(receiver), c);
    t.bindClass(c, w.nil);
  });
  h.collect();
  assert(!h.alive(base));
  assert(!h.alive(derived));
});

test('class objects, type algebra, condition ancestry and nominal structures agree', t => {
  const s = new Session(stress()), w = s.world;
  t.after(() => s.close());
  const show = printer(w);
  const run = (form: string) => s.evaluate(form).map(x => show.print(x));
  assert.deepEqual(run(`
    (defstruct point x)
    (define-condition test-error (error) ())
    (let ((e (make-condition 'test-error)) (p (make-point)))
      (values (eq (class-of e) (find-class 'test-error))
              (typep e (find-class 'error))
              (eq (class-of p) (find-class 'point))
              (typep p (find-class 'structure-object))
              (typep 42 (find-class 'integer))
              (typep 3/2 (find-class 'integer))
              (typep (find-class 'point) (find-class 'class))
              (class-name (class-of (find-class 'class)))
              (class-name (class-of :key))
              (find-class 'boolean nil)
              (subtypep (find-class 'integer) (find-class 'real))))`),
    ['T', 'T', 'T', 'T', 'T', 'NIL', 'T', 'STANDARD-CLASS', 'SYMBOL', 'NIL', 'T']);
  for (const order of [
    ['VECTOR', 'ARRAY', 'SEQUENCE', 'T'],
    ['READER-ERROR', 'PARSE-ERROR', 'STREAM-ERROR', 'ERROR', 'SERIOUS-CONDITION', 'CONDITION', 'STANDARD-OBJECT', 'T'],
    ['SIMPLE-ERROR', 'SIMPLE-CONDITION', 'ERROR', 'SERIOUS-CONDITION', 'CONDITION', 'STANDARD-OBJECT', 'T'],
    ['SIMPLE-WARNING', 'SIMPLE-CONDITION', 'WARNING', 'CONDITION', 'STANDARD-OBJECT', 'T'],
  ]) {
    const expected = order.map(name => w.types.requireClass(w.cl(name)));
    assert.deepEqual(w.types.classPrecedence(expected[0]), expected);
  }
  const top = w.types.requireClass(w.t);
  for (const name of ['T', 'SYMBOL', 'NULL', 'VECTOR', 'SIMPLE-BIT-VECTOR', 'SIMPLE-BASE-STRING',
    'STANDARD-GENERIC-FUNCTION', 'CLASS', 'STANDARD-CLASS', 'READER-ERROR', 'SIMPLE-TYPE-ERROR']) {
    const cls = w.types.requireClass(w.cl(name)), order = w.types.classPrecedence(cls);
    assert.equal(order[0], cls);
    assert.equal(order[order.length - 1], top);
    assert.equal(new Set(order).size, order.length);
  }
});

test('a captured host entry may redirect without retaining a fresh host callback per closure', () => {
  const w = stress(), m = new Machine(w);
  try {
    const bind = m.binder((fn, args) => ({ fn, args }));
    const before = m.describe().primitives;
    w.heap.scope(keep => {
      let fn = w.cl('VALUES');
      for (const value of [w.nil, w.t, w.cl('VALUES')]) {
        fn = keep(bind(fn));
        assert.deepEqual(m.call(fn, [value, w.t]), [value, w.t]);
      }
    });
    assert.equal(m.describe().primitives, before);
  } finally { m.close(); }
});

test('a redirect holds its new target and arguments across allocations until the callee takes ownership', () => {
  const w = stress(), h = w.heap, m = new Machine(w);
  try {
    let target: bigint | undefined;
    const forward = m.binder((capture, args) => {
      h.collect();
      assert(target !== undefined && h.alive(target));
      assert.equal(h.text(capture), 'captured');
      assert.equal(h.text(args[0]), 'fresh');
      return [args[0]];
    });
    const start = m.binder(() => h.scope(keep => {
      target = keep(forward(h.string('captured')));
      return { fn: target, args: [h.string('fresh')] };
    }));
    assert.equal(h.text(m.call(start(w.nil), [])[0]), 'fresh');
    h.collect();
    assert(target !== undefined && !h.alive(target));
  } finally { m.close(); }
});

test('metaclasses distinguish callable and method records from extensible stream instances', t => {
  const s = new Session();
  t.after(() => s.close());
  const out = printer(s.world);
  const run = (form: string) => s.evaluate(form).map(w => out.print(w));
  assert.deepEqual(run(`
    (defgeneric label (item))
    (defmethod label ((item generic-function)) :generic)
    (defmethod label ((item standard-method)) :method)
    (defmethod label ((item standard-generic-function)) :specific)
    (let* ((gf (function label))
           (cls (class-of gf))
           (method (find-method gf nil (list cls))))
      (values (class-name cls)
              (class-name (class-of cls))
              (class-name (class-of (class-of method)))
              (typep gf 'function)
              (typep gf 'generic-function)
              (label gf) (label method)
              (class-name (class-of (find-class 'stream)))
              (subtypep (class-of cls) 'standard-class)))`),
    ['STANDARD-GENERIC-FUNCTION', 'BUILT-IN-CLASS', 'BUILT-IN-CLASS', 'T', 'T', ':SPECIFIC', ':METHOD',
      'STANDARD-CLASS', 'NIL']);
  for (const name of ['generic-function', 'standard-generic-function', 'method', 'standard-method', 'method-combination'])
    assert.deepEqual(run(`(handler-case (defclass derived (${name}) ()) (error () :restricted))`), [':RESTRICTED']);
  assert.deepEqual(run(`(defclass my-stream (stream) ((data :initform 7)))
    (let ((s (make-instance 'my-stream))) (values (typep s 'stream) (slot-value s 'data)))`), ['T', '7']);
});
