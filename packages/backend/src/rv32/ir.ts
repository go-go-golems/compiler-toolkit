// rv32/ir.ts — the RV32 machine IR: tk.frag.edges (blocks with parameters) and tk.frag.machine (tk.regs), one value
// per instruction or short fixed sequence, on virtual registers of two classes, x (general) and f (single-precision
// float). emit.ts gives each op its instructions.
//
// Conventions shared by the selection (select.ts), the allocator's target (target.ts) and the emitter (emit.ts):
//   - s9 holds the context, s11 linear memory's base, s10 its bounds limit (memsize - 7, or 0): pinned, never
//     allocated. t5, t6 and ft11 are the emitter's scratch registers (cycles of parallel copies, address arithmetic,
//     constants, trap codes); ra is clobbered by calls and used as a third scratch only right before one.
//   - Fixed registers are values precolored in tk.regs (a copy into a0 before a call, a call's result in a0); the
//     selection copies them into fresh values at once, so a precolored value lives for one instruction.
//   - A two-address op names its tied operand (`tied`); the allocator gives it a copy of its own (regalloc.ts). Only
//     the selects are two-address here (the result keeps the "else" value unless a branch skips the move).
//   - Loads and stores take the Wasm address (a register) and a static offset; the bounds check is a separate op
//     (`memcheck`), which selection puts where the legalized IR's mem.check is.
//   - `cc` is a branch condition: eq ne lt ge ltu geu gt le gtu leu (signed and unsigned orders).
//
// The ops have no eval: the spec suite on the emulator checks selection, allocation and emission together.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';

export type Cls = 'x' | 'f';

/** the ilp32f argument registers, in order */
export const XARGS: readonly string[] = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
export const FARGS: readonly string[] = ['fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5', 'fa6', 'fa7'];
/** what a call overwrites (ilp32f's caller-saved registers; t5, t6, ft11 and ra are never allocated anyway) */
export const CALLER_SAVED: readonly string[] = [
  ...XARGS, 't0', 't1', 't2', 't3', 't4',
  ...FARGS, ...Array.from({ length: 11 }, (_, i) => `ft${i}`),
];
export const CALLEE_SAVED_X: readonly string[] = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
export const CALLEE_SAVED_F: readonly string[] = Array.from({ length: 12 }, (_, i) => `fs${i}`);

/** load kinds: the instruction and the class of the result */
export const LOAD_OPS: Record<string, { op: string; cls: Cls }> = {
  w: { op: 'lw', cls: 'x' },
  h: { op: 'lh', cls: 'x' },
  hu: { op: 'lhu', cls: 'x' },
  b: { op: 'lb', cls: 'x' },
  bu: { op: 'lbu', cls: 'x' },
  fw: { op: 'flw', cls: 'f' },
};
export const STORE_OPS: Record<string, string> = { w: 'sw', h: 'sh', b: 'sb', fw: 'fsw' };

type ClsSpec = Cls | null | ((v: AnyValue) => Cls | null);
interface OpDesc {
  args: number | '*';
  attrs?: Record<string, string>;
  cls: ClsSpec;
  tied?: number;
  clobbers?: readonly string[];
  copy?: boolean;
  terminator?: boolean;
  effect?: boolean;
}

const attrCls = (v: AnyValue): Cls => v.attrs.cls;

