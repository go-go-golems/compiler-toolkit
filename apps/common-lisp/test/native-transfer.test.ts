import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { bytecodeCompiler, native, printer, reader, Session, type RegionEvent } from '../src/index.ts';
import { transferAt } from '../src/world/native-transfer.ts';
import { web } from './native-web.ts';

test('physical invocations exclude mandatory service entries but still publish every observer and guard', t => {
  const s = new Session(), h = s.world.heap;
  t.after(() => s.close());
  const events: RegionEvent[] = [];
  let calls = 0;
  s.use(native((p, words) => {
    const target = nativeWindow(p, words);
    return {
      ...target,
      invoke(id, frame) { calls++; target.invoke(id, frame); },
    };
  }).observe(e => { events.push(e); h.collect(); }));
  s.evaluate(`
    (defun square (x) (* x x))
    (defun keep (x) (unwind-protect (values x (square x)) (list x)))
    (defun forward (f x) (funcall f x))`);
  s.use();
  const value = s.evaluate("(multiple-value-call #'list (forward #'keep 4) (forward #'keep 1/2))");
  assert.equal(printer(s.world).print(value[0]), '(4 16 1/2 1/4)');
  const stats = s.describe().native;
  assert.equal(stats.regions, events.length);
  assert.equal(stats.invocations, calls);
  assert.equal(calls, events.filter(e => e.invoked).length);
  assert(events.some(e => e.kernel === 1 && e.invoked));
  assert(events.some(e => e.kernel === -1 && e.invoked));
  assert(events.some(e => e.misses && e.invoked));
  const skipped = events.filter(e => !e.invoked);
  assert(skipped.some(e => e.op === 'leave'));
  assert(skipped.some(e => e.op === 'done'));
  for (const e of skipped) {
    assert.equal(e.pc, e.entry);
    assert.deepEqual([e.steps, e.fast, e.misses, e.kernel, e.wordsIn, e.wordsOut], [0, 0, 0, 0, 0, 0]);
  }
  h.verify();
});

test('an immediate service requires a valid activation and is observable before a change of scope', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(unwind-protect (let ((x (list 1))) x) (incf *ends*))');
  t.after(() => input.close());
  const form = input.read()!;
  const g = native(web).extend(bytecodeCompiler(w, form), w);
  const entries = g.get('transfers')[0];
  const entry = entries.get(0)!;
  assert('immediate' in entry && !entry.immediate.invoked);
  const frame = { pc: 0, args: new Map(), slots: new Map(), locals: [], stack: [] };
  assert.equal(transferAt(entries, frame), entry);
  assert.throws(() => transferAt(entries, { ...frame, stack: [[]] }), /resume point/);
  assert.throws(() => transferAt(entries, { ...frame, slots: new Map([[0, w.nil]]) }), /resume point/);
  s.evaluate('(defvar *ends* 0)');
  let failed = false;
  s.use(native(web).observe(e => {
    if (!e.invoked && e.op === 'scope' && !failed) {
      failed = true;
      throw Error('failed before scope');
    }
  }));
  assert.throws(() => s.evaluate(form), /failed before scope/);
  assert(failed);
  assert.deepEqual(s.use().evaluate('*ends*'), [2n]);
});

test('branch demand reads either lexical, skips an overwritten binding and installs the chosen value', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(lambda (p x y z) (let () (setq z (if p x y)) (values z z)))');
  t.after(() => input.close());
  const form = input.read()!;
  const graph = native(web).extend(bytecodeCompiler(w, form), w);
  const code = graph.get('bytecode').functions[1];
  const [p, x, y, z] = code.required;
  const scope = code.instructions.findIndex(op => op.op === 'scope');
  assert(scope >= 0);
  const entry = graph.get('transfers')[1].get(scope + 1)!;
  assert('inputs' in entry);
  assert.deepEqual(entry.inputs.locals.map(([id]) => id), [p, x, y]);
  assert.equal(entry.inputs.args.length + entry.inputs.functions.length + entry.inputs.packets.length, 0);
  const target = native(web).compile(bytecodeCompiler(w, form), w, { resolve: () => undefined, matches: () => false });
  t.after(() => target.close());
  for (const [flag, expected] of [[w.t, 6n], [w.nil, 8n]] as const) {
    const slots = new Map([[p, flag], [x, 6n], [y, 8n], [z, w.nil]]);
    const frame = { pc: scope + 1, args: new Map(slots), slots, locals: code.required.slice(), stack: [] };
    const request = target.resume(1, frame);
    assert.equal(request.wordsIn, 3);
    assert.equal(frame.slots.get(z), expected);
    assert.deepEqual(frame.stack, [[expected, expected]]);
  }
});

test('one reads the primary even when projection writes only a count, including the empty packet case', t => {
  const s = new Session(), w = s.world;
  t.after(() => s.close());
  const input = reader(w, '(lambda () (values (produce)))');
  t.after(() => input.close());
  const graph = bytecodeCompiler(w, input.read()!);
  const code = graph.get('bytecode').functions[1];
  const pc = code.instructions.findIndex(op => op.op === 'call') + 1;
  assert.equal(code.instructions[pc].op, 'one');
  const target = native(web).compile(graph, w, { resolve: () => undefined, matches: () => false });
  t.after(() => target.close());
  for (const packet of [[6n, w.nil, w.t], [], [w.t, 8n], []]) {
    const stack = [packet];
    const req = target.resume(1, { pc, args: new Map(), slots: new Map(), locals: [], stack });
    assert.equal(req.wordsIn, Number(packet.length > 0));
    assert.deepEqual(stack, [[packet[0] ?? w.nil]]);
  }
});
