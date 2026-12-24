// rv32/ir.ts — `wasm-rv32`, the legalized IR: mid's ops (the same fragments and the same eval lambdas, copied
// from `Wasm`), plus the target ops that RV32 legalization introduces. Every op has an eval, so a legalized module
// runs on the toolkit's interpreter like the original, and the spec suite checks each pass.
//
// Where RISC-V and Wasm differ, a target op's eval has RISC-V's meaning (riscv.ts):
//   rv.mulh, rv.mulhu                      the high word of a signed / unsigned product
//   rv.div, rv.divu, rv.rem, rv.remu       no trap: x/0 = -1, x%0 = x, INT_MIN/-1 = INT_MIN, INT_MIN%-1 = 0
//   rv.fmin.s, rv.fmax.s                   a NaN operand gives the other operand
//   rv.fcvt.w.s, rv.fcvt.wu.s {rm}         f32 to integer under a static rounding mode, saturating; NaN → max
//   rv.fcvt.s.w, rv.fcvt.s.wu              integer to f32 (RNE)
//   rv.feq.s, rv.flt.s, rv.fle.s           comparisons, 0 for a NaN operand
//   rv.fsgnj.s, rv.fsgnjn.s, rv.fsgnjx.s   sign injection (copysign, neg, abs)
// Carry and borrow need no op of their own: i32.lt_u is sltu.
//
// Other target ops:
//   trap_if(c) {msg}                       trap with Wasm's message when c is not zero (division, conversions)
//   helper(args…) {sym, ty}                a call of a libgcc/libm routine (helpers.ts); `ty` lists the results
//   pair.load(p) {offset, align}           8 bytes as (lo, hi), a tuple; one bounds check for the whole width
//   pair.store(p, lo, hi) {offset, align}  8 bytes; one bounds check first, so a trapping store writes nothing
//   global.get_pair {global}               an i64 or f64 global as (lo, hi), a tuple
//   global.set_pair(lo, hi) {global}       its value from two words
//   f64.split(x), f64.join(lo, hi)         bridges between the i64 pass and the f64 pass (reinterpret); none remain
//   i64.split(x), i64.join(lo, hi)         bridges between the v128 pass and the i64 pass (i64x2 lanes); none remain
//   global.get_v128 {global}               a v128 global as its four words, a tuple
//   global.set_v128(w0, w1, w2, w3) {global}  its value from four words
//
// `call` and `call_indirect` keep their attributes but use the legalized convention: their arguments and results are
// the flattened legal values (an i64 or f64 argument is two i32 arguments, low word first), and `ty` lists the legal
// result types. Calls that leave the module convert at the boundary (boundary.ts). Their evals ask the runner that runs
// the legalized module (`ctx.ir`, a LegalRunner: apps/wasm's rv32/engine.ts on its interpreter), as mid's own calls ask
// the runtime (`MidRuntime.call`).

import { IR, tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, computedGoto, trap } from '@go-go-golems/ctk-mid';
import type { IrType, MidGlobal, MidRuntime, ValType, V128 } from '@go-go-golems/ctk-mid';
import { hi32, join, lo32, v128Words, wordsV128 } from './boundary.ts';
import { callHelper } from './helpers.ts';
import { div, divu, fcmp, fcvtSW, fcvtWS, fminmax, fsgnj, fsgnjn, fsgnjx, mulh, mulhu, rem, remu, RM } from './riscv.ts';
import type { RoundingMode } from './riscv.ts';

/**
 * What an instance of a legalized module has as its `ir`: the calls, which take and return legalized values (an i64 or
 * f64 as two words, a v128 as four). A function of the same instance runs directly; any other (an import, a host
 * function, a function of another instance) is called with Wasm values, converted at the boundary (boundary.ts).
 */
export interface LegalRunner {
  /** call function `func` of the module */
  call(ctx: LegalContext, func: number, args: unknown[]): unknown[];
  /** call the function at index i of table `table`, which must have the module's type `sig`; traps otherwise */
  callIndirect(ctx: LegalContext, table: number, sig: number, i: number, args: unknown[]): unknown[];
}

/** the context the legalized IR's evals run in: mid's, whose globals know their type (a pair joins by it), with the
 * legalized module's runner as its `ir` */
export interface LegalContext extends MidRuntime {
  readonly globals: readonly (MidGlobal & { readonly type: { readonly type: ValType } })[];
  readonly ir: unknown;
}

