// mclean.ts — the book's machine clean-ups (its lib/hir/rv32/cleanup.js) as passes over the toolkit machine IR
// (mir.js). Each decides exactly as the book's: see the book's file for what each is for.
// From: lab hir/tk/mclean.js (GBRV-011).
//
//   dead      before allocation: instructions without an effect whose register nothing reads, and such moves of a
//             parallel copy, go (repeatedly)
//   reuse     after allocation: a scratch register that already holds a constant or a stack slot is not loaded again
//   thread    after allocation: branches skip blocks that only jump; unreachable blocks go; bcc to the next block then
//             j becomes the opposite branch
//   layout    after allocation: Pettis and Hansen's chains over freq.js's estimated edge frequencies
//
// The book's facts about instructions (which registers one reads and writes: select.js useDef; where a block may go:
// succOf) and its frequency estimate (freq.js) are used as they are, on a read-only view of the toolkit's
// instructions in the book's shape (inst, view).
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { INVERT } from './isa.ts';
import type { MInst, Reg } from './isa.ts';
import { useDef as bookUseDef, V0 } from './machine.ts';
import type { UseDef } from './machine.ts';
import { frequencies } from './freq.ts';
import type { FBlock, FFunc } from './freq.ts';
import { FIELDS, attrOf } from './mir.ts';
import type { Field } from './mir.ts';

// The passes get MIR functions from the toolkit untyped (Fn<any>), as hir/passes.ts's do; an instruction's fields are
// read and written through at and set, typed by the book's MInst.
type MV = AnyValue;
type MBlk = Block<any>;
type MF = Fn<any>;
/** a machine function in the book's shape (view): its name, selection's fields (fn.meta.mf), its blocks */
export type MView = FFunc & { name: string; blocks: (FBlock & { insts: MInst[] })[]; tables: { id: string; labels: string[] }[] } & Record<string, unknown>;

/** a machine instruction in the book's shape (a view: its objects are the value's own; do not change them) */
function inst(v: MV): MInst {
  const x: Record<string, unknown> = { op: v.kind };
  for (const k of FIELDS) {
    const a = v.attrs[attrOf(k)];
    if (a !== undefined) x[k] = a;
  }
  return x as unknown as MInst;
}
const at = <K extends Field>(v: MV, k: K): MInst[K] => v.attrs[attrOf(k)];
const set = <K extends Field>(v: MV, k: K, x: MInst[K]) => v.setAttr(attrOf(k), x);
const useDef = (v: MV): UseDef => bookUseDef(inst(v));
/** a machine function in the book's shape, for freq.js (a view, as inst) */
const view = (fn: MF): MView => ({
  name: fn.name,
  ...fn.meta.mf,
  blocks: fn.blocks.map((b) => ({ label: b.name, ...fn.meta.blocks[b.name], insts: b.values().map(inst) })),
});
/** the labels a block may go to next (select.js succOf) */
function succOf(blk: MBlk): string[] {
  const out: string[] = [];
  for (const v of blk.values()) {
    if (v.kind === 'bcc' || v.kind === 'j') out.push(at(v, 'target')!);
    if (v.kind === 'jr') out.push(...at(v, 'targets')!);
  }
  return [...new Set(out)];
}

const PURE = new Set([
  'li', 'la', 'lahi', 'mv', 'add', 'addi', 'sub', 'and', 'andi', 'or', 'ori', 'xor', 'xori', 'sll', 'slli', 'srl',
  'srli', 'sra', 'srai', 'slt', 'slti', 'sltu', 'sltiu', 'mul', 'divu', 'remu', 'div', 'rem', 'mulh', 'mulhu',
]);

