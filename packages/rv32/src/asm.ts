// asm.ts — functions of `as` lines to RV32 machine code at a known address: the assembler and linker the P4 does not
// have. Ported from gb-riscv32 compiler/rv32/encode.js (GBRV-004 Stage 3, GBRV-006 phase 1), with the MIR replaced by
// `as` lines (isa.ts Inst) and relocations by symbol.
//
// The bytes are exactly those GNU as and ld (binutils 2.43.1, ESP-IDF 5.4.2) make of print.ts's source for the same
// functions, linked at `base` with each function in its own section, `.text.*` in order, then `. = ALIGN(4)` and the
// jump tables (tools/gas-check.ts checks this on a generated corpus):
//   rvc: true (default)  `.option rvc` + `.option relax`, `as -march=rv32imafc_zicsr_zifencei`, `ld` (relaxing)
//   rvc: false           `.option norvc` + `.option norelax`, `ld --no-relax`
//
// Three stages, as in the tools:
//  1. as, per line (rvc.ts form): the encoding gas picks for the line, compressed where its opcode table allows.
//     `call`/`tail` are auipc + jalr (8 bytes, R_RISCV_CALL_PLT + R_RISCV_RELAX); `lla` is auipc + addi; `%hi`/`%lo`
//     lines are 32-bit with relocations; `j`, `jal label` and conditional branches are variable.
//  2. as, per function section (gasLayout): the sizes of the variable branches, by gas's own relaxation (gas/write.c
//     relax_segment with tc-riscv.c relaxed_branch_length), replayed step by step: frags start at address 0, an initial
//     estimate, sweeps until nothing grows, again while any frag moved. Lengths: `j` 2 (c.j, [-2048, 2047]) or 4;
//     `jal label` the same with c.jal; `jal rd, label` 4; beq/bne of x8-x15 against zero: 2 (c.beqz/c.bnez,
//     [-256, 255]), 4 (within [-4096, 4095]) or 6 (inverted c.b over a jal); other branches 4 or 8 (inverted branch
//     over a jal). With rvc, `.balign 4` opens the section with a 2-byte c.nop (R_RISCV_ALIGN) and gas pads the
//     section's end to 4 bytes with zeros.
//  3. ld (ldLayout): sections at 4-aligned addresses. Pass 0 relaxes calls in trips until none changes, each trip
//     deciding on the addresses at its start (deletions are deferred): a call becomes jal (c.jal, c.j for a tail)
//     when the target is in reach after adding the largest section alignment (ld's margin, maxAlign). Pass 1 deletes
//     the alignment nops. Then every relocation is resolved.
// So a branch keeps the size gas gave it even when relaxed calls later bring its target closer: the layout is gas's
// fixed point over gas's addresses, followed by ld's deletions, not a minimal one over the final addresses.
//
// Symbols: a call, `lla` or `%hi`/`%lo` names a function of the input, a jump table, or an external symbol. An
// external with an address in `syms` is resolved like ld resolves an absolute symbol; one without is left for the
// loader (encoded as if at offset 0 and never relaxed). Every reference to an external, and every absolute address of
// the code itself, is listed in `relocs`, so a loader can place the code elsewhere (if `baseFree`) and bind externals.
// Not modelled (an error if met): addresses within 256 KiB of 0 or of 4 GiB, where ld would relax a lui into c.lui or
// an x0-relative access, or a call into `jalr rd, addr(x0)`; a global pointer (the link defines none).
//
// Beyond gas (opt-in, `farScratch`): gas's longest branch forms end in a jal, which reaches ±1 MiB, so a function
// larger than that cannot branch across itself (gas and ld stop with "relocation truncated to fit"; here encode32
// throws). With `farScratch` (an x register the code never keeps live into a label) a branch out of jal's reach gets
// one more size class: a conditional branch becomes the inverted branch over `auipc s, %hi; jalr zero, %lo(s)` (12
// bytes, or 10 with an inverted c.beqz/c.bnez first), `j` becomes `auipc s; jalr zero` (8) and `jal rd, label`
// `auipc rd; jalr rd` (8, no scratch needed). The scratch is written only on the taken path, and the assembler checks
// that it is not live at any far branch's target (an error otherwise). Code without such branches is unchanged.
import { OPS, BRANCHES, FREGS, INVERT_BIT, PSEUDO, XNAMES, split, encode32, type Inst } from './isa.ts';
import { form, branchBase, isC, cj, cjal, cbeqz, cbnez, cjOk, type Piece } from './rvc.ts';

