import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl, SsaBuilder, type Label } from '@go-go-golems/ctk-mid';
import type { Bytecode, Code, Instruction } from './bytecode.ts';
import type { Context } from './core.ts';
import type { Word } from './heap.ts';
import type { BoundKernel, Kernel, Lookup } from './kernel.ts';
import type { FrameLayout, LoopSummary, NativeFunction } from './native-abi.ts';
import { inlineOperator } from './native-arithmetic.ts';
import type { World } from './world.ts';

type Destination = { pc: number; base: number; context?: Context };

export interface LoopPlan {
  summary: LoopSummary;
  /** Only actual edges of the private path contribute to packet widths. */
  widths: ReadonlyMap<number, readonly number[]>;
  heads: ReadonlySet<number>;
  transfers: ReadonlyMap<number, Destination>;
  operators: ReadonlyMap<number, string | Kernel>;
  helpers: ReadonlyMap<Word, BoundKernel>;
  resultWidth: number;
}

/** Recognize a private, restartable function. The ordinary flow already
 * verifies depth, lexical scope and nonlocal destinations. Here the extra
 * fact is the width of each packet under successful primitive guards. */
export function planLoop(program: Bytecode, fn: NativeFunction, world: World, lookup: Lookup): LoopPlan | undefined {
  const code = program.functions[fn.id], ops = code.instructions;
  if (code.captures.length || code.optional.length || code.rest !== undefined || code.keys ||
      !ops.some(op => op.op === 'go')) return;
  const direct = (id: number) => {
    const b = program.bindings[id];
    return b.kind === 'lexical' && b.owner === fn.id && !b.indirect;
  };
  if (!code.required.every(direct)) return;

  const blocks = new Map<number, Extract<Instruction, { op: 'block' | 'tagbody' }>>();
  for (const op of ops) {
    if (op.op !== 'block' && op.op !== 'tagbody') continue;
    if (blocks.has(op.id) || program.bindings[op.id].kind !== 'exit') return;
    blocks.set(op.id, op);
  }
  const widths = new Map<number, number[]>([[0, []]]);
  const heads = new Set([0]), operators = new Map<number, string | Kernel>();
  const helpers = new Map<Word, BoundKernel>();
  const transfers = new Map<number, Destination>();
  let backEdges = 0, resultWidth: number | undefined;
  function join(pc: number, incoming: number[]) {
    if (fn.points.get(pc)?.depth !== incoming.length) return false;
    const before = widths.get(pc);
    if (before) return before.every((n, i) => n === incoming[i]);
    widths.set(pc, incoming);
    return true;
  }
  // Map iteration visits each new key once. Only equal vectors can meet.
  for (const [pc, before] of widths) {
    const op = ops[pc], point = fn.points.get(pc)!;
    const d = before.length, shape = before.slice();
    switch (op.op) {
      case 'argument':
        if (op.pc !== undefined || !code.required.includes(op.id)) return;
        shape.push(1);
        break;
      case 'literal': case 'function': shape.push(1); break;
      case 'read':
        if (!direct(op.id)) return;
        shape.push(1);
        break;
      case 'set':
        if (typeof op.target !== 'number' || !direct(op.target) || before[d - 1] !== 1) return;
        break;
      case 'bind': case 'mvBind':
        if (!op.ids.every(direct)) return;
        if (op.op === 'bind') {
          if (before.slice(d - op.ids.length).some(n => n !== 1)) return;
          shape.length -= op.ids.length;
        } else shape.pop();
        break;
      case 'values':
        if (before.slice(d - op.count).some(n => n !== 1)) return;
        shape.length -= op.count;
        shape.push(op.count);
        break;
      case 'drop': shape.pop(); break;
      case 'one': shape[d - 1] = 1; break;
      case 'call': {
        if (op.direct === undefined || before.slice(d - op.count - 1).some(n => n !== 1)) return;
        const operator = inlineOperator(world, op.direct, op.count);
        if (operator) operators.set(pc, operator);
        else {
          const helper = lookup(op.direct);
          if (!helper || helper.proof.arity !== op.count) return;
          operators.set(pc, helper.proof);
          helpers.set(op.direct, helper);
        }
        shape.length -= op.count;
        break;
      }
      case 'block': case 'tagbody': case 'scope': case 'leave': break;
      case 'branch': case 'jump':
        // The compiler emits backward transfers as GO. Every private cycle
        // must take a counted edge, including a self-directed jump.
        if (op.pc <= pc) return;
        if (op.op === 'branch') {
          if (shape.pop() !== 1) return;
          heads.add(pc + 1);
        }
        heads.add(op.pc);
        break;
      case 'return': case 'go': {
        const decl = blocks.get(op.id);
        if (point.nonlocal.length !== 1 || !point.active.includes(op.id)) return;
        const to = point.nonlocal[0], depth = fn.points.get(to)!.depth;
        heads.add(to);
        if (op.op === 'go') {
          if (decl?.op !== 'tagbody' || decl.targets[op.index] !== to || depth > d) return;
          if (to <= pc) backEdges++;
          transfers.set(pc, { pc: to, base: depth });
          shape.length = depth;
        } else {
          if (decl?.op !== 'block' || decl.pc !== to || to <= pc) return;
          const base = depth - Number(decl.context !== 'discard');
          if (base < 0 || base >= d) return;
          transfers.set(pc, { pc: to, base, context: decl.context });
          shape.length = base;
          if (decl.context !== 'discard') shape.push(decl.context === 'one' ? 1 : before[d - 1]);
        }
        if (!join(to, shape)) return;
        continue;
      }
      case 'done':
        if (pc !== ops.length - 1 || d !== 1 || point.active.some(id => !direct(id))) return;
        resultWidth = before[0];
        continue;
      default: return;
    }
    for (const to of point.normal) if (!join(to, shape)) return;
  }
  if (!backEdges || resultWidth === undefined) return;
  const summary = { points: widths.size, calls: operators.size, helpers: helpers.size, backEdges };
  return { widths, heads, transfers, operators, helpers, resultWidth, summary };
}

