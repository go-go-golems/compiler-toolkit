import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, native, printer, reader, Session, type NativeLink, type Specialization } from '../src/index.ts';
import { web } from './native-web.ts';

function fixture(t: TestContext, link: NativeLink) {
  const s = new Session(), display = printer(s.world);
  t.after(() => s.close());
  const choices: Specialization[] = [];
  const target = native(link).specialize(c => { choices.push(c); return true; });
  function install(forms: string) {
    s.use(target).evaluate(forms);
    s.use();
  }
  function run(form: string, ...expected: string[]) {
    const before = s.describe().native;
    assert.deepEqual(s.evaluate(form).map(x => display.print(x)), expected, form);
    const after = s.describe().native;
    return {
      hits: after.fast - before.fast, misses: after.misses - before.misses,
      calls: (after.requests.call ?? 0) - (before.requests.call ?? 0),
      packed: after.stackRuns - before.stackRuns,
    };
  }
  return { s, target, choices, install, run };
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' orders Unicode scalars and validates every argument of an exact character relation', t => {
    const { install, run, choices } = fixture(t, link);
    install(`(defun compare-chars (x y z)
               (values (char= x) (char= x y z) (char<= x y z) (char>= z y x)
                       (char< x y) (char> z x) (char/= y z)))
             (defun check-all (x y z) (char< x y z))
             (defun slow-chars (x y z) (values (char/= x y z) (char-equal x y)))`);
    const hit = run(String.raw`(compare-chars #\A #\水 #\😀)`, 'T', 'NIL', 'T', 'T', 'T', 'T', 'T');
    assert.deepEqual(hit, { hits: 7, misses: 0, calls: 0, packed: 0 });
    run(String.raw`(compare-chars #\x #\x #\x)`, 'T', 'T', 'T', 'T', 'NIL', 'NIL', 'NIL');
    // A trailing zero preserves the tag of a bitwise OR of the operands.
    // The preceding false comparison must not suppress its type condition.
    const miss = run(String.raw`(handler-case (check-all #\z #\a 0) (type-error (c) (type-error-datum c)))`, '0');
    assert.equal(miss.misses, 1);
    assert.equal(miss.calls, 1);
    const fallback = run(String.raw`(slow-chars #\A #\a #\A)`, 'NIL', 'T');
    assert.equal(fallback.calls, 2);
    assert(!choices.some(c => c.kind === 'call' &&
      (c.operator === 'CHAR-EQUAL' || (c.operator === 'CHAR/=' && c.arity > 2))));
  });

  test(name + ' shares the character guard with restartable loops and packed recursive calls', t => {
    const { target, install, run, choices } = fixture(t, link);
    target.stack(65536 / 8); // one Mid page
    install(String.raw`(defun count-matches (c n)
                        (let ((tot 0))
                          (dotimes (i n tot) (when (char= c #\A) (incf tot)))))
                      (defun scan-down (c n)
                        (if (zerop n) (char<= #\a c #\z) (scan-down c (1- n))))`);
    assert(choices.some(c => c.kind === 'loop'));
    run(String.raw`(count-matches #\A 3)`, '3');
    run(String.raw`(count-matches #\a 3)`, '0');
    const hit = run(String.raw`(scan-down #\a 4)`, 'T');
    assert.equal(hit.packed, 1);
    assert.equal(hit.calls, 0);
    run('(handler-case (scan-down 0 4) (type-error () :bad))', ':BAD');
  });
}

