// rv32/select.ts — instruction selection: the legalized IR (wasm-rv32, legal/) to the RV32 machine IR, with
// tk.lower, one case per legal op.
//
// What it does beyond one op for one op:
//   - immediates: an i32 constant operand that fits 12 bits goes into the instruction (addi, andi, slli, slti, …);
//   - a compare used only by the branch, select or trap_if right after it is fused with it (brc/brc0, selcc,
//     trapcc/trapcc0); `i32.eqz` feeding a branch is `beqz`; the compare's own value, unused then, is removed by dce;
//   - fixed registers as precolored copies: call arguments and results (the internal convention, below);
//   - loads and stores address [s11 + index + offset]; the bounds check is `memcheck`, selected from the IR's
//     `mem.check` and `mem.checks` (opt/checks.ts), and `mem.inbounds` (a versioned loop's test) is `inbounds`.
//     Without the bounds-check optimization every access must follow a mem.check that covers it in the same block
//     (the bounds legalization always puts one right before): an access without one is a compile error, so a missing
//     check cannot go unnoticed. With it, accesses rely on checks elsewhere (dominating, merged, or a versioned loop's
//     test), and the interpreter's strict mode checks the passes instead (`npm run spec:rv32`). A check of a constant
//     address whose access ends inside the memory's declared minimum is dropped (memory only grows);
//   - an address x + c (an add of a constant) folds into the access: the access addresses [s11 + x + (c + offset)]
//     when c + offset fits the 12-bit immediate. That is exact on RV32, whose address arithmetic wraps modulo 2^32
//     as i32.add does: s11 + u32(x + c) + offset and s11 + x + c + offset are the same 32-bit address. A check of
//     x + c becomes a check of x with the item (c, offset + bytes) (`memcheck`'s items: u32(x + c) + end <= memsize,
//     tested fast as u32(x) + max(c + end) <= memsize), so the add itself is left without uses;
//   - values with several results (pair.load, global.get_pair, global.get_v128, calls and helpers with several
//     results) lower to one carrier value; their parts are recorded and `proj` picks them.
// The internal calling convention (abi.ts header): ilp32f's assignment over the legalized values — i32 and references
// in a0-a7, f32 in fa0-fa7, the rest in 4-byte stack words — for arguments and results alike. After the lowering,
// `finishFunction` puts the parameters (precolored registers or incoming stack words, copied at the top of the entry
// block) and the returns (precolored copies of the results, and stores of the results that do not fit in registers).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Module } from '@go-go-golems/compiler-toolkit';
import { WasmRv32 } from './legal/ir.ts';
import { UnsupportedError } from '@go-go-golems/ctk-mid';
import type { ModuleMeta } from '@go-go-golems/ctk-mid';
import { mostOf } from '../common/tables.ts';
import type { CodeTables } from '../common/tables.ts';
import { CTX32, RT, TRAP } from './abi.ts';
import type { Layout32 } from './abi.ts';
import { ARG_CLASS, FARGS, RV32, XARGS, clsOf } from './ir.ts';
import type { Cls } from './ir.ts';

type V = AnyValue;
type B = AnyBuilder;
type BMap = Map<Block<any>, Block<any>>;

/** the register class of a legalized value's type */
export const clsOfType = (t: string | undefined): Cls => (t === 'f32' ? 'f' : 'x');
const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;

/** where the values of a list go under the internal convention: a register name, or a stack word index */
export function assign(classes: readonly Cls[]): (string | number)[] {
  let xi = 0,
    fi = 0,
    k = 0;
  return classes.map(c => {
    if (c === 'x' && xi < XARGS.length) return XARGS[xi++];
    if (c === 'f' && fi < FARGS.length) return FARGS[fi++];
    return k++;
  });
}

/** the classes of a `ty` attribute (comma-separated legal result types, '' for none) */
export const tyClasses = (ty: string): Cls[] => (ty === '' ? [] : ty.split(',').map(clsOfType));

/** a precolored copy of x in register r */
function fixed(b: B, x: V, r: string): V {
  const c = b.copy(x);
  tk.regs.set(c, r);
  return c;
}

const TRAP_CODE: Record<string, number> = {
  'integer divide by zero': TRAP.divByZero,
  'integer overflow': TRAP.overflow,
  'invalid conversion to integer': TRAP.invalidConversion,
  unreachable: TRAP.unreachable,
};

