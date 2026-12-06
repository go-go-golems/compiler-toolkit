// select.js — instruction selection (the lab's hir/rv32/select.js, our GBRV-002 fork of the book's) as a lowering from
// a toolkit HIR function (../hir/hir.js) into a toolkit machine IR module (mir.js). It decides exactly as the lab's
// select.js: the same instructions, registers, labels, block order, tables and fields. See that file for what each
// case is for; the comments here are only about the port.
// From: lab hir/tk/select.js (GBRV-011).
//
//   selectFn(f, into, { layout, fuse, returns }) -> the new MIR function in the module `into`
//
// Register numbers are select.js's: HIR value v is V0 + v.id (the toolkit keeps the book's value numbers), the
// variables follow fn.nextId, and fresh registers follow them. Machine blocks are made in select.js's order, so that
// labels and block order agree; instructions are appended to a block's end, also after later blocks exist (an edge's
// copies, a switch's search).
import type { AnyBuilder, AnyValue, Block, Edge, Fn, Module } from '@go-go-golems/compiler-toolkit';
import * as IR from '../hir/ir.ts';
import { ARGS, fits12, split } from './isa.ts';
import type { BranchOp, ITypeOp, LoadOp, MInst, MOp, Reg, RTypeOp, ShiftIOp, StoreOp, Sym } from './isa.ts';
import { V0 } from './machine.ts';
import { bounds } from '../hir/passes.ts';
import { attrOf } from './mir.ts';
import type { Field } from './mir.ts';
import type { DataLayout } from './layout.ts';

// HIR values, functions and the MIR module as the toolkit's passes hand them over: of any IR (see hir/passes.ts)
type HValue = AnyValue;
type HFn = Fn<any>;
type MBlk = Block<any>;

const BIN: Readonly<Partial<Record<string, RTypeOp>>> = { add: 'add', sub: 'sub', mul: 'mul', divu: 'divu', remu: 'remu', and: 'and', or: 'or', xor: 'xor', shl: 'sll', shru: 'srl', shrs: 'sra', ltu: 'sltu', lts: 'slt' };
const IMM: Readonly<Partial<Record<string, ITypeOp | ShiftIOp>>> = { add: 'addi', and: 'andi', or: 'ori', xor: 'xori', ltu: 'sltiu', lts: 'slti', shl: 'slli', shru: 'srli', shrs: 'srai' };
const LOADOP: Readonly<Record<number, [unsigned: LoadOp, signed: LoadOp]>> = { 8: ['lbu', 'lb'], 16: ['lhu', 'lh'], 32: ['lw', 'lw'] };
const STOREOP: Readonly<Record<number, StoreOp>> = { 8: 'sb', 16: 'sh', 32: 'sw' };
/** a comparison's branch, and whether its operands swap */
const CMP: Readonly<Partial<Record<string, [BranchOp, boolean]>>> = { eq: ['beq', false], ne: ['bne', false], ltu: ['bltu', false], lts: ['blt', false], leu: ['bgeu', true], les: ['bge', true] };

/** a global's address plus a constant, as a symbol (null: a plain number; undefined: not known) */
type SymRef = { g: string; add: number };
/** an instruction to emit: MInst, except that rd is null where the HIR value has no result (no such emit passes it) */
type Out = Omit<MInst, 'rd'> & { rd?: Reg | null };
/** an address as select makes it: a base register, an offset, and the global the offset is relative to, if any */
type Address = [base: Reg, off: number, symlo?: Sym | null];
/** what select keeps for a machine block (fn.meta.blocks[label]): its Host IR block, the Host IR block an edge's own
 *  block goes to, the registers holding the shared upper parts of addresses */
export interface SelBlock { src?: string; edgeTo?: string; bases?: Map<string, Reg> }
/** what select keeps for a machine function (fn.meta.mf) */
export interface SelFn { params: number; ret: unknown; tables: { id: string; labels: string[] }[]; calls: boolean; nv?: number }
export interface SelectOptions { layout?: DataLayout; fuse?: boolean; returns?: Map<string, number> }

// the instruction that defines a value (select.js `defs`: instructions only, not parameters)
const defOf = (v: HValue) => (v.kind === 'arg' || v.kind === 'param' ? undefined : v);