for (const [name, link] of [['native', nativeWindow], ['WebAssembly', web]] as const) {
  test(name + ' rechecks nested string and vector elements using live roots, including a service result', t => {
    const { s, install, run } = fixture(t, link);
    s.evaluate(`(defparameter *row* (vector "a😀b" (list :ok) nil))
                 (defparameter *count* 0)
                 (defun produce-row () (incf *count*) (values *row* :ignored))`);
    install(`(defun nested-at (v i j) (schar (svref v i) j))
             (defun from-producer (i) (svref (produce-row) i))
             (defun get-both (v i) (values :prefix (svref v i) (svref v 2) :suffix))
             (defun observe-write (v)
               (values (svref v 1) (setf (svref v 1) (list :new)) (svref v 1)))`);
    const nested = run('(nested-at *row* 0 1)', '#\\😀');
    assert.deepEqual(nested, { hits: 2, misses: 0, calls: 0, packed: 0 });
    assert.equal(run('(values (from-producer 1) *count*)', '(:OK)', '1').hits, 1);
    assert.equal(run('(get-both *row* 1)', ':PREFIX', '(:OK)', 'NIL', ':SUFFIX').hits, 2);
    assert.equal(run('(observe-write *row*)', '(:OK)', '(:NEW)', '(:NEW)').hits, 2);
    s.world.heap.collect();
    assert.equal(run('(eq (from-producer 1) (svref *row* 1))', 'T').hits, 1);
    run('(setf (svref *row* 0) "xyz") (nested-at *row* 0 1)', '#\\y');
    // The earlier projected string may now be dead. An invalid parent read
    // must not ask the heap to classify the previous entry's child handle.
    s.world.heap.collect();
    run('(handler-case (nested-at *row* 10 0) (error () :bad))', ':BAD');
    run('(handler-case (nested-at *row* 1 0) (type-error () :bad))', ':BAD');
  });

  test(name + ' retains the exact primitive for out-of-domain reads and unobserved branches', t => {
    const { target, install, run } = fixture(t, link);
    target.stack(65536 / 8);
    install(`(defun at-char (v i) (schar v i))
             (defun at-elt (v i) (svref v i))
             (defun optional-read (v i use) (if use (schar v i) :skip))
             (defun last-elt (v n) (if (zerop n) (svref v 0) (last-elt v (1- n))))`);
    for (const expr of ['(at-char "abc" -1)', '(at-char "abc" 3)', '(at-char "" 0)',
                        '(at-elt #(1 2) 1/2)', '(at-elt #(1 2) 999999999999999999999)',
                        '(at-elt (make-array 1 :fill-pointer 1) 0)', '(at-char #(1 2) 0)',
                        '(at-elt "abc" 0)', '(at-char (make-array 3 :element-type \'character :adjustable t) 0)']) {
      const result = run('(handler-case ' + expr + ' (error () :caught))', ':CAUGHT');
      assert.equal(result.misses, 1, expr);
      assert.equal(result.calls, 1, expr);
    }
    run('(optional-read nil -1 nil)', ':SKIP');
    run('(optional-read "a" 0 t)', '#\\a');
    assert.equal(run('(last-elt #(42) 3)', '42').packed, 0);
  });

  test(name + ' respects tracing, replacement cells and selection for guarded indexing', t => {
    const { s, target, install, run } = fixture(t, link);
    install('(defun get-element (v i) (svref v i))');
    let output = '';
    s.output(text => { output += text; });
    const observed = run('(trace svref) (get-element #(7) 0)', '7');
    assert.equal(observed.misses, 1);
    assert.equal(output.match(/Enter SVREF/g)?.length, 1);
    s.evaluate('(untrace svref)');
    const w = s.world, cell = w.symbol(w.cl('SVREF')).function;
    const original = w.retain(cell.get());
    try {
      const [replacement] = s.evaluate('(defparameter *called* 0) (lambda (v i) (incf *called*) (values i v))');
      cell.set(replacement);
      assert.equal(run('(get-element #(7) 0)', '0', '#(7)').misses, 1);
      run('*called*', '1');
    } finally {
      cell.set(original.get());
      original.release();
    }
    assert.equal(run('(get-element #(7) 0)', '7').hits, 1);
    target.specialize(() => false);
    install('(defun declined (x) (svref x 0))');
    assert.deepEqual(run('(declined #(7))', '7'), { hits: 0, misses: 0, calls: 1, packed: 0 });
  });
}

