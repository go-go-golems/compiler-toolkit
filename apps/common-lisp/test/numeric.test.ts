import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, Heap, native, printer, reader, Session, World } from '../src/index.ts';
import { web } from './native-web.ts';

const polynomial = '(defun polynomial (x y) (let ((square (* x x))) (+ square (* 2 y))))';
for (const [name, link] of [['WebAssembly', web], ['native', nativeWindow]] as const) {
  test(name + ' specialization agrees with bytecode across guards, effects, and replacement', () => {
    const reference = new Session();
    const s = new Session(new World(new Heap({ stress: true, verify: true }))).use(native(link));
    const show = (session: Session, source: string) => {
      const out = printer(session.world);
      return session.evaluate(source).map(word => out.print(word));
    };
    const check = (source: string) => assert.deepEqual(show(s, source), show(reference, source));
    try {
      check(polynomial);
      check("(defparameter *old* #'polynomial)");
      check('(polynomial 3 5)');
      assert.equal(s.describe().native.kernelHits, 1);
      check('(polynomial 1/2 1)');
      check('(polynomial 99999999999999999999 2)');
      check('(polynomial -4611686018427387904 0)');
      assert.equal(s.describe().native.kernelMisses, 3);
      check('(defparameter *seen* 0)');
      check('(polynomial (incf *seen*) 2)');
      check('(polynomial (incf *seen*) 1/3)');
      check('*seen*');
      assert.equal(s.describe().native.kernelHits, 2);
      assert.equal(s.describe().native.kernelMisses, 4);
      check('(polynomial -1.5f0 3/4)');
      check('(polynomial 2.25d0 1f0)');
      check('(polynomial #c(1 -2) #c(-4 7))');
      assert.equal(s.describe().native.kernelMisses, 7);
      check('(defun polynomial (x y) (- x y))');
      check('(values (polynomial 3 5) (funcall *old* 3 5))');
      assert.equal(s.describe().native.kernelHits, 4);
      check('(defun mutate (x) (incf *seen* x))');
      check('(mutate 7)');
      check('*seen*');
      assert.equal(s.describe().native.kernelHits, 4);
      check('(defun exact (x) x)');
      check('(exact 4611686018427387903)');
      assert.equal(s.describe().native.kernelHits, 5);
      assert.throws(() => s.evaluate('(exact)'), /too few/);
    } finally {
      s.close();
      reference.close();
    }
  });
}

test('an old and a new module both guard a redefined dependency on every entry', () => {
  const s = new Session().use(native(web));
  const w = s.world;
  const multiply = w.symbol(w.cl('*')).function;
  const original = w.retain(multiply.get());
  try {
    s.evaluate('(defun square (n) (* n n))');
    assert.deepEqual(s.evaluate('(square 5)'), [w.heap.integer(25n)]);
    multiply.set(w.symbol(w.cl('+')).function.get());
    assert.deepEqual(s.evaluate('(square 5)'), [w.heap.integer(10n)]);
    s.evaluate('(defun second-square (n) (* n n))');
    assert.deepEqual(s.evaluate('(second-square 6)'), [w.heap.integer(12n)]);
    assert.equal(s.describe().native.kernelMisses, 2);
    assert.equal(s.describe().native.misses, 2);
    multiply.set(original.get());
    assert.deepEqual(s.evaluate('(square 7)'), [w.heap.integer(49n)]);
    assert.equal(s.describe().native.kernelHits, 2);
  } finally {
    original.release();
    s.close();
  }
});

test('pool collection and explicit session closure release exactly the resources they own', () => {
  const closed: number[] = [];
  let next = 0;
  const backend = native((program, words) => {
    const id = next++;
    return { ...web(program, words), close: () => { closed.push(id); } };
  });
  const s = new Session();
  const h = s.world.heap;
  h.collect();
  const library = s.describe().programs;
  try {
    s.use(backend).evaluate('(defun f (x) (+ x 1))');
    s.use().evaluate("(defparameter *saved* #'f)");
    s.use(backend).evaluate('(defun f (x) (* x x))');
    h.collect();
    assert.equal(s.describe().programs - library, 2);
    assert.deepEqual(closed, []);
    s.use().evaluate('(setq *saved* nil)');
    h.collect();
    assert.equal(s.describe().programs - library, 1);
    assert.deepEqual(closed, [0]);
    const { linked, released, bytes, liveBytes } = s.describe().native;
    assert.equal(linked, 2);
    assert.equal(released, 1);
    assert(bytes > liveBytes && liveBytes > 0);
    s.evaluate('(list 9)');
  } finally {
    s.close();
    s.close();
  }
  assert.deepEqual(closed, [0, 1]);
  assert.equal(s.describe().native.liveBytes, 0);
  assert.throws(() => s.evaluate('1'), /closed/);
});

