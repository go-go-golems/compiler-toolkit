import { tk, type AnyBuilder, type AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid, type Label, type MidPlan, type MidProgram } from '@go-go-golems/ctk-mid';
import type { Bytecode } from './bytecode.ts';
import type { Word } from './heap.ts';
import { emitKernel, type Kernel } from './kernel.ts';
import { header, type FunctionSites, type NativeSites } from './native-abi.ts';
import type { World } from './world.ts';

/** Recognize the standard symbol, irrespective of its current definition.
 * Actual callee identity and the original primitive flag are runtime facts. */
export function inlineOperator(world: World, name: Word, arity: number): string | undefined {
  const operator = world.symbol(name).name;
  switch (operator) {
    case '+': case '*': break;
    case '-': case '<': case '<=': case '>': case '>=': case '=':
      if (arity === 0) return;
      break;
    // Beyond two operands /= requires all-pairs distinctness. Retain the
    // primitive's linear set algorithm instead of emitting quadratic code.
    case '/=': if (arity !== 1 && arity !== 2) return; break;
    case 'EQ': if (arity !== 2) return; break;
    case '1+': case '1-': case 'ZEROP': case 'NOT': case 'NULL':
      if (arity !== 1) return;
      break;
    default: return;
  }
  if (world.cl(operator) === name) return operator;
}

const relations = new Map([
  ['<', 'i64.lt_s'], ['<=', 'i64.le_s'], ['>', 'i64.gt_s'], ['>=', 'i64.ge_s'],
  ['=', 'i64.eq'], ['/=', 'i64.ne'],
]);

/** All candidate expressions are total machine operations. Only commit a
 * result after proving the entire call, including every partial sum/product. */
function inline(b: AnyBuilder, operator: string, args: V[], truth: (test: V) => V, nil: V, valid: V) {
  const word = (x: bigint) => b['i64.const'](x);
  const require = (test: V) => { valid = b['i32.and'](valid, test); };
  if (operator === 'EQ') return { valid, value: truth(b['i64.eq'](args[0], args[1])) };
  if (operator === 'NOT' || operator === 'NULL') return { valid, value: truth(b['i64.eq'](args[0], nil)) };

  if (args.length) {
    const tags = args.reduce((x, y) => b['i64.or'](x, y));
    require(b['i64.eqz'](b['i64.and'](tags, word(1n))));
  }
  if (operator === 'ZEROP') return { valid, value: truth(b['i64.eqz'](args[0])) };
  const relation = relations.get(operator);
  if (relation) {
    let test = b['i32.const'](1);
    for (let i = 1; i < args.length; i++)
      test = b['i32.and'](test, b[relation](args[i - 1], args[i]));
    return { valid, value: truth(test) };
  }

  if (!args.length) return { valid, value: word(operator === '*' ? 2n : 0n) };
  if (operator === '1+' || operator === '1-') {
    operator = operator[1];
    args.push(word(2n));
  } else if (operator === '-' && args.length === 1) args.unshift(word(0n));

  let value = args[0];
  for (let i = 1; i < args.length; i++) {
    const x = value, y = args[i];
    if (operator === '*') {
      // One operand remains tagged. An exact tagged product needs its
      // high 64 bits to replicate the sign of the low 64 bits.
      const raw = b['i64.shr_s'](x, word(1n));
      value = b['i64.mul'](raw, y);
      require(b['i64.eq'](b['i64.mulh_s'](raw, y), b['i64.shr_s'](value, word(63n))));
    } else {
      value = operator === '+' ? b['i64.add'](x, y) : b['i64.sub'](x, y);
      const signs = operator === '+' ? b['i64.xor'](y, value) : b['i64.xor'](x, y);
      require(b['i64.ge_s'](b['i64.and'](signs, b['i64.xor'](x, value)), word(0n)));
    }
  }
  return { valid, value };
}

