// x64/select.ts — instruction selection: mid to the x64 machine IR, with tk.lower, one case per wasm op.
//
// What it does beyond one op for one op:
//   - immediates: an i32 constant operand, or an i64 one that fits in 32 bits, goes into the instruction (a stored
//     constant too: `mov BYTE PTR [m], 0`);
//   - `lea` for adds (three operands, no tied register), and for subtracting a constant;
//   - a compare used only by the branch or the select right after it is fused with it (brc/brci/brt/brf, cmovc);
//     an overflow predicate (mid's i32.add_overflow, …) always is, as add, sub (cmp) or imul and jo (bro);
//     an integer compare is fused with every branch and select that uses it, wherever it is (the compare done again);
//     the compare's own value, if unused then, is removed by dce;
//   - fixed registers as precolored copies: call arguments, the dividend, the shift count, results;
//   - a load used only by the arithmetic after it becomes its memory operand (x64/fold.ts, after the lowering);
//   - loads, stores and bounds checks address [r15 + index*scale + disp]: the access's offset, and the constant add
//     (`i32.add x, k`) and the shift by 1..3 that compute the index when the range analysis (opt/ranges.ts) proves
//     that they do not wrap modulo 2^32 (an offset of 2^31 or more is added first, in 64 bits);
//   - an i32 is zero-extended in its register, except the values x64/forms.ts chooses to keep sign-extended (a negative
//     loop counter and the sums of it, where that makes an address exact): those are computed with 64-bit ops, and
//     every consumer that reads all 64 bits of such a value gets a zero-extended copy (the rules are in forms.ts).
// After the lowering, `finishFunction` puts the parameters (precolored registers or stack slots, copied at the top of
// the entry block) and the returns (a precolored copy of the result, or stores through the hidden result pointer).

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
  analyzeSignedRanges,
} from '@go-go-golems/ctk-mid';
import type { MidIR, FuncType, ModuleMeta, ValType, Range } from '@go-go-golems/ctk-mid';
import type { NativeEntries } from '../common/entries.ts';
import { mostOf } from '../common/tables.ts';
import { exnPayloadOffset, CTX, TRAP } from '../abi.ts';
import { chooseForms, isAccess } from './forms.ts';
import type { Forms } from './forms.ts';
import type { Layout } from '../abi.ts';
import { ARG_CLASS, FLOAT_ARGS, INT_ARGS, X64 } from './ir.ts';
import { foldLoads } from './fold.ts';

type V = AnyValue;
type B = AnyBuilder;
type BMap = Map<Block<any>, Block<any>>;

export const clsOfType = (t: ValType | string | undefined): 'g' | 'x' =>
  t === 'f32' || t === 'f64' || t === 'v128' ? 'x' : 'g';
/** 8-byte words a value of type t takes where values are passed in memory (stack arguments, results, array slots) */
export const wordsOf = (t: ValType | string): number => (t === 'v128' ? 2 : 1);
const widthOf = (t: string | undefined): number => (t === 'i32' || t === 'f32' ? 32 : 64);

const fitsI32 = (x: number | bigint): boolean => {
  const n = BigInt(x);
  return n >= -2147483648n && n <= 2147483647n;
};
/** the constant an operand is, if it is an integer constant that fits an immediate */
function immOf(v: V): number | null {
  if (v.kind === 'i32.const') return v.attrs.value;
  if (v.kind === 'i64.const' && fitsI32(v.attrs.value)) return Number(v.attrs.value);
  return null;
}

const ICC: Record<string, string> = {
  eq: 'e', ne: 'ne', lt_s: 'l', lt_u: 'b', gt_s: 'g', gt_u: 'a', le_s: 'le', le_u: 'be', ge_s: 'ge', ge_u: 'ae',
};
/** the condition with the operands swapped */
const SWAP: Record<string, string> = { e: 'e', ne: 'ne', l: 'g', g: 'l', le: 'ge', ge: 'le', b: 'a', a: 'b', be: 'ae', ae: 'be' };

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
function result(b: B, r: V, cls: 'g' | 'x'): V {
  tk.regs.set(r, cls === 'g' ? 'rax' : 'xmm0');
  return b.copy(r);
}

