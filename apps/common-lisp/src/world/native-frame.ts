import { assignSlots } from '@go-go-golems/ctk-mid';
import type { Activation, Linkage, Request } from './backend.ts';
import type { Code } from './bytecode.ts';
import type { Word } from './heap.ts';
import type { Kernel } from './kernel.ts';
import type { LoopPlan } from './native-loop.ts';
import { header, type FrameLayout, type FunctionSites, type NativeFunction } from './native-abi.ts';
import { packReads, read, storage } from './native-reads.ts';
import type { Inputs } from './native-transfer.ts';
import type { World } from './world.ts';

/** Depth counts packets, not values. Only constructors executed inside the
 * region require static storage for secondary values. Calls can return any
 * number of values because an untouched packet stays on the activation. */
export function frameLayout(code: Code, fn: NativeFunction, kernel?: Kernel, loop?: LoopPlan,
    calls?: ReadonlyMap<number, string>): FrameLayout {
  let words: number = header.size;
  const args = new Map<number, number>(), functions = new Map<Word, number>();
  function pair<T>(map: Map<T, number>, key: T) {
    if (!map.has(key)) { map.set(key, words); words += 2; }
  }
  for (const id of code.required) pair(args, id);
  for (const id of code.optional) pair(args, id);
  if (code.rest !== undefined) pair(args, code.rest);
  for (const { id } of code.keys ?? []) pair(args, id);
  const groups = new Set<readonly number[]>();
  for (const name of kernel?.dependencies ?? []) pair(functions, name);
  const targets = loop?.helpers.size ? new Map<Word, Word>() : undefined;
  if (targets && loop) for (const [name, helper] of loop.helpers) {
    targets.set(name, helper.target);
    for (const dep of helper.proof.dependencies) pair(functions, dep);
  }
  // A local RETURN-FROM can transfer a wider packet to a shallower stack.
  const widths: number[] = loop ? [Math.max(1, loop.resultWidth)] : [];
  for (const { pc, depth, active } of fn.points.values()) {
    groups.add(active);
    const op = code.instructions[pc];
    if (op.op === 'function') pair(functions, op.name);
    if (op.op === 'call' && op.direct !== undefined) pair(functions, op.direct);
    while (widths.length < depth) widths.push(1);
    if (op.op === 'values' && op.count) {
      const d = depth - op.count;
      widths[d] = Math.max(widths[d], op.count);
    }
  }
  // The entry group already includes captures. Keep every active identity,
  // including debugger-visible slots. Only a service can shorten the list.
  const base = words;
  const locals = assignSlots(groups);
  for (const [id, slot] of locals) {
    const offset = base + 2 * slot;
    locals.set(id, offset);
    words = Math.max(words, offset + 2);
  }
  const packets = widths.map(capacity => {
    const offset = words;
    words += 1 + capacity;
    return { offset, capacity };
  });
  let reads: Map<number, number> | undefined;
  if (calls) for (const [pc, operator] of calls) {
    if (!storage(operator)) continue;
    (reads ??= new Map()).set(pc, words);
    words += read.width;
  }
  return { words, args, locals, functions, targets, packets, reads };
}

export function pack(world: World, linkage: Linkage, layout: FrameLayout, inputs: Inputs,
    frame: Activation, data: BigInt64Array) {
  const { pc, args, slots, stack } = frame;
  data[header.pc] = BigInt(pc);
  data[header.exit] = -1n;
  data.fill(0n, header.steps, header.size);
  let words = 0;
  for (const [id, offset] of inputs.args) {
    const v = args.get(id);
    data[offset] = v ?? world.nil;
    data[offset + 1] = v === undefined ? 0n : 1n;
    if (v !== undefined) words++;
  }
  for (const offset of layout.locals.values()) data[offset + 1] = 0n;
  for (const [id, offset] of inputs.locals) {
    const value = slots.get(id);
    if (value === undefined) throw Error('missing native lexical slot');
    data[offset] = value;
    words++;
  }
  for (const [name, offset] of inputs.functions) {
    const cell = world.symbol(name).function;
    const current = cell.bound ? cell.get() : 0n;
    data[offset] = current;
    data[offset + 1] = linkage.matches(name, current, layout.targets?.get(name)) ? 1n : 0n;
    if (current !== 0n) words++;
  }
  for (const { offset } of layout.packets) data[offset] = -1n;
  for (const [d, offset] of inputs.packets) {
    data[offset] = stack[d][0] ?? world.nil;
    if (stack[d].length) words++;
  }
  if (layout.reads) words += packReads(world.heap, layout.reads, inputs.reads!, data);
  return words;
}

/** The target is trusted compiler output. Catch a stale or inconsistent
 * entry convention here, before the machine can invoke any Lisp service. */
export function publish(world: World, fn: FunctionSites, frame: Activation, data: BigInt64Array, wordsIn: number): Request {
  const pc = Number(data[header.exit]);
  const point = fn.points.get(pc);
  if (!point || point.effect === 'direct') throw Error('expected native service point');
  const { steps, fast, misses, kernel } = header;
  const k = Number(data[kernel]);
  if (k !== -1 && k !== 0 && k !== 1) throw Error('invalid native kernel outcome');
  const { layout } = fn;
  const { slots, locals, stack } = frame;
  let wordsOut = 0;
  for (const id of point.active) {
    const offset = layout.locals.get(id)!;
    const modified = data[offset + 1];
    if (modified === 0n && slots.has(id)) continue;
    if (modified !== 1n) throw Error('missing native lexical write');
    const value = data[offset];
    world.heap.kind(value);
    if (!slots.has(id)) locals.push(id);
    slots.set(id, value);
    wordsOut++;
  }
  for (let d = 0; d < point.depth; d++) {
    const { offset, capacity } = layout.packets[d];
    const count = Number(data[offset]);
    if (count === -1 && d < stack.length) continue;
    if (count < 0 || count > capacity) throw Error('invalid native packet width');
    const packet: Word[] = [];
    for (let i = 0; i < count; i++) {
      const word = data[offset + 1 + i];
      world.heap.kind(word);
      packet.push(word);
    }
    stack[d] = packet;
    wordsOut += count;
  }
  stack.length = point.depth;
  return { pc, invoked: true, steps: Number(data[steps]), fast: Number(data[fast]), misses: Number(data[misses]), kernel: k,
    wordsIn, wordsOut };
}
