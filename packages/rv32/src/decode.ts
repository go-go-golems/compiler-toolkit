// decode.ts — the decoder and disassembler: 32-bit instructions from isa.ts's table, compressed ones (RV32C with
// RV32FC) expanded to the 32-bit instruction they stand for, which is what the emulator executes. The text follows
// `objdump -d -M no-aliases` (binutils riscv-dis.c): ABI register names, `,` without spaces, decimal immediates except
// shift amounts and lui/auipc values (hex), branch and jump targets as absolute hex addresses.
//
//   decode32(word) -> Decoded | null          expandC(half) -> 32-bit word, or 0 for an illegal/unsupported one
//   decodeC(half) -> { name, word } | null    decodeAt(bytes, off) -> Decoded | null (2 or 4 bytes)
//   disasm(bytes, base, { from, to }) -> lines "addr:  hex  text"
import { OPS, XNAMES, FNAMES, RM_NAMES, CSR, encode32, type OpInfo, type Fmt } from './isa.ts';
import { PIE_OPCODES, decodePie, formatPie } from './pie.ts';

export interface Decoded {
  /** base mnemonic (the expansion's, for a compressed instruction) */
  op: string;
  /** objdump's mnemonic: `c.addi` for a compressed instruction, else `op` */
  name: string;
  size: 2 | 4;
  /** the 32-bit instruction (the expansion, for a compressed one) */
  word: number;
  rd: number;
  rs1: number;
  rs2: number;
  rs3: number;
  imm: number;
  rm: number;
  csr: number;
  fmt: Fmt;
  /** a PIE instruction's operands (fmt 'PIE'), in the assembler's order */
  args?: number[];
}

// ------------------------------------------------------------------ 32-bit
const byOpcode = new Map<number, OpInfo[]>();
for (const o of Object.values(OPS)) {
  const k = o.match & 0x7f;
  if (!byOpcode.has(k)) byOpcode.set(k, []);
  byOpcode.get(k)!.push(o);
}
// the narrower masks first (fsqrt.s before nothing else matches; fence.i before fence)
for (const list of byOpcode.values()) list.sort((a, b) => popcount(b.mask) - popcount(a.mask));
function popcount(x: number): number {
  let n = 0;
  for (x >>>= 0; x; x &= x - 1) n++;
  return n;
}

export const branchOffset = (w: number): number => ((w >> 31) << 12) | (((w >>> 7) & 1) << 11) | (((w >>> 25) & 63) << 5) | (((w >>> 8) & 15) << 1);
export const jalOffset = (w: number): number => ((w >> 31) << 20) | (w & 0xff000) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1);

/** The base instruction `w` encodes, or null. */
export function decode32(w: number): Decoded | null {
  w >>>= 0;
  if ((w & 3) !== 3) return null;
  if (PIE_OPCODES.has(w & 0x7f)) {
    const p = decodePie(w);
    return p && { op: p.name, name: p.name, size: 4, word: w, rd: 0, rs1: 0, rs2: 0, rs3: 0, imm: 0, rm: 0, csr: 0, fmt: 'PIE', args: p.args };
  }
  const list = byOpcode.get(w & 0x7f);
  if (!list) return null;
  const o = list.find((c) => ((w & c.mask) >>> 0) === c.match);
  if (!o) return null;
  const d: Decoded = { op: o.name, name: o.name, size: 4, word: w, rd: (w >>> 7) & 31, rs1: (w >>> 15) & 31, rs2: (w >>> 20) & 31, rs3: w >>> 27, imm: 0, rm: (w >>> 12) & 7, csr: 0, fmt: o.fmt };
  switch (o.fmt) {
    case 'I': case 'L': case 'JALR': case 'FL': d.imm = w >> 20; break;
    case 'SH': d.imm = (w >>> 20) & 31; break;
    case 'S': case 'FS': d.imm = ((w >> 25) << 5) | ((w >>> 7) & 31); break;
    case 'B': d.imm = branchOffset(w); break;
    case 'U': d.imm = w >>> 12; break;
    case 'J': d.imm = jalOffset(w); break;
    case 'FENCE': d.imm = (w >>> 20) & 0xff; break;
    case 'CSR': d.csr = w >>> 20; break;
    case 'CSRI': d.csr = w >>> 20; d.imm = d.rs1; break;
  }
  return d;
}

// ------------------------------------------------------------------ compressed
const bit = (h: number, n: number) => (h >> n) & 1;
const bits = (h: number, lo: number, n: number) => (h >> lo) & ((1 << n) - 1);
const sext = (v: number, n: number) => (v << (32 - n)) >> (32 - n);
const r3 = (h: number, lo: number) => 8 + bits(h, lo, 3);