function emitFunction(b: AnyBuilder, program: Bytecode, fn: FunctionSites, world: World) {
  const c = new MidControl(b);
  const { layout, points, resumes } = fn;
  const { instructions, required } = program.functions[fn.id];
  const word = (x: number | bigint) => b['i64.const'](BigInt(x));
  const base = b['i32.const'](0), zero = word(0), one = word(1), nil = word(world.nil);
  const at = (lane: number) => ({ align: 3, offset: 8 * lane });
  const load = (lane: number) => b['i64.load'](base, at(lane));
  const store = (lane: number, value: V) => b['i64.store'](base, value, at(lane));
  const truth = (test: V) => b.select(word(world.t), nil, test);
  const primary = (index: number) => load(layout.packets[index].offset + 1);
  function packet(index: number, values: V[]) {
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

  // This proof only applies at entry to a pure definition. A failed test
  // continues at PC zero before any parameters or operands have been written.
  function specialize(k: Kernel) {
    const args = required.map(id => load(layout.args.get(id)!));
    let valid = b['i32.const'](1);
    const require = (check: V) => { valid = b['i32.and'](valid, check); };
    for (const name of k.dependencies) require(b['i64.eq'](load(layout.functions.get(name)! + 1), one));
    const bound = k.bound * 2n;
    for (const arg of args) {
      require(b['i64.eqz'](b['i64.and'](arg, one)));
      require(b['i64.ge_s'](arg, word(-bound)));
      require(b['i64.le_s'](arg, word(bound)));
    }
    const ordinary = c.label('ordinary');
    c.branchOut(b['i32.eqz'](valid), ordinary);
    const raw = emitKernel(b, k, args.map(arg => b['i64.shr_s'](arg, one)));
    required.forEach((id, i) => assign(id, args[i]));
    packet(0, [b['i64.shl'](raw, one)]);
    store(header.kernel, one);
    c.goto(exit, word(instructions.length - 1), zero, zero, zero);
    c.bind(ordinary);
    store(header.kernel, word(-1));
  }

  for (const [first, block] of blocks) {
    const [count, fast] = c.bind(block);
    if (first === 0 && fn.kernel) specialize(fn.kernel);
    const steps = (n: number) => n ? b['i64.add'](count, word(n)) : count;
    for (let pc = first; ; pc++) {
      const point = points.get(pc)!, { depth } = point;
      const op = instructions[pc];
      const operator = fn.calls.get(pc);
      const before = pc - first;
      if (point.effect === 'service' || (op.op === 'call' && !operator)) {
        c.goto(exit, word(pc), steps(before), fast, zero);
        break;
      }
      const next = (target: number) => blocks.get(target)!.block.to(steps(before + 1), fast);
      if (op.op === 'branch') {
        b.br(b['i64.eq'](primary(depth - 1), nil), next(op.pc), next(pc + 1));
        break;
      }
      if (op.op === 'jump') {
        c.goto(blocks.get(op.pc)!, steps(before + 1), fast);
        break;
      }
      if (op.op === 'argument' && op.pc !== undefined) {
        const offset = layout.args.get(op.id)!;
        c.branchOut(b['i64.eqz'](load(offset + 1)), blocks.get(pc + 1)!, steps(before + 1), fast);
        packet(depth, [load(offset)]);
        c.goto(blocks.get(op.pc)!, steps(before + 1), fast);
        break;
      }
      if (op.op === 'call') {
        const index = depth - op.count - 1;
        const offset = layout.functions.get(op.direct!)!;
        const same = b['i64.eq'](load(offset), primary(index));
        const original = b['i64.eq'](load(offset + 1), one);
        const args = Array.from({ length: op.count }, (_, i) => primary(index + 1 + i));
        const result = inline(b, operator!, args, truth, nil, b['i32.and'](same, original));
        c.branchOut(b['i32.eqz'](result.valid), exit, word(pc), steps(before), fast, one);
        packet(index, [result.value]);
        c.goto(blocks.get(pc + 1)!, steps(before + 1), b['i64.add'](fast, one));
        break;
      }
      switch (op.op) {
        case 'literal': packet(depth, [word(program.literals[op.index])]); break;
        case 'argument': packet(depth, [load(layout.args.get(op.id)!)]); break;
        case 'supplied': packet(depth, [truth(b['i64.eq'](load(layout.args.get(op.id)! + 1), one))]); break;
        case 'read': packet(depth, [load(layout.locals.get(op.id)!)]); break;
        case 'set': assign(op.target as number, primary(depth - 1)); break;
        case 'bind': op.ids.forEach((id, i) => assign(id, primary(depth - op.ids.length + i))); break;
        case 'values': {
          const index = depth - op.count;
          packet(index, Array.from({ length: op.count }, (_, i) => primary(index + i)));
          break;
        }
        case 'one': store(layout.packets[depth - 1].offset, one); break;
        case 'drop': break;
        case 'function': {
          const callee = load(layout.functions.get(op.name)!);
          c.branchOut(b['i64.eqz'](callee), exit, word(pc), steps(before), fast, zero);
          packet(depth, [callee]);
          break;
        }
        default: throw Error('missing native lowering for ' + op.op);
      }
      if (blocks.has(pc + 1)) {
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

/** Lower the complete linked unit. Only one synchronous frame uses its
 * scratch memory at a time, so the widest function determines the page count. */
export function lowerNative(sites: NativeSites, world: World, plan: MidPlan): MidProgram {
  const words = sites.functions.reduce((n, fn) => Math.max(n, fn.layout.words), 0);
  const pages = Math.ceil(words * 8 / 65536);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }],
    exports: [{ kind: 'memory', name: 'memory', index: 0 }],
  });
  for (const fn of sites.functions) {
    const name = 'fn' + fn.id;
    const id = p.declare(name, [], []);
    p.define(id, b => emitFunction(b, sites.program, fn, world));
    p.exportFunction(name, id);
  }
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  plan.run(program.ir);
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  return program;
}