test('verification reconstructs the indexed read offsets before lowering', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(defun pick (x i) (svref x i))');
  t.after(() => input.close());
  const g = native(web).extend(bytecodeCompiler(w, input.read()!), w);
  const { reads } = g.get('sites').functions[1].layout;
  assert.equal(reads?.size, 1);
  const [[pc]] = [...reads!];
  (reads as Map<number, number>).set(pc, 0);
  assert.throws(() => g.get('mid'), /frame layout/);
});

test('an index computation can replace a primitive and collect without changing the evaluated callee', t => {
  const { s, target, install, run } = fixture(t, nativeWindow);
  const w = s.world, cell = w.symbol(w.cl('SVREF')).function;
  const original = w.retain(cell.get());
  const [fn] = s.evaluate('(lambda (v i) :replacement)');
  const replacement = w.retain(fn);
  let changes = 0;
  try {
    target.observe(e => {
      if (e.id !== 0 && e.op === 'call' && changes === 0) {
        cell.set(replacement.get());
        changes++;
      }
      w.heap.collect();
    });
    install(`(defun read-after (v fn) (svref v (funcall fn)))`);
    run('(defparameter *effects* 0) (read-after #((:ok)) (lambda () (incf *effects*) 0))', '(:OK)');
    assert.equal(changes, 1);
    run('*effects*', '1');
    run('(read-after #(1) (lambda () 0))', ':REPLACEMENT');
    w.heap.verify();
  } finally {
    cell.set(original.get());
    original.release();
    replacement.release();
  }
});

test('a shadowed name does not acquire a standard indexed or comparison guard', t => {
  const { s, choices, install, run } = fixture(t, web);
  s.evaluate(`(defpackage :local-reads (:use :cl) (:shadow :schar :char=) (:export :schar :char=))
              (defun local-reads:schar (a i) :local)
              (defun local-reads:char= (a b) :other)`);
  install('(defun shadowed (x) (values (local-reads:schar x 0) (local-reads:char= x x)))');
  run('(shadowed "A")', ':LOCAL', ':OTHER');
  assert(!choices.some(c => c.kind === 'call'));
});

test('an entry without a read candidate cannot reuse a projection from a different resumption', t => {
  const { s, install, run } = fixture(t, nativeWindow);
  s.evaluate('(defparameter *row* (vector :before))');
  install(`(defun read-at-join (v direct)
             (svref v (if direct 0 (identity 0))))`);
  // The service publishes both arguments to the read. On the next call
  // the same receiver and index arrive through a branch, without a service.
  const prepared = run('(read-at-join *row* nil)', ':BEFORE');
  assert.equal(prepared.hits, 1);
  s.evaluate('(setf (svref *row* 0) :after)');
  s.world.heap.collect();
  run('(read-at-join *row* t)', ':AFTER');
  run('(read-at-join *row* nil)', ':AFTER');
});

test('exact generated predicates agree with the machine across scalar encoding boundaries', t => {
  const { s, install, run } = fixture(t, nativeWindow);
  const expressions = '(values (char< x y) (char<= x y) (char= x y) (char/= x y) (char>= x y) (char> x y))';
  s.evaluate('(defun machine-compare (x y) ' + expressions + ')');
  install('(defun generated-compare (x y) ' + expressions + ')');
  const out = printer(s.world);
  // First and last scalar, neighbors of the surrogate gap, the final BMP
  // scalar and the first supplementary scalar. UTF-16 ordering differs here.
  const limits = [0, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff];
  for (const a of limits) for (const b of limits) {
    const args = ` (code-char ${a}) (code-char ${b}))`;
    const expected = s.evaluate('(machine-compare' + args).map(x => out.print(x));
    const result = run('(generated-compare' + args, ...expected);
    assert.equal(result.hits, expected.length);
    assert.equal(result.calls, 0);
  }
});
