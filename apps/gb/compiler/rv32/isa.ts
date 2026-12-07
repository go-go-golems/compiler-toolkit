// RV32IM for the book's backend: register numbers, the encodings of the
// instructions the backend emits, and the calling convention it follows (the
// standard ilp32 one, which the interpreter of §P.5 checks at every call).
// From: the book's lib/hir/rv32/isa.js; see NOTICE.

/** a register number: 0-31 are the machine's x0-x31; numbers from machine.ts V0 (100) are virtual registers */
export type Reg = number;
export type RegName = keyof typeof R;

// The ops, by format. Each table below has exactly its format's ops as keys; the guards (isRType, …) say whether an
// op is in a table, so that a lookup after the guard has the table's type.
export type RTypeOp = 'add' | 'sub' | 'sll' | 'slt' | 'sltu' | 'xor' | 'srl' | 'sra' | 'or' | 'and' | 'mul' | 'divu' | 'remu';
export type ITypeOp = 'addi' | 'slti' | 'sltiu' | 'xori' | 'ori' | 'andi';
export type ShiftIOp = 'slli' | 'srli' | 'srai';
export type LoadOp = 'lb' | 'lh' | 'lw' | 'lbu' | 'lhu';
export type StoreOp = 'sb' | 'sh' | 'sw';
export type BranchOp = 'beq' | 'bne' | 'blt' | 'bge' | 'bltu' | 'bgeu';
/** what encode() encodes: the formats above, and lui, auipc, jal, jalr, ebreak */
export type BaseOp = RTypeOp | ITypeOp | ShiftIOp | LoadOp | StoreOp | BranchOp | 'lui' | 'auipc' | 'jal' | 'jalr' | 'ebreak';
/** selection's pseudo-instructions (select.ts), which the allocator and the encoder turn into base instructions */
export type PseudoOp = 'li' | 'la' | 'lahi' | 'mv' | 'pcopy' | 'call' | 'callr' | 'ret' | 'bcc' | 'j' | 'jr';
/** every op of a machine instruction (mir.ts) */
export type MOp = BaseOp | PseudoOp;

/** what a symbolic operand names: a function (call, la), a jump table (lahi, a table load), or a global plus an offset
 *  (li, and a load's or store's symlo, for modules with globals) */
export interface Sym {
  fn?: string;
  table?: string;
  g?: string;
  add?: number;
}

/** a machine instruction in the book's shape (the fields of mir.ts FIELDS): the fields its op has are present, the
 *  others absent */
export interface MInst {
  op: MOp;
  rd?: Reg;
  rs1?: Reg;
  rs2?: Reg;
  imm?: number;
  /** bcc: the branch condition */
  cc?: BranchOp;
  /** bcc: what the source says about how often the branch is taken */
  hint?: 'likely' | 'unlikely';
  /** bcc, j: the label of the block it goes to */
  target?: string;
  /** jr: every label it may go to (a jump table's) */
  targets?: string[];
  sym?: Sym;
  symlo?: Sym;
  /** call, callr: how many of a0-a7 carry arguments */
  nargs?: number;
  /** pcopy: [destination, source] register pairs, as one parallel copy */
  moves?: [Reg, Reg][];
  /** pcopy: true for the copy of a call's arguments into a0-a7 */
  args?: boolean;
}
/** an instruction with its operands resolved, as encode() reads it */
export type Insn = Pick<MInst, 'rd' | 'rs1' | 'rs2' | 'imm'> & { op: MOp };
/** an Insn whose op says which fields are there: read only those (R: rd rs1 rs2; I and shifts: rd rs1 imm; S and B:
 *  rs1 rs2 imm; U and J: rd imm). An absent imm reads as undefined, which `imm | 0` turns into 0. */
export type Fields = Required<Insn>;

