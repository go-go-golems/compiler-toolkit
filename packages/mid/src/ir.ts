// ir.ts — mid: SSA on blocks with parameters (tk.frag.edges), the IR front ends lower into and targets read (design
// doc CTK-015). It is Wasm's operations plus what a front end knows and Wasm cannot say:
//
//   - one op per Wasm instruction that computes, named as Wasm names it (`i32.add`, `f64.convert_i64_u`,
//     `i64.load32_u`), each with an eval of exact Wasm semantics (numeric.ts for the numbers; memory, tables, globals
//     and calls through the context, `MidRuntime`, which runtime.ts declares and apps/wasm's Instance implements), so
//     the toolkit's interpreter, `module.run`, runs any stage: it is the reference every pass and target is checked
//     against;
//   - a pointer type, `ptr` (32 bits wide: every target's data layout today), with `ptr.add`, `ptr.fromint` and
//     `ptr.toint`; at run time a ptr is the same number as an i32, and loads, stores and the bulk memory ops take
//     either as an address;
//   - the addresses of static objects and functions (`global.addr {sym, addr, size}`, `func.addr {func, index}`), and
//     a function's frame on the shadow stack (`frame.enter`, `stack.slot(fp) {size, align}`, `frame.leave(fp)`);
//   - facts, optional attributes a front end asserts (`nsw`, `nuw`, `exact`, `inbounds`, `volatile`, `nontrap`;
//     facts.ts): a violated fact makes the op POISON, and POISON reaching an effect, a branch or a return throws
//     `UBError` (facts.ts).
// The Wasm translator produces the subset without the mid-only ops and without facts: that subset is what the
// backends select from, and `legalizeMid` (legalize.ts) brings any mid module down to it.
//
// Around the code: a function's `meta` holds `index` (its index in the module's function index space, which `call`
// names), `params` and `results` (its value types, `MidType`s; a `param` value's type comes from `params`), `locals`
// (the types of a translated function's declared locals) and `paramFacts` (facts.ts `ParamFacts`, per parameter); the
// module's `meta` is a `ModuleMeta`.
//
// What the backend sees:
//   - the op's name says the operation and the operand type (i32.add vs i64.add) at the cost of a string compare;
//   - every value has `v.type`: its type ('i32', 'i64', 'f32', 'f64', 'v128', 'funcref', 'externref', 'ptr'; 'tuple'
//     for a call with several results, whose `proj` values give the parts; undefined for values without a result);
//   - ops that may trap (division, remainder, trapping truncation, loads, stores, calls, table accesses) have an
//     `effect`, so dce keeps them and code motion leaves them where they are; `v.spec.effect === 'trap'` marks the
//     numeric ones;
//   - constants: i32.const and i64.const carry `value` (a number, a BigInt), f32.const and f64.const carry `bits`
//     (a u32 number, a u64 BigInt), v128.const carries `value` (a V128, simd.ts).
//
// SIMD. A v128 value is a frozen array of 16 bytes (simd.ts). The 236 SIMD instructions are 18 op kinds whose
// attributes say the rest (the reference document "SIMD in the IR", CTK-009, has the table): the memory accesses
// (v128.load, v128.load_extend, v128.load_splat, v128.load_zero, v128.load_lane, v128.store, v128.store_lane), the
// lane ops (v128.const, v128.splat, v128.extract_lane, v128.replace_lane, v128.shuffle, v128.bitselect), and five
// families by signature, each with `shape` (the name's prefix: a lane shape, or v128) and `operation` (the rest of
// the name): v128.unop (v128 -> v128), v128.binop (v128 v128 -> v128), v128.compare (v128 v128 -> v128 of masks),
// v128.shift (v128 i32 -> v128), v128.test (v128 -> i32). `simdName` (opcodes.ts) gives back the Wasm name.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, ValueOf } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES, SIGS, SIMD, accessBytes, simdName, typeOf } from './opcodes.ts';
import * as S from './simd.ts';
import type { Shape } from './simd.ts';
import { BINARY, TRAPPING, UNARY, formatF32, formatF64, trap } from './numeric.ts';
import type { FuncType, GlobalType, TableType, ValType } from './module.ts';
import { WasmException } from './runtime.ts';
import type { MidRuntime } from './runtime.ts';
import { NUMERIC_FACTS, POISON, nontrapViolated, propagating, ptrAdd, stackObject, stackPointer, stackPointerMoved, staticObject, strict, ub, withFacts } from './facts.ts';

/** the type of a mid value: a Wasm value type, or `ptr` (an address in linear memory, 32 bits wide) */
export type MidType = ValType | 'ptr';
/** the type of a value: a mid type, 'tuple' (a call with several results), or undefined (no result) */
export type IrType = MidType | 'tuple' | undefined;

/**
 * Blocks marked as rarely run (rtq's `deferred`): the backends lay them out after the others, and the inliner does not
 * count them when it decides whether a callee is small enough. A mark is a hint and never changes what a program
 * computes; a pass that copies or splits blocks may drop it, which costs only layout. The toolkit carries a block's
 * side-table entries through clones and lowerings, so the mark reaches the machine IR the backends lay out.
 */
export const COLD = tk.attr<true>('mid.cold');
/** whether a block is marked cold */
export const isCold = (blk: object): boolean => COLD.has(blk);

/** the overflow predicates (`i32.add_overflow`, …), and the plain op each one tests */
export const OVERFLOW_OPS: ReadonlySet<string> = new Set(['i32.add_overflow', 'i32.sub_overflow', 'i32.mul_overflow']);
/** the high multiplies: the high 64 bits of the 128-bit product of two i64s, unsigned and signed */
export const MULH_OPS: ReadonlySet<string> = new Set(['i64.mulh_u', 'i64.mulh_s']);

/** the types of block parameters (`arg` values), which the toolkit's `arg` op has no attribute for */
export const ARG_TYPE = tk.attr('mid.arg-type', { follows: 'replace' });

