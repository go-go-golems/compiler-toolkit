// a64/select.ts — instruction selection: mid to the a64 machine IR, with tk.lower, one case per wasm op. It
// has x64/select.ts's shape (same address folding with the range analysis, same compare fusion, same call and
// return conventions); what differs is AArch64's instruction set:
//   - immediates: add/sub take a 12-bit value (optionally shifted by 12), with the opposite op for a negative one;
//     and/orr/eor a bitmask immediate (a64/imm.ts); cmp a 12-bit value, cmn its negation; anything else is a
//     constant in a register (the `imm` op, movz/movk);
//   - three-operand instructions, no tied operands; a shift by a constant folds into the second operand of add, sub,
//     and, orr, eor (`add x, y, z, lsl #k`), a multiply into an add or sub of which it is the only use (madd, msub),
//     and a multiply by a power of two is a shift;
//   - a compare used only by the branch or select right after it is fused with it (b.cond, csel), a compare with 0
//     into cbz/cbnz; an integer compare is fused with every branch that uses it, wherever it is (the compare done
//     again, as on x86-64), and a branch on `x & 2^k` into tbz/tbnz (functions small enough for tbz's ±32 KiB reach);
//   - loads and stores address [x28 + index*scale + disp]; several in a block with the same index and scale share
//     one computed address (shareAddresses, after the lowering), so an unrolled loop's accesses are one add and
//     loads with immediate offsets.
// After the lowering, `finishFunction` puts the parameters (precolored registers or stack words) and the returns.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Module, ModuleOf, OpNames, ShapeOf } from '@go-go-golems/compiler-toolkit';
import {
  ARG_TYPE,
  CONVERSIONS,
  F32_BIN,
  F32_REL,
  F32_UN,
  F64_BIN,
  F64_REL,
  F64_UN,
  I32_BIN,
  I32_REL,
  I32_UN,
  I64_BIN,
  I64_REL,
  I64_UN,
  LOADS,
  SAT_TRUNC,
  SIGN_EXT,
  STORES,
  simdName,
  analyzeRanges,
} from '@go-go-golems/ctk-mid';
import type { MidIR, FuncType, ModuleMeta, ValType, Range, Ranges } from '@go-go-golems/ctk-mid';
import type { NativeEntries } from '../common/entries.ts';
import { exnPayloadOffset, CTX, TRAP } from '../abi.ts';
import type { Layout } from '../abi.ts';
import { A64, ARG_CLASS, LOAD_KINDS, STORE_KINDS, clsOf } from './ir.ts';
import { FLOAT_ARGS, INT_ARGS, SRET } from './abi.ts';
import { addImm, fmovImm, logicalImm, memImm, movCost } from './imm.ts';
import { simdRule } from './simd.ts';

type V = AnyValue;
type B = AnyBuilder;
type BMap = Map<Block<any>, Block<any>>;

export const clsOfType = (t: ValType | string | undefined): 'g' | 'v' => (t === 'f32' || t === 'f64' || t === 'v128' ? 'v' : 'g');
/** 8-byte words a value of type t takes where values are passed in memory (stack arguments, results, array slots) */
export const wordsOf = (t: ValType | string): number => (t === 'v128' ? 2 : 1);
const widthOf = (t: string | undefined): number => (t === 'i32' || t === 'f32' ? 32 : 64);

/** an integer constant operand, as a signed BigInt of its width */
function constOf(v: V): bigint | null {
  if (v.kind === 'i32.const') return BigInt(v.attrs.value | 0);
  if (v.kind === 'i64.const') return BigInt.asIntN(64, BigInt(v.attrs.value));
  return null;
}
/** whether cmp (k >= 0) or cmn (k < 0) takes k as its immediate */
const cmpImm = (k: bigint): boolean => addImm(k) || (k < 0n && addImm(-k));
/** the value a compare immediate is kept as: a number (it fits 24 bits) */
const small = (k: bigint): number => Number(k);

const ICC: Record<string, string> = {
  eq: 'eq', ne: 'ne', lt_s: 'lt', lt_u: 'lo', gt_s: 'gt', gt_u: 'hi', le_s: 'le', le_u: 'ls', ge_s: 'ge', ge_u: 'hs',
};
/** the condition with the operands swapped */
const SWAP: Record<string, string> = { eq: 'eq', ne: 'ne', lt: 'gt', gt: 'lt', le: 'ge', ge: 'le', lo: 'hi', hi: 'lo', ls: 'hs', hs: 'ls' };

const LOAD_KIND: Record<string, string> = {
  'i32.load': 'i32', 'i64.load': 'i64', 'f32.load': 'f32', 'f64.load': 'f64',
  'i32.load8_s': 's8_32', 'i32.load8_u': 'u8_32', 'i32.load16_s': 's16_32', 'i32.load16_u': 'u16_32',
  'i64.load8_s': 's8_64', 'i64.load8_u': 'u8_64', 'i64.load16_s': 's16_64', 'i64.load16_u': 'u16_64',
  'i64.load32_s': 's32_64', 'i64.load32_u': 'u32_64',
};
const STORE_KIND: Record<string, string> = {
  'i32.store': '32', 'i64.store': '64', 'f32.store': 'f32', 'f64.store': 'f64',
  'i32.store8': '8', 'i32.store16': '16', 'i64.store8': '8', 'i64.store16': '16', 'i64.store32': '32',
};
const GLOBAL_KIND: Record<string, string> = { i32: 'i32', i64: 'i64', f32: 'f32', f64: 'f64', funcref: 'i64', externref: 'i64', exnref: 'i64', v128: 'v128' };

/** a precolored copy of x in register r */
export function fixed(b: B, x: V, r: string): V {
  const c = b.copy(x);
  tk.regs.set(c, r);
  return c;
}
/** a call's result: precolored, then copied to a fresh value */
function result(b: B, r: V, cls: 'g' | 'v'): V {
  tk.regs.set(r, cls === 'g' ? 'x0' : 'v0');
  return b.copy(r);
}

export interface SelectContext {
  entries: NativeEntries;
  meta: ModuleMeta;
  layout: Layout;
  /** the assembler symbol of function index i (defined functions only) */
  sym(i: number): string;
  /** fold address arithmetic into addresses where ranges allow it, and the other folds (default true) */
  fold?: boolean;
}

/** whether a function type returns its results in memory (more than one result) */
export const resultsInMemory = (t: FuncType): boolean => t.results.length > 1;
/** the 8-byte words of a results area */
export const resultWords = (ts: readonly string[]): number => ts.reduce((n, t) => n + wordsOf(t), 0);
const resKind = (t: FuncType): string => (t.results.length === 0 ? '' : t.results.length > 1 ? 'm' : clsOfType(t.results[0]));

