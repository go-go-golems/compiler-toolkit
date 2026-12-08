// isa.ts — RV32IMFC + Zicsr as the ESP32-P4 runs it (`-march=rv32imafc_zicsr_zifencei`, ABI ilp32f; A is not
// modelled): register names, the base instructions with their encodings, and the GNU `as` pseudo instructions the
// encoder accepts. From gb-riscv32 compiler/rv32/isa.js (RV32IM), extended with F, the CSR instructions and the
// remaining pseudo instructions.
//
// An instruction record (`Inst`) is one line of `as` source: the mnemonic as written, pseudo instructions included,
// because GNU as picks the compressed encoding from the text (`ret` is c.jr, `jalr zero, 0(ra)` stays 32-bit).

export const XNAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
] as const;
export const FNAMES = [
  'ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7', 'fs0', 'fs1', 'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5',
  'fa6', 'fa7', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7', 'fs8', 'fs9', 'fs10', 'fs11', 'ft8', 'ft9', 'ft10', 'ft11',
] as const;
export type XName = (typeof XNAMES)[number];
export type FName = (typeof FNAMES)[number];

/** x register numbers by ABI name (`X.a0 === 10`). */
export const X = Object.fromEntries(XNAMES.map((n, i) => [n, i])) as Record<XName, number>;
/** f register numbers by ABI name (`F.fa0 === 10`). */
export const F = Object.fromEntries(FNAMES.map((n, i) => [n, i])) as Record<FName, number>;

