import { tk } from '@go-go-golems/compiler-toolkit';
import type { Activation, Request } from './backend.ts';
import type { Bytecode } from './bytecode.ts';
import type { Word } from './heap.ts';
import { readInputs, type ReadInput } from './native-reads.ts';
import { needsService, type FunctionSites, type NativePoint, type NativeSites } from './native-abi.ts';

/** Pre-resolved source and destination pairs. All other words stay with
 * the machine until the next service, including debugger-visible slots. */
export interface Inputs {
  readonly reads?: readonly ReadInput[];
  readonly args: readonly [number, number][];
  readonly locals: readonly [number, number][];
  readonly functions: readonly [Word, number][];
  readonly packets: readonly [number, number][];
}

type Transfer = { readonly point: NativePoint } & (
  | { readonly immediate: Request }
  | { readonly inputs: Inputs }
);

// One bit per physical argument, lexical pair, function pair or packet.
// The layout never aliases active identities. A slot can only be recycled
// after a service, which is precisely where this demand propagation stops.
const bit = (lane: number) => 1n << BigInt(lane);

function projection(program: Bytecode, fn: FunctionSites) {
  const code = program.functions[fn.id];
  const { layout, points } = fn;
  const packet = (d: number) => bit(layout.packets[d].offset);
  const local = (id: number) => bit(layout.locals.get(id)!);
  const arg = (id: number) => bit(layout.args.get(id)!);
  const cell = (name: Word) => bit(layout.functions.get(name)!);
  const nodes = [...points.keys()].reverse();
  let edges = 0;
  for (const p of points.values()) edges += p.normal.length;
  const graph = tk.view.graph({ nodes, entry: 0, succ: pc => [...points.get(pc)!.normal] });
  const demand = tk.std.dataflow<number, bigint>(graph, {
    dir: 'backward', coverage: 'all',
    // After the initial visits, each edge can propagate each bit once.
    max: nodes.length + edges * layout.words,
    bottom: () => 0n, join: (a, b) => a | b, equal: (a, b) => a === b,
    transfer(pc, after) {
      const point = points.get(pc)!, op = code.instructions[pc];
      if (needsService(fn, point, op)) return 0n;
      const d = point.depth;
      switch (op.op) {
        case 'jump': case 'drop': return after;
        case 'branch': case 'one': return after | packet(d - 1);
        case 'set': return (after & ~local(op.target as number)) | packet(d - 1);
        case 'bind': {
          let before = after;
          op.ids.forEach((id, i) => { before = (before & ~local(id)) | packet(d - op.ids.length + i); });
          return before;
        }
        case 'argument': case 'supplied': return (after & ~packet(d)) | arg(op.id);
        case 'read': return (after & ~packet(d)) | local(op.id);
        case 'function': return (after & ~packet(d)) | cell(op.name);
        case 'literal': return after & ~packet(d);
        case 'values': case 'call': {
          // A nonempty constructor or call reads its entire operand suffix,
          // including the position its result will replace.
          const call = op.op === 'call';
          if (!call && !op.count) return after & ~packet(d);
          let before = call ? after | cell(op.direct!) : after;
          for (let i = d - op.count - Number(call); i < d; i++) before |= packet(i);
          return before;
        }
        default: throw Error('missing native input rule for ' + op.op);
      }
    },
  });
  return (point: NativePoint): Inputs => {
    let need = demand.in(point.pc);
    if (point.pc === 0 && (fn.loop || fn.kernel)) {
      for (const id of code.required) need |= arg(id);
      for (const name of fn.kernel?.dependencies ?? layout.functions.keys()) need |= cell(name);
    }
    const args: [number, number][] = [], locals: [number, number][] = [];
    const functions: [Word, number][] = [], packets: [number, number][] = [];
    for (const [id, offset] of layout.args) if (need & bit(offset)) args.push([id, offset]);
    for (const id of point.active) if (need & local(id)) locals.push([id, layout.locals.get(id)!]);
    for (const [name, offset] of layout.functions) if (need & bit(offset)) functions.push([name, offset]);
    for (let d = 0; d < point.depth; d++) if (need & packet(d)) packets.push([d, layout.packets[d].offset + 1]);
    const inputs = { args, locals, functions, packets };
    return layout.reads ? { ...inputs, reads: readInputs(program, fn, point, inputs) } : inputs;
  };
}

/** An immediate service has no direct work to do. The machine already owns
 * all operands. A kernel attempt at entry and a guarded lookup must still run
 * even when the previous invocation failed its test. */
export function transfers({ program, functions }: NativeSites) {
  return functions.map(fn => {
    const code = program.functions[fn.id];
    const inputs = projection(program, fn);
    const entries = new Map<number, Transfer>();
    for (const pc of fn.resumes) {
      const point = fn.points.get(pc)!;
      if (!(pc === 0 && (fn.loop || fn.kernel)) && needsService(fn, point, code.instructions[pc])) {
        const immediate: Request =
          Object.freeze({ pc, invoked: false, steps: 0, fast: 0, misses: 0, kernel: 0, wordsIn: 0, wordsOut: 0 });
        entries.set(pc, { point, immediate });
      } else entries.set(pc, { point, inputs: inputs(point) });
    }
    return entries;
  });
}

export function transferAt(entries: ReadonlyMap<number, Transfer>, frame: Activation) {
  const entry = entries.get(frame.pc);
  if (!entry || entry.point.depth !== frame.stack.length || entry.point.active.length !== frame.slots.size)
    throw Error('inconsistent native resume point');
  return entry;
}