/** the argument copies of a call (stack arguments stored first, then the registers); `index`: call_indirect's */
function callArgs(b: B, args: V[], t: FuncType, index?: V, tail = false): V[] {
  const regs: [V, string][] = [];
  let gi = 0,
    vi = 0,
    k = 0;
  if (resultsInMemory(t)) regs.push([b.resaddr({ n: resultWords(t.results) }), SRET]);
  t.params.forEach((ty, i) => {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) regs.push([args[i], INT_ARGS[gi++]]);
    else if (cls === 'v' && vi < FLOAT_ARGS.length) regs.push([args[i], FLOAT_ARGS[vi++]]);
    else if (tail) { b.tailarg(args[i], { k, words: wordsOf(ty) }); k += wordsOf(ty); }
    else if (ty === 'v128') b.voutarg(args[i], { k: (k += 2) - 2 });
    else b.outarg(args[i], { k: k++ });
  });
  const out: V[] = [];
  if (index) out.push(fixed(b, index, 'x9'));
  for (const [x, r] of regs) out.push(fixed(b, x, r));
  return out;
}
/** a call's value: its one result copied out, or the call itself (results in memory, read by proj) */
function callResult(b: B, c: V, t: FuncType): V | undefined {
  if (t.results.length === 1) return result(b, c, clsOfType(t.results[0]));
  if (t.results.length > 1) return c;
  return undefined;
}

/** an AAPCS64 call of a runtime function: ctkw_<fn>(ctx, args…) */
function rtcall(b: B, fn: string, args: V[], res: '' | 'g'): V | undefined {
  const regs = [b.ctxaddr({ off: 0 }), ...args].map((x, i) => fixed(b, x, INT_ARGS[i]));
  const c = b.rtcall(...regs, { func: fn, res });
  return res ? result(b, c, 'g') : undefined;
}

/** an address operand: [x28 + index*scale + disp] */
interface MemOperand {
  index: V;
  scale: number;
  disp: number;
}

/** edges of a terminator, lowered: its lowered arguments after its own operands */
function edges(v: V, args: V[], bmap: BMap) {
  let at = v.own.length;
  return (v.edges as { block: Block<any>; args: V[] }[]).map(e => bmap.get(e.block)!.to(...args.slice(at, (at += e.args.length))));
}

/**
 * a shift by a constant that only `wv`'s one user reads (lowered to `lv`, same width): a shifted operand. Rotations
 * only for the logical instructions (and, orr, eor, bic, orn, eon take `ror #k`; add and sub do not).
 */
function shiftedOperand(wv: V, lv: V, w: number, logical = false): { x: V; sh: string; amt: number } | null {
  if (wv.uses.length !== 1 || lv.kind !== 'shifti' || lv.attrs.w !== w || (lv.attrs.o === 'ror' && !logical) || lv.attrs.imm === 0) return null;
  return { x: lv.args[0], sh: lv.attrs.o, amt: lv.attrs.imm };
}
/** a bitwise not that only `wv`'s one user reads (lowered to `lv`): its operand, for bic, orn, eon */
function notOperand(wv: V, lv: V, w: number): V | null {
  if (wv.uses.length !== 1 || lv.kind !== 'un' || lv.attrs.o !== 'not' || lv.attrs.w !== w) return null;
  return lv.args[0];
}
/** a multiply that only `wv`'s one user reads: its operands, for madd/msub */
function product(wv: V, lv: V, w: number): [V, V] | null {
  if (wv.uses.length !== 1 || lv.kind !== 'alu' || lv.attrs.o !== 'mul' || lv.attrs.w !== w) return null;
  return [lv.args[0], lv.args[1]];
}

/** functions with fewer wasm values than this use tbz/tbnz (±32 KiB) for branches on one bit */
const TBZ_LIMIT = 2000;

