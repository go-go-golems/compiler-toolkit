import { arity, binaryOps, comparisons, Reader } from '@go-go-golems/ctk-jvm/classfile';
import type { ClassFile, StaticMethod } from '@go-go-golems/ctk-jvm/classfile';

type Op =
  | { kind: 'const'; value: number }
  | { kind: 'load' | 'store'; slot: number }
  | { kind: 'increment'; slot: number; amount: number }
  | { kind: 'dup' | 'pop' | 'neg' | 'return' | 'nop' }
  | { kind: 'binary'; mid: string }
  | { kind: 'jump'; target: number }
  | { kind: 'branch'; target: number; mid: string; zero: boolean }
  | { kind: 'call'; method: string; argc: number };

type Instruction = Op & { pc: number; next: number };
export interface BasicBlock {
  pc: number;
  instructions: Instruction[];
  successors: number[];
  height: number;
}
const signedByte = (n: number) => (n << 24) >> 24;
const signedShort = (n: number) => (n << 16) >> 16;

function decode(file: ClassFile, methods: Map<string, StaticMethod>, r: Reader): Op {
  const pc = r.offset;
  let op = r.u1();
  if (op === 0) return { kind: 'nop' };
  if (op >= 2 && op <= 8) return { kind: 'const', value: op - 3 };
  if (op === 0x10) return { kind: 'const', value: signedByte(r.u1()) };
  if (op === 0x11) return { kind: 'const', value: signedShort(r.u2()) };
  if (op === 0x12 || op === 0x13) return { kind: 'const', value: file.constants.integer(op === 0x12 ? r.u1() : r.u2()) };
  if (op >= 0x1a && op <= 0x1d) return { kind: 'load', slot: op - 0x1a };
  if (op >= 0x3b && op <= 0x3e) return { kind: 'store', slot: op - 0x3b };
  if (op === 0x57) return { kind: 'pop' };
  if (op === 0x59) return { kind: 'dup' };
  if (op === 0x74) return { kind: 'neg' };
  const binary = binaryOps.get(op);
  if (binary) return { kind: 'binary', mid: binary };
  if (op >= 0x99 && op <= 0xa4) {
    const zero = op < 0x9f;
    return { kind: 'branch', zero, mid: comparisons.get(zero ? op + 6 : op)!, target: pc + signedShort(r.u2()) };
  }
  if (op === 0xa7 || op === 0xc8) return { kind: 'jump', target: pc + (op === 0xa7 ? signedShort(r.u2()) : r.u4() | 0) };
  if (op === 0xac) return { kind: 'return' };
  if (op === 0xb8) {
    const ref = file.constants.method(r.u2());
    if (ref.owner !== file.name || methods.get(ref.name)?.descriptor !== ref.descriptor)
      throw new Error('unresolved static call ' + ref.owner + '.' + ref.name + ref.descriptor + ' at ' + pc);
    return { kind: 'call', method: ref.name, argc: arity(ref.descriptor) };
  }
  const wide = op === 0xc4;
  if (wide) op = r.u1();
  if (op === 0x15 || op === 0x36) return { kind: op === 0x15 ? 'load' : 'store', slot: wide ? r.u2() : r.u1() };
  if (op === 0x84) return { kind: 'increment', slot: wide ? r.u2() : r.u1(), amount: wide ? signedShort(r.u2()) : signedByte(r.u1()) };
  throw new Error('unsupported JVM opcode 0x' + op.toString(16) + ' at ' + pc);
}

// Establish instruction boundaries before resolving any signed displacement.
function blocks(file: ClassFile, method: StaticMethod, methods: Map<string, StaticMethod>): Map<number, BasicBlock> {
  const r = new Reader(method.code), leaders = new Set([0]);
  const instructions: Instruction[] = [];
  while (r.offset < r.bytes.length) {
    const pc = r.offset, op = decode(file, methods, r);
    instructions.push({ ...op, pc, next: r.offset });
    if ('target' in op) leaders.add(op.target);
    if (('target' in op || op.kind === 'return') && r.offset < r.bytes.length) leaders.add(r.offset);
  }
  const result = new Map<number, BasicBlock>();
  let current: BasicBlock;
  for (const i of instructions) {
    if (leaders.has(i.pc)) {
      current = { pc: i.pc, instructions: [], successors: [], height: -1 };
      result.set(i.pc, current);
    }
    current!.instructions.push(i);
  }
  for (const block of result.values()) {
    const last = block.instructions[block.instructions.length - 1];
    if ('target' in last) block.successors.push(last.target);
    if (last.kind !== 'return' && last.kind !== 'jump') block.successors.push(last.next);
    for (const dest of block.successors)
      if (!result.has(dest)) throw new Error('invalid JVM destination ' + dest + ' at ' + last.pc);
  }
  return result;
}

function effect(i: Instruction): [number, number] {
  switch (i.kind) {
    case 'const': case 'load': return [0, 1];
    case 'store': case 'pop': case 'return': return [1, 0];
    case 'dup': return [1, 2];
    case 'neg': return [1, 1];
    case 'binary': return [2, 1];
    case 'call': return [i.argc, 1];
    case 'branch': return [i.zero ? 1 : 2, 0];
    default: return [0, 0];
  }
}

// For integer-only methods the stack type state is its height. One bit per
// local tracks definite initialization, intersected at each incoming edge.
export function analyze(file: ClassFile, method: StaticMethod, methods: Map<string, StaticMethod>): BasicBlock[] {
  const graph = blocks(file, method, methods);
  const initialized = new Map<number, bigint>();
  initialized.set(0, (1n << BigInt(arity(method.descriptor))) - 1n);
  graph.get(0)!.height = 0;
  const pending = [0];
  while (pending.length) {
    const pc = pending.pop()!, block = graph.get(pc)!;
    let height = block.height, locals = initialized.get(pc)!;
    for (const i of block.instructions) {
      if ('slot' in i) {
        if (i.slot >= method.maxLocals) throw new Error('invalid JVM local ' + i.slot + ' at ' + i.pc);
        const bit = 1n << BigInt(i.slot);
        if (i.kind === 'store') locals |= bit;
        else if (!(locals & bit)) throw new Error('uninitialized JVM local ' + i.slot + ' at ' + i.pc);
      }
      const [pop, push] = effect(i);
      if (height < pop) throw new Error('JVM stack underflow at ' + i.pc);
      height += push - pop;
      if (height > method.maxStack) throw new Error('JVM max_stack exceeded at ' + i.pc);
    }
    for (const dest of block.successors) {
      const next = graph.get(dest)!;
      if (next.height >= 0 && next.height !== height) throw new Error('JVM stack height mismatch at ' + dest);
      next.height = height;
      const before = initialized.get(dest), after = before === undefined ? locals : before & locals;
      if (before !== after) {
        initialized.set(dest, after);
        pending.push(dest);
      }
    }
  }
  return [...graph.values()].filter(b => b.height >= 0);
}