/** new parameters of a block, with their types: what a pass that adds block parameters should call */
export function typedParams(b: AnyBuilder, block: unknown, types: readonly MidType[]): AnyValue[] {
  const ps = b.params(block, types.length) as AnyValue[];
  ps.forEach((p, i) => ARG_TYPE.set(p, types[i]));
  return ps;
}

const typeMember = tk.fragment('mid-type').op({
  /** the type of this value's result */
  get type(): IrType {
    const t = this.spec.type;
    return (typeof t === 'function' ? t(this) : t) as IrType;
  },
});

type Ops<N extends string, C extends number | '*', A extends Record<string, string> = {}> = {
  [K in N]: { args: C; attrs: A };
};
type Unary = keyof typeof UNARY & string;
type Binary = keyof typeof BINARY & string;
type WrapOps = 'i32.add' | 'i32.sub' | 'i32.mul' | 'i32.shl' | 'i64.add' | 'i64.sub' | 'i64.mul' | 'i64.shl';
type ExactOps = 'i32.div_s' | 'i32.div_u' | 'i32.shr_s' | 'i32.shr_u' | 'i64.div_s' | 'i64.div_u' | 'i64.shr_s' | 'i64.shr_u';
type Wrap = { nsw: 'bool?'; nuw: 'bool?' };
type Exact = { exact: 'bool?' };

/** the numeric instructions: one op each, from the tables of numeric.ts, with their facts (facts.ts) */
const numeric = tk
  .fragment('mid-numeric')
  .define<Ops<Unary, 1> & Ops<Exclude<Binary, WrapOps | ExactOps>, 2> & Ops<WrapOps, 2, Wrap> & Ops<ExactOps, 2, Exact>>(ir => {
    for (const [name, fn] of Object.entries(UNARY)) {
      const f = fn as (a: unknown) => unknown;
      ir.op(name, {
        args: 1,
        eval: ([a]) => f(a),
        type: SIGS.get(name)!.results[0],
        ...(TRAPPING.has(name) ? { effect: 'trap' } : {}),
      });
    }
    for (const [name, fn] of Object.entries(BINARY)) {
      const facts = NUMERIC_FACTS.get(name);
      ir.op(name, {
        args: 2,
        ...(facts ? { attrs: Object.fromEntries(facts.map(k => [k, 'bool?'])) as any } : {}),
        eval: withFacts(name, fn as (a: unknown, b: unknown) => unknown),
        type: SIGS.get(name)!.results[0],
        ...(TRAPPING.has(name) ? { effect: 'trap' } : {}),
      });
    }
  });

/** the effective address of an access of n bytes, or a trap */
function ea(ctx: MidRuntime, p: number, offset: number, n: number): number {
  const a = (p >>> 0) + offset;
  if (a + n > ctx.mem0().size) trap('out of bounds memory access');
  return a;
}
/**
 * The effective address of a load or store. In a module whose accesses are covered by explicit checks (the bounds
 * legalization sets `meta.boundsChecked`; `MidRuntime.strictBounds`), an access out of bounds means a check was wrongly
 * removed: it fails with an error that is not a trap, so the spec suite on the interpreter sees it.
 */
function accessEa(ctx: MidRuntime, p: number, offset: number, n: number): number {
  const a = (p >>> 0) + offset;
  if (a + n > ctx.mem0().size) {
    if (ctx.strictBounds) throw new Error(`out-of-bounds access at ${a} (${n} bytes) that no mem.check covered`);
    trap('out of bounds memory access');
  }
  return a;
}
const LOAD: Record<string, (dv: DataView, a: number) => unknown> = {
  'i32.load': (dv, a) => dv.getInt32(a, true),
  'i64.load': (dv, a) => dv.getBigInt64(a, true),
  'f32.load': (dv, a) => dv.getUint32(a, true),
  'f64.load': (dv, a) => dv.getBigUint64(a, true),
  'i32.load8_s': (dv, a) => dv.getInt8(a),
  'i32.load8_u': (dv, a) => dv.getUint8(a),
  'i32.load16_s': (dv, a) => dv.getInt16(a, true),
  'i32.load16_u': (dv, a) => dv.getUint16(a, true),
  'i64.load8_s': (dv, a) => BigInt(dv.getInt8(a)),
  'i64.load8_u': (dv, a) => BigInt(dv.getUint8(a)),
  'i64.load16_s': (dv, a) => BigInt(dv.getInt16(a, true)),
  'i64.load16_u': (dv, a) => BigInt(dv.getUint16(a, true)),
  'i64.load32_s': (dv, a) => BigInt(dv.getInt32(a, true)),
  'i64.load32_u': (dv, a) => BigInt(dv.getUint32(a, true)),
};
const STORE: Record<string, (dv: DataView, a: number, x: any) => void> = {
  'i32.store': (dv, a, x) => dv.setInt32(a, x, true),
  'i64.store': (dv, a, x) => dv.setBigInt64(a, x, true),
  'f32.store': (dv, a, x) => dv.setUint32(a, x, true),
  'f64.store': (dv, a, x) => dv.setBigUint64(a, x, true),
  'i32.store8': (dv, a, x) => dv.setInt8(a, x),
  'i32.store16': (dv, a, x) => dv.setInt16(a, x, true),
  'i64.store8': (dv, a, x) => dv.setInt8(a, Number(BigInt.asIntN(8, x))),
  'i64.store16': (dv, a, x) => dv.setInt16(a, Number(BigInt.asIntN(16, x)), true),
  'i64.store32': (dv, a, x) => dv.setInt32(a, Number(BigInt.asIntN(32, x)), true),
};
const memarg = (v: AnyValue) => `${v.attrs.offset ? ` offset=${v.attrs.offset}` : ''}${v.attrs.align !== undefined ? ` align=${2 ** v.attrs.align}` : ''}`;
/** a scalar access as text: its memarg and its facts */
const accessText = (v: AnyValue) => `${memarg(v)}${v.attrs.volatile ? ' volatile' : ''}${v.attrs.nontrap ? ' nontrap' : ''}`;

