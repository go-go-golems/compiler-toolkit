// x64/ir.ts — the x86-64 machine IR: tk.frag.edges (blocks with parameters) and tk.frag.machine (tk.regs), one value
// per instruction or short fixed sequence, on virtual registers of two classes, g (general purpose) and x (XMM).
//
// Conventions the selection (select.ts), the allocator's target description (target.ts) and the emitter (emit.ts)
// share:
//   - `w` is an operation's width in bits, 32 or 64. An i32 in a general register is always zero-extended to 64
//     bits (every 32-bit instruction writes the whole register so), which is what lets a load use the register as
//     its index: [r15 + index + disp].
//   - Linear memory's base is r15, pinned. Loads and stores take the index (a register) and a displacement < 2^31.
//   - Flags never live across ops: a compare and what uses it are one op (setcc, cmovc, brc, brf, …).
//   - Fixed registers are values precolored in tk.regs (a copy into rdi before a call, the call's result in rax);
//     selection copies them into fresh values at once, so a precolored value lives for one instruction.
//   - A two-address op names its tied operand (`tied`); the allocator gives it a copy of its own (regalloc.ts).
//   - `cc` is an x86 condition code suffix: e ne l le g ge b be a ae (and for floats: the Wasm relation, see emit.ts).
//
// The ops have no eval: the native spec runner checks selection, allocation and emission together.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { simdInfo } from './simd.ts';
import type { SimdAttrs } from './simd.ts';

/** the caller-saved registers of the internal calling convention (SysV): what a call clobbers */
export const CALLER_SAVED: readonly string[] = [
  'rax', 'rcx', 'rdx', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11',
  ...Array.from({ length: 16 }, (_, i) => `xmm${i}`),
];
export const CALLEE_SAVED: readonly string[] = ['rbx', 'rbp', 'r12', 'r13', 'r14'];
export const INT_ARGS: readonly string[] = ['rdi', 'rsi', 'rdx', 'rcx', 'r8', 'r9'];
export const FLOAT_ARGS: readonly string[] = Array.from({ length: 8 }, (_, i) => `xmm${i}`);

/** load kinds: the result class and the instruction */
export const LOAD_KINDS: Record<string, { cls: 'g' | 'x'; asm: string; size: string; w: number }> = {
  i32: { cls: 'g', asm: 'mov', size: 'DWORD', w: 32 },
  i64: { cls: 'g', asm: 'mov', size: 'QWORD', w: 64 },
  f32: { cls: 'x', asm: 'movss', size: 'DWORD', w: 32 },
  f64: { cls: 'x', asm: 'movsd', size: 'QWORD', w: 64 },
  s8_32: { cls: 'g', asm: 'movsx', size: 'BYTE', w: 32 },
  u8_32: { cls: 'g', asm: 'movzx', size: 'BYTE', w: 32 },
  s16_32: { cls: 'g', asm: 'movsx', size: 'WORD', w: 32 },
  u16_32: { cls: 'g', asm: 'movzx', size: 'WORD', w: 32 },
  s8_64: { cls: 'g', asm: 'movsx', size: 'BYTE', w: 64 },
  u8_64: { cls: 'g', asm: 'movzx', size: 'BYTE', w: 32 },
  s16_64: { cls: 'g', asm: 'movsx', size: 'WORD', w: 64 },
  u16_64: { cls: 'g', asm: 'movzx', size: 'WORD', w: 32 },
  s32_64: { cls: 'g', asm: 'movsxd', size: 'DWORD', w: 64 },
  u32_64: { cls: 'g', asm: 'mov', size: 'DWORD', w: 32 },
  // a v128 global (gget/gset; always through its pointer, see abi.ts)
  v128: { cls: 'x', asm: 'movdqu', size: 'XMMWORD', w: 128 },
};
/** store kinds: the instruction, the memory size and the register width */
export const STORE_KINDS: Record<string, { asm: string; size: string; w: number; cls: 'g' | 'x' }> = {
  '8': { asm: 'mov', size: 'BYTE', w: 8, cls: 'g' },
  '16': { asm: 'mov', size: 'WORD', w: 16, cls: 'g' },
  '32': { asm: 'mov', size: 'DWORD', w: 32, cls: 'g' },
  '64': { asm: 'mov', size: 'QWORD', w: 64, cls: 'g' },
  f32: { asm: 'movss', size: 'DWORD', w: 32, cls: 'x' },
  f64: { asm: 'movsd', size: 'QWORD', w: 64, cls: 'x' },
};

/** conversions (op `cvt`): the result class */
export const CVT_CLASS: Record<string, 'g' | 'x'> = {};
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
  CVT_CLASS[n] = 'x';

type Cls = 'g' | 'x' | null | ((v: AnyValue) => 'g' | 'x' | null);
interface OpDesc {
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
}

