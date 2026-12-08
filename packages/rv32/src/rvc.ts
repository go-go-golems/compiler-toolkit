// rvc.ts — compressed instructions (RV32C with RV32FC), and the choice GNU as makes between a compressed and a full
// encoding for one line of source. Ported from gb-riscv32 compiler/rv32/rvc.js (GBRV-006 phase 1), extended with
// c.flw/c.fsw/c.flwsp/c.fswsp, c.jalr, c.unimp, F, the CSR instructions and the other pseudo instructions.
//
// GNU as (binutils 2.43, opcodes/riscv-opc.c; gas/config/tc-riscv.c riscv_ip) tries the opcode-table entries of a
// mnemonic in order, compressed ones first, and takes the first whose operands parse and whose match function accepts
// the encoding. The choice therefore follows the written line, not only the instruction:
//   - `jalr zero, 0(ra)` and `jalr ra, 0(rX)` stay 32-bit; `ret`, `jr rX` and `jalr rX` are c.jr / c.jalr;
//   - `addi sp, sp, -16` is c.addi (its entry precedes c.addi16sp); `addi rd, rs, 0` is c.mv when rd, rs != zero;
//   - `li` beyond 12 bits is gas's load_const, which assembles `lui` and `addi` as text, each compressed if it can be;
//   - no Zcb (-march=rv32imafc_zicsr_zifencei): lbu, lhu, sb, sh, mul, not, zext.b have no compressed form.
// Branches, jumps and calls depend on addresses: asm.ts decides those, with cj/cjal/cbeqz/cbnez below.
import { OPS, BRANCHES, fits12, split, encode32, type Fields, type Inst } from './isa.ts';
import { isPie, encodePie } from './pie.ts';

export const isC = (r: number): boolean => r >= 8 && r <= 15;
const b = (x: number, n: number) => (x >> n) & 1;
const f = (x: number, lo: number, n: number) => (x >> lo) & ((1 << n) - 1);
const s6 = (k: number) => k >= -32 && k <= 31;

// ------------------------------------------------------------------ RV32C encodings (operands already checked)
export const E = {
  addi4spn: (rd: number, k: number) => (f(k, 4, 2) << 11) | (f(k, 6, 4) << 7) | (b(k, 2) << 6) | (b(k, 3) << 5) | ((rd - 8) << 2),
  lw: (rd: number, rs1: number, k: number) => (2 << 13) | (f(k, 3, 3) << 10) | ((rs1 - 8) << 7) | (b(k, 2) << 6) | (b(k, 6) << 5) | ((rd - 8) << 2),
  flw: (rd: number, rs1: number, k: number) => (3 << 13) | (f(k, 3, 3) << 10) | ((rs1 - 8) << 7) | (b(k, 2) << 6) | (b(k, 6) << 5) | ((rd - 8) << 2),
  sw: (rs2: number, rs1: number, k: number) => (6 << 13) | (f(k, 3, 3) << 10) | ((rs1 - 8) << 7) | (b(k, 2) << 6) | (b(k, 6) << 5) | ((rs2 - 8) << 2),
  fsw: (rs2: number, rs1: number, k: number) => (7 << 13) | (f(k, 3, 3) << 10) | ((rs1 - 8) << 7) | (b(k, 2) << 6) | (b(k, 6) << 5) | ((rs2 - 8) << 2),
  unimp: () => 0x0000,
  nop: () => 0x0001,
  addi: (rd: number, k: number) => (b(k, 5) << 12) | (rd << 7) | (f(k, 0, 5) << 2) | 1,
  li: (rd: number, k: number) => (2 << 13) | (b(k, 5) << 12) | (rd << 7) | (f(k, 0, 5) << 2) | 1,
  addi16sp: (k: number) => (3 << 13) | (b(k, 9) << 12) | (2 << 7) | (b(k, 4) << 6) | (b(k, 6) << 5) | (f(k, 7, 2) << 3) | (b(k, 5) << 2) | 1,
  lui: (rd: number, v: number) => (3 << 13) | (b(v, 5) << 12) | (rd << 7) | (f(v, 0, 5) << 2) | 1,
  srli: (rd: number, sh: number) => (4 << 13) | (b(sh, 5) << 12) | ((rd - 8) << 7) | (f(sh, 0, 5) << 2) | 1,
  srai: (rd: number, sh: number) => (4 << 13) | (b(sh, 5) << 12) | (1 << 10) | ((rd - 8) << 7) | (f(sh, 0, 5) << 2) | 1,
  andi: (rd: number, k: number) => (4 << 13) | (b(k, 5) << 12) | (2 << 10) | ((rd - 8) << 7) | (f(k, 0, 5) << 2) | 1,
  // sub 0, xor 1, or 2, and 3
  ca: (op2: number, rd: number, rs2: number) => (0x23 << 10) | ((rd - 8) << 7) | (op2 << 5) | ((rs2 - 8) << 2) | 1,
  slli: (rd: number, sh: number) => (b(sh, 5) << 12) | (rd << 7) | (f(sh, 0, 5) << 2) | 2,
  lwsp: (rd: number, k: number) => (2 << 13) | (b(k, 5) << 12) | (rd << 7) | (f(k, 2, 3) << 4) | (f(k, 6, 2) << 2) | 2,
  flwsp: (rd: number, k: number) => (3 << 13) | (b(k, 5) << 12) | (rd << 7) | (f(k, 2, 3) << 4) | (f(k, 6, 2) << 2) | 2,
  jr: (rs1: number) => (8 << 12) | (rs1 << 7) | 2,
  mv: (rd: number, rs2: number) => (8 << 12) | (rd << 7) | (rs2 << 2) | 2,
  ebreak: () => 0x9002,
  jalr: (rs1: number) => (9 << 12) | (rs1 << 7) | 2,
  add: (rd: number, rs2: number) => (9 << 12) | (rd << 7) | (rs2 << 2) | 2,
  swsp: (rs2: number, k: number) => (6 << 13) | (f(k, 2, 4) << 9) | (f(k, 6, 2) << 7) | (rs2 << 2) | 2,
  fswsp: (rs2: number, k: number) => (7 << 13) | (f(k, 2, 4) << 9) | (f(k, 6, 2) << 7) | (rs2 << 2) | 2,
};
const CA: Record<string, number> = { sub: 0, xor: 1, or: 2, and: 3 };