type MemArg = { offset: 'int'; align: 'int' };
/** linear memory: loads, stores, size, grow, and the bulk memory instructions; an address is an i32 or a ptr */
const memory = tk
  .fragment('mid-memory')
  .define<
    Ops<(typeof LOADS)[number], 1, MemArg & { volatile: 'bool?'; nontrap: 'bool?' }> &
      Ops<(typeof STORES)[number], 2, MemArg & { volatile: 'bool?' }> & {
        'memory.size': { args: 0; attrs: {} };
        'memory.grow': { args: 1; attrs: {} };
        'memory.fill': { args: 3; attrs: {} };
        'memory.copy': { args: 3; attrs: {} };
        'memory.init': { args: 3; attrs: { data: 'int' } };
        'data.drop': { args: 0; attrs: { data: 'int' } };
      }
  >(ir => {
    for (const name of LOADS) {
      const n = accessBytes(name),
        load = LOAD[name];
      ir.op(name, {
        args: 1,
        attrs: { offset: 'int', align: 'int', volatile: 'bool?', nontrap: 'bool?' },
        effect: 'read',
        type: typeOf(name),
        eval: ([p], { offset, nontrap }, ctx: MidRuntime) => {
          if (!nontrap) return load(ctx.mem0().dv, accessEa(ctx, p, offset, n));
          try {
            return load(ctx.mem0().dv, ea(ctx, p, offset, n));
          } catch (e) {
            return nontrapViolated(name, e);
          }
        },
        format: (v: AnyValue) => `${name} ${v.args[0].ref}${accessText(v)}`,
      });
    }
    for (const name of STORES) {
      const n = accessBytes(name),
        store = STORE[name];
      ir.op(name, {
        args: 2,
        attrs: { offset: 'int', align: 'int', volatile: 'bool?' },
        effect: 'write',
        result: false,
        eval: ([p, x], { offset }, ctx: MidRuntime) => store(ctx.mem0().dv, accessEa(ctx, p, offset, n), x),
        format: (v: AnyValue) => `${name} ${v.args[0].ref}, ${v.args[1].ref}${accessText(v)}`,
      });
    }
    ir.op('memory.size', { effect: 'read', type: 'i32', eval: (_, __, ctx: MidRuntime) => ctx.mem0().pages });
    ir.op('memory.grow', { args: 1, effect: 'write', type: 'i32', eval: ([n], _, ctx: MidRuntime) => ctx.mem0().grow(n >>> 0) });
    ir.op('memory.fill', {
      args: 3,
      effect: 'write',
      result: false,
      eval: ([d, x, n], _, ctx: MidRuntime) => ctx.mem0().fill(d >>> 0, x, n >>> 0),
    });
    ir.op('memory.copy', {
      args: 3,
      effect: 'write',
      result: false,
      eval: ([d, s, n], _, ctx: MidRuntime) => ctx.mem0().copyWithin(d >>> 0, s >>> 0, n >>> 0),
    });
    ir.op('memory.init', {
      args: 3,
      attrs: { data: 'int' },
      effect: 'write',
      result: false,
      eval: ([d, s, n], { data }, ctx: MidRuntime) => ctx.memoryInit(data, d >>> 0, s >>> 0, n >>> 0),
    });
    ir.op('data.drop', { attrs: { data: 'int' }, effect: 'write', result: false, eval: (_, { data }, ctx: MidRuntime) => ctx.dataDrop(data) });
  });

/** the access width in bytes of a load or store of mid (scalar or SIMD); undefined for any other value */
export function accessWidth(v: AnyValue): number | undefined {
  if (ACCESS_KINDS.has(v.kind)) return accessBytes(v.kind);
  if (V128_ACCESS_KINDS.has(v.kind)) return SIMD.get(simdName(v.kind, v.attrs))!.bytes;
  return undefined;
}
const ACCESS_KINDS: ReadonlySet<string> = new Set<string>([...LOADS, ...STORES]);
/** the SIMD loads and stores: their address is the first operand, with `offset` and `align` as for scalar accesses */
export const V128_ACCESS_KINDS: ReadonlySet<string> = new Set([
  'v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero', 'v128.load_lane', 'v128.store', 'v128.store_lane',
]);

type Sh = { shape: 'str' };
type Fam = { shape: 'str'; operation: 'str' };
type LaneAttr = { lane: 'int' };
/** the evaluation of a lane-wise family: its table's function for `${shape}.${operation}` */
function family<F>(kind: string, table: Record<string, F>): (attrs: { shape: string; operation: string }) => F {
  return ({ shape, operation }) => {
    const f = table[`${shape}.${operation}`];
    if (!f) throw new Error(`${kind}: no instruction ${shape}.${operation}`);
    return f;
  };
}
const unop = family('v128.unop', S.SIMD_UNARY),
  binop = family('v128.binop', S.SIMD_BINARY),
  compare = family('v128.compare', S.SIMD_COMPARE),
  shift = family('v128.shift', S.SIMD_SHIFT),
  test = family('v128.test', S.SIMD_TEST);
/** a SIMD value as Wasm writes it: its name, its operands, its immediates */
const simdFormat = (v: AnyValue): string => {
  const a = v.attrs;
  const imm = [
    V128_ACCESS_KINDS.has(v.kind) ? memarg(v).trim() : '',
    a.lane !== undefined ? String(a.lane) : '',
    a.lanes ? (a.lanes as number[]).join(' ') : '',
    v.kind === 'v128.const' ? S.formatV128(a.value) : '',
  ].filter(x => x);
  return `${simdName(v.kind, a)} ${[...v.args.map((x: AnyValue) => x.ref), ...imm].join(', ')}`.trimEnd();
};

