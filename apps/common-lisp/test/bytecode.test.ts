import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeCompiler, verifyBytecode, type Instruction } from '../src/world/bytecode.ts';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';

function code(source: string, w = new World()) {
  const input = reader(w, source, 'inspect.lisp');
  try {
    return bytecodeCompiler(w, input.read()!).get('bytecode');
  } finally {
    input.close();
  }
}

function find<K extends Instruction['op']>(ops: Instruction[], op: K) {
  const match = ops.find(x => x.op === op);
  assert(match, 'missing ' + op);
  return match as Instruction & { op: K };
}

test('bytecode stages share a literal table across functions without installing the definition', () => {
  const world = new World();
  const input = reader(world, '(defun f () (values 42 (lambda () 42)))', 'graph.lisp');
  const graph = bytecodeCompiler(world, input.read()!)
    .node('counts', ['bytecode'], b => b.functions.map(f => f.instructions.length));
  const stages = graph.stages();
  assert(stages.get('bytecode').label);
  assert(stages.describe().every(s => s.runs === 0));
  assert.equal(graph.get('counts').length, 3);
  const b = graph.get('bytecode');
  assert.equal(graph.runs('core'), 1);
  assert.deepEqual(b.literals, [world.heap.integer(42n)]);
  assert(b.functions.every(f => f.instructions.every(op => op.span.file === 'graph.lisp')));
  assert.equal(world.symbol(world.intern('F')).function.bound, false);
  input.close();
});

test('supplied and absent optional or keyword arguments meet at a binding', () => {
  const p = code('(lambda (x &optional (y (compute x) p) &rest tail &key (z y zp) &aux (s z)) (values s p zp tail))');
  const f = p.functions[1];
  const ops = f.instructions;
  assert.equal(f.required.length, 1);
  assert.equal(f.optional.length, 1);
  assert.equal(f.keys?.length, 1);
  assert.notEqual(f.rest, undefined);
  const defaults = ops.filter(x => x.op === 'argument' && x.pc !== undefined);
  assert.equal(defaults.length, 2);
  for (const arg of defaults) {
    assert(arg.op === 'argument' && arg.pc !== undefined);
    const bind = ops[arg.pc];
    assert(bind.op === 'bind' && bind.ids[0] === arg.id);
    const supplied = ops[arg.pc + 1];
    assert(supplied.op === 'supplied' && supplied.id === arg.id);
  }
});

test('DEFVAR skips its initializer on the bound path and DEFPARAMETER always evaluates it', () => {
  const w = new World();
  const ops = code('(defvar *foo* (compute))', w).functions[0].instructions;
  const yes = ops[find(ops, 'ifBound').pc];
  assert(yes.op === 'specialDef' && !yes.init);
  assert(find(ops, 'specialDef').init);
  assert(!code('(defparameter *foo* (compute))', w).functions[0].instructions.some(x => x.op === 'ifBound'));
});

test('parallel bindings commit together and recursive cells exist before closure construction', () => {
  const p = code('(let ((a 1) (b 2)) (labels ((f () (g a)) (g (v) (+ v b))) (f)))');
  const ops = p.functions[0].instructions;
  assert.equal(find(ops, 'bind').ids.length, 2);
  const reserve = find(ops, 'reserve');
  assert.equal(reserve.ids.length, 2);
  assert(ops.indexOf(reserve) < ops.indexOf(find(ops, 'closure')));
  assert(p.functions[1].captures.includes(reserve.ids[1]));
  const sequential = code('(let* ((a 1) (b a)) b)').functions[0].instructions;
  assert.equal(sequential.filter(op => op.op === 'bind').length, 2);
});

test('nested transfers keep lexical and dynamic targets distinct across function boundaries', () => {
  const p = code(`(block done (catch :out
    (tagbody (go end)
      (flet ((exit () (return-from done (values 1 2))))
        (unwind-protect (exit) (throw :out (values 3 4))))
      end)))`);
  const ops = p.functions[0].instructions;
  const block = find(ops, 'block');
  assert.equal(find(p.functions[1].instructions, 'return').id, block.id);
  assert.equal(ops[block.pc - 1].op, 'leave');
  assert.equal(ops[find(ops, 'catch').pc - 1].op, 'leave');
  const tag = find(ops, 'tagbody');
  const go = find(ops, 'go');
  assert.equal(ops[tag.targets[go.index]].op, 'leave');
  assert.equal(ops[find(ops, 'protect').pc - 1].op, 'cleanup');
  go.index = tag.targets.length;
  assert.throws(() => verifyBytecode(p), /invalid tag index/);
});