const CC: Record<string, string> = {
  eq: 'eq', ne: 'ne', lt_s: 'lt', lt_u: 'ltu', gt_s: 'gt', gt_u: 'gtu', le_s: 'le', le_u: 'leu', ge_s: 'ge', ge_u: 'geu',
};
/** the condition with the operands swapped */
export const SWAP: Record<string, string> = { eq: 'eq', ne: 'ne', lt: 'gt', gt: 'lt', le: 'ge', ge: 'le', ltu: 'gtu', gtu: 'ltu', leu: 'geu', geu: 'leu' };
/** conditions setcci has (with a 12-bit immediate) */
const CCI = new Set(['eq', 'ne', 'lt', 'ltu', 'ge', 'geu']);
/** conditions against zero that brc0/trapcc0 have */
const CC0 = new Set(['eq', 'ne', 'lt', 'ge', 'gt', 'le']);

const LOAD_TY: Record<string, string> = {
  'i32.load': 'w', 'f32.load': 'fw', 'i32.load8_s': 'b', 'i32.load8_u': 'bu', 'i32.load16_s': 'h', 'i32.load16_u': 'hu',
};
const STORE_TY: Record<string, string> = { 'i32.store': 'w', 'f32.store': 'fw', 'i32.store8': 'b', 'i32.store16': 'h' };
const ACCESS_BYTES: Record<string, number> = { w: 4, fw: 4, h: 2, hu: 2, b: 1, bu: 1 };

const RM_CODE: Record<string, number> = { rne: 0, rtz: 1, rdn: 2, rup: 3, rmm: 4 };

export interface SelectContext {
  meta: ModuleMeta;
  layout: Layout32;
  /** the assembler symbol of function index i (defined functions only) */
  sym(i: number): string;
  /** how indirect tail calls find their targets */
  codes: CodeTables;
  /** memory 0's declared minimum in bytes (0 without a memory) */
  minBytes: number;
  /** the bounds-check optimization ran (opt/checks.ts): an access need not have its check in its block */
  checkOpt?: boolean;
  /** fold x + c into accesses and checks (default true) */
  fold?: boolean;
}

