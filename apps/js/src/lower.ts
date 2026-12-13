// lower.ts — tjs to mid: the second of tjs's two stages, and a mechanical one. Every decision about types was made when
// ign was translated to tjs (speculate.ts) and every check that could be removed was removed on tjs (checks.ts); here
// each tjs op becomes a fixed sequence of mid ops:
//
//   int32 ops            the mid op of the same name (int32_add: i32.add, int32_lt: i32.lt_s, …); bit is an i32, 0 or 1
//   checked ops          the mid op, and for each check the op still makes, a test that branches to the function's
//                        `bail` block when it fails (CHECK_TESTS); an overflow check of add, sub or mul is mid's
//                        overflow predicate (i32.add_overflow, …), which x86-64 selects as the operation and jo
//   frame_state          nothing: in step 3 a failed check restarts the call in the interpreter, which needs no state
//                        from compiled code. Step 10 lowers it to the side exit's values.
//   call_int32           a direct call
//   generic ops          (CTK-JS-002) a call of the rtq builtin of the operation (runtime/generic.rtq: GenericAdd, …), whose
//                        Smi case mid's inliner may take into the caller; constants are Smis, or HeapNumbers in the
//                        program's constant pool; oddballs are their fixed addresses; `is` tests compare words
//   call_tagged          a direct call of the callee's generic version
//
// `bail` is `unreachable`: compiled code traps where tjs's eval throws Deopt. The caller catches the trap and makes the
// call again on the interpreter (runtime.ts), which is sound because compiled functions have no effects.
//
// `lowerIntegers` is the whole path for the int32 policy alone, ign to a module of int32 functions; `lowerProgram` is the
// path of a program (CTK-JS-002): both policies, the runtime's builtins compiled from rtq, the heap's fixed objects and the
// program's constants as data, and a boundary entry per function for the interpreter (boundary.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { removeDeadFunctions, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import type { IgnIR } from './ir.ts';
import { declaredParams } from './ir.ts';
import { defineEntry, defineResetRoots } from './boundary.ts';
import { checkElimination } from './checks.ts';
import { speculate, speculateGeneric } from './speculate.ts';
import type { Speculation } from './speculate.ts';
import { ARG_REP, ARITH, INT32_MIN, Tjs, checksOf } from './tjs.ts';
import type { CheckKind, Rep, TjsIR } from './tjs.ts';
import { HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, HeapView, I32_TAGGING, LAYOUT, ODDBALL, SIZE, TAGGING, fieldsOf, isSmiNumber } from './rtq/heap.ts';
import { RuntimeModule } from './rtq/lib.ts';
import type { Rt } from './rtq/lib.ts';
import { check } from './rtq/check.ts';
import type { Checked } from './rtq/check.ts';
import { lower } from './rtq/lower.ts';
import { keepRoots, tagged } from './rtq/gc.ts';
import type { GcOptions } from './rtq/gc.ts';
import { parse } from './rtq/syntax.ts';
import { runtimeSources } from './rtq/sources.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the mid op of each plain tjs op */
export const MID: Record<string, string> = {
  int32_add: 'i32.add',
  int32_sub: 'i32.sub',
  int32_mul: 'i32.mul',
  int32_div: 'i32.div_s',
  int32_mod: 'i32.rem_s',
  int32_shr_logical: 'i32.shr_u',
  int32_and: 'i32.and',
  int32_or: 'i32.or',
  int32_xor: 'i32.xor',
  int32_shl: 'i32.shl',
  int32_sar: 'i32.shr_s',
  int32_eq: 'i32.eq',
  int32_lt: 'i32.lt_s',
  int32_le: 'i32.le_s',
  int32_gt: 'i32.gt_s',
  int32_ge: 'i32.ge_s',
};

/**
 * For each checked op: its checks, as mid conditions that are non-zero when the check fails. A check is `before` the
 * operation (it would make the machine instruction trap) or `after` it (it reads the result r).
 */