/** the selection, for one module */
export function makeSelect(ctx: SelectContext, source: MidIR) {
  const { meta, layout } = ctx;
  const fold = ctx.fold !== false;
  const L = tk.lower(source, A64, 'select-a64');
  /** the wasm value each lowered value stands for (what its op's case returned), for range queries */
  const SRC = new WeakMap<V, V>();
  const op = (names: readonly string[] | string, f: (v: V, b: B, args: V[], bmap: BMap) => V | void | undefined) => {
    for (const n of typeof names === 'string' ? [names] : names)
      // Generated instruction families supply strings. Lowering.op checks the key against source.ops().get.
      L.op(n as OpNames<ShapeOf<MidIR>>, (v: V, b: B, args: V[], bmap: BMap) => {
        const r = f(v, b, args, bmap);
        if (r) SRC.set(r, v);
        return r;
      });
  };
  const RANGES = new WeakMap<object, Ranges>();
  const rangeOf = (x: V): Range | null => {
    const w = SRC.get(x);
    if (!w?.fn) return null;
    let R = RANGES.get(w.fn);
    if (!R) RANGES.set(w.fn, (R = analyzeRanges(w.fn)));
    return R.of(w);
  };
  const SIZE = new WeakMap<object, number>();
  /** whether the function of wasm value v is small enough for tbz/tbnz */
  const small_fn = (v: V): boolean => {
    const f = v.fn as Fn<any>;
    let n = SIZE.get(f);
    if (n === undefined) SIZE.set(f, (n = f.size));
    return n < TBZ_LIMIT;
  };
  /**
   * The address operand of an access at p + offset (p lowered): [x28 + p + offset], with p's constant add and then its
   * shift by 1..3 folded in when the ranges prove that they do not wrap (x64/select.ts memOperand, the same rule).
   */
  function memOperand(b: B, p: V, offset: number): MemOperand {
    if (offset >= 2 ** 31) return { index: b.alu(p, b.imm({ w: 64, value: BigInt(offset) }), { w: 64, o: 'add' }), scale: 1, disp: 0 };
    let index = p,
      disp = 0,
      scale = 1;
    if (!fold) return { index, scale, disp: offset };
    if (p.kind === 'alui' && p.attrs.w === 32 && (p.attrs.o === 'add' || p.attrs.o === 'sub')) {
      const k = p.attrs.o === 'add' ? Number(p.attrs.imm) : -Number(p.attrs.imm),
        r = rangeOf(p.args[0]);
      if (r && r.lo + k >= 0 && r.hi + k < 2 ** 32 && k + offset >= -(2 ** 31) && k + offset < 2 ** 31) ((index = p.args[0]), (disp = k));
    } else if (p.kind === 'alu' && p.attrs.w === 32 && p.attrs.o === 'add' && !p.attrs.sh && (p.args[1] as V).kind === 'imm') {
      // x + k with k no add immediate takes: the displacement, which a kbase register carries (shareAddresses)
      const k = Number(BigInt.asIntN(32, BigInt((p.args[1] as V).attrs.value))),
        r = rangeOf(p.args[0]);
      if (r && r.lo + k >= 0 && r.hi + k < 2 ** 32 && k + offset >= -(2 ** 31) && k + offset < 2 ** 31) ((index = p.args[0]), (disp = k));
    }
    if (index.kind === 'shifti' && index.attrs.w === 32 && index.attrs.o === 'lsl' && index.attrs.imm >= 1 && index.attrs.imm <= 4) {
      const s = 2 ** index.attrs.imm,
        r = rangeOf(index.args[0]);
      if (r && r.hi * s < 2 ** 32 && r.lo * s + disp >= 0 && r.hi * s + disp < 2 ** 32) ((index = index.args[0]), (scale = s));
    }
    return { index, scale, disp: disp + offset };
  }

  // ------------------------------------------------------------------ control
  op('arg', (v, b) => {
    const [p] = b.params(b.current, 1);
    ARG_CLASS.set(p, clsOfType(ARG_TYPE.get(v)));
    return p;
  });
  /** integer compares a branch does again (with the flags it sets) when their value is used elsewhere too */
  const REDO = new Set(['setcc', 'setcci', 'settst']);
  op('jump', (v, b, args, bmap) => void b.jump(edges(v, args, bmap)[0]));
  op('br', (v, b, args, bmap) => {
    const [t, e] = edges(v, args, bmap);
    const c = v.arg(0);
    const lc = args[0];
    // an integer compare is done again by the branch, also when its value has other uses or comes from another block
    // (x86-64's rule): cmp and b.cond, not cset and cbnz (the compare's operands dominate it, so they are available
    // here; the cset stays for its other uses, or dce removes it)
    const fuse = (c.uses.length === 1 && c.block === v.block) || REDO.has(lc.kind);
    const a = lc.attrs;
    if (fuse && lc.kind === 'setcci' && a.imm === 0 && (a.cc === 'eq' || a.cc === 'ne')) b.branch('brz', [lc.args[0]], [t, e], { w: a.w, cc: a.cc });
    else if (fuse && lc.kind === 'setcc') b.branch('brc', [...lc.args], [t, e], { w: a.w, cc: a.cc });
    else if (fuse && lc.kind === 'setcci') b.branch('brci', [...lc.args], [t, e], { w: a.w, cc: a.cc, imm: a.imm });
    else if (fuse && lc.kind === 'settst') b.branch('brtst', [...lc.args], [t, e], { w: a.w, cc: a.cc, imm: a.imm });
    else if (fuse && lc.kind === 'fsetcc') b.branch('brf', [...lc.args], [t, e], { w: a.w, cc: a.cc });
    else if (fuse && lc.kind === 'inbounds') b.branch('brinb', [...lc.args], [t, e], { end: a.end, disp: a.disp, scale: a.scale });
    else if (fold && fuse && lc.kind === 'alui' && a.o === 'and') {
      // a branch on x & mask: on one bit, tbnz; else tst and b.ne
      const k = BigInt.asUintN(a.w, BigInt(a.imm));
      if ((k & (k - 1n)) === 0n && small_fn(v)) b.branch('brbit', [lc.args[0]], [t, e], { w: a.w, cc: 'ne', bit: k.toString(2).length - 1 });
      else b.branch('brtst', [lc.args[0]], [t, e], { w: a.w, cc: 'ne', imm: a.imm });
    } else b.branch('brz', [lc], [t, e], { w: 32, cc: 'ne' });
  });
  op('switch', (v, b, args, bmap) => {
    const es = edges(v, args, bmap);
    const cases: number[] = v.attrs.cases;
    b.switch(args[0], cases.map((k, i) => [k, es[i]]), es[es.length - 1]);
  });
  // Mid tail transfers precede a placeholder return. Emit a single machine
  // terminator there so the argument registers are live up to the jump.
  const transfers = new Map<object, (b: B) => void>();
  op('ret', (v, b, args) => {
    const transfer = transfers.get(v.block!);
    if (transfer) transfer(b);
    else b.ret(...args);
  });
  op('unreachable', (v, b) => void b.trapc({ code: TRAP.unreachable }));

  // ------------------------------------------------------------------ constants
  op('i32.const', (v, b) => b.imm({ w: 32, value: v.attrs.value | 0 }));
  op('i64.const', (v, b) => b.imm({ w: 64, value: BigInt.asIntN(64, v.attrs.value) }));
  op('f32.const', (v, b) => b.fimm({ w: 32, bits: v.attrs.bits }));
  op('f64.const', (v, b) => b.fimm({ w: 64, bits: v.attrs.bits }));

  // ------------------------------------------------------------------ integers
  /** x + k (k may be negative): an immediate add or sub when one fits, else a register add */
  const addK = (b: B, x: V, k: bigint, w: number): V => {
    const kk = BigInt.asIntN(w, k);
    if (kk === 0n) return b.alui(x, { w, o: 'add', imm: 0 });
    if (addImm(kk)) return b.alui(x, { w, o: 'add', imm: Number(kk) });
    if (addImm(-kk)) return b.alui(x, { w, o: 'sub', imm: Number(-kk) });
    return b.alu(x, b.imm({ w, value: w === 32 ? Number(kk) : kk }), { w, o: 'add' });
  };
  for (const [names, w] of [
    [I32_BIN, 32],
    [I64_BIN, 64],
  ] as const) {
    for (const n of names) {
      const o = n.slice(4);
      op(n, (v, b, [x, y]) => {
        const kx = constOf(v.arg(0)),
          ky = constOf(v.arg(1));
        switch (o) {
          case 'add': {
            if (ky !== null) return addK(b, x, ky, w);
            if (kx !== null) return addK(b, y, kx, w);
            if (fold) {
              const py = product(v.arg(1), y, w),
                px = product(v.arg(0), x, w);
              if (py) return b.madd(py[0], py[1], x, { w, o: 'madd' });
              if (px) return b.madd(px[0], px[1], y, { w, o: 'madd' });
              const sy = shiftedOperand(v.arg(1), y, w),
                sx = shiftedOperand(v.arg(0), x, w);
              if (sy) return b.alu(x, sy.x, { w, o: 'add', sh: sy.sh, amt: sy.amt });
              if (sx) return b.alu(y, sx.x, { w, o: 'add', sh: sx.sh, amt: sx.amt });
            }
            return b.alu(x, y, { w, o: 'add' });
          }
          case 'sub': {
            if (ky !== null) return addK(b, x, -ky, w);
            if (kx === 0n) return b.neg(y, { w });
            if (fold) {
              const py = product(v.arg(1), y, w);
              if (py) return b.madd(py[0], py[1], x, { w, o: 'msub' });
              const sy = shiftedOperand(v.arg(1), y, w);
              if (sy) return b.alu(x, sy.x, { w, o: 'sub', sh: sy.sh, amt: sy.amt });
            }
            return b.alu(x, y, { w, o: 'sub' });
          }
          case 'mul': {
            // by a power of two: a shift
            const pow = (k: bigint | null) => {
              if (k === null) return -1;
              const u = BigInt.asUintN(w, k);
              return u !== 0n && (u & (u - 1n)) === 0n ? u.toString(2).length - 1 : -1;
            };
            if (pow(ky) >= 0) return pow(ky) === 0 ? b.alui(x, { w, o: 'add', imm: 0 }) : b.shifti(x, { w, o: 'lsl', imm: pow(ky) });
            if (pow(kx) >= 0) return pow(kx) === 0 ? b.alui(y, { w, o: 'add', imm: 0 }) : b.shifti(y, { w, o: 'lsl', imm: pow(kx) });
            return b.alu(x, y, { w, o: 'mul' });
          }
          case 'and':
          case 'or':
          case 'xor': {
            const ao = { and: 'and', or: 'orr', xor: 'eor' }[o]!;
            if (ky !== null && logicalImm(ky, w)) return b.alui(x, { w, o: ao, imm: w === 32 ? Number(ky) : ky });
            if (kx !== null && logicalImm(kx, w)) return b.alui(y, { w, o: ao, imm: w === 32 ? Number(kx) : kx });
            if (ky !== null && o === 'xor' && BigInt.asIntN(w, ky) === -1n) return b.un(x, { w, o: 'not' });
            if (fold) {
              // x op ~y: bic, orn, eon
              const no = { and: 'bic', or: 'orn', xor: 'eon' }[o]!;
              const ny = notOperand(v.arg(1), y, w),
                nx = notOperand(v.arg(0), x, w);
              if (ny) return b.alu(x, ny, { w, o: no });
              if (nx) return b.alu(y, nx, { w, o: no });
              const sy = shiftedOperand(v.arg(1), y, w, true),
                sx = shiftedOperand(v.arg(0), x, w, true);
              if (sy) return b.alu(x, sy.x, { w, o: ao, sh: sy.sh, amt: sy.amt });
              if (sx) return b.alu(y, sx.x, { w, o: ao, sh: sx.sh, amt: sx.amt });
            }
            return b.alu(x, y, { w, o: ao });
          }
          case 'shl':
          case 'shr_s':
          case 'shr_u':
          case 'rotl':
          case 'rotr': {
            if (ky !== null) {
              const k = Number(BigInt.asUintN(32, ky)) & (w - 1);
              if (o === 'rotl') return b.shifti(x, { w, o: 'ror', imm: (w - k) & (w - 1) });
              return b.shifti(x, { w, o: { shl: 'lsl', shr_s: 'asr', shr_u: 'lsr', rotr: 'ror' }[o]!, imm: k });
            }
            return b.shift(x, y, { w, o: { shl: 'lsl', shr_s: 'asr', shr_u: 'lsr', rotl: 'rol', rotr: 'ror' }[o]! });
          }
          case 'div_s':
          case 'div_u':
          case 'rem_s':
          case 'rem_u':
            return b.div(x, y, { w, signed: o.endsWith('_s'), rem: o.startsWith('rem') });
        }
        throw new Error(`select: ${n}`);
      });
    }
  }
  for (const [names, w] of [
    [I32_UN, 32],
    [I64_UN, 64],
  ] as const)
    for (const n of names) op(n, (v, b, [x]) => b.un(x, { w, o: n.slice(4) }));
  // the high multiplies: umulh and smulh
  op('i64.mulh_u', (v, b, [x, y]) => b.alu(x, y, { w: 64, o: 'umulh' }));
  op('i64.mulh_s', (v, b, [x, y]) => b.alu(x, y, { w: 64, o: 'smulh' }));
  op('i32.eqz', (v, b, [x]) => b.setcci(x, { w: 32, cc: 'eq', imm: 0 }));
  op('i64.eqz', (v, b, [x]) => b.setcci(x, { w: 64, cc: 'eq', imm: 0 }));
  for (const [names, w] of [
    [I32_REL, 32],
    [I64_REL, 64],
  ] as const)
    for (const n of names) {
      const cc = ICC[n.slice(4)];
      op(n, (v, b, [x, y]) => {
        const kx = constOf(v.arg(0)),
          ky = constOf(v.arg(1));
        if (ky !== null && cmpImm(ky)) return b.setcci(x, { w, cc, imm: small(ky) });
        if (kx !== null && cmpImm(kx)) return b.setcci(y, { w, cc: SWAP[cc], imm: small(kx) });
        return b.setcc(x, y, { w, cc });
      });
    }
  const EXT: Record<string, string> = {
    'i32.extend8_s': 's8_32', 'i32.extend16_s': 's16_32', 'i64.extend8_s': 's8_64', 'i64.extend16_s': 's16_64',
    'i64.extend32_s': 's32_64', 'i64.extend_i32_s': 's32_64', 'i32.wrap_i64': 'u32',
  };
  for (const n of [...SIGN_EXT, 'i64.extend_i32_s', 'i32.wrap_i64']) op(n, (v, b, [x]) => b.ext(x, { o: EXT[n] }));
  op('i64.extend_i32_u', (v, b, [x]) => b.copy(x));

  // ------------------------------------------------------------------ floats
  for (const [names, w] of [
    [F32_BIN, 32],
    [F64_BIN, 64],
  ] as const)
    for (const n of names) op(n, (v, b, [x, y]) => b.fop(x, y, { w, o: n.slice(4) }));
  for (const [names, w] of [
    [F32_UN, 32],
    [F64_UN, 64],
  ] as const)
    for (const n of names) {
      const o = n.slice(4);
      const mode = { nearest: 'frintn', floor: 'frintm', ceil: 'frintp', trunc: 'frintz' }[o as 'nearest'];
      op(n, (v, b, [x]) => (mode !== undefined ? b.fround(x, { w, mode }) : b.fun(x, { w, o })));
    }
  for (const [names, w] of [
    [F32_REL, 32],
    [F64_REL, 64],
  ] as const)
    for (const n of names) op(n, (v, b, [x, y]) => b.fsetcc(x, y, { w, cc: n.slice(4) }));
  for (const n of [...CONVERSIONS, ...SAT_TRUNC]) {
    if (n === 'i32.wrap_i64' || n.startsWith('i64.extend_i32')) continue;
    op(n, (v, b, [x]) => b.cvt(x, { o: n }));
  }

  // ------------------------------------------------------------------ select
  op('select', (v, b, [x, y, c]) => {
    const cls = clsOfType(v.type);
    if (cls === 'v') return b.fsel(x, y, c, { w: v.type === 'v128' ? 128 : widthOf(v.type) });
    const w = widthOf(v.type);
    const cond = v.arg(2);
    if (cond.uses.length === 1 && cond.block === v.block) {
      if (c.kind === 'setcc') return b.cselc(x, y, c.args[0], c.args[1], { w, cw: c.attrs.w, cc: c.attrs.cc });
      if (c.kind === 'setcci') return b.cselci(x, y, c.args[0], { w, cw: c.attrs.w, cc: c.attrs.cc, imm: c.attrs.imm });
    }
    return b.csel(x, y, c, { w });
  });

  // ------------------------------------------------------------------ memory
  for (const n of LOADS)
    op(n, (v, b, [p]) => {
      const m = memOperand(b, p, v.attrs.offset);
      return b.load(m.index, { ty: LOAD_KIND[n], disp: m.disp, scale: m.scale, base: 'mem' });
    });
  for (const n of STORES)
    op(n, (v, b, [p, x]) => {
      const m = memOperand(b, p, v.attrs.offset);
      const ty = STORE_KIND[n];
      if (constOf(v.arg(1)) === 0n) b.storez(m.index, { ty, disp: m.disp, scale: m.scale, base: 'mem' });
      else b.store(m.index, x, { ty, disp: m.disp, scale: m.scale, base: 'mem' });
    });
  op('mem.check', (v, b, [p]) => {
    const m = memOperand(b, p, 0);
    b.memcheck(m.index, { end: v.attrs.offset + v.attrs.bytes, disp: m.disp, scale: m.scale });
  });
  op('mem.checks', (v, b, [p]) => {
    const m = memOperand(b, p, 0);
    b.memchecks(m.index, { items: v.attrs.items, disp: m.disp, scale: m.scale });
  });
  op('mem.inbounds', (v, b, [p]) => {
    const m = memOperand(b, p, 0);
    return b.inbounds(m.index, { end: v.attrs.end, disp: m.disp, scale: m.scale });
  });
  op('memory.size', (v, b) => b.shifti(b.gget({ off: CTX.memsize, ty: 'i64', ind: false }), { w: 64, o: 'lsr', imm: 16 }));
  op('memory.grow', (v, b, [n]) => rtcall(b, 'ctkw_memory_grow', [n], 'g'));
  op('memory.fill', (v, b, args) => void rtcall(b, 'ctkw_memory_fill', args, ''));
  op('memory.copy', (v, b, args) => void rtcall(b, 'ctkw_memory_copy', args, ''));
  op('memory.init', (v, b, args) => void rtcall(b, 'ctkw_memory_init', [b.imm({ w: 32, value: v.attrs.data }), ...args], ''));
  op('data.drop', (v, b) => void rtcall(b, 'ctkw_data_drop', [b.imm({ w: 32, value: v.attrs.data })], ''));

  // ------------------------------------------------------------------ globals
  op('global.get', (v, b) => {
    const g = v.attrs.global;
    return b.gget({ off: layout.global(g), ty: GLOBAL_KIND[v.attrs.ty], ind: layout.globalImported(g) || v.attrs.ty === 'v128' });
  });
  op('global.set', (v, b, [x]) => {
    const g = v.attrs.global;
    const ty = meta.globals[g].type;
    b.gset(x, { off: layout.global(g), ty: GLOBAL_KIND[ty], ind: layout.globalImported(g) || ty === 'v128' });
  });

  // ------------------------------------------------------------------ calls
  op('call', (v, b, args) => {
    const f = v.attrs.func;
    const t = meta.funcTypes[f];
    const regs = callArgs(b, args, t);
    const c =
      f < layout.nImportFuncs ? b.calli(...regs, { k: f, res: resKind(t) }) : b.call(...regs, { sym: ctx.sym(f), res: resKind(t) });
    return callResult(b, c, t);
  });
  op('call_indirect', (v, b, args) => {
    const t = meta.types[v.attrs.sig];
    const regs = callArgs(b, args.slice(0, -1), t, args[args.length - 1]);
    const c = b.callr(...regs, { table: v.attrs.table, sig: v.attrs.sig, res: resKind(t) });
    return callResult(b, c, t);
  });
  op('proj', (v, b) => {
    const tys = (v.arg(0).attrs.ty as string).split(',');
    const at = resultWords(tys.slice(0, v.attrs.index));
    return v.attrs.ty === 'v128' ? b.vresload({ i: at }) : b.resload({ i: at, cls: clsOfType(v.attrs.ty) });
  });

  // ------------------------------------------------------------------ tables and references
  const imm32 = (b: B, x: number) => b.imm({ w: 32, value: x });
  // The runtime header is followed by one 16-byte slot per payload field.
  const payload = (index: number, type: string) => ({ ty: GLOBAL_KIND[type], disp: exnPayloadOffset(index), base: 'ea' });
  op('exn.new', (v, b, args) => {
    const exn = rtcall(b, 'ctkw_exn_new', [imm32(b, v.attrs.tag)], 'g');
    args.forEach((arg, index) => b.hoststore(exn, arg, payload(index, v.args[index].type)));
    return exn;
  });
  op('exn.pending', (_v, b) => rtcall(b, 'ctkw_exn_pending', [], 'g'));
  op('exn.raise', (_v, b, args) => void rtcall(b, 'ctkw_exn_raise', args, ''));
  op('exn.clear', (v, b) => void rtcall(b, 'ctkw_exn_clear', [imm32(b, Number(v.attrs.retain))], ''));
  op('exn.match', (v, b, [exn]) => rtcall(b, 'ctkw_exn_match', [exn, imm32(b, v.attrs.tag)], 'g'));
  op('exn.payload', (v, b, [exn]) => b.exnload(exn, payload(v.attrs.index, v.attrs.ty)));
  op('exn.propagate', () => undefined);
  const tailArgs = (b: B, slots: V, args: V[], types: readonly ValType[]) => {
    let disp = 0;
    args.forEach((arg, index) => {
      b.hoststore(slots, arg, { ty: GLOBAL_KIND[types[index]], disp, base: 'ea' });
      disp += 8 * wordsOf(types[index]);
    });
  };
  op('tail.call', (v, b, args) => {
    const func = v.attrs.func;
    if (ctx.entries.jumps) {
      transfers.set(v.block!, out => out.tailjmp(...callArgs(out, args, meta.funcTypes[func], undefined, true), { sym: ctx.sym(func) }));
      return;
    }
    const sym = ctx.entries.direct(v.fn.meta.index as number, func);
    const adapter = sym ? b.symaddr({ sym }) : imm32(b, 0);
    const slots = rtcall(b, 'ctkw_tail_direct', [imm32(b, func), adapter], 'g')!;
    tailArgs(b, slots, args, meta.funcTypes[func].params);
  });
  op('tail.call_indirect', (v, b, args) => {
    const { sig, table } = v.attrs;
    if (ctx.entries.jumps) {
      transfers.set(v.block!, out => out.tailjmpr(...callArgs(out, args.slice(0, -1), meta.types[sig], args[args.length - 1], true), { sig, table }));
      return;
    }
    const adapter = b.symaddr({ sym: ctx.entries.indirect(v.fn.meta.index as number, sig) });
    const slots = rtcall(b, 'ctkw_tail_indirect', [imm32(b, table), imm32(b, sig), args[args.length - 1], adapter], 'g')!;
    tailArgs(b, slots, args.slice(0, -1), meta.types[sig].params);
  });
  op('table.get', (v, b, [i]) => rtcall(b, 'ctkw_table_get', [imm32(b, v.attrs.table), i], 'g'));
  op('table.set', (v, b, [i, r]) => void rtcall(b, 'ctkw_table_set', [imm32(b, v.attrs.table), i, r], ''));
  op('table.size', (v, b) => rtcall(b, 'ctkw_table_size', [imm32(b, v.attrs.table)], 'g'));
  op('table.grow', (v, b, [r, n]) => rtcall(b, 'ctkw_table_grow', [imm32(b, v.attrs.table), r, n], 'g'));
  op('table.fill', (v, b, [i, r, n]) => void rtcall(b, 'ctkw_table_fill', [imm32(b, v.attrs.table), i, r, n], ''));
  op('table.copy', (v, b, args) => void rtcall(b, 'ctkw_table_copy', [imm32(b, v.attrs.dst), imm32(b, v.attrs.src), ...args], ''));
  op('table.init', (v, b, args) => void rtcall(b, 'ctkw_table_init', [imm32(b, v.attrs.table), imm32(b, v.attrs.elem), ...args], ''));
  op('elem.drop', (v, b) => void rtcall(b, 'ctkw_elem_drop', [imm32(b, v.attrs.elem)], ''));
  op('ref.null', (v, b) => b.imm({ w: 64, value: 0n }));
  op('ref.is_null', (v, b, [x]) => b.setcci(x, { w: 64, cc: 'eq', imm: 0 }));
  op('ref.func', (v, b) => {
    const f = v.attrs.func;
    ctx.entries.reference(f);
    if (f < layout.nImportFuncs) return b.gget({ off: layout.importFunc(f), ty: 'i64', ind: false });
    return b.ctxaddr({ off: layout.funcObj(f) });
  });

  // ------------------------------------------------------------------ SIMD (a64/simd.ts has the code of each instruction)
  const vop = (b: B, simd: string, args: V[], at: Record<string, unknown> = {}): V => {
    simdRule(simd);
    return b.vop(...args, { simd, ...at });
  };
  op('v128.const', (v, b) => vop(b, 'v128.const', [], { bytes: [...v.attrs.value] }));
  for (const k of ['v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero'])
    op(k, (v, b, [p]) => {
      const simd = simdName(v.kind, v.attrs);
      if (simd !== 'v128.load') simdRule(simd);
      const m = memOperand(b, p, v.attrs.offset);
      return b.vload(m.index, { simd, disp: m.disp, scale: m.scale, base: 'mem' });
    });
  op('v128.load_lane', (v, b, [p, x]) => {
    const simd = simdName(v.kind, v.attrs);
    simdRule(simd);
    const m = memOperand(b, p, v.attrs.offset);
    return b.vload(m.index, x, { simd, disp: m.disp, scale: m.scale, base: 'mem', lane: v.attrs.lane });
  });
  op('v128.store', (v, b, [p, x]) => {
    const m = memOperand(b, p, v.attrs.offset);
    b.vstore(m.index, x, { simd: 'v128.store', disp: m.disp, scale: m.scale, base: 'mem' });
  });
  op('v128.store_lane', (v, b, [p, x]) => {
    const simd = simdName(v.kind, v.attrs);
    simdRule(simd);
    const m = memOperand(b, p, v.attrs.offset);
    b.vstore(m.index, x, { simd, disp: m.disp, scale: m.scale, base: 'mem', lane: v.attrs.lane });
  });
  op('v128.splat', (v, b, [x]) => vop(b, simdName(v.kind, v.attrs), [x]));
  op('v128.extract_lane', (v, b, [x]) => {
    // a float's lane 0 is the scalar as it is: a copy the allocator may remove
    if ((v.attrs.shape === 'f32x4' || v.attrs.shape === 'f64x2') && v.attrs.lane === 0) return b.copy(x);
    return vop(b, simdName(v.kind, v.attrs), [x], { lane: v.attrs.lane });
  });
  op('v128.replace_lane', (v, b, [x, y]) => vop(b, simdName(v.kind, v.attrs), [x, y], { lane: v.attrs.lane }));
  op('v128.shuffle', (v, b, [x, y]) => {
    const lanes: number[] = [...v.attrs.lanes];
    if (v.arg(0) === v.arg(1)) return vop(b, 'i8x16.shuffle', [x], { lanes: lanes.map(l => l % 16) });
    if (lanes.every(l => l < 16)) return vop(b, 'i8x16.shuffle', [x], { lanes });
    if (lanes.every(l => l >= 16)) return vop(b, 'i8x16.shuffle', [y], { lanes: lanes.map(l => l - 16) });
    return vop(b, 'i8x16.shuffle', [x, y], { lanes });
  });
  op('v128.bitselect', (v, b, args) => vop(b, 'v128.bitselect', args));
  for (const k of ['v128.unop', 'v128.binop', 'v128.compare', 'v128.test']) op(k, (v, b, args) => vop(b, simdName(v.kind, v.attrs), args));
  op('v128.shift', (v, b, [x, n]) => {
    const k = constOf(v.arg(1));
    return k !== null ? vop(b, simdName(v.kind, v.attrs), [x], { imm: Number(BigInt.asUintN(32, k)) }) : vop(b, simdName(v.kind, v.attrs), [x, n]);
  });

  return {
    run(mod: ModuleOf<MidIR>): Module<any> {
      const out = L.run(mod) as Module<any>;
      for (const f of out.fns) {
        finishFunction(f, mod.fn(f.name));
        f.meta.tailBytes = ctx.entries.outgoing.get(f.meta.index as number) ?? 0;
      }
      out.apply(tk.std.dce);
      if (fold) {
        out.apply(shareAddresses);
        out.apply(tk.std.dce);
        out.apply(hoistInvariants);
      }
      return out;
    },
  };
}