/** 128-bit SIMD: v128 values, frozen arrays of 16 bytes (simd.ts); loads and stores check bounds as scalar ones do */
const simd = tk
  .fragment('mid-simd')
  .define<{
    'v128.const': { args: 0; attrs: { value: 'any' } };
    'v128.load': { args: 1; attrs: MemArg };
    'v128.load_extend': { args: 1; attrs: MemArg & Sh & { signed: 'bool' } };
    'v128.load_splat': { args: 1; attrs: MemArg & Sh };
    'v128.load_zero': { args: 1; attrs: MemArg & Sh };
    'v128.load_lane': { args: 2; attrs: MemArg & Sh & LaneAttr };
    'v128.store': { args: 2; attrs: MemArg };
    'v128.store_lane': { args: 2; attrs: MemArg & Sh & LaneAttr };
    'v128.splat': { args: 1; attrs: Sh };
    'v128.extract_lane': { args: 1; attrs: Sh & LaneAttr & { signed: 'bool?' } };
    'v128.replace_lane': { args: 2; attrs: Sh & LaneAttr };
    'v128.shuffle': { args: 2; attrs: { lanes: 'any' } };
    'v128.bitselect': { args: 3; attrs: {} };
    'v128.unop': { args: 1; attrs: Fam };
    'v128.binop': { args: 2; attrs: Fam };
    'v128.compare': { args: 2; attrs: Fam };
    'v128.shift': { args: 2; attrs: Fam };
    'v128.test': { args: 1; attrs: Fam };
  }>(ir => {
    const mem = { offset: 'int', align: 'int' } as const;
    const u8 = (ctx: MidRuntime) => ctx.mem0().u8;
    const width = (shape: string) => S.laneBytes(shape as Shape);
    const sh = (shape: string) => shape as Shape;
    const f = simdFormat;
    ir.op('v128.const', { attrs: { value: 'any' }, type: 'v128', eval: (_, { value }) => value, format: f });
    ir.op('v128.load', {
      args: 1,
      attrs: mem,
      effect: 'read',
      type: 'v128',
      eval: ([p], { offset }, ctx: MidRuntime) => S.load(u8(ctx), accessEa(ctx, p, offset, 16)),
      format: f,
    });
    ir.op('v128.load_extend', {
      args: 1,
      attrs: { ...mem, shape: 'str', signed: 'bool' },
      effect: 'read',
      type: 'v128',
      eval: ([p], { offset, shape, signed }, ctx: MidRuntime) => S.loadExtend(u8(ctx), accessEa(ctx, p, offset, 8), shape as 'i16x8' | 'i32x4' | 'i64x2', signed),
      format: f,
    });
    ir.op('v128.load_splat', {
      args: 1,
      attrs: { ...mem, shape: 'str' },
      effect: 'read',
      type: 'v128',
      eval: ([p], { offset, shape }, ctx: MidRuntime) => S.loadSplat(u8(ctx), accessEa(ctx, p, offset, width(shape)), sh(shape)),
      format: f,
    });
    ir.op('v128.load_zero', {
      args: 1,
      attrs: { ...mem, shape: 'str' },
      effect: 'read',
      type: 'v128',
      eval: ([p], { offset, shape }, ctx: MidRuntime) => S.loadZero(u8(ctx), accessEa(ctx, p, offset, width(shape)), sh(shape)),
      format: f,
    });
    ir.op('v128.load_lane', {
      args: 2,
      attrs: { ...mem, shape: 'str', lane: 'int' },
      effect: 'read',
      type: 'v128',
      eval: ([p, v], { offset, shape, lane }, ctx: MidRuntime) =>
        S.loadLane(u8(ctx), accessEa(ctx, p, offset, width(shape)), v, sh(shape), lane),
      format: f,
    });
    ir.op('v128.store', {
      args: 2,
      attrs: mem,
      effect: 'write',
      result: false,
      eval: ([p, v], { offset }, ctx: MidRuntime) => S.store(u8(ctx), accessEa(ctx, p, offset, 16), v),
      format: f,
    });
    ir.op('v128.store_lane', {
      args: 2,
      attrs: { ...mem, shape: 'str', lane: 'int' },
      effect: 'write',
      result: false,
      eval: ([p, v], { offset, shape, lane }, ctx: MidRuntime) => S.storeLane(u8(ctx), accessEa(ctx, p, offset, width(shape)), v, sh(shape), lane),
      format: f,
    });
    ir.op('v128.splat', { args: 1, attrs: { shape: 'str' }, type: 'v128', eval: ([x], { shape }) => S.splat(sh(shape), x), format: f });
    ir.op('v128.extract_lane', {
      args: 1,
      attrs: { shape: 'str', lane: 'int', signed: 'bool?' },
      type: (v: AnyValue) => S.LANE_TYPE[v.attrs.shape as Shape],
      eval: ([v], { shape, lane, signed }) => S.extractLane(v, sh(shape), lane, signed ?? true),
      format: f,
    });
    ir.op('v128.replace_lane', {
      args: 2,
      attrs: { shape: 'str', lane: 'int' },
      type: 'v128',
      eval: ([v, x], { shape, lane }) => S.replaceLane(v, sh(shape), lane, x),
      format: f,
    });
    ir.op('v128.shuffle', { args: 2, attrs: { lanes: 'any' }, type: 'v128', eval: ([a, b], { lanes }) => S.shuffle(a, b, lanes), format: f });
    ir.op('v128.bitselect', { args: 3, type: 'v128', eval: ([a, b, c]) => S.bitselect(a, b, c), format: f });
    const fam = { shape: 'str', operation: 'str' } as const;
    ir.op('v128.unop', { args: 1, attrs: fam, type: 'v128', eval: ([a], at) => unop(at)(a), format: f });
    ir.op('v128.binop', { args: 2, attrs: fam, type: 'v128', eval: ([a, b], at) => binop(at)(a, b), format: f });
    ir.op('v128.compare', { args: 2, attrs: fam, type: 'v128', eval: ([a, b], at) => compare(at)(a, b), format: f });
    ir.op('v128.shift', { args: 2, attrs: fam, type: 'v128', eval: ([a, n], at) => shift(at)(a, n), format: f });
    ir.op('v128.test', { args: 1, attrs: fam, type: 'i32', eval: ([a], at) => test(at)(a), format: f });
  });