/** A label in a function's code: the address of the next line. */
export interface Label {
  label: string;
}
export type Line = Inst | Label;
/** A jump table: 32-bit absolute addresses of labels of its function, placed after all code (`.rodata`). */
export interface Table {
  name: string;
  labels: string[];
}
export interface Func {
  name: string;
  code: Line[];
  tables?: Table[];
}
/** A table of code addresses: those of functions of the input, placed after the jump tables. */
export interface FuncTable {
  name: string;
  funcs: string[];
}

export type RelocKind = 'call' | 'hi20' | 'lo12_i' | 'lo12_s' | 'pcrel' | 'abs32';
/**
 * A place whose bytes hold an absolute address or reach an external: `at` is the offset from `base`; the value is
 * `sym`'s address plus `addend`, or, with `sym` null, `base + addend` (the code's own address).
 *   call    auipc at `at`, jalr at at+4: pc-relative to the value
 *   hi20    lui at `at`: %hi(value)            lo12_i / lo12_s: an I-type / S-type at `at`: %lo(value)
 *   pcrel   auipc at `at`, addi at at+4: pc-relative to the value (lla)
 *   abs32   a 32-bit word: the value
 */
export interface Reloc {
  at: number;
  kind: RelocKind;
  sym: string | null;
  addend: number;
}

export interface AsmOptions {
  /** The address the code is encoded for (4-byte aligned). */
  base: number;
  /** Addresses of external symbols; one not given is bound by the loader. */
  syms?: Record<string, number>;
  /** Compressed instructions and linker relaxation (default true). */
  rvc?: boolean;
  /** ld's margin for call relaxation: the largest section alignment (default 4). */
  maxAlign?: number;
  /**
   * An x register for branches beyond jal's ±1 MiB (see the head of this file); without it such a branch is an error,
   * as with gas and ld. It must never be live into a label that a far branch targets (checked).
   */
  farScratch?: number;
  /** Tables of functions, which any function can name with `lla`. */
  tables?: readonly FuncTable[];
}

export interface Assembled {
  bytes: Uint8Array;
  base: number;
  /** text + tableBytes + alignment padding */
  size: number;
  /** Functions and jump tables, absolute. */
  symbols: Map<string, number>;
  /** `fn:label`, absolute. */
  labels: Map<string, number>;
  relocs: Reloc[];
  /** Externals referenced but not given in `syms`. */
  unresolved: string[];
  insts: number;
  /** compressed instructions */
  c16: number;
  calls: { far: number; jal: number; cjal: number };
  /** branches and jumps in the far form (auipc + jalr; only with farScratch) */
  branches: { far: number };
  text: number;
  tableBytes: number;
  gas: { rounds: number; sweeps: number };
  /** false if a call of an external was relaxed: the code is then only valid at `base`. */
  baseFree: boolean;
}

const FIX = 0, BR = 1, CALL = 2, ABS = 3;
const LOW = 0x40000, HIGH = 0xfffc0000;
const validJ = (k: number) => (k & 1) === 0 && k >= -(1 << 20) && k < 1 << 20;

interface Item {
  k: number;
  m: Inst;
  n: number;
  off: number;
  enc: Piece[] | null;
  // BR
  t?: number;
  jump?: boolean;
  rvc?: boolean;
  link?: number;
  // CALL
  rd?: number;
  relaxed?: boolean;
}
interface Sec {
  fn: string;
  items: Item[];
  labels: Map<string, number>;
  lead: number;
  pad: number;
  addr: number;
  code: number;
  size: number;
  rounds: number;
  sweeps: number;
}
interface Tab {
  name: string;
  sec: Sec;
  labels: number[];
}