/** accesses that address memory through an index: their op names */
const ACCESSES: ReadonlySet<string> = new Set(['load', 'store', 'storez', 'vload', 'vstore']);
/** the access size in bytes of an access op */
function accessSize(v: V): number {
  if (v.kind === 'load') return LOAD_KINDS[v.attrs.ty].size;
  if (v.kind === 'store' || v.kind === 'storez') return STORE_KINDS[v.attrs.ty].size;
  return 16; // vload/vstore: only the plain v128 forms use the register-offset form (emit.ts)
}

/**
 * The addresses of a block's accesses that are not one register-offset operand (a displacement, or a scale other than
 * 1 and the access size):
 *   - two or more with the same index and scale share one `ea` = x28 + index*scale, made before the first of them,
 *     and each addresses [ea + disp]: one instruction each instead of two. When their displacements do not fit a
 *     load's immediate as they are, the `ea` is made on a `kbase` at the lowest one (an `eab`), and they address
 *     [eab + (disp - lowest)].
 *   - one alone with a displacement addresses [kbase, index{, lsl #s}], kbase = x28 + disp: two instructions where it
 *     is, one when hoistInvariants takes the kbase out of its loop.
 */
export const shareAddresses = tk
  .pass('share-addresses')
  .doc({ summary: 'accesses of a block with one index and scale share one computed address; displacements in registers' })
  .run(fn => {
    /** u, rewritten to address through `base` (its new first operand, or with `kb` its last), at displacement disp */
    const rebase = (u: V, at: Record<string, unknown>, first: V | null, kb: V | null) => {
      const b = fn.builder(u) as unknown as B;
      const args = [first ?? (u.args[0] as V), ...(u.args.slice(1) as V[]), ...(kb ? [kb] : [])];
      const n = (b as any)[u.kind](...args, { ...u.attrs, ...at }) as V;
      if (u.uses.length) u.replaceUses(n);
      u.erase();
    };
    for (const blk of fn.blocks as Block<any>[]) {
      const groups = new Map<V, Map<number, V[]>>();
      for (const v of blk.values() as V[]) {
        if (!ACCESSES.has(v.kind) || v.attrs.base !== 'mem') continue;
        const { disp, scale } = v.attrs;
        if (disp === 0 && (scale === 1 || scale === accessSize(v))) continue;
        const ix = v.args[0] as V;
        let byScale = groups.get(ix);
        if (!byScale) groups.set(ix, (byScale = new Map()));
        const g = byScale.get(scale) ?? [];
        g.push(v);
        byScale.set(scale, g);
      }
      for (const byScale of groups.values())
        for (const [scale, members] of byScale) {
          // the index as it is now: rewriting an earlier group may have replaced it (a load used as an index)
          const ix = members[0].args[0] as V;
          if (members.length >= 2) {
            const lo = Math.min(...members.map(u => u.attrs.disp as number));
            const fits = (off: (u: V) => number) => members.every(u => memImm(off(u), accessSize(u)) !== null);
            const b = fn.builder(members[0]) as unknown as B;
            if (fits(u => u.attrs.disp)) {
              const ea = b.ea(ix, { scale });
              for (const u of members) rebase(u, { scale: 1, base: 'ea' }, ea, null);
              continue;
            }
            if (fits(u => u.attrs.disp - lo)) {
              const ea = b.eab(b.kbase({ disp: lo }), ix, { scale });
              for (const u of members) rebase(u, { scale: 1, base: 'ea', disp: u.attrs.disp - lo }, ea, null);
              continue;
            }
          }
          for (const u of members) {
            if (u.attrs.disp === 0) continue;
            const kb = (fn.builder(u) as unknown as B).kbase({ disp: u.attrs.disp });
            rebase(u, { base: 'kb', disp: 0 }, null, kb);
          }
        }
    }
  });

