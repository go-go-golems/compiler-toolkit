// Match the integrated driver's actual activations against the static flow.
// Run inside Gate with the ticket's 61-flow-observe.ts linked. The observer
// wraps only its own session's Machine.step, the VM/native service boundary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Heap, native, printer, World } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { nativeFlow, verifyNativeFlow } from '../../../../../../apps/common-lisp/src/world/native-flow.ts';
import { KernelSession } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { prepareLibrary } from '../../../../../../apps/common-lisp/src/world/library.ts';
import { sources } from '../../../../../../apps/common-lisp/src/world/library-sources.ts';

const cases = [];
function sample(name, text, ...expected) {
  cases.push({ name, text, expected });
}
function example(name, invoke, ...expected) {
  const file = 'apps/common-lisp/examples/' + name + '.lisp';
  sample(file, readFileSync(file, 'utf8') + '\n' + invoke, ...expected);
}

example('bindings', '(main 3)', '42', 'NIL', '10', '11', '4');
example('counter', '', '16', '5');
example('macro-counter', '', '11', '16');
example('pairs', '(main 9)', '9', '3', 'T', 'T', 'NIL');
example('text', '(main 4)', '6', '90', '4', 'T', 'NIL');
sample('library', `(values (last '(a b c)) (subst 'yes 'no '(no . (no)))
  (random-state-p (make-random-state t)))`, '(C)', '(YES YES)', 'T');
sample('normal-and-transfer', `(let ((x 17))
  (catch :go (unwind-protect (throw :go (values 8 x)) (setq x 19))))`, '8', '17');
sample('closure-and-exit', `(let ((x (list 0)))
  (block stop (tagbody again
    (let ((v x) (s (car x))) (declare (special s))
      (unwind-protect
        (funcall (lambda ()
          (if (zerop s) (go again) (return-from stop (values s (copy-list x))))))
        (incf (car v)))))))`, '1', '(1)');
sample('replacement', `(let ((xs (list 5)))
  (catch :outer
    (unwind-protect
      (unwind-protect (throw :outer :bad) (push 4 xs))
      (throw :outer (values xs :new)))))`, '(4 5)', ':NEW');
sample('packet-prefix', `(multiple-value-call #'list
  (multiple-value-prog1 (funcall (lambda () (values 1 2 3 4))) (values 98))
  (values) (catch :stop (throw :stop (values 5 6))))`, '(1 2 3 4 5 6)');
sample('restart', `(handler-bind ((error (lambda (c) (declare (ignore c)) (invoke-restart 'use-seven))))
  (restart-case (error "test") (use-seven () (values 7 8))))`, '7', '8');
sample('recursive', `(labels ((even-index (n) (if (zerop n) (values 1 2) (odd-index (1- n))))
    (odd-index (n) (if (zerop n) (values 3 4) (even-index (1- n)))))
  (even-index 4))`, '1', '2');
sample('lambda-list', `(defun probe (x &optional (y (1+ x) p) &rest r &key ((:alt z) y zp))
    (values x y p r z zp))
  (multiple-value-call #'list (probe 3) (probe 8 2 :alt nil))`,
  '(3 4 NIL NIL 4 NIL 8 2 T (:ALT NIL) NIL T)');

sample('bounded-kernel', `(defun sq (x) (* x x))
  (values (sq 9) (sq 1/2))`, '81', '1/4');
// Target search deactivates the inner block before cleanup runs. An
// attempted second transfer there raises CONTROL-ERROR. Its handler can
// still reach an enclosing catch in this frame.
sample('abandoned', `(handler-bind ((control-error (lambda (c) (declare (ignore c)) (throw :recover :caught))))
  (catch :recover
    (block outer
      (block inner
        (unwind-protect (return-from outer :bad) (return-from inner :wrong))))))`, ':CAUGHT');

sample('abandoned-go', `(let ((saved (cons 4 7)))
  (handler-bind ((control-error (lambda (c) (declare (ignore c)) (throw :recover :caught))))
    (catch :recover
      (block outer
        (tagbody (unwind-protect (return-from outer :bad) (go next)) next))
      (setq saved nil)))
  saved)`, '(4 . 7)');
sample('dynamic', `(defvar *home* 99)
  (values (progv '(*home*) '(7) *home*) *home*)`, '7', '99');