test('scope results, saved packets, cleanup and transfer continuations carry the enclosing demand', () => {
  const p = code(`(multiple-value-call #'list
    (multiple-value-prog1 (values 1 2) (catch :x (throw :x (values 3 4))))
    (values (block b (return-from b (values))) (unwind-protect (values 5 6) (cleanup))))`);
  const ops = p.functions[0].instructions;
  assert.equal(find(ops, 'block').context, 'one');
  assert.equal(find(ops, 'catch').context, 'discard');
  assert.equal(find(ops, 'mvCall').count, 2);
  const resume = ops.indexOf(find(ops, 'resume'));
  assert.equal(ops[resume + 1].op, 'one');
  const b = code('(multiple-value-bind (a b) (values 1 2) (values b a))');
  assert.equal(find(b.functions[0].instructions, 'mvBind').ids.length, 2);
});

test('verification diagnoses an invalid branch target and mismatched packet depths at a join', () => {
  const p = code('(if x 1 2)');
  const ops = p.functions[0].instructions;
  const branch = find(ops, 'branch');
  const target = branch.pc;
  branch.pc = ops.length;
  assert.throws(() => verifyBytecode(p), /instruction \d+: invalid target/);
  branch.pc = target;
  // Taking the else path now produces no packet.
  ops[target] = { op: 'jump', pc: find(ops, 'jump').pc, span: branch.span };
  assert.throws(() => verifyBytecode(p), /inconsistent packet depth/);
});

test('verification checks all addresses but does not impose fallthrough on unreachable instructions', () => {
  const p = code('(block x (return-from x 0) 17)');
  const ops = p.functions[0].instructions;
  const tail = ops[ops.indexOf(find(ops, 'return')) + 1];
  assert(tail.op === 'literal');
  tail.index = p.literals.length;
  assert.throws(() => verifyBytecode(p), /invalid literal/);
  ops[ops.indexOf(tail)] = { op: 'drop', span: tail.span };
  verifyBytecode(p);
});

test('an instruction cannot consume the operand that an enclosing call owns', () => {
  const p = code('(foo (let () 3))');
  const ops = p.functions[0].instructions;
  const body = find(ops, 'literal');
  ops[ops.indexOf(body)] = { op: 'drop', span: body.span };
  assert.throws(() => verifyBytecode(p), /packet stack underflow/);
});

test('normal and exceptional cleanup entries share a pending record and one continuation', () => {
  const p = code('(unwind-protect (values 1 2) (unwind-protect (work) (cleanup)))');
  const ops = p.functions[0].instructions;
  const outer = find(ops, 'protect');
  const first = outer.pc;
  // Jumping directly to RESUME would skip cleanup only on the transfer path.
  outer.pc = ops.length - 2;
  assert.equal(ops[outer.pc].op, 'resume');
  assert.throws(() => verifyBytecode(p), /invalid cleanup entry/);
  outer.pc = first;
  const save = find(ops, 'cleanup');
  // A dropped packet has the correct depth but no saved result to resume.
  ops[ops.indexOf(save)] = { op: 'drop', span: save.span };
  assert.throws(() => verifyBytecode(p), /inconsistent control scope/);
});

test('storage follows recursive reservations and shared mutation, independently of function capture', () => {
  const flet = code('(flet ((f (x) x)) (lambda () (f 1)))');
  const f = flet.bindings.find(b => b.kind === 'function')!;
  assert.equal(f.captured, true);
  assert.equal(f.indirect, false);
  const labels = code('(labels ((f (x) (if x (f nil) 1))) (f t))');
  const reserved = labels.bindings.find(b => b.kind === 'function')!;
  assert.equal(reserved.indirect, true);
  reserved.indirect = false;
  assert.throws(() => verifyBytecode(labels), /inconsistent storage/);
  const mutation = code('(let ((x 1)) (lambda () (incf x)))');
  const variable = mutation.bindings.find(b => b.assigned)!;
  assert.equal(variable.indirect, true);
  variable.indirect = false;
  assert.throws(() => verifyBytecode(mutation), /inconsistent storage/);
});