const runner = (ctx: LegalContext): LegalRunner => ctx.ir as LegalRunner;
const callResult = (r: unknown[]) => (r.length === 1 ? r[0] : r);
const resultType = (v: AnyValue): IrType => {
  const ty: string = v.attrs.ty;
  return ty === '' ? undefined : ty.includes(',') ? 'tuple' : (ty as IrType);
};
/** the effective address of an access of n bytes, or a trap (as mid's loads and stores compute it) */
function ea(ctx: LegalContext, p: number, offset: number, n: number): number {
  const a = (p >>> 0) + offset;
  if (a + n > ctx.mem0().size) trap('out of bounds memory access');
  return a;
}
const memarg = (v: AnyValue) =>
  `${v.attrs.offset ? ` offset=${v.attrs.offset}` : ''}${v.attrs.align !== undefined ? ` align=${2 ** v.attrs.align}` : ''}`;
const refs = (v: AnyValue) => v.args.map((a: AnyValue) => a.ref).join(', ');

const R = tk.ir('wasm-rv32') as IR<any>;
R.use(...Mid.fragments);
R.use(computedGoto);
// mid's own ops and its extensions of the fragments' ops (ret returns every operand, param and arg have types)
for (const op of Mid.ops()) {
  const { name } = op;
  if (name === 'call' || name === 'call_indirect' || name.startsWith('exn.') || name.startsWith('tail.')) continue;
  if (R.ops().has(name)) R.extend(name, { ...op.spec });
  else R.op(name, { ...op.spec } as any);
}

// ------------------------------------------------------------------ RV32IM
const i2 = (name: string, f: (a: number, b: number) => number) => R.op(name, { args: 2, type: 'i32', eval: ([a, b]) => f(a, b) });
i2('rv.mulh', mulh);
i2('rv.mulhu', mulhu);
i2('rv.div', div);
i2('rv.divu', divu);
i2('rv.rem', rem);
i2('rv.remu', remu);

// ------------------------------------------------------------------ RV32F
R.op('rv.fmin.s', { args: 2, type: 'f32', eval: ([a, b]) => fminmax(a, b, false) });
R.op('rv.fmax.s', { args: 2, type: 'f32', eval: ([a, b]) => fminmax(a, b, true) });
const checkRm = (rm: string): RoundingMode => {
  if (!(rm in RM)) throw new Error(`rounding mode ${rm} (modes: ${Object.keys(RM).join(', ')})`);
  return rm as RoundingMode;
};
R.op('rv.fcvt.w.s', {
  args: 1,
  attrs: { rm: 'str' },
  type: 'i32',
  eval: ([a], { rm }) => fcvtWS(a, checkRm(rm), false),
  format: (v: AnyValue) => `rv.fcvt.w.s ${refs(v)}, ${v.attrs.rm}`,
});
R.op('rv.fcvt.wu.s', {
  args: 1,
  attrs: { rm: 'str' },
  type: 'i32',
  eval: ([a], { rm }) => fcvtWS(a, checkRm(rm), true),
  format: (v: AnyValue) => `rv.fcvt.wu.s ${refs(v)}, ${v.attrs.rm}`,
});
R.op('rv.fcvt.s.w', { args: 1, type: 'f32', eval: ([a]) => fcvtSW(a, false) });
R.op('rv.fcvt.s.wu', { args: 1, type: 'f32', eval: ([a]) => fcvtSW(a, true) });
R.op('rv.feq.s', { args: 2, type: 'i32', eval: ([a, b]) => fcmp(a, b, 'eq') });
R.op('rv.flt.s', { args: 2, type: 'i32', eval: ([a, b]) => fcmp(a, b, 'lt') });
R.op('rv.fle.s', { args: 2, type: 'i32', eval: ([a, b]) => fcmp(a, b, 'le') });
R.op('rv.fsgnj.s', { args: 2, type: 'f32', eval: ([a, b]) => fsgnj(a, b) });
R.op('rv.fsgnjn.s', { args: 2, type: 'f32', eval: ([a, b]) => fsgnjn(a, b) });
R.op('rv.fsgnjx.s', { args: 2, type: 'f32', eval: ([a, b]) => fsgnjx(a, b) });