// the reaches of the compressed jumps and branches (riscv.h VALID_CJTYPE_IMM, VALID_CBTYPE_IMM)
export const cjOk = (k: number): boolean => (k & 1) === 0 && k >= -2048 && k <= 2046;
export const cbOk = (k: number): boolean => (k & 1) === 0 && k >= -256 && k <= 254;
function cjImm(k: number): number {
  if (!cjOk(k)) throw new Error(`rvc: compressed jump to ${k} bytes away is out of range`);
  return (b(k, 11) << 12) | (b(k, 4) << 11) | (f(k, 8, 2) << 9) | (b(k, 10) << 8) | (b(k, 6) << 7) | (b(k, 7) << 6) | (f(k, 1, 3) << 3) | (b(k, 5) << 2);
}
function cbImm(k: number): number {
  if (!cbOk(k)) throw new Error(`rvc: compressed branch to ${k} bytes away is out of range`);
  return (b(k, 8) << 12) | (f(k, 3, 2) << 10) | (f(k, 6, 2) << 5) | (f(k, 1, 2) << 3) | (b(k, 5) << 2);
}
export const cj = (k: number): number => (5 << 13) | cjImm(k) | 1;
export const cjal = (k: number): number => (1 << 13) | cjImm(k) | 1;
export const cbeqz = (rs1: number, k: number): number => (6 << 13) | cbImm(k) | ((rs1 - 8) << 7) | 1;
export const cbnez = (rs1: number, k: number): number => (7 << 13) | cbImm(k) | ((rs1 - 8) << 7) | 1;

// ------------------------------------------------------------------ pseudo instructions to base instructions
export type Base = [op: string, fields: Fields];

