import { tk, type AnyBuilder, type AnyValue } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid, type MidProgram } from '@go-go-golems/ctk-mid';
import type { Linkage } from './backend.ts';
import type { CoreProgram, Expr } from './core.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

type Arithmetic = 'add' | 'sub' | 'mul';
type Operation =
  | { op: 'const'; value: bigint }
  | { op: Arithmetic; left: number; right: number };

/** Slots [0, arity) contain raw inputs. Operation i writes slot arity+i.
 * The adapter must guard original function identities and |input| <= bound. */
export type Kernel = {
  id: number;
  arity: number;
  dependencies: Word[];
  bound: bigint;
  operations: Operation[];
  result: number;
};

type Interval = [lo: bigint, hi: bigint];
const limit = 1n << 62n; // One tag bit and one sign bit in a 64-bit word.

function interval(op: Operation, slots: Interval[]): Interval {
  if (op.op === 'const') return [op.value, op.value];
  const [a, b] = slots[op.left], [c, d] = slots[op.right];
  if (op.op === 'add') return [a + c, b + d];
  if (op.op === 'sub') return [a - d, b - c];
  let lo = a * c, hi = lo;
  for (const p of [a * d, b * c, b * d]) {
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  return [lo, hi];
}

function magnitude(arity: number, operations: Operation[]): bigint {
  function fits(bound: bigint) {
    const slots: Interval[] = Array(arity).fill([-bound, bound]);
    for (const op of operations) {
      const value = interval(op, slots);
      // Reject here, even when a later operation cancels the overflow.
      if (value[0] < -limit || value[1] >= limit) return false;
      slots.push(value);
    }
    return true;
  }
  if (!arity) return fits(0n) ? limit - 1n : -1n;

  // Intervals widen monotonically with the input. Keep the first failing
  // bound above the last success. -1 denotes no proven bound, even for zero.
  let yes = -1n, no = limit;
  while (no - yes > 1n) {
    const candidate = (yes + no) >> 1n;
    if (fits(candidate)) yes = candidate;
    else no = candidate;
  }
  return yes;
}

/** Recognize one top-level DEFUN in verified, world-local Core. No lookup of
 * mutable function cells here. The session checks those at link and call time. */
export function kernel(world: World, core: CoreProgram): Kernel | undefined {
  const entry = core.lambdas[0].body;
  if (entry.tag !== 'defun') return;
  const { id } = entry;
  const fn = core.lambdas[id], { params, body } = fn;
  if (fn.name !== entry.name || body.tag !== 'block' || core.bindings[body.id].name !== entry.name) return;
  if (fn.captures.length || params.optional.length || params.rest !== undefined ||
      params.keys !== undefined || params.aux.length) return;

  const arity = params.required.length;
  const increment = world.cl('1+'), decrement = world.cl('1-');
  const names = new Map<Word, Arithmetic>([
    [world.cl('+'), 'add'], [world.cl('-'), 'sub'], [world.cl('*'), 'mul'],
    [increment, 'add'], [decrement, 'sub'],
  ]);
  const dependencies = new Set<Word>();
  const operations: Operation[] = [];
  const locals = new Map<number, number>();
  const emit = (op: Operation) => arity + operations.push(op) - 1;
  const constant = (value: bigint) => emit({ op: 'const', value });

  function bind(index: number, slot: number) {
    const b = core.bindings[index];
    if (b.kind !== 'lexical' || b.owner !== id || b.assigned || b.captured) return false;
    locals.set(index, slot);
    return true;
  }
  for (let i = 0; i < arity; i++) if (!bind(params.required[i], i)) return;

  function expression(e: Expr): number | undefined {
    switch (e.tag) {
      case 'literal':
        if (world.heap.kind(e.value) !== 'fixnum') return;
        return constant(world.heap.integerValue(e.value));
      case 'read': return locals.get(e.id);
      case 'let':
        if (e.recursive) return;
        // Core identities already encode parallel vs sequential visibility.
        // Never inline an initializer at its uses. Each lexical ID aliases a slot.
        for (const { id, init } of e.bindings) {
          const value = expression(init);
          if (value === undefined || !bind(id, value)) return;
        }
        return expression(e.body);
      case 'call': {
        if (e.fn.tag !== 'function') return;
        const name = e.fn.name;
        const op = names.get(name);
        if (!op) return;
        dependencies.add(name);
        const adjust = name === increment || name === decrement;
        if (adjust && e.args.length !== 1) return;
        if (!e.args.length) return op === 'sub' ? undefined : constant(op === 'add' ? 0n : 1n);
        const args: number[] = [];
        for (const arg of e.args) {
          const slot = expression(arg);
          if (slot === undefined) return;
          args.push(slot);
        }
        if (adjust) args.push(constant(1n));
        if (op === 'sub' && args.length === 1) args.unshift(constant(0n));
        let slot = args[0];
        for (let i = 1; i < args.length; i++) slot = emit({ op, left: slot, right: args[i] });
        return slot;
      }
      default: return;
    }
  }

  const result = expression(body.body);
  if (result === undefined) return;
  const bound = magnitude(arity, operations);
  if (bound < 0n) return;
  return { id, arity, dependencies: [...dependencies], bound, operations, result };
}

export type BoundKernel = { target: Word; proof: Kernel };
export type Lookup = (name: Word) => BoundKernel | undefined;

/** Selection and verification share one snapshot per name in this graph.
 * Retain only the proof and a non-owning identity, never the callee's pool. */
export function kernelLookup(world: World, linkage?: Linkage): Lookup {
  const seen = new Map<Word, BoundKernel | undefined>();
  return name => {
    if (!seen.has(name)) {
      const def = linkage?.resolve(name);
      const proof = def && kernel(world, def.core);
      seen.set(name, def && proof?.id === def.id ? { target: def.target, proof } : undefined);
    }
    return seen.get(name);
  };
}

/** Emit the proved operations on raw integers. Entry and tag checks belong to the caller. */
export function emitKernel(b: AnyBuilder, k: Kernel, args: readonly AnyValue[]): AnyValue {
  const slots = [...args];
  for (const op of k.operations) {
    slots.push(op.op === 'const' ? b['i64.const'](op.value)
      : b['i64.' + op.op](slots[op.left], slots[op.right]));
  }
  return slots[k.result];
}

/** Emit a fresh, verified scalar program. Operands and result are untagged. */
export function lowerKernel(k: Kernel): MidProgram {
  const p = mid.program();
  const run = p.declare('run', Array(k.arity).fill('i64'), ['i64']);
  p.define(run, (b, ...args) => b.ret(emitKernel(b, k, args)));
  p.exportFunction('run', run);
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}
