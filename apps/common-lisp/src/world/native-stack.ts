import type { Activation, Linkage, Request, SuspendedFrame } from './backend.ts';
import { walkBytecode, type Bytecode, type Code } from './bytecode.ts';
import type { Word } from './heap.ts';
import { header, type FunctionSites, type NativeFunction, type NativeSites, type Specialize } from './native-abi.ts';
import { inlineOperator } from './native-arithmetic.ts';
import { nativeFlow } from './native-flow.ts';
import type { World } from './world.ts';

// A segment contains ordinary entry data, guard inputs, counters and a
// power-of-two array of equally sized frames. Offsets here are in words.
// frame.pc is the pre-service instruction (or the caller's call site).
export const record = { member: 0, pc: 1, continuation: 2, args: 3 } as const;
type Point = {
  depth: number;
  slots: readonly number[];
  controls: SuspendedFrame['controls'];
  call?: { count: number; start: number; targets: readonly number[]; continuation: number };
  service: boolean;
};
interface Member {
  name: Word;
  expected?: Word;
  id: number;
  arity: number;
  locals: Map<number, number>;
  points: Map<number, Point>;
}
interface Body {
  code: Code;
  literals: Word[];
  operators: Map<number, string>;
  plainBindings: Set<number>;
}

export interface StackLayout {
  root: Bytecode;
  members: Member[];
  cells: Map<Word, number>;
  enabled: number;
  calls: number;
  peak: number;
  top: number;
  full: number;
  first: number;
  stride: number;
  capacity: number;
  words: number;
  packets: number;
  packetSize: number;
}
export interface StackPlan {
  layout: StackLayout;
  bodies: Body[];
}

function eligible(code: Code) {
  return code.captures.length === 0 && !code.optional.length && code.rest === undefined && !code.keys;
}

/** Only follow names in the root. The same recursive set is shared by
 * all frames. Unknown callees use the exact ordinary call instruction. */
function planStack(root: Bytecode, fn: FunctionSites, world: World, linkage: Linkage, budget: number): StackPlan | undefined {
  const code = root.functions[fn.id];
  // A projected element describes one ordinary entry. A packed caller
  // cannot reuse that evidence on another invocation or after a service.
  if (fn.layout.reads) return;
  if (!fn.id || code.name === undefined || fn.loop || fn.kernel || !eligible(code)) return;
  const definitions = [{ name: code.name, id: fn.id, program: root, expected: undefined as Word | undefined }];
  const seen = new Set<Word>([code.name]);
  for (const op of code.instructions) {
    if (op.op !== 'function' || seen.has(op.name)) continue;
    seen.add(op.name);
    const def = linkage.resolve(op.name);
    if (def && eligible(def.program.functions[def.id]))
      definitions.push({ name: op.name, id: def.id, program: def.program, expected: def.target });
  }
  const funcall = world.cl('FUNCALL');
  const members: Member[] = [], bodies: Body[] = [];
  const cells = new Map<Word, number>();
  const enabled = fn.layout.words, calls = enabled + 1, peak = calls + 1, top = peak + 1, full = top + 1;
  function cell(name: Word) {
    if (!cells.has(name)) cells.set(name, full + 1 + cells.size * 2);
  }
  let packets = 0, packetSize = 2, depth = 0, returns = 0;
  function add(i: number, flow: NativeFunction) {
    const { name, id, expected, program } = definitions[i];
    const code = program.functions[id], arity = code.required.length;
    const points = new Map<number, Point>(), locals = new Map<number, number>();
    const operators = new Map<number, string>();
    members.push({ name, id, expected, arity, locals, points });
    const plainBindings = new Set<number>();
    bodies.push({ code, literals: program.literals, operators, plainBindings });
    cell(name);
    walkBytecode(program, (index, schedule) => {
      if (index !== id) return;
      for (const [pc, info] of schedule) {
        const { active, effect } = flow.points.get(pc)!;
        for (const slot of active) if (!locals.has(slot)) locals.set(slot, record.args + arity + locals.size);
        const controls: { start: number; depth: number; locals: number }[] = [];
        for (let r = info.region; r; r = r.outer) {
          const before = flow.points.get(r.start)!;
          controls.push({ start: r.start, depth: before.depth, locals: before.active.length });
        }
        const point: Point = { slots: active, controls: controls.reverse(), depth: info.depth, service: effect !== 'direct' };
        points.set(pc, point);
        depth = Math.max(depth, info.depth);
        const op = code.instructions[pc];
        if (op.op === 'mvBind' && op.ids.every(k => !program.bindings[k].indirect &&
            program.bindings[k].kind === 'lexical')) plainBindings.add(pc);
        if (op.op === 'function') cell(op.name);
        if (op.op === 'values') packetSize = Math.max(packetSize, 1 + op.count);
        if (op.op !== 'call') continue;
        if (op.direct !== undefined) {
          cell(op.direct);
          const prim = i ? inlineOperator(world, op.direct, op.count) : fn.calls.get(pc);
          if (prim) { operators.set(pc, prim); continue; }
        }
        const indirect = op.direct === funcall;
        const argc = op.count - Number(indirect);
        const targets = definitions.flatMap((def, j) =>
          (indirect || op.direct === undefined || def.name === op.direct) &&
          def.program.functions[def.id].required.length === argc ? [j] : []);
        if (targets.length) point.call = { count: op.count, start: info.depth - op.count - 1,
          targets, continuation: returns++ };
      }
    });
    packets = Math.max(packets, record.args + arity + locals.size);
  }
  add(0, fn);
  if (!returns) return;
  for (let i = 1; i < definitions.length; i++)
    add(i, nativeFlow(definitions[i].program).functions[definitions[i].id]);
  const first = full + 1 + cells.size * 2;
  const stride = 2 ** Math.ceil(Math.log2(packets + depth * packetSize));
  const capacity = 2 ** Math.floor(Math.log2(budget / stride));
  const words = first + stride * capacity;
  // Need space for a caller and a callee. Even the last complete lane
  // must fit the checked wasm32 byte address space.
  if (capacity < 2 || words > 2 ** 32 / BigInt64Array.BYTES_PER_ELEMENT) return;
  return { layout: { root, members, cells, enabled, calls, peak, top, full,
    first, stride, capacity, words, packets, packetSize }, bodies };
}

