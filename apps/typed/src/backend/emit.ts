// emit.ts — an allocated `rv32` function as machine instructions on physical registers: the frame, the prologue and
// epilogue, spill code, the parallel moves of the calling convention (parameters on entry, arguments and results at
// calls, the result at a return), the pseudo-instructions expanded, and branches laid out (a branch to the next block
// is dropped). Plain code over the toolkit's values: it reads each value's op, attributes and arguments, and the
// allocation's locations.
//
// The frame, from sp up: the outgoing words (arguments and record leaves of calls), the frame arrays, the spill slots,
// the callee-saved registers the function writes, ra (when it calls). A function's incoming stack words are at the
// caller's sp, sp + frame here.

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { INVERT, type MInsn } from './encode.ts';
import { argumentLocations, resultLocations, stackWords, type Location } from './ilp32f.ts';
import { allocate, type Allocation, type Loc } from './regalloc.ts';
import { clsOf, isZeroLi, RNE, RTZ, type Cls } from './rv32.ts';
import { fits12 } from './select.ts';

const ZERO = 0,
  RA = 1,
  SP = 2,
  A0 = 10,
  FA0 = 42;
/** scratch: t3 and t4 inside pseudo-instructions, t5 and t6 for reloads (t6 also for memory-to-memory moves) */
const T3 = 28,
  T4 = 29,
  T5 = 30,
  T6 = 31;
const FT8 = 60,
  FT9 = 61,
  FT10 = 62,
  FT11 = 63;
const MIN = -2147483648;

/** a place a parallel move reads or writes: a register, or a word at sp + offset */
type Place = { reg: number } | { mem: number };
const same = (a: Place, b: Place) => ('reg' in a && 'reg' in b ? a.reg === b.reg : 'mem' in a && 'mem' in b && a.mem === b.mem);
const isF = (r: number) => r >= 32 && r < 64;

export interface EmittedFn {
  name: string;
  code: MInsn[];
  frame: number;
  alloc: Allocation;
}

const BRANCH: Record<string, [string, boolean]> = {
  eq: ['beq', false],
  ne: ['bne', false],
  lt: ['blt', false],
  ge: ['bge', false],
  ltu: ['bltu', false],
  geu: ['bgeu', false],
  gt: ['blt', true],
  le: ['bge', true],
  gtu: ['bltu', true],
  leu: ['bgeu', true],
};
const F_RM: Record<string, number> = {
  'fadd.s': RNE,
  'fsub.s': RNE,
  'fmul.s': RNE,
  'fdiv.s': RNE,
  'fsqrt.s': RNE,
  'fcvt.w.s': RTZ,
  'fcvt.wu.s': RTZ,
  'fcvt.s.w': RNE,
  'fcvt.s.wu': RNE,
};
const R_OPS = new Set(['add', 'sub', 'mul', 'mulh', 'mulhu', 'and', 'or', 'xor', 'sll', 'srl', 'sra', 'slt', 'sltu']);
const I_OPS = new Set(['addi', 'andi', 'ori', 'xori', 'slti', 'sltiu', 'slli', 'srli', 'srai']);
const F_TWO = new Set(['fadd.s', 'fsub.s', 'fmul.s', 'fdiv.s', 'fmin.s', 'fmax.s', 'fsgnj.s', 'fsgnjn.s', 'fsgnjx.s', 'feq.s', 'flt.s', 'fle.s']);
const F_ONE = new Set(['fsqrt.s', 'fcvt.w.s', 'fcvt.wu.s', 'fcvt.s.w', 'fcvt.s.wu', 'fmv.x.w', 'fmv.w.x']);

/** the signature of a function of the module: parameter and result types */
const sigOf = (fn: any, name: string): { params: string[]; result: string; results?: string[]; arrayBytes?: number } =>
  fn.module.fn(name).meta.sig;

