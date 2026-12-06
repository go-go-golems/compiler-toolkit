// a64/simd.ts — WebAssembly SIMD on AArch64 (NEON): the lowering table, keyed by the Wasm name of an IR value
// (`simdName(v.kind, v.attrs)`, opcodes.ts), as x64/simd.ts is for x86-64. Filled in phase A4; until then the
// selection refuses SIMD modules (UnsupportedError).

import { UnsupportedError } from '../../module.ts';

/** the attributes of a SIMD machine op (a64/ir.ts `vop`) */
export interface SimdAttrs {
  simd: string;
  lane?: number;
  imm?: number;
  lanes?: readonly number[];
  bytes?: readonly number[];
}

/** what a rule emits through */
export interface SimdEmitter {
  /** one instruction */
  i(line: string): void;
  /** load a 16-byte constant of the module into a vector register */
  k(reg: string, bytes: readonly number[]): void;
  /** a fresh local label */
  label(): string;
}

export interface SimdRule {
  /** the result's class: v (v128, f32, f64) or g (i32, i64); default v */
  cls?: 'g' | 'v';
  /** the operand the result is tied to */
  tied?: number;
  /** the result is written before every operand is read */
  early?: boolean;
  emit(e: SimdEmitter, d: string, a: readonly string[], at: SimdAttrs): void;
}

export const SIMD_A64: Record<string, SimdRule> = {};

/** the rule of a SIMD op, or an UnsupportedError */
export function simdRule(simd: string): SimdRule {
  const r = SIMD_A64[simd];
  if (!r) throw new UnsupportedError(`AArch64: SIMD instruction ${simd} is not supported`);
  return r;
}

/** the class and constraints of a SIMD op */
export function simdInfo(simd: string, _at: SimdAttrs): { cls: 'g' | 'v'; tied?: number; early?: boolean } {
  const r = simdRule(simd);
  return { cls: r.cls ?? 'v', tied: r.tied, early: r.early };
}
