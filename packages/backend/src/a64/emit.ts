// a64/emit.ts — GNU assembler text for one allocated function of the a64 machine IR: the prologue and epilogue (the
// link register and callee-saved registers in pairs, the frame), each op as an instruction or a short fixed sequence,
// the parallel copies of the edges, branches laid out with inversion, jump tables, and the function's trap stubs.
// The structure is x64/emit.ts's; see a64/abi.ts for the registers and a64/imm.ts for the immediates.

import { isCold } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { CTX, FUNC, TABLE, TRAP } from '../abi.ts';
import type { Layout } from '../abi.ts';
import { edgeCopyPlace, incomingEdges, sequentialize } from '../common/edges.ts';
import type { Move } from '../common/edges.ts';
import { layoutBlocks, loopTops } from '../common/layout.ts';
import { registerReads } from '../common/regalloc.ts';
import { CALLEE_SAVED_G, CALLEE_SAVED_V, MEMBASE, MEMSIZE_REG } from './abi.ts';
import { LOAD_KINDS, STORE_KINDS, clsOf } from './ir.ts';
import { addImm, addImmText, fmovImm, memImm, movCost, movImm } from './imm.ts';
import { simdRule } from './simd.ts';
import type { SimdAttrs, SimdEmitter } from './simd.ts';
import { relaxBranches } from './relax.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

/** a general register's name at a width (64: x, 32: w); sp and the zero register too */
export function R(reg: string, w: number): string {
  if (reg === 'sp') return w === 64 ? 'sp' : 'wsp';
  if (reg === 'zr') return w === 64 ? 'xzr' : 'wzr';
  if (!/^x\d+$/.test(reg)) throw new Error(`not a general register: ${reg}`);
  return w === 64 ? reg : `w${reg.slice(1)}`;
}
/** a vector register's name as a scalar of `bits` (8 b, 16 h, 32 s, 64 d, 128 q) */
export function F(reg: string, bits: number): string {
  if (!/^v\d+$/.test(reg)) throw new Error(`not a vector register: ${reg}`);
  return `${{ 8: 'b', 16: 'h', 32: 's', 64: 'd', 128: 'q' }[bits]}${reg.slice(1)}`;
}
/** a vector register with an arrangement (16b, 8h, 4s, 2d, 8b, …) */
export const VA = (reg: string, arr: string): string => `${reg}.${arr}`;

/** what the module emitter gives each function */
export interface ModuleEmitContext {
  ctx: string;
  layout: Layout;
  /** a label for a float constant (bits, width), in the module's constant pool */
  fconst(bits: number | bigint, w: number): string;
  /** a label for a 16-byte constant (SIMD), 16-byte aligned */
  vconst(bytes: readonly number[]): string;
  /** a fresh local label */
  label(): string;
}

export interface FunctionCode {
  lines: string[];
}

const reg = (v: V): string => {
  const r = tk.regs.get(v);
  if (r === undefined) throw new Error(`${v.ref} (${v.kind}) has no register`);
  return r;
};

export interface FunctionOptions {
  /** Sparse, indexed by emitted line. Directives, labels and frame operations have no source value. */
  origins?: (V | undefined)[];
  /** memory 0's size lives in x27 in this function (loaded after the prologue and after every call) */
  pinMemsize?: boolean;
  /** the function has v128 values: spill slots are 16 bytes, vector registers are spilled whole, v30 is scratch */
  wide?: boolean;
}

const INVERT: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', le: 'gt', gt: 'le', lo: 'hs', hs: 'lo', ls: 'hi', hi: 'ls', mi: 'pl', pl: 'mi', vs: 'vc', vc: 'vs',
};
/** the condition after fcmp a, b for each Wasm relation (false when unordered) */
const FCC: Record<string, string> = { eq: 'eq', ne: 'ne', lt: 'mi', le: 'ls', gt: 'gt', ge: 'ge' };

const log2 = (n: number): number => Math.round(Math.log2(n));
/** unscaled forms of the load and store mnemonics */
const UNSCALED: Record<string, string> = {
  ldr: 'ldur', ldrb: 'ldurb', ldrsb: 'ldursb', ldrh: 'ldurh', ldrsh: 'ldursh', ldrsw: 'ldursw', str: 'stur', strb: 'sturb', strh: 'sturh',
};