/** The compressed instruction `h` (16 bits): objdump's name and the 32-bit word it expands to; null if illegal. */
export function decodeC(h: number): { name: string; word: number } | null {
  h &= 0xffff;
  const q = h & 3, f3 = h >> 13;
  const rd = bits(h, 7, 5), rs2 = bits(h, 2, 5);
  const ciImm = sext((bit(h, 12) << 5) | bits(h, 2, 5), 6);
  const clsOff = (bits(h, 10, 3) << 3) | (bit(h, 6) << 2) | (bit(h, 5) << 6);
  const R = (name: string, op: string, f: object) => ({ name, word: encode32(op, f) });
  if (q === 0) {
    if (h === 0) return { name: 'c.unimp', word: 0 };
    switch (f3) {
      case 0: {
        const k = (bits(h, 11, 2) << 4) | (bits(h, 7, 4) << 6) | (bit(h, 6) << 2) | (bit(h, 5) << 3);
        return k ? R('c.addi4spn', 'addi', { rd: r3(h, 2), rs1: 2, imm: k }) : null;
      }
      case 2: return R('c.lw', 'lw', { rd: r3(h, 2), rs1: r3(h, 7), imm: clsOff });
      case 3: return R('c.flw', 'flw', { rd: r3(h, 2), rs1: r3(h, 7), imm: clsOff });
      case 6: return R('c.sw', 'sw', { rs2: r3(h, 2), rs1: r3(h, 7), imm: clsOff });
      case 7: return R('c.fsw', 'fsw', { rs2: r3(h, 2), rs1: r3(h, 7), imm: clsOff });
    }
    return null; // c.fld, c.fsd (no D), reserved, Zcb
  }
  if (q === 1) {
    switch (f3) {
      case 0: return R('c.addi', 'addi', { rd, rs1: rd, imm: ciImm }); // c.nop is c.addi zero, 0 (objdump: an alias)
      case 1: return R('c.jal', 'jal', { rd: 1, imm: cjOffset(h) });
      case 2: return R('c.li', 'addi', { rd, rs1: 0, imm: ciImm });
      case 3:
        if (rd === 2) {
          const k = sext((bit(h, 12) << 9) | (bit(h, 6) << 4) | (bit(h, 5) << 6) | (bits(h, 3, 2) << 7) | (bit(h, 2) << 5), 10);
          return k ? R('c.addi16sp', 'addi', { rd: 2, rs1: 2, imm: k }) : null;
        }
        return ciImm ? R('c.lui', 'lui', { rd, imm: ciImm & 0xfffff }) : null;
      case 4: {
        const r = r3(h, 7), sh = (bit(h, 12) << 5) | bits(h, 2, 5);
        switch (bits(h, 10, 2)) {
          case 0: return sh < 32 ? R('c.srli', 'srli', { rd: r, rs1: r, imm: sh }) : null;
          case 1: return sh < 32 ? R('c.srai', 'srai', { rd: r, rs1: r, imm: sh }) : null;
          case 2: return R('c.andi', 'andi', { rd: r, rs1: r, imm: ciImm });
        }
        if (bit(h, 12)) return null; // RV64 c.subw/c.addw, Zcb
        const op = ['sub', 'xor', 'or', 'and'][bits(h, 5, 2)]!;
        return R('c.' + op, op, { rd: r, rs1: r, rs2: r3(h, 2) });
      }
      case 5: return R('c.j', 'jal', { rd: 0, imm: cjOffset(h) });
      case 6: case 7: {
        const k = sext((bit(h, 12) << 8) | (bits(h, 10, 2) << 3) | (bits(h, 5, 2) << 6) | (bits(h, 3, 2) << 1) | (bit(h, 2) << 5), 9);
        return R(f3 === 6 ? 'c.beqz' : 'c.bnez', f3 === 6 ? 'beq' : 'bne', { rs1: r3(h, 7), rs2: 0, imm: k });
      }
    }
  }
  if (q === 2) {
    switch (f3) {
      case 0: {
        const sh = (bit(h, 12) << 5) | rs2;
        return sh < 32 ? R('c.slli', 'slli', { rd, rs1: rd, imm: sh }) : null;
      }
      case 2: case 3: {
        const k = (bit(h, 12) << 5) | (bits(h, 4, 3) << 2) | (bits(h, 2, 2) << 6);
        if (f3 === 2) return rd ? R('c.lwsp', 'lw', { rd, rs1: 2, imm: k }) : null;
        return R('c.flwsp', 'flw', { rd, rs1: 2, imm: k });
      }
      case 4:
        if (!bit(h, 12)) {
          if (rs2 === 0) return rd ? R('c.jr', 'jalr', { rd: 0, rs1: rd, imm: 0 }) : null;
          return R('c.mv', 'add', { rd, rs1: 0, rs2 });
        }
        if (rs2 === 0) return rd ? R('c.jalr', 'jalr', { rd: 1, rs1: rd, imm: 0 }) : { name: 'c.ebreak', word: 0x00100073 };
        return R('c.add', 'add', { rd, rs1: rd, rs2 });
      case 6: case 7: {
        const k = (bits(h, 9, 4) << 2) | (bits(h, 7, 2) << 6);
        return R(f3 === 6 ? 'c.swsp' : 'c.fswsp', f3 === 6 ? 'sw' : 'fsw', { rs2, rs1: 2, imm: k });
      }
    }
  }
  return null;
}
function cjOffset(h: number): number {
  return sext((bit(h, 12) << 11) | (bit(h, 11) << 4) | (bits(h, 9, 2) << 8) | (bit(h, 8) << 10) | (bit(h, 7) << 6) | (bit(h, 6) << 7) | (bits(h, 3, 3) << 1) | (bit(h, 2) << 5), 12);
}

