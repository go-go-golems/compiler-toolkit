// ir.ts — `typed`, the IR the optimizer works on: a toolkit IR whose functions are blocks of statements over value
// trees, with locals (not SSA). It is the workbench's `typed.blocks`, written as a toolkit IR:
//
//   statements   set local = v | store[width](addr + offset) = v | eval v | zero offset, bytes   (no result)
//   terminators  jump B | br c, T, E | ret v | trap                                              (tk.frag.edges)
//   values       const, fconst, get local, the i32 and f32 operators, loads, call, caddr, aaddr, result, tuple
//
// A value tree is the values a statement uses, recursively: each value has one use, its parent, and sits in the
// statement's block before it. So a block's values, in order, are each statement's tree (operands before operators)
// followed by the statement; `module.run` evaluates them in that order with the ops' eval lambdas, which is the
// evaluator (eval.ts gives it its context: the frame's locals, memory, calls, the step limit).
//
// f32 values are carried as their IEEE bits in an i32 (f32.ts). A value's type class is its op's, except `get` (the
// local's type), `call` (the callee's result) and `result` (its `f32` flag).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { BlockOf, FnOf, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { F32_BINARY, F32_COMPARE, F32_RESULT, F32_UNARY, formatF32 } from './f32.ts';

/** a run-time trap: a failed check, a division by zero, `unreachable`; `limit` marks the step limit */
export class Trap extends Error {
  declare trap: string;
  declare limit: boolean;
  constructor(trap: string, limit = false) {
    super(trap);
    this.trap = trap;
    this.limit = limit;
  }
}

/** what the ops' eval lambdas read and write while a function runs (eval.ts makes it) */
export interface RunContext {
  /** the locals of the running call */
  L: Int32Array;
  mem: DataView;
  /** the same memory, as bytes */
  bytes: Uint8Array;
  /** the running call's frame-array base (aaddr) */
  frame: number;
  /** the leaves of the latest record-result call of the running frame */
  results: readonly number[];
  steps: number;
  limit: number;
  call(callee: string, args: readonly number[]): number | readonly number[];
  fuel?: number;
}

const check = (c: RunContext, a: number, w: number) => {
  if (a < 0 || a + w > c.mem.byteLength) throw new Trap('memory access outside guest memory: ' + a);
};
const step = (c: RunContext) => {
  if (++c.steps > c.limit) throw new Trap('step limit ' + c.limit, true);
};

/** i32 operators: the workbench's evaluator `binop`, plus the unsigned ones the front end writes for u32 */
export function binop(op: string, a: number, b: number): number {
  switch (op) {
    case 'add':
      return (a + b) | 0;
    case 'sub':
      return (a - b) | 0;
    case 'mul':
      return Math.imul(a, b);
    case 'div':
      if (b === 0) throw new Trap('division by zero');
      if (a === -2147483648 && b === -1) throw new Trap('division overflow');
      return (a / b) | 0;
    case 'rem':
      if (b === 0) throw new Trap('division by zero');
      if (b === -1) return 0;
      return a % b | 0;
    case 'divu':
      if (b === 0) throw new Trap('division by zero');
      return ((a >>> 0) / (b >>> 0)) | 0;
    case 'remu':
      if (b === 0) throw new Trap('division by zero');
      return (a >>> 0) % (b >>> 0) | 0;
    case 'and':
      return a & b;
    case 'or':
      return a | b;
    case 'xor':
      return a ^ b;
    case 'shl':
      return a << (b & 31);
    case 'shr':
      return a >> (b & 31);
    case 'shru':
      return (a >>> (b & 31)) | 0;
    case 'eq':
      return +(a === b);
    case 'ne':
      return +(a !== b);
    case 'lt':
      return +(a < b);
    case 'gt':
      return +(a > b);
    case 'le':
      return +(a <= b);
    case 'ge':
      return +(a >= b);
    case 'ltu':
      return +(a >>> 0 < b >>> 0);
    case 'geu':
      return +(a >>> 0 >= b >>> 0);
    case 'gtu':
      return +(a >>> 0 > b >>> 0);
    case 'leu':
      return +(a >>> 0 <= b >>> 0);
  }
  throw new Error('binop: unknown operator ' + op);
}

