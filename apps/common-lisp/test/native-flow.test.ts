import assert from 'node:assert/strict';
import { test } from 'node:test';
import { World, bytecodeCompiler, reader } from '../src/index.ts';
import type { Instruction } from '../src/world/bytecode.ts';
import type { NativeFlow } from '../src/world/native-abi.ts';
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
