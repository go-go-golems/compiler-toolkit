import { tk, type AnyBuilder, type AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid, type Label, type MidPlan, type MidProgram } from '@go-go-golems/ctk-mid';
import type { Bytecode } from './bytecode.ts';
import { emitLoop, type LoopPlan } from './native-loop.ts';
import { emitStack } from './native-stack-mid.ts';
import type { StackPlan } from './native-stack.ts';
import { read } from './native-reads.ts';
import { inline } from './native-arithmetic.ts';
import { emitKernel, type Kernel } from './kernel.ts';
import { header, needsService, type FunctionSites, type NativeSites } from './native-abi.ts';
import type { World } from './world.ts';

/** @internal Keep the verified frame protocol independent of how a proved
 * integer body is emitted. The in-process target requires a call-free body. */
export function emitFunction(b: AnyBuilder, program: Bytecode, fn: FunctionSites, world: World,
    { loop, stack, emit = emitKernel }: { loop?: LoopPlan; stack?: StackPlan; emit?: typeof emitKernel }) {
  const c = new MidControl(b);
  const { layout, points, resumes } = fn;
  const { instructions, required } = program.functions[fn.id];
  const word = (x: number | bigint) => b['i64.const'](BigInt(x));
  const base = b['i32.const'](0), zero = word(0), one = word(1), nil = word(world.nil);
  const at = (lane: number) => ({ align: 3, offset: 8 * lane });
  const load = (lane: number) => b['i64.load'](base, at(lane));
  const store = (lane: number, value: V) => b['i64.store'](base, value, at(lane));
  const truth = (test: V) => b.select(word(world.t), nil, test);
  function writePacket(index: number, values: V[]) {
    const { offset } = layout.packets[index];
    store(offset, word(values.length));
    if (!values.length) store(offset + 1, nil);
    values.forEach((value, i) => store(offset + 1 + i, value));
  }
  function assign(id: number, value: V) {
    const offset = layout.locals.get(id)!;
    store(offset, value);
    store(offset + 1, one);
  }

  // Total integer operations can run tentatively. Neither the entry nor a
  // helper use publishes an answer until every input and dependency passes.
  function arithmetic(k: Kernel, args: V[], valid: V) {
    const require = (check: V) => { valid = b['i32.and'](valid, check); };
    for (const name of k.dependencies) require(b['i64.eq'](load(layout.functions.get(name)! + 1), one));
    const bound = k.bound * 2n;
    for (const arg of args) {
      require(b['i64.eqz'](b['i64.and'](arg, one)));
      require(b['i64.ge_s'](arg, word(-bound)));
      require(b['i64.le_s'](arg, word(bound)));
    }
    const raw = emit(b, k, args.map(arg => b['i64.shr_s'](arg, one)));
    return { valid, value: b['i64.shl'](raw, one) };
  }

  function guardedCall(pc: number, operator: string | Kernel, depth: number, primary: (index: number) => V) {
    const op = instructions[pc];
    if (op.op !== 'call') throw Error('expected native call');
    const index = depth - op.count - 1;
    const offset = layout.functions.get(op.direct!)!;
    const same = b['i64.eq'](load(offset), primary(index));
    const valid = b['i32.and'](same, b['i64.eq'](load(offset + 1), one));
    const args = Array.from({ length: op.count }, (_, i) => primary(index + 1 + i));
    const offsetRead = layout.reads?.get(pc);
    if (offsetRead !== undefined) {
      const prepared = b['i64.eq'](load(offsetRead + read.valid), one);
      const receiver = b['i64.eq'](load(offsetRead + read.receiver), args[0]);
      const index = b['i64.eq'](load(offsetRead + read.index), args[1]);
      const matched = b['i32.and'](prepared, b['i32.and'](receiver, index));
      return { valid: b['i32.and'](valid, matched), value: load(offsetRead + read.value) };
    }
    return typeof operator === 'string' ? inline(b, operator, args, truth, nil, valid)
      : arithmetic(operator, args, valid);
  }

  // The only entry into the middle of a straight-line region is an explicit
  // continuation or branch target. Count straight-line steps at its end.
  const starts = new Set(resumes);
  for (const { pc, normal } of points.values()) {
    const op = instructions[pc];
    if (op.op === 'jump' || op.op === 'branch' || (op.op === 'argument' && op.pc !== undefined))
      for (const target of normal) starts.add(target);
  }
  const blocks = new Map<number, Label>();
  for (const pc of starts) blocks.set(pc, c.label('pc' + pc + '_', ['i64', 'i64']));
  const exit = c.label('request', ['i64', 'i64', 'i64', 'i64']);
  const invalid = c.label('invalid');
  c.markCold(invalid);
  const entry = load(header.pc);
  const start = (pc: number) => blocks.get(pc)!.block.to(zero, zero);
  if (resumes.length === 1) {
    b.br(b['i64.eqz'](entry), start(0), invalid.block.to());
  } else {
    // Native switch tables are indexed from zero. Reject high bits before
    // narrowing and populate all holes, including ordinary branch targets.
    const size = resumes[resumes.length - 1] + 1;
    c.branchOut(b['i64.ge_u'](entry, word(size)), invalid);
    const cases = Array.from({ length: size }, (_, i) => [i, invalid.block.to()]);
    for (const pc of resumes) cases[pc] = [pc, start(pc)];
    b.switch(b['i32.wrap_i64'](entry), cases, invalid.block.to());
  }
  c.bind(invalid);
  store(header.exit, word(-1));
  c.ret();

  function finishKernel(packet: V[]) {
    writePacket(0, packet);
    store(header.kernel, one);
    c.goto(exit, word(instructions.length - 1), zero, zero, zero);
  }

  // This proof only applies at entry to a pure definition. A failed test
  // continues at PC zero before any parameters or operands have been written.
  function specialize(k: Kernel) {
    const args = required.map(id => load(layout.args.get(id)!));
    const { valid, value } = arithmetic(k, args, b['i32.const'](1));
    const ordinary = c.label('ordinary');
    c.branchOut(b['i32.eqz'](valid), ordinary);
    required.forEach((id, i) => assign(id, args[i]));
    finishKernel([value]);
    c.bind(ordinary);
    store(header.kernel, word(-1));
  }

  for (const [first, block] of blocks) {
    const [count, fast] = c.bind(block);
    if (first === 0 && stack) {
      const ordinary = c.label('ordinaryStack');
      emitStack(b, c, stack, world, ordinary);
      c.bind(ordinary);
    }
    if (first === 0 && fn.kernel) specialize(fn.kernel);
    if (first === 0 && loop) {
      const ordinary = c.label('ordinaryLoop');
      emitLoop(b, program.functions[fn.id], layout, loop, {
        nil, word, load, literal: i => word(program.literals[i]), call: guardedCall, ordinary,
        commit(packet, local) {
          for (const id of points.get(instructions.length - 1)!.active) assign(id, local(id));
          finishKernel(packet);
        },
      });
      c.bind(ordinary);
      store(header.kernel, word(-1));
    }
    const steps = (n: number) => n ? b['i64.add'](count, word(n)) : count;

    // Only packets still on the stack at a transfer need stores. The map is
    // local to this straight-line block. Every push replaces its depth, so a
    // consumed value cannot reappear. Absent means untouched, null means
    // project the existing primary to one value, [] means return zero values.
    const pending = new Map<number, V[] | null>();
    function primary(index: number) {
      const values = pending.get(index);
      return values ? values[0] ?? nil : load(layout.packets[index].offset + 1);
    }
    function flush(depth: number, from = 0) {
      for (const [index, values] of pending) {
        if (index < from || index >= depth) continue;
        if (values === null) store(layout.packets[index].offset, one);
        else writePacket(index, values);
      }
    }

    for (let pc = first; ; pc++) {
      const point = points.get(pc)!, { depth } = point;
      const op = instructions[pc];
      const before = pc - first;
      if (needsService(fn, point, op)) {
        flush(depth);
        c.goto(exit, word(pc), steps(before), fast, zero);
        break;
      }
      if (op.op === 'branch') {
        flush(depth - 1);
        const total = steps(before + 1);
        b.br(b['i64.eq'](primary(depth - 1), nil),
          blocks.get(op.pc)!.block.to(total, fast), blocks.get(pc + 1)!.block.to(total, fast));
        break;
      }
      if (op.op === 'jump') {
        flush(depth);
        c.goto(blocks.get(op.pc)!, steps(before + 1), fast);
        break;
      }
      if (op.op === 'argument' && op.pc !== undefined) {
        flush(depth);
        const offset = layout.args.get(op.id)!, total = steps(before + 1);
        c.branchOut(b['i64.eqz'](load(offset + 1)), blocks.get(pc + 1)!, total, fast);
        writePacket(depth, [load(offset)]);
        c.goto(blocks.get(op.pc)!, total, fast);
        break;
      }
      if (op.op === 'function') {
        flush(depth);
        const callee = load(layout.functions.get(op.name)!);
        c.branchOut(b['i64.eqz'](callee), exit, word(pc), steps(before), fast, zero);
        writePacket(depth, [callee]);
        c.goto(blocks.get(pc + 1)!, steps(before + 1), fast);
        break;
      }
      if (op.op === 'call') {
        const index = depth - op.count - 1;
        const result = guardedCall(pc, fn.calls.get(pc)!, depth, primary);
        // Both paths need the prefix. Only a miss publishes the original
        // operands. A hit replaces the whole call with one result packet.
        flush(index);
        const hit = c.label('hit'), miss = c.label('miss');
        c.markCold(miss);
        c.branch(result.valid, hit, miss);
        c.bind(miss);
        flush(depth, index);
        c.goto(exit, word(pc), steps(before), fast, one);
        c.bind(hit);
        writePacket(index, [result.value]);
        c.goto(blocks.get(pc + 1)!, steps(before + 1), b['i64.add'](fast, one));
        break;
      }
      switch (op.op) {
        case 'literal': pending.set(depth, [word(program.literals[op.index])]); break;
        case 'argument': pending.set(depth, [load(layout.args.get(op.id)!)]); break;
        case 'supplied': pending.set(depth, [truth(b['i64.eq'](load(layout.args.get(op.id)! + 1), one))]); break;
        case 'read': pending.set(depth, [load(layout.locals.get(op.id)!)]); break;
        case 'set': assign(op.target as number, primary(depth - 1)); break;
        case 'bind': op.ids.forEach((id, i) => assign(id, primary(depth - op.ids.length + i))); break;
        case 'values': {
          const index = depth - op.count;
          pending.set(index, Array.from({ length: op.count }, (_, i) => primary(index + i)));
          break;
        }
        case 'one': {
          const top = depth - 1;
          pending.set(top, pending.get(top) ? [primary(top)] : null);
          break;
        }
        case 'drop': break;
        default: throw Error('missing native lowering for ' + op.op);
      }
      if (blocks.has(pc + 1)) {
        flush(points.get(pc + 1)!.depth);
        c.goto(blocks.get(pc + 1)!, steps(before + 1), fast);
        break;
      }
    }
  }

  const [pc, steps, fast, misses] = c.bind(exit);
  store(header.exit, pc);
  store(header.steps, steps);
  store(header.fast, fast);
  store(header.misses, misses);
  c.ret();
}

type Unit = { sites: NativeSites; loops: ReadonlyMap<number, LoopPlan>; stacks?: ReadonlyMap<number, StackPlan> };

/** Lower a linked unit. The widest function determines the page count,
 * while the export number is dense across all constituent programs. */
export function lowerNative(units: readonly Unit[], world: World, plan: MidPlan): MidProgram {
  let words = 0;
  for (const { sites, stacks } of units)
    for (const fn of sites.functions) words = Math.max(words, stacks?.get(fn.id)?.layout.words ?? fn.layout.words);
  const pages = Math.ceil(words * 8 / 65536);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }],
    exports: [{ kind: 'memory', name: 'memory', index: 0 }],
  });
  let index = 0;
  for (const { sites, loops, stacks } of units) for (const fn of sites.functions) {
    const name = 'fn' + index++;
    const id = p.declare(name, [], []);
    p.define(id, b => emitFunction(b, sites.program, fn, world, { loop: loops.get(fn.id), stack: stacks?.get(fn.id) }));
    p.exportFunction(name, id);
  }
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  plan.run(program.ir);
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  return program;
}
