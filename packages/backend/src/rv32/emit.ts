// rv32/emit.ts — one allocated function of the RV32 machine IR as `as` lines for packages/rv32's assembler: the frame
// (prologue with the stack check, epilogue), each op as an instruction or a short fixed sequence, the parallel copies
// of the edges, branches laid out with inversion, jump tables, and the out-of-line code at the end of the function
// (slow paths of bounds checks, call_indirect's element traps, the trap stubs).
//
// The frame, from sp up: the outgoing area (stack arguments and stack results of calls), the saved registers (ra if
// the function calls, then the callee-saved registers it uses), the spill slots, padding to 16 bytes. Incoming stack
// words are above it, at sp + F + 4k. Every function that calls, or whose frame is larger than STACK_RESERVE, checks
// the new sp against the context's stack limit; a leaf with a smaller frame relies on the reserve below the limit.

import { isCold } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn, Value } from '@go-go-golems/compiler-toolkit';
import { F, X } from '@go-go-golems/rv32';
import type { Func, Inst, Line, Table } from '@go-go-golems/rv32';
import { CTX32, CTX_SYMBOL, FUNC32, TABLE32, TRAP, TRAP_SYMBOL } from './abi.ts';
import type { Layout32 } from './abi.ts';
import { edgeCopyPlace, incomingEdges, sequentialize } from '../common/edges.ts';
import type { Move } from '../common/edges.ts';
import { layoutBlocks } from '../common/layout.ts';
import { CALLEE_SAVED_F, CALLEE_SAVED_X, LOAD_OPS, STORE_OPS, clsOf } from './ir.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

/** bytes below the stack limit that a leaf function may use without checking */
export const STACK_RESERVE = 1024;

/** the longest block that ends in a computed goto and is copied to where it is jumped to: a fetch and its bounds check */
const COPIED = 12;
/** in such a function, how many lines of code may come before their cold code: a branch reaches 4 KiB (`flushCold`) */
const ISLAND = 800;

const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;
/** a register's number from its ABI name */
const N = (r: string): number => {
  const n = r.startsWith('f') ? (F as Record<string, number>)[r] : (X as Record<string, number>)[r];
  if (n === undefined) throw new Error(`rv32: no register ${r}`);
  return n;
};
const reg = (v: V): string => {
  const r = tk.regs.get(v);
  if (r === undefined) throw new Error(`${v.ref} (${v.kind}) has no register`);
  return r;
};

const BR: Record<string, string> = {
  eq: 'beq', ne: 'bne', lt: 'blt', ge: 'bge', ltu: 'bltu', geu: 'bgeu', gt: 'bgt', le: 'ble', gtu: 'bgtu', leu: 'bleu',
};
const BR0: Record<string, string> = { eq: 'beqz', ne: 'bnez', lt: 'bltz', ge: 'bgez', gt: 'bgtz', le: 'blez' };
export const INVERT: Record<string, string> = {
  eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', ltu: 'geu', geu: 'ltu', gt: 'le', le: 'gt', gtu: 'leu', leu: 'gtu',
};

/** what a line of code was emitted for */
export interface Made {
  /** the machine value */
  value?: Value<any>;
  /** code that computes no value, or a special part of a value's */
  part?: 'prologue' | 'epilogue' | 'copy' | 'slow path' | 'trap';
}

export interface EmitContext {
  /** filled with what each line was emitted for, when given */
  made?: Map<Line, Made>;
  layout: Layout32;
  /** drop a check that an earlier check's fast test of the same register implies (default true; see `regions`) */
  shareChecks?: boolean;
}

export interface FunctionCode {
  func: Func;
  /** the frame's size in bytes */
  frame: number;
}