const CSR_PSEUDO: Record<string, [string, number | null, 'rd' | 'rs1' | 'imm']> = {
  csrr: ['csrrs', null, 'rd'], csrw: ['csrrw', null, 'rs1'], csrs: ['csrrs', null, 'rs1'], csrc: ['csrrc', null, 'rs1'],
  csrwi: ['csrrwi', null, 'imm'], csrsi: ['csrrsi', null, 'imm'], csrci: ['csrrci', null, 'imm'],
  frcsr: ['csrrs', 3, 'rd'], fscsr: ['csrrw', 3, 'rs1'], frrm: ['csrrs', 2, 'rd'], fsrm: ['csrrw', 2, 'rs1'],
  frflags: ['csrrs', 1, 'rd'], fsflags: ['csrrw', 1, 'rs1'],
};

/** A branch as written, to its base instruction's (op, rs1, rs2). */
export function branchBase(m: Inst): { op: string; rs1: number; rs2: number } {
  const br = BRANCHES[m.op];
  if (!br) throw new Error(`rvc: ${m.op} is not a branch`);
  if (br.zero === 'rs1') return { op: br.base, rs1: 0, rs2: m.rs1! };
  if (br.zero === 'rs2') return { op: br.base, rs1: m.rs1!, rs2: 0 };
  if (br.swap) return { op: br.base, rs1: m.rs2!, rs2: m.rs1! };
  return { op: br.base, rs1: m.rs1!, rs2: m.rs2! };
}

/**
 * The base instructions of an address-independent line, uncompressed (what `as` gives with `.option norvc`).
 * `li` is load_const: `addi` for 12 bits, else `lui` and an `addi` when the low part is not zero.
 */
export function expand(m: Inst): Base[] {
  const { op } = m;
  switch (op) {
    case 'li': {
      const k = (m.imm ?? 0) | 0;
      if (fits12(k)) return [['addi', { rd: m.rd, rs1: 0, imm: k }]];
      // tc-riscv.c load_const: lui when the high part is not zero, then addi from the lui's register when the low
      // part is not zero or that register is x0 (so `li zero, 4096` is `lui zero, 1` and `addi zero, zero, 0`)
      const { hi, lo } = split(k);
      const out: Base[] = [];
      if (hi !== 0) out.push(['lui', { rd: m.rd, imm: hi }]);
      const hiReg = hi !== 0 ? m.rd! : 0;
      if (lo !== 0 || hiReg === 0) out.push(['addi', { rd: m.rd, rs1: hiReg, imm: lo }]);
      return out;
    }
    case 'mv': return [['addi', { rd: m.rd, rs1: m.rs1, imm: 0 }]];
    case 'not': return [['xori', { rd: m.rd, rs1: m.rs1, imm: -1 }]];
    case 'neg': return [['sub', { rd: m.rd, rs1: 0, rs2: m.rs1 }]];
    case 'seqz': return [['sltiu', { rd: m.rd, rs1: m.rs1, imm: 1 }]];
    case 'snez': return [['sltu', { rd: m.rd, rs1: 0, rs2: m.rs1 }]];
    case 'sltz': return [['slt', { rd: m.rd, rs1: m.rs1, rs2: 0 }]];
    case 'sgtz': return [['slt', { rd: m.rd, rs1: 0, rs2: m.rs1 }]];
    case 'nop': return [['addi', { rd: 0, rs1: 0, imm: 0 }]];
    case 'ret': return [['jalr', { rd: 0, rs1: 1, imm: 0 }]];
    case 'jr': return [['jalr', { rd: 0, rs1: m.rs1, imm: 0 }]];
    case 'jalr': return [['jalr', { rd: m.rd ?? 1, rs1: m.rs1, imm: m.rd === undefined ? 0 : m.imm ?? 0 }]];
    case 'unimp': return [['csrrw', { rd: 0, rs1: 0, csr: 0xc00 }]];
    case 'fmv.s': return [['fsgnj.s', { rd: m.rd, rs1: m.rs1, rs2: m.rs1 }]];
    case 'fneg.s': return [['fsgnjn.s', { rd: m.rd, rs1: m.rs1, rs2: m.rs1 }]];
    case 'fabs.s': return [['fsgnjx.s', { rd: m.rd, rs1: m.rs1, rs2: m.rs1 }]];
    case 'lui': return [['lui', { rd: m.rd, imm: (m.imm ?? 0) & 0xfffff }]];
    case 'slli': case 'srli': case 'srai': return [[op, { rd: m.rd, rs1: m.rs1, imm: (m.imm ?? 0) & 31 }]];
  }
  const c = CSR_PSEUDO[op];
  if (c) {
    const [base, csr, arg] = c;
    const fl: Fields = { rd: 0, rs1: 0, imm: 0, csr: csr ?? m.csr };
    if (arg === 'rd') fl.rd = m.rd;
    else if (arg === 'rs1') fl.rs1 = m.rs1;
    else fl.imm = m.imm;
    return [[base, fl]];
  }
  if (!OPS[op] || BRANCHES[op] || op === 'jal') throw new Error(`rvc: ${op} is not an address-independent instruction`);
  return [[op, { rd: m.rd, rs1: m.rs1, rs2: m.rs2, rs3: m.rs3, imm: m.imm, rm: m.rm, csr: m.csr }]];
}

