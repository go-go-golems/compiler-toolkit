// encode.ts — allocated machine functions of our region modules (compile.ts) to RV32 machine code at a known address:
// the assembler and linker the P4 does not have (GBRV-004 Stage 3; GBRV-006 phase 1).
// From: lab hir/p4/encode.js (GBRV-004 Stage 3, GBRV-006 phase 1) and hir/tk/encode.js (GBRV-011).
//
// The bytes are exactly those GNU as and ld make of the lab's assembler text (hir/ours/asm.js) for the same modules,
// linked at `base` with the module's functions in their own sections, `.text.*` in order, then `. = ALIGN(4)` and the
// jump tables (GBRV-006 scripts/01-encode-vs-gas.js checks this byte for byte on every region of three games):
//   rvc: true (default)  `.option rvc` + `.option relax`, `as -march=rv32imafc_zicsr_zifencei`, `ld` (relaxing):
//   rvc: false           `.option norvc` + `.option norelax`, `ld --no-relax` (GBRV-004 Stage 3; the book's
//                        interpreter runs RV32IM only)
//
// Three stages, as in the tools:
//  1. as, per instruction (rvc.ts form): the encoding gas picks for the printed line, compressed where its
//     opcode table allows. `call` is auipc + jalr (8 bytes, R_RISCV_CALL_PLT + R_RISCV_RELAX); `la`, a jump table's
//     `lui %hi` and `%lo` loads are 32-bit with relocations; `j` and conditional branches are variable.
//  2. as, per function section (gasLayout): the sizes of the variable branches, by gas's own relaxation (gas/write.c
//     relax_segment with tc-riscv.c relaxed_branch_length), replayed step by step: frags start at address 0, an initial
//     estimate, sweeps until nothing grows, again while any frag moved. Lengths: j 2 (c.j, [-2048, 2047]) or 4 (jal);
//     beq/bne rs1' (x8-x15), zero: 2 (c.beqz/c.bnez, [-256, 255]), 4 (within [-4096, 4095]) or 6 (inverted c.b over
//     a jal); other branches 4 or 8 (inverted branch over a jal). With rvc, `.balign 4` opens the section with a
//     2-byte c.nop (R_RISCV_ALIGN) and gas pads the section's end to 4 bytes with zeros.
//  3. ld (ldLayout): sections at 4-aligned addresses, zero fill. Pass 0 relaxes calls in trips until none changes, each
//     trip deciding on the addresses at its start (deletions are deferred, bfd elfnn-riscv.c R_RISCV_DELETE):
//     a call becomes jal (c.jal, c.j for a tail) when the target is in reach after adding the largest section
//     alignment (ld's margin, maxAlign). Pass 1 deletes the alignment nops. Then every relocation is resolved.
// So a branch keeps the size gas gave it even when relaxed calls later bring its target closer: the layout is gas's
// fixed point over gas's addresses, followed by ld's deletions, not a minimal one over the final addresses.
//
// Calls of the module's host functions go to the addresses in `syms` (our runtime's gb_read_slow and gb_write_slow);
// nothing else is resolved outside the modules.
//
// Relocations (for code images, compiler/image.ts): the bytes depend on `base` only where they hold an absolute
// address or reach the runtime, and the encoder lists those places, as offsets from `base`:
//   { at, kind: 'call', sym }        auipc at `at`, jalr at at+4: a call of runtime function `sym` (HOST's names)
//   { at, kind: 'hi20', value }      lui at `at`: %hi(base + value)
//   { at, kind: 'lo12', value }      an I-type (addi, a load) at `at`: %lo(base + value)
//   { at, kind: 'abs32', value }     a 32-bit word: base + value (a jump table's entry)
// Everything else is relative to the code (branches, jumps, calls within the module). The layout itself does not
// depend on `base` unless a call of the runtime was relaxed (the runtime within 1 MiB of the code): then `baseFree`
// is false and the code cannot be moved.
// Not modelled (an error if met): addresses within 256 KiB of 0 or of 4 GiB, where ld would relax a lui into c.lui or
// an x0-relative access, or a call into `jalr rd, addr(x0)`; a global pointer (the link defines none).
//
//   encodeModules([{ m, mfs }, ...], { base, syms, rvc = true, maxAlign = 4 })    the modules linked in order
//       (functions, then tables)
//       -> { bytes: Uint8Array, funcs: Map(name -> address), size, tables, insts, c16, calls: { far, jal, cjal },
//            text, tableBytes, gas: { rounds, sweeps }, slack: { ret, br, call }, relocs, baseFree }   (Encoded)
//       size = text + tableBytes + alignment padding; c16: compressed instructions; gas: relax_segment calls and
//       relaxation sweeps, summed over functions; slack: bytes the tools leave by being conservative (see below)
import * as ISA from './isa.ts';
import * as C from './rvc.ts';
import type { MInst, Reg } from './isa.ts';
import type { Piece } from './rvc.ts';
import { view } from './mclean.js';

