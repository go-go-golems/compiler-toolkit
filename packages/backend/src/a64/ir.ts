// a64/ir.ts — the AArch64 machine IR: tk.frag.edges (blocks with parameters) and tk.frag.machine (tk.regs), one value
// per instruction or short fixed sequence, on virtual registers of two classes, g (x0-x30) and v (v0-v31: f32, f64
// and v128 values).
//
// Conventions the selection (select.ts), the allocator's target description (target.ts) and the emitter (emit.ts)
// share; most are x86-64's (x64/ir.ts), so the selection has the same shape:
//   - `w` is an operation's width in bits, 32 or 64. An i32 in a general register is always zero-extended to 64
//     bits (every W-form instruction writes the whole register so), which lets an access use the register as its
//     index: [x28, xIndex].
//   - Linear memory's base is x28, pinned. An access names its index (a register), a scale and a displacement; the
//     emitter uses the register-offset form when it can and computes the address in x16 otherwise. `ea` is an
//     address computed once for several accesses in a block (select.ts, shareAddresses), and an access whose index
//     is an `ea` has `base: 'ea'`: then the address is that register plus the displacement. A displacement that no
//     instruction can take is a register instead: `kbase` = x28 + disp, the access's last operand (`base: 'kb'`),
//     addressed as [kbase, index{, lsl #s}]; `eab` = kbase + index*scale is an `ea` on one. A `kbase` reads x28,
//     which a call may change (memory.grow): it is made beside its access, and moved only out of loops without
//     calls (select.ts, hoistInvariants).
//   - Flags never live across ops: a compare and what uses it are one op (cset, csel, b.cond).
//   - Fixed registers are values precolored in tk.regs, copied into fresh values at once, as on x86-64. AArch64 needs
//     them only at calls and at the entry: nothing here is two-address, so no op is tied.
//   - `cc` is an AArch64 condition: eq ne lt le gt ge lo ls hi hs (integers); for floats the Wasm relation (emit.ts).
//
// The ops have no eval: the native spec runner checks selection, allocation and emission together.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { CALLER_SAVED } from './abi.ts';
import { simdInfo } from './simd.ts';
import type { SimdAttrs } from './simd.ts';

/** load kinds: the result class, the instruction (ldr form), the access size in bytes and the register width */
export const LOAD_KINDS: Record<string, { cls: 'g' | 'v'; asm: string; size: number; w: number }> = {
  i32: { cls: 'g', asm: 'ldr', size: 4, w: 32 },
  i64: { cls: 'g', asm: 'ldr', size: 8, w: 64 },
  f32: { cls: 'v', asm: 'ldr', size: 4, w: 32 },
  f64: { cls: 'v', asm: 'ldr', size: 8, w: 64 },
  s8_32: { cls: 'g', asm: 'ldrsb', size: 1, w: 32 },
  u8_32: { cls: 'g', asm: 'ldrb', size: 1, w: 32 },
  s16_32: { cls: 'g', asm: 'ldrsh', size: 2, w: 32 },
  u16_32: { cls: 'g', asm: 'ldrh', size: 2, w: 32 },
  s8_64: { cls: 'g', asm: 'ldrsb', size: 1, w: 64 },
  u8_64: { cls: 'g', asm: 'ldrb', size: 1, w: 32 },
  s16_64: { cls: 'g', asm: 'ldrsh', size: 2, w: 64 },
  u16_64: { cls: 'g', asm: 'ldrh', size: 2, w: 32 },
  s32_64: { cls: 'g', asm: 'ldrsw', size: 4, w: 64 },
  u32_64: { cls: 'g', asm: 'ldr', size: 4, w: 32 },
  // a v128 global (gget/gset; always through its pointer, see ../abi.ts)
  v128: { cls: 'v', asm: 'ldr', size: 16, w: 128 },
};
/** store kinds: the instruction, the access size in bytes, the register width and class */
export const STORE_KINDS: Record<string, { asm: string; size: number; w: number; cls: 'g' | 'v' }> = {
  '8': { asm: 'strb', size: 1, w: 32, cls: 'g' },
  '16': { asm: 'strh', size: 2, w: 32, cls: 'g' },
  '32': { asm: 'str', size: 4, w: 32, cls: 'g' },
  '64': { asm: 'str', size: 8, w: 64, cls: 'g' },
  f32: { asm: 'str', size: 4, w: 32, cls: 'v' },
  f64: { asm: 'str', size: 8, w: 64, cls: 'v' },
};

