import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { bytecodeCompiler, Heap, numeric, printer, reader, Session, World } from '../src/index.ts';
import type { NumericLink } from '../src/index.ts';

const web: NumericLink = program => {
  const run = instantiateWeb(wasmBinary(program)).exports.run as (...xs: bigint[]) => bigint;
  return { invoke: args => run(...args) };
};

const native: NumericLink = (program, arity) => {
  const instance = nativeInstance(program);
  const params = Array<'i64'>(arity).fill('i64');
  return {
    invoke: args => instance.invoke('run', args, { params, results: ['i64'] })[0],
    close: () => instance.close(),
  };
};

const polynomial = '(defun polynomial (x y) (let ((square (* x x))) (+ square (* 2 y))))';
for (const [name, link] of [['WebAssembly', web], ['native', native]] as const) {
  test(name + ' specialization agrees with bytecode across guards, effects, and replacement', () => {
    const reference = new Session();
    const s = new Session(new World(new Heap({ stress: true, verify: true }))).use(numeric(link));
    const show = (session: Session, source: string) => {
      const out = printer(session.world);
      return session.evaluate(source).map(word => out.print(word));
    };
    const check = (source: string) => assert.deepEqual(show(s, source), show(reference, source));
    try {
      check(polynomial);
      check("(defparameter *old* #'polynomial)");
      check('(polynomial 3 5)');
      assert.equal(s.describe().specialized, 1);
      check('(polynomial 1/2 1)');
      check('(polynomial 99999999999999999999 2)');
      check('(polynomial -4611686018427387904 0)');
      assert.equal(s.describe().declined, 3);
      check('(defparameter *seen* 0)');
      check('(polynomial (incf *seen*) 2)');
      check('(polynomial (incf *seen*) 1/3)');
      check('*seen*');
      assert.equal(s.describe().specialized, 2);
      assert.equal(s.describe().declined, 4);
      check('(polynomial -1.5f0 3/4)');
      check('(polynomial 2.25d0 1f0)');
      check('(polynomial #c(1 -2) #c(-4 7))');
      assert.equal(s.describe().declined, 7);
      check('(defun polynomial (x y) (- x y))');
      check('(values (polynomial 3 5) (funcall *old* 3 5))');
      assert.equal(s.describe().specialized, 4);
      check('(defun mutate (x) (incf *seen* x))');
      check('(mutate 7)');
      check('*seen*');
      assert.equal(s.describe().specialized, 4);
      check('(defun exact (x) x)');
      check('(exact 4611686018427387903)');
      assert.equal(s.describe().specialized, 5);
      assert.throws(() => s.evaluate('(exact)'), /too few/);
    } finally {
      s.close();
      reference.close();
    }
  });
}

test('a changed dependency invalidates old code and excludes new candidates', () => {
  let built = 0;
  const s = new Session().use(numeric((p, n) => { built++; return web(p, n); }));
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
    assert.equal(built, 1);
    assert.equal(s.describe().declined, 1);
    multiply.set(original.get());
    assert.deepEqual(s.evaluate('(square 7)'), [w.heap.integer(49n)]);
    assert.equal(s.describe().specialized, 2);
  } finally {
    original.release();
    s.close();
  }
});

test('pool collection and explicit session closure release exactly the native resources they own', () => {
  const closed: number[] = [];
  let next = 0;
  const s = new Session().use(numeric((program, arity) => {
    const id = next++;
    return { ...web(program, arity), close: () => { closed.push(id); } };
  }));
  const h = s.world.heap;
  h.collect();
  const library = s.describe().programs;
  try {
    s.evaluate("(defun f (x) (+ x 1)) (defparameter *saved* #'f) (defun f (x) (* x x))");
    h.collect();
    assert.equal(s.describe().programs - library, 2);
    assert.deepEqual(closed, []);
    s.evaluate('(setq *saved* nil)');
    h.collect();
    assert.equal(s.describe().programs - library, 1);
    assert.deepEqual(closed, [0]);
    s.evaluate('(list 9)');
  } finally {
    s.close();
    s.close();
  }
  assert.deepEqual(closed, [0, 1]);
  assert.throws(() => s.evaluate('1'), /closed/);
});

test('numeric compilation stays passive, plan observations are per graph, and both boundary signs are guarded', () => {
  const w = new World();
  const form = reader(w, '(defun sq (x) (* x x))');
  const events: string[] = [];
  const backend = numeric(web).plan(mid.standard.derive('instrumented').observe(e => events.push(e.name)));
  const s = new Session(w).use(backend);
  try {
    const syntax = form.read()!;
    const g = backend.extend(bytecodeCompiler(w, syntax), w);
    assert.ok(g.stages().describe().every(stage => stage.runs === 0));
    const k = g.get('kernel')!;
    const b = k.bound;
    assert.ok(b * b < 1n << 62n && (b + 1n) ** 2n >= 1n << 62n);
    assert.equal(events.length, 0);
    assert.ok(g.get('mid'));
    assert.ok(events.length > 0);
    assert.equal(w.symbol(w.intern('SQ')).function.bound, false);
    s.evaluate(syntax);
    for (const x of [b, -b, b + 1n, -b - 1n]) {
      const [value] = s.evaluate('(sq ' + x + ')');
      assert.equal(w.heap.integerValue(value), x * x);
    }
    assert.equal(s.describe().specialized, 2);
    assert.equal(s.describe().declined, 2);
  } finally {
    form.close();
    s.close();
  }
});

test('a linked operation that fails is never replayed as bytecode', () => {
  const s = new Session().use(numeric(() => ({ invoke() { throw Error('backend failed'); } })));
  try {
    s.evaluate('(defun f (x) (+ x 1))');
    assert.throws(() => s.evaluate('(f 2)'), /backend failed/);
    assert.equal(s.describe().declined, 0);
  } finally {
    s.close();
  }
});

test('a linked zero-value result differs from decline even inside a bytecode caller', () => {
  const s = new Session().use({
    compile(graph) {
      const body = graph.get('core').lambdas[0].body;
      if (body.tag !== 'defun') return;
      return { invoke: id => id === body.id ? [] : undefined };
    },
  });
  try {
    s.evaluate('(defun none () (values))');
    assert.deepEqual(s.evaluate('(none)'), []);
    assert.deepEqual(s.evaluate('(values (none) 7)'), [s.world.nil, s.world.heap.integer(7n)]);
    assert.equal(s.describe().specialized, 2);
    assert.equal(s.describe().declined, 0);
  } finally {
    s.close();
  }
});

test('switching backends affects future definitions, including callers of old code', () => {
  const invoked: string[] = [];
  const tagged = (name: string) => numeric((p, n) => {
    const target = web(p, n);
    return { invoke(args) { invoked.push(name); return target.invoke(args); } };
  });
  const s = new Session().use(tagged('baseline').plan(mid.baseline));
  try {
    s.evaluate('(defun square (n) (* n n))');
    s.use(tagged('standard'));
    s.evaluate('(defun twice (x) (+ x x)) (defun compose (n) (twice (square n)))');
    assert.deepEqual(s.evaluate('(compose 6)'), [s.world.heap.integer(72n)]);
    assert.deepEqual(invoked, ['baseline', 'standard']);
  } finally {
    s.close();
  }
});
