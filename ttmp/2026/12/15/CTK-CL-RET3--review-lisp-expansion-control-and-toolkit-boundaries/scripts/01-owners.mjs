// Run via gate/88-owners.ts. Preserve the same definitions between rounds.
// Each submission has distinct argument data. No workload creates a new global name after warmup.
import assert from 'node:assert/strict';
import { Heap, Session, World, bytecodeCompiler, printer, reader } from '@go-go-golems/ctk-common-lisp';

// Count trace callbacks, not milliseconds. Every edge provider still runs.
class ObservedHeap extends Heap {
  scanned = 0;
  rootFields = 0;
  sideFields = 0;
  *count(fields, counter) {
    for (const word of fields) {
      this[counter]++;
      yield word;
    }
  }
  roots(source) { return super.roots(() => this.count(source(), 'rootFields')); }
  attach(owner, edges, retire) {
    return super.attach(owner, () => {
      this.scanned++;
      return this.count(edges(), 'sideFields');
    }, retire);
  }
}

const programs = {
  direct: i => '(1+ ' + i + ')',
  generated: i => '(add-one ' + i + ')',
  decline: i => '(no-change ' + i + ')',
  rules: i => '(let ((x ' + i + ')) (incf x))',
  handler: i => '(handler-case (error "try") (simple-error () (1+ ' + i + ')))',
  restart: i => "(handler-bind ((error (lambda (c) (declare (ignore c)) (invoke-restart 'use)))) " +
      '(restart-case (error "try") (use () (1+ ' + i + '))))',
  interrupt: i => '(let ((x ' + i + ')) (unwind-protect (error "stop") (incf *clean*) (incf x)))',
  cycle: i => '(let ((x (gensym))) (set x (list x)) (1+ ' + i + '))',
  property: i => "(let ((x (make-symbol \"TEMP\"))) (setf (get x 'key) (list x)) (1+ " + i + '))',
  load: i => '(add-one ' + i + ')',
};
const inputs = Object.keys(programs).length;
function sample(s) {
  s.evaluate('0');
  const h = s.world.heap;
  h.collect();
  h.verify();
  const { programs, primitives, heap: { objects, usedWords, allocations } } = s.describe();
  return { ...s.world.describe(), scanned: h.scanned, rootFields: h.rootFields, sideFields: h.sideFields, collections: h.describe().collections, programs, primitives, objects, usedWords, allocations };
}
function delta(a, b) {
  return Object.fromEntries(Object.keys(a).map(k => [k, b[k] - a[k]]));
}
for (const stress of [false, true]) {
  for (const [name, program] of Object.entries(programs)) {
    const s = new Session(new World(new ObservedHeap({ verify: true, stress })));
    const output = printer(s.world);
    const run = source => s.evaluate(source, 'series.lisp').map(w => output.print(w));
    run(`(defvar *clean* 0) (defvar *calls* 0)
         (defun no-change (x) (1+ x))
         (define-compiler-macro no-change (&whole original x)
           (declare (ignore x)) (incf *calls*) original)
         (defmacro add-one (x)
           (let ((v (gensym "ONCE"))) (list 'let (list (list v x)) (list '1+ v))))`);
    function round() {
      run('(setq *clean* 0 *calls* 0)');
      for (let i = 0; i < inputs; i++) {
        const source = program(i);
        if (name === 'interrupt') assert.throws(() => run(source), /series\.lisp:[0-9]+: stop/);
        else {
          const result = name === 'load' ? s.load(s.compile(source, 'unit.lisp')).map(w => output.print(w)) : run(source);
          assert.deepEqual(result, [String(i + 1)], name);
        }
      }
      assert.deepEqual(run('(values *calls* *clean*)'), [name === 'decline' ? String(inputs) : '0',
        name === 'interrupt' ? String(inputs) : '0']);
      return sample(s);
    }
    const a = round(), b = round(), c = round();
    console.log('SERIES', JSON.stringify({ name, stress, inputs, warm: a, first: delta(a, b), second: delta(b, c) }));
    for (const difference of [delta(a, b), delta(b, c)]) {
      for (const key of ['symbols', 'withoutHome', 'packages', 'programs', 'primitives', 'objects', 'usedWords'])
        assert.equal(difference[key], 0, name + ' retains ' + key);
    }
    s.close();
  }

  const s = new Session(new World(new Heap({ verify: true, stress })));
  const w = s.world, h = w.heap;
  const [form] = s.evaluate("(macroexpand-1 '(incf (nth 1 xs)))");
  const root = w.retain(form);
  const before = printer(w).print(root.get());
  s.evaluate('(values)');
  h.collect();
  assert.equal(printer(w).print(root.get()), before);
  root.release();
  h.collect();
  assert(!h.alive(form));
  console.log('RETAINED', stress, before);

  const input = reader(w, '(let ((x 7)) (incf x))', 'stage.lisp');
  const graph = bytecodeCompiler(w, input.read());
  const first = graph.get('resolved');
  h.collect();
  const inspect = bindings => bindings.map(b => w.symbol(b.name).name);
  const labels = inspect(first.bindings);
  assert.deepEqual(inspect(graph.get('bytecode').bindings), labels);
  graph.invalidate('resolved');
  graph.get('core');
  h.collect();
  assert.deepEqual(inspect(graph.get('bytecode').bindings), labels);
  console.log('GRAPH', stress, JSON.stringify(labels));
  input.close();
  s.close();
}