export function planStacks(sites: NativeSites, world: World, linkage: Linkage | undefined, budget: number, select: Specialize) {
  const stacks = new Map<number, StackPlan>();
  if (budget && linkage) for (const fn of sites.functions) {
    const plan = planStack(sites.program, fn, world, linkage, budget);
    if (!plan) continue;
    const { members, capacity, words } = plan.layout;
    if (select({ kind: 'stack', id: fn.id, members: members.length, capacity, words })) stacks.set(fn.id, plan);
  }
  return stacks;
}

/** A failed identity check leaves the ordinary transfer intact. Test root
 * and peer identities before touching any cell known only to a former peer. */
export function packStack(layout: StackLayout, world: World, linkage: Linkage, frame: Activation, data: BigInt64Array) {
  data[layout.enabled] = 0n;
  if (frame.pc !== 0) return 0;
  for (const m of layout.members) {
    const def = linkage.resolve(m.name);
    if (!def || def.id !== m.id || (m.expected === undefined ? def.program !== layout.root : m.expected !== def.target)
      || !linkage.matches(m.name, def.target, def.target)) return 0;
  }
  let count = 0;
  for (const [name, lane] of layout.cells) {
    const target = world.symbol(name).function.reference;
    data[lane] = target ?? 0n;
    data[lane + 1] = target !== undefined && linkage.matches(name, target) ? 1n : 0n;
    if (target !== undefined) count++;
  }
  const root = layout.members[0];
  const args = layout.root.functions[root.id].required;
  for (let i = 0; i < args.length; i++) data[layout.first + record.args + i] = frame.args.get(args[i])!;
  data[header.pc] = data[header.fast] = data[header.steps] = data[header.misses] = 0n;
  data[layout.enabled] = 1n;
  return count + args.length;
}

/** Decode all suspended frames before the machine can invoke an observer.
 * The caller's operand suffix is consumed by the suspended call, not replayed. */
export function publishStack(layout: StackLayout, world: World, data: BigInt64Array, wordsIn: number): Request {
  const { members, packets, packetSize, capacity, first, stride } = layout;
  const frames: SuspendedFrame[] = [];
  const top = Number(data[layout.top]), peak = Number(data[layout.peak]);
  if (top < 0 || top >= capacity || peak < top + 1 || peak > capacity) throw Error('invalid native stack depth');
  let wordsOut = 0;
  let expected: Point['call'];
  for (let d = 0; d <= top; d++) {
    const base = first + d * stride;
    const index = Number(data[base + record.member]), pc = Number(data[base + record.pc]);
    const m = members[index], p = m?.points.get(pc);
    if (!p || !p.service || (expected
      ? !expected.targets.includes(index) || data[base + record.continuation] !== BigInt(expected.continuation)
      : index !== 0)) throw Error('invalid native stack continuation');
    const word = (lane: number) => {
      const x = data[base + lane];
      world.heap.kind(x);
      wordsOut++;
      return x;
    };
    const args = Array.from({ length: m.arity }, (_, i) => word(record.args + i));
    const slots = new Map<number, Word>();
    for (const id of p.slots) slots.set(id, word(m.locals.get(id)!));
    const stack: Word[][] = [];
    if (d < top && !p.call) throw Error('expected a suspended native call');
    expected = d < top ? p.call : undefined;
    for (let i = 0; i < (expected ? expected.start : p.depth); i++) {
      const offset = packets + i * packetSize, n = Number(data[base + offset]);
      if (n < 0 || n >= packetSize) throw Error('invalid native stack packet');
      stack.push(Array.from({ length: n }, (_, j) => word(offset + 1 + j)));
    }
    frames.push({ target: data[layout.cells.get(m.name)!], args, slots, stack, pc, controls: p.controls });
  }
  return { pc: frames[top].pc, invoked: true, steps: Number(data[header.steps]), fast: Number(data[header.fast]),
    misses: Number(data[header.misses]), kernel: 0, wordsIn, wordsOut,
    chain: { frames, calls: Number(data[layout.calls]), peak, full: data[layout.full] !== 0n } };
}