/** tables and references */
const tables = tk
  .fragment('mid-tables')
  .define<{
    'table.get': { args: 1; attrs: { table: 'int'; ty: 'str' } };
    'table.set': { args: 2; attrs: { table: 'int' } };
    'table.size': { args: 0; attrs: { table: 'int' } };
    'table.grow': { args: 2; attrs: { table: 'int' } };
    'table.fill': { args: 3; attrs: { table: 'int' } };
    'table.copy': { args: 3; attrs: { dst: 'int'; src: 'int' } };
    'table.init': { args: 3; attrs: { table: 'int'; elem: 'int' } };
    'elem.drop': { args: 0; attrs: { elem: 'int' } };
    'ref.null': { args: 0; attrs: { ty: 'str' } };
    'ref.is_null': { args: 1; attrs: {} };
    'ref.func': { args: 0; attrs: { func: 'int' } };
  }>(ir => {
    ir.op('table.get', {
      args: 1,
      attrs: { table: 'int', ty: 'str' },
      effect: 'read',
      type: (v: AnyValue) => v.attrs.ty,
      eval: ([i], { table }, ctx: MidRuntime) => ctx.tables[table].get(i >>> 0),
    });
    ir.op('table.set', {
      args: 2,
      attrs: { table: 'int' },
      effect: 'write',
      result: false,
      eval: ([i, r], { table }, ctx: MidRuntime) => ctx.tables[table].set(i >>> 0, r),
    });
    ir.op('table.size', { attrs: { table: 'int' }, effect: 'read', type: 'i32', eval: (_, { table }, ctx: MidRuntime) => ctx.tables[table].size });
    ir.op('table.grow', {
      args: 2,
      attrs: { table: 'int' },
      effect: 'write',
      type: 'i32',
      eval: ([r, n], { table }, ctx: MidRuntime) => ctx.tables[table].grow(n >>> 0, r),
    });
    ir.op('table.fill', {
      args: 3,
      attrs: { table: 'int' },
      effect: 'write',
      result: false,
      eval: ([i, r, n], { table }, ctx: MidRuntime) => ctx.tables[table].fill(i >>> 0, r, n >>> 0),
    });
    ir.op('table.copy', {
      args: 3,
      attrs: { dst: 'int', src: 'int' },
      effect: 'write',
      result: false,
      eval: ([d, s, n], { dst, src }, ctx: MidRuntime) => ctx.tableCopy(dst, src, d >>> 0, s >>> 0, n >>> 0),
    });
    ir.op('table.init', {
      args: 3,
      attrs: { table: 'int', elem: 'int' },
      effect: 'write',
      result: false,
      eval: ([d, s, n], { table, elem }, ctx: MidRuntime) => ctx.tableInit(table, elem, d >>> 0, s >>> 0, n >>> 0),
    });
    ir.op('elem.drop', { attrs: { elem: 'int' }, effect: 'write', result: false, eval: (_, { elem }, ctx: MidRuntime) => ctx.elemDrop(elem) });
    ir.op('ref.null', { attrs: { ty: 'str' }, type: (v: AnyValue) => v.attrs.ty, eval: () => null });
    ir.op('ref.is_null', { args: 1, type: 'i32', eval: ([r]) => (r === null ? 1 : 0) });
    ir.op('ref.func', { attrs: { func: 'int' }, type: 'funcref', eval: (_, { func }, ctx: MidRuntime) => ctx.funcs[func] });
  });

/**
 * Pointers, the addresses of static objects and functions, and frames: what a front end knows and Wasm cannot say
 * (design §4.2, §4.3, §4.5). At run time a ptr is the number an i32 is.
 *
 *   ptr.add(p, off) {inbounds?, nuw?}  p + off (off an i32); `inbounds`: the result is in p's object or one past its
 *                                      end; `nuw`: the unsigned sum of p and off does not wrap
 *   ptr.fromint(x), ptr.toint(p)       conversions, the identity at run time
 *   global.addr {sym, addr, size}      the address of the static object `sym`, of `size` bytes, that the front end's
 *                                      data layout put at `addr` (`sym` is its identity, for alias analysis)
 *   func.addr {func, index}            a pointer to function `func`: its index in the table of indirect calls
 *   frame.enter                        the function's frame on the shadow stack: a handle `stack.slot` and
 *                                      `frame.leave` take
 *   stack.slot(fp) {size, align}       an addressable local of frame fp: `size` bytes aligned to `align`
 *   frame.leave(fp)                    give the frame back (before each return)
 *
 * In the interpreter a frame is a run of `alloca`s: `frame.enter` notes the stack pointer (`MidRuntime.stackPointer`),
 * each `stack.slot` takes its bytes below it, and `frame.leave` restores it. `legalizeMid` (legalize.ts) lays a frame
 * out once instead, from the slots that remain, as `__stack_pointer` arithmetic.
 */
