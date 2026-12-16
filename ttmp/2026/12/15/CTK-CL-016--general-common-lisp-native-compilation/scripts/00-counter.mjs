// The VM remains the reference for the behavior of the control schedule.
// Session.use here only inspects completed graphs, without installing code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Heap, printer, Session, World } from '@go-go-golems/ctk-common-lisp';

const source = `
(defun make-counter (n)
  (lambda (notify)
    (incf n)
    (unwind-protect
         (values n (funcall notify n))
      (note-finish n))))
(defparameter *seen* nil)
(defun note-finish (x) (push x *seen*))
(defparameter *next* (make-counter 40))`;
const calls = ["(funcall *next* #'1+)", "(catch 'stop (funcall *next* (lambda (x) (throw 'stop (values x :stop)))))", '*seen*'];
const expected = ['(41 42)', '(42 :STOP)', '((42 41))'];
if (process.argv.includes('--reference')) {
  const sbcl = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
    { input: source + '\n' + calls.map(call => '(print (multiple-value-list ' + call + '))').join('\n'), encoding: 'utf8' });
  const observed = sbcl.trim().split('\n').map(row => row.trim());
  assert.deepEqual(observed, expected);
  console.log('SBCL', observed);
} else {
  const heap = new Heap({ stress: true, verify: true });
  const session = new Session(new World(heap));
  const writer = printer(session.world);
  const units = [];
  session.use({
    compile(graph) {
      const program = graph.get('bytecode');
      units.push(program.functions.map(fn => ({ captures: fn.captures, ops: fn.instructions.map(instruction => instruction.op) })));
    },
  });
  const counts = () => {
    const { instructions, calls, cells, depth, heap: { collections, allocations } } = session.describe();
    return { instructions, calls, cells, depth, collections, allocations };
  };
  try {
    session.evaluate(source, 'counter.lisp');
    console.log('definitions', JSON.stringify(counts()));
    const observed = [];
    for (const call of calls) {
      heap.collect();
      const packet = session.evaluate(call, 'counter.lisp');
      observed.push('(' + packet.map(w => writer.print(w)).join(' ') + ')');
      console.log('after', call, JSON.stringify(counts()));
    }
    console.log('CTK', observed);
    console.log('units', JSON.stringify(units));
    assert.deepEqual(observed, expected);
    assert.ok(units.flat().some(fn => fn.captures.length && fn.ops.includes('protect')));
    heap.verify();
  } finally { session.close(); }
}
