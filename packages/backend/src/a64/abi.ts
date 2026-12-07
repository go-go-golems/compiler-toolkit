// a64/abi.ts — the AArch64 side of the runtime ABI: which registers the internal calling convention uses, which are
// pinned, which a call clobbers. The objects in memory (context, function object, table, trap codes) are ../abi.ts's,
// unchanged: they are 64-bit already, and the runtime (native/runtime.c) is the same C on both targets.
//
// The internal calling convention is AAPCS64's register assignment with x86-64's conventions for the rest:
//   - integer arguments in x0-x7, float and v128 arguments in v0-v7, the rest on the stack in 8-byte words (a v128
//     takes two), in order, at [sp] of the caller;
//   - one result in x0 or v0; more than one in a results area whose address the caller passes in x8 (AAPCS64's
//     indirect result register), 8-byte words as on x86-64;
//   - x28 holds linear memory 0's base, set by the caller (a call through a function object loads the callee's from
//     it, as x86-64 loads r15); compiled code never changes it otherwise, so it is not saved per function;
//   - callee-saved: x19-x28, and the low 64 bits of v8-v15 (AAPCS64), so a host function in C can be called as is.
//
// Registers the allocator never sees: x16 and x17 (IP0, IP1: the emitter's scratch; a PLT stub may clobber them, so
// they never live across a call), x18 (the platform register), x27 in functions that keep memory 0's size in it (the
// checked build, as x86-64's r14), x28 (the memory base), x29 and x30 (frame record, link), sp; v31 (scratch, every
// function) and v30 (a second scratch, in functions with v128 values).

/** integer argument registers, in order */
export const INT_ARGS: readonly string[] = ['x0', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7'];
/** float and v128 argument registers, in order */
export const FLOAT_ARGS: readonly string[] = ['v0', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'];
/** where the caller passes the address of a results area (more than one result) */
export const SRET = 'x8';
/** linear memory 0's base, pinned */
export const MEMBASE = 'x28';
/** memory 0's size, in functions that pin it (the checked build) */
export const MEMSIZE_REG = 'x27';
/** the emitter's general scratch registers */
export const SCRATCH = 'x16';
export const SCRATCH2 = 'x17';
/** the emitter's vector scratch registers (v30 only in functions with v128 values) */
export const VSCRATCH = 'v31';
export const VSCRATCH2 = 'v30';

export const CALLEE_SAVED_G: readonly string[] = ['x19', 'x20', 'x21', 'x22', 'x23', 'x24', 'x25', 'x26', 'x27'];
/** callee-saved in their low 64 bits only */
export const CALLEE_SAVED_V: readonly string[] = ['v8', 'v9', 'v10', 'v11', 'v12', 'v13', 'v14', 'v15'];

const range = (p: string, a: number, b: number): string[] => Array.from({ length: b - a + 1 }, (_, i) => `${p}${a + i}`);

/** general registers in the order the allocator prefers them: caller-saved first, callee-saved (saved once) after */
export const GPRS: readonly string[] = [...range('x', 0, 15), ...range('x', 19, 27)];
/** vector registers in that order: v0-v7 and v16-v29 caller-saved, v8-v15 callee-saved; v30 and v31 are scratch */
export const VREGS: readonly string[] = [...range('v', 0, 7), ...range('v', 16, 30), ...range('v', 8, 15)];

/** what a call clobbers: the caller-saved registers (the scratch ones included) */
export const CALLER_SAVED: readonly string[] = [...range('x', 0, 17), ...range('v', 0, 7), ...range('v', 16, 31)];
/** in a function with v128 values, a call clobbers v8-v15 too: the callee preserves only their low halves */
export const CALLER_SAVED_WIDE: readonly string[] = [...CALLER_SAVED, ...CALLEE_SAVED_V];