/** the module's host functions -> the runtime functions they are */
const HOST: Readonly<Record<string, string>> = { rd_slow: 'gb_read_slow', wr_slow: 'gb_write_slow' };
const FIX = 0, BR = 1, CALL = 2, ABS = 3;
/** an item's kind: FIX (its encoding is known: enc), BR (a branch or jump gas sizes), CALL (auipc + jalr that ld may
 *  relax), ABS (an absolute address: la, lahi, a jump table load) */
type ItemKind = typeof FIX | typeof BR | typeof CALL | typeof ABS;
const LOW = 0x40000, HIGH = 0xfffc0000;

/** a function of a module, as the encoder sees it: its name, and whether the host provides it */
interface FuncInfo { name: string; host?: unknown }
/** a module: its globals (none, in a region module) and its functions */
interface ModInfo { globals: unknown[]; funcs: FuncInfo[] }
/** a machine function in the book's shape (mclean.ts view) */
export interface MFunc {
  name: string;
  blocks: { label: string; insts: MInst[] }[];
  tables: { id: number; labels: string[] }[];
}
/** one instruction of a section, with its size (n) and offset (off) */
interface Item {
  k: ItemKind;
  mi: MInst;
  n: number;
  off: number;
  /** FIX: the encoding */
  enc: Piece[] | null;
  /** BR: a j (true) or a branch (false); whether it may be compressed; the index of the item its label is at */
  jump?: boolean;
  rvc?: boolean;
  t?: number;
  /** CALL: the link register (1 for a call, 0 for a tail); whether ld relaxed it */
  rd?: Reg;
  relaxed?: boolean;
}
/** a function's section */
interface Section {
  fn: string;
  funcs: Map<string, FuncInfo>;
  items: Item[];
  /** block label -> the index of its first item */
  labels: Map<string, number>;
  /** the leading c.nop of `.balign 4` (2 with rvc until ld deletes it) */
  lead: number;
  pad: number;
  addr: number;
  code: number;
  size: number;
  rounds: number;
  sweeps: number;
}
/** a jump table: its id, its section, and the item index of each entry's label */
interface Table { id: number; sec: Section; labels: number[] }
/** a place whose bytes depend on the base address (see the header) */
export type Reloc =
  | { at: number; kind: 'call'; sym: string }
  | { at: number; kind: 'hi20' | 'lo12' | 'abs32'; value: number };
export interface EncodeOptions {
  /** the address of the first byte; required */
  base?: number;
  /** runtime function name -> its address */
  syms?: Record<string, number>;
  rvc?: boolean;
  maxAlign?: number;
}
/** what encodeModules gives (see the header) */
export interface Encoded {
  bytes: Uint8Array;
  funcs: Map<string, number>;
  size: number;
  tables: number;
  insts: number;
  c16: number;
  calls: { far: number; jal: number; cjal: number };
  text: number;
  tableBytes: number;
  gas: { rounds: number; sweeps: number };
  slack: { ret: number; br: number; call: number };
  relocs: Reloc[];
  baseFree: boolean;
}

const validJ = (k: number) => (k & 1) === 0 && k >= -(1 << 20) && k < 1 << 20;