export const CHECK_TESTS: Record<string, Partial<Record<CheckKind, { when: 'before' | 'after'; test: (b: B, x: V, y: V, r: V) => V }>>> = {
  // add, sub, mul: mid's overflow predicates, after the result (legalizeMid's expansion reuses it on other targets)
  checked_int32_add: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.add_overflow'](x, y) },
  },
  checked_int32_sub: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.sub_overflow'](x, y) },
  },
  checked_int32_mul: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.mul_overflow'](x, y) },
    minus_zero: { when: 'after', test: (b, x, y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](b['i32.or'](x, y), b['i32.const'](0))) },
  },
  checked_int32_div: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    overflow: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eq'](x, b['i32.const'](INT32_MIN)), b['i32.eq'](y, b['i32.const'](-1))) },
    minus_zero: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eqz'](x), b['i32.lt_s'](y, b['i32.const'](0))) },
    remainder: { when: 'after', test: (b, x, y, r) => b['i32.ne'](b['i32.mul'](r, y), x) },
  },
  checked_int32_mod: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    minus_zero: { when: 'after', test: (b, x, _y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](x, b['i32.const'](0))) },
  },
  checked_int32_neg: {
    minus_zero: { when: 'before', test: (b, x) => b['i32.eqz'](x) },
    overflow: { when: 'before', test: (b, x) => b['i32.eq'](x, b['i32.const'](INT32_MIN)) },
  },
  checked_int32_shr_logical: {
    unsigned: { when: 'after', test: (b, _x, _y, r) => b['i32.lt_s'](r, b['i32.const'](0)) },
  },
};

export interface Lowered {
  /** the mid module: function i is `names[i]` */
  ir: ModuleOf<MidIR>;
  /** the module description the backends take beside the IR */
  shell: WasmModule;
  names: string[];
  /** the ign functions that were not compiled, and why */
  rejected: Map<string, string>;
  /** the tjs module the mid came from */
  tjs: ModuleOf<TjsIR>;
}

export interface LowerOptions {
  /** remove the checks tjs's facts make impossible (checks.ts); default on */
  eliminate?: boolean;
  /** lowerProgram: the collector's options (rtq/gc.ts: the stress mode's interval, the heap verifier) */
  gc?: GcOptions;
  /** lowerProgram: compile int32 versions beside the generic ones (default on). Off, every function has one version,
   * the generic one, and nothing bails out: what a whole program with no interpreter beside it uses until int32
   * versions bail out to their generic version (design-doc/02 §4.9, decision 3) */
  int32?: boolean;
}

/** ign to mid for every integer function of the module: speculate, eliminate checks, lower. Function i of the module is
 * the integer function `names[i]`, of type (i32 × its declared parameters) → i32. */
export function lowerIntegers(module: ModuleOf<IgnIR>, opts: LowerOptions = {}): Lowered {
  const { tjs, rejected } = speculate(module);
  if (opts.eliminate !== false) tjs.apply(checkElimination);
  return { ...lowerTjs(tjs), rejected, tjs };
}

/** tjs to mid: one exported mid function per tjs function, named as in tjs (a module of int32 functions). */
export function lowerTjs(tjs: ModuleOf<TjsIR>): { ir: ModuleOf<MidIR>; shell: WasmModule; names: string[] } {
  // Integer functions have no tagged operands. Keep the unused exception global an i32 as well.
  const m = new RuntimeModule(I32_TAGGING);
  defineTjs(m, tjs, n => n);
  return m.finish();
}

// ---------------------------------------------------------------- a program (CTK-JS-002)
/** the memory of a program: 16 MiB, the arena of one boundary call (design-doc/02 §4.4) */
export const HEAP_PAGES = 256;
/** the root stack of a program's module: 8 Ki tagged values (CTK-JS-005) */
const PROGRAM_ROOT_STACK_BYTES = 64 << 10;

/** a compiled JavaScript function of a program: its versions, by the mid name of each */
export interface ProgramFunction {
  /** the function as the listing names it */
  name: string;
  /** its declared parameters */
  arity: number;
  /** the int32 version (i32 × arity → i32), when the int32 policy accepts the function */
  int32: string | null;
  /** the generic version's direct entry ((closure, receiver, arity tagged values) → tagged) and boundary entry */
  generic: string;
  entry: string;
}

export interface CompiledProgram {
  ir: ModuleOf<MidIR>;
  shell: WasmModule;
  /** every mid function: the builtins the versions call, then the versions of the program's functions */
  names: string[];
  /** the runtime module it was built with (its memory, data and signatures) */
  module: RuntimeModule;
  /** the program's compiled functions, by name: every function with a generic version */
  functions: Map<string, ProgramFunction>;
  /** the functions each policy refused, and why */
  rejected: { int32: Map<string, string>; generic: Map<string, string> };
  tjs: { int32: ModuleOf<TjsIR>; generic: ModuleOf<TjsIR> };
}

/** the mid names of a JavaScript function's versions: the generic version has the function's own name */
export const int32Name = (f: string): string => `${f}#int32`;
export const entryName = (f: string): string => `${f}#entry`;