/** conversions (op `cvt`): the result class */
export const CVT_CLASS: Record<string, 'g' | 'v'> = {};
for (const n of [
  'i32.trunc_f32_s', 'i32.trunc_f32_u', 'i32.trunc_f64_s', 'i32.trunc_f64_u',
  'i64.trunc_f32_s', 'i64.trunc_f32_u', 'i64.trunc_f64_s', 'i64.trunc_f64_u',
  'i32.trunc_sat_f32_s', 'i32.trunc_sat_f32_u', 'i32.trunc_sat_f64_s', 'i32.trunc_sat_f64_u',
  'i64.trunc_sat_f32_s', 'i64.trunc_sat_f32_u', 'i64.trunc_sat_f64_s', 'i64.trunc_sat_f64_u',
  'i32.reinterpret_f32', 'i64.reinterpret_f64',
])
  CVT_CLASS[n] = 'g';
for (const n of [
  'f32.convert_i32_s', 'f32.convert_i32_u', 'f32.convert_i64_s', 'f32.convert_i64_u', 'f32.demote_f64',
  'f64.convert_i32_s', 'f64.convert_i32_u', 'f64.convert_i64_s', 'f64.convert_i64_u', 'f64.promote_f32',
  'f32.reinterpret_i32', 'f64.reinterpret_i64',
])
  CVT_CLASS[n] = 'v';

type Cls = 'g' | 'v' | null | ((v: AnyValue) => 'g' | 'v' | null);
export interface OpDesc {
  args: number | '*';
  attrs?: Record<string, string>;
  cls: Cls;
  tied?: number | ((a: any) => number | undefined);
  clobbers?: readonly string[] | ((a: any) => readonly string[]);
  early?: boolean | ((a: any) => boolean);
  copy?: boolean;
  commutative?: (a: any) => boolean;
  terminator?: boolean;
  effect?: boolean;
  /** a call: clobbers the caller-saved registers (target.ts widens the set in functions with v128 values) */
  call?: boolean;
}

const callRes = (v: AnyValue): 'g' | 'v' | null => (v.attrs.res === 'g' || v.attrs.res === 'v' ? v.attrs.res : null);
/**
 * an address: [x28 + index*scale + disp] (base 'mem'), [index + disp] when the index is an `ea` (base 'ea'), or
 * [kbase + index*scale + disp] with the `kbase` the access's last operand (base 'kb')
 */
const ADDR = { disp: 'int', scale: 'int', base: 'str' };