/** Emit one allocated function under the symbol `sym`. */
export function emitFunction(f: Fn<any>, sym: string, slots: number, m: ModuleEmitContext, fo: FunctionOptions = {}): FunctionCode {
  const out: string[] = [];
  const emit = (s: string) => out.push(`  ${s}`);
  const ctxRef = (off: number): string => (off ? `${m.ctx}+${off}` : m.ctx);
  /** load the context word at `off` into register `d` (x or w name, or a vector scalar), through x17 */
  const ctxLoad = (d: string, off: number) => {
    emit(`adrp x17, ${ctxRef(off)}`);
    emit(`ldr ${d}, [x17, :lo12:${ctxRef(off)}]`);
  };
  const ctxStore = (s: string, off: number) => {
    emit(`adrp x17, ${ctxRef(off)}`);
    emit(`str ${s}, [x17, :lo12:${ctxRef(off)}]`);
  };
  const reloadMemsize = () => fo.pinMemsize && ctxLoad(MEMSIZE_REG, CTX.memsize);
  /** the register holding memory 0's size for a compare (x27, or x17 loaded now) */
  const memsize = (): string => {
    if (fo.pinMemsize) return MEMSIZE_REG;
    ctxLoad('x17', CTX.memsize);
    return 'x17';
  };
  /** out-of-line exact checks of mem.checks whose fast test failed */
  const slowChecks: { slow: string; back: string; index: string; scale: number; disp: number; items: [number, number][] }[] = [];
  const tables: string[] = [];

  // a block that only jumps on, with no copies to make, is not emitted: branches to it go to its target
  const forward = new Map<AnyBlock, AnyBlock>();
  for (const b of f.blocks) {
    if (b === f.entry || b.params.length) continue;
    const vs = b.values() as V[];
    if (vs.length !== 1 || vs[0].kind !== 'jump') continue;
    const e = (vs[0].edges as { block: AnyBlock; args: V[] }[])[0];
    const ps = e.block.params as V[];
    if (ps.every((p, i) => !p.uses.length || reg(p) === reg(e.args[i]))) forward.set(b, e.block);
  }
  const resolve = (b: AnyBlock): AnyBlock => {
    for (let n = 0; forward.has(b) && n <= forward.size; n++) b = forward.get(b)!;
    return b;
  };
  for (const b of [...forward.keys()]) if (forward.has(resolve(b))) forward.delete(resolve(b));
  const order = layoutBlocks(f, b => (b.terminator as V | null)?.kind === 'trapc' || isCold(b)).filter(b => !forward.has(b));
  const labels = new Map<AnyBlock, string>(order.map((b, i) => [b, `.L${sym}_${i}`]));
  /** blocks that start a loop: aligned to 16 bytes, as clang does (common/layout.ts) */
  const tops = loopTops(f, order);
  const lab = (b: AnyBlock): string => labels.get(resolve(b))!;
  const incoming = incomingEdges(f);
  const traps = new Set<number>();
  const trapLabel = (code: number) => {
    traps.add(code);
    return `.L${sym}_trap${code}`;
  };

  // the frame: [sp, sp + outgoing) outgoing arguments, then the results areas, then the spill slots (R bytes); above
  // them the saved registers (S bytes: the link register when the function calls, callee-saved ones it uses); above
  // those the caller's outgoing area, this function's incoming arguments
  const values = f.values() as V[];
  const used = new Set<string>();
  for (const v of values) {
    const r = tk.regs.get(v);
    if (r) used.add(r);
  }
  if (fo.pinMemsize) {
    if (used.has(MEMSIZE_REG)) throw new Error(`${sym}: ${MEMSIZE_REG} holds the memory size but was allocated`);
    used.add(MEMSIZE_REG);
  }
  let outgoing = Number(f.meta.tailBytes ?? 0),
    locals = 0,
    calls = false;
  for (const v of values) {
    if (v.kind === 'outarg') outgoing = Math.max(outgoing, 8 * (v.attrs.k + 1));
    if (v.kind === 'voutarg') outgoing = Math.max(outgoing, 8 * (v.attrs.k + 2));
    if (v.kind === 'resaddr') locals = Math.max(locals, 8 * v.attrs.n);
    if (v.kind === 'call' || v.kind === 'calli' || v.kind === 'callr' || v.kind === 'rtcall') calls = true;
  }
  const savedG = [...(calls ? ['x30'] : []), ...CALLEE_SAVED_G.filter(r => used.has(r))];
  const savedV = CALLEE_SAVED_V.filter(r => used.has(r)).map(r => F(r, 64));
  const saves = [...savedG, ...savedV];
  const S = Math.ceil((8 * saves.length) / 16) * 16;
  const slotBytes = fo.wide ? 16 : 8;
  const localsBase = outgoing;
  const slotBase = Math.ceil((outgoing + locals) / slotBytes) * slotBytes;
  const Rsize = Math.ceil((slotBase + slots * slotBytes) / 16) * 16;
  const incomingBase = Rsize + S;

  /** a load or store of `size` bytes of register `r` at [base + off] (off any; x16 computes what does not fit) */
  const access = (asm: string, r: string, size: number, base: string, off: number) => {
    const k = memImm(off, size);
    if (k === 'scaled') return emit(`${asm} ${r}, [${base}${off ? `, #${off}` : ''}]`);
    if (k === 'unscaled') return emit(`${UNSCALED[asm]} ${r}, [${base}, #${off}]`);
    addConst('x16', base, BigInt(off));
    emit(`${asm} ${r}, [x16]`);
  };
  /** d = base + k (64-bit), through x16/x17 when k does not fit an immediate */
  function addConst(d: string, base: string, k: bigint) {
    if (k === 0n) return d === base ? undefined : emit(`mov ${d}, ${base}`);
    if (addImm(k)) return emit(`add ${d}, ${base}, ${addImmText(k)}`);
    if (addImm(-k)) return emit(`sub ${d}, ${base}, ${addImmText(-k)}`);
    const t = base !== 'x17' && d !== 'x17' ? 'x17' : 'x16';
    if (t === base) throw new Error(`addConst: no scratch for ${d} = ${base} + ${k}`);
    for (const l of movImm(t, k, 64)) emit(l);
    emit(`add ${d}, ${base}, ${t}`);
  }
  /** sp -= n or sp += n */
  const adjustSp = (op: 'sub' | 'add', n: number) => {
    if (!n) return;
    if (n < 4096) return emit(`${op} sp, sp, #${n}`);
    if (n < 1 << 24) {
      emit(`${op} sp, sp, #${n >> 12}, lsl #12`);
      if (n & 0xfff) emit(`${op} sp, sp, #${n & 0xfff}`);
      return;
    }
    for (const l of movImm('x16', n, 64)) emit(l);
    emit(`${op} sp, sp, x16`);
  };
  const slotAt = (k: number) => slotBase + slotBytes * k;

  out.push('  .p2align 4', `  .type ${sym}, %function`, `${sym}:`);
  // saves: the first pair (or single register) with a pre-index that allocates S, the rest above it
  const pairs: [string, string | null, number][] = [];
  for (let i = 0; i < saves.length; ) {
    const a = saves[i],
      b = saves[i + 1];
    if (b !== undefined && a[0] === b[0] && !(a.startsWith('x') !== b.startsWith('x'))) {
      pairs.push([a, b, 8 * i]);
      i += 2;
    } else {
      pairs.push([a, null, 8 * i]);
      i += 1;
    }
  }
  pairs.forEach(([a, b, off], i) => {
    if (i === 0) emit(b ? `stp ${a}, ${b}, [sp, #-${S}]!` : `str ${a}, [sp, #-${S}]!`);
    else emit(b ? `stp ${a}, ${b}, [sp, #${off}]` : `str ${a}, [sp, #${off}]`);
  });
  adjustSp('sub', Rsize);
  reloadMemsize();

  const epilogue = (exit = 'ret') => {
    adjustSp('add', Rsize);
    for (let i = pairs.length - 1; i >= 0; i--) {
      const [a, b, off] = pairs[i];
      if (i === 0) emit(b ? `ldp ${a}, ${b}, [sp], #${S}` : `ldr ${a}, [sp], #${S}`);
      else emit(b ? `ldp ${a}, ${b}, [sp, #${off}]` : `ldr ${a}, [sp, #${off}]`);
    }
    emit(exit);
  };

  /** the copies of an edge: parameters that are used get their argument's register */
  const edgeCopies = (target: AnyBlock, args: V[]) => {
    const params = target.params as V[];
    const byCls: Record<string, Move[]> = { g: [], v: [] };
    params.forEach((p, i) => {
      if (!p.uses.length) return;
      byCls[clsOf(p)!].push({ dst: reg(p), src: reg(args[i]) });
    });
    for (const mv of sequentialize(byCls.g, 'x16')) emit(`mov ${mv.dst}, ${mv.src}`);
    for (const mv of sequentialize(byCls.v, 'v31')) emit(`mov ${VA(mv.dst, '16b')}, ${VA(mv.src, '16b')}`);
  };

  /** what SIMD rules emit through (a64/simd.ts) */
  const simdOut: SimdEmitter = {
    i: emit,
    k: (r, bytes) => {
      const l = m.vconst(bytes);
      emit(`adrp x16, ${l}`);
      emit(`ldr ${F(r, 128)}, [x16, :lo12:${l}]`);
    },
    label: () => m.label(),
  };

  function jumpTo(target: AnyBlock, next: AnyBlock | undefined) {
    if (resolve(target) !== next) emit(`b ${lab(target)}`);
  }
  /** a two-way branch: `taken` (an instruction prefix for `then`) and its inverse (for `els`) */
  function branch2(taken: (l: string) => string, inverse: (l: string) => string, then: AnyBlock, els: AnyBlock, next: AnyBlock | undefined) {
    if (resolve(then) === next) emit(inverse(lab(els)));
    else {
      emit(taken(lab(then)));
      jumpTo(els, next);
    }
  }
  const bcc = (cc: string, t: AnyBlock[], next: AnyBlock | undefined) =>
    branch2(
      l => `b.${cc} ${l}`,
      l => `b.${INVERT[cc]} ${l}`,
      t[0],
      t[1],
      next,
    );
  /** cmp a, #imm (cmn for a negative imm) */
  const cmpImm = (a: string, imm: number) => emit(imm < 0 ? `cmn ${a}, ${addImmText(-imm)}` : `cmp ${a}, ${addImmText(imm)}`);
  const hex = (x: number | bigint, w: number) => `#0x${BigInt.asUintN(w, BigInt(x)).toString(16)}`;

  function checkTarget(v: V) {
    if (reg(v.args[0]) !== 'x9') throw new Error(`${v.ref}: call_indirect index not in x9`);
    ctxLoad('x17', m.layout.table(v.attrs.table));
    emit(`ldr w16, [x17, #${TABLE.size}]`);
    emit(`cmp w9, w16`);
    emit(`b.hs ${trapLabel(TRAP.undefinedElement)}`);
    emit(`ldr x17, [x17, #${TABLE.elems}]`);
    emit(`ldr x9, [x17, x9, lsl #3]`);
    emit(`cbz x9, ${trapLabel(TRAP.uninitializedElement)}`);
    ctxLoad('x17', m.layout.typeid(v.attrs.sig));
    emit(`ldr x16, [x9, #${FUNC.typeid}]`);
    emit(`cmp x16, x17`);
    emit(`b.ne ${trapLabel(TRAP.indirectCallTypeMismatch)}`);
  }

  function terminator(v: V, blk: AnyBlock, next: AnyBlock | undefined) {
    const t = v.targets as AnyBlock[] | null;
    if (t && t.length === 1) {
      const e = (v.edges as { block: AnyBlock; args: V[] }[])[0];
      edgeCopies(e.block, e.args);
    }
    const a = v.attrs;
    switch (v.kind) {
      case 'jump':
        return jumpTo(t![0], next);
      case 'ret':
        return epilogue();
      case 'tailjmp':
        return epilogue(`b ${a.sym}`);
      case 'tailjmpr':
        checkTarget(v);
        emit(`ldr x9, [x9, #${FUNC.code}]`);
        return epilogue('br x9');
      case 'trapc':
        return emit(`b ${trapLabel(a.code)}`);
      case 'brz': {
        const r = R(reg(v.args[0]), a.w);
        const [on, off] = a.cc === 'eq' ? ['cbz', 'cbnz'] : ['cbnz', 'cbz'];
        return branch2(
          l => `${on} ${r}, ${l}`,
          l => `${off} ${r}, ${l}`,
          t![0],
          t![1],
          next,
        );
      }
      case 'brbit': {
        const r = R(reg(v.args[0]), a.w);
        const [on, off] = a.cc === 'eq' ? ['tbz', 'tbnz'] : ['tbnz', 'tbz'];
        return branch2(
          l => `${on} ${r}, #${a.bit}, ${l}`,
          l => `${off} ${r}, #${a.bit}, ${l}`,
          t![0],
          t![1],
          next,
        );
      }
      case 'brc':
        emit(`cmp ${R(reg(v.args[0]), a.w)}, ${R(reg(v.args[1]), a.w)}`);
        return bcc(a.cc, t!, next);
      case 'brci':
        cmpImm(R(reg(v.args[0]), a.w), a.imm);
        return bcc(a.cc, t!, next);
      case 'brtst':
        emit(`tst ${R(reg(v.args[0]), a.w)}, ${hex(a.imm, a.w)}`);
        return bcc(a.cc, t!, next);
      case 'brf':
        emit(`fcmp ${F(reg(v.args[0]), a.w)}, ${F(reg(v.args[1]), a.w)}`);
        return bcc(FCC[a.cc], t!, next);
      case 'brinb':
        endOfAccess(reg(v.args[0]), a.scale, BigInt(a.disp) + BigInt(a.end));
        emit(`cmp x16, ${memsize()}`);
        return bcc('ls', t!, next);
      case 'switch': {
        const idx = reg(v.args[0]);
        const n = a.cases.length;
        if (!n) return jumpTo(t![0], next);
        const jt = m.label();
        if (addImm(n)) emit(`cmp ${R(idx, 32)}, ${addImmText(n)}`);
        else {
          for (const l of movImm('w16', n, 32)) emit(l);
          emit(`cmp ${R(idx, 32)}, w16`);
        }
        emit(`b.hs ${lab(t![n])}`);
        emit(`adr x16, ${jt}`);
        emit(`ldrsw x17, [x16, ${idx}, lsl #2]`);
        emit(`add x16, x16, x17`);
        emit(`br x16`);
        tables.push('  .p2align 2', `${jt}:`, ...t!.slice(0, n).map(b => `  .word ${lab(b)} - ${jt}`));
        return;
      }
    }
    throw new Error(`emit: no terminator ${v.kind}`);
  }

  /** the address of an access: [x28 + index*scale + disp] (base 'mem') or [index + disp] (base 'ea'), as an operand */
  function address(v: V, size: number): { base: string; off: number } | string {
    const a = v.attrs;
    const ix = reg(v.args[0]);
    if (a.base === 'ea') return { base: ix, off: a.disp };
    const base = a.base === 'kb' ? reg(v.args[v.args.length - 1]) : MEMBASE;
    if (a.disp === 0 && a.scale === 1) return `[${base}, ${ix}]`;
    if (a.disp === 0 && a.scale === size) return `[${base}, ${ix}, lsl #${log2(size)}]`;
    emit(`add x16, ${base}, ${ix}${a.scale !== 1 ? `, lsl #${log2(a.scale)}` : ''}`);
    return { base: 'x16', off: a.disp };
  }
  /** a load or store at an access's address */
  function memAccess(v: V, asm: string, r: string, size: number) {
    const ad = address(v, size);
    if (typeof ad === 'string') return emit(`${asm} ${r}, ${ad}`);
    const k = memImm(ad.off, size);
    if (k === 'scaled') return emit(`${asm} ${r}, [${ad.base}${ad.off ? `, #${ad.off}` : ''}]`);
    if (k === 'unscaled') return emit(`${UNSCALED[asm]} ${r}, [${ad.base}, #${ad.off}]`);
    addConst('x16', ad.base, BigInt(ad.off));
    emit(`${asm} ${r}, [x16]`);
  }

  function instr(v: V) {
    const a = v.attrs;
    const d = () => reg(v);
    const x = (i: number) => reg(v.args[i]);
    switch (v.kind) {
      case 'inreg':
        return;
      case 'copy': {
        const s = x(0),
          t = d();
        if (s === t) return;
        return emit(clsOf(v) === 'v' ? `mov ${VA(t, '16b')}, ${VA(s, '16b')}` : `mov ${t}, ${s}`);
      }
      case 'ldarg':
        return access('ldr', a.cls === 'v' ? F(d(), 64) : d(), 8, 'sp', incomingBase + 8 * a.k);
      case 'imm':
        for (const l of movImm(R(d(), a.w), a.value, a.w)) emit(l);
        return;
      case 'fimm':
        return emitFimm(d(), a.w, a.bits);
      case 'alu': {
        const sh = a.sh ? `, ${a.sh} #${a.amt}` : '';
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}${sh}`);
      }
      case 'alui': {
        if (a.o === 'add' || a.o === 'sub') {
          if (BigInt(a.imm) === 0n) return d() === x(0) && a.w === 64 ? undefined : emit(`mov ${R(d(), a.w)}, ${R(x(0), a.w)}`);
          return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, ${addImmText(a.imm)}`);
        }
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, ${hex(a.imm, a.w)}`);
      }
      case 'madd':
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}, ${R(x(2), a.w)}`);
      case 'neg':
        return emit(`neg ${R(d(), a.w)}, ${R(x(0), a.w)}`);
      case 'shift':
        if (a.o === 'rol') {
          emit(`neg ${R('x16', a.w)}, ${R(x(1), a.w)}`);
          return emit(`ror ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R('x16', a.w)}`);
        }
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}`);
      case 'shifti':
        if (a.imm === 0) return d() === x(0) && a.w === 64 ? undefined : emit(`mov ${R(d(), a.w)}, ${R(x(0), a.w)}`);
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, #${a.imm}`);
      case 'bfx':
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}, #${a.lsb}, #${a.width}`);
      case 'un': {
        const D = R(d(), a.w),
          A = R(x(0), a.w);
        switch (a.o) {
          case 'clz':
            return emit(`clz ${D}, ${A}`);
          case 'ctz':
            emit(`rbit ${D}, ${A}`);
            return emit(`clz ${D}, ${D}`);
          case 'not':
            return emit(`mvn ${D}, ${A}`);
          case 'popcnt':
            emit(`fmov ${a.w === 64 ? 'd31' : 's31'}, ${A}`);
            emit(`cnt v31.8b, v31.8b`);
            emit(`addv b31, v31.8b`);
            return emit(`fmov ${R(d(), 32)}, s31`);
        }
        throw new Error(`emit: un ${a.o}`);
      }
      case 'ext': {
        const D = d(),
          A = x(0);
        return emit(
          {
            s8_32: `sxtb ${R(D, 32)}, ${R(A, 32)}`,
            s16_32: `sxth ${R(D, 32)}, ${R(A, 32)}`,
            s8_64: `sxtb ${D}, ${R(A, 32)}`,
            s16_64: `sxth ${D}, ${R(A, 32)}`,
            s32_64: `sxtw ${D}, ${R(A, 32)}`,
            u32: `mov ${R(D, 32)}, ${R(A, 32)}`,
          }[a.o as 'u32'],
        );
      }
      case 'div':
        return emitDiv(v);
      case 'setcc':
        emit(`cmp ${R(x(0), a.w)}, ${R(x(1), a.w)}`);
        return emit(`cset ${R(d(), 32)}, ${a.cc}`);
      case 'setcci':
        cmpImm(R(x(0), a.w), a.imm);
        return emit(`cset ${R(d(), 32)}, ${a.cc}`);
      case 'settst':
        emit(`tst ${R(x(0), a.w)}, ${hex(a.imm, a.w)}`);
        return emit(`cset ${R(d(), 32)}, ${a.cc}`);
      case 'fsetcc':
        emit(`fcmp ${F(x(0), a.w)}, ${F(x(1), a.w)}`);
        return emit(`cset ${R(d(), 32)}, ${FCC[a.cc]}`);
      case 'csel':
        emit(`cmp ${R(x(2), 32)}, #0`);
        return emit(`csel ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}, ne`);
      case 'cselc':
        emit(`cmp ${R(x(2), a.cw)}, ${R(x(3), a.cw)}`);
        return emit(`csel ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}, ${a.cc}`);
      case 'cselci':
        cmpImm(R(x(2), a.cw), a.imm);
        return emit(`csel ${R(d(), a.w)}, ${R(x(0), a.w)}, ${R(x(1), a.w)}, ${a.cc}`);
      case 'fsel':
        emit(`cmp ${R(x(2), 32)}, #0`);
        if (a.w !== 128) return emit(`fcsel ${F(d(), a.w)}, ${F(x(0), a.w)}, ${F(x(1), a.w)}, ne`);
        emit(`csetm x16, ne`);
        emit(`dup v31.2d, x16`);
        emit(`bsl v31.16b, ${VA(x(0), '16b')}, ${VA(x(1), '16b')}`);
        return emit(`mov ${VA(d(), '16b')}, v31.16b`);
      case 'exnload': {
        const k = LOAD_KINDS[a.ty];
        return memAccess(v, k.asm, k.cls === 'v' ? F(d(), 8 * k.size) : R(d(), k.w), k.size);
      }
      case 'hoststore': {
        const k = LOAD_KINDS[a.ty];
        return memAccess(v, 'str', k.cls === 'v' ? F(x(1), 8 * k.size) : R(x(1), k.w), k.size);
      }
      case 'load': {
        const k = LOAD_KINDS[a.ty];
        return memAccess(v, k.asm, k.cls === 'v' ? F(d(), 8 * k.size) : R(d(), k.w), k.size);
      }
      case 'store': {
        const k = STORE_KINDS[a.ty];
        return memAccess(v, k.asm, k.cls === 'v' ? F(x(1), 8 * k.size) : R(x(1), k.w), k.size);
      }
      case 'storez': {
        const k = STORE_KINDS[a.ty];
        return memAccess(v, k.asm, R('zr', k.w), k.size);
      }
      case 'ea':
        return emit(`add ${d()}, ${MEMBASE}, ${x(0)}${a.scale !== 1 ? `, lsl #${log2(a.scale)}` : ''}`);
      case 'kbase':
        return addConst(d(), MEMBASE, BigInt(a.disp));
      case 'eab':
        return emit(`add ${d()}, ${x(0)}, ${x(1)}${a.scale !== 1 ? `, lsl #${log2(a.scale)}` : ''}`);
      case 'memcheck':
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(a.end));
        emit(`cmp x16, ${memsize()}`);
        return emit(`b.hi ${trapLabel(TRAP.memoryOutOfBounds)}`);
      case 'memchecks': {
        const items = a.items as [number, number][];
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(Math.max(...items.map(([c, e]) => c + e))));
        emit(`cmp x16, ${memsize()}`);
        const slow = `${m.label()}_cold`,
          back = m.label();
        emit(`b.hi ${slow}`);
        slowChecks.push({ slow, back, index: x(0), scale: a.scale, disp: a.disp, items });
        return out.push(`${back}:`);
      }
      case 'inbounds':
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(a.end));
        emit(`cmp x16, ${memsize()}`);
        return emit(`cset ${R(d(), 32)}, ls`);
      case 'gget': {
        const k = LOAD_KINDS[a.ty];
        const r = k.cls === 'v' ? F(d(), 8 * k.size) : R(d(), k.w);
        if (!a.ind) return ctxLoad(r, a.off);
        ctxLoad('x17', a.off);
        return emit(`ldr ${r}, [x17]`);
      }
      case 'gset': {
        const k = LOAD_KINDS[a.ty];
        const r = k.cls === 'v' ? F(x(0), 8 * k.size) : R(x(0), k.w);
        if (!a.ind) return ctxStore(r, a.off);
        ctxLoad('x17', a.off);
        return emit(`str ${r}, [x17]`);
      }
      case 'symaddr':
        emit(`adrp ${d()}, ${a.sym}`);
        return emit(`add ${d()}, ${d()}, :lo12:${a.sym}`);
      case 'ctxaddr':
        emit(`adrp ${d()}, ${ctxRef(a.off)}`);
        return emit(`add ${d()}, ${d()}, :lo12:${ctxRef(a.off)}`);
      case 'fop':
        return emitFop(v);
      case 'fun':
        return emit(`f${a.o} ${F(d(), a.w)}, ${F(x(0), a.w)}`);
      case 'fround':
        return emit(`${a.mode} ${F(d(), a.w)}, ${F(x(0), a.w)}`);
      case 'cvt':
        return emitCvt(v);
      case 'call':
        emit(`bl ${a.sym}`);
        return reloadMemsize();
      case 'calli':
        ctxLoad('x17', m.layout.importFunc(a.k));
        emit(`ldr ${MEMBASE}, [x17, #${FUNC.membase}]`);
        emit(`ldr x17, [x17, #${FUNC.code}]`);
        emit(`blr x17`);
        ctxLoad(MEMBASE, CTX.membase);
        return reloadMemsize();
      case 'callr':
        checkTarget(v);
        emit(`ldr ${MEMBASE}, [x9, #${FUNC.membase}]`);
        emit(`ldr x16, [x9, #${FUNC.code}]`);
        emit(`blr x16`);
        ctxLoad(MEMBASE, CTX.membase);
        return reloadMemsize();
      case 'rtcall':
        emit(`bl ${a.func}`);
        return reloadMemsize();
      case 'tailarg':
        return access('str', clsOf(v.args[0]) === 'v' ? F(x(0), a.words === 2 ? 128 : 64) : x(0),
          8 * a.words, 'sp', incomingBase + 8 * a.k);
      case 'outarg':
        return access('str', clsOf(v.args[0]) === 'v' ? F(x(0), 64) : x(0), 8, 'sp', 8 * a.k);
      case 'resaddr':
        return addConst(d(), 'sp', BigInt(localsBase));
      case 'resload':
        return access('ldr', a.cls === 'v' ? F(d(), 64) : d(), 8, 'sp', localsBase + 8 * a.i);
      case 'retstore':
        return access('str', clsOf(v.args[1]) === 'v' ? F(x(1), 64) : x(1), 8, x(0), 8 * a.i);
      case 'spill':
        return clsOf(v.args[0]) === 'v'
          ? access('str', F(x(0), slotBytes * 8), slotBytes, 'sp', slotAt(a.slot))
          : access('str', x(0), 8, 'sp', slotAt(a.slot));
      case 'reload':
        return a.cls === 'v' ? access('ldr', F(d(), slotBytes * 8), slotBytes, 'sp', slotAt(a.slot)) : access('ldr', d(), 8, 'sp', slotAt(a.slot));
      // SIMD (a64/simd.ts)
      case 'vop': {
        const rule = simdRule(a.simd);
        if (rule.tied !== undefined && reg(v) !== reg(v.args[rule.tied]))
          throw new Error(`${v.ref} (${a.simd}): tied operand in ${reg(v.args[rule.tied])}, result in ${reg(v)}`);
        return rule.emit(simdOut, d(), (v.args as V[]).map(reg), a as SimdAttrs);
      }
      case 'vload': {
        if (a.simd === 'v128.load') return memAccess(v, 'ldr', F(d(), 128), 16);
        if (/_lane$/.test(a.simd) && reg(v) !== x(1)) throw new Error(`${v.ref} (${a.simd}): tied operand in ${x(1)}, result in ${reg(v)}`);
        return vmem(v, d(), null);
      }
      case 'vstore':
        if (a.simd === 'v128.store') return memAccess(v, 'str', F(x(1), 128), 16);
        return vmem(v, '', x(1));
      case 'vldarg':
        return access('ldr', F(d(), 128), 16, 'sp', incomingBase + 8 * a.k);
      case 'voutarg':
        return access('str', F(x(0), 128), 16, 'sp', 8 * a.k);
      case 'vresload':
        return access('ldr', F(d(), 128), 16, 'sp', localsBase + 8 * a.i);
      case 'vretstore':
        return access('str', F(x(1), 128), 16, x(0), 8 * a.i);
    }
    throw new Error(`emit: no instruction for ${v.kind}`);
  }

  /** the other v128 accesses (a64/simd.ts): the address into x16 first, then the rule's instructions */
  function vmem(v: V, d: string, src: string | null) {
    const a = v.attrs;
    const ix = reg(v.args[0]);
    if (a.base === 'ea') addConst('x16', ix, BigInt(a.disp));
    else {
      emit(`add x16, ${a.base === 'kb' ? reg(v.args[v.args.length - 1]) : MEMBASE}, ${ix}${a.scale !== 1 ? `, lsl #${log2(a.scale)}` : ''}`);
      addConst('x16', 'x16', BigInt(a.disp));
    }
    const rule = simdRule(a.simd);
    rule.emit(simdOut, d, src === null ? ['x16'] : ['x16', src], a as SimdAttrs);
  }

  /** x16 = index*scale + end, in 64 bits (the index register holds a zero-extended i32) */
  function endOfAccess(index: string, scale: number, end: bigint) {
    if (scale === 1 && (addImm(end) || addImm(-end))) return addConst('x16', index, end);
    for (const l of movImm('x16', end, 64)) emit(l);
    emit(`add x16, x16, ${index}${scale !== 1 ? `, lsl #${log2(scale)}` : ''}`);
  }

  function emitFimm(d: string, w: number, bits: number | bigint) {
    const b = BigInt.asUintN(w, BigInt(bits));
    if (b === 0n) return emit(`movi ${F(d, 64)}, #0`);
    const lit = fmovImm(b, w);
    if (lit) return emit(`fmov ${F(d, w)}, #${lit}`);
    if (movCost(b, w) <= 2) {
      for (const l of movImm(R('x16', w), b, w)) emit(l);
      return emit(`fmov ${F(d, w)}, ${R('x16', w)}`);
    }
    const l = m.fconst(b, w);
    emit(`adrp x16, ${l}`);
    emit(`ldr ${F(d, w)}, [x16, :lo12:${l}]`);
  }

  function emitDiv(v: V) {
    const { w, signed, rem } = v.attrs;
    const D = R(reg(v), w),
      A = R(reg(v.args[0]), w),
      B = R(reg(v.args[1]), w);
    emit(`cbz ${B}, ${trapLabel(TRAP.divByZero)}`);
    const op = signed ? 'sdiv' : 'udiv';
    if (rem) {
      // INT_MIN rem -1 is 0: sdiv gives INT_MIN without trapping, and msub then gives 0
      const Q = R('x17', w);
      emit(`${op} ${Q}, ${A}, ${B}`);
      return emit(`msub ${D}, ${Q}, ${B}, ${A}`);
    }
    if (signed) {
      // B = -1 and A = INT_MIN: A - 1 overflows exactly then
      emit(`cmn ${B}, #1`);
      emit(`ccmp ${A}, #1, #0, eq`);
      emit(`b.vs ${trapLabel(TRAP.overflow)}`);
    }
    emit(`${op} ${D}, ${A}, ${B}`);
  }

  function emitFop(v: V) {
    const { w, o } = v.attrs;
    const D = F(reg(v), w),
      A = F(reg(v.args[0]), w),
      B = F(reg(v.args[1]), w);
    switch (o) {
      case 'add':
      case 'sub':
      case 'mul':
      case 'div':
      case 'min':
      case 'max':
        // fmin/fmax: NaN if either is (quieted: an arithmetic NaN), and -0 < +0, as Wasm's min and max
        return emit(`f${o} ${D}, ${A}, ${B}`);
      case 'copysign':
        // the sign bit from B, the rest from A: v31 = sign mask, then bsl
        if (w === 32) emit(`movi v31.2s, #0x80, lsl #24`);
        else {
          emit(`movi d31, #0`);
          emit(`fneg d31, d31`);
        }
        emit(`bsl v31.8b, ${VA(reg(v.args[1]), '8b')}, ${VA(reg(v.args[0]), '8b')}`);
        return emit(`fmov ${D}, ${F('v31', w)}`);
    }
    throw new Error(`emit: fop ${o}`);
  }

  /** v31 = the float constant x (as an f32 or f64) */
  function boundIn31(x: number, from: string) {
    const w = from === 'f32' ? 32 : 64;
    emitFimm('v31', w, floatBits(x, from));
  }

  function emitCvt(v: V) {
    const op: string = v.attrs.o;
    const d = reg(v),
      a = reg(v.args[0]);
    const [to, rest] = op.split('.');
    const from = rest.match(/(i32|i64|f32|f64)/)![1];
    const fw = from === 'f32' || from === 'i32' ? 32 : 64;
    const tw = to === 'f32' || to === 'i32' ? 32 : 64;
    const unsigned = rest.endsWith('_u');
    switch (true) {
      case op === 'i32.reinterpret_f32':
        return emit(`fmov ${R(d, 32)}, ${F(a, 32)}`);
      case op === 'i64.reinterpret_f64':
        return emit(`fmov ${d}, ${F(a, 64)}`);
      case op === 'f32.reinterpret_i32':
        return emit(`fmov ${F(d, 32)}, ${R(a, 32)}`);
      case op === 'f64.reinterpret_i64':
        return emit(`fmov ${F(d, 64)}, ${a}`);
      case op === 'f64.promote_f32':
        return emit(`fcvt ${F(d, 64)}, ${F(a, 32)}`);
      case op === 'f32.demote_f64':
        return emit(`fcvt ${F(d, 32)}, ${F(a, 64)}`);
      case rest.startsWith('convert'):
        return emit(`${unsigned ? 'ucvtf' : 'scvtf'} ${F(d, tw)}, ${R(a, fw)}`);
      case rest.startsWith('trunc_sat'):
        // fcvtzs/fcvtzu saturate and give 0 for NaN: Wasm's trunc_sat exactly
        return emit(`${unsigned ? 'fcvtzu' : 'fcvtzs'} ${R(d, tw)}, ${F(a, fw)}`);
      case rest.startsWith('trunc'): {
        const A = F(a, fw);
        emit(`fcmp ${A}, ${A}`);
        emit(`b.vs ${trapLabel(TRAP.invalidConversion)}`);
        if (tw === 32) {
          // through 64 bits, exact for every value that fits 32: the result must sign- (zero-) extend its low half
          emit(`fcvtzs ${d}, ${A}`);
          if (unsigned) {
            emit(`lsr x16, ${d}, #32`);
            return emit(`cbnz x16, ${trapLabel(TRAP.overflow)}`);
          }
          emit(`cmp ${d}, ${R(d, 32)}, sxtw`);
          emit(`b.ne ${trapLabel(TRAP.overflow)}`);
          return emit(`mov ${R(d, 32)}, ${R(d, 32)}`);
        }
        // to 64 bits: (lo, hi) is the open interval of values that fit
        boundIn31(unsigned ? -1 : -(2 ** 63), from);
        emit(`fcmp ${A}, ${F('v31', fw)}`);
        emit(`b.${unsigned ? 'le' : 'lt'} ${trapLabel(TRAP.overflow)}`);
        boundIn31(unsigned ? 2 ** 64 : 2 ** 63, from);
        emit(`fcmp ${A}, ${F('v31', fw)}`);
        emit(`b.ge ${trapLabel(TRAP.overflow)}`);
        return emit(`${unsigned ? 'fcvtzu' : 'fcvtzs'} ${d}, ${A}`);
      }
    }
    throw new Error(`emit: cvt ${op}`);
  }

  // the blocks, in layout order (after the helpers above: some are constants that must be initialized)
  order.forEach((blk, bi) => {
    const next = order[bi + 1];
    if (tops.has(blk)) out.push('  .p2align 4');
    out.push(`${labels.get(blk)}:`);
    const ins = incoming.get(blk)!;
    if (ins.length && blk.params.length) {
      const { t, k } = ins[0];
      if ((t.targets as AnyBlock[]).length > 1 && edgeCopyPlace(t.block!, incoming, k) === 'start')
        edgeCopies(blk, (t.edges as { args: V[] }[])[k].args);
    }
    let prev: V | null = null;
    for (const v of blk.values() as V[]) {
      if (v.kind === 'arg') continue;
      const firstLine = out.length;
      if (v.op.terminator) terminator(v, blk, next);
      else if (v.kind === 'reload' && !v.uses.some((u: V) => registerReads(u, v).length)) continue;
      else if (v.kind === 'reload' && prev?.kind === 'spill' && prev.attrs.slot === v.attrs.slot) {
        const r = reg(prev.args[0]);
        if (r !== reg(v)) emit(v.attrs.cls === 'v' ? `mov ${VA(reg(v), '16b')}, ${VA(r, '16b')}` : `mov ${reg(v)}, ${r}`);
      } else instr(v);
      if (fo.origins && v.kind !== 'ret') {
        for (let j = firstLine; j < out.length; j++)
          if (out[j].startsWith('  ') && !out[j].startsWith('  .')) fo.origins[j] = v;
      }
      prev = v;
    }
  });

  // the exact tests of mem.checks members, out of line: each member's address wraps as i32.add does
  for (const { slow, back, index, scale, disp, items } of slowChecks) {
    out.push(`${slow}:`);
    for (const [c, e] of items) {
      if (disp + c === 0 && scale === 1) addConst('x16', index, BigInt(e));
      else {
        for (const l of movImm('w16', (disp + c) | 0, 32)) emit(l);
        emit(`add w16, w16, ${R(index, 32)}${scale !== 1 ? `, lsl #${log2(scale)}` : ''}`);
        addConst('x16', 'x16', BigInt(e));
      }
      emit(`cmp x16, ${memsize()}`);
      emit(`b.hi ${trapLabel(TRAP.memoryOutOfBounds)}`);
    }
    emit(`b ${back}`);
  }

  // trap stubs (sp is always 16-byte aligned on AArch64)
  for (const code of [...traps].sort((p, q) => p - q)) {
    out.push(`.L${sym}_trap${code}:`);
    emit(`mov w0, #${code}`);
    emit('bl ctkw_trap');
    emit('brk #0x3e8');
  }
  out.push(...tables);
  out.push(`  .size ${sym}, .-${sym}`);
  return { lines: relaxBranches(out, sym, fo.origins) };
}

/** the bits of a number as an f32 or f64 */
export function floatBits(x: number, t: string): number | bigint {
  const buf = new DataView(new ArrayBuffer(8));
  if (t === 'f32') {
    buf.setFloat32(0, x, true);
    return buf.getUint32(0, true);
  }
  buf.setFloat64(0, x, true);
  return buf.getBigUint64(0, true);
}