// stage 1: one section per region function, its instructions as items with gas's sizes
function sectionsOf(mods: { m: ModInfo; mfs: MFunc[] }[], rvc: boolean): { secs: Section[]; tables: Table[] } {
  const secs: Section[] = [];
  const tables: Table[] = [];
  mods.forEach(({ m, mfs }) => {
    if (m.globals.length) throw new Error('encode: a region module has no globals');
    const funcs = new Map(m.funcs.map((fn) => [fn.name, fn]));
    mfs.forEach((mf, fi) => {
      const fn = m.funcs[fi];
      if (fn.host) return;
      if (!/^gbrv_\w+_r\d+$/.test(fn.name)) throw new Error(`p4/encode: unexpected function ${fn.name}`);
      const sec: Section = { fn: fn.name, funcs, items: [], labels: new Map(), lead: rvc ? 2 : 0, pad: 0, addr: 0, code: 0, size: 0, rounds: 0, sweeps: 0 };
      mf.blocks.forEach((bl, bk) => {
        const next = mf.blocks[bk + 1];
        sec.labels.set(bl.label, sec.items.length);
        bl.insts.forEach((mi, n) => {
          const it: Item = { k: FIX, mi, n: 0, off: 0, enc: null };
          switch (mi.op) {
            case 'j':
              if (n === bl.insts.length - 1 && next && mi.target === next.label) return; // falls through
              it.k = BR;
              it.jump = true;
              it.rvc = rvc;
              break;
            case 'bcc':
              it.k = BR;
              it.jump = false;
              it.rvc = rvc && (mi.cc === 'beq' || mi.cc === 'bne') && C.isC(mi.rs1!) && mi.rs2 === 0;
              break;
            case 'call': {
              const t = funcs.get(mi.sym!.fn!); // a call names a function
              if (!t || (t.host && !HOST[mi.sym!.fn!])) throw new Error(`p4/encode: no runtime function for ${mi.sym!.fn}`);
              it.k = CALL;
              it.n = 8;
              it.rd = 1;
              break;
            }
            case 'la':
              it.k = ABS;
              it.n = 8;
              break;
            case 'lahi':
              it.k = ABS;
              it.n = 4;
              break;
            default:
              if (mi.op === 'li' && mi.sym) throw new Error('p4/encode: a data symbol in a module without globals');
              if (mi.symlo) throw new Error('p4/encode: a data symbol in a module without globals');
              if (mi.sym) {
                // a load from a jump table: `lw rd, %lo(table + imm)(rs)`, 32-bit
                if (!ISA.isLoad(mi.op) && !ISA.isStore(mi.op)) throw new Error(`p4/encode: ${mi.op} of a symbol`);
                it.k = ABS;
                it.n = 4;
              } else {
                it.enc = rvc ? C.form(mi) : C.formNorvc(mi);
                for (const [n2] of it.enc) it.n += n2;
              }
          }
          sec.items.push(it);
        });
      });
      for (const it of sec.items)
        if (it.k === BR) {
          it.t = sec.labels.get(it.mi.target!);
          if (it.t === undefined) throw new Error(`p4/encode: ${fn.name}: no block ${it.mi.target}`);
        }
      for (const t of mf.tables)
        tables.push({
          id: t.id,
          sec,
          labels: t.labels.map((l) => {
            const i = sec.labels.get(l);
            if (i === undefined) throw new Error(`p4/encode: ${fn.name}: no block ${l} for a jump table`);
            return i;
          }),
        });
      secs.push(sec);
    });
  });
  return { secs, tables };
}

