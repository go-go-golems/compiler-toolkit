// lower.ts — the typed AST to mid (@go-go-golems/ctk-mid), the SSA IR on blocks with parameters that the optimizer, the
// native backends and the Wasm emitter read; plus everything a module needs around its code: which functions and
// globals are reachable, function indices, types, imports and exports, the function table, the static data area, the
// stack. The result is a module description (a WasmModule without its code section) and a mid module, the shape
// apps/wasm's interpreter instantiates and ctk-backend compiles.
//
// Storage. A scalar local whose address is never taken (and that is not volatile) is an SSA variable of the builder
// (mid's `SsaBuilder`, Braun et al.): reads and writes give SSA values and block parameters, with no memory. Everything
// else (address-taken and volatile locals, structs, arrays, compound literals, the copies the ABI makes) is a
// `stack.slot` of the function's frame (`frame.enter` … `frame.leave`), which mid's legalization lays out on the shadow
// stack below `__stack_pointer`. A static object's address is a `global.addr` (its symbol, address and size), a
// function's a `func.addr` (its table slot).
//
// Pointers are mid's `ptr`: pointer arithmetic is `ptr.add`, and a pointer used as a number (compared, subtracted,
// masked, stored) goes through `ptr.toint`, a number used as a pointer through `ptr.fromint`; at run time both are the
// identity. Every expression's value has the mid type of its C type (`wt`), which `gen` enforces.
//
// Facts (design §4.3): `nsw` on signed `+`, `-`, `*`, unary minus and `++`/`--` (C makes their overflow undefined),
// unless -fwrapv; not on `<<` (GCC defines signed left shifts beyond what C does); `inbounds` on pointer arithmetic and
// on the address of a member or element, unless -fwrapv-pointer; `exact` on the division of a pointer difference by the element size;
// `volatile` on every load and store of a volatile object; `noalias` (meta.paramFacts) on a `restrict` pointer
// parameter.
//
// Control flow. Every statement is lowered to blocks: `if`, loops, `switch`, `break`, `continue` and `goto` are jumps
// and branches, and `&&`, `||` and `?:` too (a value is a parameter of the block where the arms meet). A label is a
// block, so a `goto` is a jump: any jump, into or out of loops, forward or backward, with no dispatch. Loops are
// rotated (the test at the bottom, with a copy guarding the entry); a dense `switch` is a mid `switch` (a jump table),
// a sparse one a chain of compares.
//
// setjmp and longjmp: a longjmp unwinds by returning through the frames in between (sjlj.ts).
//
// This file is the entry point (`lower`), its options and its result. The work is two classes, ProgramLower (the
// program) and FuncLower (one function), whose methods call each other through `this`; they are split by concern
// into the modules beside it, each module of methods attached to its class in the class's own file:
//
//   layout.ts    the module's layout (static data, stack, globals, a jmp_buf) and the mid type of a C type
//   program.ts   ProgramLower: reachability, indices, types, the table, imports, exports, static data
//   function.ts  FuncLower: its state, the helpers, variables and the frame, blocks and edges, the function's body
//   memory.ts    lvalues, loads and stores, bit-fields, copies
//   expr.ts      conversions and expressions: arithmetic, complex values, assignment, calls, va_arg
//   builtins.ts  the builtins sema leaves to the lowering
//   stmt.ts      statements and local initializers
//   sjlj.ts      setjmp and longjmp: which functions may unwind, the pads, the setjmp sites

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { Features, MidIR, ProfileLayout, WasmModule } from '@go-go-golems/ctk-mid';
import type { Sym, TUnit } from '../sema/tast.ts';
import { single } from '../link/link.ts';
import type { Program } from '../link/link.ts';
import { ProgramLower } from './program.ts';

export interface LowerOptions {
  stackSize?: number;
  /** -fwrapv: signed arithmetic wraps, so it gets no `nsw` */
  wrapv?: boolean;
  /** -fwrapv-pointer (GCC's): pointer arithmetic wraps, so `ptr.add` gets no `inbounds` */
  wrapvPointer?: boolean;
  /** source lines by file, for the text of provenance positions */
  sources?: Map<string, string[]>;
  /** export `main` (freestanding modules; a WASI command exports `_start` instead) */
  exportMain?: boolean;
  /** an undefined function becomes an import from `env` (as wasm-ld --allow-undefined); else it is an error */
  allowUndefined?: boolean;
  /** lower every function and global the program defines, reached or not (the C library's build checks its members) */
  everything?: boolean;
}

/** a program in mid: what apps/wasm's interpreter instantiates and ctk-backend compiles */
export interface MidProgram {
  /** the module around the code: types, imports, function types, table, memory, globals, exports, data; no code */
  module: WasmModule;
  /** the functions, in mid */
  ir: ModuleOf<MidIR>;
  features: Features;
  /** -fprofile: where the counters are and what they count (@go-go-golems/ctk-mid's profileMid; readProfile reads them) */
  profile?: ProfileLayout;
}

/** a lowered program */
export interface Lowered extends MidProgram {
  /** symbol addresses, for listings */
  addresses: Map<Sym, number>;
  /**
   * the static objects (their `global.addr` symbol) whose address an initializer of static data holds: with the
   * program's code, the only places such an address can come from (mid's optimizer, OptOptions.wholeProgram)
   */
  addressedInData: Set<string>;
  /** the functions in the table (their indices), the only ones an indirect call can reach */
  tableFunctions: number[];
  stackTop: number;
  dataEnd: number;
}

/** lower a whole program (link.ts), or one unit on its own */
export function lower(prog: Program | TUnit, opts: LowerOptions = {}): Lowered {
  return new ProgramLower('canon' in prog ? prog : single(prog), opts).run();
}