/** Emit one allocated function under the symbol `sym`. */
export function emitFunction(f: Fn<any>, sym: string, slots: number, m: EmitContext): FunctionCode {
  const code: Line[] = [];
  const cold: Line[] = [];
  let out = code;
  // t6 = s11 + t6Base after constRef made it, until something else writes t6, a call, or a label (control may arrive from
  // elsewhere): the next constant address with the same upper part reuses it (a block's accesses to static data above
  // s11 + 2047: two instructions each before, phase 4b)
  const T6 = N('t6');
  let t6Base: number | null = null;
  // what is being emitted, for m.made
  let made: Made = {};
  const push = (line: Line) => {
    out.push(line);
    m.made?.set(line, made);
  };
  const emitting = (what: Made, body: () => void) => {
    const save = made;
    made = what;
    body();
    made = save;
  };
  const I = (op: string, fields: Omit<Inst, 'op'> = {}) => {
    if (fields.rd === T6 || op === 'call' || op === 'jal' || op === 'jalr') t6Base = null;
    push({ op, ...fields });
  };
  const label = (name: string) => {
    t6Base = null;
    push({ label: name });
  };
  const tables: Table[] = [];
  let nlabels = 0;
  const fresh = (p: string) => `${p}${nlabels++}`;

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
  for (const b of [...forward.keys()]) if (forward.has(resolve(b))) forward.delete(resolve(b)); // a cycle of jumps stays
  const order = layoutBlocks(f, b => (b.terminator as V | null)?.kind === 'trapc' || isCold(b)).filter(b => !forward.has(b));
  const labels = new Map<AnyBlock, string>(order.map((b, i) => [b, `b${i}`]));
  const lab = (b: AnyBlock): string => labels.get(resolve(b))!;
  const incoming = incomingEdges(f);
  const traps = new Set<number>();
  /** how many times the cold code was put out so far, and the length of the code then (`flushCold`) */
  let island = 0,
    since = 0;
  const trapLabel = (code: number) => {
    traps.add(code);
    return island ? `trap${code}.${island}` : `trap${code}`;
  };

  // the frame
  const values = f.values() as V[];
  const used = new Set<string>();
  let outWords = 0,
    calls = false;
  for (const v of values) {
    const r = tk.regs.get(v);
    if (r) used.add(r);
    if (v.kind === 'outarg' || v.kind === 'resload') outWords = Math.max(outWords, v.attrs.k + 1);
    if (v.kind === 'call' || v.kind === 'calli' || v.kind === 'callr') calls = true;
  }
  const saved: string[] = [...(calls ? ['ra'] : []), ...CALLEE_SAVED_X.filter(r => used.has(r)), ...CALLEE_SAVED_F.filter(r => used.has(r))];
  const savedBase = 4 * outWords;
  const slotBase = savedBase + 4 * saved.length;
  const frame = (slotBase + 4 * slots + 15) & ~15;
  const checkStack = calls || frame > STACK_RESERVE;

  /** an sp-relative place: [base register, offset], with t5 as the base when the offset needs more than 12 bits */
  const spRef = (off: number): [string, number] => {
    if (fits12(off)) return ['sp', off];
    I('li', { rd: N('t5'), imm: off | 0 });
    I('add', { rd: N('t5'), rs1: N('t5'), rs2: N('sp') });
    return ['t5', 0];
  };
  /** an s9-relative place (the context), with `tmp` as the base when the offset needs more than 12 bits */
  const ctxRef = (off: number, tmp: string): [string, number] => {
    if (fits12(off)) return ['s9', off];
    I('li', { rd: N(tmp), imm: off | 0 });
    I('add', { rd: N(tmp), rs1: N(tmp), rs2: N('s9') });
    return [tmp, 0];
  };
  const ldr = (r: string) => (r.startsWith('f') ? 'flw' : 'lw');
  const str = (r: string) => (r.startsWith('f') ? 'fsw' : 'sw');
  const load = (op: string, rd: string, at: [string, number]) => I(op, { rd: N(rd), rs1: N(at[0]), imm: at[1] });
  const store = (op: string, rs: string, at: [string, number]) => I(op, { rs1: N(at[0]), rs2: N(rs), imm: at[1] });
  const addSp = (k: number) => {
    if (fits12(k)) I('addi', { rd: N('sp'), rs1: N('sp'), imm: k });
    else {
      I('li', { rd: N('t5'), imm: k | 0 });
      I('add', { rd: N('sp'), rs1: N('sp'), rs2: N('t5') });
    }
  };

  // shrink-wrapping: the blocks reached from the entry without passing a block that needs the frame (a call, the stack,
  // a callee-saved register) run without it; edges from them into the rest go through a copy of the prologue. Only when
  // such a frameless path returns (a recursion's base case), and never through a jump table.
  const CS = new Set<string>([...CALLEE_SAVED_X, ...CALLEE_SAVED_F]);
  const FRAME_OPS = new Set(['call', 'calli', 'callr', 'outarg', 'resload', 'resreg', 'retstore', 'spill', 'reload', 'ldarg']);
  const succs = (b: AnyBlock): AnyBlock[] => ((b.terminator as V | null)?.edges as { block: AnyBlock }[] | undefined)?.map(e => e.block) ?? [];
  const csReg = (x: V): boolean => CS.has(tk.regs.get(x) ?? '');
  const needsFrame = (b: AnyBlock): boolean =>
    (b.values() as V[]).some(v => FRAME_OPS.has(v.kind) || csReg(v) || (v.args as V[]).some(csReg)) ||
    succs(b).some(t => (t.params as V[]).some(p => p.uses.length && csReg(p)));
  const framed = new Set<AnyBlock>((f.blocks as AnyBlock[]).filter(needsFrame));
  for (const work = [...framed]; work.length; ) for (const t of succs(work.pop()!)) if (!framed.has(t)) (framed.add(t), work.push(t));
  const wrap =
    frame > 0 &&
    !framed.has(f.entry) &&
    (f.blocks as AnyBlock[]).some(b => !framed.has(b) && (b.terminator as V | null)?.kind === 'ret') &&
    !(f.blocks as AnyBlock[]).some(b => !framed.has(b) && /^(switch|jreg)$/.test((b.terminator as V | null)?.kind ?? '') && succs(b).some(t => framed.has(resolve(t))));
  const prologue = () =>
    emitting({ part: 'prologue' }, () => {
      if (checkStack) load('lw', 't6', ['s9', CTX32.stackLimit]);
      addSp(-frame);
      if (checkStack) I('bltu', { rs1: N('sp'), rs2: N('t6'), target: trapLabel(TRAP.stackExhausted) });
      saved.forEach((r, i) => store(str(r), r, spRef(savedBase + 4 * i)));
    });
  /** framed blocks entered only from frameless ones: the prologue goes right before them, in line */
  const inlinePro = new Set<AnyBlock>(wrap ? (f.blocks as AnyBlock[]).filter(b => framed.has(b) && (b.preds as AnyBlock[]).every(p => !framed.has(p))) : []);
  /** the label of the code that starts block b: its prologue's when that is in line */
  const startLab = (b: AnyBlock | undefined): string | undefined => b && (inlinePro.has(b) ? `${labels.get(b)!}.pro` : labels.get(b));
  /** whether the block being emitted runs without the frame */
  let frameless = false;
  const stubs = new Set<AnyBlock>();
  /** the label an edge of the current block goes to: the block's, or its prologue copy's from a frameless block */
  const dest = (b: AnyBlock): string => {
    const r = resolve(b);
    if (!frameless || !framed.has(r)) return lab(b);
    if (!inlinePro.has(r)) stubs.add(r);
    return `${lab(b)}.pro`;
  };

  // the prologue
  if (frame && !wrap) prologue();
  const epilogue = (leave = () => I('ret')) => {
    if (!frameless)
      emitting({ part: 'epilogue' }, () => {
        saved.forEach((r, i) => load(ldr(r), r, spRef(savedBase + 4 * i)));
        if (frame) addSp(frame);
      });
    leave();
  };

  /** the copies of an edge: parameters that are used get their argument's register */
  const edgeCopies = (target: AnyBlock, args: V[]) => {
    const params = target.params as V[];
    const byCls: Record<string, Move[]> = { x: [], f: [] };
    params.forEach((p, i) => {
      if (!p.uses.length) return;
      byCls[clsOf(p)!].push({ dst: reg(p), src: reg(args[i]) });
    });
    const copy = (op: string, mv: Move) =>
      emitting({ value: params.find(p => p.uses.length && reg(p) === mv.dst), part: 'copy' }, () => I(op, { rd: N(mv.dst), rs1: N(mv.src) }));
    for (const mv of sequentialize(byCls.x, 't6')) copy('mv', mv);
    for (const mv of sequentialize(byCls.f, 'ft11')) copy('fmv.s', mv);
  };

  // Checks whose fast test proves a later one. memcheck's fast test `bgeu x, s10` proves u32(x) + 8 <= memsize, more
  // than an item of 4 bytes needs, and memory never shrinks; so a later check of the same register x in the block
  // whose items lie in [x, x + K) (K the bytes the first fast test proves) passes whenever that fast test did. It is
  // left out of the straight-line code. The first check's slow path (its fast test failed, its exact test passed)
  // continues in a cold copy of the values up to the last check left out, with those checks in full, and jumps back
  // after it: the copy traps exactly where the original would.
  const regions = new Map<V, { vals: V[]; back: string }>();
  /** the blocks that end in a computed goto, copied in line where a block jumps to them (`COPIED` values at most) */
  const gotos = new Set((f.blocks as AnyBlock[]).filter(b => (b.terminator as V | null)?.kind === 'jreg' && b.values().length <= COPIED));
  /** while a copy is emitted: checks are made in full, since a region's labels belong to the block itself */
  let copying = false;
  /** the code addresses of the goto's cases, as a table of words that `codeaddr` reads */
  let labelTable: string | undefined;
  const tableOfLabels = (): string => {
    if (labelTable) return labelTable;
    const all = (f.blocks as AnyBlock[]).map(b => b.terminator as V | null).filter(t => t?.kind === 'jreg');
    if (all.length !== 1) throw new Error(`emit-rv32: ${f.name} has ${all.length} computed gotos: a code address needs one`);
    tables.push({ name: (labelTable = `${sym}.labels`), labels: (all[0]!.targets as AnyBlock[]).map(lab) });
    return labelTable;
  };
  const caseAt = (k: number): number => {
    const t = (f.blocks as AnyBlock[]).map(b => b.terminator as V | null).find(t => t?.kind === 'jreg')!;
    return (t.attrs.cases as number[]).indexOf(k);
  };
  const dropped = new Set<V>();
  const backAt = new Map<V, string>();
  const itemsK = (c: V): number => Math.max(...(c.attrs.items as [number, number][]).map(([d, e]) => d + e));
  /** the bytes a memcheck's fast test proves at its register, or null when it has no fast test with a slow path */
  const fastK = (c: V): number | null => {
    const K = itemsK(c);
    if (K <= 8) return 8;
    if (K <= c.attrs.min && K < 2 ** 31) return K;
    return null;
  };
  /** the regions of one block's values (not overlapping; a check inside one starts none) */
  const findRegions = (vals: V[]) => {
    for (let i = 0; i < vals.length; i++) {
      const c1 = vals[i];
      if (c1.kind !== 'memcheck') continue;
      const kf = fastK(c1);
      if (kf === null) continue;
      const implied = (c2: V) =>
        c2.kind === 'memcheck' && c2.args[0] === c1.args[0] && (c2.attrs.items as [number, number][]).every(([d, e]) => d < 2 ** 31 && d + e <= kf);
      let last = -1;
      for (let j = i + 1; j < vals.length && !vals[j].op.terminator; j++) if (implied(vals[j])) last = j;
      if (last < 0) continue;
      for (let j = i + 1; j <= last; j++) if (implied(vals[j])) dropped.add(vals[j]);
      const back = fresh('mr');
      regions.set(c1, { vals: vals.slice(i + 1, last + 1), back });
      backAt.set(vals[last], back);
      i = last;
    }
  };

  order.forEach((blk, bi) => {
    const next = order[bi + 1];
    made = {};
    frameless = wrap && !framed.has(blk);
    if (m.shareChecks !== false) findRegions((blk.values() as V[]).filter(v => v.kind !== 'arg'));
    if (inlinePro.has(blk)) {
      label(`${labels.get(blk)!}.pro`);
      prologue();
    }
    const ins = incoming.get(blk)!;
    // reached only from the block emitted just before (by falling through or by its own branch): t6 is as that block
    // left it (a block that only forwards emits nothing and is no such predecessor)
    const keep = !inlinePro.has(blk) && bi > 0 && ins.length === 1 && ins[0].t.block === order[bi - 1] ? t6Base : null;
    label(labels.get(blk)!);
    t6Base = keep;
    if (ins.length && blk.params.length) {
      const { t, k } = ins[0];
      if ((t.targets as AnyBlock[]).length > 1 && edgeCopyPlace(t.block!, incoming, k) === 'start')
        edgeCopies(blk, (t.edges as { args: V[] }[])[k].args);
    }
    let prev: V | null = null;
    for (const v of blk.values() as V[]) {
      if (v.kind === 'arg') continue;
      made = { value: v };
      if (v.op.terminator) terminator(v, next);
      else if (dropped.has(v)) {
        // implied by an earlier check's fast test (regions, above)
      } else if (v.kind === 'reload' && prev?.kind === 'spill' && prev.attrs.slot === v.attrs.slot) {
        // a reload right after the store of its slot: the value is still in the stored register
        const r = reg(prev.args[0]);
        if (r !== reg(v)) I(v.attrs.cls === 'f' ? 'fmv.s' : 'mv', { rd: N(reg(v)), rs1: N(r) });
      } else instr(v);
      const back = backAt.get(v);
      if (back) label(back);
      prev = v;
    }
    if (gotos.size && code.length - since + cold.length > ISLAND && /^(jr|j|ret|tail)$/.test((code[code.length - 1] as Inst).op)) flushCold();
  });

  /**
   * The cold code so far, here, where nothing falls into it, and not at the function's end. Out of a branch's reach, each
   * check would be a branch around a jump, and that branch is taken every time. An interpreter whose handlers end in a
   * computed goto is a function of that length.
   */
  function flushCold() {
    const base = t6Base;
    out = cold;
    trapStubs();
    out = code;
    for (const line of cold) code.push(line);
    cold.length = 0;
    traps.clear();
    island++;
    since = code.length;
    t6Base = base;
  }
  /** the trap stubs: the code in t6, then the runtime's trap entry */
  function trapStubs() {
    made = { part: 'trap' };
    for (const code of [...traps].sort((p, q) => p - q)) {
      label(trapLabel(code));
      I('li', { rd: N('t6'), imm: code });
      I('tail', { sym: TRAP_SYMBOL });
    }
  }

  /** a block's code again, in line */
  function emitCopy(b: AnyBlock) {
    copying = true;
    for (const v of b.values() as V[])
      if (v.op.terminator) emitting({ value: v }, () => terminator(v, undefined));
      else if (v.kind !== 'arg') emitting({ value: v }, () => instr(v));
    copying = false;
  }
  function jumpTo(target: AnyBlock, next: AnyBlock | undefined) {
    const d = dest(target);
    if (d !== (frameless ? startLab(next) : next && labels.get(next))) I('j', { target: d });
  }
  /** a two-way branch on `cc` (taken to `then`) with operands `ops` (one: against zero) */
  function branch2(cc: string, ops: string[], then: AnyBlock, els: AnyBlock, next: AnyBlock | undefined) {
    const br = (c: string, target: string) =>
      ops.length === 2 ? I(BR[c], { rs1: N(ops[0]), rs2: N(ops[1]), target }) : I(BR0[c], { rs1: N(ops[0]), target });
    if (dest(then) === (frameless ? startLab(next) : next && labels.get(next))) br(INVERT[cc], dest(els));
    else {
      br(cc, dest(then));
      jumpTo(els, next);
    }
  }

  function terminator(v: V, next: AnyBlock | undefined) {
    const t = v.targets as AnyBlock[] | null;
    // a terminator with one successor (a jump, a switch with only a default) does its edge's copies first
    if (t && t.length === 1) {
      const e = (v.edges as { block: AnyBlock; args: V[] }[])[0];
      edgeCopies(e.block, e.args);
    }
    switch (v.kind) {
      case 'jump': {
        // a jump to the function's computed goto: the goto itself (mid's goto.ts). Registers are assigned, so a copy of
        // its block finds every value where the block does
        const to = resolve(t![0]);
        if (to !== next && gotos.has(to) && frameless === (wrap && !framed.has(to))) return emitCopy(to);
        return jumpTo(t![0], next);
      }
      case 'jreg':
        return I('jr', { rs1: N(reg(v.args[0])) });
      case 'ret':
        return epilogue();
      case 'tailjmp':
        return epilogue(() => I('tail', { sym: v.attrs.sym }));
      case 'tailjmpr': {
        const i = N(reg(v.args[0])), { tab, size } = v.attrs;
        if (tab === undefined) {
          // the address; not from a register that the epilogue gives back
          if (frameless || !frame) return I('jr', { rs1: i });
          I('mv', { rd: N('t6'), rs1: i });
          return epilogue(() => I('jr', { rs1: N('t6') }));
        }
        if (size !== undefined) {
          I('li', { rd: N('t5'), imm: size });
          I('bgeu', { rs1: i, rs2: N('t5'), target: elementTrap(TRAP.undefinedElement, i) });
        }
        codeAt(i, tab);
        return epilogue(() => I('jr', { rs1: N('t6') }));
      }
      case 'trapc':
        return I('j', { target: trapLabel(v.attrs.code) });
      case 'brc':
        return branch2(v.attrs.cc, [reg(v.args[0]), reg(v.args[1])], t![0], t![1], next);
      case 'brc0':
        return branch2(v.attrs.cc, [reg(v.args[0])], t![0], t![1], next);
      case 'switch': {
        const n = v.attrs.cases.length;
        if (!n) return jumpTo(t![0], next);
        const idx = reg(v.args[0]);
        const jt = `${sym}.jt${tables.length}`;
        tables.push({ name: jt, labels: t!.slice(0, n).map(lab) });
        I('li', { rd: N('t6'), imm: n });
        I('bgeu', { rs1: N(idx), rs2: N('t6'), target: lab(t![n]) });
        I('lla', { rd: N('t6'), sym: jt });
        I('slli', { rd: N('t5'), rs1: N(idx), imm: 2 });
        I('add', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
        I('lw', { rd: N('t6'), rs1: N('t6'), imm: 0 });
        return I('jr', { rs1: N('t6') });
      }
    }
    throw new Error(`emit-rv32: no terminator ${v.kind}`);
  }

  /** s9 = the function object's (in t6) context, s11 and s10 from it; call its code; restore this instance's */
  /** t6 = the address at index i of a code table (common/tables.ts) */
  function codeAt(i: number, tab: string) {
    I('slli', { rd: N('t5'), rs1: i, imm: 2 });
    I('lla', { rd: N('t6'), sym: tab });
    I('add', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
    I('lw', { rd: N('t6'), rs1: N('t6'), imm: 0 });
  }
  /** the trap of a call of element i, out of line: the runtime's message has i, from t5 */
  function elementTrap(code: number, i: number): string {
    return coldCode('ce', () => {
      I('mv', { rd: N('t5'), rs1: i });
      I('li', { rd: N('t6'), imm: code });
      I('tail', { sym: TRAP_SYMBOL });
    });
  }
  function callThrough() {
    I('lw', { rd: N('t5'), rs1: N('t6'), imm: FUNC32.code });
    I('lw', { rd: N('s9'), rs1: N('t6'), imm: FUNC32.ctx });
    reloadMem();
    I('jalr', { rs1: N('t5') });
    I('lui', { rd: N('s9'), sym: CTX_SYMBOL, reloc: 'hi' });
    I('addi', { rd: N('s9'), rs1: N('s9'), sym: CTX_SYMBOL, reloc: 'lo' });
    reloadMem();
  }
  function reloadMem() {
    I('lw', { rd: N('s11'), rs1: N('s9'), imm: CTX32.membase });
    I('lw', { rd: N('s10'), rs1: N('s9'), imm: CTX32.memlimit });
  }
  /** the exact bounds test: index + K <= memsize (K = offset + bytes), else trap; t5 and t6 are scratch */
  function exactCheck(i: string, K: number) {
    if (K > 0xffffffff) return I('j', { target: trapLabel(TRAP.memoryOutOfBounds) });
    I('lw', { rd: N('t6'), rs1: N('s9'), imm: CTX32.memsize });
    I('li', { rd: N('t5'), imm: K | 0 });
    I('bltu', { rs1: N('t6'), rs2: N('t5'), target: trapLabel(TRAP.memoryOutOfBounds) });
    I('sub', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
    I('bltu', { rs1: N('t6'), rs2: N(i), target: trapLabel(TRAP.memoryOutOfBounds) });
  }
  /** the exact test of one item of a memcheck: u32(i + c) + e <= memsize, else trap */
  function exactItem(i: string, c: number, e: number) {
    if (c === 0) return exactCheck(i, e);
    I('lw', { rd: N('t6'), rs1: N('s9'), imm: CTX32.memsize });
    I('li', { rd: N('t5'), imm: e | 0 });
    I('bltu', { rs1: N('t6'), rs2: N('t5'), target: trapLabel(TRAP.memoryOutOfBounds) });
    I('sub', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
    if (fits12(c)) I('addi', { rd: N('t5'), rs1: N(i), imm: c });
    else {
      I('li', { rd: N('t5'), imm: c | 0 });
      I('add', { rd: N('t5'), rs1: N('t5'), rs2: N(i) });
    }
    I('bltu', { rs1: N('t6'), rs2: N('t5'), target: trapLabel(TRAP.memoryOutOfBounds) });
  }
  /** out-of-line code: `body` emitted in the cold part under a fresh label, which is returned */
  function coldCode(prefix: string, body: () => void): string {
    const l = fresh(prefix);
    const save = out;
    const base = t6Base; // the cold code runs only when the fast path branches to it: t6 here is as before
    out = cold;
    emitting({ ...made, part: 'slow path' }, () => {
      label(l);
      body();
    });
    out = save;
    t6Base = base;
    return l;
  }
  /** the address s11 + i + off in t6, as [t6, imm] */
  function memRef(i: string, off: number): [string, number] {
    if (fits12(off)) {
      I('add', { rd: N('t6'), rs1: N('s11'), rs2: N(i) });
      return ['t6', off];
    }
    I('li', { rd: N('t6'), imm: off | 0 });
    I('add', { rd: N('t6'), rs1: N('t6'), rs2: N(i) });
    I('add', { rd: N('t6'), rs1: N('t6'), rs2: N('s11') });
    return ['t6', 0];
  }
  /** the constant address s11 + off: off(s11), or lui t6; add t6, t6, s11 and the low 12 bits */
  function constRef(off: number): [string, number] {
    if (fits12(off)) return ['s11', off];
    const lo = (off << 20) >> 20;
    const hi = (off - lo) | 0;
    if (t6Base !== hi) {
      I('li', { rd: N('t6'), imm: hi });
      I('add', { rd: N('t6'), rs1: N('t6'), rs2: N('s11') });
      t6Base = hi;
    }
    return ['t6', lo];
  }
  /** the address of global storage: the slot itself, or (ind) the value its slot points to, plus add */
  function globalRef(a: Record<string, any>): [string, number] {
    if (!a.ind) return ctxRef(a.off, 't6');
    load('lw', 't6', ctxRef(a.off, 't6'));
    return ['t6', a.add];
  }

  function instr(v: V) {
    const a = v.attrs;
    const d = () => N(reg(v));
    const x = (i: number) => N(reg(v.args[i]));
    switch (v.kind) {
      case 'inreg':
      case 'resreg':
        return;
      case 'copy':
      case 'split': {
        const s = reg(v.args[0]),
          t = reg(v);
        if (s === t) return;
        return I(t.startsWith('f') ? 'fmv.s' : 'mv', { rd: N(t), rs1: N(s) });
      }
      case 'ldarg':
        return load(a.cls === 'f' ? 'flw' : 'lw', reg(v), spRef(frame + 4 * a.k));
      case 'li':
        return I('li', { rd: d(), imm: a.value | 0 });
      case 'codeaddr': {
        const jt = tableOfLabels(), k = caseAt(a.case);
        if (k < 0) throw new Error(`emit-rv32: ${f.name}: no case ${a.case} of its goto`);
        I('lla', { rd: d(), sym: jt });
        return I('lw', { rd: d(), rs1: d(), imm: 4 * k });
      }
      case 'codeof': {
        // an index out of range reads the entry at `size`, which has the trap for it
        const l = fresh('co');
        I('mv', { rd: N('t6'), rs1: x(0) });
        I('li', { rd: N('t5'), imm: a.size });
        I('bltu', { rs1: N('t6'), rs2: N('t5'), target: l });
        I('mv', { rd: N('t6'), rs1: N('t5') });
        label(l);
        codeAt(N('t6'), a.tab);
        return I('mv', { rd: d(), rs1: N('t6') });
      }
      case 'fli':
        if ((a.bits | 0) === 0) return I('fmv.w.x', { rd: d(), rs1: 0 });
        I('li', { rd: N('t6'), imm: a.bits | 0 });
        return I('fmv.w.x', { rd: d(), rs1: N('t6') });
      case 'alu':
        return I(a.o, { rd: d(), rs1: x(0), rs2: x(1) });
      case 'alui':
        return I(a.o, { rd: d(), rs1: x(0), imm: a.imm });
      case 'un':
        if (a.o === 'sext8' || a.o === 'sext16') {
          const k = a.o === 'sext8' ? 24 : 16;
          I('slli', { rd: d(), rs1: x(0), imm: k });
          return I('srai', { rd: d(), rs1: d(), imm: k });
        }
        return I(a.o, { rd: d(), rs1: x(0) });
      case 'rot': {
        const [toward, back] = a.o === 'rotl' ? ['sll', 'srl'] : ['srl', 'sll'];
        I('neg', { rd: N('t6'), rs1: x(1) });
        I(back, { rd: N('t6'), rs1: x(0), rs2: N('t6') });
        I(toward, { rd: d(), rs1: x(0), rs2: x(1) });
        return I('or', { rd: d(), rs1: d(), rs2: N('t6') });
      }
      case 'roti': {
        const [toward, back] = a.o === 'rotl' ? ['slli', 'srli'] : ['srli', 'slli'];
        I(back, { rd: N('t6'), rs1: x(0), imm: 32 - a.imm });
        I(toward, { rd: d(), rs1: x(0), imm: a.imm });
        return I('or', { rd: d(), rs1: d(), rs2: N('t6') });
      }
      case 'setcc':
        return setcc(a.cc, d(), x(0), x(1));
      case 'setcci':
        switch (a.cc) {
          case 'eq':
          case 'ne':
            I('xori', { rd: d(), rs1: x(0), imm: a.imm });
            return I(a.cc === 'eq' ? 'seqz' : 'snez', { rd: d(), rs1: d() });
          case 'lt':
          case 'ltu':
            return I(a.cc === 'lt' ? 'slti' : 'sltiu', { rd: d(), rs1: x(0), imm: a.imm });
          case 'ge':
          case 'geu':
            I(a.cc === 'ge' ? 'slti' : 'sltiu', { rd: d(), rs1: x(0), imm: a.imm });
            return I('xori', { rd: d(), rs1: d(), imm: 1 });
        }
        throw new Error(`emit-rv32: setcci ${a.cc}`);
      case 'sel':
      case 'fsel': {
        const skip = fresh('s');
        I('beqz', { rs1: x(2), target: skip });
        I(v.kind === 'fsel' ? 'fmv.s' : 'mv', { rd: d(), rs1: x(1) });
        return label(skip);
      }
      case 'selcc':
      case 'fselcc': {
        const skip = fresh('s');
        I(BR[INVERT[a.cc]], { rs1: x(2), rs2: x(3), target: skip });
        I(v.kind === 'fselcc' ? 'fmv.s' : 'mv', { rd: d(), rs1: x(1) });
        return label(skip);
      }
      case 'fop':
        if (['fadd', 'fsub', 'fmul', 'fdiv'].includes(a.o)) return I(`${a.o}.s`, { rd: d(), rs1: x(0), rs2: x(1), rm: 0 });
        return I(`${a.o}.s`, { rd: d(), rs1: x(0), rs2: x(1) });
      case 'fsqrt':
        return I('fsqrt.s', { rd: d(), rs1: x(0), rm: 0 });
      case 'fcmp':
        return I(`${a.o}.s`, { rd: d(), rs1: x(0), rs2: x(1) });
      case 'fcvtws':
        return I(a.o, { rd: d(), rs1: x(0), rm: a.rm });
      case 'fcvtsw':
        return I(a.o, { rd: d(), rs1: x(0), rm: 0 });
      case 'fmvxw':
        return I('fmv.x.w', { rd: d(), rs1: x(0) });
      case 'fmvwx':
        return I('fmv.w.x', { rd: d(), rs1: x(0) });
      case 'load':
        return load(LOAD_OPS[a.ty].op, reg(v), memRef(reg(v.args[0]), a.off));
      case 'store':
        return store(STORE_OPS[a.ty], reg(v.args[1]), memRef(reg(v.args[0]), a.off));
      case 'loadk':
        return load(LOAD_OPS[a.ty].op, reg(v), constRef(a.off));
      case 'storek':
        return store(STORE_OPS[a.ty], reg(v.args[0]), constRef(a.off));
      case 'nat':
        return I('add', { rd: d(), rs1: N('s11'), rs2: x(0) });
      case 'natk':
        if (fits12(a.k)) return I('addi', { rd: d(), rs1: N('s11'), imm: a.k });
        I('li', { rd: N('t6'), imm: a.k | 0 });
        return I('add', { rd: d(), rs1: N('s11'), rs2: N('t6') });
      case 'natlim':
        return I('add', { rd: d(), rs1: N('s11'), rs2: N('s10') });
      case 'memcheckn': {
        // the fast test on the native address (nativ.ts: exact while the value cannot wrap around s11); out of line,
        // the Wasm address y = q - s11 and the exact test y + K <= memsize (every item's c is 0)
        const q = reg(v.args[0]);
        const K = Math.max(...(a.items as [number, number][]).map(([, e]) => e));
        const back = fresh('m');
        const slow = coldCode('mn', () => {
          I('sub', { rd: N('t5'), rs1: N(q), rs2: N('s11') });
          I('lw', { rd: N('t6'), rs1: N('s9'), imm: CTX32.memsize });
          I('bltu', { rs1: N('t6'), rs2: N('t5'), target: trapLabel(TRAP.memoryOutOfBounds) });
          I('sub', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
          I('li', { rd: N('t5'), imm: K });
          I('bltu', { rs1: N('t6'), rs2: N('t5'), target: trapLabel(TRAP.memoryOutOfBounds) });
          I('j', { target: back });
        });
        if (a.up) I('bgeu', { rs1: N(q), rs2: N(reg(v.args[1])), target: slow });
        else I('bltu', { rs1: N(q), rs2: N('s11'), target: slow });
        return label(back);
      }
      case 'loadn':
        return load(LOAD_OPS[a.ty].op, reg(v), [reg(v.args[0]), a.off]);
      case 'storen':
        return store(STORE_OPS[a.ty], reg(v.args[1]), [reg(v.args[0]), a.off]);
      case 'storezn':
        return store(STORE_OPS[a.ty], 'zero', [reg(v.args[0]), a.off]);
      case 'storez':
        return store(STORE_OPS[a.ty], 'zero', memRef(reg(v.args[0]), a.off));
      case 'storekz':
        return store(STORE_OPS[a.ty], 'zero', constRef(a.off));
      case 'memcheck': {
        // items (c, end): u32(i + c) + end <= memsize each; the fast test u32(i) + K <= memsize with K = max(c + end)
        // implies them all (no sum wraps then); `bgeu i, s10` tests u32(i) + 8 <= memsize, and with s10 - (K - 8) it is
        // exactly u32(i) + K <= memsize (s10 - (K - 8) cannot wrap when K <= the declared minimum <= memsize)
        const i = reg(v.args[0]);
        const items: [number, number][] = a.items;
        const K = Math.max(...items.map(([c, e]) => c + e));
        const single = items.length === 1 && items[0][0] === 0;
        // a region (above): the slow path goes on in a copy of the values up to the last check its fast test implies
        const region = copying ? undefined : regions.get(v);
        const copy = region ? fresh('mcopy') : null;
        const emitCopy = () => {
          if (!region) return;
          const save = out;
          const buf: Line[] = [];
          out = buf;
          label(copy!);
          for (const w of region.vals) emitting({ value: w, part: 'slow path' }, () => instr(w));
          I('j', { target: region.back });
          out = save;
          cold.push(...buf);
        };
        if (K <= 8 || (K - 8 <= 2048 && K <= a.min)) {
          const back = fresh('m');
          const slow = coldCode('mc', () => {
            for (const [c, e] of items) exactItem(i, c, e);
            I('j', { target: copy ?? back });
          });
          if (K <= 8) I('bgeu', { rs1: N(i), rs2: N('s10'), target: slow });
          else {
            I('addi', { rd: N('t6'), rs1: N('s10'), imm: -(K - 8) });
            I('bgeu', { rs1: N(i), rs2: N('t6'), target: slow });
          }
          label(back);
          return emitCopy();
        }
        if (K <= a.min && K < 2 ** 31) {
          // s10 - (K - 8) with K - 8 from li (lui, addi): no wrap, as above; the items out of line when it fails
          const back = fresh('m');
          const slow = coldCode('mc', () => {
            for (const [c, e] of items) exactItem(i, c, e);
            I('j', { target: copy ?? back });
          });
          I('li', { rd: N('t6'), imm: K - 8 });
          I('sub', { rd: N('t6'), rs1: N('s10'), rs2: N('t6') });
          I('bgeu', { rs1: N(i), rs2: N('t6'), target: slow });
          label(back);
          return emitCopy();
        }
        if (single) return exactCheck(i, K);
        // the exact test of u32(i) + K <= memsize inline, the items one by one out of line when it fails
        const back = fresh('m');
        const slow = coldCode('mc', () => {
          for (const [c, e] of items) exactItem(i, c, e);
          I('j', { target: back });
        });
        I('lw', { rd: N('t6'), rs1: N('s9'), imm: CTX32.memsize });
        I('li', { rd: N('t5'), imm: K | 0 });
        I('bltu', { rs1: N('t6'), rs2: N('t5'), target: slow });
        I('sub', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
        I('bltu', { rs1: N('t6'), rs2: N(i), target: slow });
        return label(back);
      }
      case 'inbounds': {
        // d = u32(i) + end <= memsize, without wrapping: memsize >= end and i <= memsize - end (d may be i's register)
        const zero = fresh('ib'),
          done = fresh('ib');
        I('lw', { rd: N('t6'), rs1: N('s9'), imm: CTX32.memsize });
        I('li', { rd: N('t5'), imm: a.end | 0 });
        I('bltu', { rs1: N('t6'), rs2: N('t5'), target: zero });
        I('sub', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
        I('sltu', { rd: N('t6'), rs1: N('t6'), rs2: x(0) });
        I('xori', { rd: d(), rs1: N('t6'), imm: 1 });
        I('j', { target: done });
        label(zero);
        I('li', { rd: d(), imm: 0 });
        return label(done);
      }
      case 'gload':
        return load(LOAD_OPS[a.ty].op, reg(v), globalRef(a));
      case 'gstore':
        return store(STORE_OPS[a.ty], reg(v.args[0]), globalRef(a));
      case 'ctxaddr':
        if (fits12(a.off)) return I('addi', { rd: d(), rs1: N('s9'), imm: a.off });
        I('li', { rd: d(), imm: a.off });
        return I('add', { rd: d(), rs1: d(), rs2: N('s9') });
      case 'call':
        return I('call', { sym: a.sym });
      case 'calli':
        load('lw', 't6', ctxRef(m.layout.importFunc(a.k), 't6'));
        return callThrough();
      case 'callr': {
        const idx = reg(v.args[0]);
        const elemTrap = (code: number) => elementTrap(code, N(idx));
        load('lw', 't6', ctxRef(m.layout.table(a.table), 't6'));
        I('lw', { rd: N('t5'), rs1: N('t6'), imm: TABLE32.size });
        I('bgeu', { rs1: N(idx), rs2: N('t5'), target: elemTrap(TRAP.undefinedElement) });
        I('lw', { rd: N('t6'), rs1: N('t6'), imm: TABLE32.elems });
        I('slli', { rd: N('t5'), rs1: N(idx), imm: 2 });
        I('add', { rd: N('t6'), rs1: N('t6'), rs2: N('t5') });
        I('lw', { rd: N('t6'), rs1: N('t6'), imm: 0 });
        I('beqz', { rs1: N('t6'), target: elemTrap(TRAP.uninitializedElement) });
        I('lw', { rd: N('t5'), rs1: N('t6'), imm: FUNC32.typeid });
        load('lw', 'ra', ctxRef(m.layout.typeid(a.sig), 'ra'));
        I('bne', { rs1: N('t5'), rs2: N('ra'), target: trapLabel(TRAP.indirectCallTypeMismatch) });
        return callThrough();
      }
      case 'outarg':
        return store(str(reg(v.args[0])), reg(v.args[0]), ['sp', 4 * a.k]);
      case 'resload':
        return load(a.cls === 'f' ? 'flw' : 'lw', reg(v), ['sp', 4 * a.k]);
      case 'retstore':
        return store(str(reg(v.args[0])), reg(v.args[0]), spRef(frame + 4 * a.k));
      case 'reloadmem':
        return reloadMem();
      case 'trapif':
        return I('bnez', { rs1: x(0), target: trapLabel(a.code) });
      case 'trapcc':
        return I(BR[a.cc], { rs1: x(0), rs2: x(1), target: trapLabel(a.code) });
      case 'trapcc0':
        return I(BR0[a.cc], { rs1: x(0), target: trapLabel(a.code) });
      case 'spill':
        return store(str(reg(v.args[0])), reg(v.args[0]), spRef(slotBase + 4 * a.slot));
      case 'reload':
        return load(a.cls === 'f' ? 'flw' : 'lw', reg(v), spRef(slotBase + 4 * a.slot));
    }
    throw new Error(`emit-rv32: no instruction for ${v.kind}`);
  }

  function setcc(cc: string, d: number, a: number, b: number) {
    switch (cc) {
      case 'eq':
      case 'ne':
        I('xor', { rd: d, rs1: a, rs2: b });
        return I(cc === 'eq' ? 'seqz' : 'snez', { rd: d, rs1: d });
      case 'lt':
        return I('slt', { rd: d, rs1: a, rs2: b });
      case 'ltu':
        return I('sltu', { rd: d, rs1: a, rs2: b });
      case 'gt':
        return I('slt', { rd: d, rs1: b, rs2: a });
      case 'gtu':
        return I('sltu', { rd: d, rs1: b, rs2: a });
      case 'le':
      case 'leu':
        I(cc === 'le' ? 'slt' : 'sltu', { rd: d, rs1: b, rs2: a });
        return I('xori', { rd: d, rs1: d, imm: 1 });
      case 'ge':
      case 'geu':
        I(cc === 'ge' ? 'slt' : 'sltu', { rd: d, rs1: a, rs2: b });
        return I('xori', { rd: d, rs1: d, imm: 1 });
    }
    throw new Error(`emit-rv32: setcc ${cc}`);
  }

  // the prologue copies of shrink-wrapping: the frame, then the block
  made = { part: 'prologue' };
  out = cold;
  for (const b of order)
    if (stubs.has(b)) {
      label(`${labels.get(b)!}.pro`);
      prologue();
      I('j', { target: labels.get(b)! });
    }
  trapStubs();
  return { func: { name: sym, code: [...code, ...cold], tables }, frame };
}