/** ign to one mid module for a whole program: both policies, the builtins, the heap, the entries. */
export function lowerProgram(module: ModuleOf<IgnIR>, opts: LowerOptions = {}): CompiledProgram {
  const int32: Speculation = opts.int32 === false ? { tjs: Tjs.module(), rejected: new Map() } : speculate(module);
  if (opts.eliminate !== false) int32.tjs.apply(checkElimination);
  const generic = speculateGeneric(module);
  // the constant pool: a HeapNumber for each number constant that is not a Smi, after the fixed objects' space
  const pool = new Map<string, number>();
  for (const f of generic.tjs.fns)
    for (const v of (f.values() as V[]).filter(v => v.kind === 'tagged_constant')) {
      const x = v.attrs.value as number;
      if (!isSmiNumber(x) && !pool.has(constantKey(x))) pool.set(constantKey(x), LAYOUT.allocationStart + pool.size * SIZE.heapNumber);
    }
  // after the constants, the root stack (CTK-JS-005: the roots of compiled code for the collector), then the heap
  const rootStack = { base: LAYOUT.allocationStart + pool.size * SIZE.heapNumber, size: PROGRAM_ROOT_STACK_BYTES };
  const m = new RuntimeModule(TAGGING, { pages: HEAP_PAGES, start: rootStack.base + rootStack.size, rootStack });
  m.gc = { ...opts.gc, image: { end: rootStack.base, objects: [...pool.values()] } };
  m.datas.push(...heapData(pool));
  const builtins = new Set(lower(checkedRuntime(), m));
  // every version is declared before any body, so that calls between them can be built in any order
  const functions = new Map<string, ProgramFunction>();
  for (const f of generic.tjs.fns) {
    if (builtins.has(f.name)) throw new Error(`the program's function ${f.name} has the name of a runtime builtin`);
    const arity = declaredParams(module.fn(f.name)).length;
    const hasInt32 = int32.tjs.fns.some(g => g.name === f.name);
    functions.set(f.name, { name: f.name, arity, int32: hasInt32 ? int32Name(f.name) : null, generic: f.name, entry: entryName(f.name) });
  }
  // the int32 policy accepts only functions whose callees it accepts, and all of them are in the number world too
  defineTjs(m, int32.tjs, int32Name);
  defineTjs(m, generic.tjs, n => n, pool);
  for (const f of functions.values()) defineEntry(m, f.entry, f.generic, f.arity);
  defineResetRoots(m);
  m.exported = n => n.includes('#');
  const { ir, shell } = m.finish();
  keepRoots(ir, m);
  // the builtins no version calls (most, for most programs): the exports are the roots
  removeDeadFunctions(shell, ir);
  const names = [...(ir.meta as ModuleMeta).fnNames];
  return { ir, shell, names, module: m, functions, rejected: { int32: int32.rejected, generic: generic.rejected }, tjs: { int32: int32.tjs, generic: generic.tjs } };
}

/** the runtime's rtq sources, parsed and checked once (lowering them into a module is done for each program) */
let runtime: Checked | null = null;
const checkedRuntime = (): Checked => (runtime ??= check(runtimeSources().map(f => parse(f.file, f.source))));

const constantKey = (x: number): string => (Object.is(x, -0) ? '-0' : String(x));

/** the data a program's memory starts with: the fixed objects (maps, oddballs), and the constant pool's HeapNumbers */
function heapData(pool: Map<string, number>): { at: number; bytes: Uint8Array }[] {
  const dv = new DataView(new ArrayBuffer(LAYOUT.allocationStart + pool.size * SIZE.heapNumber));
  new HeapView(dv, TAGGING).init();
  const f = fieldsOf(TAGGING);
  for (const [key, at] of pool) {
    if (TAGGING.type === 'i64') dv.setBigInt64(at + f.map, BigInt(HEAP_NUMBER_MAP), true);
    else dv.setInt32(at + f.map, HEAP_NUMBER_MAP, true);
    dv.setFloat64(at + f.heapNumberValue, Number(key), true);
  }
  const u8 = new Uint8Array(dv.buffer);
  return [
    { at: LAYOUT.metaMap, bytes: u8.slice(LAYOUT.metaMap, LAYOUT.hostSpace) },
    ...(pool.size ? [{ at: LAYOUT.allocationStart, bytes: u8.slice(LAYOUT.allocationStart) }] : []),
  ];
}