/** the ops: operands, attributes, result class and register constraints */
export const OPS: Record<string, OpDesc> = {
  // moves and constants
  copy: { args: 1, cls: v => clsOf(v.args[0]), copy: true },
  split: { args: 1, cls: v => clsOf(v.args[0]) }, // a copy the allocator does not coalesce (wrapsplit.ts: a live range split)
  inreg: { args: 0, attrs: { r: 'str', cls: 'str' }, cls: attrCls, effect: true }, // a register's value at the entry
  ldarg: { args: 0, attrs: { k: 'int', cls: 'str' }, cls: attrCls }, // incoming stack word k
  li: { args: 0, attrs: { value: 'int' }, cls: 'x' },
  fli: { args: 0, attrs: { bits: 'int' }, cls: 'f' }, // an f32 constant from its bits (li t6; fmv.w.x)
  // integer arithmetic
  alu: { args: 2, attrs: { o: 'str' }, cls: 'x' }, // add sub sll srl sra and or xor slt sltu mul mulh mulhu div divu rem remu
  alui: { args: 1, attrs: { o: 'str', imm: 'int' }, cls: 'x' }, // addi slli srli srai andi ori xori slti sltiu (12-bit imm)
  un: { args: 1, attrs: { o: 'str' }, cls: 'x' }, // seqz snez neg not sext8 sext16
  rot: { args: 2, attrs: { o: 'str' }, cls: 'x' }, // rotl rotr by a register
  roti: { args: 1, attrs: { o: 'str', imm: 'int' }, cls: 'x' }, // by a constant 1..31
  setcc: { args: 2, attrs: { cc: 'str' }, cls: 'x' },
  setcci: { args: 1, attrs: { cc: 'str', imm: 'int' }, cls: 'x' }, // cc: eq ne lt ltu ge geu, imm 12-bit
  // selects: d = c ? a : b, d tied to b
  sel: { args: 3, cls: 'x', tied: 0 }, // [b, a, c]
  selcc: { args: 4, attrs: { cc: 'str' }, cls: 'x', tied: 0 }, // [b, a, x, y]: d = (x cc y) ? a : b
  fsel: { args: 3, cls: 'f', tied: 0 },
  fselcc: { args: 4, attrs: { cc: 'str' }, cls: 'f', tied: 0 },
  // single precision
  fop: { args: 2, attrs: { o: 'str' }, cls: 'f' }, // fadd fsub fmul fdiv fmin fmax fsgnj fsgnjn fsgnjx (.s, rm RNE)
  fsqrt: { args: 1, cls: 'f' },
  fcmp: { args: 2, attrs: { o: 'str' }, cls: 'x' }, // feq flt fle
  fcvtws: { args: 1, attrs: { o: 'str', rm: 'int' }, cls: 'x' }, // fcvt.w.s fcvt.wu.s
  fcvtsw: { args: 1, attrs: { o: 'str' }, cls: 'f' }, // fcvt.s.w fcvt.s.wu (RNE)
  fmvxw: { args: 1, cls: 'x' },
  fmvwx: { args: 1, cls: 'f' },
  // linear memory: address s11 + index + off (the check is memcheck's)
  load: { args: 1, attrs: { ty: 'str', off: 'int' }, cls: v => LOAD_OPS[v.attrs.ty].cls },
  store: { args: 2, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true },
  // a constant address: s11 + off (off is the address modulo 2^32, as a signed word)
  loadk: { args: 0, attrs: { ty: 'str', off: 'int' }, cls: v => LOAD_OPS[v.attrs.ty].cls },
  storek: { args: 1, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true }, // [value]
  // a native address n = s11 + x (nataddr.ts: shared by the accesses of one block through x), and accesses through it
  nat: { args: 1, cls: 'x' },
  natk: { args: 0, attrs: { k: 'int' }, cls: 'x' }, // s11 + k (nativ.ts: a native induction value's start)
  natlim: { args: 0, cls: 'x' }, // s11 + s10 (nativ.ts: the fast test's bound for a native address)
  // memcheckn(q, lim) {items, up}: memcheck's test of the Wasm address q - s11 for a native induction value q (nativ.ts);
  // up: `bgeu q, lim` (an increasing value, lim = natlim), else `bltu q, s11` (a decreasing one); the exact test out
  // of line
  memcheckn: { args: '*', attrs: { items: 'any', up: 'int' }, cls: null, effect: true },
  loadn: { args: 1, attrs: { ty: 'str', off: 'int' }, cls: v => LOAD_OPS[v.attrs.ty].cls }, // [n]
  storen: { args: 2, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true }, // [n, value]
  storezn: { args: 1, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true }, // [n]
  // a store of zero: x0 as the value ([address] and [])
  storez: { args: 1, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true },
  storekz: { args: 0, attrs: { ty: 'str', off: 'int' }, cls: null, effect: true },
  // memcheck(x) {items: [[c, end], …], min}: trap unless u32(x + c) + end <= memsize for every item (c + end < 2^31 when
  // c > 0); min is memory 0's declared minimum in bytes. inbounds(x) {end}: 1 if u32(x) + end <= memsize, else 0
  memcheck: { args: 1, attrs: { items: 'any', min: 'int' }, cls: null, effect: true },
  inbounds: { args: 1, attrs: { end: 'int' }, cls: 'x', effect: true },
  // the context (s9): globals and other fields; ind: the slot holds the address of the value, add: offset from it
  gload: { args: 0, attrs: { off: 'int', ty: 'str', ind: 'bool', add: 'int' }, cls: v => LOAD_OPS[v.attrs.ty].cls, effect: true },
  gstore: { args: 1, attrs: { off: 'int', ty: 'str', ind: 'bool', add: 'int' }, cls: null, effect: true },
  ctxaddr: { args: 0, attrs: { off: 'int' }, cls: 'x' }, // s9 + off
  codeaddr: { args: 0, attrs: { case: 'int' }, cls: 'x' }, // the code address of this case of the function's jreg
  codeof: { args: 1, attrs: { tab: 'str', size: 'int' }, cls: 'x' }, // that of the function at an index of a code table
  // calls: arguments precolored (a0-a7, fa0-fa7) or stored with outarg; results read with resreg/resload right after
  call: { args: '*', attrs: { sym: 'str' }, cls: null, clobbers: CALLER_SAVED, effect: true }, // a function of the module, a helper or a runtime function
  calli: { args: '*', attrs: { k: 'int' }, cls: null, clobbers: CALLER_SAVED, effect: true }, // import k (through its function object)
  callr: { args: '*', attrs: { table: 'int', sig: 'int' }, cls: null, clobbers: CALLER_SAVED, effect: true }, // [index, args…]: call_indirect
  outarg: { args: 1, attrs: { k: 'int' }, cls: null, effect: true }, // outgoing stack word k
  resreg: { args: 0, attrs: { r: 'str', cls: 'str' }, cls: attrCls, effect: true }, // a call's result in register r (precolored)
  resload: { args: 0, attrs: { k: 'int', cls: 'str' }, cls: attrCls, effect: true }, // a call's result in stack word k
  retstore: { args: 1, attrs: { k: 'int' }, cls: null, effect: true }, // a result in the caller's stack word k (before ret)
  reloadmem: { args: 0, cls: null, effect: true }, // s11 and s10 from the context (after memory.grow)
  // traps: a branch to the function's trap stub
  trapif: { args: 1, attrs: { code: 'int' }, cls: null, effect: true }, // if a != 0
  trapcc: { args: 2, attrs: { cc: 'str', code: 'int' }, cls: null, effect: true }, // if a cc b
  trapcc0: { args: 1, attrs: { cc: 'str', code: 'int' }, cls: null, effect: true }, // if a cc 0
  // spill code
  spill: { args: 1, attrs: { slot: 'int' }, cls: null, effect: true },
  reload: { args: 0, attrs: { slot: 'int', cls: 'str' }, cls: attrCls, effect: true },
  // terminators (jump, switch, ret come from tk.frag.edges)
  brc: { args: '*', attrs: { cc: 'str' }, cls: null, terminator: true }, // b<cc> a, b → then
  brc0: { args: '*', attrs: { cc: 'str' }, cls: null, terminator: true }, // b<cc> a, zero → then
  // tail calls: arguments precolored as a call's, the frame given back, and a jump. tailjmpr: [index, args…] through the
  // code table `tab`, `size` to test the index against (common/tables.ts); without `tab`, [codeof address, args…]
  tailjmp: { args: '*', attrs: { sym: 'str' }, cls: null, terminator: true },
  tailjmpr: { args: '*', attrs: { tab: 'str?', size: 'int?' }, cls: null, terminator: true },
  jreg: { args: '*', attrs: { cases: 'any' }, cls: null, terminator: true }, // jr a: to the edge whose code address a is
  trapc: { args: 0, attrs: { code: 'int' }, cls: null, terminator: true }, // trap with a code
};

