import assert from 'node:assert/strict';
import test from 'node:test';
import { CompiledFile, Heap, Session, World, printer, type Word } from '../src/index.ts';

function setup(t: test.TestContext) {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  t.after(() => s.close());
  const print = printer(s.world);
  const show = (vs: readonly Word[]) => vs.map(x => print.print(x));
  const run = (text: string) => show(s.evaluate(text, 'sites.lisp'));
  return { s, run, show };
}

test('file initializers are ordered before their consumers, once per site and per load', t => {
  const compiler = new Session();
  const file = compiler.compile(`
    (defvar *count* 0)
    (defun cache ()
      (load-time-value (values (list (incf *count*)) :lost)))
    (defun another () (load-time-value (list (incf *count*))))
    (defun none () (load-time-value (values) t))
    (values *count* (eq (cache) (cache)) (eq (cache) (another))
            (multiple-value-list (cache)) (multiple-value-list (none)))`, 'cache.lisp');
  assert.deepEqual(compiler.evaluate("(boundp '*count*)"), [compiler.world.nil]);
  assert.equal(file.describe().initializers, 3);
  compiler.close();
  compiler.world.heap.collect();
  for (const [index, { s, run, show }] of [setup(t), setup(t)].entries()) {
    const unit = index ? CompiledFile.decode(file.encode()) : file;
    assert.deepEqual(show(s.load(unit)), ['2', 'T', 'NIL', '((1))', '(NIL)']);
    run('(defparameter *old* (cache)) (setf (car *old*) 17)');
    s.world.heap.collect();
    assert.deepEqual(run('(values (cache) (another))'), ['(17)', '(2)']);
    assert.deepEqual(show(s.load(unit)), ['4', 'T', 'NIL', '((3))', '(NIL)']);
    assert.deepEqual(run('(values *old* (eq *old* (cache)))'), ['(17)', 'NIL']);
  }
});

test('initializer scope excludes containing lexical bindings and can retain a closure', t => {
  const { s, run, show } = setup(t);
  const file = s.compile(`
    (defun base () 17)
    (defun use-it (x)
      (symbol-macrolet ((choice 77))
        (flet ((base () 0))
          (list x choice (base)
            (funcall (load-time-value
              (let ((next (base))) (lambda () (incf next)))))))))
    (use-it 5)`);
  assert.deepEqual(show(s.load(file)), ['(5 77 0 18)']);
  s.world.heap.collect();
  assert.deepEqual(run('(use-it 4)'), ['(4 77 0 19)']);
  const bad = s.compile('(let ((not-visible 11)) (load-time-value not-visible))');
  assert.throws(() => s.load(bad), /unbound variable NOT-VISIBLE/);
  assert.deepEqual(run('(* 5 2)'), ['10']);
});

test('nested dependencies run once in each requested phase without snapshotting live results', t => {
  const { s, run, show } = setup(t);
  const { s: target, run: check } = setup(t);
  run('(defparameter *n* 1)');
  check('(defparameter *n* 9)');
  const file = s.compile(`
    (eval-when (:compile-toplevel :load-toplevel :execute)
      (defun counts ()
        (load-time-value
          (list (load-time-value (list (incf *n*))) (incf *n*)))))
    (counts)`);
  assert.equal(file.describe().initializers, 2);
  assert.deepEqual(run('(values (counts) *n*)'), ['((2) 3)', '3']);
  assert.deepEqual(show(s.load(file)), ['((4) 5)']);
  assert.deepEqual(check('*n*'), ['9']);
  target.load(file);
  target.world.heap.collect();
  assert.deepEqual(check('(values (counts) *n*)'), ['((10) 11)', '11']);
  assert.deepEqual(run('(counts)'), ['((4) 5)']);
});

test('immediate evaluation only retains the primary value and ignores lexical symbol macros', t => {
  const { s, run } = setup(t);
  assert.deepEqual(run(`
    (defparameter *count* 0)
    (defun f () (load-time-value (values (cons (incf *count*) nil) :ignored)))
    (values *count* (eq (f) (f)) (multiple-value-list (f)) (load-time-value (values)))`),
  ['1', 'T', '((1))', 'NIL']);
  assert.throws(() => s.evaluate('(symbol-macrolet ((local 33)) (load-time-value local))'), /unbound variable LOCAL/);
  assert.deepEqual(run("(let ((*count* 13)) (eval '(load-time-value *count*)))"), ['13']);
  assert.deepEqual(run("'(load-time-value (incf *count*))"), ['(LOAD-TIME-VALUE (INCF *COUNT*))']);
  assert.deepEqual(run('*count*'), ['1']);
  assert.throws(() => s.compile('(load-time-value 1 (+ 1 2))'), /expects a literal T or NIL flag/);
});

test('linking requires an initializer result packet and retains the target across collections', t => {
  const { s } = setup(t);
  const file = s.compile('(load-time-value (list 42))');
  const h = s.world.heap;
  assert.throws(() => file.instantiate(s.world, () => {}), /missing value packet/);
  let stored: Word | undefined;
  file.instantiate(s.world, graph => {
    if (stored === undefined) {
      stored = h.string('held');
      return [stored];
    }
    h.collect();
    assert.ok(h.alive(stored));
    const body = graph.get('core').lambdas[0].body;
    assert.equal(body.tag, 'literal');
    assert.equal(body.value, stored);
  });
  assert.ok(stored !== undefined);
  h.collect();
  assert.ok(!h.alive(stored));
});