/** the machine ops that are calls (a callee may grow memory and so move x28) */
const CALL_OPS: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'rtcall']);
/** what hoistInvariants may move: its register class, its key (equal keys are one value) and its cost where it is */
function invariant(v: V): { cls: 'g' | 'v'; key: string; cost: number } | null {
  const a = v.attrs;
  if (tk.regs.get(v) !== undefined) return null;
  if (v.kind === 'kbase') return { cls: 'g', key: `k${a.disp}`, cost: addImm(a.disp) || addImm(-a.disp) ? 1 : 1 + movCost(a.disp, 64) };
  if (v.kind === 'imm' && BigInt(a.value) !== 0n) return { cls: 'g', key: `i${a.w}:${a.value}`, cost: movCost(a.value, a.w) };
  if (v.kind === 'fimm' && BigInt(a.bits) !== 0n) return { cls: 'v', key: `f${a.w}:${a.bits}`, cost: fmovImm(a.bits, a.w) === null ? 2 : 1 };
  return null;
}
/** the most values of each class one loop's preheader takes, and the registers of each class (abi.ts: x27 may be pinned, v30 a scratch) */
const HOIST_MAX = 8;
const REGS: Record<'g' | 'v', number> = { g: 24, v: 30 };

/** the most values of each class live at once in each block (a liveness by iteration to a fixpoint, then one backward scan per block) */
function pressure(fn: Fn<any>): Map<Block<any>, { g: number; v: number }> {
  const blocks = fn.blocks as Block<any>[];
  const succ = (b: Block<any>) => (((b.terminator as V | null)?.edges ?? []) as { block: Block<any> }[]).map(e => e.block);
  const liveIn = new Map<Block<any>, Set<V>>(blocks.map(b => [b, new Set<V>()]));
  const liveOut = (b: Block<any>) => {
    const out = new Set<V>();
    for (const t of succ(b)) for (const x of liveIn.get(t)!) out.add(x);
    return out;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of [...blocks].reverse()) {
      const live = liveOut(b);
      for (const v of [...(b.values() as V[])].reverse()) {
        live.delete(v);
        for (const x of v.args as V[]) if (clsOf(x)) live.add(x);
      }
      for (const p of b.params as V[]) live.delete(p);
      if (live.size !== liveIn.get(b)!.size) (liveIn.set(b, live), (changed = true));
    }
  }
  const out = new Map<Block<any>, { g: number; v: number }>();
  for (const b of blocks) {
    const live = liveOut(b);
    const count = () => {
      let g = 0,
        v = 0;
      for (const x of live) clsOf(x) === 'v' ? v++ : g++;
      return { g, v };
    };
    const max = count();
    for (const v of [...(b.values() as V[])].reverse()) {
      live.delete(v);
      for (const x of v.args as V[]) if (clsOf(x)) live.add(x);
      const c = count();
      (max.g = Math.max(max.g, c.g)), (max.v = Math.max(max.v, c.v));
    }
    out.set(b, max);
  }
  return out;
}