export const I32_BINARY = [
  'add', 'sub', 'mul', 'div', 'rem', 'divu', 'remu', 'and', 'or', 'xor', 'shl', 'shr', 'shru',
  'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'ltu', 'geu', 'gtu', 'leu',
] as const;
export const F32_BINARY_OPS = [
  'fadd', 'fsub', 'fmul', 'fdiv', 'fmin', 'fmax', 'fcopysign', 'feq', 'fne', 'flt', 'fgt', 'fle', 'fge',
] as const;
export const F32_UNARY_OPS = [
  'fneg', 'fabs', 'fsqrt', 'ffloor', 'fceil', 'ftrunc', 'f2i', 'f2u', 'f2bits', 'i2f', 'u2f', 'bits2f',
] as const;

/** a local's name as the IR prints it: its source name, with `#index` when another local has the same name */
export function localName(fn: { meta: Record<string, any> }, i: number): string {
  const locals = (fn.meta.locals ?? []) as { name: string }[];
  const name = locals[i]?.name ?? `L${i}`;
  let n = 0;
  for (const l of locals) if (l.name === name) n++;
  return n > 1 ? `${name}#${i}` : name;
}
const at = (p: { ref: string }, offset: number) => (offset ? `${p.ref}+${offset}` : p.ref);

/**
 * The operator families, each a fragment whose ops its type argument names. One `.op(…)` per operator would make the
 * IR's type a chain of some 70 steps, deeper than TypeScript instantiates (it gives up past about 45 ops in one
 * chain); a fragment adds a whole family in one step.
 */
const i32Operators = tk
  .fragment('i32-operators')
  .define<{ [K in (typeof I32_BINARY)[number]]: { args: 2; attrs: {} } }>(ir => {
    for (const op of I32_BINARY) ir.op(op, { args: 2, eval: ([a, b]) => binop(op, a, b) });
  });
const f32Operators = tk
  .fragment('f32-operators')
  .define<
    { [K in (typeof F32_BINARY_OPS)[number]]: { args: 2; attrs: {} } } & {
      [K in (typeof F32_UNARY_OPS)[number]]: { args: 1; attrs: {} };
    }
  >(ir => {
    for (const op of F32_BINARY_OPS) {
      const f = F32_BINARY[op] ?? F32_COMPARE[op];
      ir.op(op, { args: 2, eval: ([a, b]) => f(a, b) });
    }
    for (const op of F32_UNARY_OPS) {
      const f = F32_UNARY[op];
      ir.op(op, { args: 1, eval: ([a]) => f(a) });
    }
  });
/** the operators whose result is 0 or 1 */
export const COMPARES: ReadonlySet<string> = new Set([
  'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'ltu', 'geu', 'gtu', 'leu', 'eqz', ...Object.keys(F32_COMPARE),
]);
/** operators that may trap, read memory, call or read a call's leaves: a tree with one is not pure */
export const IMPURE: ReadonlySet<string> = new Set([
  'call', 'load', 'fload', 'load16u', 'div', 'rem', 'divu', 'remu', 'caddr', 'result',
]);
export const STATEMENTS: ReadonlySet<string> = new Set(['set', 'store', 'eval', 'zero']);
export const TERMINATORS: ReadonlySet<string> = new Set(['jump', 'br', 'ret', 'trap']);