export interface SelectContext {
  entries: NativeEntries;
  meta: ModuleMeta;
  layout: Layout;
  /** the assembler symbol of function index i (defined functions only) */
  sym(i: number): string;
  /** fold address arithmetic into addresses where ranges allow it (default true; compileWasm's `opt`) */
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
    xi = 0,
    k = 0;
  if (resultsInMemory(t)) regs.push([b.resaddr({ n: resultWords(t.results) }), INT_ARGS[gi++]]);
  t.params.forEach((ty, i) => {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) regs.push([args[i], INT_ARGS[gi++]]);
    else if (cls === 'x' && xi < FLOAT_ARGS.length) regs.push([args[i], FLOAT_ARGS[xi++]]);
    else if (tail) { b.tailarg(args[i], { k, words: wordsOf(ty) }); k += wordsOf(ty); }
    else if (ty === 'v128') b.voutarg(args[i], { k: (k += 2) - 2 });
    else b.outarg(args[i], { k: k++ });
  });
  const out: V[] = [];
  if (index) out.push(fixed(b, index, 'rax'));
  for (const [x, r] of regs) out.push(fixed(b, x, r));
  return out;
}
/** a call's value: its one result copied out, or the call itself (results in memory, read by proj) */
function callResult(b: B, c: V, t: FuncType): V | undefined {
  if (t.results.length === 1) return result(b, c, clsOfType(t.results[0]));
  if (t.results.length > 1) return c;
  return undefined;
}

/** a SysV call of a runtime function: ctkw_<fn>(ctx, args…) */
function rtcall(b: B, fn: string, args: V[], res: '' | 'g'): V | undefined {
  const regs = [b.ctxaddr({ off: 0 }), ...args].map((x, i) => fixed(b, x, INT_ARGS[i]));
  const c = b.rtcall(...regs, { func: fn, res });
  return res ? result(b, c, 'g') : undefined;
}

/** an address operand: [r15 + index*scale + disp] */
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

/** a left shift by 1, 2 or 3 that only `wv`'s one user reads (lowered to `lv`): it can be a lea's scale */
function scaled(wv: V, lv: V): V | null {
  return wv.uses.length === 1 && lv.kind === 'shifti' && lv.attrs.o === 'shl' && lv.attrs.imm >= 1 && lv.attrs.imm <= 3 ? lv : null;
}

/** x + k, folding k into the displacement of a lea that only this add reads */
function addConst(b: B, wx: V, x: V, k: number, w: number): V {
  if (wx.uses.length === 1 && (x.kind === 'lea' || x.kind === 'leai')) {
    const disp = w === 32 ? (x.attrs.disp + k) | 0 : x.attrs.disp + k;
    if (fitsI32(disp)) return x.kind === 'lea' ? b.lea(x.args[0], x.args[1], { w, scale: x.attrs.scale, disp }) : b.leai(x.args[0], { w, disp });
  }
  return b.leai(x, { w, disp: k });
}

/** the operands of an op that its lowering reads in their low 32 bits only (or, for an address, folds itself) */
const READS32: ReadonlySet<string> = new Set<string>([
  ...I32_BIN, ...I32_UN, ...I32_REL, 'i32.eqz', 'i32.extend8_s', 'i32.extend16_s', 'i64.extend_i32_s',
  'f32.convert_i32_s', 'f64.convert_i32_s', 'f32.reinterpret_i32',
]);
const STORE_KINDS_SET: ReadonlySet<string> = new Set<string>(STORES);
const NARROW_SHAPES: ReadonlySet<string> = new Set(['i8x16', 'i16x8', 'i32x4']);
function reads32(v: V, i: number): boolean {
  if (READS32.has(v.kind)) return true;
  if (isAccess(v) && i === 0) return true; // memOperand: folds with the register's range, or zero-extends
  if (STORE_KINDS_SET.has(v.kind)) return i === 1; // the stored value: a 32-bit (or narrower) write for an i32
  switch (v.kind) {
    case 'select':
      return i === 2 || v.type === 'i32'; // cmov of 32 bits; the condition is tested in 32 bits
    case 'br':
      return i === 0;
    case 'global.set':
      return true; // an i32 global is written with a 32-bit mov
    case 'v128.splat':
      return NARROW_SHAPES.has(v.attrs.shape);
    case 'v128.replace_lane':
      return i === 1 && NARROW_SHAPES.has(v.attrs.shape);
    case 'v128.shift':
      return i === 1;
  }
  return false;
}
/** the block parameter that operand i of terminator t feeds, or null for its own operands */
function paramOf(t: V, i: number): V | null {
  let at = t.own.length;
  if (i < at) return null;
  for (const e of t.edges as { block: Block<any>; args: V[] }[]) {
    if (i < at + e.args.length) return (e.block.params as V[])[i - at];
    at += e.args.length;
  }
  return null;
}