// ------------------------------------------------------------------ dead
function deadFn(fn: MF) {
  const isV = (r: Reg | undefined) => r !== undefined && r >= V0;
  let removed = 0;
  for (let changed = true; changed; ) {
    changed = false;
    const uses = new Map<Reg, number>();
    for (const b of fn.blocks) for (const v of b.values()) for (const r of useDef(v).uses) if (isV(r)) uses.set(r, (uses.get(r) || 0) + 1);
    for (const b of fn.blocks)
      for (const v of b.values()) {
        if (PURE.has(v.kind) && isV(at(v, 'rd')) && !uses.get(at(v, 'rd')!)) {
          v.erase();
          removed++;
          changed = true;
          continue;
        }
        if (v.kind === 'pcopy' && !at(v, 'args')) {
          const all = at(v, 'moves')!;
          const moves = all.filter(([d]) => !isV(d) || uses.get(d));
          if (moves.length !== all.length) {
            removed += all.length - moves.length;
            changed = true;
            set(v, 'moves', moves);
          }
          if (!moves.length) v.erase();
        }
      }
  }
  return removed;
}

// ------------------------------------------------------------------ thread
function threadFn(fn: MF) {
  const byLabel = new Map(fn.blocks.map((b) => [b.name, b]));
  // where a jump to each block really goes
  const final = (l: string) => {
    const seen = new Set<string>();
    for (;;) {
      const b = byLabel.get(l);
      const vs = b ? b.values() : [];
      if (!b || vs.length !== 1 || vs[0].kind !== 'j' || seen.has(l)) return l;
      seen.add(l);
      l = at(vs[0], 'target')!;
    }
  };
  let n = 0;
  for (const b of fn.blocks)
    for (const v of b.values()) {
      if (v.kind === 'j' || v.kind === 'bcc') {
        const t = final(at(v, 'target')!);
        if (t !== at(v, 'target')) {
          set(v, 'target', t);
          n++;
        }
      }
      if (v.kind === 'jr') set(v, 'targets', [...new Set(at(v, 'targets')!.map(final))]);
    }
  for (const t of fn.meta.mf.tables as { labels: string[] }[]) t.labels = t.labels.map(final);
  // blocks nothing reaches; the entry stays first
  const entry = fn.blocks[0];
  const seen = new Set([entry.name]);
  const work = [entry.name];
  while (work.length)
    for (const s of succOf(byLabel.get(work.pop()!)!))
      if (!seen.has(s)) {
        seen.add(s);
        work.push(s);
      }
  const gone = fn.blocks.filter((b) => !seen.has(b.name));
  if (gone.length) fn.removeBlocks(gone);
  // bcc to the next block, then j: the opposite branch to the jump's target
  const blocks = fn.blocks;
  blocks.forEach((b, k) => {
    const next = blocks[k + 1];
    const [x, y] = b.values().slice(-2);
    if (next && x && y && x.kind === 'bcc' && y.kind === 'j' && at(x, 'target') === next.name && at(y, 'target') !== next.name) {
      set(x, 'cc', INVERT[at(x, 'cc')!]);
      set(x, 'target', at(y, 'target'));
      set(y, 'target', next.name);
      n++;
      if (at(x, 'hint')) set(x, 'hint', at(x, 'hint') === 'likely' ? 'unlikely' : 'likely');
    }
  });
  return n;
}

