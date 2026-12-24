// x64/emit.ts — GNU assembler text (Intel syntax) for one allocated function of the x64 machine IR: the prologue and
// epilogue (callee-saved pushes, the frame), each op as an instruction or a short fixed sequence, the parallel copies
// of the edges, branches laid out with inversion, jump tables, and the function's trap stubs.

import { isCold } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { CTX, FUNC, TABLE, TRAP } from '../abi.ts';
import type { Layout } from '../abi.ts';
import { edgeCopyPlace, incomingEdges, sequentialize } from '../common/edges.ts';
import type { Move } from '../common/edges.ts';
import { layoutBlocks, layoutFrame, loopTops } from '../common/layout.ts';
import { registerReads } from '../common/regalloc.ts';
import { CALLEE_SAVED, LOAD_KINDS, STORE_KINDS, clsOf } from './ir.ts';
import { SIMD_X64, simdInfo, simdMemory } from './simd.ts';
import { prologueBlock } from './shrink.ts';
import type { SimdAttrs, SimdEmitter } from './simd.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

const GPR: Record<string, [string, string, string, string]> = {
  rax: ['rax', 'eax', 'ax', 'al'],
  rcx: ['rcx', 'ecx', 'cx', 'cl'],
  rdx: ['rdx', 'edx', 'dx', 'dl'],
  rbx: ['rbx', 'ebx', 'bx', 'bl'],
  rsi: ['rsi', 'esi', 'si', 'sil'],
  rdi: ['rdi', 'edi', 'di', 'dil'],
  rbp: ['rbp', 'ebp', 'bp', 'bpl'],
  rsp: ['rsp', 'esp', 'sp', 'spl'],
};
for (let i = 8; i < 16; i++) GPR[`r${i}`] = [`r${i}`, `r${i}d`, `r${i}w`, `r${i}b`];

/** a general register's name at a width (64, 32, 16, 8) */
export function R(reg: string, w: number): string {
  const n = GPR[reg];
  if (!n) throw new Error(`not a general register: ${reg}`);
  return n[w === 64 ? 0 : w === 32 ? 1 : w === 16 ? 2 : 3];
}
/** the start of the module's code: a code address (codeaddr, jreg) is an offset from it */
export const TEXT_SYMBOL = '__ctkw_text_start';
/** the longest block that ends in a computed goto and is copied to where it is jumped to: a fetch and its bounds check */
const COPIED = 12;
const PTR: Record<number, string> = { 8: 'BYTE PTR', 16: 'WORD PTR', 32: 'DWORD PTR', 64: 'QWORD PTR' };