const isLabel = (l: Line): l is Label => (l as Label).label !== undefined && (l as Inst).op === undefined;

// stage 1: one section per function, its lines as items with gas's sizes
function sectionsOf(funcs: readonly Func[], rvc: boolean): { secs: Sec[]; tables: Tab[] } {
  const secs: Sec[] = [];
  const tables: Tab[] = [];
  const names = new Set<string>();
  for (const fn of funcs) {
    if (names.has(fn.name)) throw new Error(`asm: function ${fn.name} defined twice`);
    names.add(fn.name);
    const sec: Sec = { fn: fn.name, items: [], labels: new Map(), lead: rvc ? 2 : 0, pad: 0, addr: 0, code: 0, size: 0, rounds: 0, sweeps: 0 };
    for (const line of fn.code) {
      if (isLabel(line)) {
        if (sec.labels.has(line.label)) throw new Error(`asm: ${fn.name}: label ${line.label} defined twice`);
        sec.labels.set(line.label, sec.items.length);
        continue;
      }
      const m = line;
      const it: Item = { k: FIX, m, n: 0, off: 0, enc: null };
      if (BRANCHES[m.op]) {
        it.k = BR;
        it.jump = false;
        it.rvc = rvc && (m.op === 'beq' || m.op === 'bne' || m.op === 'beqz' || m.op === 'bnez') && isC(m.rs1!) && (m.op.endsWith('z') || m.rs2 === 0);
      } else if (m.op === 'j' || m.op === 'jal') {
        it.k = BR;
        it.jump = true;
        it.rvc = rvc && (m.op === 'j' || m.rd === undefined); // c.j, c.jal (RV32); `jal rd, label` is 4 bytes
        it.link = m.op === 'j' ? 0 : (m.rd ?? 1);
      } else if (m.op === 'call' || m.op === 'tail') {
        it.k = CALL;
        it.n = 8;
        it.rd = m.op === 'call' ? 1 : 0;
      } else if (m.op === 'lla') {
        it.k = ABS;
        it.n = 8;
      } else if (m.reloc) {
        const o = OPS[m.op];
        if (!o || !(m.op === 'lui' || m.op === 'addi' || o.fmt === 'L' || o.fmt === 'S' || o.fmt === 'FL' || o.fmt === 'FS'))
          throw new Error(`asm: ${m.op} with %${m.reloc}`);
        if ((m.reloc === 'hi') !== (m.op === 'lui')) throw new Error(`asm: ${m.op} with %${m.reloc}`);
        it.k = ABS;
        it.n = 4;
      } else {
        it.enc = form(m, rvc);
        for (const [n] of it.enc) it.n += n;
      }
      if (it.k === BR && m.target === undefined) throw new Error(`asm: ${fn.name}: ${m.op} without a target`);
      if ((it.k === CALL || it.k === ABS) && m.sym === undefined) throw new Error(`asm: ${fn.name}: ${m.op} without a symbol`);
      sec.items.push(it);
    }
    for (const it of sec.items)
      if (it.k === BR) {
        it.t = sec.labels.get(it.m.target!);
        if (it.t === undefined) throw new Error(`asm: ${fn.name}: no label ${it.m.target}`);
      }
    for (const t of fn.tables ?? [])
      tables.push({
        name: t.name,
        sec,
        labels: t.labels.map((l) => {
          const i = sec.labels.get(l);
          if (i === undefined) throw new Error(`asm: ${fn.name}: no label ${l} for jump table ${t.name}`);
          return i;
        }),
      });
    secs.push(sec);
  }
  return { secs, tables };
}