/** the selection, for one module */
export function makeSelect(ctx: SelectContext) {
  const { meta, layout } = ctx;
  const L = tk.lower(WasmRv32, RV32, 'select-rv32');
  const op = (names: readonly string[] | string, f: (v: V, b: B, args: V[], bmap: BMap) => V | void | undefined) => {
    for (const n of typeof names === 'string' ? [names] : names) L.op(n, f);
  };
  /** the parts of lowered values with several results */
  const parts = new Map<V, V[]>();
  /** the bounds checks seen in the current block: address value → covered [offset, offset + bytes) ranges */
  let checkBlock: unknown = null;
  let checks = new Map<V, [number, number][]>();
  const covered = (v: V, p: V, offset: number, bytes: number) => {
    if (v.block !== checkBlock) return false;
    return (checks.get(p) ?? []).some(([o, n]) => o <= offset && offset + bytes <= o + n);
  };

  const imm = (v: V): number | null => (v.kind === 'i32.const' ? v.attrs.value : null);
  const imm12 = (v: V): number | null => {
    const k = imm(v);
    return k !== null && fits12(k) ? k : null;
  };
  /** whether the source value c is read only by v, right where v is (so its machine value can be fused into v's) */
  const fusable = (c: V, v: V) => c.uses.length === 1 && c.block === v.block;

  // ------------------------------------------------------------------ calls
  /** a call: arguments to their places, the call, its results copied out of theirs; returns [call, results] */
  function call(b: B, kind: string, attrs: Record<string, unknown>, args: V[], argCls: Cls[], resCls: Cls[], index?: V): [V, V[]] {
    const locs = assign(argCls);
    locs.forEach((l, i) => typeof l === 'number' && b.outarg(args[i], { k: l }));
    const regs: V[] = index ? [index] : [];
    locs.forEach((l, i) => typeof l === 'string' && regs.push(fixed(b, args[i], l)));
    const c = b[kind](...regs, attrs);
    const rl = assign(resCls);
    // the registers first, right after the call (their values are there from the call on), then the stack words
    const raw: V[] = [];
    rl.forEach((l, i) => {
      if (typeof l !== 'string') return;
      const r = b.resreg({ r: l, cls: resCls[i] });
      tk.regs.set(r, l);
      raw[i] = r;
    });
    rl.forEach((l, i) => typeof l === 'number' && (raw[i] = b.resload({ k: l, cls: resCls[i] })));
    return [c, raw.map((r, i) => (typeof rl[i] === 'string' ? b.copy(r) : r))];
  }
  /** the value of a call: its one result, or a carrier whose parts proj picks */
  function callValue(c: V, results: V[]): V {
    if (results.length === 1) return results[0];
    parts.set(c, results);
    return c;
  }
  /** a runtime function: ilp32f, the context's address first; one i32 result if `res` */
  function rt(b: B, sym: string, args: V[], res: boolean): V | undefined {
    const all = [b.ctxaddr({ off: 0 }), ...args];
    const [, r] = call(b, 'call', { sym }, all, all.map(() => 'x' as Cls), res ? ['x'] : []);
    return res ? r[0] : undefined;
  }
  const li = (b: B, k: number) => b.li({ value: k | 0 });

  // ------------------------------------------------------------------ control
  op('arg', (v, b) => {
    const [p] = b.params(b.current, 1);
    ARG_CLASS.set(p, clsOfType(v.type));
    return p;
  });
  const edges = (v: V, args: V[], bmap: BMap) => {
    let at = v.own.length;
    return (v.edges as { block: Block<any>; args: V[] }[]).map(e => bmap.get(e.block)!.to(...args.slice(at, (at += e.args.length))));
  };
  op('jump', (v, b, args, bmap) => void b.jump(edges(v, args, bmap)[0]));
  op('br', (v, b, args, bmap) => {
    const es = edges(v, args, bmap);
    const c = v.arg(0);
    const lc = args[0];
    if (fusable(c, v)) {
      if (lc.kind === 'setcc') return void b.branch('brc', [...lc.args], es, { cc: lc.attrs.cc });
      if (lc.kind === 'setcci') {
        if (lc.attrs.imm === 0 && CC0.has(lc.attrs.cc)) return void b.branch('brc0', [lc.args[0]], es, { cc: lc.attrs.cc });
        return void b.branch('brc', [lc.args[0], li(b, lc.attrs.imm)], es, { cc: lc.attrs.cc });
      }
      if (lc.kind === 'un' && (lc.attrs.o === 'seqz' || lc.attrs.o === 'snez'))
        return void b.branch('brc0', [lc.args[0]], es, { cc: lc.attrs.o === 'seqz' ? 'eq' : 'ne' });
    }
    b.branch('brc0', [lc], es, { cc: 'ne' });
  });
  op('switch', (v, b, args, bmap) => {
    const es = edges(v, args, bmap);
    const cases: number[] = v.attrs.cases;
    b.switch(args[0], cases.map((k, i) => [k, es[i]]), es[es.length - 1]);
  });
  op('goto', (v, b, args, bmap) => void b.branch('jreg', [args[0]], edges(v, args, bmap), { cases: v.attrs.cases }));
  op('goto.label', (v, b) => b.codeaddr({ case: v.attrs.case }));
  // tail calls: a tail.call and the ret after it are one terminator, which has the arguments in their registers
  const transfers = new Map<object, (b: B) => void>();
  op('ret', (v, b, args) => {
    const transfer = transfers.get(v.block!);
    if (transfer) transfer(b);
    else b.ret(...args);
  });
  op(['unreachable', 'trap'], (v, b) => void b.trapc({ code: TRAP.unreachable }));
  op('trap_if', (v, b, [lc]) => {
    const code = TRAP_CODE[v.attrs.msg];
    if (code === undefined) throw new Error(`select-rv32: trap_if with an unknown message "${v.attrs.msg}"`);
    const c = v.arg(0);
    if (fusable(c, v)) {
      if (lc.kind === 'setcc') return void b.trapcc(lc.args[0], lc.args[1], { cc: lc.attrs.cc, code });
      if (lc.kind === 'setcci' && lc.attrs.imm === 0 && CC0.has(lc.attrs.cc)) return void b.trapcc0(lc.args[0], { cc: lc.attrs.cc, code });
      if (lc.kind === 'un' && (lc.attrs.o === 'seqz' || lc.attrs.o === 'snez'))
        return void b.trapcc0(lc.args[0], { cc: lc.attrs.o === 'seqz' ? 'eq' : 'ne', code });
    }
    b.trapcc0(lc, { cc: 'ne', code });
  });

  // ------------------------------------------------------------------ constants
  op('i32.const', (v, b) => li(b, v.attrs.value));
  op('f32.const', (v, b) => b.fli({ bits: v.attrs.bits | 0 }));

  // ------------------------------------------------------------------ integers
  /** x cc y as a value (0 or 1) */
  function compare(b: B, cc: string, x: V, y: V, kx: number | null, ky: number | null): V {
    if (ky === null && kx !== null) return compare(b, SWAP[cc], y, x, ky, kx);
    if (ky !== null && CCI.has(cc)) {
      if (ky === 0 && cc === 'eq') return b.un(x, { o: 'seqz' });
      if (ky === 0 && cc === 'ne') return b.un(x, { o: 'snez' });
      return b.setcci(x, { cc, imm: ky });
    }
    return b.setcc(x, y, { cc });
  }
  const ALU: Record<string, string> = {
    'i32.add': 'add', 'i32.sub': 'sub', 'i32.mul': 'mul', 'i32.and': 'and', 'i32.or': 'or', 'i32.xor': 'xor',
    'i32.shl': 'sll', 'i32.shr_s': 'sra', 'i32.shr_u': 'srl',
    'rv.mulh': 'mulh', 'rv.mulhu': 'mulhu', 'rv.div': 'div', 'rv.divu': 'divu', 'rv.rem': 'rem', 'rv.remu': 'remu',
  };
  const IMM_FORM: Record<string, string> = { add: 'addi', and: 'andi', or: 'ori', xor: 'xori', sll: 'slli', sra: 'srai', srl: 'srli' };
  const COMMUTES = new Set(['add', 'and', 'or', 'xor', 'mul', 'mulh', 'mulhu']);
  const ZERO_ID = new Set(['add', 'sub', 'or', 'xor']);
  for (const [n, o] of Object.entries(ALU))
    op(n, (v, b, [x, y]) => {
      const kx = imm12(v.arg(0)),
        ky = imm12(v.arg(1));
      if (o === 'sll' || o === 'sra' || o === 'srl') {
        const k = imm(v.arg(1));
        if (k !== null) return (k & 31) === 0 ? b.copy(x) : b.alui(x, { o: IMM_FORM[o], imm: k & 31 });
        return b.alu(x, y, { o });
      }
      // x + 0, x - 0, x | 0, x ^ 0 (the i64 legalization makes these from constants with a zero half)
      if (ky === 0 && ZERO_ID.has(o)) return b.copy(x);
      if (kx === 0 && ZERO_ID.has(o) && o !== 'sub') return b.copy(y);
      if (o === 'sub' && ky !== null && fits12(-ky)) return b.alui(x, { o: 'addi', imm: -ky });
      if (IMM_FORM[o] && ky !== null) return b.alui(x, { o: IMM_FORM[o], imm: ky });
      if (IMM_FORM[o] && COMMUTES.has(o) && kx !== null) return b.alui(y, { o: IMM_FORM[o], imm: kx });
      return b.alu(x, y, { o });
    });
  for (const o of ['rotl', 'rotr'])
    op(`i32.${o}`, (v, b, [x, y]) => {
      const k = imm(v.arg(1));
      if (k !== null) return (k & 31) === 0 ? b.copy(x) : b.roti(x, { o, imm: k & 31 });
      return b.rot(x, y, { o });
    });
  op('i32.eqz', (v, b, [x]) => b.un(x, { o: 'seqz' }));
  for (const [w, cc] of Object.entries(CC))
    op(`i32.${w}`, (v, b, [x, y]) => compare(b, cc, x, y, imm12(v.arg(0)), imm12(v.arg(1))));
  op('i32.extend8_s', (v, b, [x]) => b.un(x, { o: 'sext8' }));
  op('i32.extend16_s', (v, b, [x]) => b.un(x, { o: 'sext16' }));
  op('i32.reinterpret_f32', (v, b, [x]) => b.fmvxw(x));
  op('f32.reinterpret_i32', (v, b, [x]) => b.fmvwx(x));

  // ------------------------------------------------------------------ single precision
  const FOP: Record<string, string> = {
    'f32.add': 'fadd', 'f32.sub': 'fsub', 'f32.mul': 'fmul', 'f32.div': 'fdiv', 'rv.fmin.s': 'fmin', 'rv.fmax.s': 'fmax',
    'rv.fsgnj.s': 'fsgnj', 'rv.fsgnjn.s': 'fsgnjn', 'rv.fsgnjx.s': 'fsgnjx',
  };
  for (const [n, o] of Object.entries(FOP)) op(n, (v, b, [x, y]) => b.fop(x, y, { o }));
  op('f32.sqrt', (v, b, [x]) => b.fsqrt(x));
  for (const o of ['feq', 'flt', 'fle']) op(`rv.${o}.s`, (v, b, [x, y]) => b.fcmp(x, y, { o }));
  for (const o of ['fcvt.w.s', 'fcvt.wu.s'])
    op(`rv.${o}`, (v, b, [x]) => {
      const rm = RM_CODE[v.attrs.rm];
      if (rm === undefined) throw new Error(`select-rv32: rounding mode ${v.attrs.rm}`);
      return b.fcvtws(x, { o, rm });
    });
  for (const o of ['fcvt.s.w', 'fcvt.s.wu']) op(`rv.${o}`, (v, b, [x]) => b.fcvtsw(x, { o }));

  // ------------------------------------------------------------------ select
  op('select', (v, b, [x, y, c]) => {
    const f = clsOfType(v.type) === 'f';
    const cond = v.arg(2);
    if (fusable(cond, v)) {
      if (c.kind === 'setcc') return f ? b.fselcc(y, x, c.args[0], c.args[1], { cc: c.attrs.cc }) : b.selcc(y, x, c.args[0], c.args[1], { cc: c.attrs.cc });
      // select(x, y, eqz c) = select(y, x, c)
      if (c.kind === 'un' && c.attrs.o === 'seqz') return f ? b.fsel(x, y, c.args[0]) : b.sel(x, y, c.args[0]);
    }
    return f ? b.fsel(y, x, c) : b.sel(y, x, c);
  });

  // ------------------------------------------------------------------ memory
  const access = (v: V, p: V, offset: number, bytes: number) => {
    if (!ctx.checkOpt && !covered(v, p, offset, bytes))
      throw new Error(`select-rv32: ${v.fn.name}: ${v.ref} (${v.kind}) at offset ${offset} has no bounds check before it`);
  };
  /** a lowered address as base + constant (one level: x + c, c + x, or a lone constant on no base) */
  const splitLowered = (p: V): { base: V | null; c: number } => {
    if (p.kind === 'li') return { base: null, c: p.attrs.value };
    if (ctx.fold === false) return { base: p, c: 0 };
    if (p.kind === 'alui' && p.attrs.o === 'addi') return { base: p.args[0], c: p.attrs.imm };
    if (p.kind === 'alu' && p.attrs.o === 'add') {
      if (p.args[1].kind === 'li') return { base: p.args[0], c: p.args[1].attrs.value };
      if (p.args[0].kind === 'li') return { base: p.args[1], c: p.args[0].attrs.value };
    }
    return { base: p, c: 0 };
  };
  const ADDRESS_USES: ReadonlySet<string> = new Set([...Object.keys(LOAD_TY), ...Object.keys(STORE_TY), 'pair.load', 'pair.store', 'mem.check', 'mem.checks']);
  /**
   * whether folding the address value a (an add of a constant) into the accesses and checks that use it leaves the add
   * without uses: every use takes a as its address (not as a stored value); else folding saves nothing
   */
  const foldable = (a: V): boolean => a.uses.every((u: V) => ADDRESS_USES.has(u.kind) && u.arg(0) === a && !u.args.slice(1).includes(a));
  /**
   * an access's address register and immediate: x + c folded when c + offset fits 12 bits (exact modulo 2^32); a
   * constant address c as no register (loadk, storek: s11 + c + offset)
   */
  const accessAddr = (src: V, p: V, offset: number): [V | null, number] => {
    const { base, c } = splitLowered(p);
    const k = (c + offset) | 0;
    if (!base && ctx.fold !== false) return [null, k];
    if (base && c !== 0 && fits12(k) && foldable(src)) return [base, k];
    return [p, offset];
  };
  const load = (b: B, x: V | null, ty: string, off: number): V => (x ? b.load(x, { ty, off }) : b.loadk({ ty, off }));
  const store = (b: B, x: V | null, y: V, ty: string, off: number): void => {
    // an integer store of the constant 0 stores x0 (the li is removed by dce when nothing else uses it)
    if (y.kind === 'li' && y.attrs.value === 0 && ty !== 'fw' && ctx.fold !== false) return void (x ? b.storez(x, { ty, off }) : b.storekz({ ty, off }));
    return void (x ? b.store(x, y, { ty, off }) : b.storek(y, { ty, off }));
  };
  type Item = [number, number];
  /** whether memcheck's fast test of these items is one or two instructions (emit.ts) */
  const quick = (items: Item[]): boolean => {
    const K = Math.max(...items.map(([c, e]) => c + e));
    return K <= 8 || (K - 8 <= 2048 && K <= ctx.minBytes);
  };
  /** a check of the items (c, end) on the lowered address p (source src); folds a constant of p into the items */
  const memcheck = (b: B, src: V, p: V, items: Item[]) => {
    const { base, c } = splitLowered(p);
    const at = items.map(([d, e]): Item => [(c + d) >>> 0, e]);
    if (!base) {
      // a constant address: no check where every item ends inside the declared minimum (memory only grows)
      if (at.every(([d, e]) => d + e <= ctx.minBytes)) return;
    } else if (c !== 0 && at.every(([d, e]) => d < 2 ** 31 && d + e < 2 ** 31) && foldable(src) && (quick(at) || !quick(items))) {
      return void b.memcheck(base, { items: at, min: ctx.minBytes });
    }
    b.memcheck(p, { items, min: ctx.minBytes });
  };
  op('mem.check', (v, b, [p]) => {
    if (v.block !== checkBlock) {
      checkBlock = v.block;
      checks = new Map();
    }
    const src = v.arg(0);
    const offset: number = v.attrs.offset,
      bytes: number = v.attrs.bytes;
    const list = checks.get(src) ?? [];
    list.push([offset, bytes]);
    checks.set(src, list);
    memcheck(b, src, p, [[0, offset + bytes]]);
  });
  op('mem.checks', (v, b, [p]) => memcheck(b, v.arg(0), p, v.attrs.items as Item[]));
  op('mem.inbounds', (v, b, [p]) => b.inbounds(p, { end: v.attrs.end }));
  for (const [n, ty] of Object.entries(LOAD_TY))
    op(n, (v, b, [p]) => {
      access(v, v.arg(0), v.attrs.offset, ACCESS_BYTES[ty]);
      const [x, off] = accessAddr(v.arg(0), p, v.attrs.offset);
      return load(b, x, ty, off);
    });
  for (const [n, ty] of Object.entries(STORE_TY))
    op(n, (v, b, [p, y]) => {
      access(v, v.arg(0), v.attrs.offset, ACCESS_BYTES[ty]);
      const [x, off] = accessAddr(v.arg(0), p, v.attrs.offset);
      store(b, x, y, ty, off);
    });
  op('pair.load', (v, b, [p]) => {
    access(v, v.arg(0), v.attrs.offset, 8);
    const [x, off] = accessAddr(v.arg(0), p, v.attrs.offset);
    const [x4, off4] = accessAddr(v.arg(0), p, v.attrs.offset + 4);
    const lo = load(b, x, 'w', off);
    const hi = load(b, x4, 'w', off4);
    parts.set(lo, [lo, hi]);
    return lo;
  });
  op('pair.store', (v, b, [p, lo, hi]) => {
    access(v, v.arg(0), v.attrs.offset, 8);
    const [x, off] = accessAddr(v.arg(0), p, v.attrs.offset);
    const [x4, off4] = accessAddr(v.arg(0), p, v.attrs.offset + 4);
    store(b, x, lo, 'w', off);
    store(b, x4, hi, 'w', off4);
  });
  op('memory.size', (v, b) => b.alui(b.gload({ off: CTX32.memsize, ty: 'w', ind: false, add: 0 }), { o: 'srli', imm: 16 }));
  op('memory.grow', (v, b, [n]) => {
    const r = rt(b, RT.memoryGrow, [n], true);
    b.reloadmem();
    return r;
  });
  op('memory.fill', (v, b, args) => void rt(b, RT.memoryFill, args, false));
  op('memory.copy', (v, b, args) => void rt(b, RT.memoryCopy, args, false));
  op('memory.init', (v, b, args) => void rt(b, RT.memoryInit, [li(b, v.attrs.data), ...args], false));
  op('data.drop', (v, b) => void rt(b, RT.dataDrop, [li(b, v.attrs.data)], false));

  // ------------------------------------------------------------------ globals
  const gty = (t: string) => (t === 'f32' ? 'fw' : 'w');
  op('global.get', (v, b) => {
    const g = v.attrs.global;
    return b.gload({ off: layout.global(g), ty: gty(v.attrs.ty), ind: layout.globalImported(g), add: 0 });
  });
  op('global.set', (v, b, [x]) => {
    const g = v.attrs.global;
    b.gstore(x, { off: layout.global(g), ty: gty(meta.globals[g].type), ind: layout.globalImported(g), add: 0 });
  });
  const pairSlot = (g: number, i: number) =>
    layout.globalImported(g) ? { off: layout.global(g), ind: true, add: 4 * i } : { off: layout.global(g) + 4 * i, ind: false, add: 0 };
  op('global.get_pair', (v, b) => {
    const g = v.attrs.global;
    const lo = b.gload({ ty: 'w', ...pairSlot(g, 0) });
    const hi = b.gload({ ty: 'w', ...pairSlot(g, 1) });
    parts.set(lo, [lo, hi]);
    return lo;
  });
  op('global.set_pair', (v, b, [lo, hi]) => {
    const g = v.attrs.global;
    b.gstore(lo, { ty: 'w', ...pairSlot(g, 0) });
    b.gstore(hi, { ty: 'w', ...pairSlot(g, 1) });
  });
  // a v128 global: four words, word 0 at the lowest address (CTK-009 S3)
  op('global.get_v128', (v, b) => {
    const g = v.attrs.global;
    const ws = [0, 1, 2, 3].map(i => b.gload({ ty: 'w', ...pairSlot(g, i) }));
    parts.set(ws[0], ws);
    return ws[0];
  });
  op('global.set_v128', (v, b, ws) => {
    const g = v.attrs.global;
    ws.forEach((w, i) => b.gstore(w, { ty: 'w', ...pairSlot(g, i) }));
  });

  // ------------------------------------------------------------------ calls
  const argClasses = (v: V, n: number) => (v.args as V[]).slice(0, n).map(a => clsOfType(a.type));
  op('call', (v, b, args) => {
    const f = v.attrs.func;
    const attrs = f < layout.nImportFuncs ? ['calli', { k: f }] : ['call', { sym: ctx.sym(f) }];
    const [c, rs] = call(b, attrs[0] as string, attrs[1] as Record<string, unknown>, args, argClasses(v, args.length), tyClasses(v.attrs.ty));
    return callValue(c, rs);
  });
  op('call_indirect', (v, b, args) => {
    const n = args.length - 1;
    const [c, rs] = call(b, 'callr', { table: v.attrs.table, sig: v.attrs.sig }, args.slice(0, n), argClasses(v, n), tyClasses(v.attrs.ty), args[n]);
    return callValue(c, rs);
  });
  /** the arguments of a tail call in their registers: the caller's own stack arguments are no place for others */
  const tailArgs = (b: B, v: V, args: V[]): V[] => {
    if (v.block!.terminator?.kind !== 'ret') throw new Error(`select-rv32: ${v.fn.name}: ${v.kind} is not followed by a ret`);
    const at = assign(argClasses(v, args.length));
    if (at.some(l => typeof l === 'number')) throw new UnsupportedError(`${v.fn.name}: a tail call on RV32 passes its arguments in registers, and these do not fit`);
    return at.map((l, i) => fixed(b, args[i], l as string));
  };
  op('tail.call', (v, b, args) => {
    const f = v.attrs.func;
    if (f < layout.nImportFuncs) throw new UnsupportedError(`${v.fn.name}: a tail call of an imported function on RV32`);
    transfers.set(v.block!, out => void out.tailjmp(...tailArgs(out, v, args), { sym: ctx.sym(f) }));
  });
  const tailIndirect = (v: V, args: V[], through: () => object | null): void => {
    const n = args.length - 1, via = through();
    if (!via) throw new UnsupportedError(`${v.fn.name}: an indirect tail call on RV32 goes through a table of the module's own functions that never changes`);
    transfers.set(v.block!, out => {
      const x = out.copy(args[n]);
      out.tailjmpr(x, ...tailArgs(out, v, args.slice(0, n)), via);
    });
  };
  op('tail.call_indirect', (v, b, args) => tailIndirect(v, args, () => ctx.codes.through(v.attrs.table, v.attrs.sig, mostOf(v.args[args.length - 1]))));
  // by address (mid's goto.ts)
  op('tail.goto', (v, b, args) => tailIndirect(v, args, () => ctx.codes.of(v.attrs.table, v.attrs.sig) && {}));
  op('tail.label', (v, b, [i]) => {
    const via = ctx.codes.label(v.attrs.table, v.attrs.sig);
    if (!via) throw new UnsupportedError(`${v.fn.name}: tail.label on RV32 reads a table of the module's own functions that never changes`);
    return b.codeof(i, via);
  });
  op('helper', (v, b, args) => {
    const [c, rs] = call(b, 'call', { sym: v.attrs.sym }, args, argClasses(v, args.length), tyClasses(v.attrs.ty));
    return callValue(c, rs);
  });
  op('proj', (v, b, [t]) => {
    const ps = parts.get(t);
    if (!ps) throw new Error(`select-rv32: proj of ${v.arg(0).kind}, which has no parts`);
    return ps[v.attrs.index];
  });

  // ------------------------------------------------------------------ tables and references
  op('table.get', (v, b, [i]) => rt(b, RT.tableGet, [li(b, v.attrs.table), i], true));
  op('table.set', (v, b, [i, r]) => void rt(b, RT.tableSet, [li(b, v.attrs.table), i, r], false));
  op('table.size', (v, b) => rt(b, RT.tableSize, [li(b, v.attrs.table)], true));
  op('table.grow', (v, b, [r, n]) => rt(b, RT.tableGrow, [li(b, v.attrs.table), r, n], true));
  op('table.fill', (v, b, [i, r, n]) => void rt(b, RT.tableFill, [li(b, v.attrs.table), i, r, n], false));
  op('table.copy', (v, b, args) => void rt(b, RT.tableCopy, [li(b, v.attrs.dst), li(b, v.attrs.src), ...args], false));
  op('table.init', (v, b, args) => void rt(b, RT.tableInit, [li(b, v.attrs.table), li(b, v.attrs.elem), ...args], false));
  op('elem.drop', (v, b) => void rt(b, RT.elemDrop, [li(b, v.attrs.elem)], false));
  op('ref.null', (v, b) => li(b, 0));
  op('ref.is_null', (v, b, [x]) => b.un(x, { o: 'seqz' }));
  op('ref.func', (v, b) => {
    const f = v.attrs.func;
    if (f < layout.nImportFuncs) return b.gload({ off: layout.importFunc(f), ty: 'w', ind: false, add: 0 });
    return b.ctxaddr({ off: layout.funcObj(f) });
  });

  return {
    run(mod: Module<any>): Module<any> {
      const out = L.run(mod) as Module<any>;
      for (const f of out.fns) finishFunction(f, mod.fn(f.name));
      out.apply(tk.std.dce);
      return out;
    },
  };
}

