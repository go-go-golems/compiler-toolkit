import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, Session, World, bytecodeCompiler, native, printer, reader } from '../src/index.ts';
import type { Instruction } from '../src/world/bytecode.ts';
import type { NativeFlow, NativeFunction, NativePoint } from '../src/world/native-abi.ts';
import { nativeFlow, verifyNativeFlow } from '../src/world/native-flow.ts';

function compile(source: string) {
  const w = new World(), input = reader(w, source, 'flow.lisp');
  try {
    const graph = bytecodeCompiler(w, input.read()!).node('flow', ['bytecode'], nativeFlow);
    assert(graph.stages().describe().every(stage => stage.runs === 0));
    const flow = graph.get('flow');
    verifyNativeFlow(flow);
    assert.equal(graph.runs('bytecode'), 1);
    return flow;
  } finally { input.close(); }
}

function inspect(flow: NativeFlow, id = 0) {
  const fn = flow.functions[id], code = flow.program.functions[id];
  const at = (pc: number) => {
    const point = fn.points.get(pc);
    assert(point, 'missing point ' + id + ':' + pc);
    return point;
  };
  function find<K extends Instruction['op']>(kind: K, start = 0) {
    const pc = code.instructions.findIndex((op, i) => i >= start && op.op === kind);
    assert(pc >= 0, 'missing ' + kind);
    return { ...at(pc), op: code.instructions[pc] as Instruction & { op: K } };
  }
  return { fn, code, at, find };
}

test('native flow distinguishes default and supplied packets and both guarded continuations', () => {
  const flow = compile('(lambda (x &optional (y (compute x) p)) (if p (values x y) (values)))');
  const { fn, code, at, find } = inspect(flow, 1);
  const arg = find('argument', 1);
  const supplied = arg.op.pc!;
  assert.deepEqual(arg.normal, [arg.pc + 1, supplied]);
  assert.equal(at(arg.pc + 1).depth, arg.depth);
  assert.equal(at(supplied).depth, arg.depth + 1);
  assert.deepEqual(at(supplied).active, code.required);
  const branch = find('branch');
  assert.deepEqual(branch.normal, [branch.pc + 1, branch.op.pc]);
  assert.deepEqual(find('jump').normal, [find('jump').op.pc]);
  for (const kind of ['function', 'call'] as const) {
    const p = find(kind);
    assert.equal(p.effect, 'guarded');
    assert(fn.resumes.includes(p.pc + 1));
  }
  assert(fn.resumes.includes(0));
  assert(!fn.resumes.includes(arg.pc + 1));
  assert.deepEqual(find('done').normal, []);
});

test('a lexical value used only by cleanup survives the transfer and the caller packet prefix', () => {
  const flow = compile(`(let ((saved (cons 1 2)))
    (values 7 (catch :stop
      (unwind-protect (throw :stop (values 3 4)) (observe saved)))))`);
  const { fn, at, find } = inspect(flow);
  const saved = find('bind').op.ids[0];
  const protect = find('protect'), caught = find('catch'), exit = find('throw'), resume = find('resume');
  assert.deepEqual(exit.normal, []);
  assert.deepEqual(exit.nonlocal, [protect.op.pc]);
  assert.deepEqual(exit.live, [saved]);
  assert.deepEqual(at(protect.op.pc).live, [saved]);
  assert.equal(at(protect.op.pc).depth, 1);
  assert.equal(at(caught.op.pc).depth, 2);
  assert.equal(fn.points.has(exit.pc + 1), false);
  assert.deepEqual(resume.nonlocal, [caught.op.pc]);
  assert(fn.resumes.includes(caught.op.pc) && fn.resumes.includes(protect.op.pc));
  assert.deepEqual(at(caught.op.pc).active, [saved]);
  assert.deepEqual(at(caught.op.pc).live, []);
});