// stage 2: gas's sizes for the section's branches. A frag ends at each branch (its variable part); a label's value is
// its frag's current address plus its offset in the frag.
function gasLayout(sec: Sec, rvc: boolean, far: boolean): void {
  const items = sec.items;
  const N = items.length;
  const seg = new Int32Array(N + 1); // the frag an item (or a label before it) is in
  const fix = new Int32Array(N + 1); // its offset in that frag
  const brs: number[] = [];
  const segFix: number[] = [];
  let s = 0, x = sec.lead;
  for (let i = 0; i < N; i++) {
    seg[i] = s;
    fix[i] = x;
    if (items[i]!.k === BR) {
      brs.push(i);
      segFix.push(x);
      s++;
      x = 0;
    } else x += items[i]!.n;
  }
  seg[N] = s;
  fix[N] = x;
  segFix.push(x);
  const nb = brs.length;
  const addr = new Array<number>(nb + 1).fill(0); // frags are allocated zeroed: address 0 before the first pass
  const last = new Array<number>(nb + 1).fill(0);
  const len = new Array<number>(nb).fill(0);
  const length = (k: number) => {
    const it = items[brs[k]!]!;
    const val = addr[seg[it.t!]!]! + fix[it.t!]! - (addr[k]! + segFix[k]!);
    if (it.rvc) {
      const r = it.jump ? 2048 : 256;
      if (val >= -r && val < r) return 2;
    }
    if (val >= -4096 && val < 4096) return 4;
    if (!far) {
      if (!it.jump && it.rvc) return 6;
      return it.jump ? 4 : 8;
    }
    // the far class: where the jal of the long form (at +0, +2 after a c.b, +4 after a branch) would not reach
    if (it.jump) return validJ(val) ? 4 : 8;
    if (it.rvc) return validJ(val - 2) ? 6 : 10;
    return validJ(val - 4) ? 8 : 12;
  };
  for (let round = 0; ; round++) {
    if (round > 100) throw new Error(`asm: ${sec.fn}: gas's branch sizes do not settle`);
    // relax_segment: first guess of the addresses with md_estimate_size_before_relax ...
    let a = 0;
    for (let k = 0; k <= nb; k++) {
      addr[k] = a;
      a += segFix[k]!;
      if (k < nb) a += len[k] = length(k);
    }
    // ... then sweeps (riscv_relax_frag) until nothing grows or shrinks
    let stretched = true;
    for (let sweep = 0; stretched; sweep++) {
      sec.sweeps++;
      if (sweep > 4 * (nb + 1)) throw new Error(`asm: ${sec.fn}: gas's branch sizes do not settle`);
      let stretch = 0;
      stretched = false;
      for (let k = 0; k <= nb; k++) {
        addr[k]! += stretch;
        if (k < nb) {
          const n = length(k);
          if (n !== len[k]) {
            stretch += n - len[k]!;
            len[k] = n;
            stretched = true;
          }
        }
      }
    }
    // write.c repeats relax_segment while some frag's address differs from the previous call's
    let moved = false;
    for (let k = 0; k <= nb; k++)
      if (addr[k] !== last[k]) {
        last[k] = addr[k]!;
        moved = true;
      }
    if (!moved) {
      sec.rounds = round + 1;
      break;
    }
  }
  for (let k = 0; k < nb; k++) items[brs[k]!]!.n = len[k]!;
  const size = addr[nb]! + segFix[nb]!;
  if (!rvc && size % 4) throw new Error(`asm: ${sec.fn}: ${size} bytes without rvc`);
  sec.pad = (4 - (size % 4)) % 4; // SUB_SEGMENT_ALIGN: the end of a code section padded to its alignment (zeros)
}