const R = {
  zero: 0,
  ra: 1,
  sp: 2,
  gp: 3,
  tp: 4,
  t0: 5,
  t1: 6,
  t2: 7,
  s0: 8,
  s1: 9,
  a0: 10,
  a1: 11,
  a2: 12,
  a3: 13,
  a4: 14,
  a5: 15,
  a6: 16,
  a7: 17,
  s2: 18,
  s3: 19,
  s4: 20,
  s5: 21,
  s6: 22,
  s7: 23,
  s8: 24,
  s9: 25,
  s10: 26,
  s11: 27,
  t3: 28,
  t4: 29,
  t5: 30,
  t6: 31,
};
/** register number -> ABI name */
const NAME: Record<Reg, string> = Object.fromEntries(Object.entries(R).map(([k, v]) => [v, k]));
const ARGS: readonly Reg[] = [10, 11, 12, 13, 14, 15, 16, 17];
// what the allocator may give a value: t0-t3 if it is not live across a call,
// s0-s11 in any case. a0-a7 carry arguments and results only, so moving
// arguments into them never overwrites a value; t4-t6 are the rewriter's
// scratch registers. gp and tp are left alone: the convention says a callee
// keeps them.
const CALLER: readonly Reg[] = [5, 6, 7, 28],
  CALLEE: readonly Reg[] = [8, 9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
const SCRATCH: readonly Reg[] = [29, 30, 31];
const CLOBBERED: readonly Reg[] = [1, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 28, 29, 30, 31];

const fits12 = (k: number) => (k | 0) >= -2048 && (k | 0) <= 2047;
// the two halves of a 32-bit constant for lui + addi: hi << 12 plus a
// sign-extended lo
function split(k: number): { hi: number; lo: number } {
  k |= 0;
  const lo = (k << 20) >> 20,
    hi = ((k - lo) >>> 12) & 0xfffff;
  return { hi, lo };
}

// ------------------------------------------------------------------ encodings
const r = (f7: number, rs2: Reg, rs1: Reg, f3: number, rd: Reg, op: number) =>
  ((f7 << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op) >>> 0;
const i = (imm: number, rs1: Reg, f3: number, rd: Reg, op: number) =>
  (((imm & 0xfff) << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op) >>> 0;
const s = (imm: number, rs2: Reg, rs1: Reg, f3: number, op: number) =>
  ((((imm >> 5) & 0x7f) << 25) |
    (rs2 << 20) |
    (rs1 << 15) |
    (f3 << 12) |
    ((imm & 0x1f) << 7) |
    op) >>>
  0;
// a branch reaches 4 KiB either way, a jal 1 MiB: a target beyond is an error,
// not a wrong jump
const reach = (imm: number, bits: number, what: string) => {
  if (imm < -(2 ** (bits - 1)) || imm >= 2 ** (bits - 1))
    throw new Error(`${what} to ${imm} bytes away is out of range`);
  return imm;
};
const b = (imm0: number, rs2: Reg, rs1: Reg, f3: number, imm = reach(imm0, 13, 'branch')) =>
  ((((imm >> 12) & 1) << 31) |
    (((imm >> 5) & 0x3f) << 25) |
    (rs2 << 20) |
    (rs1 << 15) |
    (f3 << 12) |
    (((imm >> 1) & 0xf) << 8) |
    (((imm >> 11) & 1) << 7) |
    0x63) >>>
  0;
const u = (imm20: number, rd: Reg, op: number) => (((imm20 & 0xfffff) << 12) | (rd << 7) | op) >>> 0;
const j = (imm0: number, rd: Reg, imm = reach(imm0, 21, 'jal')) =>
  ((((imm >> 20) & 1) << 31) |
    (((imm >> 1) & 0x3ff) << 21) |
    (((imm >> 11) & 1) << 20) |
    (((imm >> 12) & 0xff) << 12) |
    (rd << 7) |
    0x6f) >>>
  0;

/** R-type: [funct7, funct3] */
const RTYPE: Readonly<Record<RTypeOp, readonly [number, number]>> = {
  add: [0, 0],
  sub: [0x20, 0],
  sll: [0, 1],
  slt: [0, 2],
  sltu: [0, 3],
  xor: [0, 4],
  srl: [0, 5],
  sra: [0x20, 5],
  or: [0, 6],
  and: [0, 7],
  mul: [1, 0],
  divu: [1, 5],
  remu: [1, 7],
};
/** I-type ALU ops: funct3 */
const ITYPE: Readonly<Record<ITypeOp, number>> = { addi: 0, slti: 2, sltiu: 3, xori: 4, ori: 6, andi: 7 };
/** shifts by an immediate: [the upper bits of the immediate field, funct3] */
const SHIFTI: Readonly<Record<ShiftIOp, readonly [number, number]>> = { slli: [0, 1], srli: [0, 5], srai: [0x20, 5] };
/** loads, stores, branches: funct3 */
const LOAD: Readonly<Record<LoadOp, number>> = { lb: 0, lh: 1, lw: 2, lbu: 4, lhu: 5 };
const STORE: Readonly<Record<StoreOp, number>> = { sb: 0, sh: 1, sw: 2 };
const BRANCH: Readonly<Record<BranchOp, number>> = { beq: 0, bne: 1, blt: 4, bge: 5, bltu: 6, bgeu: 7 };
/** the branch that is taken exactly when this one is not */
const INVERT: Readonly<Record<BranchOp, BranchOp>> = {
  beq: 'bne',
  bne: 'beq',
  blt: 'bge',
  bge: 'blt',
  bltu: 'bgeu',
  bgeu: 'bltu',
};

// whether an op is in a table: the tests the code always made (a table's values are arrays, which are truthy, or
// numbers, 0 among them), as type guards
const lookup = <X>(t: object, op: string) => (t as Record<string, X | undefined>)[op];
const isRType = (op: string): op is RTypeOp => !!lookup(RTYPE, op);
const isIType = (op: string): op is ITypeOp => lookup(ITYPE, op) !== undefined;
const isShiftI = (op: string): op is ShiftIOp => !!lookup(SHIFTI, op);
const isLoad = (op: string): op is LoadOp => lookup(LOAD, op) !== undefined;
const isStore = (op: string): op is StoreOp => lookup(STORE, op) !== undefined;
const isBranch = (op: string): op is BranchOp => lookup(BRANCH, op) !== undefined;

// one machine instruction, all operands resolved: { op, rd, rs1, rs2, imm }
function encode(insn: Insn): number {
  const m = insn as Fields; // the op says which fields are there (Fields)
  if (isRType(m.op)) {
    const [f7, f3] = RTYPE[m.op];
    return r(f7, m.rs2, m.rs1, f3, m.rd, 0x33);
  }
  if (isIType(m.op))
    return i(m.imm, m.rs1, ITYPE[m.op], m.rd, 0x13);
  if (isShiftI(m.op)) {
    const [f7, f3] = SHIFTI[m.op];
    return i((f7 << 5) | (m.imm & 31), m.rs1, f3, m.rd, 0x13);
  }
  if (isLoad(m.op)) return i(m.imm, m.rs1, LOAD[m.op], m.rd, 0x03);
  if (isStore(m.op))
    return s(m.imm, m.rs2, m.rs1, STORE[m.op], 0x23);
  if (isBranch(m.op)) return b(m.imm, m.rs2, m.rs1, BRANCH[m.op]);
  switch (m.op) {
    case 'lui':
      return u(m.imm, m.rd, 0x37);
    case 'auipc':
      return u(m.imm, m.rd, 0x17);
    case 'jal':
      return j(m.imm, m.rd);
    case 'jalr':
      return i(m.imm, m.rs1, 0, m.rd, 0x67);
    case 'ebreak':
      return 0x00100073;
  }
  throw new Error(`encode: ${m.op}`);
}

export {
  R,
  NAME,
  ARGS,
  CALLER,
  CALLEE,
  SCRATCH,
  CLOBBERED,
  fits12,
  split,
  encode,
  BRANCH,
  INVERT,
  LOAD,
  STORE,
  RTYPE,
  ITYPE,
  SHIFTI,
  isRType,
  isIType,
  isShiftI,
  isLoad,
  isStore,
  isBranch,
};