test('mixed binding groups retain shadowed lexical slots and exclude dynamic variables', () => {
  const flow = compile(`(let ((x 1))
    (let ((x 2) (s 3))
      (declare (special s))
      (progv '(s) '(4)
        (multiple-value-bind (a b) (values x s)
          (declare (special b)) (observe a b))))
    x)`);
  const { fn, at, find } = inspect(flow);
  const first = find('bind'), group = find('bind', first.pc + 1), mv = find('mvBind');
  const [outer] = first.op.ids, [inner, s] = group.op.ids, [a, b] = mv.op.ids;
  assert.equal(flow.program.bindings[outer].name, flow.program.bindings[inner].name);
  assert.notEqual(outer, inner);
  assert.equal(group.effect, 'service');
  assert.equal(find('progv').depth, 2);
  assert.deepEqual(at(group.pc + 1).active, [outer, inner]);
  assert.deepEqual(at(mv.pc + 1).active, [outer, inner, a]);
  assert.deepEqual(find('call').active, [outer, inner, a]);
  assert.deepEqual(find('call').live, [outer]);
  for (const point of fn.points.values()) {
    assert(!point.active.includes(s) && !point.active.includes(b));
    assert(!point.live.includes(s) && !point.live.includes(b));
  }
  assert.deepEqual(find('read', mv.pc + 1).active, [outer, inner, a]);
  assert.deepEqual(find('read', find('call').pc).active, [outer]);
  assert.deepEqual(find('done').active, []);
});

test('direct overwrite kills demand while a store through a capture uses the existing cell', () => {
  const flow = compile('(let ((x 1) (cell 2)) (work) (setq x 5) (values x (lambda (v) (setq cell v))))');
  const { find, at } = inspect(flow);
  const [x, cell] = find('bind').op.ids;
  assert.deepEqual(find('call').active, [x, cell]);
  assert.deepEqual(find('call').live, [cell]);
  assert.equal(find('set').effect, 'direct');
  assert.deepEqual(at(find('set').pc + 1).live, [x, cell]);
  assert.deepEqual(find('closure').live, [cell]);
  const child = inspect(flow, 1), v = child.code.required[0];
  assert.deepEqual(child.at(0).active, [cell]);
  assert.deepEqual(child.at(0).live, [cell]);
  assert.deepEqual(child.find('set').active, [cell, v]);
  assert.deepEqual(child.find('set').live, [cell]);
  assert.equal(child.find('set').effect, 'service');
  assert.deepEqual(child.find('done').active, [cell, v]);
  assert.deepEqual(child.find('done').live, []);
});

test('LABELS reserves before closure capture, binds in place and restores the previous slots', () => {
  const flow = compile(`(let ((x 10))
    (labels ((left (n) (right n)) (right (n) (if n (left nil) (lambda () x))))
      (values #'left #'right)))`);
  const { find, at } = inspect(flow);
  const x = find('bind').op.ids[0];
  const reserve = find('reserve'), bind = find('bind', reserve.pc), leave = find('leave');
  const both = reserve.op.ids;
  assert.deepEqual(reserve.active, [x]);
  assert.deepEqual(reserve.live, [x]);
  assert.deepEqual(find('closure').live, [x, ...both]);
  assert.deepEqual(bind.active, [x, ...both]);
  assert.deepEqual(bind.live, both);
  assert.deepEqual(at(bind.pc + 1).active, [x, ...both]);
  assert.deepEqual(at(leave.pc + 1).active, [x]);
  const creator = inspect(flow, 2);
  assert(creator.at(0).active.includes(x));
  assert(creator.find('closure').live.includes(x));
  assert.deepEqual(inspect(flow, 3).at(0).live, [x]);
});

test('GO retains the tagbody key and carries a prior use into the loop, RETURN-FROM pops both keys', () => {
  const flow = compile(`(let ((seed 17)) (block done
    (tagbody start (consume seed)
      (if (again) (go start) (return-from done (values 4 5))) end)))`);
  const { fn, at, find } = inspect(flow);
  const seed = find('bind').op.ids[0];
  const block = find('block'), body = find('tagbody'), go = find('go'), exit = find('return');
  const slots = [seed, block.op.id, body.op.id];
  const start = body.op.targets[go.op.index];
  assert(start < go.pc);
  assert.deepEqual(go.nonlocal, [start]);
  assert.deepEqual(go.normal, []);
  assert.deepEqual(go.live, slots);
  assert.deepEqual(at(start).active, slots);
  for (const to of body.op.targets) {
    assert(fn.resumes.includes(to));
    assert.deepEqual(at(to).active, slots);
  }
  assert.deepEqual(exit.nonlocal, [block.op.pc]);
  assert.deepEqual(exit.live, [block.op.id]);
  assert.deepEqual(at(block.op.pc).active, [seed]);
  assert.equal(at(block.op.pc).depth, 1);
});