/** whether `m` reads and whether it writes x register `x` (its operands by format; pseudo instructions by syntax) */
function xUse(m: Inst, x: number): { r: boolean; w: boolean } {
  const info = OPS[m.op];
  if (info) {
    const [fd, f1, f2] = FREGS[info.fmt];
    const noRd = info.fmt === 'S' || info.fmt === 'B' || info.fmt === 'FS' || info.fmt === 'FENCE' || info.fmt === 'SYS';
    return { r: (!f1 && m.rs1 === x) || (!f2 && m.rs2 === x), w: !noRd && !fd && m.rd === x };
  }
  if (BRANCHES[m.op]) return { r: m.rs1 === x || m.rs2 === x, w: false };
  const syn = PSEUDO[m.op];
  if (syn === undefined) throw new Error(`asm: ${m.op}: no operand model for farScratch`);
  let r = false, w = false;
  for (const f of syn.split(',')) {
    if (f === 'd') w ||= m.rd === x;
    else if (f === 's') r ||= m.rs1 === x;
    else if (f === 't') r ||= m.rs2 === x;
  }
  if (m.op === 'ret') r ||= x === 1;
  if (m.op === 'call') w ||= x === 1;
  if (m.op === 'tail') w ||= x === 6;
  return { r, w };
}

/**
 * farScratch is written by a far branch on its taken path only, so it must not be live at the target of one: a
 * backward liveness analysis of that one register over the section (successors: the next line, a branch's target, a
 * jump table's labels after an indirect jump; nothing after ret, tail or an indirect jump), then each far branch's
 * target must not have it live.
 */
function checkFarScratch(sec: Sec, x: number, tableTargets: number[]): void {
  const items = sec.items;
  const N = items.length;
  const farAt: number[] = [];
  for (let i = 0; i < N; i++) {
    const it = items[i]!;
    if (it.k === BR && (it.jump ? it.n === 8 && !it.link : it.n >= 10)) farAt.push(i);
  }
  if (!farAt.length) return;
  const use = items.map((it) => xUse(it.m, x));
  const live = new Uint8Array(N + 1);
  const succ = (i: number): number[] => {
    const it = items[i]!, m = it.m;
    if (it.k === BR) return it.jump && !it.link ? [it.t!] : [it.t!, i + 1];
    if (m.op === 'ret' || m.op === 'tail' || m.op === 'unimp' || m.op === 'ebreak') return [];
    if (m.op === 'jr' || (m.op === 'jalr' && m.rd === 0)) return tableTargets; // `jalr rs` (no rd) is a call
    return [i + 1];
  };
  for (let changed = true, rounds = 0; changed; rounds++) {
    if (rounds > N + 2) throw new Error(`asm: ${sec.fn}: farScratch liveness does not settle`);
    changed = false;
    for (let i = N - 1; i >= 0; i--) {
      let out = 0;
      for (const j of succ(i)) out |= live[j]!;
      const v = use[i]!.r || (out && !use[i]!.w) ? 1 : 0;
      if (v !== live[i]) {
        live[i] = v;
        changed = true;
      }
    }
  }
  for (const i of farAt) {
    const t = items[i]!.t!;
    if (live[t]) {
      const name = [...sec.labels].find(([, j]) => j === t)?.[0];
      throw new Error(`asm: ${sec.fn}: a far branch to ${name} would overwrite ${XNAMES[x]}, which is live there`);
    }
  }
}

const place = (sec: Sec) => {
  let o = sec.lead;
  for (const it of sec.items) {
    it.off = o;
    o += it.n;
  }
  sec.code = o;
  sec.size = o + sec.pad;
};

// `. = ALIGN(4)` on an address: arithmetic, not `& ~3`, which makes an address at or above 2 GiB negative; one past
// 4 GiB stays past it, so assemble's bounds check refuses it rather than wrapping it
const align4 = (a: number) => a + 3 - ((a + 3) % 4);

function sizeAll(secs: Sec[], base: number): number {
  let dot = base;
  for (const sec of secs) {
    sec.addr = align4(dot);
    dot = sec.addr + sec.size;
  }
  return dot;
}