/** what the module emitter gives each function */
export interface ModuleEmitContext {
  ctx: string;
  callSites?: Map<string, AnyValue>;
  layout: Layout;
  /** a label for a float constant (bits, width), in the module's constant pool */
  fconst(bits: number | bigint, w: number): string;
  /** a 16-byte mask constant: sign32 abs32 sign64 abs64 and the conversion bounds */
  mask(name: string): string;
  /** a label for a 16-byte constant (SIMD), 16-byte aligned */
  vconst(bytes: readonly number[]): string;
  /** lines for the read-only relocated data section (jump tables) */
  rodata: string[];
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

/** an index register in an address, scaled */
const indexed = (r: string, scale: number): string => (scale === 1 ? r : `${r}*${scale}`);
/** a displacement in an address: ' + n', ' - n' or nothing */
const plus = (n: number | bigint): string => (n > 0 ? ` + ${n}` : n < 0 ? ` - ${-n}` : '');

export interface FunctionOptions {
  /** Sparse, indexed by emitted line. Directives, labels and frame operations have no source value. */
  origins?: (V | undefined)[];
  /**
   * memory 0's size lives in r14 in this function (the checked build, for functions with checks in loops): r14 is
   * saved, loaded after the prologue and after every call (a callee may have grown the memory), and not allocated
   */
  pinMemsize?: boolean;
  /**
   * the function has v128 values: its spill slots are 16 bytes and xmm registers are spilled whole (movups; the
   * slots need no alignment), and xmm14 is a scratch register for SIMD sequences (not allocated)
   */
  wide?: boolean;
}

/** the register that holds memory 0's size when the function pins it */
export const MEMSIZE_REG = 'r14';

/** Emit one allocated function under the symbol `sym`. */
export function emitFunction(f: Fn<any>, sym: string, slots: number, m: ModuleEmitContext, fo: FunctionOptions = {}): FunctionCode {
  const out: string[] = [];
  const emit = (s: string) => out.push(`  ${s}`);
  const memsize = fo.pinMemsize ? MEMSIZE_REG : `QWORD PTR [rip + ${m.ctx} + ${CTX.memsize}]`;
  const reloadMemsize = () => fo.pinMemsize && emit(`mov ${MEMSIZE_REG}, QWORD PTR [rip + ${m.ctx} + ${CTX.memsize}]`);
  /** out-of-line exact checks of mem.checks whose fast test failed: label, back label, address, items */
  const slowChecks: { slow: string; back: string; index: string; scale: number; disp: number; items: [number, number][] }[] = [];
  // the frame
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
  const saved = CALLEE_SAVED.filter(r => used.has(r));
  let outgoing = Number(f.meta.tailBytes ?? 0),
    locals = 0,
    calls = false;
  for (const v of values) {
    if (v.kind === 'outarg') outgoing = Math.max(outgoing, 8 * (v.attrs.k + 1));
    if (v.kind === 'voutarg') outgoing = Math.max(outgoing, 8 * (v.attrs.k + 2));
    if (v.kind === 'resaddr') locals = Math.max(locals, 8 * v.attrs.n);
    if (v.kind === 'call' || v.kind === 'calli' || v.kind === 'callr' || v.kind === 'rtcall') calls = true;
  }
  const slotBytes = fo.wide ? 16 : 8;
  const frame = layoutFrame({ returnAddress: 8, saved: saved.length, wordBytes: 8, slots: (slots * slotBytes) / 8, outgoing, locals, align: 16, calls });
  const slot = (k: number) => `QWORD PTR [rsp + ${frame.slotBase + slotBytes * k}]`;
  /** an xmm register's spill: 8 bytes, or the whole register in a function with v128 values */
  const xslot = (k: number) => (fo.wide ? `XMMWORD PTR [rsp + ${frame.slotBase + 16 * k}]` : slot(k));
  const xmove = fo.wide ? 'movups' : 'movsd';
  /** what SIMD rules emit through (x64/simd.ts) */
  const simdOut: SimdEmitter = { i: emit, k: bytes => `XMMWORD PTR [rip + ${m.vconst(bytes)}]`, r: R };

  // shrink-wrapping (x64/shrink.ts): the prologue at the start of block P when only P's region needs the frame
  const wrap = fo.pinMemsize ? null : prologueBlock(f, new Set(saved), frame.size > 0);
  // a block that only jumps on, with no copies to make (a split edge whose copies were coalesced away), is not
  // emitted: branches to it go to its target
  const forward = new Map<AnyBlock, AnyBlock>();
  for (const b of f.blocks) {
    if (b === f.entry || b === wrap?.P || b.params.length) continue; // the prologue's block is emitted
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
  for (const b of [...forward.keys()]) if (forward.has(resolve(b))) forward.delete(resolve(b)); // a cycle of jumps stays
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

  // Computed goto (mid's goto.ts). The function has one jreg; a block that jumps to it gets the block that ends in it
  // instead, in line: registers are assigned, so the copy finds every value where the block does.
  const gotos = (f.blocks as AnyBlock[]).filter(b => (b.terminator as V | null)?.kind === 'jreg');
  const copied = gotos.length === 1 && gotos[0] !== wrap?.P && gotos[0].values().length <= COPIED ? gotos[0] : null;
  /** where each case of the goto is, as a table of offsets from the start of the text, which `codeaddr` reads */
  let labelTable: string | null = null;
  const labelAt = (k: number): string => {
    if (gotos.length !== 1) throw new Error(`${sym}: ${gotos.length} computed gotos: a code address needs one`);
    const g = gotos[0].terminator as V, at = (g.attrs.cases as number[]).indexOf(k);
    if (at < 0) throw new Error(`${sym}: no case ${k} of its goto`);
    if (!labelTable) m.rodata.push('  .p2align 2', `${(labelTable = m.label())}:`, ...(g.targets as AnyBlock[]).map(b => `  .long ${lab(b)} - ${TEXT_SYMBOL}`));
    return `DWORD PTR [rip + ${labelTable} + ${4 * at}]`;
  };

  const prologue = () => {
    for (const r of saved) emit(`push ${r}`);
    if (frame.size) emit(`sub rsp, ${frame.size}`);
    reloadMemsize();
  };
  out.push('  .p2align 4', `${sym}:`);
  if (!wrap) prologue();

  const epilogue = (blk: AnyBlock, exit = 'ret') => {
    if (!wrap || wrap.region.has(blk)) {
      if (frame.size) emit(`add rsp, ${frame.size}`);
      for (const r of [...saved].reverse()) emit(`pop ${r}`);
    }
    emit(exit);
  };

  /** the copies of an edge: parameters that are used get their argument's register */
  const edgeCopies = (target: AnyBlock, args: V[]) => {
    const params = target.params as V[];
    const byCls: Record<string, Move[]> = { g: [], x: [] };
    params.forEach((p, i) => {
      if (!p.uses.length) return;
      byCls[clsOf(p)!].push({ dst: reg(p), src: reg(args[i]) });
    });
    for (const mv of sequentialize(byCls.g, 'r11')) emit(`mov ${mv.dst}, ${mv.src}`);
    for (const mv of sequentialize(byCls.x, 'xmm15')) emit(`movaps ${mv.dst}, ${mv.src}`);
  };

  order.forEach((blk, bi) => {
    const next = order[bi + 1];
    if (tops.has(blk)) out.push('  .p2align 4');
    out.push(`${labels.get(blk)}:`);
    if (wrap?.P === blk) prologue();
    // copies of the edge into this block that go at its start
    const ins = incoming.get(blk)!;
    if (ins.length && blk.params.length) {
      const { t, k } = ins[0];
      if ((t.targets as AnyBlock[]).length > 1 && edgeCopyPlace(t.block!, incoming, k) === 'start')
        edgeCopies(blk, (t.edges as { args: V[] }[])[k].args);
    }
    body(blk, next);
  });

  /** a block's instructions and its terminator */
  function body(blk: AnyBlock, next: AnyBlock | undefined) {
    let prev: V | null = null;
    for (const v of blk.values() as V[]) {
      if (v.kind === 'arg') continue;
      const firstLine = out.length;
      if (v.op.terminator) terminator(v, blk, next);
      else if (v.kind === 'reload' && !v.uses.some((u: V) => registerReads(u, v).length)) continue; // nobody reads it
      else if (v.kind === 'reload' && prev?.kind === 'spill' && prev.attrs.slot === v.attrs.slot) {
        // a reload right after the store of its slot: the value is still in the stored register
        const r = reg(prev.args[0]);
        if (r !== reg(v)) emit(v.attrs.cls === 'x' ? `movaps ${reg(v)}, ${r}` : `mov ${reg(v)}, ${r}`);
      } else instr(v);
      if (fo.origins && v.kind !== 'ret') {
        for (let j = firstLine; j < out.length; j++)
          if (out[j].startsWith('  ') && !out[j].startsWith('  .')) fo.origins[j] ??= v; // a copied block's lines have theirs
      }
      prev = v;
    }
  }

  function jumpTo(target: AnyBlock, next: AnyBlock | undefined) {
    if (resolve(target) !== next) emit(`jmp ${lab(target)}`);
  }
  /** a two-way branch: `cc` (taken to `then`) and its inverse */
  function branch2(cc: string, inv: string, then: AnyBlock, els: AnyBlock, next: AnyBlock | undefined) {
    if (resolve(then) === next) emit(`j${inv} ${lab(els)}`);
    else {
      emit(`j${cc} ${lab(then)}`);
      jumpTo(els, next);
    }
  }

  function checkTarget(v: V) {
    if (reg(v.args[0]) !== 'rax') throw new Error(`${v.ref}: call_indirect index not in rax`);
    emit(`mov r11, QWORD PTR [rip + ${m.ctx} + ${m.layout.table(v.attrs.table)}]`);
    emit(`cmp eax, DWORD PTR [r11 + ${TABLE.size}]`);
    emit(`jae ${trapLabel(TRAP.undefinedElement)}`);
    emit(`mov r11, QWORD PTR [r11 + ${TABLE.elems}]`);
    emit(`mov rax, QWORD PTR [r11 + rax*8]`);
    emit(`test rax, rax`);
    emit(`je ${trapLabel(TRAP.uninitializedElement)}`);
    emit(`mov r11, QWORD PTR [rip + ${m.ctx} + ${m.layout.typeid(v.attrs.sig)}]`);
    emit(`cmp r11, QWORD PTR [rax + ${FUNC.typeid}]`);
    emit(`jne ${trapLabel(TRAP.indirectCallTypeMismatch)}`);
  }

  function terminator(v: V, blk: AnyBlock, next: AnyBlock | undefined) {
    const t = v.targets as AnyBlock[] | null;
    // a terminator with one successor (a jump, a switch with only a default) does its edge's copies first
    if (t && t.length === 1) {
      const e = (v.edges as { block: AnyBlock; args: V[] }[])[0];
      edgeCopies(e.block, e.args);
    }
    switch (v.kind) {
      case 'jump':
        if (copied && resolve(t![0]) === copied && copied !== next) return body(copied, undefined);
        return jumpTo(t![0], next);
      case 'jreg':
        emit(`lea r11, [rip + ${TEXT_SYMBOL}]`);
        emit(`add r11, ${reg(v.args[0])}`);
        return emit('jmp r11');
      case 'ret':
        return epilogue(blk);
      case 'tailjmp':
        return epilogue(blk, `jmp ${v.attrs.sym}`);
      case 'tailjmpr':
        if (v.attrs.addr) {
          emit(`lea r11, [rip + ${TEXT_SYMBOL}]`);
          emit('add r11, rax');
          return epilogue(blk, 'jmp r11');
        }
        if (v.attrs.tab === undefined) {
          checkTarget(v);
          return epilogue(blk, `jmp QWORD PTR [rax + ${FUNC.code}]`);
        }
        if (v.attrs.size !== undefined) {
          emit(`cmp eax, ${v.attrs.size}`);
          emit(`jae ${trapLabel(TRAP.undefinedElement)}`);
        }
        emit(`lea r11, [rip + ${v.attrs.tab}]`);
        return epilogue(blk, 'jmp QWORD PTR [r11 + rax*8]');
      case 'trapc':
        return emit(`jmp ${trapLabel(v.attrs.code)}`);
      case 'brt': {
        const w = v.attrs.w;
        const a = R(reg(v.args[0]), w);
        emit(`test ${a}, ${a}`);
        return branch2(v.attrs.cc, INVERT[v.attrs.cc], t![0], t![1], next);
      }
      case 'brc':
        emit(`cmp ${R(reg(v.args[0]), v.attrs.w)}, ${R(reg(v.args[1]), v.attrs.w)}`);
        return branch2(v.attrs.cc, INVERT[v.attrs.cc], t![0], t![1], next);
      case 'brci':
        emit(`cmp ${R(reg(v.args[0]), v.attrs.w)}, ${v.attrs.imm}`);
        return branch2(v.attrs.cc, INVERT[v.attrs.cc], t![0], t![1], next);
      case 'brf':
        return floatBranch(v, t![0], t![1], next);
      case 'bro':
        overflowOp(v);
        return branch2('o', 'no', t![0], t![1], next);
      case 'brinb':
        endOfAccess(reg(v.args[0]), v.attrs.scale, BigInt(v.attrs.disp) + BigInt(v.attrs.end));
        emit(`cmp r11, ${memsize}`);
        return branch2('be', 'a', t![0], t![1], next);
      case 'switch': {
        const idx = reg(v.args[0]);
        const n = v.attrs.cases.length;
        const jt = m.label();
        if (n) {
          emit(`cmp ${R(idx, 32)}, ${n}`);
          emit(`jae ${lab(t![n])}`);
          emit(`lea r11, [rip + ${jt}]`);
          emit(`jmp QWORD PTR [r11 + ${idx}*8]`);
          m.rodata.push('  .p2align 3', `${jt}:`, ...t!.slice(0, n).map(b => `  .quad ${lab(b)}`));
        } else jumpTo(t![0], next);
        return;
      }
    }
    throw new Error(`emit: no terminator ${v.kind}`);
  }

  function floatBranch(v: V, then: AnyBlock, els: AnyBlock, next: AnyBlock | undefined) {
    const s = v.attrs.w === 32 ? 'ss' : 'sd';
    const a = reg(v.args[0]),
      b = reg(v.args[1]);
    const L = lab;
    switch (v.attrs.cc) {
      case 'eq':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`jne ${L(els)}`);
        emit(`jp ${L(els)}`);
        return jumpTo(then, next);
      case 'ne':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`jne ${L(then)}`);
        emit(`jp ${L(then)}`);
        return jumpTo(els, next);
      case 'lt':
        emit(`ucomi${s} ${b}, ${a}`);
        return branch2('a', 'be', then, els, next);
      case 'gt':
        emit(`ucomi${s} ${a}, ${b}`);
        return branch2('a', 'be', then, els, next);
      case 'le':
        emit(`ucomi${s} ${b}, ${a}`);
        return branch2('ae', 'b', then, els, next);
      case 'ge':
        emit(`ucomi${s} ${a}, ${b}`);
        return branch2('ae', 'b', then, els, next);
    }
    throw new Error(`emit: float branch ${v.attrs.cc}`);
  }