// stage 2: gas's sizes for the section's branches. A frag ends at each branch (its variable part); a label's value is
// its frag's current address plus its offset in the frag.
function gasLayout(sec: Section, rvc: boolean): void {
  const items = sec.items;
  const N = items.length;
  const seg = new Int32Array(N + 1); // the frag an item (or a label before it) is in
  const fix = new Int32Array(N + 1); // its offset in that frag
  const brs: number[] = [];
  const segFix: number[] = [];
  let s = 0,
    x = sec.lead;
  for (let i = 0; i < N; i++) {
    seg[i] = s;
    fix[i] = x;
    if (items[i].k === BR) {
      brs.push(i);
      segFix.push(x);
      s++;
      x = 0;
    } else x += items[i].n;
  }
  seg[N] = s;
  fix[N] = x;
  segFix.push(x);
  const nb = brs.length;
  const addr: number[] = new Array(nb + 1).fill(0); // frags are allocated zeroed: address 0 before the first pass
  const last: number[] = new Array(nb + 1).fill(0);
  const len: number[] = new Array(nb).fill(0);
  const length = (k: number) => {
    const it = items[brs[k]];
    const t = it.t!; // set for every BR item by sectionsOf
    const val = addr[seg[t]] + fix[t] - (addr[k] + segFix[k]);
    if (it.rvc) {
      const r = it.jump ? 2048 : 256;
      if (val >= -r && val < r) return 2;
    }
    if (val >= -4096 && val < 4096) return 4;
    if (!it.jump && it.rvc) return 6;
    return it.jump ? 4 : 8;
  };
  for (let round = 0; ; round++) {
    if (round > 100) throw new Error(`p4/encode: ${sec.fn}: gas's branch sizes do not settle`);
    // relax_segment: first guess of the addresses with md_estimate_size_before_relax ...
    let a = 0;
    for (let k = 0; k <= nb; k++) {
      addr[k] = a;
      a += segFix[k];
      if (k < nb) a += len[k] = length(k);
    }
    // ... then sweeps (riscv_relax_frag) until nothing grows or shrinks
    let stretched = true;
    for (let sweep = 0; stretched; sweep++) {
      sec.sweeps++;
      if (sweep > 4 * (nb + 1)) throw new Error(`p4/encode: ${sec.fn}: gas's branch sizes do not settle`);
      let stretch = 0;
      stretched = false;
      for (let k = 0; k <= nb; k++) {
        addr[k] += stretch;
        if (k < nb) {
          const n = length(k);
          if (n !== len[k]) {
            stretch += n - len[k];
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
        last[k] = addr[k];
        moved = true;
      }
    if (!moved) {
      sec.rounds = round + 1;
      break;
    }
  }
  for (let k = 0; k < nb; k++) items[brs[k]].n = len[k];
  const size = addr[nb] + segFix[nb];
  if (!rvc && size % 4) throw new Error(`p4/encode: ${sec.fn}: ${size} bytes without rvc`);
  sec.pad = (4 - (size % 4)) % 4; // SUB_SEGMENT_ALIGN: the end of a code section padded to its alignment (zeros)
}

const place = (sec: Section) => {
  let o = sec.lead;
  for (const it of sec.items) {
    it.off = o;
    o += it.n;
  }
  sec.code = o;
  sec.size = o + sec.pad;
};

function sizeAll(secs: Section[], base: number) {
  let dot = base;
  for (const sec of secs) {
    sec.addr = (dot + 3) & ~3;
    dot = sec.addr + sec.size;
  }
  return dot;
}

// stage 3: ld. target(it, sec) is a call's absolute target with the current layout.
function ldLayout(secs: Section[], base: number, relax: boolean, rvc: boolean, target: (it: Item, sec: Section) => number, maxAlign: number) {
  secs.forEach(place);
  sizeAll(secs, base);
  if (!relax) return;
  // pass 0: calls, in trips; a section's decisions use its addresses at the start of its turn, its deletions follow
  for (let trip = 0; ; trip++) {
    if (trip > 1000) throw new Error('p4/encode: call relaxation does not settle');
    let again = false,
      dot = base;
    for (const sec of secs) {
      let hit = false;
      for (const it of sec.items) {
        if (it.k !== CALL || it.relaxed) continue;
        const sym = target(it, sec);
        if (sym >= -2048 && sym < 2048) throw new Error('p4/encode: a call target near address 0 (ld would use jalr from x0)');
        let foff = sym - (sec.addr + it.off);
        if (!validJ(foff)) continue;
        foff += foff < 0 ? -maxAlign : maxAlign;
        if (!validJ(foff)) continue;
        it.relaxed = true;
        it.n = rvc && C.cjOk(foff) && (it.rd === 0 || it.rd === 1) ? 2 : 4;
        hit = true;
      }
      if (hit) {
        place(sec);
        again = true;
      }
      sec.addr = (dot + 3) & ~3;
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

function layoutOf(mods: { m: ModInfo; mfs: MFunc[] }[], { base = 0, syms = {}, rvc = true, maxAlign = 4, relaxCalls = true }: EncodeOptions & { relaxCalls?: boolean } = {}) {
  if (base % 4) throw new Error('p4/encode: base must be 4-byte aligned');
  const { secs, tables } = sectionsOf(mods, rvc);
  for (const sec of secs) gasLayout(sec, rvc);
  const host = (name: string) => {
    const a = syms[HOST[name]];
    if (a === undefined) throw new Error(`p4/encode: no address for ${HOST[name]}`);
    return a >>> 0;
  };
  const fnSec = new Map(secs.map((s) => [s.fn, s]));
  const target = (it: Item, sec: Section) => {
    const name = it.mi.sym!.fn!; // a CALL item calls a function of the module (sectionsOf checked)
    if (sec.funcs.get(name)!.host) return host(name);
    const t = fnSec.get(name);
    if (!t) throw new Error(`p4/encode: no function ${name}`);
    return t.addr + t.lead;
  };
  ldLayout(secs, base, rvc, rvc, relaxCalls ? target : () => 0x80000000, maxAlign);
  let dot = secs.length ? secs[secs.length - 1].addr + secs[secs.length - 1].size : base;
  dot = (dot + 3) & ~3; // `. = ALIGN(4)`, then the jump tables
  const tableAt = new Map<number, number>();
  for (const t of tables) {
    tableAt.set(t.id, dot);
    dot += 4 * t.labels.length;
  }
  return { secs, tables, tableAt, end: dot, base, host, fnSec, target };
}


function encodeModules(mods: { m: ModInfo; mfs: MFunc[] }[], { base, syms = {}, rvc = true, maxAlign = 4 }: EncodeOptions = {}): Encoded {
  if (typeof base !== 'number') throw new Error('p4/encode: base is required');
  const L = layoutOf(mods, { base, syms, rvc, maxAlign });
  const { secs, tables, tableAt, end } = L;
  if (base < LOW || end > HIGH) throw new Error('p4/encode: code near address 0 or 4 GiB: ld relaxes lui there, not modelled');
  const size = end - base;
  const bytes = new Uint8Array(size);
  const dv = new DataView(bytes.buffer);
  const put = (at: number, n: number, w: number) => (n === 2 ? dv.setUint16(at - base, w, true) : dv.setUint32(at - base, w >>> 0, true));
  const label = (sec: Section, i: number) => sec.addr + (i < sec.items.length ? sec.items[i].off : sec.code);
  // (name is a function of the module: sectionsOf checked every call; la names one, which the toolkit module defines)
  const fnAddr = (sec: Section, name: string) => {
    if (sec.funcs.get(name)!.host) {
      const a = L.host(name);
      if (a < LOW || a > HIGH) throw new Error('p4/encode: a runtime address near 0 or 4 GiB, not modelled');
      return a;
    }
    const t = L.fnSec.get(name);
    if (!t) throw new Error(`p4/encode: no function ${name}`);
    return t.addr;
  };
  const table = (id: number) => {
    const a = tableAt.get(id);
    if (a === undefined) throw new Error(`p4/encode: no jump table ${id}`);
    return a;
  };
  const stats = { insts: 0, c16: 0, calls: { far: 0, jal: 0, cjal: 0 } };
  const relocs: Reloc[] = [];
  let baseFree = true;
  // slack (rvc only, information, not used): bytes a minimal choice would save at these final addresses, where the
  // tools are conservative or literal: ret/jalr — `jalr zero|ra, 0(rX)` as printed stays 32-bit, c.jr/c.jalr would do;
  // br — gas sized the branch or jump on its own addresses (nops and pads included), a shorter form reaches now;
  // call — ld kept auipc+jalr or jal for its alignment margin, jal or c.jal reaches now. An upper bound for one
  // shrink: shrinking also moves other code.
  const slack = { ret: 0, br: 0, call: 0 };
  const fitsB = (k: number) => (k & 1) === 0 && k >= -4096 && k <= 4094;
  const emit = (at: number, n: number, w: number) => {
    put(at, n, w);
    stats.insts++;
    if (n === 2) stats.c16++;
  };
  const W = (mi: ISA.Insn) => ISA.encode(mi);
  for (const sec of secs)
    for (const it of sec.items) {
      const pc = sec.addr + it.off;
      const mi = it.mi as ISA.Fields & MInst; // the op says which fields are there (isa.ts Fields)
      const sym = mi.sym!; // read only by CALL and ABS items, which have one
      switch (it.k) {
        case FIX: {
          if (rvc && (mi.op === 'jalr' || mi.op === 'callr') && !(mi.imm | 0) && mi.rs1 !== 0 && (mi.op === 'callr' || mi.rd <= 1))
            slack.ret += 2;
          let a = pc;
          for (const [n, w] of it.enc!) {
            emit(a, n, w);
            a += n;
          }
          break;
        }
        case BR: {
          const off = label(sec, it.t!) - pc;
          if (rvc) slack.br += it.n - (it.jump ? (C.cjOk(off) ? 2 : 4) : it.rvc && C.cbOk(off) ? 2 : fitsB(off) ? 4 : it.rvc ? 6 : 8);
          if (it.jump) {
            if (it.n === 2) emit(pc, 2, C.cj(off));
            else emit(pc, 4, W({ op: 'jal', rd: 0, imm: off }));
          } else if (it.rvc) {
            const eq = mi.cc === 'beq';
            if (it.n === 2) emit(pc, 2, eq ? C.cbeqz(mi.rs1, off) : C.cbnez(mi.rs1, off));
            else if (it.n === 4) emit(pc, 4, W({ op: mi.cc!, rs1: mi.rs1, rs2: 0, imm: off }));
            else {
              emit(pc, 2, eq ? C.cbnez(mi.rs1, 6) : C.cbeqz(mi.rs1, 6));
              emit(pc + 2, 4, W({ op: 'jal', rd: 0, imm: off - 2 }));
            }
          } else if (it.n === 4) emit(pc, 4, W({ op: mi.cc!, rs1: mi.rs1, rs2: mi.rs2, imm: off }));
          else {
            emit(pc, 4, W({ op: ISA.INVERT[mi.cc!], rs1: mi.rs1, rs2: mi.rs2, imm: 8 }));
            emit(pc + 4, 4, W({ op: 'jal', rd: 0, imm: off - 4 }));
          }
          break;
        }
        case CALL: {
          const rd = it.rd!; // set for every CALL item
          const off = (fnAddr(sec, sym.fn!) - pc) | 0;
          if (sec.funcs.get(sym.fn!)!.host) {
            if (it.n === 8) relocs.push({ at: pc - base, kind: 'call', sym: HOST[sym.fn!] });
            else baseFree = false;
          }
          if (rvc) slack.call += it.n - (!validJ(off) ? 8 : C.cjOk(off) && rd <= 1 ? 2 : 4);
          if (it.n === 8) {
            const { hi, lo } = ISA.split(off);
            emit(pc, 4, W({ op: 'auipc', rd: 6 - 5 * rd, imm: hi })); // ra for a call, t1 for a tail
            emit(pc + 4, 4, W({ op: 'jalr', rd: rd, rs1: 6 - 5 * rd, imm: lo }));
            stats.calls.far++;
          } else if (it.n === 4) {
            emit(pc, 4, W({ op: 'jal', rd: it.rd, imm: off }));
            stats.calls.jal++;
          } else {
            emit(pc, 2, rd ? C.cjal(off) : C.cj(off));
            stats.calls.cjal++;
          }
          break;
        }
        case ABS:
          if (mi.op === 'la') {
            if (sec.funcs.get(sym.fn!)!.host) throw new Error('p4/encode: the address of a runtime function (la) is not relocatable');
            relocs.push({ at: pc - base, kind: 'hi20', value: fnAddr(sec, sym.fn!) - base }, { at: pc + 4 - base, kind: 'lo12', value: fnAddr(sec, sym.fn!) - base });
            const { hi, lo } = ISA.split(fnAddr(sec, sym.fn!) | 0);
            emit(pc, 4, W({ op: 'lui', rd: mi.rd, imm: hi }));
            emit(pc + 4, 4, W({ op: 'addi', rd: mi.rd, rs1: mi.rd, imm: lo }));
          } else if (mi.op === 'lahi') {
            relocs.push({ at: pc - base, kind: 'hi20', value: table(sym.table!) - base });
            emit(pc, 4, W({ op: 'lui', rd: mi.rd, imm: ISA.split(table(sym.table!) | 0).hi }));
          } else {
            // %lo(table + imm), as the assembler resolves the printed operand
            relocs.push({ at: pc - base, kind: 'lo12', value: table(sym.table!) + (mi.imm | 0) - base });
            emit(pc, 4, W({ ...mi, imm: ISA.split((table(sym.table!) + (mi.imm | 0)) | 0).lo }));
          }
          break;
      }
    }
  for (const t of tables)
    t.labels.forEach((i, k) => {
      relocs.push({ at: tableAt.get(t.id)! + 4 * k - base, kind: 'abs32', value: label(t.sec, i) - base });
      put(tableAt.get(t.id)! + 4 * k, 4, label(t.sec, i));
    });
  const funcs = new Map(secs.map((s) => [s.fn, s.addr]));
  // text: the functions' code; tableBytes: the jump tables; the rest of size is alignment padding
  const text = secs.reduce((a, s) => a + s.code, 0);
  const tableBytes = tables.reduce((a, t) => a + 4 * t.labels.length, 0);
  const gas = { rounds: secs.reduce((a, s) => a + s.rounds, 0), sweeps: secs.reduce((a, s) => a + s.sweeps, 0) };
  relocs.sort((a, b) => a.at - b.at);
  return { bytes, funcs, size, tables: tables.length, insts: stats.insts, c16: stats.c16, calls: stats.calls, text, tableBytes, gas, slack, relocs, baseFree };
}




// ------------------------------------------------------------------ the compiler's modules
// The model above reads sections of sized items, not an IR. The compiler's modules (a toolkit HIR module for the
// functions' names and which are the host's; its MIR functions, compiler/rv32/backend.ts, for the code) reach it as
// read-only views in the shape it reads (mclean.js view). From the lab's hir/tk/encode.js.
//
//   encode(tm, fns, opts) -> as encodeModule above;  encodeAll([{ tm, fns }, ...], opts)
//   fns in tm's function order
/** what encode reads of a toolkit HIR module: its functions' names and host flags, and its globals */
interface HirModuleInfo {
  fns: readonly { name: string; meta: { host?: unknown } }[];
  meta: { globals?: unknown[] };
}
/** what encode reads of a MIR function: what mclean.ts view reads */
type MirFn = Parameters<typeof view>[0] & { name: string };
function shape(tm: HirModuleInfo, fns: MirFn[]): { m: ModInfo; mfs: MFunc[] } {
  if (fns.length !== tm.fns.length) throw new Error('encode: one machine function per module function');
  fns.forEach((fn, i) => {
    if (fn.name !== tm.fns[i].name) throw new Error(`encode: machine function ${fn.name} where ${tm.fns[i].name} is`);
  });
  return {
    m: { globals: tm.meta.globals ?? [], funcs: tm.fns.map((f) => ({ name: f.name, host: f.meta.host })) },
    mfs: fns.map(view) as MFunc[],
  };
}
const encodeAll = (mods: { tm: HirModuleInfo; fns: MirFn[] }[], opts?: EncodeOptions) => encodeModules(mods.map(({ tm, fns }) => shape(tm, fns)), opts);
const encode = (tm: HirModuleInfo, fns: MirFn[], opts?: EncodeOptions) => encodeAll([{ tm, fns }], opts);
export { encode, encodeAll, HOST };