const callRes = (v: AnyValue): 'g' | 'x' | null => (v.attrs.res === 'g' || v.attrs.res === 'x' ? v.attrs.res : null);

/** the ops: their operands, attributes, result class and register constraints */
export const OPS: Record<string, OpDesc> = {
  // moves and constants
  copy: { args: 1, cls: v => clsOf(v.args[0]), copy: true },
  split: { args: 1, cls: v => clsOf(v.args[0]) }, // a copy that is no coalescing candidate (x64/shrink.ts)
  inreg: { args: 0, attrs: { r: 'str', cls: 'str' }, cls: v => v.attrs.cls, effect: true }, // a register's value at the entry
  ldarg: { args: 0, attrs: { k: 'int', cls: 'str' }, cls: v => v.attrs.cls }, // incoming stack argument k
  imm: { args: 0, attrs: { w: 'int', value: 'any' }, cls: 'g' }, // value: a number (w 32) or a BigInt (w 64)
  fimm: { args: 0, attrs: { w: 'int', bits: 'any' }, cls: 'x' }, // bits: a u32 number or a u64 BigInt
  // integer arithmetic
  lea: { args: 2, attrs: { w: 'int', scale: 'int', disp: 'int' }, cls: 'g' }, // a + b*scale + disp
  leai: { args: 1, attrs: { w: 'int', disp: 'int' }, cls: 'g' }, // a + disp
  alu: { args: 2, attrs: { w: 'int', o: 'str' }, cls: 'g', tied: 0, commutative: a => a.o !== 'sub' }, // add sub and or xor imul
  alui: { args: 1, attrs: { w: 'int', o: 'str', imm: 'int' }, cls: 'g', tied: 0 },
  imuli: { args: 1, attrs: { w: 'int', imm: 'int' }, cls: 'g' }, // imul d, a, imm
  shift: { args: 2, attrs: { w: 'int', o: 'str' }, cls: 'g', tied: 0 }, // shl shr sar rol ror, count in cl
  shifti: { args: 1, attrs: { w: 'int', o: 'str', imm: 'int' }, cls: 'g', tied: 0 },
  un: { args: 1, attrs: { w: 'int', o: 'str' }, cls: 'g' }, // lzcnt tzcnt popcnt
  ext: { args: 1, attrs: { o: 'str' }, cls: 'g' }, // movsx/movzx/mov forms: s8_32 s16_32 s8_64 s16_64 s32_64 u32 (wrap)
  // division: dividend in rax (arg 0, precolored), quotient in rax or remainder in rdx (the result, precolored)
  div: {
    args: 2,
    attrs: { w: 'int', signed: 'bool', rem: 'bool' },
    cls: 'g',
    clobbers: a => (a.rem ? ['rax'] : ['rdx']),
    early: true,
    effect: true,
  },
  // the high 64 bits of a 128-bit product (mid's i64.mulh_u, i64.mulh_s): one operand in rax (arg 0, precolored), the
  // result in rdx (precolored); mul or imul with one operand, rdx:rax = rax · b
  mulh: { args: 2, attrs: { signed: 'bool' }, cls: 'g', clobbers: ['rax'], early: true },
  // compares as values
  setcc: { args: 2, attrs: { w: 'int', cc: 'str' }, cls: 'g' },
  setcci: { args: 1, attrs: { w: 'int', cc: 'str', imm: 'int' }, cls: 'g' },
  settest: { args: 1, attrs: { w: 'int', cc: 'str' }, cls: 'g' }, // test a, a
  fsetcc: { args: 2, attrs: { w: 'int', cc: 'str' }, cls: 'g' }, // cc: eq ne lt gt le ge
  // mid's overflow predicates (i32.add_overflow, …): o is add, sub or mul; the operation on r11 (sub: a cmp), seto.
  // With imm, the right operand is the immediate (one argument).
  ovf: { args: '*', attrs: { w: 'int', o: 'str', imm: 'int?' }, cls: 'g' },
  // select: d = c ? a : b, d tied to b
  cmov: { args: 3, attrs: { w: 'int' }, cls: 'g', tied: 0 }, // [b, a, c]
  cmovc: { args: 4, attrs: { w: 'int', cw: 'int', cc: 'str' }, cls: 'g', tied: 0 }, // [b, a, x, y]: cmp x, y
  cmovci: { args: 3, attrs: { w: 'int', cw: 'int', cc: 'str', imm: 'int' }, cls: 'g', tied: 0 }, // [b, a, x]: cmp x, imm
  fsel: { args: 3, attrs: { w: 'int' }, cls: 'x', tied: 0 }, // [b, a, c]
  // linear memory (base r15)
  // an address: [r15 + index*scale + disp]; a check's (wasm) address is index*scale + disp, exactly
  load: { args: 1, attrs: { ty: 'str', disp: 'int', scale: 'int' }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true },
  store: { args: 2, attrs: { ty: 'str', disp: 'int', scale: 'int' }, cls: null, effect: true },
  storei: { args: 1, attrs: { ty: 'str', disp: 'int', scale: 'int', imm: 'int' }, cls: null, effect: true }, // [index] ← imm (integer kinds)
  // arithmetic with a memory operand (x64/fold.ts): [a, index] → a op [r15 + index*scale + disp], tied to a
  fopm: { args: 2, attrs: { w: 'int', o: 'str', disp: 'int', scale: 'int' }, cls: 'x', tied: 0, effect: true }, // add sub mul div
  alum: { args: 2, attrs: { w: 'int', o: 'str', disp: 'int', scale: 'int' }, cls: 'g', tied: 0, effect: true }, // add sub and or xor imul
  memcheck: { args: 1, attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: null, effect: true }, // trap unless address + end <= memory size
  memchecks: { args: 1, attrs: { items: 'any', disp: 'int', scale: 'int' }, cls: null, effect: true }, // wasm mem.checks: [[c, end], …], fast test and exact slow path
  inbounds: { args: 1, attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: 'g', effect: true }, // 1 if address + end <= memory size (wasm mem.inbounds)
  // instance data (the module's context, RIP-relative): globals and other fields
  gget: { args: 0, attrs: { off: 'int', ty: 'str', ind: 'bool' }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true },
  gset: { args: 1, attrs: { off: 'int', ty: 'str', ind: 'bool' }, cls: null, effect: true },
  exnload: { args: 1, attrs: { ty: 'str', disp: 'int', base: 'str' }, cls: v => LOAD_KINDS[v.attrs.ty].cls, effect: true },
  hoststore: { args: 2, attrs: { ty: 'str', disp: 'int', base: 'str' }, cls: null, effect: true },
  symaddr: { args: 0, attrs: { sym: 'str' }, cls: 'g' },
  ctxaddr: { args: 0, attrs: { off: 'int' }, cls: 'g' }, // lea d, [rip + ctx + off]
  codeaddr: { args: 0, attrs: { case: 'int' }, cls: 'g' }, // where this case of the function's jreg is, from the start of the text (32 bits)
  codeof: { args: 1, attrs: { tab: 'str', size: 'int' }, cls: 'g' }, // the same for the function at an index of a code table
  // floating point
  fopc: { args: 1, attrs: { w: 'int', o: 'str', bits: 'any' }, cls: 'x', tied: 0 }, // add sub mul div with a constant from the pool
  fop: { args: 2, attrs: { w: 'int', o: 'str' }, cls: 'x', tied: 0, commutative: a => a.o === 'add' || a.o === 'mul' }, // add sub mul div min max copysign
  fun: { args: 1, attrs: { w: 'int', o: 'str' }, cls: 'x', tied: a => (a.o === 'abs' || a.o === 'neg' ? 0 : undefined) }, // sqrt abs neg
  fround: { args: 1, attrs: { w: 'int', mode: 'int' }, cls: 'x' }, // roundss/roundsd mode
  cvt: { args: 1, attrs: { o: 'str' }, cls: v => CVT_CLASS[v.attrs.o], effect: true }, // the Wasm conversion op
  // calls; res: '' (none), 'g' or 'x' (one result, precolored rax or xmm0), 'm' (results in memory)
  call: { args: '*', attrs: { sym: 'str', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true },
  calli: { args: '*', attrs: { k: 'int', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true }, // import k
  callr: { args: '*', attrs: { table: 'int', sig: 'int', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true }, // [index(rax), args…]
  rtcall: { args: '*', attrs: { func: 'str', res: 'str' }, cls: callRes, clobbers: CALLER_SAVED, effect: true }, // a runtime function (SysV)
  outarg: { args: 1, attrs: { k: 'int' }, cls: null, effect: true }, // outgoing stack argument k
  resaddr: { args: 0, attrs: { n: 'int' }, cls: 'g' }, // n: how many results // the address of the area for a call's results in memory
  resload: { args: 0, attrs: { i: 'int', cls: 'str' }, cls: v => v.attrs.cls, effect: true }, // result i from that area
  retstore: { args: 2, attrs: { i: 'int' }, cls: null, effect: true }, // [p, v]: store result i at p (multi-result return)
  // spill code
  spill: { args: 1, attrs: { slot: 'int' }, cls: null, effect: true },
  reload: { args: 0, attrs: { slot: 'int', cls: 'str' }, cls: v => v.attrs.cls, effect: true },
  // SIMD (x64/simd.ts, CTK-009): one op per Wasm SIMD instruction, `simd` its Wasm name; the table there gives each
  // its result class, its constraints and its code. Optional attributes: `lane`, `imm` (a constant shift count),
  // `lanes` (a shuffle's 16 indices), `bytes` (v128.const's 16 bytes).
  vop: {
    args: '*',
    attrs: { simd: 'str', lane: 'int?', imm: 'int?', lanes: 'any?', bytes: 'any?' },
    cls: v => simdInfo(v.attrs.simd, v.attrs as SimdAttrs).cls,
    tied: a => simdInfo(a.simd, a).tied,
    early: a => !!simdInfo(a.simd, a).early,
    commutative: a => !!simdInfo(a.simd, a).commutative,
  },
  // v128 memory accesses at [r15 + index*scale + disp]: loads [index] (v128.load*_lane: [index, v], tied to v), stores [index, v]
  vload: {
    args: '*',
    attrs: { simd: 'str', disp: 'int', scale: 'int', lane: 'int?' },
    cls: 'x',
    tied: a => (/_lane$/.test(a.simd) ? 1 : undefined),
    effect: true,
  },
  vstore: { args: 2, attrs: { simd: 'str', disp: 'int', scale: 'int', lane: 'int?' }, cls: null, effect: true },
  // v128 values where the scalar ops move 8 bytes: incoming and outgoing stack arguments and the results area, at
  // 8-byte word k (a v128 takes two words)
  vldarg: { args: 0, attrs: { k: 'int' }, cls: 'x' },
  voutarg: { args: 1, attrs: { k: 'int' }, cls: null, effect: true },
  vresload: { args: 0, attrs: { i: 'int' }, cls: 'x', effect: true },
  vretstore: { args: 2, attrs: { i: 'int' }, cls: null, effect: true },
  // terminators (jump, switch, ret come from tk.frag.edges)
  brt: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // test a, a; j<cc> then
  brc: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // cmp a, b; j<cc> then
  brci: { args: '*', attrs: { w: 'int', cc: 'str', imm: 'int' }, cls: null, terminator: true }, // cmp a, imm
  brf: { args: '*', attrs: { w: 'int', cc: 'str' }, cls: null, terminator: true }, // float compare a, b
  bro: { args: '*', attrs: { w: 'int', o: 'str', imm: 'int?' }, cls: null, terminator: true }, // ovf's operation; jo then
  brinb: { args: '*', attrs: { end: 'any', disp: 'int', scale: 'int' }, cls: null, terminator: true }, // address + end <= memory size: then
  jreg: { args: '*', attrs: { cases: 'any' }, cls: null, terminator: true }, // jmp to the edge whose codeaddr a is
  tailjmp: { args: '*', attrs: { sym: 'str' }, cls: null, terminator: true },
  // [index or address (rax), args…]: through the table; `tab`: through its code table, `size` to test the index against
  // (common/tables.ts); `addr`: to the codeof address itself
  tailjmpr: { args: '*', attrs: { table: 'int', sig: 'int', tab: 'str?', size: 'int?', addr: 'bool?' }, cls: null, terminator: true },
  tailarg: { args: 1, attrs: { k: 'int', words: 'int' }, cls: null, effect: true },
  trapc: { args: 0, attrs: { code: 'int' }, cls: null, terminator: true }, // trap with a code
};

/** The x86-64 machine IR. */
const x64Ops = tk.fragment('x64-ops').define(ir => {
    for (const [name, d] of Object.entries(OPS)) {
      const spec: Record<string, unknown> = { args: d.args, x64: d };
      if (d.attrs) spec.attrs = d.attrs;
      if (d.effect || d.cls === null) spec.effect = 'x64';
      if (d.cls === null) spec.result = false;
      if (d.terminator) {
        spec.terminator = true;
        spec.control = () => {
          throw new Error(`x64 ops do not run`);
        };
      }
      ir.op(name, spec as any);
    }
});
export const X64 = tk
  .ir('x64')
  .use(tk.frag.edges, tk.frag.machine, x64Ops)
  // a block parameter stays even when unused: edges pass it an argument by position (dce must not erase it)
  .extend('arg', { effect: 'param' });

/** the register class of a value of the x64 IR, or null */
export function clsOf(v: AnyValue): 'g' | 'x' | null {
  const d = (v.op.spec as any).x64 as OpDesc | undefined;
  if (!d) {
    if (v.kind === 'arg' || v.kind === 'param') return ARG_CLASS.get(v) ?? null;
    return null;
  }
  return typeof d.cls === 'function' ? d.cls(v) : d.cls;
}

/** the class of block parameters (`arg` values), which the edges fragment's op has no attribute for */
export const ARG_CLASS = tk.attr('x64.arg-class', { follows: 'replace' });

export function opDesc(v: AnyValue): OpDesc | undefined {
  return (v.op.spec as any).x64 as OpDesc | undefined;
}