// ------------------------------------------------------------------ GNU as's choice, entry by entry
export type Piece = [bytes: 2 | 4, word: number];
const W = (op: string, fl: Fields): Piece => [4, encode32(op, fl)];
const H = (h: number): Piece => [2, h];

// `lui rd, V` (V the 20-bit field): c.lui when rd is not zero or sp and V is a nonzero 6-bit signed value
const cluiOk = (rd: number, v: number) => rd !== 0 && rd !== 2 && ((v > 0 && v < 32) || (v >= 0xfffe0 && v <= 0xfffff));
const lui = (rd: number, v: number): Piece => (cluiOk(rd, v) ? H(E.lui(rd, v)) : W('lui', { rd, imm: v }));

// `addi rd, rs, k`: the table's entries in order
function addi(rd: number, rs: number, k: number): Piece {
  if (isC(rd) && rs === 2 && k > 0 && k < 1024 && (k & 3) === 0) return H(E.addi4spn(rd, k)); // Ct,Cc,CK
  if (rd !== 0 && rs === rd && k !== 0 && s6(k)) return H(E.addi(rd, k)); // d,CU,Cj
  if (rd === 0 && rs === 0 && k === 0) return H(E.nop()); // d,CU,z (match_c_nop)
  if (rd === 2 && rs === 2 && k !== 0 && (k & 15) === 0 && k >= -512 && k <= 496) return H(E.addi16sp(k)); // Cc,Cc,CL
  if (rs === 0 && rd !== 0 && s6(k)) return H(E.li(rd, k)); // d,Cz,Co
  if (k === 0 && rd !== 0 && rs !== 0) return H(E.mv(rd, rs)); // d,CV,z (match_c_add)
  return W('addi', { rd, rs1: rs, imm: k });
}

// `li rd, k`: c.lui (d,Cv), c.li (d,Co), addi (d,j), else load_const: lui and/or addi, each assembled as text
function li(rd: number, k: number): Piece[] {
  k |= 0;
  if ((k & 0xfff) === 0 && cluiOk(rd, k >>> 12)) return [H(E.lui(rd, k >>> 12))];
  if (rd !== 0 && s6(k)) return [H(E.li(rd, k))];
  if (fits12(k)) return [W('addi', { rd, rs1: 0, imm: k })];
  const { hi, lo } = split(k);
  const out: Piece[] = [];
  if (hi !== 0) out.push(lui(rd, hi));
  const hiReg = hi !== 0 ? rd : 0; // load_const: the addi is emitted when its base register is x0 (see expand)
  if (lo !== 0 || hiReg === 0) out.push(addi(rd, hiReg, lo));
  return out;
}

function rtype(op: string, rd: number, rs1: number, rs2: number): Piece {
  if (op === 'add') {
    if (rd !== 0 && rs1 === rd && rs2 !== 0) return H(E.add(rd, rs2)); // d,CU,CV
    if (rd !== 0 && rs2 === rd && rs1 !== 0) return H(E.add(rd, rs1)); // d,CV,CU
    if (rd !== 0 && rs1 === 0 && rs2 !== 0) return H(E.mv(rd, rs2)); // d,Cz,CV
  } else if (op === 'sub') {
    if (isC(rd) && rs1 === rd && isC(rs2)) return H(E.ca(CA.sub!, rd, rs2)); // Cs,Cw,Ct
  } else if (CA[op] !== undefined) {
    if (isC(rd) && rs1 === rd && isC(rs2)) return H(E.ca(CA[op], rd, rs2)); // Cs,Cw,Ct
    if (isC(rd) && rs2 === rd && isC(rs1)) return H(E.ca(CA[op], rd, rs1)); // Cs,Ct,Cw
  }
  return W(op, { rd, rs1, rs2 });
}

