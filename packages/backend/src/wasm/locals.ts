// locals.ts — out of SSA (design §5.1): every value of a mid function that the emitter keeps in a local (not a stack
// value, not a constant, read at least once) gets one, and values that do not interfere share one. That is register
// allocation with as many registers as needed, so the allocator of the native backends (../common/regalloc.ts, iterated
// register coalescing) does it, given one unlimited class per Wasm value type: block parameters and the arguments edges
// pass them are its coalescing candidates, so a parameter and its arguments share a local when they can, and the copies
// left are the emitter's (structure.ts writes each edge's copies as one parallel copy, through the stack). The
// function's parameters are precolored to their locals, 0 … n-1; the other colors become the locals after them, grouped
// by type so the declaration is short.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import type { ValType } from '@go-go-golems/ctk-mid';
import { allocate } from '../common/regalloc.ts';
import type { RegClass, Target } from '../common/target.ts';
import { REMAT } from './stackify.ts';

type AnyFn = Fn<any>;

const TYPES: readonly ValType[] = ['i32', 'i64', 'f32', 'f64', 'v128', 'funcref', 'externref', 'exnref'];

export interface Locals {
  /** the local of each value that has one */
  of: Map<AnyValue, number>;
  /** the types of the locals after the parameters */
  decls: ValType[];
  /** edge copies the allocator coalesced away, and those left */
  coalesced: number;
  moves: number;
}

/** whether the emitter keeps v in a local */
export const keepsLocal = (v: AnyValue, stack: ReadonlySet<AnyValue>): boolean =>
  v.hasResult && v.uses.length > 0 && !stack.has(v) && !REMAT.has(v.kind) && typeof v.type === 'string' && (TYPES as string[]).includes(v.type);

/** Give the values of fn (its stack values already chosen) their locals; `params` are the function's parameter types. */
export function assignLocals(fn: AnyFn, stack: ReadonlySet<AnyValue>, params: readonly ValType[]): Locals {
  const regType = new Map<string, ValType>();
  (fn.params as AnyValue[]).forEach((p, i) => {
    regType.set(`l${i}`, params[i]);
    if (p.uses.length) tk.regs.set(p, `l${i}`);
  });
  const classes: RegClass[] = TYPES.map(t => ({
    name: t,
    regs: params.flatMap((pt, i) => (pt === t ? [`l${i}`] : [])),
    scratch: '',
    unlimited: true,
  }));
  const has = (v: AnyValue) => keepsLocal(v, stack);
  const never = (): never => {
    throw new Error('internal: the Wasm locals never spill');
  };
  const target: Target = {
    name: 'wasm-locals',
    classes,
    classOf: v => (has(v) ? (v.type as string) : null),
    classOfReg: r => regType.get(r) ?? r.slice(0, r.indexOf('.')),
    info: () => ({}),
    regArgs: v => ((v.op.terminator ? v.own : v.args) as AnyValue[]).filter(has),
    copy: never,
    spill: never,
    reload: never,
  };
  const a = allocate(fn, target);
  // the made colors, by type and number, become the locals after the parameters
  const made = new Map<string, ValType>();
  const values: AnyValue[] = [...(fn.params as AnyValue[]), ...(fn.values() as AnyValue[])].filter(has);
  for (const v of values) {
    const c = tk.regs.get(v)!;
    if (!regType.has(c)) made.set(c, v.type as ValType);
  }
  const order = [...made].sort(([c1, t1], [c2, t2]) => TYPES.indexOf(t1) - TYPES.indexOf(t2) || Number(c1.slice(c1.indexOf('.') + 1)) - Number(c2.slice(c2.indexOf('.') + 1)));
  const index = new Map<string, number>(params.map((_, i) => [`l${i}`, i]));
  order.forEach(([c], k) => index.set(c, params.length + k));
  const of = new Map<AnyValue, number>(values.map(v => [v, index.get(tk.regs.get(v)!)!]));
  return { of, decls: order.map(([, t]) => t), coalesced: a.coalesced, moves: a.moves };
}