// ------------------------------------------------------------------ reuse
const SCRATCH_REGS = new Set([29, 30, 31]);
function reuseFn(fn: MF) {
  let n = 0;
  for (const b of fn.blocks) {
    const holds = new Map<Reg, string>(); // register -> what it holds: k<constant> or s<stack slot>
    for (const v of b.values()) {
      const op = v.kind;
      const rd = at(v, 'rd');
      const key = op === 'li' ? `k${at(v, 'imm')}` : op === 'lw' && at(v, 'rs1') === 2 ? `s${at(v, 'imm')}` : null;
      if (key && SCRATCH_REGS.has(rd!) && holds.get(rd!) === key) {
        v.erase();
        n++;
        continue;
      }
      // a reload of a slot another register holds: that register serves
      if (key && key[0] === 's' && SCRATCH_REGS.has(rd!)) {
        const y = [...holds].find(([r, k]) => k === key && r !== rd)?.[0];
        if (y !== undefined && renameAhead(b.values(), v, y)) {
          v.erase();
          n++;
          continue;
        }
      }
      if (op === 'call' || op === 'callr' || op === 'jalr') {
        holds.clear();
        continue;
      }
      if (/^s[bhw]$/.test(op) && at(v, 'rs1') === 2) {
        for (const [r, k] of [...holds]) if (k === `s${at(v, 'imm')}`) holds.delete(r);
        // after a spill store, the stored register holds the slot
        if (op === 'sw' && at(v, 'rs2') !== 0) holds.set(at(v, 'rs2')!, `s${at(v, 'imm')}`);
      }
      for (const r of useDef(v).defs) holds.delete(r);
      if (key && SCRATCH_REGS.has(rd!)) holds.set(rd!, key);
    }
  }
  return n;
}
// The uses of m's register in the instructions after m, up to its next write, read y instead, unless y is written
// first or a use is not an rs1 or rs2 (then nothing changes and the answer is false).
function renameAhead(vs: MV[], m: MV, y: Reg) {
  const x = at(m, 'rd')!;
  const edits: MV[] = [];
  for (let j = vs.indexOf(m) + 1; j < vs.length; j++) {
    const k = vs[j];
    const ud = useDef(k);
    if (ud.uses.includes(x)) {
      if (k.kind === 'pcopy' || k.kind === 'call' || k.kind === 'callr') return false;
      edits.push(k);
    }
    if (ud.defs.includes(x)) break;
    if (ud.defs.includes(y)) {
      // y changes while x may still be read later: give up unless x is written before any further read
      for (let q = j + 1; q < vs.length; q++) {
        const u = useDef(vs[q]);
        if (u.uses.includes(x)) return false;
        if (u.defs.includes(x)) break;
      }
      break;
    }
    if (k.kind === 'j' || k.kind === 'jr' || k.kind === 'ret') break;
  }
  for (const k of edits) {
    if (at(k, 'rs1') === x) set(k, 'rs1', y);
    if (at(k, 'rs2') === x) set(k, 'rs2', y);
  }
  return true;
}

// ------------------------------------------------------------------ layout
function layoutFn(fn: MF) {
  const F = frequencies(view(fn));
  const index = new Map(fn.blocks.map((b, k) => [b.name, k]));
  const entry = fn.blocks[0].name;
  const edges: { u: string; v: string; w: number; next: boolean }[] = [];
  for (const b of fn.blocks)
    for (const [v, p] of F.succ(b.name)) {
      if (v === b.name || v === entry || !index.has(v)) continue;
      edges.push({ u: b.name, v, w: F.of(b.name) * p, next: index.get(v) === index.get(b.name)! + 1 });
    }
  edges.sort((x, y) => y.w - x.w || (y.next ? 1 : 0) - (x.next ? 1 : 0) || index.get(x.u)! - index.get(y.u)!);
  const chainOf = new Map(fn.blocks.map((b) => [b.name, [b.name]]));
  for (const { u, v } of edges) {
    const cu = chainOf.get(u)!;
    const cv = chainOf.get(v)!;
    if (cu === cv || cu[cu.length - 1] !== u || cv[0] !== v) continue;
    cu.push(...cv);
    for (const l of cv) chainOf.set(l, cu);
  }
  const chains = [...new Set(chainOf.values())].sort((x, y) =>
    x[0] === entry ? -1 : y[0] === entry ? 1 : index.get(x[0])! - index.get(y[0])!,
  );
  const byLabel = new Map(fn.blocks.map((b) => [b.name, b]));
  fn.orderBlocks(chains.flat().map((l) => byLabel.get(l)!));
  return chains.length;
}

const dead = tk.pass('mdead').doc({ summary: 'machine instructions whose result nothing reads go' }).run((fn: MF) => void deadFn(fn));
const reuse = tk.pass('mreuse').doc({ summary: 'a scratch register that holds a constant or a slot is not loaded again' }).run((fn: MF) => void reuseFn(fn));
const thread = tk.pass('mthread').doc({ summary: 'branches skip blocks that only jump; unreachable blocks go' }).run((fn: MF) => void threadFn(fn));
const layout = tk.pass('mlayout').doc({ summary: 'blocks in Pettis-Hansen chains over estimated frequencies' }).run((fn: MF) => void layoutFn(fn));

export { dead, reuse, thread, layout, deadFn, reuseFn, threadFn, layoutFn, inst, view, useDef, succOf };
