import type { Activation, Linkage, SuspendedFrame } from './backend.ts';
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
export interface StackCall {
  count: number;
  start: number;
  direct?: Word;
  indirect: boolean;
  targets: readonly number[];
  continuation: number;
}
type Point = {
  depth: number;
  slots: readonly number[];
  controls: SuspendedFrame['controls'];
  call?: StackCall;
  service: boolean;
};
interface Member {
  name?: Word;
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
  limit: number;
  redirects: number;
  budget: number;
  outgoing: boolean;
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
  return !code.optional.length && code.rest === undefined && !code.keys;
}

/** Only follow names in the root. The same recursive set is shared by
 * all frames. Unknown callees use the exact ordinary call instruction. */
function planStack(root: Bytecode, fn: FunctionSites, world: World, linkage: Linkage, budget: number): StackPlan | undefined {
  const code = root.functions[fn.id];
  // A projected element describes one ordinary entry. A packed caller
  // cannot reuse that evidence on another invocation or after a service.
  if (fn.layout.reads) return;
  if (!fn.id || fn.loop || fn.kernel || !eligible(code)) return;
  const definitions = [{ name: code.name, id: fn.id, program: root, expected: undefined as Word | undefined }];
  const seen = new Set<Word>();
  if (code.name !== undefined) seen.add(code.name);
  for (const op of code.instructions) {
    if (op.op !== 'function' || seen.has(op.name)) continue;
    seen.add(op.name);
    const def = linkage.resolve(op.name);
    // A linked definition owns its own body and entry protocol. Only an
    // uncompiled, capture-free peer can be copied into the local call set.
    if (def?.bytecodeOnly && eligible(def.program.functions[def.id])
        && !def.program.functions[def.id].captures.length)
      definitions.push({ name: op.name, id: def.id, program: def.program, expected: def.target });
  }
  const funcall = world.cl('FUNCALL');
  const members: Member[] = [], bodies: Body[] = [];
  const cells = new Map<Word, number>();
  const enabled = fn.layout.words, calls = enabled + 1, peak = calls + 1, top = peak + 1, full = top + 1;
  const limit = full + 1, redirects = limit + 1;
  function cell(name: Word) {
    if (!cells.has(name)) cells.set(name, redirects + 1 + cells.size * 2);
  }
  let packets = 0, packetSize = 2, depth = 0, returns = 0, canPush = false;
  function add(i: number, flow: NativeFunction) {
    const { name, id, expected, program } = definitions[i];
    const code = program.functions[id], arity = code.required.length;
    const points = new Map<number, Point>(), locals = new Map<number, number>();
    const operators = new Map<number, string>();
    members.push({ name, id, expected, arity, locals, points });
    const plainBindings = new Set<number>();
    bodies.push({ code, literals: program.literals, operators, plainBindings });
    if (name !== undefined) cell(name);
    walkBytecode(program, (index, schedule) => {
      if (index !== id) return;
      for (const [pc, info] of schedule) {
        const { active, effect } = flow.points.get(pc)!;
        for (const slot of active) if (!locals.has(slot)) locals.set(slot, record.args + arity + locals.size);
        const controls: { start: number; depth: number; locals: number }[] = [];
        for (let r = info.region; r; r = r.outer) {
          const before = flow.points.get(r.start)!;
          controls.push({ start: r.start, depth: before.depth, locals: before.active.length - code.captures.length });
        }
        const point: Point = { slots: active, controls: controls.reverse(), depth: info.depth, service: effect !== 'direct' };
        points.set(pc, point);
        depth = Math.max(depth, info.depth);
        const op = code.instructions[pc];
        if (op.op === 'mvBind' && op.ids.every(k => !program.bindings[k].indirect &&
            program.bindings[k].kind === 'lexical')) plainBindings.add(pc);
        if (op.op === 'function') cell(op.name);
        if (op.op === 'values') packetSize = Math.max(packetSize, 1 + op.count);
        if (op.op === 'mvBind') packetSize = Math.max(packetSize, 1 + op.ids.length);
        if (op.op !== 'call') continue;
        if (op.direct !== undefined) {
          cell(op.direct);
          const prim = i ? inlineOperator(world, op.direct, op.count) : fn.calls.get(pc);
          if (prim) { operators.set(pc, prim); continue; }
        }
        const indirect = op.direct === funcall;
        const argc = op.count - Number(indirect);
        if (argc < 0) continue;
        const targets = definitions.flatMap((def, j) =>
          def.name !== undefined && !def.program.functions[def.id].captures.length &&
          (indirect || op.direct === undefined || def.name === op.direct) &&
          def.program.functions[def.id].required.length === argc ? [j] : []);
        if (targets.length) canPush = true;
        point.call = { count: op.count, start: info.depth - op.count - 1, direct: op.direct,
          indirect, targets, continuation: returns++ };
      }
    });
    packets = Math.max(packets, record.args + arity + locals.size);
  }
  add(0, fn);
  // A nonrecursive peer only needs its one incoming record. Do not
  // reserve the full recursion budget for every function in a library.
  const outgoing = returns > 0;
  if (canPush) for (let i = 1; i < definitions.length; i++)
    add(i, nativeFlow(definitions[i].program).functions[definitions[i].id]);
  const first = redirects + 1 + cells.size * 2;
  const stride = 2 ** Math.ceil(Math.log2(packets + depth * packetSize));
  const capacity = canPush ? 2 ** Math.floor(Math.log2(budget / stride)) : 1;
  const words = first + stride * capacity;
  if (stride > budget || (canPush && capacity < 2) || words > 2 ** 32 / BigInt64Array.BYTES_PER_ELEMENT) return;
  return { layout: { root, members, cells, enabled, calls, peak, top, full, limit, redirects,
    first, stride, capacity, words, packets, packetSize, budget, outgoing }, bodies };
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

/** A machine entry already owns its arguments and captures. A call from
 * another segment supplies the actual closure, never a cached environment. */
type Entry = Activation | { target: Word; values: Word[] };

export function packStack(layout: StackLayout, world: World, linkage: Linkage, frame: Entry,
    data: BigInt64Array, budget: number) {
  data[layout.enabled] = 0n;
  if ('pc' in frame && (frame.pc !== 0 || !layout.outgoing)) return;
  const [root] = layout.members;
  // Only a generated push to this same member needs the global identity
  // proof. An old closure is still callable after its name is rebound.
  data[header.exit] = 0n;
  for (const m of layout.members) {
    if (m.name === undefined) continue;
    const def = linkage.resolve(m.name);
    if (m === root) {
      if (def?.id === m.id && def.program === layout.root && linkage.matches(m.name, def.target, def.target))
        data[header.exit] = def.target;
    } else if (!def || def.id !== m.id || def.target !== m.expected
        || !linkage.matches(m.name, def.target, def.target)) return;
  }
  let count = 0;
  for (const [name, lane] of layout.cells) {
    const target = world.symbol(name).function.reference;
    data[lane] = target ?? 0n;
    data[lane + 1] = target !== undefined && linkage.matches(name, target) ? 1n : 0n;
    if (target !== undefined) count++;
  }
  const code = layout.root.functions[root.id];
  for (const [i, id] of code.required.entries())
    data[layout.first + record.args + i] = 'args' in frame ? frame.args.get(id)! : frame.values[i];
  for (const [i, id] of code.captures.entries())
    data[layout.first + root.locals.get(id)!] = 'slots' in frame ? frame.slots.get(id)! : world.heap.get(frame.target, i + 2);
  data[header.pc] = data[header.fast] = data[header.steps] = data[header.misses] = 0n;
  data[layout.limit] = BigInt(Math.min(layout.capacity, Math.floor(budget / layout.stride)));
  data[layout.enabled] = 1n;
  return count + code.required.length + code.captures.length;
}

/** Validate just the current record on the common return path. */
export function stopAt(l: StackLayout, data: BigInt64Array) {
  const top = Number(data[l.top]), peak = Number(data[l.peak]);
  if (top < 0 || peak < top + 1 || peak > l.capacity || peak > Number(data[l.limit]))
    throw Error('invalid native stack depth');
  const base = l.first + top * l.stride;
  const index = Number(data[base + record.member]), pc = Number(data[base + record.pc]);
  const point = l.members[index]?.points.get(pc);
  if (!point?.service || (!top && index)) throw Error('invalid native stack stop');
  return { base, top, peak, point, pc };
}

/** Enumerate exactly the active references on demand. At an ordinary
 * handoff the same checked traversal also materializes the machine frames.
 * A waiting caller has consumed its function and arguments even when the
 * child is the root of another window. */
export function* stackWords(l: StackLayout, data: BigInt64Array, target: Word | undefined,
    waiting: boolean, frames?: SuspendedFrame[]) {
  const { members, packets, packetSize, first, stride } = l;
  const { top } = stopAt(l, data);
  let expected: StackCall | undefined;
  for (let d = 0; d <= top; d++) {
    const base = first + d * stride;
    const index = Number(data[base + record.member]), pc = Number(data[base + record.pc]);
    const m = members[index], p = m?.points.get(pc);
    if (!p?.service || (expected
      ? !expected.targets.includes(index) || data[base + record.continuation] !== BigInt(expected.continuation)
      : index !== 0)) throw Error('invalid native stack continuation');
    const owner = d ? data[l.cells.get(m.name!)!] : target;
    if (owner !== undefined) yield owner;
    const state: SuspendedFrame | undefined = frames && {
      target: owner, args: [], slots: new Map(), stack: [], pc, controls: p.controls,
    };
    for (let i = 0; i < m.arity; i++) {
      const value = data[base + record.args + i];
      state?.args.push(value);
      yield value;
    }
    for (const id of p.slots) {
      const value = data[base + m.locals.get(id)!];
      state?.slots.set(id, value);
      yield value;
    }
    expected = d < top || waiting ? p.call : undefined;
    if ((d < top || waiting) && !expected) throw Error('expected a suspended native call');
    for (let i = 0; i < (expected ? expected.start : p.depth); i++) {
      const offset = base + packets + i * packetSize, n = Number(data[offset]);
      if (n < 0 || n >= packetSize) throw Error('invalid native stack packet');
      const packet: Word[] | undefined = state && [];
      for (let j = 0; j < n; j++) {
        const value = data[offset + 1 + j];
        packet?.push(value);
        yield value;
      }
      if (packet) state!.stack.push(packet);
    }
    if (state) frames!.push(state);
  }
}