// ---------------------------------------------------------------- tjs functions into a runtime module
/** the builtin of each generic op (runtime/generic.rtq) */
export const BINARY_BUILTIN: Record<string, string> = {
  add: 'GenericAdd',
  sub: 'GenericSubtract',
  mul: 'GenericMultiply',
  div: 'GenericDivide',
  mod: 'GenericModulus',
  bitor: 'GenericBitwiseOr',
  bitxor: 'GenericBitwiseXor',
  bitand: 'GenericBitwiseAnd',
  shl: 'GenericShiftLeft',
  sar: 'GenericShiftRight',
  shr: 'GenericShiftRightLogical',
  exp: 'GenericExponentiate',
};
export const UNARY_BUILTIN: Record<string, string> = { inc: 'GenericIncrement', dec: 'GenericDecrement', neg: 'GenericNegate', bitnot: 'GenericBitwiseNot', to_numeric: 'ToNumber', to_number: 'ToNumber' };
export const COMPARE_BUILTIN: Record<string, string> = {
  lt: 'GenericLessThan',
  le: 'GenericLessThanOrEqual',
  gt: 'GenericGreaterThan',
  ge: 'GenericGreaterThanOrEqual',
  eq: 'GenericEqual',
  strict_eq: 'GenericStrictEqual',
};
/** TypeofKind's codes (generic.rtq) each typeof literal is true for; the literals of kinds that do not exist yet match no
 * code the builtin gives */
export const TYPEOF_CODES: Record<string, number[]> = { number: [0], undefined: [1], boolean: [2], object: [3, 4], function: [5], string: [6], symbol: [7], bigint: [8] };
/** TypeofKind's codes of receivers: objects and functions */
const RECEIVER_CODES = [4, 5];

/** the mid type of a tjs representation */
const midOf = (m: RuntimeModule, rep: Rep | undefined): MidType => (rep === 'tagged' ? m.tagged : 'i32');

/** Define every function of a tjs module in a runtime module, each under `name(fn)`; calls name their target the same
 * way. `pool` gives the address of each HeapNumber constant (generic functions). */
export function defineTjs(m: RuntimeModule, tjs: ModuleOf<TjsIR>, name: (fn: string) => string, pool: Map<string, number> = new Map()): void {
  const sig = (f: AnyFn) => ({ params: (f.meta.reps as Rep[]).map(r => midOf(m, r)), result: midOf(m, resultRep(f)) });
  for (const f of tjs.fns) m.declare(name(f.name), sig(f).params, [sig(f).result]);
  for (const f of tjs.fns) m.define(name(f.name), sig(f).params, [sig(f).result], (rt, ...params) => lowerBody(rt, f, params, name, pool));
}

/** the representation a function returns, which its policy records (`fn.meta.result`: int32 versions return int32,
 * generic versions tagged). Not inferred from its `ret` values: a function with none (one that loops forever or always
 * throws) still has the policy's result type, which its boundary entry expects (review of PR #40) */
function resultRep(f: AnyFn): Rep {
  const rep = f.meta.result as Rep | undefined;
  if (!rep) throw new Error(`${f.name}: no result representation (fn.meta.result is set by the speculation policy)`);
  return rep;
}