/** All operations use the outer dispatcher's representation and guards.
 * Only commit may write the activation. A failed attempt still has the
 * original arguments and an empty operand stack at PC zero. */
interface LoopEmission {
  nil: V;
  word(x: number | bigint): V;
  load(offset: number): V;
  literal(index: number): V;
  call(pc: number, operator: string | Kernel, depth: number, primary: (index: number) => V): { valid: V; value: V };
  ordinary: Label;
  commit(packet: V[], local: (id: number) => V): void;
}

// Bound one synchronous speculation to one complete code-space scan, the
// longest linear traversal exercised by the CL-PPCRE workload (CL-022, section 3).
export const attempts = 0x110000;

export function emitLoop(b: AnyBuilder, code: Code, layout: FrameLayout, plan: LoopPlan, out: LoopEmission) {
  const c = new MidControl(b);
  const ssa = c.ssa = new SsaBuilder(b, []);
  ssa.adopt(out.ordinary.block);
  const read = (v: number) => ssa.readVar(v, b.current);
  const write = (v: number, x: V) => ssa.writeVar(v, b.current, x);
  const budget = ssa.addVar('i64');
  const labels = new Map<number, Label>();
  const locals: number[] = [], packets: number[][] = [];
  const local = (id: number) => locals[id] ??= ssa.addVar('i64');
  const slot = (depth: number, i = 0) => (packets[depth] ??= [])[i] ??= ssa.addVar('i64');
  const put = (depth: number, x: V) => write(slot(depth), x);
  const label = (pc: number) => labels.get(pc)!;
  for (const pc of plan.heads) labels.set(pc, c.label('scalar' + pc + '_', [], true));
  write(budget, out.word(attempts));
  c.goto(label(0));
  for (const [head, block] of labels) {
    c.bind(block);
    run: for (let pc = head; ; pc++) {
      const op = code.instructions[pc], widths = plan.widths.get(pc)!;
      const d = widths.length, top = d - 1;
      const primary = (index: number) => widths[index] ? read(slot(index)) : out.nil;
      const packet = (index: number) => Array.from({ length: widths[index] }, (_, i) => read(slot(index, i)));
      switch (op.op) {
        case 'scope': case 'block': case 'tagbody': case 'leave': case 'drop': break;
        case 'literal': put(d, out.literal(op.index)); break;
        case 'argument': put(d, out.load(layout.args.get(op.id)!)); break;
        case 'read': put(d, read(local(op.id))); break;
        case 'set': write(local(op.target as number), primary(top)); break;
        case 'bind':
          op.ids.forEach((id, i) => write(local(id), primary(d - op.ids.length + i)));
          break;
        case 'mvBind':
          op.ids.forEach((id, i) => write(local(id), i < widths[top] ? read(slot(top, i)) : out.nil));
          break;
        case 'one': put(top, primary(top)); break;
        case 'values': {
          const base = d - op.count;
          for (let i = 0; i < op.count; i++) write(slot(base, i), primary(base + i));
          break;
        }
        case 'function': {
          const callee = out.load(layout.functions.get(op.name)!);
          c.branchOut(b['i64.eqz'](callee), out.ordinary);
          put(d, callee);
          break;
        }
        case 'call': {
          const result = out.call(pc, plan.operators.get(pc)!, d, primary);
          c.branchOut(b['i32.eqz'](result.valid), out.ordinary);
          put(d - op.count - 1, result.value);
          break;
        }
        case 'branch':
          c.branch(b['i64.eq'](primary(top), out.nil), label(op.pc), label(pc + 1));
          break run;
        case 'jump': c.goto(label(op.pc)); break run;
        case 'go': case 'return': {
          const target = plan.transfers.get(pc)!;
          if (target.pc <= pc) {
            const left = read(budget);
            c.branchOut(b['i64.eqz'](left), out.ordinary);
            write(budget, b['i64.sub'](left, out.word(1)));
          }
          if (target.context === 'one') put(target.base, primary(top));
          if (target.context === 'all') packet(top).forEach((v, i) => write(slot(target.base, i), v));
          c.goto(label(target.pc));
          break run;
        }
        case 'done':
          out.commit(packet(top), id => read(local(id)));
          break run;
        default: throw Error('unproven private instruction ' + op.op);
      }
      if (labels.has(pc + 1)) {
        c.goto(label(pc + 1));
        break;
      }
    }
  }
  for (const block of labels.values()) c.seal(block);
  if (ssa.zero.size) throw Error('missing native loop definition');
}