test('a callback can transfer to the caller’s block or tagbody through a captured key', () => {
  const flow = compile(`(block stop (tagbody again
    (funcall (lambda (p) (if p (go again) (return-from stop))))))`);
  const { find, fn } = inspect(flow);
  const block = find('block'), body = find('tagbody'), call = find('call');
  assert.deepEqual(call.nonlocal, [...body.op.targets, block.op.pc]);
  assert(call.nonlocal.every(to => fn.resumes.includes(to)));
  assert.deepEqual(find('closure').live, [block.op.id, body.op.id]);
  const child = inspect(flow, 1);
  assert.deepEqual(child.at(0).active, [block.op.id, body.op.id]);
  assert.deepEqual(child.find('go').live, [body.op.id]);
  assert.deepEqual(child.find('return').live, [block.op.id]);
  assert.deepEqual(child.find('go').nonlocal, []);
  assert.deepEqual(child.find('return').nonlocal, []);
});

test('nested cleanup resumes the outer transfer and replacement cannot re-enter either cleanup', () => {
  const flow = compile(`(let ((saved 1))
    (catch :done (unwind-protect (unwind-protect (work) (observe saved)) (throw :done saved))))`);
  const { fn, find, at } = inspect(flow);
  const caught = find('catch'), outer = find('protect'), inner = find('protect', outer.pc + 1);
  const work = find('call'), replacement = find('throw'), firstResume = find('resume');
  assert.deepEqual(work.nonlocal, [inner.op.pc]);
  assert.deepEqual(work.live, find('bind').op.ids);
  assert.deepEqual(firstResume.nonlocal, [outer.op.pc]);
  assert.deepEqual(at(firstResume.normal[0]).normal, [outer.op.pc]);
  assert.deepEqual(replacement.nonlocal, [caught.op.pc]);
  assert.deepEqual(replacement.normal, []);
  assert(!fn.points.has(replacement.pc + 1));
  assert(fn.resumes.includes(outer.op.pc));
  assert(fn.resumes.includes(inner.op.pc));
  assert.deepEqual(at(caught.op.pc).active, find('bind').op.ids);
});

test('discard targets deliver no packet and IFBOUND can resume on either ordinary edge', () => {
  const flow = compile(`(multiple-value-prog1 (values 1 2)
    (catch :discard (throw :discard (values 9)))
    (block b (return-from b 3))
    (defvar *v* (init)))`);
  const { fn, find, at } = inspect(flow);
  for (const kind of ['block', 'catch'] as const) {
    const dest = find(kind);
    assert.equal(dest.op.context, 'discard');
    assert.equal(at(dest.op.pc).depth, 1);
  }
  const test = find('ifBound');
  assert.deepEqual(test.normal, [test.pc + 1, test.op.pc]);
  assert(test.normal.every(pc => fn.resumes.includes(pc)));
  assert.equal(find('done').depth, 1);
});

test('map validation detects lost captured roots, missing cleanup edges and impossible resumes', () => {
  const flow = compile(`(let ((only (cons 1 2)))
    (lambda (p) (catch :stop
      (unwind-protect (if p (work) (throw :stop 0)) (observe only)))))`);
  const { fn, at, find, code } = inspect(flow, 1);
  const call = find('call'), caught = find('catch'), exit = find('throw');
  assert.deepEqual(call.live, code.captures);
  assert.equal(call.live.length, 1);
  const reject = (delta: Partial<NativeFunction>, reason: RegExp) => {
    const functions = flow.functions.slice();
    functions[1] = { ...fn, ...delta };
    assert.throws(() => verifyNativeFlow({ ...flow, functions }), reason);
  };
  function change(pc: number, delta: Partial<NativePoint>, reason: RegExp) {
    const points = new Map(fn.points);
    points.set(pc, { ...at(pc), ...delta });
    reject({ points }, reason);
  }
  change(0, { active: [] }, /active map/);
  change(call.pc, { live: [] }, /live map/);
  change(exit.pc, { live: [] }, /live map/);
  change(call.pc, { nonlocal: [] }, /nonlocal map/);
  change(call.pc, { normal: [caught.op.pc] }, /normal map/);
  change(call.pc, { effect: 'direct' }, /incorrect effect/);
  change(caught.op.pc, { depth: 0 }, /packet depth/);
  change(caught.op.pc, { pc: 0 }, /misplaced point/);
  const absent = new Map(fn.points);
  absent.delete(call.pc);
  reject({ points: absent }, /reachable points/);
  const illegal = [...fn.points.keys()].find(pc => !fn.resumes.includes(pc))!;
  assert(Number.isInteger(illegal));
  reject({ resumes: [...fn.resumes, illegal] }, /resume destinations/);
  reject({ resumes: fn.resumes.filter(pc => pc !== call.pc + 1) }, /resume destinations/);
  reject({ id: 0 }, /function identity/);
  assert.throws(() => verifyNativeFlow({ ...flow, functions: [fn] }), /function count/);
  verifyNativeFlow(flow);
});