const pointers = tk
  .fragment('mid-ptr')
  .define<{
    'ptr.add': { args: 2; attrs: { inbounds: 'bool?'; nuw: 'bool?' } };
    'ptr.fromint': { args: 1; attrs: {} };
    'ptr.toint': { args: 1; attrs: {} };
    'global.addr': { args: 0; attrs: { sym: 'str'; addr: 'i32'; size: 'int' } };
    'func.addr': { args: 0; attrs: { func: 'int'; index: 'int' } };
    'frame.enter': { args: 0; attrs: {} };
    'stack.slot': { args: 1; attrs: { size: 'int'; align: 'int' } };
    'frame.leave': { args: 1; attrs: {} };
  }>(ir => {
    const facts = (v: AnyValue) => `${v.attrs.inbounds ? ' inbounds' : ''}${v.attrs.nuw ? ' nuw' : ''}`;
    ir.op('ptr.add', {
      args: 2,
      attrs: { inbounds: 'bool?', nuw: 'bool?' },
      type: 'ptr',
      eval: ([p, off], { inbounds, nuw }, ctx: MidRuntime) => ptrAdd(ctx, p, off, inbounds, nuw),
      format: (v: AnyValue) => `ptr.add ${v.args[0].ref}, ${v.args[1].ref}${facts(v)}`,
    });
    ir.op('ptr.fromint', { args: 1, type: 'ptr', eval: ([x]) => x });
    ir.op('ptr.toint', { args: 1, type: 'i32', eval: ([p]) => p });
    ir.op('global.addr', {
      attrs: { sym: 'str', addr: 'i32', size: 'int' },
      type: 'ptr',
      eval: (_, { addr, size }, ctx: MidRuntime) => staticObject(ctx, addr, size),
      format: (v: AnyValue) => `global.addr ${v.attrs.sym} @${v.attrs.addr >>> 0}, size=${v.attrs.size}`,
    });
    ir.op('func.addr', {
      attrs: { func: 'int', index: 'int' },
      type: 'ptr',
      eval: (_, { index }) => index | 0,
      format: (v: AnyValue) => `func.addr ${funcName(v, v.attrs.func)}, index=${v.attrs.index}`,
    });
    ir.op('frame.enter', { effect: 'write', type: 'ptr', eval: (_, __, ctx: MidRuntime) => stackPointer(ctx).value });
    ir.op('stack.slot', {
      args: 1,
      attrs: { size: 'int', align: 'int' },
      effect: 'write',
      type: 'ptr',
      eval: (_, { size, align }, ctx: MidRuntime) => stackObject(ctx, size, align),
    });
    ir.op('frame.leave', {
      args: 1,
      effect: 'write',
      result: false,
      eval: ([fp], _, ctx: MidRuntime) => {
        stackPointer(ctx).value = fp;
      },
    });
  });

/**
 * the ops only mid has: the translator never makes them, and `legalizeMid` (legalize.ts) removes them (the overflow
 * predicates: unless a backend asks to keep those used only as branch conditions; the high multiplies: unless a
 * backend selects them)
 */
export const MID_ONLY_OPS: ReadonlySet<string> = new Set([
  'ptr.add', 'ptr.fromint', 'ptr.toint', 'global.addr', 'func.addr', 'frame.enter', 'stack.slot', 'frame.leave',
  'spec.key', 'spec.const', 'spec.private', 'refine',
  ...OVERFLOW_OPS,
  ...MULH_OPS,
]);

/** a call's results: one value, or an array that `proj` takes apart */
const callResult = (r: unknown[]) => (r.length === 1 ? r[0] : r);
const resultType = (v: AnyValue): IrType => {
  const ty: string = v.attrs.ty;
  return ty === '' ? undefined : ty.includes(',') ? 'tuple' : (ty as MidType);
};

