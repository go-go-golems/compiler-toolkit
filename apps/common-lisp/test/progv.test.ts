import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, World, Session, bytecodeCompiler, printer, reader, verifyBytecode } from '../src/index.ts';

function setup() {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  const print = printer(s.world);
  const run = (source: string) => s.evaluate(source).map(value => print.print(value));
  return { s, run };
}

test('PROGV evaluates both operands before binding, with unbound names and extra values', () => {
  const { run } = setup();
  run('(defparameter *a* 9) (defparameter *b* 8) (defun get-a () *a*)');
  assert.deepEqual(run(`
    (let ((events nil) (val 11))
      (progv (progn (push :names events) '(*a* *b* val))
             (progn (push (get-a) events) (list (list *b*)))
        (values events (get-a) (boundp '*b*) (boundp 'val) val)))`),
    ['(9 :NAMES)', '(8)', 'NIL', 'NIL', '11']);
  assert.deepEqual(run("(values *a* *b* (progv '(*a*) '(3 4 5) (get-a)))"), ['9', '8', '3']);
  assert.throws(() => run("(progv '(*b*) nil *b*)"), /unbound variable \*B\*/);
  assert.deepEqual(run('*b*'), ['8']);
});

test('restoration follows dynamic exits through cleanup and survives relocation', () => {
  const { s } = setup(), b = setup();
  const file = s.compile(`
    (defparameter *x* :outer)
    (defparameter *seen* nil)
    (block exit
      (progv '(*x*) (list (list :bound))
        (unwind-protect (return-from exit (values (list 1) *x*))
          (setq *seen* (list *x* :cleanup)))))`);
  assert.deepEqual(b.s.load(file).map(x => printer(b.s.world).print(x)), ['(1)', '(:BOUND)']);
  assert.deepEqual(b.run('(values *x* *seen*)'), [':OUTER', '((:BOUND) :CLEANUP)']);
  assert.deepEqual(b.run("(progv '(*x*) '(7) (values))"), []);
});

test('the bytecode checker rejects dynamic binding without a restore scope', () => {
  const world = new World(), input = reader(world, "(progv '(x) '(1) (symbol-value 'x))");
  try {
    const program = bytecodeCompiler(world, input.read()!).get('bytecode');
    const ops = program.functions[0].instructions;
    assert.equal(ops[0].op, 'scope');
    assert(ops.some(op => op.op === 'progv'));
    ops.shift();
    assert.throws(() => verifyBytecode(program), /missing dynamic binding scope/);
  } finally { input.close(); }
});