// ------------------------------------------------------------------ traps, helpers, pairs
R.op('trap_if', {
  args: 1,
  attrs: { msg: 'str' },
  effect: 'trap',
  result: false,
  eval: ([c], { msg }) => {
    if (c !== 0) trap(msg);
  },
  format: (v: AnyValue) => `trap_if ${refs(v)}, "${v.attrs.msg}"`,
});
R.op('helper', {
  args: '*',
  attrs: { sym: 'str', ty: 'str' },
  result: a => a.ty !== '',
  type: resultType,
  eval: (args, { sym, ty }) => callHelper(sym, ty, args),
  format: (v: AnyValue) => `helper ${v.attrs.sym}(${refs(v)})`,
});
R.op('pair.load', {
  args: 1,
  attrs: { offset: 'int', align: 'int' },
  effect: 'read',
  type: 'tuple',
  eval: ([p], { offset }, ctx: LegalContext) => {
    const a = ea(ctx, p, offset, 8),
      dv = ctx.mem0().dv;
    return [dv.getInt32(a, true), dv.getInt32(a + 4, true)];
  },
  format: (v: AnyValue) => `pair.load ${refs(v)}${memarg(v)}`,
});
R.op('pair.store', {
  args: 3,
  attrs: { offset: 'int', align: 'int' },
  effect: 'write',
  result: false,
  eval: ([p, lo, hi], { offset }, ctx: LegalContext) => {
    const a = ea(ctx, p, offset, 8),
      dv = ctx.mem0().dv;
    dv.setInt32(a, lo, true);
    dv.setInt32(a + 4, hi, true);
  },
  format: (v: AnyValue) => `pair.store ${refs(v)}${memarg(v)}`,
});
R.op('global.get_pair', {
  attrs: { global: 'int' },
  effect: 'read',
  type: 'tuple',
  eval: (_, { global }, ctx: LegalContext) => {
    const x = ctx.globals[global].value as bigint;
    return [lo32(x), hi32(x)];
  },
});
R.op('global.set_pair', {
  args: 2,
  attrs: { global: 'int' },
  effect: 'write',
  result: false,
  eval: ([lo, hi], { global }, ctx: LegalContext) => {
    const g = ctx.globals[global];
    g.value = join(g.type.type, lo, hi);
  },
});
R.op('f64.split', { args: 1, type: 'tuple', eval: ([x]) => [lo32(x), hi32(x)] });
R.op('f64.join', { args: 2, type: 'f64', eval: ([lo, hi]) => join('f64', lo, hi) });
R.op('i64.split', { args: 1, type: 'tuple', eval: ([x]) => [lo32(x), hi32(x)] });
R.op('i64.join', { args: 2, type: 'i64', eval: ([lo, hi]) => join('i64', lo, hi) });
R.op('global.get_v128', {
  attrs: { global: 'int' },
  effect: 'read',
  type: 'tuple',
  eval: (_, { global }, ctx: LegalContext) => v128Words(ctx.globals[global].value as V128),
});
R.op('global.set_v128', {
  args: 4,
  attrs: { global: 'int' },
  effect: 'write',
  result: false,
  eval: (ws, { global }, ctx: LegalContext) => {
    ctx.globals[global].value = wordsV128(ws as number[]);
  },
});

// ------------------------------------------------------------------ calls, with the legalized convention
R.op('call', {
  args: '*',
  attrs: { func: 'int', ty: 'str' },
  effect: 'call',
  result: a => a.ty !== '',
  type: resultType,
  eval: (args, { func }, ctx: LegalContext) => callResult(runner(ctx).call(ctx, func, args)),
  format: (v: AnyValue) => `call ${v.fn.module?.meta.fnNames?.[v.attrs.func] ?? `f${v.attrs.func}`}(${refs(v)})`,
});
// call_indirect(args…, i): the function at index i of the table, which must have the module's type `sig`
R.op('call_indirect', {
  args: '*',
  attrs: { sig: 'int', table: 'int', ty: 'str' },
  effect: 'call',
  result: a => a.ty !== '',
  type: resultType,
  eval: (args, { sig, table }, ctx: LegalContext) => callResult(runner(ctx).callIndirect(ctx, table, sig, args[args.length - 1] >>> 0, args.slice(0, -1))),
});
// tail calls (mid's, and by address: goto.ts); the interpreter of the legalized IR has none
const noTails = () => {
  throw new Error('the legalized IR runs no tail calls');
};
R.op('tail.call', { args: '*', attrs: { func: 'int' }, effect: 'call', result: false, eval: noTails });
for (const name of ['tail.call_indirect', 'tail.goto']) {
  const spec = { args: '*', attrs: { sig: 'int', table: 'int' }, effect: 'call', result: false, eval: noTails } as const;
  if (R.ops().has(name)) R.extend(name, spec as any);
  else R.op(name, spec as any);
}

/** The legalized IR. */
export const WasmRv32: IR<any> = R;