// Between the entry and reported stop, generated code may traverse only
// normal edges. Check the recorded distance along all feasible direct paths.
function checkRegion(fn, e, op) {
  assert(fn.resumes.includes(e.entry));
  assert.equal(e.op, op.op);
  if (e.kernel === 1) {
    assert.equal(e.entry, 0);
    assert.equal(op.op, 'done');
    return;
  }
  let pcs = new Set([e.entry]);
  for (let i = 0; i < e.steps; i++) {
    const next = new Set();
    for (const pc of pcs) {
      const point = fn.points.get(pc);
      if (point.effect !== 'service') for (const to of point.normal) next.add(to);
    }
    pcs = next;
  }
  assert(pcs.has(e.pc), 'no direct path of reported length: ' + JSON.stringify(e));
}

function observe(s, linked) {
  const { machine } = s;
  const step = machine.step;
  const flows = new WeakMap(), previous = new WeakMap();
  const counts = { programs: 0, functions: 0, points: 0, entries: 0, checks: 0, vm: 0,
    stops: {}, native: 0, active: 0, live: 0, packets: 0, pending: 0, transfers: {} };
  let event;
  if (linked) s.use(native(nativeWindow).observe(next => {
    assert.equal(event, undefined);
    event = next;
  }));
  machine.step = function(frame, op) {
    const { program, id } = frame;
    if (!flows.has(program)) {
      const flow = nativeFlow(program);
      verifyNativeFlow(flow);
      flows.set(program, flow);
      counts.programs++;
      counts.functions += flow.functions.length;
      for (const fn of flow.functions) counts.points += fn.points.size;
    }
    const fn = flows.get(program).functions[id], pc = frame.pc - 1;
    const point = fn.points.get(pc);
    assert.equal(frame.code.instructions[pc], op);
    assert(point, 'unreachable operation ' + id + ':' + pc);
    assert.equal(point.depth, frame.stack.length);
    assert.deepEqual(point.active, [...frame.slots.keys()]);
    assert.deepEqual(point.active.slice(frame.code.captures.length), frame.locals);
    for (const slot of point.live) assert(frame.slots.has(slot));
    counts.checks++;
    counts.stops[op.op] = (counts.stops[op.op] ?? 0) + 1;
    counts.active += point.active.length;
    counts.live += point.live.length;
    counts.packets += point.depth;
    if (frame.controls.some(c => c.kind === 'pending')) counts.pending++;

    let entry = pc;
    if (frame.unit.executable) {
      assert.equal(event.id, id);
      assert.equal(event.pc, pc);
      assert.notEqual(point.effect, 'direct');
      entry = event.entry;
      checkRegion(fn, event, op);
      event = undefined;
      counts.native++;
    } else counts.vm++;
    const prior = previous.get(frame);
    if (!prior) {
      assert.equal(entry, 0);
      counts.entries++;
    } else {
      if (prior.effect !== 'direct') assert(fn.resumes.includes(entry));
      if (!prior.normal.includes(entry)) {
        assert(prior.nonlocal.includes(entry), 'missing transfer ' + id + ':' + prior.pc + ' -> ' + entry);
        const origin = frame.code.instructions[prior.pc].op;
        counts.transfers[origin] = (counts.transfers[origin] ?? 0) + 1;
      }
    }
    previous.set(frame, point);
    return step.call(this, frame, op);
  };
  return counts;
}

const compiler = new KernelSession();
const modules = prepareLibrary(compiler, sources);
try {
  for (const row of cases) row.file = compiler.compile(row.text, row.name);
} finally { compiler.close(); }

for (const linked of [false, true]) {
  const heap = new Heap({ stress: true, verify: true });
  const session = new KernelSession(new World(heap));
  const output = printer(session.world);
  const counts = observe(session, linked);
  try {
    for (const { unit } of modules) session.load(unit);
    for (const mode of ['source', 'relocated']) {
      for (const row of cases) {
        const values = mode === 'source' ? session.evaluate(row.text, row.name) : session.load(row.file);
        assert.deepEqual(values.map(v => output.print(v)), row.expected, mode + ' ' + row.name);
        heap.collect();
      }
    }
    heap.verify();
    const { native: stats, instructions } = session.describe();
    assert.equal(counts.vm, instructions);
    assert.equal(counts.native, stats.regions);
    assert.equal(counts.checks, instructions + stats.regions);
    assert(counts.pending && counts.transfers.resume && counts.transfers.throw);
    if (linked) assert(counts.native && stats.steps && stats.kernelHits && stats.kernelMisses);
    console.log(JSON.stringify({ linked, modules: modules.length, cases: cases.length, ...counts,
      direct: stats.steps, fast: stats.fast, kernel: stats.kernelHits, misses: stats.kernelMisses }));
  } finally { session.close(); }
}
