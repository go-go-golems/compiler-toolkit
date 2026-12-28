// ir.ts — CK, the circuit-kernel IR. One function, one block: a
// kernel is a dataflow graph from knobs, inputs and remembered
// state to outputs and the next state. Every op's eval is the
// JavaScript meaning of the operation on numbers, so the toolkit's
// interpreter runs a kernel exactly, and every target is checked
// against that.
//
// What makes it a circuit IR is its leaves. Each says how often its
// value can change:
//
//   const             never      folded at compile time
//   knob              per block  a component value or a control:
//                                changes when a hand moves
//   input, state, s   per point  a sample of the signal, what the
//                                capacitors remember, or a point s
//                                of the plane
//   guess             per try    the voltage a nonlinear part is
//                                linearized at (Newton's method)
//
// The rate of any other value is the highest rate among its
// arguments. levels.ts reads it off, and the lowering puts the
// value in the outermost loop where it can stand. Nobody annotates
// anything.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import * as A from './algebra.ts';

export type V = AnyValue;

/** what a run of a kernel reads */
export interface Ctx {
  knob: Record<string, number>;
  input: Record<string, number>;
  state: ArrayLike<number>;
  guess: ArrayLike<number>;
  s: [re: number, im: number];
}

export const fmt = (x: number): string =>
  Object.is(x, -0)
    ? '-0'
    : Number.isInteger(x) && Math.abs(x) < 1e6
      ? String(x)
      : String(+x.toPrecision(6));

/** a readable name for a value, for the listings: v_out, i_C1 */
export const NAME = tk.attr<string>('ck.name', {
  follows: 'replace',
});

// Clones share these immutable entries. Calls include the source position
// at which a helper was expanded, so two expansions can be distinguished.
export interface Origin {
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly calls: readonly string[];
}
export const ORIGINS = tk.attr<readonly Origin[]>('ck.origins', {
  follows: 'replace',
});

export const CK = tk
  .ir('ck')
  .use(tk.frag.cfg)
  .op('const', {
    attrs: { value: 'num' },
    eval: (_, { value }) => value,
    format: (v: V) => `const ${fmt(v.attrs.value)}`,
  })
  .op('bool', {
    attrs: { value: 'bool' },
    eval: (_, { value }) => value,
    format: (v: V) => String(v.attrs.value),
  })
  .op('knob', {
    attrs: { key: 'str' },
    read: true,
    eval: (_, { key }, c: Ctx) => c.knob[key],
    format: (v: V) => `knob ${v.attrs.key}`,
  })
  .op('input', {
    attrs: { key: 'str' },
    read: true,
    eval: (_, { key }, c: Ctx) => c.input[key],
    format: (v: V) => `input ${v.attrs.key}`,
  })
  .op('state', {
    attrs: { index: 'int' },
    read: true,
    eval: (_, { index }, c: Ctx) => c.state[index],
    format: (v: V) => `state ${v.attrs.index}`,
  })
  .op('guess', {
    attrs: { index: 'int' },
    read: true,
    eval: (_, { index }, c: Ctx) => c.guess[index],
    format: (v: V) => `guess ${v.attrs.index}`,
  })
  .op('s', {
    attrs: { part: 'int' },
    read: true,
    eval: (_, { part }, c: Ctx) => c.s[part],
    format: (v: V) => `s.${v.attrs.part ? 'im' : 're'}`,
  })
  .op('add', { args: 2, eval: ([a, b]) => a + b })
  .op('sub', { args: 2, eval: ([a, b]) => a - b })
  .op('mul', { args: 2, eval: ([a, b]) => a * b })
  .op('div', { args: 2, eval: ([a, b]) => a / b })
  .op('neg', { args: 1, eval: ([a]) => -a })
  .op('abs', { args: 1, eval: ([a]) => Math.abs(a) })
  .op('sqrt', { args: 1, eval: ([a]) => Math.sqrt(a) })
  .op('floor', { args: 1, eval: ([a]) => Math.floor(a) })
  .op('ceil', { args: 1, eval: ([a]) => Math.ceil(a) })
  .op('trunc', { args: 1, eval: ([a]) => Math.trunc(a) })
  .op('min', { args: 2, eval: ([a, b]) => Math.min(a, b) })
  .op('max', { args: 2, eval: ([a, b]) => Math.max(a, b) })
  // the three functions a circuit needs, by algebra.ts: the same
  // bits on every engine
  .op('exp', { args: 1, eval: ([a]) => A.exp(A.NUM, a) })
  .op('log', { args: 1, eval: ([a]) => A.log(A.NUM, a) })
  .op('sin', { args: 1, eval: ([a]) => A.sin(A.NUM, a) })
  .op('lt', { args: 2, eval: ([a, b]) => a < b })
  .op('le', { args: 2, eval: ([a, b]) => a <= b })
  .op('eq', { args: 2, eval: ([a, b]) => a === b })
  .op('and', { args: 2, eval: ([a, b]) => a && b })
  .op('or', { args: 2, eval: ([a, b]) => a || b })
  .op('not', { args: 1, eval: ([a]) => !a })
  .op('select', { args: 3, eval: ([c, a, b]) => (c ? a : b) })
  // the roots of the graph; the kernel's `shape` (kernel.ts) says
  // what each position means
  .op('out', {
    args: '*', terminator: true,
    control: (a: unknown[]) => ({ ret: a }),
  }) as any;

/** run one operation by its own eval */
export const evalOp = (v: V, args: unknown[], ctx: unknown): any =>
  v.spec.eval!(args as any, v.attrs, ctx as any);

export const BOOLEAN = new Set([
  'bool', 'lt', 'le', 'eq', 'and', 'or', 'not',
]);

export const isBool = (v: V): boolean =>
  v.kind === 'select' ? isBool(v.arg(1)) : BOOLEAN.has(v.kind);