/** The 32-bit instruction a compressed one expands to; 0 if it is illegal or not RV32FC (c.unimp expands to 0). */
export function expandC(h: number): number {
  return decodeC(h)?.word ?? 0;
}

/** The instruction at `off` in `bytes`: 2 or 4 bytes. */
export function decodeAt(bytes: Uint8Array, off: number): Decoded | null {
  if (off + 2 > bytes.length) return null;
  const lo = bytes[off]! | (bytes[off + 1]! << 8);
  if ((lo & 3) !== 3) {
    const c = decodeC(lo);
    if (!c || c.word === 0) return c ? { ...blank(), op: 'unimp', name: c.name, size: 2 } : null;
    const d = decode32(c.word);
    return d && { ...d, name: c.name, size: 2 };
  }
  if (off + 4 > bytes.length) return null;
  return decode32((lo | (bytes[off + 2]! << 16) | (bytes[off + 3]! << 24)) >>> 0);
}
const blank = (): Decoded => ({ op: '', name: '', size: 4, word: 0, rd: 0, rs1: 0, rs2: 0, rs3: 0, imm: 0, rm: 0, csr: 0, fmt: 'SYS' });

// ------------------------------------------------------------------ text
const CSR_NAMES = new Map<number, string>(Object.entries(CSR).map(([n, v]) => [v, n]));
const x = (r: number) => XNAMES[r]!;
const f = (r: number) => FNAMES[r]!;
const hex = (n: number) => '0x' + (n >>> 0).toString(16);
const fence = (b: number) => [...'iorw'].filter((_, i) => b & (8 >> i)).join('') || '0';