const rv32Ops = tk.fragment('rv32-ops').define(ir => {
  for (const [name, d] of Object.entries(OPS)) {
    const spec: Record<string, unknown> = { args: d.args, rv32: d };
    if (d.attrs) spec.attrs = d.attrs;
    if (d.effect || d.cls === null) spec.effect = 'rv32';
    if (d.cls === null) spec.result = false;
    if (d.terminator) {
      spec.terminator = true;
      spec.control = () => {
        throw new Error('rv32 ops do not run on the interpreter');
      };
    }
    ir.op(name, spec as any);
  }
});

/** The RV32 machine IR. */
export const RV32 = tk
  .ir('rv32')
  .use(tk.frag.edges, tk.frag.machine, rv32Ops)
  // a block parameter stays even when unused: edges pass it an argument by position (dce must not erase it)
  .extend('arg', { effect: 'param' });

/** the class of block parameters (`arg` values) */
export const ARG_CLASS = tk.attr('rv32.arg-class', { follows: 'replace' });

export function opDesc(v: AnyValue): OpDesc | undefined {
  return (v.op.spec as any).rv32 as OpDesc | undefined;
}

/** the register class of a value of the rv32 IR, or null */
export function clsOf(v: AnyValue): Cls | null {
  const d = opDesc(v);
  if (!d) {
    if (v.kind === 'arg') return ARG_CLASS.get(v) ?? null;
    return null;
  }
  return typeof d.cls === 'function' ? d.cls(v) : d.cls;
}

/** the class of a register name */
export const clsOfReg = (r: string): Cls => (r.startsWith('f') ? 'f' : 'x');