/** the selection, for one module */
export function makeSelect(ctx: SelectContext, source: MidIR) {
  const { meta, layout } = ctx;
  const L = tk.lower(source, X64, 'select-x64');
  /** the wasm value each lowered value stands for (what its op's case returned), for range queries */
  const SRC = new WeakMap<V, V>();
  const FORMS = new WeakMap<object, Forms>();
  /** the register forms of a wasm function's i32 values (x64/forms.ts), made when first needed */
  const formsOf = (fn: Fn<any>): Forms => {
    let F = FORMS.get(fn);
    if (!F) {
      const R = analyzeRanges(fn);
      FORMS.set(fn, (F = chooseForms(fn, R, analyzeSignedRanges(fn, R))));
    }
    return F;
  };
  const sxOf = (v: V): boolean => !!v.fn && formsOf(v.fn).sx.has(v);
  /** a zero-extended copy of a lowered value whose wasm value is held sign-extended (and may be negative) */
  const zext = (b: B, x: V, w: V): V => (w.fn && formsOf(w.fn).needsZext(w) ? b.ext(x, { o: 'u32' }) : x);
  const op = (names: readonly string[] | string, f: (v: V, b: B, args: V[], bmap: BMap) => V | void | undefined) => {
    for (const n of typeof names === 'string' ? [names] : names)
      // Generated instruction families supply strings. Lowering.op checks the key against source.ops().get.
      L.op(n as OpNames<ShapeOf<MidIR>>, (v: V, b: B, args: V[], bmap: BMap) => {
        // operands held sign-extended: a zero-extended copy for every reader of all 64 bits (x64/forms.ts)
        if (v.fn && formsOf(v.fn).sx.size) {
          const F = formsOf(v.fn);
          args = args.map((a, i) => {
            const w = v.args[i] as V;
            if (!F.needsZext(w)) return a;
            const P = v.op.terminator ? paramOf(v, i) : null;
            if (P ? F.sx.has(P) : reads32(v, i)) return a;
            return b.ext(a, { o: 'u32' });
          });
        }
        const r = f(v, b, args, bmap);
        if (r) SRC.set(r, v);
        return r;
      });
  };
  /** the range of a lowered i32 value's 64-bit register (zero- or sign-extended, x64/forms.ts), or null */
  const rangeOf = (x: V): Range | null => {
    const w = SRC.get(x);
    if (!w?.fn) return null;
    return formsOf(w.fn).reg(w);
  };
  /**
   * The address operand of an access at p + offset (p lowered): [r15 + p + offset], with p's constant add (a leai)
   * and then its shift by 1..3 (a shifti) folded in when the ranges prove that they do not wrap. The fold is exact
   * only then: i32.add and i32.shl wrap modulo 2^32, the address is computed in 64 bits, and a wrapped index addresses
   * low memory where the folded one would address above 4 GiB. With N(x) the 64-bit register value of the index x
   * (u32(x) when zero-extended, s32(x) when sign-extended), the fold is exact when N(x)*scale + k lies in [0, 2^32): it
   * is congruent to the address modulo 2^32. An index that is not folded and is held sign-extended is zero-extended.
   */
  function memOperand(b: B, p: V, offset: number): MemOperand {
    const pw = SRC.get(p);
    const zx = (x: V): V => {
      const w = SRC.get(x);
      return w ? zext(b, x, w) : x;
    };
    if (offset >= 2 ** 31) return { index: b.lea(zx(p), b.imm({ w: 64, value: BigInt(offset) }), { w: 64, scale: 1, disp: 0 }), scale: 1, disp: 0 };
    let index = p,
      disp = 0,
      scale = 1;
    if (ctx.fold === false) return { index: zx(p), scale, disp: offset };
    const isShl = (x: V) => x.kind === 'shifti' && x.attrs.w === 32 && x.attrs.o === 'shl' && x.attrs.imm >= 1 && x.attrs.imm <= 3;
    if (p.kind === 'leai' && pw) {
      const k = p.attrs.disp | 0,
        r = rangeOf(p.args[0]);
      if (r && r.lo + k >= 0 && r.hi + k < 2 ** 32 && fitsI32(k + offset)) ((index = p.args[0]), (disp = k));
      else if (isShl(p.args[0]) && fitsI32(k + offset)) {
        // (y << s) + k at once: exact when N(y)*2^s + k lies in [0, 2^32), whatever the shift's own range
        const y = p.args[0].args[0],
          s = 2 ** p.args[0].attrs.imm,
          ry = rangeOf(y);
        if (ry && ry.lo * s + k >= 0 && ry.hi * s + k < 2 ** 32) return { index: y, scale: s, disp: k + offset };
      }
    }
    if (isShl(index)) {
      const s = 2 ** index.attrs.imm,
        r = rangeOf(index.args[0]);
      if (r && r.hi * s < 2 ** 32 && r.lo * s + disp >= 0 && r.hi * s + disp < 2 ** 32) ((index = index.args[0]), (scale = s));
    }
    // a folded index is exact in its own form (the test above used its register's range); p itself must be u32(p)
    return { index: index === p ? zx(p) : index, scale, disp: disp + offset };
  }
  /** x + k computed in 64 bits on a sign-extended x (an i32 add held sign-extended, without signed wrap) */
  function addConst64(b: B, wx: V, x: V, k: number): V {
    // fold into a single-use lea of 64 bits: that one is held sign-extended too (an i32 is never otherwise a 64-bit lea)
    if (wx.uses.length === 1 && (x.kind === 'lea' || x.kind === 'leai') && x.attrs.w === 64 && fitsI32(x.attrs.disp + (k | 0))) {
      const disp = x.attrs.disp + (k | 0);
      return x.kind === 'lea' ? b.lea(x.args[0], x.args[1], { w: 64, scale: x.attrs.scale, disp }) : b.leai(x.args[0], { w: 64, disp });
    }
    return b.leai(x, { w: 64, disp: k | 0 });
  }

  /** compares a branch does again (with the flags it sets) when their value is used elsewhere too */
  const REDO = new Set(['setcc', 'setcci', 'settest', 'ovf']);

  // ------------------------------------------------------------------ control
  op('arg', (v, b) => {
    const [p] = b.params(b.current, 1);
    ARG_CLASS.set(p, clsOfType(ARG_TYPE.get(v)));
    return p;
  });
  op('jump', (v, b, args, bmap) => void b.jump(edges(v, args, bmap)[0]));
  op('br', (v, b, args, bmap) => {
    const [t, e] = edges(v, args, bmap);
    const c = v.arg(0);
    const lc = args[0];
    // a compare is done again by the branch, also when its value has other uses or comes from another block: cmp and
    // a branch on the flags, not setcc, movzx, test and a branch (the compare's operands dominate it, so they are
    // available here; the setcc stays for its other uses, or dce removes it)
    const fuse = (c.uses.length === 1 && c.block === v.block) || REDO.has(lc.kind);
    if (fuse && lc.kind === 'setcc') b.branch('brc', [...lc.args], [t, e], { w: lc.attrs.w, cc: lc.attrs.cc });
    else if (fuse && lc.kind === 'setcci') b.branch('brci', [...lc.args], [t, e], { w: lc.attrs.w, cc: lc.attrs.cc, imm: lc.attrs.imm });
    else if (fuse && lc.kind === 'settest') b.branch('brt', [...lc.args], [t, e], { w: lc.attrs.w, cc: lc.attrs.cc });
    else if (fuse && lc.kind === 'fsetcc') b.branch('brf', [...lc.args], [t, e], { w: lc.attrs.w, cc: lc.attrs.cc });
    else if (fuse && lc.kind === 'ovf') b.branch('bro', [...lc.args], [t, e], { ...lc.attrs });
    else if (fuse && lc.kind === 'inbounds') {
      b.branch('brinb', [...lc.args], [t, e], { end: lc.attrs.end, disp: lc.attrs.disp, scale: lc.attrs.scale });
      // the test is the branch's own now; the value (an op with an effect, which dce keeps) would compute it again
      lc.erase();
    }
    else b.branch('brt', [lc], [t, e], { w: 32, cc: 'ne' });
  });
  op('switch', (v, b, args, bmap) => {
    const es = edges(v, args, bmap);
    const cases: number[] = v.attrs.cases;
    b.switch(args[0], cases.map((k, i) => [k, es[i]]), es[es.length - 1]);
  });
  // computed goto, in a program whose Mid has it (mid's goto.ts)
  if ((source as any).ops().has('goto')) {
    op('goto', (v, b, args, bmap) => void b.branch('jreg', [args[0]], edges(v, args, bmap), { cases: v.attrs.cases }));
    op('goto.label', (v, b) => b.codeaddr({ case: v.attrs.case }));
  }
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
  // a negative constant held sign-extended: a 64-bit mov of the sign-extended immediate
  op('i32.const', (v, b) => ((v.attrs.value | 0) < 0 && sxOf(v) ? b.imm({ w: 64, value: BigInt(v.attrs.value | 0) }) : b.imm({ w: 32, value: v.attrs.value })));
  op('i64.const', (v, b) => b.imm({ w: 64, value: BigInt.asIntN(64, v.attrs.value) }));
  op('f32.const', (v, b) => b.fimm({ w: 32, bits: v.attrs.bits }));
  op('f64.const', (v, b) => b.fimm({ w: 64, bits: v.attrs.bits }));

  // ------------------------------------------------------------------ integers
  for (const [names, w] of [
    [I32_BIN, 32],
    [I64_BIN, 64],
  ] as const) {
    for (const n of names) {
      const o = n.slice(4);
      op(n, (v, b, [x, y]) => {
        const kx = immOf(v.arg(0)),
          ky = immOf(v.arg(1));
        // held sign-extended (x64/forms.ts): 64-bit arithmetic on sign-extended operands, exact since it cannot wrap
        if (w === 32 && (o === 'add' || o === 'sub') && sxOf(v)) {
          if (o === 'sub') return ky !== null && (ky | 0) !== -2147483648 ? b.leai(x, { w: 64, disp: -(ky | 0) }) : b.alu(x, y, { w: 64, o: 'sub' });
          if (kx !== null && ky === null) return addConst64(b, v.arg(1), y, kx);
          if (ky !== null) return addConst64(b, v.arg(0), x, ky);
          return b.lea(x, y, { w: 64, scale: 1, disp: 0 });
        }
        switch (o) {
          case 'add': {
            if (kx !== null && ky === null) return addConst(b, v.arg(1), y, kx, w);
            if (ky !== null) return addConst(b, v.arg(0), x, ky, w);
            // x + (y << 1..3): a scaled index
            const sy = scaled(v.arg(1), y),
              sx = scaled(v.arg(0), x);
            if (sy) return b.lea(x, sy.args[0], { w, scale: 1 << sy.attrs.imm, disp: 0 });
            if (sx) return b.lea(y, sx.args[0], { w, scale: 1 << sx.attrs.imm, disp: 0 });
            return b.lea(x, y, { w, scale: 1, disp: 0 });
          }
          case 'sub':
            if (ky !== null && ky !== -2147483648) return b.leai(x, { w, disp: -ky });
            return b.alu(x, y, { w, o: 'sub' });
          case 'mul':
            if (ky !== null) return b.imuli(x, { w, imm: ky });
            if (kx !== null) return b.imuli(y, { w, imm: kx });
            return b.alu(x, y, { w, o: 'imul' });
          case 'and':
          case 'or':
          case 'xor':
            if (ky !== null) return b.alui(x, { w, o: o, imm: ky });
            if (kx !== null) return b.alui(y, { w, o: o, imm: kx });
            return b.alu(x, y, { w, o: o });
          case 'shl':
          case 'shr_s':
          case 'shr_u':
          case 'rotl':
          case 'rotr': {
            const sop = { shl: 'shl', shr_s: 'sar', shr_u: 'shr', rotl: 'rol', rotr: 'ror' }[o]!;
            if (ky !== null) return b.shifti(x, { w, o: sop, imm: ky & (w - 1) });
            return b.shift(x, fixed(b, y, 'rcx'), { w, o: sop });
          }
          case 'div_s':
          case 'div_u':
          case 'rem_s':
          case 'rem_u': {
            const signed = o.endsWith('_s'),
              rem = o.startsWith('rem');
            const d = b.div(fixed(b, x, 'rax'), y, { w, signed, rem });
            tk.regs.set(d, rem ? 'rdx' : 'rax');
            return b.copy(d);
          }
        }
        throw new Error(`select: ${n}`);
      });
    }
  }
  for (const [names, w] of [
    [I32_UN, 32],
    [I64_UN, 64],
  ] as const)
    for (const n of names) op(n, (v, b, [x]) => b.un(x, { w, o: { clz: 'lzcnt', ctz: 'tzcnt', popcnt: 'popcnt' }[n.slice(4)]! }));
  // the high multiplies: rdx of mul or imul's 128-bit product
  for (const signed of [false, true])
    op(`i64.mulh_${signed ? 's' : 'u'}`, (v, b, [x, y]) => {
      const d = b.mulh(fixed(b, x, 'rax'), y, { signed });
      tk.regs.set(d, 'rdx');
      return b.copy(d);
    });
  // the overflow predicates: a branch on one fuses it (bro, above); as a value, the operation and seto
  for (const o of ['add', 'sub', 'mul'])
    op(`i32.${o}_overflow`, (v, b, [x, y]) => {
      const kx = immOf(v.arg(0)),
        ky = immOf(v.arg(1));
      if (ky !== null) return b.ovf(x, { w: 32, o, imm: ky });
      if (kx !== null && o !== 'sub') return b.ovf(y, { w: 32, o, imm: kx });
      return b.ovf(x, y, { w: 32, o });
    });
  op('i32.eqz', (v, b, [x]) => b.settest(x, { w: 32, cc: 'e' }));
  op('i64.eqz', (v, b, [x]) => b.settest(x, { w: 64, cc: 'e' }));
  for (const [names, w] of [
    [I32_REL, 32],
    [I64_REL, 64],
  ] as const)
    for (const n of names) {
      const cc = ICC[n.slice(4)];
      op(n, (v, b, [x, y]) => {
        const kx = immOf(v.arg(0)),
          ky = immOf(v.arg(1));
        if (ky !== null) return b.setcci(x, { w, cc, imm: ky });
        if (kx !== null) return b.setcci(y, { w, cc: SWAP[cc], imm: kx });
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
    for (const n of names)
      op(n, (v, b, [x, y]) => {
        const o = n.slice(4);
        // a constant operand of add, sub, mul, div is read from the constant pool
        const isConst = (u: V) => u.kind === 'f32.const' || u.kind === 'f64.const';
        if (o === 'add' || o === 'sub' || o === 'mul' || o === 'div') {
          if (isConst(v.arg(1))) return b.fopc(x, { w, o, bits: v.arg(1).attrs.bits });
          if ((o === 'add' || o === 'mul') && isConst(v.arg(0))) return b.fopc(y, { w, o, bits: v.arg(0).attrs.bits });
        }
        return b.fop(x, y, { w, o });
      });
  for (const [names, w] of [
    [F32_UN, 32],
    [F64_UN, 64],
  ] as const)
    for (const n of names) {
      const o = n.slice(4);
      const mode = { nearest: 0, floor: 1, ceil: 2, trunc: 3 }[o as 'nearest'];
      op(n, (v, b, [x]) => (mode !== undefined ? b.fround(x, { w, mode }) : b.fun(x, { w, o: o })));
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
    const w = widthOf(v.type);
    if (cls === 'x') return b.fsel(y, x, c, { w });
    // the compare is done again at the cmov (as for branches above): cmp + cmov, not setcc, movzx, test and cmov
    if (c.kind === 'setcc') return b.cmovc(y, x, c.args[0], c.args[1], { w, cw: c.attrs.w, cc: c.attrs.cc });
    if (c.kind === 'setcci') return b.cmovci(y, x, c.args[0], { w, cw: c.attrs.w, cc: c.attrs.cc, imm: c.attrs.imm });
    if (c.kind === 'settest') return b.cmovci(y, x, c.args[0], { w, cw: c.attrs.w, cc: c.attrs.cc, imm: 0 });
    return b.cmov(y, x, c, { w });
  });

  // ------------------------------------------------------------------ memory
  for (const n of LOADS)
    op(n, (v, b, [p]) => {
      const m = memOperand(b, p, v.attrs.offset);
      return b.load(m.index, { ty: LOAD_KIND[n], disp: m.disp, scale: m.scale });
    });
  // an integer constant that fits an immediate is stored as one (mov BYTE PTR [m], 0), cut to the store's width
  const IMM_STORE: Record<string, (k: number) => number> = { '8': k => k & 0xff, '16': k => k & 0xffff, '32': k => k | 0, '64': k => k };
  for (const n of STORES)
    op(n, (v, b, [p, x]) => {
      const m = memOperand(b, p, v.attrs.offset);
      const k = immOf(v.arg(1)),
        cut = IMM_STORE[STORE_KIND[n]];
      if (k !== null && cut) b.storei(m.index, { ty: STORE_KIND[n], disp: m.disp, scale: m.scale, imm: cut(k) });
      else b.store(m.index, x, { ty: STORE_KIND[n], disp: m.disp, scale: m.scale });
    });
  // a check's index, like an access's: u32(p) = index*scale + disp exactly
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
  op('memory.size', (v, b) => b.shifti(b.gget({ off: CTX.memsize, ty: 'i64', ind: false }), { w: 64, o: 'shr', imm: 16 }));
  op('memory.grow', (v, b, [n]) => rtcall(b, 'ctkw_memory_grow', [n], 'g'));
  op('memory.fill', (v, b, args) => void rtcall(b, 'ctkw_memory_fill', args, ''));
  op('memory.copy', (v, b, args) => void rtcall(b, 'ctkw_memory_copy', args, ''));
  op('memory.init', (v, b, args) => void rtcall(b, 'ctkw_memory_init', [b.imm({ w: 32, value: v.attrs.data }), ...args], ''));
  op('data.drop', (v, b) => void rtcall(b, 'ctkw_data_drop', [b.imm({ w: 32, value: v.attrs.data })], ''));

  // ------------------------------------------------------------------ globals
  // a v128 global's slot always holds a pointer to its value, defined or imported (runtime.c instantiate)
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
    // result i of a call is at the word after those of the results before it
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
  const tailIndirect = (v: V, b: B, args: V[]): void => {
    const { sig, table } = v.attrs;
    if (ctx.entries.jumps) {
      const via = ctx.entries.codes!.through(table, sig, mostOf(v.args[v.args.length - 1]));
      transfers.set(v.block!, out => out.tailjmpr(...callArgs(out, args.slice(0, -1), meta.types[sig], args[args.length - 1], true), { sig, table, ...via }));
      return;
    }
    const adapter = b.symaddr({ sym: ctx.entries.indirect(v.fn.meta.index as number, sig) });
    const slots = rtcall(b, 'ctkw_tail_indirect', [imm32(b, table), imm32(b, sig), args[args.length - 1], adapter], 'g')!;
    tailArgs(b, slots, args.slice(0, -1), meta.types[sig].params);
  };
  op('tail.call_indirect', (v, b, args) => tailIndirect(v, b, args));
  // tail calls by address (mid's goto.ts). Without a code table for them, the address of element i is i
  if ((source as any).ops().has('tail.goto')) {
    op('tail.label', (v, b, [i]) => {
      const via = ctx.entries.jumps ? ctx.entries.codes!.label(v.attrs.table, v.attrs.sig) : null;
      return via ? b.codeof(i, via) : b.ext(i, { o: 'u32' });
    });
    op('tail.goto', (v, b, args) => {
      const { sig, table } = v.attrs, x = args[args.length - 1];
      if (!ctx.entries.jumps) return tailIndirect(v, b, args);
      const addr = !!ctx.entries.codes!.of(table, sig);
      transfers.set(v.block!, out => out.tailjmpr(...callArgs(out, args.slice(0, -1), meta.types[sig], x, true), { sig, table, ...(addr ? { addr } : {}) }));
    });
  }
  op('table.get', (v, b, [i]) => rtcall(b, 'ctkw_table_get', [imm32(b, v.attrs.table), i], 'g'));
  op('table.set', (v, b, [i, r]) => void rtcall(b, 'ctkw_table_set', [imm32(b, v.attrs.table), i, r], ''));
  op('table.size', (v, b) => rtcall(b, 'ctkw_table_size', [imm32(b, v.attrs.table)], 'g'));
  op('table.grow', (v, b, [r, n]) => rtcall(b, 'ctkw_table_grow', [imm32(b, v.attrs.table), r, n], 'g'));
  op('table.fill', (v, b, [i, r, n]) => void rtcall(b, 'ctkw_table_fill', [imm32(b, v.attrs.table), i, r, n], ''));
  op('table.copy', (v, b, args) => void rtcall(b, 'ctkw_table_copy', [imm32(b, v.attrs.dst), imm32(b, v.attrs.src), ...args], ''));
  op('table.init', (v, b, args) => void rtcall(b, 'ctkw_table_init', [imm32(b, v.attrs.table), imm32(b, v.attrs.elem), ...args], ''));
  op('elem.drop', (v, b) => void rtcall(b, 'ctkw_elem_drop', [imm32(b, v.attrs.elem)], ''));
  op('ref.null', (v, b) => b.imm({ w: 64, value: 0n }));
  op('ref.is_null', (v, b, [x]) => b.settest(x, { w: 64, cc: 'e' }));
  op('ref.func', (v, b) => {
    const f = v.attrs.func;
    ctx.entries.reference(f);
    if (f < layout.nImportFuncs) return b.gget({ off: layout.importFunc(f), ty: 'i64', ind: false });
    return b.ctxaddr({ off: layout.funcObj(f) });
  });

  // ------------------------------------------------------------------ SIMD (x64/simd.ts has the code of each instruction)
  const vop = (b: B, simd: string, args: V[], at: Record<string, unknown> = {}): V => b.vop(...args, { simd, ...at });
  op('v128.const', (v, b) => vop(b, 'v128.const', [], { bytes: [...v.attrs.value] }));
  for (const k of ['v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero'])
    op(k, (v, b, [p]) => {
      const m = memOperand(b, p, v.attrs.offset);
      return b.vload(m.index, { simd: simdName(v.kind, v.attrs), disp: m.disp, scale: m.scale });
    });
  op('v128.load_lane', (v, b, [p, x]) => {
    const m = memOperand(b, p, v.attrs.offset);
    return b.vload(m.index, x, { simd: simdName(v.kind, v.attrs), disp: m.disp, scale: m.scale, lane: v.attrs.lane });
  });
  op('v128.store', (v, b, [p, x]) => {
    const m = memOperand(b, p, v.attrs.offset);
    b.vstore(m.index, x, { simd: 'v128.store', disp: m.disp, scale: m.scale });
  });
  op('v128.store_lane', (v, b, [p, x]) => {
    const m = memOperand(b, p, v.attrs.offset);
    b.vstore(m.index, x, { simd: simdName(v.kind, v.attrs), disp: m.disp, scale: m.scale, lane: v.attrs.lane });
  });
  op('v128.splat', (v, b, [x]) => vop(b, simdName(v.kind, v.attrs), [x]));
  op('v128.extract_lane', (v, b, [x]) => {
    // a float's lane 0 is the scalar as it is (what lies above it does not matter): a copy the allocator may remove
    if ((v.attrs.shape === 'f32x4' || v.attrs.shape === 'f64x2') && v.attrs.lane === 0) return b.copy(x);
    return vop(b, simdName(v.kind, v.attrs), [x], { lane: v.attrs.lane });
  });
  op('v128.replace_lane', (v, b, [x, y]) => vop(b, simdName(v.kind, v.attrs), [x, y], { lane: v.attrs.lane }));
  op('v128.shuffle', (v, b, [x, y]) => {
    // one operand when only one is read (both the same value, or every index on one side): its indices below 16
    const lanes: number[] = [...v.attrs.lanes];
    if (v.arg(0) === v.arg(1)) return vop(b, 'i8x16.shuffle', [x], { lanes: lanes.map(l => l % 16) });
    if (lanes.every(l => l < 16)) return vop(b, 'i8x16.shuffle', [x], { lanes });
    if (lanes.every(l => l >= 16)) return vop(b, 'i8x16.shuffle', [y], { lanes: lanes.map(l => l - 16) });
    return vop(b, 'i8x16.shuffle', [x, y], { lanes });
  });
  op('v128.bitselect', (v, b, args) => vop(b, 'v128.bitselect', args));
  for (const k of ['v128.unop', 'v128.binop', 'v128.compare', 'v128.test']) op(k, (v, b, args) => vop(b, simdName(v.kind, v.attrs), args));
  op('v128.shift', (v, b, [x, n]) => {
    const k = immOf(v.arg(1));
    return k !== null ? vop(b, simdName(v.kind, v.attrs), [x], { imm: k }) : vop(b, simdName(v.kind, v.attrs), [x, n]);
  });

  return {
    run(mod: ModuleOf<MidIR>): Module<any> {
      const out = L.run(mod) as Module<any>;
      for (const f of out.fns) {
        finishFunction(f, mod.fn(f.name));
        f.meta.tailBytes = ctx.entries.outgoing.get(f.meta.index as number) ?? 0;
      }
      if (ctx.fold !== false) out.apply(foldLoads);
      out.apply(tk.std.dce);
      return out;
    },
  };
}

/** parameters and returns with the calling convention (see the file's header) */
function finishFunction(f: Fn<any>, src: Fn<any>): void {
  const t: FuncType = { params: src.meta.params, results: src.meta.results };
  f.meta.index = src.meta.index;
  f.meta.type = t;
  // a function with v128 values spills xmm registers whole and keeps xmm14 as a second scratch (x64/module.ts)
  f.meta.v128 = [...t.params, ...t.results].includes('v128') || (src.values() as V[]).some(v => v.type === 'v128' || v.kind.startsWith('v128.'));
  const entry = f.entry;
  const first = entry.values()[0] as V;
  const b = f.builder(first) as unknown as B;
  let gi = 0,
    xi = 0,
    k = 0;
  let sret: V | null = null;
  const regs: [V, string, string][] = [];
  if (resultsInMemory(t)) regs.push([null as unknown as V, INT_ARGS[gi++], 'g']);
  const locs: (string | number)[] = t.params.map(ty => {
    const cls = clsOfType(ty);
    if (cls === 'g' && gi < INT_ARGS.length) return INT_ARGS[gi++];
    if (cls === 'x' && xi < FLOAT_ARGS.length) return FLOAT_ARGS[xi++];
    return (k += wordsOf(ty)) - wordsOf(ty);
  });
  // the registers first (all precolored at the entry), then their copies
  const entries = locs.map((l, i) => {
    if (typeof l !== 'string') return null;
    const e = b.inreg({ r: l, cls: clsOfType(t.params[i]) });
    tk.regs.set(e, l);
    return e;
  });
  const sretEntry = regs.length ? b.inreg({ r: 'rdi', cls: 'g' }) : null;
  if (sretEntry) tk.regs.set(sretEntry, 'rdi');
  if (sretEntry) sret = b.copy(sretEntry);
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
      r.setArg(0, fixed(rb, r.args[0], clsOfType(t.results[0]) === 'g' ? 'rax' : 'xmm0'));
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