/** objdump's text for a decoded instruction at `pc` (`-M no-aliases`). */
export function format(d: Decoded, pc: number): string {
  const n = d.name;
  if (d.size === 2) return n + formatC(d, pc);
  if (d.fmt === 'PIE') return `${n}\t${formatPie(d.op, d.args!)}`;
  const o = OPS[d.op]!;
  if (d.word === 0xc0001073) return 'unimp'; // csrrw zero, cycle, zero: riscv-opc.c's unimp, not an alias
  const rm = RM_NAMES[d.rm] || hex(d.rm);
  const args: string[] = [];
  switch (o.fmt) {
    case 'R': args.push(x(d.rd), x(d.rs1), x(d.rs2)); break;
    case 'I': args.push(x(d.rd), x(d.rs1), String(d.imm)); break;
    case 'SH': args.push(x(d.rd), x(d.rs1), hex(d.imm)); break;
    case 'L': case 'JALR': args.push(x(d.rd), `${d.imm}(${x(d.rs1)})`); break;
    case 'S': args.push(x(d.rs2), `${d.imm}(${x(d.rs1)})`); break;
    case 'FL': args.push(f(d.rd), `${d.imm}(${x(d.rs1)})`); break;
    case 'FS': args.push(f(d.rs2), `${d.imm}(${x(d.rs1)})`); break;
    case 'B': args.push(x(d.rs1), x(d.rs2), hex(pc + d.imm)); break;
    case 'U': args.push(x(d.rd), hex(d.imm)); break;
    case 'J': args.push(x(d.rd), hex(pc + d.imm)); break;
    case 'SYS': break;
    case 'FENCE': args.push(fence(d.imm >> 4), fence(d.imm & 15)); break;
    case 'CSR': args.push(x(d.rd), CSR_NAMES.get(d.csr) ?? hex(d.csr), x(d.rs1)); break;
    case 'CSRI': args.push(x(d.rd), CSR_NAMES.get(d.csr) ?? hex(d.csr), String(d.imm)); break;
    case 'FR': args.push(f(d.rd), f(d.rs1), f(d.rs2)); break;
    case 'FRM': args.push(f(d.rd), f(d.rs1), f(d.rs2)); if (d.rm !== 7) args.push(rm); break;
    case 'FR1M': args.push(f(d.rd), f(d.rs1)); if (d.rm !== 7) args.push(rm); break;
    case 'FR4': args.push(f(d.rd), f(d.rs1), f(d.rs2), f(d.rs3)); if (d.rm !== 7) args.push(rm); break;
    case 'FCMP': args.push(x(d.rd), f(d.rs1), f(d.rs2)); break;
    case 'FX': args.push(x(d.rd), f(d.rs1)); break;
    case 'FXM': args.push(x(d.rd), f(d.rs1)); if (d.rm !== 7) args.push(rm); break;
    case 'XF': args.push(f(d.rd), x(d.rs1)); break;
    case 'XFM': args.push(f(d.rd), x(d.rs1)); if (d.rm !== 7) args.push(rm); break;
  }
  return args.length ? `${n}\t${args.join(',')}` : n;
}
function formatC(d: Decoded, pc: number): string {
  switch (d.name) {
    case 'c.unimp': case 'c.ebreak': return '';
    case 'c.addi4spn': return `\t${x(d.rd)},sp,${d.imm}`;
    case 'c.lw': case 'c.lwsp': return `\t${x(d.rd)},${d.imm}(${x(d.rs1)})`;
    case 'c.flw': case 'c.flwsp': return `\t${f(d.rd)},${d.imm}(${x(d.rs1)})`;
    case 'c.sw': case 'c.swsp': return `\t${x(d.rs2)},${d.imm}(${x(d.rs1)})`;
    case 'c.fsw': case 'c.fswsp': return `\t${f(d.rs2)},${d.imm}(${x(d.rs1)})`;
    case 'c.addi': case 'c.andi': return `\t${x(d.rd)},${d.imm}`;
    case 'c.li': return `\t${x(d.rd)},${d.imm}`;
    case 'c.addi16sp': return `\tsp,${d.imm}`;
    case 'c.lui': return `\t${x(d.rd)},${hex(d.imm)}`;
    case 'c.slli': case 'c.srli': case 'c.srai': return `\t${x(d.rd)},${hex(d.imm)}`;
    case 'c.sub': case 'c.xor': case 'c.or': case 'c.and': case 'c.add': return `\t${x(d.rd)},${x(d.rs2)}`;
    case 'c.mv': return `\t${x(d.rd)},${x(d.rs2)}`;
    case 'c.jr': case 'c.jalr': return `\t${x(d.rs1)}`;
    case 'c.j': case 'c.jal': return `\t${hex(pc + d.imm)}`;
    case 'c.beqz': case 'c.bnez': return `\t${x(d.rs1)},${hex(pc + d.imm)}`;
  }
  return '';
}

/** Disassemble `bytes` (loaded at `base`) from offset `from` to `to`: "addr:\thex\ttext" lines. */
export function disasm(bytes: Uint8Array, base: number, { from = 0, to = bytes.length }: { from?: number; to?: number } = {}): string[] {
  const out: string[] = [];
  for (let off = from; off < to; ) {
    const d = decodeAt(bytes, off);
    const pc = (base + off) >>> 0;
    if (!d) {
      const n = off + 4 <= to && (bytes[off]! & 3) === 3 ? 4 : 2;
      let w = 0;
      for (let i = n - 1; i >= 0; i--) w = w * 256 + (bytes[off + i] ?? 0);
      out.push(`${pc.toString(16)}:\t${w.toString(16).padStart(2 * n, '0')}\t.insn\t${n}, ${hex(w)}`);
      off += n;
      continue;
    }
    const w = d.size === 2 ? bytes[off]! | (bytes[off + 1]! << 8) : d.word;
    out.push(`${pc.toString(16)}:\t${(w >>> 0).toString(16).padStart(2 * d.size, '0')}\t${format(d, pc)}`);
    off += d.size;
  }
  return out;
}