/** the ops: their operands, attributes, result class and register constraints */
export const OPS: Record<string, OpDesc> = {
  // moves and constants
  copy: { args: 1, cls: v => clsOf(v.args[0]), copy: true },
  inreg: { args: 0, attrs: { r: 'str', cls: 'str' }, cls: v => v.attrs.cls, effect: true }, // a register's value at the entry
  ldarg: { args: 0, attrs: { k: 'int', cls: 'str' }, cls: v => v.attrs.cls }, // incoming stack argument k
  imm: { args: 0, attrs: { w: 'int', value: 'any' }, cls: 'g' }, // value: a number (w 32) or a BigInt (w 64)
  fimm: { args: 0, attrs: { w: 'int', bits: 'any' }, cls: 'v' }, // bits: a u32 number or a u64 BigInt
  // integer arithmetic, three operands; `sh`/`amt`: the second operand shifted (lsl lsr asr), or extended (sxtw uxtw)
  alu: { args: 2, attrs: { w: 'int', o: 'str', sh: 'str?', amt: 'int?' }, cls: 'g' }, // add sub and orr eor bic orn eon mul umulh smulh (w 64)
  alui: { args: 1, attrs: { w: 'int', o: 'str', imm: 'any' }, cls: 'g' }, // add sub (12-bit, shifted) and orr eor (bitmask)
  madd: { args: 3, attrs: { w: 'int', o: 'str' }, cls: 'g' }, // [a, b, c]: c + a*b (madd) or c - a*b (msub)
  neg: { args: 1, attrs: { w: 'int' }, cls: 'g' }, // 0 - a
  shift: { args: 2, attrs: { w: 'int', o: 'str' }, cls: 'g' }, // lsl lsr asr ror rol: count modulo the width
  shifti: { args: 1, attrs: { w: 'int', o: 'str', imm: 'int' }, cls: 'g' },
  bfx: { args: 1, attrs: { w: 'int', o: 'str', lsb: 'int', width: 'int' }, cls: 'g' }, // ubfx sbfx ubfiz sbfiz
  un: { args: 1, attrs: { w: 'int', o: 'str' }, cls: 'g' }, // clz ctz popcnt
  ext: { args: 1, attrs: { o: 'str' }, cls: 'g' }, // s8_32 s16_32 s8_64 s16_64 s32_64 u32 (wrap)
  // division with wasm's traps (zero divisor; INT_MIN / -1 when signed); remainders through msub
  div: { args: 2, attrs: { w: 'int', signed: 'bool', rem: 'bool' }, cls: 'g', effect: true },
  // compares as values
  setcc: { args: 2, attrs: { w: 'int', cc: 'str' }, cls: 'g' },
  setcci: { args: 1, attrs: { w: 'int', cc: 'str', imm: 'int' }, cls: 'g' }, // imm: cmp's (or cmn's when negative)
  settst: { args: 1, attrs: { w: 'int', cc: 'str', imm: 'any' }, cls: 'g' }, // tst a, #bitmask
  fsetcc: { args: 2, attrs: { w: 'int', cc: 'str' }, cls: 'g' }, // cc: eq ne lt gt le ge
  // select: d = c ? a : b
  csel: { args: 3, attrs: { w: 'int' }, cls: 'g' }, // [a, b, c]
  cselc: { args: 4, attrs: { w: 'int', cw: 'int', cc: 'str' }, cls: 'g' }, // [a, b, x, y]: cmp x, y
  cselci: { args: 3, attrs: { w: 'int', cw: 'int', cc: 'str', imm: 'int' }, cls: 'g' }, // [a, b, x]: cmp x, imm
  fsel: { args: 3, attrs: { w: 'int' }, cls: 'v' }, // [a, b, c]; w 128: a v128
  // linear memory
  load: { args: '*', attrs: { ty: 'str', ...ADDR }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true }, // [index{, kbase}]
  store: { args: '*', attrs: { ty: 'str', ...ADDR }, cls: null, effect: true }, // [index, x{, kbase}]
  storez: { args: '*', attrs: { ty: 'str', ...ADDR }, cls: null, effect: true }, // [index{, kbase}] ← 0 (the zero register)
  ea: { args: 1, attrs: { scale: 'int' }, cls: 'g' }, // x28 + index*scale: an address several accesses share
  kbase: { args: 0, attrs: { disp: 'any' }, cls: 'g' }, // x28 + disp: a displacement no instruction takes, in a register
  eab: { args: 2, attrs: { scale: 'int' }, cls: 'g' }, // [kbase, index]: kbase + index*scale, an `ea` on a kbase
  memcheck: { args: 1, attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: null, effect: true }, // trap unless index*scale + disp + end <= memory size
  memchecks: { args: 1, attrs: { items: 'any', disp: 'int', scale: 'int' }, cls: null, effect: true }, // wasm mem.checks: [[c, end], …]
  inbounds: { args: 1, attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: 'g', effect: true }, // 1 if in bounds (wasm mem.inbounds)
  // instance data (the module's context, adrp-relative): globals and other fields
  gget: { args: 0, attrs: { off: 'int', ty: 'str', ind: 'bool' }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true },
  gset: { args: 1, attrs: { off: 'int', ty: 'str', ind: 'bool' }, cls: null, effect: true },
  exnload: { args: 1, attrs: { ty: 'str', disp: 'int', base: 'str' }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true },
  hoststore: { args: 2, attrs: { ty: 'str', disp: 'int', base: 'str' }, cls: null, effect: true },
  symaddr: { args: 0, attrs: { sym: 'str' }, cls: 'g' },
  ctxaddr: { args: 0, attrs: { off: 'int' }, cls: 'g' }, // the context's address + off
  // floating point
  fop: { args: 2, attrs: { w: 'int', o: 'str' }, cls: 'v' }, // add sub mul div min max copysign
  fun: { args: 1, attrs: { w: 'int', o: 'str' }, cls: 'v' }, // sqrt abs neg
  fround: { args: 1, attrs: { w: 'int', mode: 'str' }, cls: 'v' }, // frintn frintm frintp frintz
  cvt: { args: 1, attrs: { o: 'str' }, cls: v => CVT_CLASS[v.attrs.o], effect: true }, // the Wasm conversion op
  // calls; res: '' (none), 'g' or 'v' (one result, precolored x0 or v0), 'm' (results in memory)
  call: { args: '*', attrs: { sym: 'str', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true, call: true },
  calli: { args: '*', attrs: { k: 'int', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true, call: true }, // import k
  callr: { args: '*', attrs: { table: 'int', sig: 'int', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true, call: true }, // [index(x9), args…]
  rtcall: { args: '*', attrs: { func: 'str', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true, call: true }, // a runtime function (AAPCS64)
  outarg: { args: 1, attrs: { k: 'int' }, cls: null, effect: true }, // outgoing stack argument k
  resaddr: { args: 0, attrs: { n: 'int' }, cls: 'g' }, // the address of the area for a call's results in memory (n words)
  resload: { args: 0, attrs: { i: 'int', cls: 'str' }, cls: v => v.attrs.cls, effect: true }, // word i of that area
  retstore: { args: 2, attrs: { i: 'int' }, cls: null, effect: true }, // [p, v]: store result word i at p (multi-result return)
  // spill code
  spill: { args: 1, attrs: { slot: 'int' }, cls: null, effect: true },
  reload: { args: 0, attrs: { slot: 'int', cls: 'str' }, cls: v => v.attrs.cls, effect: true },
  // SIMD (a64/simd.ts): one op per Wasm SIMD instruction, `simd` its Wasm name; the table there gives each its result
  // class, its constraints and its code. Optional attributes: `lane`, `imm`, `lanes`, `bytes`.
  vop: {
    args: '*',
    attrs: { simd: 'str', lane: 'int?', imm: 'int?', lanes: 'any?', bytes: 'any?' },
    cls: v => simdInfo(v.attrs.simd, v.attrs as SimdAttrs).cls,
    tied: a => simdInfo(a.simd, a).tied,
    early: a => !!simdInfo(a.simd, a).early,
  },
  // v128 memory accesses: loads [index] (v128.load*_lane: [index, v], tied to v), stores [index, v]; then the kbase
  vload: {
    args: '*',
    attrs: { simd: 'str', ...ADDR, lane: 'int?' },
    cls: 'v',
    tied: a => (/_lane$/.test(a.simd) ? 1 : undefined),
    effect: true,
  },
  vstore: { args: '*', attrs: { simd: 'str', ...ADDR, lane: 'int?' }, cls: null, effect: true }, // [index, v{, kbase}]
  // v128 values where the scalar ops move 8 bytes: stack arguments and the results area, at 8-byte word k
  vldarg: { args: 0, attrs: { k: 'int' }, cls: 'v' },
  voutarg: { args: 1, attrs: { k: 'int' }, cls: null, effect: true },
  vresload: { args: 0, attrs: { i: 'int' }, cls: 'v', effect: true },
  vretstore: { args: 2, attrs: { i: 'int' }, cls: null, effect: true },
  // terminators (jump, switch, ret come from tk.frag.edges)
  brz: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // cbz (cc eq) / cbnz (cc ne) a
  brbit: { args: '*', attrs: { w: 'int', cc: 'str', bit: 'int' }, cls: null, terminator: true }, // tbz (eq) / tbnz (ne) a, #bit
  brc: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // cmp a, b; b.cc then
  brci: { args: '*', attrs: { w: 'int', cc: 'str', imm: 'int' }, cls: null, terminator: true }, // cmp a, #imm (cmn when negative)
  brtst: { args: '*', attrs: { w: 'int', cc: 'str', imm: 'any' }, cls: null, terminator: true }, // tst a, #bitmask; b.cc then
  brf: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // float compare a, b
  brinb: { args: '*', attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: null, terminator: true }, // in bounds: then
  tailjmp: { args: '*', attrs: { sym: 'str' }, cls: null, terminator: true },
  tailjmpr: { args: '*', attrs: { table: 'int', sig: 'int' }, cls: null, terminator: true },
  tailarg: { args: 1, attrs: { k: 'int', words: 'int' }, cls: null, effect: true },
  trapc: { args: 0, attrs: { code: 'int' }, cls: null, terminator: true }, // trap with a code
};

/** The AArch64 machine IR. */
const a64Ops = tk.fragment('a64-ops').define(ir => {
  for (const [name, d] of Object.entries(OPS)) {
    const spec: Record<string, unknown> = { args: d.args, a64: d };
    if (d.attrs) spec.attrs = d.attrs;
    if (d.effect || d.cls === null) spec.effect = 'a64';
    if (d.cls === null) spec.result = false;
    if (d.terminator) {
      spec.terminator = true;
      spec.control = () => {
        throw new Error(`a64 ops do not run`);
      };
    }
    ir.op(name, spec as any);
  }
});
export const A64 = tk
  .ir('a64')
  .use(tk.frag.edges, tk.frag.machine, a64Ops)
  // a block parameter stays even when unused: edges pass it an argument by position (dce must not erase it)
  .extend('arg', { effect: 'param' });

/** the class of block parameters (`arg` values), which the edges fragment's op has no attribute for */
export const ARG_CLASS = tk.attr('a64.arg-class', { follows: 'replace' });

/** the register class of a value of the a64 IR, or null */
export function clsOf(v: AnyValue): 'g' | 'v' | null {
  const d = (v.op.spec as any).a64 as OpDesc | undefined;
  if (!d) {
    if (v.kind === 'arg' || v.kind === 'param') return ARG_CLASS.get(v) ?? null;
    return null;
  }
  return typeof d.cls === 'function' ? d.cls(v) : d.cls;
}

export function opDesc(v: AnyValue): OpDesc | undefined {
  return (v.op.spec as any).a64 as OpDesc | undefined;
}