/** The Typed IR. */
export const Typed = tk
  .ir('typed')
  .use(tk.frag.edges, i32Operators, f32Operators)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('fconst', { attrs: { bits: 'i32' }, eval: (_, { bits }) => bits, format: v => `fconst ${formatF32(v.attrs.bits)}` })
  .op('get', {
    attrs: { local: 'int' },
    eval: (_, { local }, c: RunContext) => c.L[local],
    format: v => `get ${localName(v.fn, v.attrs.local)}`,
  })
  .op('eqz', { args: 1, eval: ([a]) => +(a === 0) })
  .op('load', {
    format: v => `load ${at(v.args[0], v.attrs.offset)}`,
    args: 1,
    attrs: { offset: 'int' },
    eval: ([p], { offset }, c: RunContext) => {
      const a = p + offset;
      check(c, a, 4);
      return c.mem.getInt32(a, true);
    },
  })
  .op('fload', {
    format: v => `fload ${at(v.args[0], v.attrs.offset)}`,
    args: 1,
    attrs: { offset: 'int' },
    eval: ([p], { offset }, c: RunContext) => {
      const a = p + offset;
      check(c, a, 4);
      return c.mem.getInt32(a, true);
    },
  })
  .op('load16u', {
    format: v => `load16u ${at(v.args[0], v.attrs.offset)}`,
    args: 1,
    attrs: { offset: 'int' },
    eval: ([p], { offset }, c: RunContext) => {
      const a = p + offset;
      check(c, a, 2);
      return c.mem.getUint16(a, true);
    },
  })
  .op('call', {
    format: v => `call ${v.attrs.callee}(${v.args.map((a: { ref: string }) => a.ref).join(', ')})`,
    args: '*',
    attrs: { callee: 'str' },
    effect: 'call',
    eval: (args, { callee }, c: RunContext) => {
      const r = c.call(callee, args);
      if (typeof r === 'number') return r;
      c.results = r;
      return 0;
    },
  })
  .op('result', {
    format: v => `result ${v.attrs.leaf}`, attrs: { leaf: 'int', f32: 'bool?' }, eval: (_, { leaf }, c: RunContext) => c.results[leaf] })
  .op('caddr', {
    args: 2,
    eval: ([r, p], _, c: RunContext) => {
      // the checked address of a text unit: trap unless position < capacity (unsigned), then receiver + 2 * position
      check(c, r, 4);
      if (p >>> 0 >= c.mem.getInt32(r, true) >>> 0) throw new Trap('checked address out of range');
      return (r + (p << 1)) | 0;
    },
  })
  .op('aaddr', {
    format: v => `aaddr frame+${v.attrs.offset}`, attrs: { offset: 'int' }, eval: (_, { offset }, c: RunContext) => (c.frame + offset) | 0 })
  .op('tuple', { args: '*', eval: args => args })
  // statements
  .op('set', {
    format: v => `set ${localName(v.fn, v.attrs.local)} = ${v.args[0].ref}`,
    args: 1,
    attrs: { local: 'int' },
    effect: 'write',
    result: false,
    eval: ([x], { local }, c: RunContext) => {
      step(c);
      c.L[local] = x;
    },
  })
  .op('store', {
    format: v => `store${v.attrs.width} ${at(v.args[0], v.attrs.offset)}, ${v.args[1].ref}`,
    args: 2,
    attrs: { width: 'int', offset: 'int' },
    effect: 'write',
    result: false,
    eval: ([p, x], { width, offset }, c: RunContext) => {
      step(c);
      const a = p + offset;
      if (width === 32) {
        check(c, a, 4);
        c.mem.setInt32(a, x, true);
      } else {
        check(c, a, 2);
        c.mem.setUint16(a, x & 65535, true);
      }
    },
  })
  .op('eval', {
    format: v => `eval ${v.args[0].ref}`,
    args: 1,
    effect: 'call',
    result: false,
    eval: (_, __, c: RunContext) => {
      step(c);
    },
  })
  .op('zero', {
    format: v => `zero frame+${v.attrs.offset}, ${v.attrs.bytes}`,
    attrs: { offset: 'int', bytes: 'int' },
    effect: 'write',
    result: false,
    eval: (_, { offset, bytes }, c: RunContext) => {
      step(c);
      c.bytes.fill(0, c.frame + offset, c.frame + offset + bytes);
    },
  });

// The terminators are statements too: each counts a step, and `trap` is a run-time trap (edges' own throws an error).
Typed.extend('jump', { control: (_, __, c: RunContext) => (step(c), 0) });
Typed.extend('br', { control: ([x], __, c: RunContext) => (step(c), x ? 0 : 1) });
Typed.extend('ret', { control: (a, __, c: RunContext) => (step(c), { ret: a[0] }) });
Typed.extend('trap', {
  control: (_, __, c: RunContext) => {
    step(c);
    throw new Trap('unreachable');
  },
});

export type TypedValue = ValueOf<typeof Typed>;
export type TypedFn = FnOf<typeof Typed>;
export type TypedBlock = BlockOf<typeof Typed>;
export type TypedModule = ModuleOf<typeof Typed>;

/** build a value of any op by name (for the operators the static type does not list) */
export function op(b: any, kind: string, ...args: unknown[]): TypedValue {
  return b[kind](...args);
}

// ------------------------------------------------------------------ metadata