test('graph construction and description are passive, site selection is cached and the plan belongs to the graph', () => {
  const w = new World();
  const form = reader(w, '(defun sq (x) (* x x))');
  const events: string[] = [], decisions: string[] = [];
  let links = 0, help = 0;
  const backend = native((p, words) => { links++; return web(p, words); })
    .plan(mid.standard.derive('instrumented').observe(e => events.push(e.name)))
    .specialize(candidate => {
      decisions.push(candidate.kind);
      if (candidate.kind === 'kernel') candidate.kernel.operations.length = 0;
      return true;
    })
    .doc(ctx => { help++; return { summary: ctx.params.plan }; });
  const s = new Session(w).use(backend);
  try {
    const syntax = form.read()!;
    const g = backend.extend(bytecodeCompiler(w, syntax), w);
    assert.ok(g.stages().describe().every(stage => stage.runs === 0));
    assert.equal(help + links + decisions.length, 0);
    assert.equal(backend.help().summary, 'instrumented');
    assert.equal(help, 1);
    const k = g.get('kernel')!;
    const b = k.bound;
    assert.ok(b * b < 1n << 62n && (b + 1n) ** 2n >= 1n << 62n);
    backend.plan(mid.baseline);
    assert.ok(g.get('sites').functions[1].kernel);
    assert.equal(k.operations.length, 1);
    assert.equal(events.length, 0);
    assert.deepEqual(decisions, ['kernel', 'call']);
    assert.ok(g.get('mid'));
    assert.deepEqual(decisions, ['kernel', 'call']);
    assert.ok(events.length > 0);
    assert.equal(links, 0);
    assert.equal(w.symbol(w.intern('SQ')).function.bound, false);
    s.evaluate(syntax);
    s.use();
    for (const x of [b, -b, b + 1n, -b - 1n]) {
      const [value] = s.evaluate('(sq ' + x + ')');
      assert.equal(w.heap.integerValue(value), x * x);
    }
    assert.equal(links, 1);
    assert.equal(s.describe().native.kernelHits, 2);
    assert.equal(s.describe().native.kernelMisses, 2);
  } finally {
    form.close();
    s.close();
  }
});

test('a failed native operation is never replayed and runs the established cleanup once', () => {
  const s = new Session();
  try {
    s.evaluate('(defparameter *seen* 0)');
    let failed = false, failNext = false;
    const backend = native((p, words) => {
      const target = web(p, words);
      return {
        ...target,
        invoke(id, frame) {
          if (failNext) { failed = true; failNext = false; throw Error('backend failed'); }
          target.invoke(id, frame);
        },
      };
    }).observe(e => { if (!failed && e.op === 'set') failNext = true; });
    s.use(backend).evaluate('(defun fail () (unwind-protect (progn (setq *seen* 1) (list 0)) (incf *seen* 10)))');
    assert.throws(() => s.use().evaluate('(fail)'), /backend failed/);
    assert.equal(failed, true);
    assert.deepEqual(s.evaluate('*seen*'), [22n]);
    assert.throws(() => s.use(native(() => { throw Error('link failed'); })).evaluate('(incf *seen*)'), /link failed/);
    assert.deepEqual(s.use().evaluate('*seen*'), [22n]);
  } finally { s.close(); }
});

test('a native zero-value result survives a bytecode caller and projects to NIL in one context', () => {
  const s = new Session().use(native(web));
  try {
    s.evaluate('(defun none () (values))');
    s.use();
    const before = s.describe().native.entries;
    assert.deepEqual(s.evaluate('(none)'), []);
    assert.deepEqual(s.evaluate('(values (none) 7)'), [s.world.nil, s.world.heap.integer(7n)]);
    assert.equal(s.describe().native.entries - before, 2);
  } finally { s.close(); }
});

test('switching backends affects future definitions, including callers of old code', () => {
  const invoked: string[] = [];
  const tagged = (name: string) => native(web).observe(e => {
    if (e.id !== 0 && e.entry === 0) invoked.push(name);
  });
  const s = new Session().use(tagged('baseline').plan(mid.baseline));
  try {
    s.evaluate('(defun square (n) (* n n))');
    s.use(tagged('standard'));
    s.evaluate('(defun twice (x) (+ x x)) (defun compose (n) (twice (square n)))');
    assert.deepEqual(s.evaluate('(compose 6)'), [s.world.heap.integer(72n)]);
    assert.deepEqual(invoked, ['standard', 'baseline', 'standard']);
  } finally { s.close(); }
});