/** mid: the IR, its ops, and their evals */
const defineMid = () => tk
  .ir('mid')
  .use(tk.frag.edges, typeMember, numeric, memory, tables, simd, pointers)
  .op('i32.const', { attrs: { value: 'i32' }, type: 'i32', eval: (_, { value }) => value })
  .op('i64.const', { attrs: { value: 'any' }, type: 'i64', eval: (_, { value }) => value })
  .op('f32.const', {
    attrs: { bits: 'i32' },
    type: 'f32',
    eval: (_, { bits }) => bits,
    format: (v: AnyValue) => `f32.const ${formatF32(v.attrs.bits)}`,
  })
  .op('f64.const', {
    attrs: { bits: 'any' },
    type: 'f64',
    eval: (_, { bits }) => bits,
    format: (v: AnyValue) => `f64.const ${formatF64(v.attrs.bits)}`,
  })
  // select(a, b, c): a if c is not zero, else b (Wasm's operand order); POISON only from what it selects
  .op('select', {
    args: 3,
    type: (v: AnyValue) => v.args[0].type,
    eval: ([a, b, c]) => (c === POISON ? POISON : c !== 0 ? a : b),
  })
  // i32.add_overflow(x, y), i32.sub_overflow, i32.mul_overflow: 1 when the exact sum, difference or product of the
  // two i32s is outside int32, else 0. The wrapped result is the plain op beside it (i32.add, …): a front end with
  // checked arithmetic makes both (apps/js's tjs lowering), and every pass treats each as an ordinary pure op.
  // `legalizeMid` expands them into the sign test (mul: the i64 product); a backend that selects them as an
  // arithmetic instruction and a branch on its overflow flag keeps those used only as branch conditions
  // (`legalizeMidWith({ overflow: 'branches' })`: x86-64's add/sub/imul and jo).
  .op('i32.add_overflow', { args: 2, type: 'i32', eval: ([x, y]) => +(x + y !== ((x + y) | 0)) })
  .op('i32.sub_overflow', { args: 2, type: 'i32', eval: ([x, y]) => +(x - y !== ((x - y) | 0)) })
  // the exact product is below 2^62 in magnitude: a double holds it exactly up to 2^53, and anything larger overflows
  .op('i32.mul_overflow', { args: 2, type: 'i32', eval: ([x, y]) => (Number.isSafeInteger(x * y) && x * y === (x * y | 0) ? 0 : 1) })
  // i64.mulh_u(x, y), i64.mulh_s: the high 64 bits of the 128-bit product of x and y, read as unsigned or as signed
  // (CTK-JS-017 design-doc/01 §5.2): what a division by a constant multiplies by (opt/simplify.ts). The Wasm subset has
  // no high multiply: `legalizeMid` expands them into four 32 × 32 products, and a backend with one keeps them
  // (`legalizeMidWith({ mulh: 'keep' })`: x86-64's one-operand mul and imul, AArch64's umulh and smulh).
  .op('i64.mulh_u', { args: 2, type: 'i64', eval: ([x, y]) => BigInt.asIntN(64, (BigInt.asUintN(64, x) * BigInt.asUintN(64, y)) >> 64n) })
  .op('i64.mulh_s', { args: 2, type: 'i64', eval: ([x, y]) => BigInt.asIntN(64, (BigInt(x) * BigInt(y)) >> 64n) })
  .op('global.get', {
    attrs: { global: 'int', ty: 'str' },
    effect: 'read',
    type: (v: AnyValue) => v.attrs.ty,
    eval: (_, { global }, ctx: MidRuntime) => ctx.globals[global].value,
  })
  .op('global.set', {
    args: 1,
    attrs: { global: 'int' },
    effect: 'write',
    result: false,
    eval: ([x], { global }, ctx: MidRuntime) => {
      const g = ctx.globals[global];
      if (g === ctx.stackPointer) stackPointerMoved(ctx, g.value, x);
      g.value = x;
    },
  })
  .op('exn.new', {
    args: '*',
    attrs: { tag: 'int' },
    effect: 'call',
    type: 'exnref',
    eval: (args, { tag }, ctx: MidRuntime) => new WasmException(ctx.exceptions!.tags[tag], args),
  })
  .op('exn.pending', {
    effect: 'read',
    type: 'exnref',
    eval: (_, __, ctx: MidRuntime) => ctx.exceptions!.pending,
  })
  .op('exn.raise', {
    args: 1,
    effect: 'call',
    result: false,
    eval: ([exn], _, ctx: MidRuntime) => {
      if (exn === null) trap('null exception reference');
      ctx.exceptions!.pending = exn;
    },
  })
  .op('exn.clear', {
    attrs: { retain: 'bool' },
    effect: 'call',
    result: false,
    eval: (_, __, ctx: MidRuntime) => { ctx.exceptions!.pending = null; },
  })
  .op('exn.match', {
    args: 1,
    attrs: { tag: 'int' },
    effect: 'read',
    type: 'i32',
    eval: ([exn], { tag }, ctx: MidRuntime) => Number(exn.tag === ctx.exceptions!.tags[tag]),
  })
  .op('exn.payload', {
    args: 1,
    attrs: { index: 'int', ty: 'str' },
    effect: 'read',
    type: (v: AnyValue) => v.attrs.ty,
    eval: ([exn], { index }) => exn.payload[index],
  })
  .op('exn.propagate', {
    effect: 'call',
    result: false,
    eval: (_, __, ctx: MidRuntime) => {
      const exn = ctx.exceptions!.pending;
      ctx.exceptions!.pending = null;
      throw exn;
    },
  })
  // call: `ty` lists the result types, comma separated ('' for none); several results make a tuple for `proj`
  .op('call', {
    args: '*',
    attrs: { func: 'int', ty: 'str', eh: 'bool?' },
    effect: 'call',
    result: a => a.ty !== '',
    type: resultType,
    eval: (args, { func, eh }, ctx: MidRuntime) =>
      eh ? catchingCall(ctx, () => ctx.call(func, args)) : callResult(ctx.call(func, args)),
    format: (v: AnyValue) => `call ${funcName(v, v.attrs.func)}(${v.args.map((a: AnyValue) => a.ref).join(', ')})`,
  })
  // call_indirect(args…, i): the function at index i of the table, which must have type `sig`
  .op('call_indirect', {
    args: '*',
    attrs: { sig: 'int', table: 'int', ty: 'str', eh: 'bool?' },
    effect: 'call',
    result: a => a.ty !== '',
    type: resultType,
    eval: (args, { sig, table, eh }, ctx: MidRuntime) => {
      const index = args[args.length - 1];
      const params = args.slice(0, -1);
      return eh ? catchingCall(ctx, () => ctx.callIndirect(table, sig, index, params)) : callResult(ctx.callIndirect(table, sig, index, params));
    },
  })
  .op('tail.call', {
    args: '*',
    attrs: { func: 'int' },
    effect: 'call',
    result: false,
    eval: (args, { func }, ctx: MidRuntime) => ctx.tailCall!(func, args),
  })
  .op('tail.call_indirect', {
    args: '*',
    attrs: { sig: 'int', table: 'int' },
    effect: 'call',
    result: false,
    eval: (args, { sig, table }, ctx: MidRuntime) =>
      ctx.tailCallIndirect!(table, sig, args[args.length - 1], args.slice(0, -1)),
  })
  .op('proj', { args: 1, attrs: { index: 'int', ty: 'str' }, type: (v: AnyValue) => v.attrs.ty, eval: ([t], { index }) => t[index] })
  // mem.check(p): traps with "out of bounds memory access" unless the `bytes` bytes at the effective address
  // u32(p) + offset (computed in 64 bits, as an access computes it) are inside linear memory 0; else does nothing.
  // Translation never makes it: the bounds-check legalization (legalize.ts) puts one before each load and
  // store, for targets without a guard region. Its name, operand and attributes are a contract with the backends.
  .op('mem.check', {
    args: 1,
    attrs: { offset: 'int', bytes: 'int' },
    effect: 'trap',
    result: false,
    eval: ([p], { offset, bytes }, ctx: MidRuntime) => void ea(ctx, p, offset, bytes),
    format: (v: AnyValue) => `mem.check ${v.args[0].ref}, offset=${v.attrs.offset}, bytes=${v.attrs.bytes}`,
  })
  // mem.checks(p) {items: [[c, end], …]}: exactly the checks mem.check(i32.add(p, c)) with offset + bytes = end, one
  // after the other (the sum i32.add(p, c) wraps modulo 2^32, as Wasm's does); every c is below 2^31, every c + end
  // below 2^31. The check optimization (opt/checks.ts) makes it from checks of one base with constant offsets. A
  // backend tests u32(p) + max(c + end) <= memsize first, which implies every member (no sum can wrap then, as
  // memsize <= 2^32), and tests the members one by one only when that fails (out of line).
  .op('mem.checks', {
    args: 1,
    attrs: { items: 'any' },
    effect: 'trap',
    result: false,
    eval: ([p], { items }, ctx: MidRuntime) => {
      for (const [c, end] of items as [number, number][]) ea(ctx, (p + c) | 0, 0, end);
    },
    format: (v: AnyValue) => `mem.checks ${v.args[0].ref}, [${(v.attrs.items as number[][]).map(([c, e]) => `${c}+${e}`).join(' ')}]`,
  })
  // mem.inbounds(p) {end}: 1 if u32(p) + end <= memory 0's size (computed without wrapping), else 0. The test of a
  // versioned loop's preheader (opt/checks.ts): a loop whose checks it implies runs without them. end < 2^32.
  .op('mem.inbounds', {
    args: 1,
    attrs: { end: 'int' },
    effect: 'read',
    type: 'i32',
    eval: ([p], { end }, ctx: MidRuntime) => ((p >>> 0) + end <= ctx.mem0().size ? 1 : 0),
    format: (v: AnyValue) => `mem.inbounds ${v.args[0].ref}, end=${v.attrs.end}`,
  })
  // The specializer's markers (spec/specialize.ts; design CTK-045 §0.1): what an annotated interpreter declares to
  // `specializeMid`. spec.key(x): one specialized copy of the code that follows per value of x; spec.const(p, n): the
  // n bytes at p do not change from here on; spec.private(p, n): the n bytes at p are reached only through p. They
  // evaluate to nothing, and `specializeMid` removes them from every function; until then their effect keeps every
  // pass from removing or moving them.
  .op('spec.key', { args: 1, effect: 'write', result: false, eval: () => undefined })
  .op('spec.const', { args: 2, effect: 'write', result: false, eval: () => undefined })
  .op('spec.private', { args: 2, effect: 'write', result: false, eval: () => undefined })
  // refine(x): x, under a name of its own, so that facts true only where it stands can attach to it (values.ts,
  // VALUE_FACTS). The effect `trap` keeps it in place (licm moves no op with an effect) and lets gvn merge two refines
  // of one value (which only drops facts); simplify erases one nothing uses, legalizeMid replaces it by x.
  .op('refine', { args: 1, effect: 'trap', type: (v: AnyValue) => v.args[0].type, eval: ([x]) => x })
  .op('unreachable', {
    terminator: true,
    control: () => {
      throw trap('unreachable');
    },
  })
  // every result of a function, as an array (tk.frag.edges' ret returns the first only)
  .extend('ret', { control: (a: unknown[]) => ({ ret: a }) })
  .extend('param', { type: (v: AnyValue) => v.fn.meta.params[v.attrs.index] })
  .extend('arg', { type: (v: AnyValue) => ARG_TYPE.get(v) });

