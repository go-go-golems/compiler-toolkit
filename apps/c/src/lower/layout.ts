// layout.ts — how a lowered program is laid out, and how its values are typed: the static data's base and the stack's
// size, the module's globals by index (the stack pointer, the heap's base, the five of setjmp and longjmp), the words of
// a jmp_buf (libc/overlay/include/setjmp.h); the mid type and the Wasm type of a C type (`wt`, `vt`); the bits of a
// float constant. Every module of the lowering reads it; so do the API (DATA_BASE) and the setjmp tests (G_JTOK).

import type { MidType, ValType } from '@go-go-golems/ctk-mid';
import { signBit, wasmType } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';

export const DATA_BASE = 1024;
export const STACK_SIZE = 65536;

/** the globals: __stack_pointer, __heap_base, then setjmp/longjmp's in a module that uses them */
export const G_SP = 0;
export const G_HEAP_BASE = 1;
export const G_JTOK = 2; // the token of the activation a longjmp unwinds to; 0 when no longjmp is unwinding
export const G_JSITE = 3; // the landing site: the index of the setjmp in its function
export const G_JVAL = 4; // the value setjmp returns there (never 0)
export const G_JSP = 5; // the stack pointer when the target's setjmp was called
export const G_JCTR = 6; // the last token given to an activation of a function with setjmp
export const SJLJ_GLOBALS = 5;
/** a jmp_buf's words (libc/overlay/include/setjmp.h): the activation's token, the site, the stack pointer */
export const JB_TOKEN = 0,
  JB_SITE = 4,
  JB_SP = 8;

/** the mid type holding a value of C type t: `ptr` for a pointer, and for what is handled by its address (an array, a
   struct, a function) */
export const wt = (t: CType): MidType => (t.k === 'ptr' || t.k === 'array' || t.k === 'struct' || t.k === 'func' ? 'ptr' : (wasmType(t) ?? 'i32'));
/** the Wasm type of a value of C type t, in the module's function types (a pointer is an i32 in wasm32) */
export const vt = (t: CType): ValType => {
  const m = wt(t);
  return m === 'ptr' ? 'i32' : m;
};

// ------------------------------------------------------------------ float constants
/**
 * the bits of a float constant computed at translation time. A NaN is the canonical quiet NaN with the sign sema gave
 * it (types.ts quietNaN: positive when folding made it, as clang folds `0.0f/0.0f`, musl's NAN without __GNUC__)
 */
export function f32Bits(v: number): number {
  if (Number.isNaN(v)) return signBit(v) ? 0xffc00000 : 0x7fc00000;
  const dv = new DataView(new ArrayBuffer(4));
  dv.setFloat32(0, v, true);
  return dv.getUint32(0, true);
}
export function f64Bits(v: number): bigint {
  if (Number.isNaN(v)) return signBit(v) ? 0xfff8000000000000n : 0x7ff8000000000000n;
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, v, true);
  return dv.getBigUint64(0, true);
}
