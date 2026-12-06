// boundary.ts — how values cross between Wasm's types and the legalized IR's pairs.
//
// Inside the legalized IR an i64 or an f64 is two i32 values, the low word first: (lo, hi), each a signed 32-bit
// number like every i32 of the wasm IR. Outside — the host, the spec runner, other modules, globals, tables — values keep
// the wasm IR's representation (numeric.ts): an i64 is a signed BigInt, an f64 its bit pattern as an unsigned BigInt,
// an f32 its bit pattern as an unsigned number, an i32 a signed number, a reference an object or null. The conversion
// happens at the boundary only:
//
//   - a call into a legalized function from outside (an export, the start function, a call from another instance, an
//     entry of a table) converts its arguments to pairs and its results back (engine.ts, LegalModule.run);
//   - a call out of legalized code to an import or another instance's function converts the other way (ir.ts,
//     callLegal);
//   - a global of type i64 or f64 keeps its Wasm value; global.get_pair and global.set_pair split and join it.
//
// This is the runtime ABI the RV32 backend implements: a 64-bit argument or result takes two consecutive GPRs (low
// word in the lower-numbered register, no even-register alignment); a 64-bit global is 8 bytes little-endian in the
// instance (low word at the lower address); a host function sees ilp32f's convention, which passes i64 and f64 (FLEN
// = 32) in a GPR pair the same way.

import type { ValType } from '../module.ts';

/** the types that are pairs at a stage of legalization ('i64' after the i64 pass, 'f64' too after the f64 pass) */
export type Split = ReadonlySet<string>;

/** the low and high words of a 64-bit value (signed or unsigned BigInt), as signed i32 numbers */
export const lo32 = (x: bigint): number => Number(BigInt.asIntN(32, x));
export const hi32 = (x: bigint): number => Number(BigInt.asIntN(32, x >> 32n));
/** two words to the 64-bit value, as Wasm's i64 (signed) or f64 bits (unsigned) */
export const joinI64 = (lo: number, hi: number): bigint => BigInt.asIntN(64, (BigInt(hi | 0) << 32n) | BigInt(lo >>> 0));
export const joinF64 = (lo: number, hi: number): bigint => BigInt.asUintN(64, (BigInt(hi | 0) << 32n) | BigInt(lo >>> 0));
export const join = (t: string, lo: number, hi: number): bigint => (t === 'i64' ? joinI64(lo, hi) : joinF64(lo, hi));

/** a list of types with each split type replaced by i32, i32 */
export const flatTypes = (types: readonly string[], split: Split): string[] =>
  types.flatMap(t => (split.has(t) ? ['i32', 'i32'] : [t]));

/** Wasm values to the legalized IR's values */
export function toLegal(types: readonly ValType[], values: readonly unknown[], split: Split): unknown[] {
  const out: unknown[] = [];
  types.forEach((t, i) => {
    const x = values[i];
    if (split.has(t)) out.push(lo32(x as bigint), hi32(x as bigint));
    else out.push(x);
  });
  return out;
}

/** the legalized IR's values to Wasm values */
export function fromLegal(types: readonly ValType[], values: readonly unknown[], split: Split): unknown[] {
  const out: unknown[] = [];
  let k = 0;
  for (const t of types) {
    if (split.has(t)) {
      out.push(join(t, values[k] as number, values[k + 1] as number));
      k += 2;
    } else out.push(values[k++]);
  }
  if (k !== values.length) throw new Error(`fromLegal: ${values.length} values for the types [${types.join(' ')}]`);
  return out;
}