// stage 3: ld. target(it) is a call's absolute target with the current layout, or null (not relaxable).
function ldLayout(secs: Sec[], base: number, relax: boolean, rvc: boolean, target: (it: Item) => number | null, maxAlign: number): void {
  secs.forEach(place);
  sizeAll(secs, base);
  if (!relax) return;
  // pass 0: calls, in trips; a section's decisions use its addresses at the start of its turn, its deletions follow
  for (let trip = 0; ; trip++) {
    if (trip > 1000) throw new Error('asm: call relaxation does not settle');
    let again = false, dot = base;
    for (const sec of secs) {
      let hit = false;
      for (const it of sec.items) {
        if (it.k !== CALL || it.relaxed) continue;
        const sym = target(it);
        if (sym === null) continue;
        if (sym >= -2048 && sym < 2048) throw new Error('asm: a call target near address 0 (ld would use jalr from x0)');
        let foff = sym - (sec.addr + it.off);
        if (!validJ(foff)) continue;
        foff += foff < 0 ? -maxAlign : maxAlign;
        if (!validJ(foff)) continue;
        it.relaxed = true;
        it.n = rvc && cjOk(foff) && (it.rd === 0 || it.rd === 1) ? 2 : 4;
        hit = true;
      }
      if (hit) {
        place(sec);
        again = true;
      }
      sec.addr = align4(dot);
      dot = sec.addr + sec.size;
    }
    if (!again) break;
  }
  // pass 1: R_RISCV_ALIGN; every section starts 4-aligned, so its leading c.nop goes
  for (const sec of secs) {
    sec.lead = 0;
    place(sec);
  }
  sizeAll(secs, base);
}