/**
 * Constants that cost instructions (imm, fimm) and kbases (x28 + a displacement) out of loops without calls, to a loop
 * preheader, each key made once there: the loop then pays nothing for them where they were. Loops with calls keep
 * theirs: across a call the value needs a callee-saved register or a slot, and a kbase would be stale after a callee
 * grew memory. A value goes to the outermost call-free loop with a preheader that contains it; a loop takes at most
 * HOIST_MAX of each class, and no more than the registers its own values leave free (the most live at once in any of
 * its blocks, and what the loops around it took), the most costly (cost by loop depth, summed over the copies)
 * first; what it does not take goes on to the next loop inside it.
 */
export const hoistInvariants = tk
  .pass('a64-hoist-invariants')
  .doc({ summary: 'costly constants and memory-base displacements out of call-free loops, to the preheader' })
  .run(fn => {
    const lp = tk.std.loops(fn as Fn<any>);
    const eligible = (lp.all as any[]).filter(
      L =>
        L.preheader &&
        (L.preheader.terminator as V).kind === 'jump' &&
        !(L.body as Block<any>[]).some(b => (b.values() as V[]).some(v => CALL_OPS.has(v.kind))),
    );
    if (!eligible.length) return;
    eligible.sort((x, y) => y.body.length - x.body.length); // outer loops first
    // each block's eligible loops, outermost first
    const chain = new Map<Block<any>, any[]>();
    for (const L of eligible) for (const b of L.body as Block<any>[]) (chain.get(b) ?? chain.set(b, []).get(b)!).push(L);
    type Entry = { cls: 'g' | 'v'; weight: number; vs: { v: V; level: number; cost: number }[] };
    const work = new Map<any, Map<string, Entry>>();
    const add = (v: V, level: number, key: string, cls: 'g' | 'v', cost: number) => {
      const L = chain.get(v.block!)?.[level];
      if (!L) return;
      let byKey = work.get(L);
      if (!byKey) work.set(L, (byKey = new Map()));
      const e = byKey.get(key) ?? { cls, weight: 0, vs: [] };
      e.weight += cost * 10 ** Math.min(lp.depthOf(v.block!), 6);
      e.vs.push({ v, level, cost });
      byKey.set(key, e);
    };
    for (const b of chain.keys())
      for (const v of b.values() as V[]) {
        const inv = invariant(v);
        if (inv) add(v, 0, inv.key, inv.cls, inv.cost);
      }
    const press = pressure(fn as Fn<any>);
    /** values hoisted to each loop's preheader, by class: they are live across every loop inside it too */
    const hoisted = new Map<any, { g: number; v: number }>();
    for (const L of eligible) {
      const byKey = work.get(L);
      if (!byKey) continue;
      // the registers the loop leaves free: its most values live at once, and what loops around it took
      const most = { g: 0, v: 0 };
      for (const b of L.body as Block<any>[]) {
        const p = press.get(b)!;
        (most.g = Math.max(most.g, p.g)), (most.v = Math.max(most.v, p.v));
      }
      for (const [M, n] of hoisted) if (M !== L && (L.body as Block<any>[]).every(b => M.body.includes(b))) (most.g += n.g), (most.v += n.v);
      const taken = { g: 0, v: 0 };
      hoisted.set(L, taken);
      const b = fn.builder((L.preheader as Block<any>).terminator as V) as unknown as B;
      for (const cls of ['g', 'v'] as const) {
        const budget = Math.max(0, Math.min(HOIST_MAX, REGS[cls] - most[cls]));
        const all = [...byKey.entries()].filter(([, e]) => e.cls === cls).sort((x, y) => y[1].weight - x[1].weight);
        all.forEach(([key, e], n) => {
          if (n >= budget) {
            for (const { v, level, cost } of e.vs) add(v, level + 1, key, cls, cost); // to the next loop inside, if any
            return;
          }
          const h = (b as any)[e.vs[0].v.kind]({ ...e.vs[0].v.attrs }) as V;
          taken[cls]++;
          for (const { v } of e.vs) {
            v.replaceUses(h);
            v.erase();
          }
        });
      }
    }
  });

