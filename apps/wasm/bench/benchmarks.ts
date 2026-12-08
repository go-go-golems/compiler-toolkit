// The benchmark set: one entry per src/<name>.c. `n` is the argument of bench_run for the native and compiled-Wasm
// engines, chosen so that one native call takes about 0.5 s on the reference machine (an i7-1165G7; see README.md).
// `nInterp` is a smaller argument for interpreters (apps/wasm's IR interpreter). Every benchmark's work is linear in n.

export type ResultType = 'i32' | 'i64';

export interface Benchmark {
  readonly name: string;
  readonly n: number;
  readonly nInterp: number;
  readonly result: ResultType;
  /** What the benchmark exercises, for the table and the README. */
  readonly exercises: string;
}

export const benchmarks: readonly Benchmark[] = [
  { name: 'fib', n: 1000, nInterp: 10, result: 'i32', exercises: 'calls and returns' },
  { name: 'sieve', n: 32, nInterp: 1, result: 'i32', exercises: 'byte stores, 8 MiB of memory traffic' },
  { name: 'matmul', n: 140, nInterp: 1, result: 'i32', exercises: 'f64 multiply-add, row streaming' },
  { name: 'nbody', n: 11_000_000, nInterp: 100_000, result: 'i32', exercises: 'f64 with sqrt and division' },
  { name: 'mandelbrot', n: 96, nInterp: 2, result: 'i32', exercises: 'f64 loop with a data-dependent exit' },
  { name: 'fannkuch', n: 30, nInterp: 1, result: 'i32', exercises: 'small-array permutations, branches' },
  { name: 'sha256', n: 7500, nInterp: 60, result: 'i32', exercises: 'i32 rotates, shifts, big-endian loads' },
  { name: 'chacha20', n: 22_000, nInterp: 150, result: 'i32', exercises: 'i32 add-rotate-xor in registers' },
  { name: 'crc32', n: 17_000, nInterp: 400, result: 'i32', exercises: 'table lookups in a serial chain' },
  { name: 'quicksort', n: 34, nInterp: 1, result: 'i32', exercises: 'unpredictable branches, swaps' },
  { name: 'xorshift64', n: 200_000_000, nInterp: 4_000_000, result: 'i64', exercises: 'i64 multiply, shift, xor' },
  { name: 'jacobi2d', n: 2250, nInterp: 8, result: 'i32', exercises: 'a 5-point f64 stencil' },
  { name: 'binary_trees', n: 10, nInterp: 1, result: 'i32', exercises: 'bump allocation, pointer chasing' },
];