function lowerBody(rt: Rt, f: AnyFn, params: V[], name: (fn: string) => string, pool: Map<string, number>): void {
  const b = rt.b as B;
  const m = rt.module;
  const out = new Map<V, V>();
  // values of representation tagged are roots for the collector's root pass (rtq/gc.ts)
  (f.params as V[]).forEach((p, i) => out.set(p, p.rep === 'tagged' ? tagged(params[i]) : params[i]));
  const { rpo } = tk.std.depthFirst(f);
  // a mid block for each tjs block, with its parameters; the tjs entry is the mid entry
  const start = new Map<Block, Block>();
  for (const blk of rpo as Block[]) {
    const mb = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
    start.set(blk, mb);
    const ps = typedParams(b, mb, (blk.params as V[]).map(p => midOf(m, ARG_REP.get(p) as Rep)));
    (blk.params as V[]).forEach((p, i) => out.set(p, ps[i]));
  }
  let bail: Block | null = null;
  let conts = 0;
  /** leave for the bail block when `cond` is not zero; building goes on in a new block */
  const bailIf = (cond: V): void => {
    bail ??= b.block('bail') as Block;
    const cont = b.block(`ok${++conts}`) as Block;
    b.br(cond, bail.to(), cont.to());
    b.at(cont);
  };
  const of = (v: V): V => {
    const r = out.get(v);
    if (!r) throw new Error(`${f.name}: ${v.kind} has no mid value`);
    return r;
  };
  const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
  /** a tagged constant: a Smi, or the HeapNumber of the constant pool */
  const constant = (x: number): V => {
    if (isSmiNumber(x)) return rt.taggedConst(m.tagging.type === 'i64' ? x * 2 ** 32 : x * 2);
    return rt.taggedConst(pool.get(constantKey(x))! + HEAP_OBJECT_TAG);
  };
  const eq = (x: V, k: number): V => rt.compareTagged('eq', x, rt.taggedConst(k));
  const IS: Record<string, (x: V) => V> = {
    null: x => eq(x, ODDBALL.null),
    undefined: x => eq(x, ODDBALL.undefined),
    nullish: x => b['i32.or'](eq(x, ODDBALL.null), eq(x, ODDBALL.undefined)),
    true: x => eq(x, ODDBALL.true),
    false: x => eq(x, ODDBALL.false),
    receiver: x => {
      const kind = rt.call('TypeofKind', x);
      return b['i32.or'](b['i32.eq'](kind, rt.int32(RECEIVER_CODES[0])), b['i32.eq'](kind, rt.int32(RECEIVER_CODES[1])));
    },
  };
  for (const blk of rpo as Block[]) {
    b.at(start.get(blk)!);
    for (const v of blk.values() as V[]) {
      const k = v.kind;
      if (k === 'arg' || k === 'frame_state') continue;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      let r: V | undefined;
      if (k in ARITH) {
        // a checked op: its operands, without the frame state
        const [x, y] = (v.args as V[]).slice(0, ARITH[k].arity).map(of);
        const tests = CHECK_TESTS[k];
        const checks = checksOf(v);
        for (const c of checks) if (tests[c]!.when === 'before') bailIf(tests[c]!.test(b, x, y, x));
        r = k === 'checked_int32_neg' ? b['i32.sub'](b['i32.const'](0), x) : b[MID[ARITH[k].plain]](x, y);
        for (const c of checks) if (tests[c]!.when === 'after') bailIf(tests[c]!.test(b, x, y, r!));
      } else if (k === 'int32_constant') r = b['i32.const'](v.attrs.value);
      else if (k === 'int32_neg') r = b['i32.sub'](b['i32.const'](0), of(v.args[0]));
      else if (k in MID) r = b[MID[k]](of(v.args[0]), of(v.args[1]));
      else if (k === 'bit_not') r = b['i32.eqz'](of(v.args[0]));
      else if (k === 'int32_to_bit') r = b['i32.ne'](of(v.args[0]), b['i32.const'](0));
      else if (k === 'call_int32' || k === 'call_tagged') r = b.call(...(v.args as V[]).map(of), { func: m.index(name(v.attrs.target)), ty: midOf(m, v.rep as Rep) });
      // ---- the generic ops: calls of the runtime's builtins
      else if (k === 'tagged_constant') r = constant(v.attrs.value);
      else if (k === 'oddball_constant') r = rt.oddball(v.attrs.which);
      else if (k === 'generic_binary') r = rt.call(BINARY_BUILTIN[v.attrs.operator], of(v.args[0]), of(v.args[1]));
      else if (k === 'generic_unary') r = rt.call(UNARY_BUILTIN[v.attrs.operator], of(v.args[0]));
      else if (k === 'generic_compare') r = rt.call(COMPARE_BUILTIN[v.attrs.operator], of(v.args[0]), of(v.args[1]));
      else if (k === 'generic_to_boolean') r = rt.call('ToBoolean', of(v.args[0]));
      else if (k === 'generic_is') r = IS[v.attrs.which](of(v.args[0]));
      else if (k === 'generic_typeof_is') {
        const kind = rt.call('TypeofKind', of(v.args[0]));
        r = (TYPEOF_CODES[v.attrs.literal] ?? []).reduce((acc: V, code) => b['i32.or'](acc, b['i32.eq'](kind, rt.int32(code))), rt.int32(0));
      } else if (k === 'bit_to_tagged') r = rt.booleanFrom(of(v.args[0]));
      // ---- control
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') b.br(of(v.own[0]), edge(v.edges[0]), edge(v.edges[1]));
      else if (k === 'ret') b.ret(of(v.own[0]));
      else throw new Error(`${f.name}: no mid lowering for tjs op ${k}`);
      if (r) out.set(v, v.rep === 'tagged' ? tagged(r) : r);
    }
  }
  b.origin();
  b.loc(null);
  if (bail) b.at(bail).unreachable();
}