/** ilp32f: the registers a callee preserves. */
export const CALLEE_SAVED_X = [2, 3, 4, 8, 9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
export const CALLEE_SAVED_F = [8, 9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
export const CALLER_SAVED_X = [1, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 28, 29, 30, 31];

/** Rounding modes (the rm field); 7 is "dynamic" (frm), what `as` encodes when the operand is omitted. */
export const RM = { rne: 0, rtz: 1, rdn: 2, rup: 3, rmm: 4, dyn: 7 } as const;
export const RM_NAMES = ['rne', 'rtz', 'rdn', 'rup', 'rmm', '', '', 'dyn'];

/** CSR numbers the runtime and the emulator know by name. */
export const CSR = {
  fflags: 0x001, frm: 0x002, fcsr: 0x003,
  cycle: 0xc00, time: 0xc01, instret: 0xc02, cycleh: 0xc80, timeh: 0xc81, instreth: 0xc82,
  mstatus: 0x300, mtvec: 0x305, mscratch: 0x340, mepc: 0x341, mcause: 0x342, mtval: 0x343,
  mcycle: 0xb00, minstret: 0xb02, mcycleh: 0xb80, minstreth: 0xb82,
} as const;

/**
 * One line of `as` source. Which fields an op uses is given by its `syntax` in `OPS`/`PSEUDO`.
 * - `target`: a label of the same function (branches and jumps);
 * - `sym` (+ `imm` as the addend): a function, a jump table or an external symbol, for `call`, `tail`, `lla`, and for
 *   `lui`/`addi`/loads/stores with `reloc: 'hi'` or `'lo'` (`%hi(sym+imm)`, `%lo(sym+imm)`).
 * - `jal` and `jalr` without `rd` are the one-operand forms (`jal label`, `jalr rs`), which `as` may compress.
 * - `fence`: `imm` = pred << 4 | succ (omitted: `fence` alone, iorw,iorw).
 */
export interface Inst {
  op: string;
  rd?: number;
  rs1?: number;
  rs2?: number;
  rs3?: number;
  imm?: number;
  rm?: number;
  csr?: number;
  target?: string;
  sym?: string;
  reloc?: 'hi' | 'lo';
  /** a PIE instruction's operands in the assembler's order (q and x registers by number, immediates as written) */
  args?: number[];
}

// Formats of the base instructions. The letters in `syntax` follow riscv-opc.c: d rd, s rs1, t rs2 (x registers);
// D rd, S rs1, T rs2, R rs3 (f registers); j a 12-bit immediate; o(s) / q(s) a load / store address; > a shift
// amount; u a 20-bit immediate; p a branch target; a a jump target; m a rounding mode; E a CSR; Z a 5-bit immediate.
export type Fmt =
  | 'R' | 'I' | 'SH' | 'L' | 'S' | 'B' | 'U' | 'J' | 'JALR' | 'SYS' | 'FENCE' | 'CSR' | 'CSRI'
  | 'FR' | 'FRM' | 'FR1M' | 'FR4' | 'FCMP' | 'FX' | 'FXM' | 'XF' | 'XFM' | 'FL' | 'FS'
  // a PIE instruction (pie.ts): its operands are in `args`
  | 'PIE';

export interface OpInfo {
  name: string;
  fmt: Fmt;
  match: number;
  mask: number;
  syntax: string;
}

const MASK: Record<Fmt, number> = {
  R: 0xfe00707f, I: 0x707f, SH: 0xfe00707f, L: 0x707f, S: 0x707f, B: 0x707f, U: 0x7f, J: 0x7f, JALR: 0x707f,
  SYS: 0xffffffff, FENCE: 0x707f, CSR: 0x707f, CSRI: 0x707f,
  FR: 0xfe00707f, FRM: 0xfe00007f, FR1M: 0xfff0007f, FR4: 0x0600007f, FCMP: 0xfe00707f, FX: 0xfff0707f,
  FXM: 0xfff0007f, XF: 0xfff0707f, XFM: 0xfff0007f, FL: 0x707f, FS: 0x707f, PIE: 0,
};
const SYNTAX: Record<Fmt, string> = {
  R: 'd,s,t', I: 'd,s,j', SH: 'd,s,>', L: 'd,o(s)', S: 't,q(s)', B: 's,t,p', U: 'd,u', J: 'd,a', JALR: 'd,o(s)',
  SYS: '', FENCE: 'P,Q', CSR: 'd,E,s', CSRI: 'd,E,Z',
  FR: 'D,S,T', FRM: 'D,S,T,m', FR1M: 'D,S,m', FR4: 'D,S,T,R,m', FCMP: 'd,S,T', FX: 'd,S', FXM: 'd,S,m', XF: 'D,s',
  XFM: 'D,s,m', FL: 'D,o(s)', FS: 'T,q(s)', PIE: '',
};

const BASE: [string, Fmt, number][] = [
  ['lui', 'U', 0x37], ['auipc', 'U', 0x17], ['jal', 'J', 0x6f], ['jalr', 'JALR', 0x67],
  ['beq', 'B', 0x63], ['bne', 'B', 0x1063], ['blt', 'B', 0x4063], ['bge', 'B', 0x5063], ['bltu', 'B', 0x6063],
  ['bgeu', 'B', 0x7063],
  ['lb', 'L', 0x03], ['lh', 'L', 0x1003], ['lw', 'L', 0x2003], ['lbu', 'L', 0x4003], ['lhu', 'L', 0x5003],
  ['sb', 'S', 0x23], ['sh', 'S', 0x1023], ['sw', 'S', 0x2023],
  ['addi', 'I', 0x13], ['slti', 'I', 0x2013], ['sltiu', 'I', 0x3013], ['xori', 'I', 0x4013], ['ori', 'I', 0x6013],
  ['andi', 'I', 0x7013],
  ['slli', 'SH', 0x1013], ['srli', 'SH', 0x5013], ['srai', 'SH', 0x40005013],
  ['add', 'R', 0x33], ['sub', 'R', 0x40000033], ['sll', 'R', 0x1033], ['slt', 'R', 0x2033], ['sltu', 'R', 0x3033],
  ['xor', 'R', 0x4033], ['srl', 'R', 0x5033], ['sra', 'R', 0x40005033], ['or', 'R', 0x6033], ['and', 'R', 0x7033],
  ['fence', 'FENCE', 0x0f], ['fence.i', 'SYS', 0x100f], ['ecall', 'SYS', 0x73], ['ebreak', 'SYS', 0x100073],
  ['csrrw', 'CSR', 0x1073], ['csrrs', 'CSR', 0x2073], ['csrrc', 'CSR', 0x3073],
  ['csrrwi', 'CSRI', 0x5073], ['csrrsi', 'CSRI', 0x6073], ['csrrci', 'CSRI', 0x7073],
  ['mul', 'R', 0x2000033], ['mulh', 'R', 0x2001033], ['mulhsu', 'R', 0x2002033], ['mulhu', 'R', 0x2003033],
  ['div', 'R', 0x2004033], ['divu', 'R', 0x2005033], ['rem', 'R', 0x2006033], ['remu', 'R', 0x2007033],
  ['flw', 'FL', 0x2007], ['fsw', 'FS', 0x2027],
  ['fmadd.s', 'FR4', 0x43], ['fmsub.s', 'FR4', 0x47], ['fnmsub.s', 'FR4', 0x4b], ['fnmadd.s', 'FR4', 0x4f],
  ['fadd.s', 'FRM', 0x53], ['fsub.s', 'FRM', 0x08000053], ['fmul.s', 'FRM', 0x10000053],
  ['fdiv.s', 'FRM', 0x18000053], ['fsqrt.s', 'FR1M', 0x58000053],
  ['fsgnj.s', 'FR', 0x20000053], ['fsgnjn.s', 'FR', 0x20001053], ['fsgnjx.s', 'FR', 0x20002053],
  ['fmin.s', 'FR', 0x28000053], ['fmax.s', 'FR', 0x28001053],
  ['fcvt.w.s', 'FXM', 0xc0000053], ['fcvt.wu.s', 'FXM', 0xc0100053],
  ['fmv.x.w', 'FX', 0xe0000053], ['fclass.s', 'FX', 0xe0001053],
  ['feq.s', 'FCMP', 0xa0002053], ['flt.s', 'FCMP', 0xa0001053], ['fle.s', 'FCMP', 0xa0000053],
  ['fcvt.s.w', 'XFM', 0xd0000053], ['fcvt.s.wu', 'XFM', 0xd0100053], ['fmv.w.x', 'XF', 0xf0000053],
];

/** The base (non-pseudo) instructions by mnemonic. */
export const OPS: Record<string, OpInfo> = Object.fromEntries(
  BASE.map(([name, fmt, match]) => [name, { name, fmt, match: match >>> 0, mask: MASK[fmt] >>> 0, syntax: SYNTAX[fmt] }]),
);

/**
 * The pseudo instructions the encoder accepts, with the record fields they print, in order (letters: d rd, s rs1,
 * t rs2 as x registers; D, S as f registers; I imm (any 32-bit value); E csr; Z imm (5 bits); p, a target; c sym;
 * B sym + imm). A single source register is always `rs1`, whatever field its base instruction puts it in (`neg rd,
 * rs1` is `sub rd, zero, rs1`). Branch pseudo instructions and `j`/`call`/`tail`/`lla` are address-dependent; the
 * others are one base instruction (`li` one or two).
 */
export const PSEUDO: Record<string, string> = {
  li: 'd,I', mv: 'd,s', not: 'd,s', neg: 'd,s', seqz: 'd,s', snez: 'd,s', sltz: 'd,s', sgtz: 'd,s',
  nop: '', ret: '', jr: 's', unimp: '',
  j: 'a', call: 'c', tail: 'c', lla: 'd,B',
  beqz: 's,p', bnez: 's,p', blez: 's,p', bgez: 's,p', bltz: 's,p', bgtz: 's,p',
  bgt: 's,t,p', ble: 's,t,p', bgtu: 's,t,p', bleu: 's,t,p',
  'fmv.s': 'D,S', 'fneg.s': 'D,S', 'fabs.s': 'D,S',
  csrr: 'd,E', csrw: 'E,s', csrs: 'E,s', csrc: 'E,s', csrwi: 'E,Z', csrsi: 'E,Z', csrci: 'E,Z',
  frcsr: 'd', fscsr: 's', frrm: 'd', fsrm: 's', frflags: 'd', fsflags: 's',
};

/**
 * Conditional branches as written, to their base instruction: `zero: 'rs1'` puts x0 in rs1 and the written register in
 * rs2 (`bgtz r` is `blt zero, r`); `zero: 'rs2'` puts x0 in rs2; `swap` exchanges the two (`bgt a, b` is `blt b, a`).
 */
export const BRANCHES: Record<string, { base: string; zero?: 'rs1' | 'rs2'; swap?: boolean }> = {
  beq: { base: 'beq' }, bne: { base: 'bne' }, blt: { base: 'blt' }, bge: { base: 'bge' },
  bltu: { base: 'bltu' }, bgeu: { base: 'bgeu' },
  beqz: { base: 'beq', zero: 'rs2' }, bnez: { base: 'bne', zero: 'rs2' },
  blez: { base: 'bge', zero: 'rs1' }, bgez: { base: 'bge', zero: 'rs2' },
  bltz: { base: 'blt', zero: 'rs2' }, bgtz: { base: 'blt', zero: 'rs1' },
  bgt: { base: 'blt', swap: true }, ble: { base: 'bge', swap: true },
  bgtu: { base: 'bltu', swap: true }, bleu: { base: 'bgeu', swap: true },
};

export const fits12 = (k: number): boolean => (k | 0) >= -2048 && (k | 0) <= 2047;

/** The halves of a 32-bit value for lui/auipc + a 12-bit immediate: `hi << 12` plus the sign-extended `lo`. */
export function split(k: number): { hi: number; lo: number } {
  k |= 0;
  const lo = (k << 20) >> 20;
  return { hi: ((k - lo) >>> 12) & 0xfffff, lo };
}

// ------------------------------------------------------------------ field packing
const reach = (imm: number, bits: number, what: string): number => {
  if (imm < -(2 ** (bits - 1)) || imm >= 2 ** (bits - 1) || imm & 1) throw new Error(`${what} to ${imm} bytes away is out of range`);
  return imm;
};
export const packI = (imm: number): number => (imm & 0xfff) << 20;
export const packS = (imm: number): number => (((imm >> 5) & 0x7f) << 25) | ((imm & 0x1f) << 7);
export const packB = (imm0: number): number => {
  const imm = reach(imm0, 13, 'branch');
  return (((imm >> 12) & 1) << 31) | (((imm >> 5) & 0x3f) << 25) | (((imm >> 1) & 0xf) << 8) | (((imm >> 11) & 1) << 7);
};
export const packJ = (imm0: number): number => {
  const imm = reach(imm0, 21, 'jal');
  return (((imm >> 20) & 1) << 31) | (((imm >> 1) & 0x3ff) << 21) | (((imm >> 11) & 1) << 20) | (((imm >> 12) & 0xff) << 12);
};
const rd = (r: number) => (r & 31) << 7;
const rs1 = (r: number) => (r & 31) << 15;
const rs2 = (r: number) => (r & 31) << 20;

/** Fields of a base instruction, all resolved (branch and jump offsets in bytes). */
export interface Fields {
  rd?: number;
  rs1?: number;
  rs2?: number;
  rs3?: number;
  imm?: number;
  rm?: number;
  csr?: number;
}

/** The 32-bit encoding of a base instruction. */
export function encode32(op: string, m: Fields): number {
  const o = OPS[op];
  if (!o) throw new Error(`encode: ${op} is not a base instruction`);
  const imm = m.imm ?? 0, rm = m.rm ?? 7;
  let w = o.match;
  switch (o.fmt) {
    case 'R': case 'FR': case 'FCMP':
      w |= rd(m.rd!) | rs1(m.rs1!) | rs2(m.rs2!); break;
    case 'I': case 'L': case 'JALR': case 'FL':
      w |= rd(m.rd!) | rs1(m.rs1!) | packI(imm); break;
    case 'SH':
      w |= rd(m.rd!) | rs1(m.rs1!) | ((imm & 31) << 20); break;
    case 'S': case 'FS':
      w |= rs1(m.rs1!) | rs2(m.rs2!) | packS(imm); break;
    case 'B':
      w |= rs1(m.rs1!) | rs2(m.rs2!) | packB(imm); break;
    case 'U':
      w |= rd(m.rd!) | ((imm & 0xfffff) << 12); break;
    case 'J':
      w |= rd(m.rd!) | packJ(imm); break;
    case 'SYS': break;
    case 'FENCE':
      w |= ((m.imm ?? 0xff) & 0xff) << 20; break;
    case 'CSR':
      w |= rd(m.rd!) | rs1(m.rs1!) | ((m.csr! & 0xfff) << 20); break;
    case 'CSRI':
      w |= rd(m.rd!) | rs1(imm) | ((m.csr! & 0xfff) << 20); break;
    case 'FRM':
      w |= rd(m.rd!) | rs1(m.rs1!) | rs2(m.rs2!) | ((rm & 7) << 12); break;
    case 'FR1M': case 'FXM': case 'XFM':
      w |= rd(m.rd!) | rs1(m.rs1!) | ((rm & 7) << 12); break;
    case 'FR4':
      w |= rd(m.rd!) | rs1(m.rs1!) | rs2(m.rs2!) | ((m.rs3! & 31) << 27) | ((rm & 7) << 12); break;
    case 'FX': case 'XF':
      w |= rd(m.rd!) | rs1(m.rs1!); break;
  }
  return w >>> 0;
}

/** Which operand fields name f registers, per format: [rd, rs1, rs2, rs3]. */
export const FREGS: Record<Fmt, [boolean, boolean, boolean, boolean]> = {
  R: [false, false, false, false], I: [false, false, false, false], SH: [false, false, false, false],
  L: [false, false, false, false], S: [false, false, false, false], B: [false, false, false, false],
  U: [false, false, false, false], J: [false, false, false, false], JALR: [false, false, false, false],
  SYS: [false, false, false, false], FENCE: [false, false, false, false], CSR: [false, false, false, false],
  CSRI: [false, false, false, false],
  FR: [true, true, true, false], FRM: [true, true, true, false], FR1M: [true, true, false, false],
  FR4: [true, true, true, true], FCMP: [false, true, true, false], FX: [false, true, false, false],
  FXM: [false, true, false, false], XF: [true, false, false, false], XFM: [true, false, false, false],
  FL: [true, false, false, false], FS: [false, false, true, false], PIE: [false, false, false, false],
};

/** XOR with a branch's encoding to invert its condition (beq/bne, blt/bge, bltu/bgeu differ in funct3 bit 0). */
export const INVERT_BIT = 0x1000;