/** A complete, independent definition for front ends that add project-local ops. Lower them before
 * handing a module to consumers of ordinary Mid. Added ops supply their own poison handling. */
export function createMid() {
  const ir = defineMid();
  // Poison (facts.ts) for every op: an op without an effect propagates it, an op with one throws UBError on it, and so
  // does a terminator on its own operands (a branch condition, a switch value, a returned value). Edge arguments pass
  // through: they are block parameters' operands, phis.
  for (const op of ir.ops()) {
    const { name } = op;
    const spec = op.spec as { eval?: any; control?: any; effect?: unknown; terminator?: boolean };
    if (spec.terminator && spec.control) {
      const c = spec.control;
      ir.extend(name as any, {
        control: (own: unknown[], targets: unknown, ctx: unknown, v: unknown) => {
          for (let i = 0; i < own.length; i++) if (own[i] === POISON) ub(`${name}: operand ${i} is poison`);
          return c(own, targets, ctx, v);
        },
      });
    } else if (spec.eval && name !== 'select') ir.extend(name as any, { eval: spec.effect ? strict(name, spec.eval) : propagating(spec.eval) });
  }
  return ir;
}

export const Mid = createMid();
export type MidIR = typeof Mid;
export type MidValue = ValueOf<MidIR>;

/** what a module of the IR knows about its surroundings (`module.meta`): what the backends and printing read */
export interface ModuleMeta {
  /** the IR function name of each function index (imports have names too, but no IR function) */
  fnNames: string[];
  funcTypes: FuncType[];
  types: FuncType[];
  imports: number;
  globals: GlobalType[];
  tables: TableType[];
  /** tag signatures, in tag index order, for Wasm exception handling */
  tags?: FuncType[];
  /**
   * false: the module was translated for imports that cannot throw, with no test for a pending exception after a call
   * that only an import could make throw (apps/wasm's TranslateOptions); a native backend records it in the module's
   * descriptor, and the runtime then links only host functions to it. Absent: imports may throw.
   */
  importsThrow?: boolean;
  /** the global that is the shadow stack's pointer (`__stack_pointer`), which the frame ops use; a translated module
   * has none */
  stackPointer?: number;
}

function catchingCall(ctx: MidRuntime, call: () => unknown[]): unknown {
  try {
    return callResult(call());
  } catch (error) {
    if (!(error instanceof WasmException)) throw error;
    ctx.exceptions!.pending = error;
    return null;
  }
}

/** a function's name in the IR module, for printing a call */
function funcName(v: AnyValue, func: number): string {
  const names: string[] | undefined = v.fn.module?.meta.fnNames;
  return names?.[func] ?? `f${func}`;
}