export function emitFunction(fn: any, inspect = false): EmittedFn {
  const alloc = allocate(fn);
  const sig = fn.meta.sig;
  const out: MInsn[] = [];
  let covers: AnyValue[] | undefined;
  let why = 'prologue';
  const e = (op: string, fields: Partial<MInsn> = {}) => {
    const insn = { op, ...fields };
    if (inspect && op !== 'label') {
      if (covers) insn.covers = covers;
      else insn.why = why;
    }
    out.push(insn);
  };
  let labels = 0;
  const label = () => `.L${labels++}`;

  // ---- the frame
  let outWords = 0;
  for (const v of fn.values())
    if (v.kind === 'call' || v.kind === 'callr') outWords = Math.max(outWords, stackWords(sigOf(fn, v.attrs.callee)));
  const outBytes = (4 * outWords + 15) & -16;
  const arrays = outBytes;
  const spills = arrays + ((sig.arrayBytes ?? 0) + 15 & -16);
  const savedAt = spills + 4 * alloc.slots;
  const saved = [...alloc.saved, ...(alloc.calls ? [RA] : [])];
  const frame = (savedAt + 4 * saved.length + 15) & -16;
  const slot = (k: number) => spills + 4 * k;

  // ---- moves and constants
  const li = (rd: number, imm: number) => {
    if (fits12(imm)) e('addi', { rd, rs1: ZERO, imm });
    else {
      const hi = ((imm + 0x800) >> 12) & 0xfffff,
        lo = (imm << 20) >> 20;
      e('lui', { rd, imm: hi });
      if (lo) e('addi', { rd, rs1: rd, imm: lo });
    }
  };
  /** sp + off into rd (or rd = sp + off with a scratch for a large offset) */
  const spPlus = (rd: number, off: number) => {
    if (fits12(off)) e('addi', { rd, rs1: SP, imm: off });
    else {
      li(T3, off);
      e('add', { rd, rs1: SP, rs2: T3 });
    }
  };
  const load = (rd: number, off: number) => {
    if (fits12(off)) e(isF(rd) ? 'flw' : 'lw', { rd, rs1: SP, imm: off });
    else {
      li(T6, off);
      e('add', { rd: T6, rs1: SP, rs2: T6 });
      e(isF(rd) ? 'flw' : 'lw', { rd, rs1: T6, imm: 0 });
    }
  };
  const store = (rs: number, off: number) => {
    if (fits12(off)) e(isF(rs) ? 'fsw' : 'sw', { rs1: SP, rs2: rs, imm: off });
    else {
      const t = rs === T6 ? T5 : T6;
      li(t, off);
      e('add', { rd: t, rs1: SP, rs2: t });
      e(isF(rs) ? 'fsw' : 'sw', { rs1: t, rs2: rs, imm: 0 });
    }
  };
  const mv = (rd: number, rs: number) => {
    if (rd === rs) return;
    if (isF(rd) && isF(rs)) e('fsgnj.s', { rd, rs1: rs, rs2: rs });
    else if (isF(rd)) e('fmv.w.x', { rd, rs1: rs });
    else if (isF(rs)) e('fmv.x.w', { rd, rs1: rs });
    else e('addi', { rd, rs1: rs, imm: 0 });
  };
  const place = (l: Loc): Place => ('reg' in l ? { reg: l.reg } : { mem: slot(l.slot) });
  const move1 = (dst: Place, src: Place) => {
    if (same(dst, src)) return;
    if ('reg' in dst && 'reg' in src) mv(dst.reg, src.reg);
    else if ('reg' in dst) load(dst.reg, (src as { mem: number }).mem);
    else if ('reg' in src) store(src.reg, dst.mem);
    else {
      load(T6, src.mem);
      store(T6, dst.mem);
    }
  };
  /** moves that happen at once: each destination gets its source's old value */
  const parallel = (moves: { dst: Place; src: Place }[]) => {
    let pending = moves.filter(m => !same(m.dst, m.src));
    while (pending.length) {
      const k = pending.findIndex(m => !pending.some(o => o !== m && same(o.src, m.dst)));
      if (k >= 0) {
        move1(pending[k].dst, pending[k].src);
        pending.splice(k, 1);
        continue;
      }
      // a cycle of registers: one source to a scratch register, then the cycle opens there
      const m = pending[0];
      const r = (m.src as { reg: number }).reg;
      const t = isF(r) ? FT11 : T5;
      mv(t, r);
      for (const o of pending) if (same(o.src, m.src)) o.src = { reg: t };
    }
  };

  // ---- operands and results
  // target-directed assignment: a value whose only use is the `lset L` right after it is computed into L's location
  // (L is written where the value is defined; only its operands, read by that same instruction, end there)
  const direct = new Map<AnyValue, number>();
  for (const b of fn.blocks) {
    const vs = b.values();
    for (let i = 0; i + 1 < vs.length; i++) {
      const v = vs[i],
        s = vs[i + 1];
      if (s.kind === 'lset' && s.args[0] === v && v.uses.length === 1 && alloc.temp.has(v) && alloc.local.has(s.attrs.local))
        direct.set(v, s.attrs.local);
    }
  }
  const locOf = (v: AnyValue): Place => {
    if (isZeroLi(v)) return { reg: ZERO };
    if (v.kind === 'lget') return place(alloc.local.get(v.attrs.local)!);
    if (direct.has(v)) return place(alloc.local.get(direct.get(v)!)!);
    const l = alloc.temp.get(v);
    if (!l) throw new Error(`emit: ${v.ref} (${v.kind}) in ${fn.name} has no location`);
    return place(l);
  };
  /** a register holding operand v: its own, or a scratch register it is reloaded into */
  const use = (v: AnyValue, k: 0 | 1): number => {
    const p = locOf(v);
    if ('reg' in p) return p.reg;
    const cls: Cls = v.kind === 'lget' ? (v.attrs.f ? 'f' : 'x') : clsOf(v)!;
    const t = cls === 'f' ? (k ? FT11 : FT10) : k ? T6 : T5;
    load(t, p.mem);
    return t;
  };
  /** the register a value's result is written to, and what then stores it to its slot */
  const def = (v: AnyValue): [number, () => void] => {
    const p = locOf(v);
    if ('reg' in p) return [p.reg, () => {}];
    const t = clsOf(v) === 'f' ? FT10 : T5;
    return [t, () => store(t, p.mem)];
  };
  const argPlace = (l: Location, base: number): Place =>
    l.cls === 'stack' ? { mem: base + 4 * l.word } : { reg: l.cls === 'f' ? 32 + l.reg : l.reg };

  // ---- prologue
  if (frame) spPlus(SP, -frame);
  saved.forEach((r, k) => store(r, savedAt + 4 * k));
  const params = argumentLocations(sig.params);
  parallel(
    params
      .map((l, i) => ({ l, i }))
      .filter(({ i }) => alloc.local.has(i))
      .map(({ l, i }) => ({ dst: place(alloc.local.get(i)!), src: argPlace(l, frame) })),
  );

  // ---- body
  const blocks: any[] = fn.blocks;
  const blockLabel = (b: any) => `.${b.name}`;
  blocks.forEach((b, bi) => {
    e('label', { name: blockLabel(b) });
    const next = blocks[bi + 1];
    for (const v of b.values()) {
      const k = v.kind;
      if (k === 'lget' || k === 'tuple' || k === 'leaf' || k === 'param' || isZeroLi(v) || alloc.fused.has(v)) continue;
      if (inspect) {
        covers = [v];
        for (const arg of v.args)
          if (alloc.fused.has(arg) || arg.kind === 'lget' || isZeroLi(arg)) covers.push(arg);
        if (direct.has(v)) covers.push(v.uses[0]);
      }
      if (k === 'li') {
        const [rd, fin] = def(v);
        li(rd, v.attrs.imm);
        fin();
      } else if (k === 'lset') {
        const dst = alloc.local.get(v.attrs.local);
        if (dst && !direct.has(v.args[0])) move1(place(dst), locOf(v.args[0]));
      } else if (R_OPS.has(k) || k === 'div' || k === 'rem' || k === 'divu' || k === 'remu') {
        const a = use(v.args[0], 0),
          b2 = use(v.args[1], 1);
        if (k === 'div' || k === 'rem' || k === 'divu' || k === 'remu') divide(v, a, b2);
        const [rd, fin] = def(v);
        e(k, { rd, rs1: a, rs2: b2 });
        fin();
      } else if (I_OPS.has(k)) {
        const a = use(v.args[0], 0);
        const [rd, fin] = def(v);
        e(k, { rd, rs1: a, imm: v.attrs.imm });
        fin();
      } else if (k === 'cmp') {
        const a = use(v.args[0], 0),
          b2 = use(v.args[1], 1);
        const [rd, fin] = def(v);
        compare(v.attrs.cc, rd, a, b2);
        fin();
      } else if (k === 'lw' || k === 'lhu' || k === 'flw') {
        const p = use(v.args[0], 0);
        const [rd, fin] = def(v);
        e(k, { rd, rs1: p, imm: v.attrs.off });
        fin();
      } else if (k === 'sw' || k === 'sh' || k === 'fsw') {
        const p = use(v.args[0], 0),
          x = use(v.args[1], 1);
        e(k, { rs1: p, rs2: x, imm: v.attrs.off });
      } else if (F_TWO.has(k)) {
        const a = use(v.args[0], 0),
          b2 = use(v.args[1], 1);
        const [rd, fin] = def(v);
        e(k, { rd, rs1: a, rs2: b2, ...(k in F_RM ? { rm: F_RM[k] } : {}) });
        fin();
      } else if (F_ONE.has(k)) {
        const a = use(v.args[0], 0);
        const [rd, fin] = def(v);
        e(k, { rd, rs1: a, ...(k in F_RM ? { rm: F_RM[k] } : {}) });
        fin();
      } else if (k === 'fround') {
        const a = use(v.args[0], 0);
        const [rd, fin] = def(v);
        // |x| >= 2^23 (or an infinity or a NaN) is its own result; else round through an integer in the direction
        const small = label(),
          done = label();
        e('fmv.x.w', { rd: T3, rs1: a });
        e('slli', { rd: T3, rs1: T3, imm: 1 });
        e('lui', { rd: T4, imm: 0x96000 });
        e('bltu', { rs1: T3, rs2: T4, target: small });
        e('fsgnj.s', { rd, rs1: a, rs2: a });
        e('j', { target: done });
        e('label', { name: small });
        e('fcvt.w.s', { rd: T3, rs1: a, rm: v.attrs.rm });
        e('fcvt.s.w', { rd: FT8, rs1: T3, rm: v.attrs.rm });
        e('fsgnj.s', { rd, rs1: FT8, rs2: a });
        e('label', { name: done });
        fin();
      } else if (k === 'caddr') {
        const r = use(v.args[0], 0),
          p = use(v.args[1], 1);
        const [rd, fin] = def(v);
        const ok = label();
        e('lw', { rd: T3, rs1: r, imm: 0 });
        e('bltu', { rs1: p, rs2: T3, target: ok });
        e('ebreak');
        e('label', { name: ok });
        e('slli', { rd: T3, rs1: p, imm: 1 });
        e('add', { rd, rs1: r, rs2: T3 });
        fin();
      } else if (k === 'aaddr') {
        const [rd, fin] = def(v);
        spPlus(rd, arrays + v.attrs.off);
        fin();
      } else if (k === 'zero') {
        const at = arrays + v.attrs.off,
          bytes = v.attrs.bytes;
        if (bytes % 4) throw new Error(`emit: zero of ${bytes} bytes in ${fn.name} is not whole words`);
        if (bytes <= 64 && fits12(at + bytes)) for (let w = 0; w < bytes; w += 4) e('sw', { rs1: SP, rs2: ZERO, imm: at + w });
        else if (bytes) {
          const top = label();
          spPlus(T4, at);
          li(T3, bytes);
          e('add', { rd: T3, rs1: T4, rs2: T3 });
          e('label', { name: top });
          e('sw', { rs1: T4, rs2: ZERO, imm: 0 });
          e('addi', { rd: T4, rs1: T4, imm: 4 });
          e('bltu', { rs1: T4, rs2: T3, target: top });
        }
      } else if (k === 'call' || k === 'callr') call(v);
      else if (k === 'jump') {
        if (v.targets[0] !== next) e('j', { target: blockLabel(v.targets[0]) });
      } else if (k === 'br') branch(v, next);
      else if (k === 'ret') ret(v, bi === blocks.length - 1);
      else if (k === 'trap') e('ebreak');
      else throw new Error(`emit: no code for ${k} (${v.ref} in ${fn.name})`);
    }
  });

  // ---- epilogue
  covers = undefined;
  why = 'epilogue';
  e('label', { name: '.exit' });
  saved.forEach((r, k) => load(r, savedAt + 4 * k));
  if (frame) spPlus(SP, frame);
  e('ret');
  return { name: fn.name, code: out, frame, alloc };

  // ---- pieces
  function divide(v: AnyValue, a: number, b: number) {
    const rhs = v.args[1],
      lhs = v.args[0];
    if (!(rhs.kind === 'li' && rhs.attrs.imm !== 0)) {
      const ok = label();
      e('bne', { rs1: b, rs2: ZERO, target: ok });
      e('ebreak');
      e('label', { name: ok });
    }
    if (v.kind === 'div' && !(rhs.kind === 'li' && rhs.attrs.imm !== -1) && !(lhs.kind === 'li' && lhs.attrs.imm !== MIN)) {
      const ok = label();
      li(T3, -1);
      e('bne', { rs1: b, rs2: T3, target: ok });
      li(T3, MIN);
      e('bne', { rs1: a, rs2: T3, target: ok });
      e('ebreak');
      e('label', { name: ok });
    }
  }
  function compare(cc: string, rd: number, a: number, b: number) {
    switch (cc) {
      case 'lt':
        return e('slt', { rd, rs1: a, rs2: b });
      case 'gt':
        return e('slt', { rd, rs1: b, rs2: a });
      case 'ltu':
        return e('sltu', { rd, rs1: a, rs2: b });
      case 'gtu':
        return e('sltu', { rd, rs1: b, rs2: a });
      case 'ge':
        e('slt', { rd, rs1: a, rs2: b });
        return e('xori', { rd, rs1: rd, imm: 1 });
      case 'le':
        e('slt', { rd, rs1: b, rs2: a });
        return e('xori', { rd, rs1: rd, imm: 1 });
      case 'geu':
        e('sltu', { rd, rs1: a, rs2: b });
        return e('xori', { rd, rs1: rd, imm: 1 });
      case 'leu':
        e('sltu', { rd, rs1: b, rs2: a });
        return e('xori', { rd, rs1: rd, imm: 1 });
      case 'eq':
        if (b === ZERO) return e('sltiu', { rd, rs1: a, imm: 1 });
        e('xor', { rd, rs1: a, rs2: b });
        return e('sltiu', { rd, rs1: rd, imm: 1 });
      case 'ne':
        if (b === ZERO) return e('sltu', { rd, rs1: ZERO, rs2: a });
        e('xor', { rd, rs1: a, rs2: b });
        return e('sltu', { rd, rs1: ZERO, rs2: rd });
    }
    throw new Error('emit: no comparison ' + cc);
  }
  function branch(v: AnyValue, next: any) {
    const [t, f] = v.targets!;
    const c = v.args[0];
    let op: string, a: number, b: number;
    if (alloc.fused.has(c)) {
      const [name, swap] = BRANCH[c.attrs.cc];
      const x = use(c.args[0], 0),
        y = use(c.args[1], 1);
      [op, a, b] = [name, swap ? y : x, swap ? x : y];
    } else [op, a, b] = ['bne', use(c, 0), ZERO];
    if (t === next) e(INVERT[op], { rs1: a, rs2: b, target: blockLabel(f) });
    else {
      e(op, { rs1: a, rs2: b, target: blockLabel(t) });
      if (f !== next) e('j', { target: blockLabel(f) });
    }
  }
  function call(v: AnyValue) {
    const callee = sigOf(fn, v.attrs.callee);
    const locs = argumentLocations(callee.params);
    parallel(v.args.map((a: AnyValue, i: number) => ({ dst: argPlace(locs[i], 0), src: locOf(a) })));
    e('call', { callee: v.attrs.callee });
    if (v.kind === 'call') {
      if (alloc.temp.has(v)) move1(locOf(v), { reg: v.attrs.f ? FA0 : A0 });
      return;
    }
    const leaves = resultLocations(callee.results!);
    parallel(
      v.uses
        .filter((u: AnyValue) => u.kind === 'leaf' && alloc.temp.has(u))
        .map((u: AnyValue) => ({ dst: locOf(u), src: argPlace(leaves[u.attrs.k], 0) })),
    );
  }
  function ret(v: AnyValue, last: boolean) {
    const x = v.args[0];
    if (sig.results) {
      const locs = resultLocations(sig.results);
      parallel(x.args.map((a: AnyValue, i: number) => ({ dst: argPlace(locs[i], frame), src: locOf(a) })));
    } else move1({ reg: sig.result === 'f32' ? FA0 : A0 }, locOf(x));
    if (!last) e('j', { target: '.exit' });
  }
}