export interface LocalInfo {
  name: string;
  /** the declared type (i32, f32, bool, u32, string, buffer, a record, an enum, …) */
  type: string;
  param: boolean;
  mutable: boolean;
  /** why a temporary exists (the lifter's or a pass's), absent for named locals */
  temp?: string;
  /** the pass that made it */
  madeBy?: string;
}
export interface Signature {
  params: string[];
  paramNames: string[];
  result: string;
  /** the leaf types of a value-record result */
  results?: string[];
  /** bytes of the frame-array area */
  arrayBytes?: number;
}
/** what `fn.meta` holds for a Typed function */
export interface FnMeta {
  sig: Signature;
  locals: LocalInfo[];
}
/** what `mod.meta` holds for a Typed program */
export interface ModuleMeta {
  program: string;
  records: Record<string, Record<string, { type: string; offset: number }>>;
  enums: Record<string, Record<string, number>>;
  /** source files: name and starting offset in the concatenated program */
  files: { name: string; start: number; lines: number }[];
  /** function names in source order */
  order: string[];
}

export const metaOf = (f: TypedFn): FnMeta => f.meta as FnMeta;
export const modMeta = (m: TypedModule): ModuleMeta => m.meta as ModuleMeta;
export const typeClass = (type: string | undefined): 'i32' | 'f32' => (type === 'f32' ? 'f32' : 'i32');

/** a value's type class */
export function typeOf(v: TypedValue): 'i32' | 'f32' {
  const k = v.kind;
  if (k === 'fconst' || k === 'fload' || F32_RESULT.has(k)) return 'f32';
  if (k === 'get') return typeClass(metaOf(v.fn).locals[v.attrs.local].type);
  if (k === 'call') {
    const g = v.fn.module?.fn(v.attrs.callee);
    return g ? typeClass(metaOf(g).sig.result) : 'i32';
  }
  if (k === 'result') return v.attrs.f32 ? 'f32' : 'i32';
  return 'i32';
}

export const isStmt = (v: TypedValue): boolean => STATEMENTS.has(v.kind) || TERMINATORS.has(v.kind);
export const isConst = (v: TypedValue): boolean => v.kind === 'const' || v.kind === 'fconst';
export const constValue = (v: TypedValue): number => (v.kind === 'fconst' ? v.attrs.bits : v.attrs.value);

/** the statements of a block (its statements and its terminator), in order */
export const stmtsOf = (b: TypedBlock): TypedValue[] => b.values().filter(isStmt);

/** a value and everything below it, operands first */
export function treeOf(v: TypedValue, out: TypedValue[] = []): TypedValue[] {
  for (const a of v.args) if (!isStmt(a)) treeOf(a, out);
  out.push(v);
  return out;
}

/** whether a tree has no impure operator (calls, loads, traps, result leaves) */
export function isPure(v: TypedValue): boolean {
  if (IMPURE.has(v.kind)) return false;
  for (const a of v.args) if (!isPure(a)) return false;
  return true;
}

/** whether a tree reads local `l` */
export function readsLocal(v: TypedValue, l: number): boolean {
  if (v.kind === 'get' && v.attrs.local === l) return true;
  for (const a of v.args) if (readsLocal(a, l)) return true;
  return false;
}

/** structural equality of two trees */
export function sameTree(a: TypedValue, b: TypedValue): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.args.length !== b.args.length) return false;
  for (const k of Object.keys(a.attrs)) if (a.attrs[k] !== b.attrs[k]) return false;
  for (let i = 0; i < a.args.length; i++) if (!sameTree(a.args[i], b.args[i])) return false;
  return true;
}

/** erase a statement and the tree below it */
export function eraseStmt(s: TypedValue): void {
  const tree = treeOf(s);
  s.fn.eraseAll(tree);
}

/** erase values nothing uses, unless they are statements: what rewrites leave of the trees they replaced */
export function sweep(f: TypedFn): void {
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of f.values())
      if (!v.erased && !v.uses.length && v.hasResult && v.kind !== 'param' && v.kind !== 'arg' && !isStmt(v)) {
        if (v.kind === 'call') continue; // a call is a statement's root; it never dangles unless a pass forgot it
        v.erase();
        changed = true;
      }
  }
}

/** copy a tree to just before `at` (another place in the same function) */
export function copyTree(v: TypedValue, at: TypedValue): TypedValue {
  const b = v.fn.builder(at) as any;
  const go = (x: TypedValue): TypedValue => {
    const args = x.args.map(go);
    return b[x.kind](...args, { ...x.attrs });
  };
  return go(v);
}

/** move a statement and its tree to just before `at` (in any block of the function) */
export function moveStmt(s: TypedValue, at: TypedValue): void {
  for (const v of treeOf(s)) v.moveTo(at.block as TypedBlock, { before: at });
}
