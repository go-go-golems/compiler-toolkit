// target.ts — what the target-independent parts of the backend (register allocation, edge copies, layout, frames)
// need to know about a target, given as data and small functions. A machine IR is a tk IR on tk.frag.edges and
// tk.frag.machine whose values are virtual registers; the target says, for each value, its register class and its
// constraints. The x86-64 backend (../x64/target.ts) is one instance; an RV32 backend gives another.

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';

/** a register class: its name and its allocatable registers, in the order the allocator prefers them */
export interface RegClass {
  name: string;
  regs: readonly string[];
  /** a register of the class that is never allocated, for the emitter's parallel copies (cycle breaking) */
  scratch: string;
  /**
   * as many registers as the function needs (Wasm's locals): `regs` are those values may be precolored to, and the
   * allocator makes more, named `<class>.<n>`, so it never spills; it coalesces every move whose ends do not interfere
   */
  unlimited?: boolean;
}

/** the register constraints of one instruction (one value of the machine IR) */
export interface InstrInfo {
  /** the argument index whose register the result must share (two-address instructions), if any */
  tied?: number;
  /** physical registers the instruction overwrites besides its result (calls: the caller-saved registers) */
  clobbers?: readonly string[];
  /**
   * the result and the clobbered registers are written before every operand is read, so none of them may share a
   * register with an operand (sequences that use fixed registers as temporaries)
   */
  early?: boolean;
  /** a register-to-register copy of its one argument: a coalescing candidate */
  copy?: boolean;
  /** the tied operand and the one after it may be swapped (add, mul, and, or, xor) */
  commutative?: boolean;
}

export interface Target {
  name: string;
  classes: readonly RegClass[];
  /** the class of a value's result, or null for a value that defines no register (stores, branches, calls without result) */
  classOf(v: AnyValue): string | null;
  /** the class of a physical register */
  classOfReg(reg: string): string;
  /** the instruction's constraints */
  info(v: AnyValue): InstrInfo;
  /** the arguments of a value that are read from registers (default: all; terminators: their own operands) */
  regArgs(v: AnyValue): readonly AnyValue[];
  /** a copy of x, built where b is placed (selection and the allocator insert copies) */
  copy(b: AnyBuilder, x: AnyValue): AnyValue;
  /** store x to spill slot `slot` (a value without result) */
  spill(b: AnyBuilder, x: AnyValue, slot: number): AnyValue;
  /** load spill slot `slot` into a new value of class cls */
  reload(b: AnyBuilder, slot: number, cls: string): AnyValue;
  /**
   * whether v can be recomputed where it is used instead of spilled (rematerialized): an instruction without operands
   * whose result is the same wherever v is live (a constant, the address of a fixed place). Default: none.
   */
  remat?(v: AnyValue): boolean;
  /** a new instruction computing what v does (`remat(v)` holds), built where b is placed (default: v's op and attributes) */
  rematerialize?(b: AnyBuilder, v: AnyValue): AnyValue;
  /**
   * rewrite u, which reads v (`remat(v)` holds) from a register, so that it reads it no more: v folded into the
   * instruction (an address into an access's immediate). Returns false, changing nothing, when u cannot take it; the
   * allocator then rematerializes v before u.
   */
  foldRemat?(u: AnyValue, v: AnyValue): boolean;
}