  function instr(v: V) {
    const a = v.attrs;
    const d = () => reg(v);
    const x = (i: number) => reg(v.args[i]);
    switch (v.kind) {
      case 'inreg':
        return;
      case 'copy':
      case 'split': {
        const s = x(0),
          t = d();
        if (s === t) return;
        return emit(clsOf(v) === 'x' ? `movaps ${t}, ${s}` : `mov ${t}, ${s}`);
      }
      case 'ldarg': {
        const at = `[rsp + ${frame.incoming + 8 * a.k}]`;
        return emit(a.cls === 'x' ? `movsd ${d()}, QWORD PTR ${at}` : `mov ${d()}, QWORD PTR ${at}`);
      }
      case 'imm':
        return emitImm(d(), a.w, a.value);
      case 'fimm':
        if (BigInt(a.bits) === 0n) return emit(`xorps ${d()}, ${d()}`);
        return emit(`${a.w === 32 ? 'movss' : 'movsd'} ${d()}, ${PTR[a.w]} [rip + ${m.fconst(a.bits, a.w)}]`);
      case 'lea': {
        const disp = a.disp ? ` ${a.disp < 0 ? '-' : '+'} ${Math.abs(a.disp)}` : '';
        return emit(`lea ${R(d(), a.w)}, [${x(0)} + ${x(1)}${a.scale !== 1 ? `*${a.scale}` : ''}${disp}]`);
      }
      case 'leai':
        if (a.disp === 0) return d() === x(0) && a.w === 64 ? undefined : emit(`mov ${R(d(), a.w)}, ${R(x(0), a.w)}`);
        return emit(`lea ${R(d(), a.w)}, [${x(0)} ${a.disp < 0 ? '-' : '+'} ${Math.abs(a.disp)}]`);
      case 'alu':
        tiedCheck(v);
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(1), a.w)}`);
      case 'alui':
        tiedCheck(v);
        return emit(`${a.o} ${R(d(), a.w)}, ${a.imm}`);
      case 'imuli':
        return emit(`imul ${R(d(), a.w)}, ${R(x(0), a.w)}, ${a.imm}`);
      case 'shift':
        tiedCheck(v);
        if (x(1) !== 'rcx') throw new Error(`${v.ref}: shift count not in rcx`);
        return emit(`${a.o} ${R(d(), a.w)}, cl`);
      case 'shifti':
        tiedCheck(v);
        if (a.imm === 0) return;
        return emit(`${a.o} ${R(d(), a.w)}, ${a.imm}`);
      case 'un':
        return emit(`${a.o} ${R(d(), a.w)}, ${R(x(0), a.w)}`);
      case 'ext':
        return emit(
          {
            s8_32: `movsx ${R(d(), 32)}, ${R(x(0), 8)}`,
            s16_32: `movsx ${R(d(), 32)}, ${R(x(0), 16)}`,
            s8_64: `movsx ${R(d(), 64)}, ${R(x(0), 8)}`,
            s16_64: `movsx ${R(d(), 64)}, ${R(x(0), 16)}`,
            s32_64: `movsxd ${R(d(), 64)}, ${R(x(0), 32)}`,
            u32: `mov ${R(d(), 32)}, ${R(x(0), 32)}`,
          }[a.o as 'u32'],
        );
      case 'div':
        return emitDiv(v);
      case 'mulh':
        if (x(0) !== 'rax' || d() !== 'rdx') throw new Error(`${v.ref}: high multiply registers`);
        return emit(`${a.signed ? 'imul' : 'mul'} ${R(x(1), 64)}`);
      case 'setcc':
        emit(`cmp ${R(x(0), a.w)}, ${R(x(1), a.w)}`);
        return setcc(a.cc, d());
      case 'setcci':
        emit(`cmp ${R(x(0), a.w)}, ${a.imm}`);
        return setcc(a.cc, d());
      case 'settest':
        emit(`test ${R(x(0), a.w)}, ${R(x(0), a.w)}`);
        return setcc(a.cc, d());
      case 'fsetcc':
        return emitFsetcc(v);
      case 'ovf':
        overflowOp(v);
        return setcc('o', d());
      case 'cmov':
        tiedCheck(v);
        emit(`test ${R(x(2), 32)}, ${R(x(2), 32)}`);
        return emit(`cmovne ${R(d(), a.w)}, ${R(x(1), a.w)}`);
      case 'cmovc':
        tiedCheck(v);
        emit(`cmp ${R(x(2), a.cw)}, ${R(x(3), a.cw)}`);
        return emit(`cmov${a.cc} ${R(d(), a.w)}, ${R(x(1), a.w)}`);
      case 'cmovci':
        tiedCheck(v);
        emit(`cmp ${R(x(2), a.cw)}, ${a.imm}`);
        return emit(`cmov${a.cc} ${R(d(), a.w)}, ${R(x(1), a.w)}`);
      case 'fsel': {
        tiedCheck(v);
        const l = m.label();
        emit(`test ${R(x(2), 32)}, ${R(x(2), 32)}`);
        emit(`je ${l}`);
        emit(`movaps ${d()}, ${x(1)}`);
        return out.push(`${l}:`);
      }
      case 'exnload': {
        const k = LOAD_KINDS[a.ty];
        return emit(`${k.asm} ${k.cls === 'x' ? d() : R(d(), k.w)}, ${k.size} PTR [${x(0)}${plus(a.disp)}]`);
      }
      case 'hoststore': {
        const k = LOAD_KINDS[a.ty];
        return emit(`${k.asm} ${k.size} PTR [${x(0)}${plus(a.disp)}], ${k.cls === 'x' ? x(1) : R(x(1), k.w)}`);
      }
      case 'load': {
        const k = LOAD_KINDS[a.ty];
        return emit(`${k.asm} ${k.cls === 'x' ? d() : R(d(), k.w)}, ${k.size} PTR [r15 + ${indexed(x(0), a.scale)}${plus(a.disp)}]`);
      }
      case 'store': {
        const k = STORE_KINDS[a.ty];
        return emit(`${k.asm} ${k.size} PTR [r15 + ${indexed(x(0), a.scale)}${plus(a.disp)}], ${k.cls === 'x' ? x(1) : R(x(1), k.w)}`);
      }
      case 'storei':
        return emit(`mov ${STORE_KINDS[a.ty].size} PTR [r15 + ${indexed(x(0), a.scale)}${plus(a.disp)}], ${a.imm}`);
      case 'memcheck':
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(a.end));
        emit(`cmp r11, ${memsize}`);
        return emit(`ja ${trapLabel(TRAP.memoryOutOfBounds)}`);
      case 'memchecks': {
        // fast: address + max(c + end) <= size implies every member; else the members one by one, out of line
        const items = a.items as [number, number][];
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(Math.max(...items.map(([c, e]) => c + e))));
        emit(`cmp r11, ${memsize}`);
        const slow = `${m.label()}_cold`,
          back = m.label();
        emit(`ja ${slow}`);
        slowChecks.push({ slow, back, index: x(0), scale: a.scale, disp: a.disp, items });
        return out.push(`${back}:`);
      }
      case 'inbounds':
        endOfAccess(x(0), a.scale, BigInt(a.disp) + BigInt(a.end));
        emit(`cmp r11, ${memsize}`);
        emit(`setbe ${R(d(), 8)}`);
        return emit(`movzx ${R(d(), 32)}, ${R(d(), 8)}`);
      case 'gget': {
        const k = LOAD_KINDS[a.ty];
        let mem = `${k.size} PTR [rip + ${m.ctx} + ${a.off}]`;
        if (a.ind) {
          emit(`mov r11, QWORD PTR [rip + ${m.ctx} + ${a.off}]`);
          mem = `${k.size} PTR [r11]`;
        }
        return emit(`${k.asm} ${k.cls === 'x' ? d() : R(d(), k.w)}, ${mem}`);
      }
      case 'gset': {
        const k = LOAD_KINDS[a.ty];
        let mem = `${k.size} PTR [rip + ${m.ctx} + ${a.off}]`;
        if (a.ind) {
          emit(`mov r11, QWORD PTR [rip + ${m.ctx} + ${a.off}]`);
          mem = `${k.size} PTR [r11]`;
        }
        return emit(`${k.asm} ${mem}, ${k.cls === 'x' ? x(0) : R(x(0), k.w)}`);
      }
      case 'symaddr':
        return emit(`lea ${d()}, [rip + ${a.sym}]`);
      case 'ctxaddr':
        return emit(`lea ${d()}, [rip + ${m.ctx} + ${a.off}]`);
      case 'codeaddr':
        return emit(`mov ${R(d(), 32)}, ${labelAt(a.case)}`);
      case 'codeof':
        emit(`mov r11d, ${a.size}`);
        emit(`cmp ${R(x(0), 32)}, r11d`);
        emit(`cmovb r11d, ${R(x(0), 32)}`);
        emit(`lea ${d()}, [rip + ${a.tab}_at]`);
        return emit(`mov ${R(d(), 32)}, DWORD PTR [${d()} + r11*4]`);
      case 'fop':
        return emitFop(v);
      case 'fopm':
        tiedCheck(v);
        return emit(`${a.o}s${a.w === 32 ? 's' : 'd'} ${d()}, ${PTR[a.w]} [r15 + ${indexed(x(1), a.scale)}${plus(a.disp)}]`);
      case 'alum':
        tiedCheck(v);
        return emit(`${a.o} ${R(d(), a.w)}, ${PTR[a.w]} [r15 + ${indexed(x(1), a.scale)}${plus(a.disp)}]`);
      case 'fopc':
        tiedCheck(v);
        return emit(`${a.o}s${a.w === 32 ? 's' : 'd'} ${d()}, ${PTR[a.w]} [rip + ${m.fconst(a.bits, a.w)}]`);
      case 'fun': {
        const s = a.w === 32 ? 's' : 'd';
        if (a.o === 'sqrt') return emit(`sqrts${s} ${d()}, ${x(0)}`);
        tiedCheck(v);
        if (a.o === 'abs') return emit(`andp${s} ${d()}, XMMWORD PTR [rip + ${m.mask(`abs${a.w}`)}]`);
        if (a.o === 'neg') return emit(`xorp${s} ${d()}, XMMWORD PTR [rip + ${m.mask(`sign${a.w}`)}]`);
        throw new Error(`emit: fun ${a.o}`);
      }
      case 'fround':
        return emit(`rounds${a.w === 32 ? 's' : 'd'} ${d()}, ${x(0)}, ${a.mode | 8}`);
      case 'cvt':
        return emitCvt(v);
      case 'call':
        if (m.callSites) {
          const label = `__ctkw_pc${m.callSites.size}`;
          m.callSites.set(label, v);
          out.push(`${label}:`);
        }
        emit(`call ${a.sym}`);
        return reloadMemsize();
      case 'calli':
        emit(`mov rax, QWORD PTR [rip + ${m.ctx} + ${m.layout.importFunc(a.k)}]`);
        emit(`mov r15, QWORD PTR [rax + ${FUNC.membase}]`);
        emit(`call QWORD PTR [rax + ${FUNC.code}]`);
        emit(`mov r15, QWORD PTR [rip + ${m.ctx} + ${CTX.membase}]`);
        return reloadMemsize();
      case 'callr':
        checkTarget(v);
        emit(`mov r15, QWORD PTR [rax + ${FUNC.membase}]`);
        emit(`call QWORD PTR [rax + ${FUNC.code}]`);
        emit(`mov r15, QWORD PTR [rip + ${m.ctx} + ${CTX.membase}]`);
        return reloadMemsize();
      case 'rtcall':
        emit(`call ${a.func}@PLT`);
        return reloadMemsize();
      case 'tailarg': {
        const at = `[rsp + ${frame.incoming + 8 * a.k}]`;
        if (a.words === 2) return emit(`movdqu XMMWORD PTR ${at}, ${x(0)}`);
        return emit(clsOf(v.args[0]) === 'x' ? `movsd QWORD PTR ${at}, ${x(0)}` : `mov QWORD PTR ${at}, ${x(0)}`);
      }
      case 'outarg': {
        const at = `[rsp + ${8 * a.k}]`;
        return emit(clsOf(v.args[0]) === 'x' ? `movsd QWORD PTR ${at}, ${x(0)}` : `mov QWORD PTR ${at}, ${x(0)}`);
      }
      case 'resaddr':
        return emit(`lea ${d()}, [rsp + ${frame.localsBase}]`);
      case 'resload': {
        const at = `QWORD PTR [rsp + ${frame.localsBase + 8 * a.i}]`;
        return emit(a.cls === 'x' ? `movsd ${d()}, ${at}` : `mov ${d()}, ${at}`);
      }
      case 'retstore': {
        const at = `QWORD PTR [${x(0)} + ${8 * a.i}]`;
        return emit(clsOf(v.args[1]) === 'x' ? `movsd ${at}, ${x(1)}` : `mov ${at}, ${x(1)}`);
      }
      case 'spill':
        return emit(clsOf(v.args[0]) === 'x' ? `${xmove} ${xslot(a.slot)}, ${x(0)}` : `mov ${slot(a.slot)}, ${x(0)}`);
      case 'reload':
        return emit(a.cls === 'x' ? `${xmove} ${d()}, ${xslot(a.slot)}` : `mov ${d()}, ${slot(a.slot)}`);
      // SIMD (x64/simd.ts)
      case 'vop': {
        const t = simdInfo(a.simd, a as SimdAttrs).tied;
        if (t !== undefined && reg(v) !== reg(v.args[t])) throw new Error(`${v.ref} (${a.simd}): tied operand in ${reg(v.args[t])}, result in ${reg(v)}`);
        return SIMD_X64[a.simd].emit(simdOut, d(), (v.args as V[]).map(reg), a as SimdAttrs);
      }
      case 'vload': {
        if (v.args.length > 1 && reg(v) !== x(1)) throw new Error(`${v.ref} (${a.simd}): tied operand in ${x(1)}, result in ${reg(v)}`);
        return simdMemory(simdOut, a.simd, d(), null, `[r15 + ${indexed(x(0), a.scale)}${plus(a.disp)}]`, a.lane);
      }
      case 'vstore':
        return simdMemory(simdOut, a.simd, '', x(1), `[r15 + ${indexed(x(0), a.scale)}${plus(a.disp)}]`, a.lane);
      case 'vldarg':
        return emit(`movdqu ${d()}, XMMWORD PTR [rsp + ${frame.incoming + 8 * a.k}]`);
      case 'voutarg':
        return emit(`movdqu XMMWORD PTR [rsp + ${8 * a.k}], ${x(0)}`);
      case 'vresload':
        return emit(`movdqu ${d()}, XMMWORD PTR [rsp + ${frame.localsBase + 8 * a.i}]`);
      case 'vretstore':
        return emit(`movdqu XMMWORD PTR [${x(0)} + ${8 * a.i}], ${x(1)}`);
    }
    throw new Error(`emit: no instruction for ${v.kind}`);
  }

  /** r11 = index*scale + end, computed in 64 bits (the index register holds a zero-extended i32) */
  function endOfAccess(index: string, scale: number, end: bigint) {
    if (end >= -0x80000000n && end < 0x80000000n) return emit(`lea r11, [${indexed(index, scale)}${plus(end)}]`);
    emit(`mov r11, ${end}`);
    emit(`lea r11, [r11 + ${indexed(index, scale)}]`);
  }

  function tiedCheck(v: V) {
    if (reg(v) !== reg(v.args[0])) throw new Error(`${v.ref} (${v.kind}): tied operand in ${reg(v.args[0])}, result in ${reg(v)}`);
  }

  function emitImm(d: string, w: number, value: number | bigint) {
    const n = BigInt.asIntN(64, BigInt(value));
    if (w === 32) {
      const u = Number(n) >>> 0;
      return u === 0 ? emit(`xor ${R(d, 32)}, ${R(d, 32)}`) : emit(`mov ${R(d, 32)}, ${u}`);
    }
    if (n === 0n) return emit(`xor ${R(d, 32)}, ${R(d, 32)}`);
    if (n > 0n && n < 0x100000000n) return emit(`mov ${R(d, 32)}, ${n}`);
    if (n >= -0x80000000n && n < 0x80000000n) return emit(`mov ${d}, ${n}`);
    return emit(`movabs ${d}, ${n}`);
  }

  /** the operation of an overflow predicate (ovf, bro), which sets OF: on r11, the scratch register; sub as a cmp */
  function overflowOp(v: V) {
    const a = v.attrs;
    const left = R(reg(v.args[0]), a.w);
    const right = a.imm !== undefined ? String(a.imm) : R(reg(v.args[1]), a.w);
    const r11 = R('r11', a.w);
    if (a.o === 'sub') return emit(`cmp ${left}, ${right}`);
    if (a.o === 'mul' && a.imm !== undefined) return emit(`imul ${r11}, ${left}, ${right}`);
    emit(`mov ${r11}, ${left}`);
    emit(`${a.o === 'mul' ? 'imul' : 'add'} ${r11}, ${right}`);
  }

  function setcc(cc: string, d: string) {
    emit(`set${cc} ${R(d, 8)}`);
    emit(`movzx ${R(d, 32)}, ${R(d, 8)}`);
  }

  function emitFsetcc(v: V) {
    const s = v.attrs.w === 32 ? 'ss' : 'sd';
    const a = reg(v.args[0]),
      b = reg(v.args[1]),
      d = reg(v);
    const d8 = R(d, 8);
    switch (v.attrs.cc) {
      case 'eq':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`sete ${d8}`);
        emit(`setnp r11b`);
        emit(`and ${d8}, r11b`);
        break;
      case 'ne':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`setne ${d8}`);
        emit(`setp r11b`);
        emit(`or ${d8}, r11b`);
        break;
      case 'lt':
        emit(`ucomi${s} ${b}, ${a}`);
        emit(`seta ${d8}`);
        break;
      case 'gt':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`seta ${d8}`);
        break;
      case 'le':
        emit(`ucomi${s} ${b}, ${a}`);
        emit(`setae ${d8}`);
        break;
      case 'ge':
        emit(`ucomi${s} ${a}, ${b}`);
        emit(`setae ${d8}`);
        break;
      default:
        throw new Error(`emit: fsetcc ${v.attrs.cc}`);
    }
    emit(`movzx ${R(d, 32)}, ${d8}`);
  }

  function emitDiv(v: V) {
    const { w, signed, rem } = v.attrs;
    const b = reg(v.args[1]);
    if (reg(v.args[0]) !== 'rax' || reg(v) !== (rem ? 'rdx' : 'rax')) throw new Error(`${v.ref}: division registers`);
    const B = R(b, w);
    emit(`test ${B}, ${B}`);
    emit(`je ${trapLabel(TRAP.divByZero)}`);
    if (!signed) {
      emit(`xor edx, edx`);
      return emit(`div ${B}`);
    }
    const l1 = m.label(),
      l2 = m.label();
    emit(`cmp ${B}, -1`);
    emit(`jne ${l1}`);
    if (rem) {
      emit(`xor edx, edx`);
      emit(`jmp ${l2}`);
    } else if (w === 32) {
      emit(`cmp eax, 0x80000000`);
      emit(`je ${trapLabel(TRAP.overflow)}`);
    } else {
      emit(`movabs r11, 0x8000000000000000`);
      emit(`cmp rax, r11`);
      emit(`je ${trapLabel(TRAP.overflow)}`);
    }
    out.push(`${l1}:`);
    emit(w === 32 ? 'cdq' : 'cqo');
    emit(`idiv ${B}`);
    out.push(`${l2}:`);
  }

  function emitFop(v: V) {
    tiedCheck(v);
    const { w, o: op } = v.attrs;
    const s = w === 32 ? 's' : 'd';
    const d = reg(v),
      b = reg(v.args[1]);
    switch (op) {
      case 'add':
      case 'sub':
      case 'mul':
      case 'div':
        return emit(`${op}s${s} ${d}, ${b}`);
      case 'min':
      case 'max': {
        const nan = m.label(),
          ne = m.label(),
          done = m.label();
        emit(`ucomis${s} ${d}, ${b}`);
        emit(`jp ${nan}`);
        emit(`jne ${ne}`);
        // equal: the zeros' signs decide (min: -0 if either is; max: +0 unless both are -0)
        emit(`${op === 'min' ? 'or' : 'and'}p${s} ${d}, ${b}`);
        emit(`jmp ${done}`);
        out.push(`${nan}:`);
        emit(`adds${s} ${d}, ${b}`);
        emit(`jmp ${done}`);
        out.push(`${ne}:`);
        emit(`${op}s${s} ${d}, ${b}`);
        return out.push(`${done}:`);
      }
      case 'copysign':
        emit(`movaps xmm15, ${b}`);
        emit(`andp${s} xmm15, XMMWORD PTR [rip + ${m.mask(`sign${w}`)}]`);
        emit(`andp${s} ${d}, XMMWORD PTR [rip + ${m.mask(`abs${w}`)}]`);
        return emit(`orp${s} ${d}, xmm15`);
    }
    throw new Error(`emit: fop ${op}`);
  }

  function emitCvt(v: V) {
    const op: string = v.attrs.o;
    const d = reg(v),
      a = reg(v.args[0]);
    const [to, rest] = op.split('.');
    const from = rest.match(/(i32|i64|f32|f64)/)![1];
    const fs = from === 'f32' ? 'ss' : 'sd';
    const unsigned = rest.endsWith('_u');
    switch (true) {
      case op === 'i32.reinterpret_f32':
        return emit(`movd ${R(d, 32)}, ${a}`);
      case op === 'i64.reinterpret_f64':
        return emit(`movq ${d}, ${a}`);
      case op === 'f32.reinterpret_i32':
        return emit(`movd ${d}, ${R(a, 32)}`);
      case op === 'f64.reinterpret_i64':
        return emit(`movq ${d}, ${a}`);
      case op === 'f64.promote_f32':
        return emit(`cvtss2sd ${d}, ${a}`);
      case op === 'f32.demote_f64':
        return emit(`cvtsd2ss ${d}, ${a}`);
      case rest.startsWith('convert'): {
        const ts = to === 'f32' ? 'ss' : 'sd';
        // an i32 is zero-extended in its register: unsigned i32 converts as a signed i64
        if (from === 'i32') {
          emit(`xorps ${d}, ${d}`);
          return emit(`cvtsi2${ts} ${d}, ${unsigned ? a : R(a, 32)}`);
        }
        if (!unsigned) {
          emit(`xorps ${d}, ${d}`);
          return emit(`cvtsi2${ts} ${d}, ${a}`);
        }
        // u64: halve with the low bit kept (round to odd), convert, double
        const big = m.label(),
          done = m.label();
        emit(`xorps ${d}, ${d}`);
        emit(`test ${a}, ${a}`);
        emit(`js ${big}`);
        emit(`cvtsi2${ts} ${d}, ${a}`);
        emit(`jmp ${done}`);
        out.push(`${big}:`);
        emit(`mov r11, ${a}`);
        emit(`shr r11, 1`);
        emit(`push ${a}`);
        emit(`and ${R(a, 32)}, 1`);
        emit(`or r11, ${a}`);
        emit(`pop ${a}`);
        emit(`cvtsi2${ts} ${d}, r11`);
        emit(`add${ts} ${d}, ${d}`);
        return out.push(`${done}:`);
      }
      case rest.startsWith('trunc_sat'):
        return truncSat(to, from, fs, unsigned, d, a);
      case rest.startsWith('trunc'):
        return truncTrap(to, from, fs, unsigned, d, a);
    }
    throw new Error(`emit: cvt ${op}`);
  }

  /** bounds: x must be > lo and < hi (as f32 or f64 constants) for the conversion to be defined */
  function bound(from: string, x: number): string {
    return `${from === 'f32' ? 'DWORD' : 'QWORD'} PTR [rip + ${m.fconst(floatBits(x, from), from === 'f32' ? 32 : 64)}]`;
  }

  function truncTrap(to: string, from: string, fs: string, unsigned: boolean, d: string, a: string) {
    const w = to === 'i32' ? 32 : 64;
    emit(`ucomi${fs} ${a}, ${a}`);
    emit(`jp ${trapLabel(TRAP.invalidConversion)}`);
    // the open interval (lo, hi) of values whose truncation fits
    const lo = unsigned ? -1 : w === 32 ? (from === 'f32' ? -2147483904 : -2147483649) : from === 'f32' ? -9223373136366403584 : -9223372036854777856;
    const hi = unsigned ? 2 ** w : 2 ** (w - 1);
    emit(`ucomi${fs} ${a}, ${bound(from, lo)}`);
    emit(`jbe ${trapLabel(TRAP.overflow)}`);
    emit(`ucomi${fs} ${a}, ${bound(from, hi)}`);
    emit(`jae ${trapLabel(TRAP.overflow)}`);
    convertInRange(w, from, fs, unsigned, d, a);
  }

  /** a conversion of a value known to be in range and not NaN */
  function convertInRange(w: number, from: string, fs: string, unsigned: boolean, d: string, a: string) {
    if (!unsigned || w === 32) {
      // signed, or u32 through a 64-bit conversion
      if (w === 32 && !unsigned) return emit(`cvtt${fs}2si ${R(d, 32)}, ${a}`);
      emit(`cvtt${fs}2si ${d}, ${a}`);
      if (w === 32) emit(`mov ${R(d, 32)}, ${R(d, 32)}`);
      return;
    }
    // u64: below 2^63 directly, else subtract 2^63 and set the top bit
    const big = m.label(),
      done = m.label();
    emit(`ucomi${fs} ${a}, ${bound(from, 2 ** 63)}`);
    emit(`jae ${big}`);
    emit(`cvtt${fs}2si ${d}, ${a}`);
    emit(`jmp ${done}`);
    out.push(`${big}:`);
    emit(`movaps xmm15, ${a}`);
    emit(`sub${fs} xmm15, ${bound(from, 2 ** 63)}`);
    emit(`cvtt${fs}2si ${d}, xmm15`);
    emit(`btc ${d}, 63`);
    out.push(`${done}:`);
  }

  function truncSat(to: string, from: string, fs: string, unsigned: boolean, d: string, a: string) {
    const w = to === 'i32' ? 32 : 64;
    if (!unsigned) {
      // signed: cvtt*2si gives the truncation, or the integer indefinite (the minimum) for NaN and out of range. `cmp d,
      // 1` overflows exactly for the minimum, so only then are NaN (0) and the high side (the maximum) told apart; a
      // value that truncates to the minimum, or is below it, keeps it
      const done = m.label(),
        zero = m.label();
      convertInRange(w, from, fs, false, d, a);
      emit(`cmp ${R(d, w)}, 1`);
      emit(`jno ${done}`);
      emit(`ucomi${fs} ${a}, ${a}`);
      emit(`jp ${zero}`);
      emit(`ucomi${fs} ${a}, ${bound(from, 0)}`);
      emit(`jb ${done}`);
      emitImm(d, w, w === 32 ? 0x7fffffff : 0x7fffffffffffffffn);
      emit(`jmp ${done}`);
      out.push(`${zero}:`);
      emitImm(d, 64, 0n);
      out.push(`${done}:`);
      return;
    }
    const zero = m.label(),
      low = m.label(),
      high = m.label(),
      done = m.label();
    emit(`ucomi${fs} ${a}, ${a}`);
    emit(`jp ${zero}`);
    if (unsigned) {
      emit(`ucomi${fs} ${a}, ${bound(from, 0)}`);
      emit(`jbe ${zero}`);
    } else {
      emit(`ucomi${fs} ${a}, ${bound(from, -(2 ** (w - 1)))}`);
      emit(`jb ${low}`);
    }
    emit(`ucomi${fs} ${a}, ${bound(from, unsigned ? 2 ** w : 2 ** (w - 1))}`);
    emit(`jae ${high}`);
    convertInRange(w, from, fs, unsigned, d, a);
    emit(`jmp ${done}`);
    out.push(`${zero}:`);
    emitImm(d, 64, 0n);
    emit(`jmp ${done}`);
    if (!unsigned) {
      out.push(`${low}:`);
      emitImm(d, w, w === 32 ? -2147483648 : -0x8000000000000000n);
      emit(`jmp ${done}`);
    }
    out.push(`${high}:`);
    emitImm(d, w, unsigned ? (w === 32 ? 0xffffffff : 0xffffffffffffffffn) : w === 32 ? 0x7fffffff : 0x7fffffffffffffffn);
    out.push(`${done}:`);
  }

  // the exact tests of mem.checks members, out of line: each member's address wraps as i32.add does
  for (const { slow, back, index, scale, disp, items } of slowChecks) {
    out.push(`${slow}:`);
    for (const [c, e] of items) {
      // the member's address, (index*scale + disp + c) mod 2^32: without a wrap when disp + c is 0 and scale 1
      if (disp + c === 0 && scale === 1) emit(`lea r11, [${index} + ${e}]`);
      else {
        emit(`lea r11d, [${indexed(index, scale)}${plus((disp + c) | 0)}]`);
        emit(`lea r11, [r11 + ${e}]`);
      }
      emit(`cmp r11, ${memsize}`);
      emit(`ja ${trapLabel(TRAP.memoryOutOfBounds)}`);
    }
    emit(`jmp ${back}`);
  }

  // trap stubs: the stack aligned for the call
  for (const code of [...traps].sort((p, q) => p - q)) {
    out.push(`.L${sym}_trap${code}:`);
    emit('and rsp, -16');
    emit(`mov edi, ${code}`);
    emit('call ctkw_trap@PLT');
    emit('ud2');
  }
  return { lines: out };
}

const INVERT: Record<string, string> = { e: 'ne', ne: 'e', l: 'ge', ge: 'l', le: 'g', g: 'le', b: 'ae', ae: 'b', be: 'a', a: 'be', o: 'no', no: 'o' };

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