/** Assemble and link `funcs` at `opts.base`. */
export function assemble(funcs: readonly Func[], opts: AsmOptions): Assembled {
  const { base, syms = {}, rvc = true, maxAlign = 4, farScratch, tables: ofFuncs = [] } = opts;
  if (typeof base !== 'number' || base % 4) throw new Error('asm: base must be a 4-byte aligned address');
  const far = farScratch !== undefined;
  if (far && (!Number.isInteger(farScratch) || farScratch < 5 || farScratch > 31 || farScratch === 8 || farScratch === 9))
    throw new Error(`asm: farScratch ${farScratch} is not a usable x register`);
  const { secs, tables } = sectionsOf(funcs, rvc);
  for (const sec of secs) {
    gasLayout(sec, rvc, far);
    if (far) checkFarScratch(sec, farScratch!, tables.filter((t) => t.sec === sec).flatMap((t) => t.labels));
  }
  const fnSec = new Map(secs.map((s) => [s.fn, s]));
  const tabByName = new Map<string, Tab | FuncTable>([...tables, ...ofFuncs].map((t) => [t.name, t]));
  for (const t of [...tables, ...ofFuncs]) if (fnSec.has(t.name)) throw new Error(`asm: jump table ${t.name} has a function's name`);
  const unresolved = new Set<string>();
  const external = (name: string): number | null => {
    const a = syms[name];
    if (a === undefined) {
      unresolved.add(name);
      return null;
    }
    return a >>> 0;
  };
  const target = (it: Item): number | null => {
    const t = fnSec.get(it.m.sym!);
    if (t) return t.addr + t.lead;
    if (tabByName.has(it.m.sym!)) throw new Error(`asm: call of jump table ${it.m.sym}`);
    return external(it.m.sym!);
  };
  ldLayout(secs, base, rvc, rvc, target, maxAlign);
  let dot = secs.length ? secs[secs.length - 1]!.addr + secs[secs.length - 1]!.size : base;
  dot = align4(dot); // `. = ALIGN(4)`, then the jump tables
  const tableAt = new Map<string, number>();
  for (const t of tables) {
    tableAt.set(t.name, dot);
    dot += 4 * t.labels.length;
  }
  for (const t of ofFuncs) {
    tableAt.set(t.name, dot);
    dot += 4 * t.funcs.length;
  }
  const end = dot;
  if (base < LOW || end > HIGH) throw new Error('asm: code near address 0 or 4 GiB: ld relaxes lui there, not modelled');
  const size = end - base;
  const bytes = new Uint8Array(size);
  const dv = new DataView(bytes.buffer);
  const put = (at: number, n: number, w: number) => (n === 2 ? dv.setUint16(at - base, w, true) : dv.setUint32(at - base, w >>> 0, true));
  const label = (sec: Sec, i: number) => sec.addr + (i < sec.items.length ? sec.items[i]!.off : sec.code);
  // a symbol's address and its relocation target: [address, sym (null: the code itself), addend]
  const resolve = (name: string, addend: number): [number, string | null, number] => {
    const t = fnSec.get(name);
    if (t) return [t.addr + addend, null, t.addr - base + addend];
    const tab = tableAt.get(name);
    if (tab !== undefined) return [tab + addend, null, tab - base + addend];
    const a = external(name);
    if (a !== null && (a < LOW || a > HIGH)) throw new Error(`asm: external ${name} near 0 or 4 GiB, not modelled`);
    return [((a ?? 0) + addend) >>> 0, name, addend];
  };
  let insts = 0, c16 = 0;
  const calls = { far: 0, jal: 0, cjal: 0 };
  const branches = { far: 0 };
  const relocs: Reloc[] = [];
  let baseFree = true;
  const emit = (at: number, n: number, w: number) => {
    put(at, n, w);
    insts++;
    if (n === 2) c16++;
  };
  /** the far form at `at`, `off` from it: auipc + jalr through `link` (a jal's), or through the scratch for a jump */
  const farJump = (at: number, off: number, link: number) => {
    const { hi, lo } = split(off);
    const r = link || farScratch!;
    emit(at, 4, encode32('auipc', { rd: r, imm: hi }));
    emit(at + 4, 4, encode32('jalr', { rd: link, rs1: r, imm: lo }));
    branches.far++;
  };
  for (const sec of secs)
    for (const it of sec.items) {
      const pc = sec.addr + it.off;
      const m = it.m;
      switch (it.k) {
        case FIX: {
          let a = pc;
          for (const [n, w] of it.enc!) {
            emit(a, n, w);
            a += n;
          }
          break;
        }
        case BR: {
          const off = label(sec, it.t!) - pc;
          if (it.jump) {
            if (it.n === 2) emit(pc, 2, it.link ? cjal(off) : cj(off));
            else if (it.n === 4) emit(pc, 4, encode32('jal', { rd: it.link, imm: off }));
            else farJump(pc, off, it.link!);
            break;
          }
          const bb = branchBase(m);
          if (it.rvc) {
            const eq = bb.op === 'beq';
            if (it.n === 2) emit(pc, 2, eq ? cbeqz(bb.rs1, off) : cbnez(bb.rs1, off));
            else if (it.n === 4) emit(pc, 4, encode32(bb.op, { rs1: bb.rs1, rs2: 0, imm: off }));
            else if (it.n === 6) {
              emit(pc, 2, eq ? cbnez(bb.rs1, 6) : cbeqz(bb.rs1, 6));
              emit(pc + 2, 4, encode32('jal', { rd: 0, imm: off - 2 }));
            } else {
              emit(pc, 2, eq ? cbnez(bb.rs1, 10) : cbeqz(bb.rs1, 10));
              farJump(pc + 2, off - 2, 0);
            }
          } else if (it.n === 4) emit(pc, 4, encode32(bb.op, { rs1: bb.rs1, rs2: bb.rs2, imm: off }));
          else if (it.n === 8) {
            emit(pc, 4, (encode32(bb.op, { rs1: bb.rs1, rs2: bb.rs2, imm: 8 }) ^ INVERT_BIT) >>> 0);
            emit(pc + 4, 4, encode32('jal', { rd: 0, imm: off - 4 }));
          } else {
            emit(pc, 4, (encode32(bb.op, { rs1: bb.rs1, rs2: bb.rs2, imm: 12 }) ^ INVERT_BIT) >>> 0);
            farJump(pc + 4, off - 4, 0);
          }
          break;
        }
        case CALL: {
          const [addr, sym, addend] = resolve(m.sym!, 0);
          const known = sym === null || syms[sym] !== undefined;
          if (sym !== null) {
            if (it.n === 8) relocs.push({ at: pc - base, kind: 'call', sym, addend });
            else baseFree = false;
          }
          const off = known ? (addr - pc) | 0 : 0;
          if (it.n === 8) {
            const { hi, lo } = split(off);
            const r = it.rd ? 1 : 6; // ra for a call, t1 for a tail
            emit(pc, 4, encode32('auipc', { rd: r, imm: hi }));
            emit(pc + 4, 4, encode32('jalr', { rd: it.rd, rs1: r, imm: lo }));
            calls.far++;
          } else if (it.n === 4) {
            emit(pc, 4, encode32('jal', { rd: it.rd, imm: off }));
            calls.jal++;
          } else {
            emit(pc, 2, it.rd ? cjal(off) : cj(off));
            calls.cjal++;
          }
          break;
        }
        case ABS: {
          const [addr, sym, addend] = resolve(m.sym!, (m.imm ?? 0) | 0);
          if (m.op === 'lla') {
            relocs.push({ at: pc - base, kind: 'pcrel', sym, addend });
            const { hi, lo } = split(sym !== null && syms[sym] === undefined ? 0 : (addr - pc) | 0);
            emit(pc, 4, encode32('auipc', { rd: m.rd, imm: hi }));
            emit(pc + 4, 4, encode32('addi', { rd: m.rd, rs1: m.rd, imm: lo }));
          } else if (m.reloc === 'hi') {
            relocs.push({ at: pc - base, kind: 'hi20', sym, addend });
            emit(pc, 4, encode32('lui', { rd: m.rd, imm: split(addr | 0).hi }));
          } else {
            const o = OPS[m.op]!;
            relocs.push({ at: pc - base, kind: o.fmt === 'S' || o.fmt === 'FS' ? 'lo12_s' : 'lo12_i', sym, addend });
            emit(pc, 4, encode32(m.op, { rd: m.rd, rs1: m.rs1, rs2: m.rs2, imm: split(addr | 0).lo }));
          }
          break;
        }
      }
    }
  for (const t of tables)
    t.labels.forEach((i, k) => {
      const at = tableAt.get(t.name)! + 4 * k;
      relocs.push({ at: at - base, kind: 'abs32', sym: null, addend: label(t.sec, i) - base });
      put(at, 4, label(t.sec, i));
    });
  for (const t of ofFuncs)
    t.funcs.forEach((f, k) => {
      const at = tableAt.get(t.name)! + 4 * k, sec = fnSec.get(f);
      if (!sec) throw new Error(`asm: no function ${f} for table ${t.name}`);
      const to = sec.addr + sec.lead;
      relocs.push({ at: at - base, kind: 'abs32', sym: null, addend: to - base });
      put(at, 4, to);
    });
  const symbols = new Map<string, number>();
  for (const s of secs) symbols.set(s.fn, s.addr);
  for (const [name, a] of tableAt) symbols.set(name, a);
  const labels = new Map<string, number>();
  for (const s of secs) for (const [l, i] of s.labels) labels.set(`${s.fn}:${l}`, label(s, i));
  const text = secs.reduce((a, s) => a + s.code, 0);
  const tableBytes = tables.reduce((a, t) => a + 4 * t.labels.length, 0) + ofFuncs.reduce((a, t) => a + 4 * t.funcs.length, 0);
  const gas = { rounds: secs.reduce((a, s) => a + s.rounds, 0), sweeps: secs.reduce((a, s) => a + s.sweeps, 0) };
  relocs.sort((a, b) => a.at - b.at);
  return { bytes, base, size, symbols, labels, relocs, unresolved: [...unresolved].sort(), insts, c16, calls, branches, text, tableBytes, gas, baseFree };
}
