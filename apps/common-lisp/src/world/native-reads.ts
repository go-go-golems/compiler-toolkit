import type { Bytecode } from './bytecode.ts';
import type { Heap, Word } from './heap.ts';
import { needsService, type FunctionSites, type NativePoint } from './native-abi.ts';
import type { Inputs } from './native-transfer.ts';

// Only the direct, rank-one representations accepted by arrays.ts. A
// descriptor (including an adjustable or displaced array) uses the primitive.
export function storage(operator: string) {
  if (operator === 'SCHAR') return 'string';
  if (operator === 'SVREF') return 'vector';
}

// A lane contains either evidence for this invocation or a false valid
// flag. None of these fields outlive the synchronous window invocation.
export const read = { valid: 0, receiver: 1, index: 2, value: 3, width: 4 } as const;

// A number is an already demanded input lane. A bigint is a program literal.
type Source = number | Word;
export interface ReadInput {
  readonly offset: number;
  readonly kind: 'string' | 'vector';
  readonly receiver: Source;
  readonly index: Source;
}

/** Recover the primary operands available before entering the window.
 * Follow straight-line copies only. Neither the candidate receiver nor
 * its index grants permission: Mid compares both with the actual call. */
export function readInputs(program: Bytecode, fn: FunctionSites, entry: NativePoint, inputs: Inputs) {
  const { instructions } = program.functions[fn.id];
  const reads: ReadInput[] = [];
  const locals = new Map<number, Source | undefined>(inputs.locals);
  const args = new Map(inputs.args);
  const stack: (Source | undefined)[] = [];
  for (const [depth, lane] of inputs.packets) stack[depth] = lane;
  for (let pc = entry.pc; ; pc++) {
    const p = fn.points.get(pc)!, op = instructions[pc];
    if (needsService(fn, p, op)) return reads;
    const d = p.depth;
    switch (op.op) {
      case 'literal': stack[d] = program.literals[op.index]; break;
      case 'argument':
        if (op.pc !== undefined) return reads;
        stack[d] = args.get(op.id);
        break;
      case 'read': stack[d] = locals.get(op.id); break;
      case 'set': locals.set(op.target as number, stack[d - 1]); break;
      case 'bind': op.ids.forEach((id, i) => locals.set(id, stack[d - op.ids.length + i])); break;
      case 'one': case 'drop': break;
      case 'values': if (!op.count) stack[d] = undefined; break;
      case 'supplied': case 'function': stack[d] = undefined; break;
      case 'call': {
        const start = d - op.count - 1;
        const offset = fn.layout.reads!.get(pc);
        const receiver = stack[start + 1], index = stack[start + 2];
        stack[start] = undefined;
        if (offset !== undefined && receiver !== undefined && index !== undefined) {
          const kind = storage(fn.calls.get(pc)!)!;
          reads.push({ offset, kind, receiver, index });
          // A subsequent read can use a projected field, e.g. a string
          // obtained from a vector. Packing checks the second kind afresh.
          stack[start] = offset + read.value;
        }
        break;
      }
      default: return reads; // split control flow has no single copy sequence
    }
  }
}

function value(data: BigInt64Array, source: Source) {
  return typeof source === 'number' ? data[source] : source;
}

/** The activation and program pool own all the input words. No Lisp
 * service, mutation or collection occurs between packing and publication. */
export function packReads(heap: Heap, lanes: ReadonlyMap<number, number>,
    inputs: readonly ReadInput[], data: BigInt64Array) {
  for (const offset of lanes.values()) data[offset + read.valid] = 0n;
  let words = 0;
  for (const { offset, kind, receiver, index } of inputs) {
    const x = value(data, receiver), i = value(data, index);
    // A dependent projection must never follow a stale handle on a miss.
    data[offset + read.value] = 0n;
    if ((i & 1n) || i < 0n || heap.kind(x) !== kind) continue;
    const at = Number(i >> 1n);
    if (at >= heap.length(x)) continue;
    data[offset + read.receiver] = x;
    data[offset + read.index] = i;
    data[offset + read.value] = heap.get(x, at);
    data[offset + read.valid] = 1n;
    words += 3; // receiver, index and element are Lisp words, validity is raw
  }
  return words;
}