test('a stale read after scope exit and a bad unreachable immediate fail at their respective boundaries', () => {
  const flow = compile('(let ((a 1)) (let ((b 2)) b) a)');
  const { find } = inspect(flow);
  const inner = find('read'), outer = find('read', inner.pc + 1);
  outer.op.id = inner.op.id;
  assert.throws(() => verifyNativeFlow(flow), /inactive slot/);
  const unreachable = compile('(block exit (return-from exit 9) 17)');
  const { code, fn, find: seek } = inspect(unreachable);
  const pc = seek('return').pc + 1;
  assert(!fn.points.has(pc));
  const literal = code.instructions[pc];
  assert(literal.op === 'literal');
  literal.index = unreachable.program.literals.length;
  assert.throws(() => nativeFlow(unreachable.program), /invalid literal/);
});

test('an abandoned key in cleanup can signal before unwinding and a handler can select a different target', () => {
  for (const [body, transfer] of [
    ['(block inner (unwind-protect (return-from outer 1) (return-from inner 2)))', 'return'],
    ['(tagbody (unwind-protect (return-from outer 1) (go next)) next)', 'go'],
  ] as const) {
    const flow = compile(`(let ((saved (cons 1 2)))
      (catch :recover (block outer ${body}) (setq saved nil))
      saved)`);
    const { find, at } = inspect(flow);
    const saved = find('bind').op.ids[0], recovery = find('catch').op.pc;
    const replacement = find(transfer, find('return').pc + 1);
    assert(replacement.nonlocal.includes(recovery));
    // Ordinary completion overwrites SAVED. Only recovery needs the old cons.
    assert(!find('set').live.includes(saved));
    assert(replacement.live.includes(saved));
    assert(at(recovery).live.includes(saved));
  }
});

test('service failure enters the nearest cleanup even when the operation has a more local destination', () => {
  const flow = compile(`(let ((saved (cons 4 7)) (unused 5))
    (unwind-protect
      (progn (let () 0) (catch :ok 1)
             (block local (return-from local 2))
             (tagbody (go end) end)
             (unwind-protect 3 4)
             (setq saved nil))
      (record saved)))`);
  const { find, at } = inspect(flow);
  const [saved, unused] = find('bind').op.ids;
  const outer = find('protect'), inner = find('protect', outer.pc + 1);
  for (const op of ['scope', 'leave', 'catch', 'block', 'return', 'tagbody', 'go', 'protect'] as const) {
    const point = find(op, outer.pc + 1);
    assert(point.nonlocal.includes(outer.op.pc), op);
    assert(point.live.includes(saved), op);
    assert(!point.live.includes(unused), op);
    assert(point.active.includes(unused), op);
  }
  assert.deepEqual(find('cleanup').nonlocal, [inner.op.pc]);
  assert.deepEqual(find('resume').nonlocal, [outer.op.pc]);
  assert(!find('set').live.includes(saved));
  assert.deepEqual(at(outer.op.pc).live, [saved]);
});

test('throwing a native observer before SCOPE preserves the cleanup input across collection', () => {
  const session = new Session(new World(new Heap({ stress: true, verify: true })));
  try {
    session.evaluate('(defparameter *cleaned* nil)');
    let protectedBody = false, cleanups = 0;
    session.use(native(nativeWindow).observe(event => {
      if (event.op === 'protect') protectedBody = true;
      if (event.op === 'scope' && protectedBody) {
        protectedBody = false;
        session.world.heap.collect();
        throw Error('observer stopped before scope');
      }
      if (event.op === 'resume') cleanups++;
    }));
    assert.throws(() => session.evaluate(`(let ((saved (cons 4 7)))
      (unwind-protect (progn (let () 0) (setq saved nil))
        (setq *cleaned* saved)))`), /observer stopped before scope/);
    assert.equal(cleanups, 1);
    session.world.heap.collect();
    assert.equal(printer(session.world).print(session.use().evaluate('*cleaned*')[0]), '(4 . 7)');
  } finally { session.close(); }
});