function selectFn(f: HFn, into: Module<any>, { layout, fuse = true, returns }: SelectOptions = {}): Fn<any> {
  const locals: string[] = f.meta.locals;
  const lreg = new Map(locals.map((l, k) => [l, V0 + f.nextId + k]));
  let nv = V0 + f.nextId + locals.length;
  const fresh = () => nv++;
  const reg = (v: HValue): Reg => V0 + v.id!;
  const constOf = (v: HValue): number | null => (v.kind === 'const' ? v.attrs.k | 0 : null);
  // a global's address; an unknown global's is 0 (undefined | 0), as before
  const known = (v: HValue, depth = 0): number | null => {
    const d = defOf(v);
    if (!d) return null;
    if (d.kind === 'const') return d.attrs.k | 0;
    if (d.kind === 'gaddr') return (layout!.at.get(d.attrs.g) as number) | 0;
    if (d.kind === 'add' && depth < 3) {
      const x = known(d.args[0], depth + 1);
      const y = x === null ? null : known(d.args[1], depth + 1);
      return y === null ? null : (x! + y) | 0;
    }
    return null;
  };
  const knownSym = (v: HValue, depth = 0): SymRef | null | undefined => {
    const d = defOf(v);
    if (!d) return undefined;
    if (d.kind === 'const') return null;
    if (d.kind === 'gaddr') return { g: d.attrs.g, add: 0 };
    if (d.kind === 'add' && depth < 3) {
      const x = knownSym(d.args[0], depth + 1);
      const y = x === undefined ? undefined : knownSym(d.args[1], depth + 1);
      if (x === undefined || y === undefined) return undefined;
      if (x && y) return undefined;
      if (!x && !y) return null;
      const s = (x || y)!;
      const k = known(x ? d.args[1] : d.args[0]);
      return { g: s.g, add: (s.add + k!) | 0 };
    }
    return undefined;
  };
  const boundOf = bounds(f, { returns });
  const bound = (v: HValue) => boundOf(v.id);

  // the machine function; its fields other than blocks are fn.meta.mf, a block's are fn.meta.blocks[label]
  const out = into.fn(f.name, [], undefined, { entry: f.blocks[0].name });
  const mf: SelFn = { params: f.params.length, ret: f.meta.ret, tables: [], calls: false };
  out.meta.mf = mf;
  out.meta.blocks = {};

  // the number of uses of each value (select.js counts instruction and terminator operands, edge arguments included)
  const uses = new Map<HValue, number>();
  for (const b of f.blocks) for (const v of b.values()) for (const a of v.args) uses.set(a, (uses.get(a) || 0) + 1);
  const fused = new Set<HValue>();
  for (const b of f.blocks) {
    const t = b.terminator;
    if (!t || t.kind !== 'br') continue;
    const c = t.own[0];
    const d = defOf(c);
    if (fuse && d && CMP[d.kind] && uses.get(c) === 1) fused.add(c);
  }

  const builders = new Map<MBlk, AnyBuilder>();
  let cur: MBlk;
  let src: string | undefined;
  let made = 0;
  const block = (label: string): MBlk => {
    const b = made++ === 0 ? out.entry : out.addBlock(label);
    if (b.name !== label) throw new Error(`select: ${f.name}: two machine blocks named ${label}`);
    out.meta.blocks[label] = { src };
    builders.set(b, out.builder(b));
    return b;
  };
  const info = (b: MBlk): SelBlock => out.meta.blocks[b.name];
  const emit = (m: Out) => {
    const a: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(m)) if (k !== 'op' && x !== undefined) a[attrOf(k as Field)] = x;
    // (the builder's methods are the MIR's ops, by name)
    (builders.get(cur)! as unknown as Record<MOp, (attrs: Record<string, unknown>) => unknown>)[m.op](a);
  };
  let edgeN = 0;

  for (const hb of f.blocks) {
    src = hb.name;
    cur = block(hb.name);
    if (hb === f.blocks[0]) {
      if (f.params.length) emit({ op: 'pcopy', moves: f.params.map((v, k) => [reg(v), ARGS[k]]) });
      for (const r of lreg.values()) emit({ op: 'li', rd: r, imm: 0 });
    }
    for (const v of hb.values()) if (v.kind !== 'arg' && !v.op.terminator) inst(v);
    term(hb.terminator!); // (every HIR block ends in one; verify checks it)
  }
  mf.nv = nv;
  return out;

  function inst(i: HValue) {
    const a = i.args;
    const rd = i.hasResult ? reg(i) : null;
    if (fused.has(i)) return;
    switch (i.kind) {
      case 'const':
        emit({ op: 'li', rd, imm: i.attrs.k | 0 });
        return;
      case 'gaddr':
        emit({ op: 'li', rd, imm: layout!.at.get(i.attrs.g), sym: { g: i.attrs.g, add: 0 } });
        return;
      case 'faddr':
        emit({ op: 'la', rd, sym: { fn: i.attrs.f } });
        return;
      case 'lget':
        emit({ op: 'mv', rd, rs1: lreg.get(i.attrs.l) });
        return;
      case 'lset':
        emit({ op: 'mv', rd: lreg.get(i.attrs.l), rs1: reg(a[0]) });
        return;
      case 'load': {
        const [base, off, symlo] = address(a[0], i.attrs.off || 0);
        emit({ op: LOADOP[i.attrs.w][i.attrs.s ? 1 : 0], rd, rs1: base, imm: off, ...(symlo ? { symlo } : {}) });
        return;
      }
      case 'store': {
        const [base, off, symlo] = address(a[0], i.attrs.off || 0);
        emit({ op: STOREOP[i.attrs.w], rs1: base, rs2: constOf(a[1]) === 0 ? 0 : reg(a[1]), imm: off, ...(symlo ? { symlo } : {}) });
        return;
      }
      case 'call':
      case 'calli': {
        const k = i.kind === 'calli' ? 1 : 0;
        const args = a.slice(k);
        if (args.length > ARGS.length) throw new Error(`${f.name}: a call with ${args.length} arguments`);
        emit({ op: 'pcopy', moves: args.map((v, n) => [ARGS[n], reg(v)]), args: true });
        mf.calls = true;
        if (k) emit({ op: 'callr', rs1: reg(a[0]), nargs: args.length });
        else emit({ op: 'call', sym: { fn: i.attrs.f }, nargs: args.length });
        if (rd !== null) emit({ op: 'mv', rd, rs1: ARGS[0] });
        return;
      }
      case 'eq':
      case 'ne': {
        const k = constOf(a[1]);
        let t = reg(a[0]);
        if (k !== 0) {
          t = fresh();
          if (k !== null && fits12(k)) emit({ op: 'xori', rd: t, rs1: reg(a[0]), imm: k });
          else emit({ op: 'xor', rd: t, rs1: reg(a[0]), rs2: reg(a[1]) });
        }
        if (i.kind === 'eq') emit({ op: 'sltiu', rd, rs1: t, imm: 1 });
        else emit({ op: 'sltu', rd, rs1: 0, rs2: t });
        return;
      }
      case 'leu':
      case 'les': {
        const t = fresh();
        emit({ op: i.kind === 'leu' ? 'sltu' : 'slt', rd: t, rs1: reg(a[1]), rs2: reg(a[0]) });
        emit({ op: 'xori', rd, rs1: t, imm: 1 });
        return;
      }
      case 'sext8':
      case 'sext16': {
        const n = i.kind === 'sext8' ? 24 : 16;
        const t = fresh();
        emit({ op: 'slli', rd: t, rs1: reg(a[0]), imm: n });
        emit({ op: 'srai', rd, rs1: t, imm: n });
        return;
      }
      case 'select': {
        const c = fresh();
        const m = fresh();
        const x = fresh();
        const y = fresh();
        if (bound(a[0]) <= 1) emit({ op: 'sub', rd: m, rs1: 0, rs2: reg(a[0]) });
        else {
          emit({ op: 'sltu', rd: c, rs1: 0, rs2: reg(a[0]) });
          emit({ op: 'sub', rd: m, rs1: 0, rs2: c });
        }
        emit({ op: 'xor', rd: x, rs1: reg(a[1]), rs2: reg(a[2]) });
        emit({ op: 'and', rd: y, rs1: x, rs2: m });
        emit({ op: 'xor', rd, rs1: reg(a[2]), rs2: y });
        return;
      }
    }
    if (BIN[i.kind]) {
      const kx = known(a[0]);
      const ky = kx === null ? null : known(a[1]);
      const sx = kx === null ? undefined : knownSym(a[0]);
      const sy = ky === null ? undefined : knownSym(a[1]);
      const plain = sx === null && sy === null;
      const symbolic = sx !== undefined && sy !== undefined && ((i.kind === 'add' && !!sx !== !!sy) || (i.kind === 'sub' && sx && sy === null));
      if (ky !== null && (plain || symbolic)) {
        const imm = IR.fold(i.kind, kx! >>> 0, ky >>> 0) | 0;
        if (plain) emit({ op: 'li', rd, imm });
        else {
          const s = (sx || sy)!;
          emit({ op: 'li', rd, imm, sym: { g: s.g, add: (imm - ((layout!.at.get(s.g) as number) | 0)) | 0 } });
        }
        return;
      }
      // (the shifts are in IMM, so IMM[i.kind] is there where the tests below take it)
      let k = constOf(a[1]);
      if (i.kind === 'sub' && k !== null && fits12(-k)) {
        emit({ op: 'addi', rd, rs1: reg(a[0]), imm: -k });
        return;
      }
      if (['shl', 'shru', 'shrs'].includes(i.kind) && k !== null) {
        emit({ op: IMM[i.kind]!, rd, rs1: reg(a[0]), imm: k & 31 });
        return;
      }
      if (IMM[i.kind] && k !== null && fits12(k) && !['shl', 'shru', 'shrs'].includes(i.kind)) {
        emit({ op: IMM[i.kind]!, rd, rs1: reg(a[0]), imm: k });
        return;
      }
      k = constOf(a[0]);
      if (IR.OPS[i.kind as IR.Op].comm && IMM[i.kind] && k !== null && fits12(k)) {
        emit({ op: IMM[i.kind]!, rd, rs1: reg(a[1]), imm: k });
        return;
      }
      emit({ op: BIN[i.kind]!, rd, rs1: reg(a[0]), rs2: reg(a[1]) });
      return;
    }
    throw new Error(`select: ${i.kind}`);
  }
  function address(v: HValue, off: number): Address {
    if (fits12(off)) return [reg(v), off];
    const at = known(v);
    const s = at === null ? undefined : knownSym(v);
    if (at !== null && s !== undefined) {
      const full = (at + off) | 0;
      const { lo } = split(full);
      if (s === null && fits12(full)) return [0, full];
      const key = `${s ? s.g : ''}:${(full - lo) | 0}`;
      const symlo = s ? { g: s.g, add: (s.add + off) | 0 } : null;
      // select.js keeps a block's shared upper parts on the block (`bases`), so they are one of its fields
      const bases = info(cur).bases;
      if (bases && bases.has(key)) return [bases.get(key)!, lo, symlo];
      const t = fresh();
      emit({ op: 'li', rd: t, imm: (full - lo) | 0, ...(s ? { sym: { g: s.g, add: (s.add + off - lo) | 0 } } : {}) });
      (info(cur).bases ??= new Map()).set(key, t);
      return [t, lo, symlo];
    }
    const d = defOf(v);
    if (d && d.kind === 'add') {
      const k = constOf(d.args[1]);
      if (k !== null && fits12((k + off) | 0)) return [reg(d.args[0]), (k + off) | 0];
    }
    const t = fresh();
    const k = fresh();
    emit({ op: 'li', rd: k, imm: off });
    emit({ op: 'add', rd: t, rs1: reg(v), rs2: k });
    return [t, 0];
  }
  // an edge: { block, args } (the toolkit's)
  function edge(e: Edge, splitEdge: boolean): string {
    if (!e.args.length) return e.block.name;
    const moves = e.block.params.map((p: HValue, n: number): [Reg, Reg] => [reg(p), reg(e.args[n])]);
    if (!splitEdge) {
      emit({ op: 'pcopy', moves });
      return e.block.name;
    }
    const save = cur;
    const label = `${cur.name}.e${edgeN++}`;
    cur = block(label);
    info(cur).edgeTo = e.block.name;
    emit({ op: 'pcopy', moves });
    emit({ op: 'j', target: e.block.name });
    cur = save;
    return label;
  }
  function term(t: HValue): void {
    switch (t.kind) {
      case 'jump': {
        const l = edge(t.edges[0], false);
        emit({ op: 'j', target: l });
        return;
      }
      case 'br': {
        const [te, ee] = t.edges;
        const th = edge(te, true);
        const el = edge(ee, true);
        const hint = t.attrs.hint;
        const c = t.own[0];
        if (fused.has(c)) {
          const [cc, swap] = CMP[c.kind]!;
          const opnd = (v: HValue) => (constOf(v) === 0 ? 0 : reg(v));
          const x = opnd(c.args[0]);
          const y = opnd(c.args[1]);
          emit({ op: 'bcc', cc, rs1: swap ? y : x, rs2: swap ? x : y, target: th, ...(hint ? { hint } : {}) });
        } else emit({ op: 'bcc', cc: 'bne', rs1: reg(c), rs2: 0, target: th, ...(hint ? { hint } : {}) });
        emit({ op: 'j', target: el });
        return;
      }
      case 'ret':
        if (t.own.length) emit({ op: 'mv', rd: ARGS[0], rs1: reg(t.own[0]) });
        emit({ op: 'ret' });
        return;
      case 'trap':
        emit({ op: 'ebreak' });
        return;
      case 'switch':
        return lowerSwitch(t);
    }
    throw new Error(`term ${t.kind}`);
  }
  function lowerSwitch(t: HValue) {
    const xv = t.own[0];
    const x = reg(xv);
    const es = t.edges;
    // the cases' edges in order, then the default's (the last edge): select.js makes their blocks in this order
    const cases = (t.attrs.cases as number[]).map((k, n): [number, string] => [k >>> 0, edge(es[n], true)]).sort((p, q) => p[0] - q[0]);
    const dflt = edge(es[es.length - 1], true);
    if (!cases.length) {
      emit({ op: 'j', target: dflt });
      return;
    }
    const lo = cases[0][0];
    const hi = cases[cases.length - 1][0];
    const range = hi - lo + 1;
    if (cases.length >= 4 && range <= 8192 && range <= 64 * cases.length) {
      const labels = new Array(range).fill(dflt);
      for (const [k, l] of cases) labels[k - lo] = l;
      const id = `${f.name}$jt${mf.tables.length}`;
      mf.tables.push({ id, labels });
      let idx = fresh();
      const n = fresh();
      const sc = fresh();
      const tb = fresh();
      const p = fresh();
      const target = fresh();
      if (lo === 0) idx = x;
      else if (fits12(-lo)) emit({ op: 'addi', rd: idx, rs1: x, imm: -lo });
      else {
        emit({ op: 'li', rd: n, imm: lo | 0 });
        emit({ op: 'sub', rd: idx, rs1: x, rs2: n });
      }
      if (lo > 0 || bound(xv) > hi) {
        const lim = fresh();
        if (fits12(range)) {
          emit({ op: 'sltiu', rd: lim, rs1: idx, imm: range });
          emit({ op: 'bcc', cc: 'beq', rs1: lim, rs2: 0, target: dflt });
        } else {
          emit({ op: 'li', rd: lim, imm: range });
          emit({ op: 'bcc', cc: 'bgeu', rs1: idx, rs2: lim, target: dflt });
        }
        const next = block(`${cur.name}.jt`);
        emit({ op: 'j', target: next.name });
        cur = next;
      }
      emit({ op: 'slli', rd: sc, rs1: idx, imm: 2 });
      emit({ op: 'lahi', rd: tb, sym: { table: id } });
      emit({ op: 'add', rd: p, rs1: tb, rs2: sc });
      emit({ op: 'lw', rd: target, rs1: p, imm: 0, sym: { table: id } });
      emit({ op: 'jr', rs1: target, targets: [...new Set(labels)] });
      return;
    }
    const search = (cs: [number, string][]) => {
      if (cs.length <= 3) {
        for (const [k, l] of cs) {
          const kv = fresh();
          const next = block(`${cur.name}.s${edgeN++}`);
          emit({ op: 'li', rd: kv, imm: k | 0 });
          emit({ op: 'bcc', cc: 'beq', rs1: x, rs2: kv, target: l });
          emit({ op: 'j', target: next.name });
          cur = next;
        }
        emit({ op: 'j', target: dflt });
        return;
      }
      const mid = cs.length >> 1;
      const kv = fresh();
      const left = block(`${cur.name}.l${edgeN++}`);
      const right = block(`${cur.name}.r${edgeN++}`);
      emit({ op: 'li', rd: kv, imm: cs[mid][0] | 0 });
      emit({ op: 'bcc', cc: 'bltu', rs1: x, rs2: kv, target: left.name });
      emit({ op: 'j', target: right.name });
      cur = left;
      search(cs.slice(0, mid));
      cur = right;
      search(cs.slice(mid));
    };
    search(cases);
  }
}

export { selectFn };