/**
 * The encoding of one address-independent line as `as` makes it: with `rvc`, compressed where the opcode table's
 * compressed entries accept it; without, `expand`'s base instructions. Each piece is [2 | 4, word].
 */
export function form(m: Inst, rvc = true): Piece[] {
  if (isPie(m.op)) return [[4, encodePie(m.op, m.args ?? [])]];
  if (!rvc) return expand(m).map(([op, fl]) => W(op, fl));
  const rd = m.rd ?? 0, rs1 = m.rs1 ?? 0, rs2 = m.rs2 ?? 0, k = (m.imm ?? 0) | 0;
  switch (m.op) {
    case 'li': return li(rd, k);
    case 'mv': return [rd !== 0 && rs1 !== 0 ? H(E.mv(rd, rs1)) : W('addi', { rd, rs1, imm: 0 })]; // d,CV (match_c_add)
    case 'lui': return [lui(rd, k & 0xfffff)];
    case 'nop': return [H(E.nop())];
    case 'ret': return [H(E.jr(1))];
    case 'jr': return [rs1 !== 0 ? H(E.jr(rs1)) : W('jalr', { rd: 0, rs1: 0, imm: 0 })]; // d (match_rd_nonzero)
    case 'jalr':
      if (m.rd === undefined && rs1 !== 0) return [H(E.jalr(rs1))]; // `jalr rs`: d (match_rd_nonzero)
      break;
    case 'ebreak': return [H(E.ebreak())];
    case 'unimp': return [H(E.unimp())];
    case 'add': case 'sub': case 'xor': case 'or': case 'and': return [rtype(m.op, rd, rs1, rs2)];
    case 'addi': return [addi(rd, rs1, k)];
    case 'andi':
      if (isC(rd) && rs1 === rd && s6(k)) return [H(E.andi(rd, k))]; // Cs,Cw,Co
      break;
    case 'slli': case 'srli': case 'srai': {
      const sh = k & 31;
      if (sh !== 0 && rs1 === rd) {
        if (m.op === 'slli' && rd !== 0) return [H(E.slli(rd, sh))]; // d,CU,C> (match_slli_as_c_slli)
        if (m.op === 'srli' && isC(rd)) return [H(E.srli(rd, sh))]; // Cs,Cw,C>
        if (m.op === 'srai' && isC(rd)) return [H(E.srai(rd, sh))];
      }
      break;
    }
    case 'lw':
      if ((k & 3) === 0 && k >= 0) {
        if (rd !== 0 && rs1 === 2 && k <= 252) return [H(E.lwsp(rd, k))]; // d,Cm(Cc)
        if (isC(rd) && isC(rs1) && k <= 124) return [H(E.lw(rd, rs1, k))]; // Ct,Ck(Cs)
      }
      break;
    case 'flw':
      if ((k & 3) === 0 && k >= 0) {
        if (rs1 === 2 && k <= 252) return [H(E.flwsp(rd, k))]; // D,Cm(Cc)
        if (isC(rd) && isC(rs1) && k <= 124) return [H(E.flw(rd, rs1, k))]; // CD,Ck(Cs)
      }
      break;
    case 'sw':
      if ((k & 3) === 0 && k >= 0) {
        if (rs1 === 2 && k <= 252) return [H(E.swsp(rs2, k))]; // CV,CM(Cc)
        if (isC(rs2) && isC(rs1) && k <= 124) return [H(E.sw(rs2, rs1, k))]; // Ct,Ck(Cs)
      }
      break;
    case 'fsw':
      if ((k & 3) === 0 && k >= 0) {
        if (rs1 === 2 && k <= 252) return [H(E.fswsp(rs2, k))]; // CT,CN(Cc)
        if (isC(rs2) && isC(rs1) && k <= 124) return [H(E.fsw(rs2, rs1, k))]; // CD,Ck(Cs)
      }
      break;
  }
  return expand(m).map(([op, fl]) => W(op, fl));
}