/** parameters and returns with the calling convention (see the file's header) */
function finishFunction(f: Fn<any>, src: Fn<any>): void {
  const t: FuncType = { params: src.meta.params, results: src.meta.results };
  f.meta.index = src.meta.index;
  f.meta.type = t;
  // a function with v128 values spills vector registers whole and keeps v30 as a second scratch (a64/module.ts)
  f.meta.v128 = [...t.params, ...t.results].includes('v128') || (src.values() as V[]).some(v => v.type === 'v128' || v.kind.startsWith('v128.'));
  const entry = f.entry;
  const first = entry.values()[0] as V;
  const b = f.builder(first) as unknown as B;
  let gi = 0,
    vi = 0,
    k = 0;
  const locs: (string | number)[] = t.params.map(ty => {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) return INT_ARGS[gi++];
    if (cls === 'v' && vi < FLOAT_ARGS.length) return FLOAT_ARGS[vi++];
    return (k += wordsOf(ty)) - wordsOf(ty);
  });
  // the registers first (all precolored at the entry), then their copies
  const entries = locs.map((l, i) => {
    if (typeof l !== 'string') return null;
    const e = b.inreg({ r: l, cls: clsOfType(t.params[i]) });
    tk.regs.set(e, l);
    return e;
  });
  let sret: V | null = null;
  if (resultsInMemory(t)) {
    const e = b.inreg({ r: SRET, cls: 'g' });
    tk.regs.set(e, SRET);
    sret = b.copy(e);
  }
  f.params.forEach((p: V, i: number) => {
    const l = locs[i];
    const c =
      typeof l === 'string' ? b.copy(entries[i]) : t.params[i] === 'v128' ? b.vldarg({ k: l }) : b.ldarg({ k: l, cls: clsOfType(t.params[i]) });
    p.replaceUses(c);
  });
  for (const blk of f.blocks) {
    const r = blk.terminator as V | null;
    if (!r || r.kind !== 'ret') continue;
    if (r.args.length === 1) {
      const rb = f.builder(r) as unknown as B;
      r.setArg(0, fixed(rb, r.args[0], clsOfType(t.results[0]) === 'g' ? 'x0' : 'v0'));
    } else if (r.args.length > 1) {
      const rb = f.builder(r) as unknown as B;
      let at = 0;
      r.args.forEach((x: V, i: number) => {
        if (t.results[i] === 'v128') rb.vretstore(sret!, x, { i: at });
        else rb.retstore(sret!, x, { i: at });
        at += wordsOf(t.results[i]);
      });
      r.erase();
      (f.builder(blk) as unknown as B).ret();
    }
  }
}
