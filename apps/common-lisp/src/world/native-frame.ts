import { assignSlots } from '@go-go-golems/ctk-mid';
import type { Activation, Original, Request } from './backend.ts';
import type { Code } from './bytecode.ts';
import type { Word } from './heap.ts';
import type { Kernel } from './kernel.ts';
import { header, type FrameLayout, type FunctionSites, type NativeFunction } from './native-abi.ts';
import type { World } from './world.ts';

/** Depth counts packets, not values. Only constructors executed inside the
 * region require static storage for secondary values. Calls can return any
 * number of values because an untouched packet stays on the activation. */
export function frameLayout(code: Code, fn: NativeFunction, kernel?: Kernel): FrameLayout {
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
  const widths: number[] = [];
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
  return { words, args, locals, functions, packets };
}

export function pack(world: World, original: Original, fn: FunctionSites,
    frame: Activation, data: BigInt64Array) {
  const { pc, args, slots, stack } = frame;
  const point = fn.points.get(pc);
  if (!point || !fn.resumes.includes(pc) || point.depth !== stack.length || point.active.length !== slots.size)
    throw Error('inconsistent native resume point');
  const { layout } = fn;
  data[header.pc] = BigInt(pc);
  data[header.exit] = -1n;
  data.fill(0n, header.steps, header.size);
  let words = 0;
  for (const [id, offset] of layout.args) {
    const v = args.get(id);
    data[offset] = v ?? world.nil;
    data[offset + 1] = v === undefined ? 0n : 1n;
    if (v !== undefined) words++;
  }
  for (const offset of layout.locals.values()) data[offset + 1] = 0n;
  for (const id of point.active) {
    const value = slots.get(id);
    if (value === undefined) throw Error('missing native lexical slot');
    data[layout.locals.get(id)!] = value;
    words++;
  }
  for (const [name, offset] of layout.functions) {
    const cell = world.symbol(name).function;
    const current = cell.bound ? cell.get() : 0n;
    data[offset] = current;
    data[offset + 1] = original(name, current) ? 1n : 0n;
    if (current !== 0n) words++;
  }
  for (let d = 0; d < layout.packets.length; d++) {
    const { offset } = layout.packets[d];
    data[offset] = -1n;
    if (d < stack.length) {
      data[offset + 1] = stack[d][0] ?? world.nil;
      if (stack[d].length) words++;
    }
  }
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
  return { pc, steps: Number(data[steps]), fast: Number(data[fast]), misses: Number(data[misses]), kernel: k,
    wordsIn, wordsOut };
}