/** parameters and returns with the internal convention (see the file's header) */
function finishFunction(f: Fn<any>, src: Fn<any>): void {
  const pcls: Cls[] = (src.params as V[]).map(p => clsOfType(p.type));
  f.meta.index = src.meta.index;
  f.meta.legalParams = pcls;
  const entry = f.entry;
  const first = entry.values()[0] as V;
  const b = f.builder(first) as unknown as B;
  const locs = assign(pcls);
  // the registers first (all precolored at the entry), then their copies
  const entries = locs.map((l, i) => {
    if (typeof l !== 'string') return null;
    const e = b.inreg({ r: l, cls: pcls[i] });
    tk.regs.set(e, l);
    return e;
  });
  f.params.forEach((p: V, i: number) => {
    const l = locs[i];
    const c = typeof l === 'string' ? b.copy(entries[i]) : b.ldarg({ k: l, cls: pcls[i] });
    p.replaceUses(c);
  });
  for (const blk of f.blocks) {
    const r = blk.terminator as V | null;
    if (!r || r.kind !== 'ret') continue;
    const rb = f.builder(r) as unknown as B;
    const xs = [...r.args] as V[];
    const rl = assign(xs.map(x => clsOf(x) ?? 'x'));
    const regs: V[] = [];
    xs.forEach((x, i) => {
      const l = rl[i];
      if (typeof l === 'number') rb.retstore(x, { k: l });
      else regs.push(fixed(rb, x, l));
    });
    r.erase();
    (f.builder(blk) as unknown as B).ret(...regs);
  }
}

