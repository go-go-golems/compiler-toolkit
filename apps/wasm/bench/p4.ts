// The benchmark set on the PicoCalc's ESP32-P4 (CTK-007 phase R0): the n of bench_run for every P4 engine (native,
// WAMR, wasm3, later ours), and why. The sources are phase 0's (src/*.c), unchanged; benchmarks.ts holds the desktop
// sizes. The firmware and the driver that run them are in apps/wasm/p4 (README there).
//
// How n was chosen: about 1 s per call natively on the board (gcc -O2 with ESP-IDF 5.4.2's flags, 360 MHz), from a
// calibration run at a small n (CTK-007 diary 04). Work is linear in n, but n is an integer, so a benchmark whose
// smallest unit is already long cannot get closer.
//
// Working sets are fixed by the sources (#define N 256 and so on, without #ifndef), so the P4 configuration cannot
// shrink them: matmul (1.5 MiB), jacobi2d (4 MiB), quicksort (1 MiB) and binary_trees (about 2 MiB touched of an 8 MiB
// arena) do not fit the 256 KB L2 and measure PSRAM as much as the compiler. Sieve (8 MiB) is the deliberate
// PSRAM-bound one. Making the others fit needs `#ifndef` guards around their size macros (a source change, described
// in the diary), then -D overrides for the P4 builds of both the native code and the .wasm modules.

export type P4Memory = 'registers' | 'L1' | 'L2' | 'PSRAM';

export interface P4Benchmark {
  readonly name: string;
  /** The argument of bench_run on the P4. */
  readonly n: number;
  readonly result: 'i32' | 'i64';
  /** What one call touches, from the source. */
  readonly workingSet: string;
  /** Where that working set lives: registers/stack, L1 D (64 KB), L2 (256 KB), or PSRAM beyond L2. */
  readonly memory: P4Memory;
  /** Why this n. */
  readonly why: string;
}

// Calibration (2026-12-05, firmware p4wasm v0.2.0-13-g9862ad3-dirty, one call each, warm-up 0, mcycle at 360 MHz):
// ms per unit of n: fib 21.0, sieve 4275, matmul 8794, nbody 0.1217, mandelbrot 4362, fannkuch 270, sha256 3.68,
// chacha20 1.389, crc32 0.514, quicksort 194, xorshift64 0.0001004, jacobi2d 1110 (n = 1, with the grid's
// initialization), binary_trees 1015.
export const p4Benchmarks: readonly P4Benchmark[] = [
  { name: 'fib', n: 48, result: 'i32', workingSet: 'stack (28 frames)', memory: 'registers',
    why: '21.0 ms per fib(27|28) call: 48 calls are about 1.0 s' },
  { name: 'sieve', n: 1, result: 'i32', workingSet: '8 MiB of flags', memory: 'PSRAM',
    why: 'one 8 Mi sieve takes 4.3 s, already above 1 s: the deliberate PSRAM-bound benchmark (every pass over the ' +
      'flags misses L2)' },
  { name: 'matmul', n: 1, result: 'i32', workingSet: '3 x 512 KiB of doubles', memory: 'PSRAM',
    why: 'one 256x256 product takes 8.8 s (16.8 M soft-float multiply-adds, B streamed from PSRAM for each row): n ' +
      'cannot go below 1; a P4-sized N (about 96) needs a source change' },
  { name: 'nbody', n: 8000, result: 'i32', workingSet: '5 bodies (280 bytes)', memory: 'registers',
    why: '0.122 ms per step (soft-float f64, sqrt from libm): 8000 steps are about 0.97 s' },
  { name: 'mandelbrot', n: 1, result: 'i32', workingSet: 'none (registers)', memory: 'registers',
    why: 'one 256x256 image takes 4.4 s of soft-float f64: n cannot go below 1' },
  { name: 'fannkuch', n: 4, result: 'i32', workingSet: 'three 10-int arrays', memory: 'L1',
    why: '270 ms per fannkuch(9): 4 are about 1.08 s' },
  { name: 'sha256', n: 270, result: 'i32', workingSet: '16 KiB buffer', memory: 'L1',
    why: '3.68 ms per 16 KiB hash: 270 are about 0.99 s' },
  { name: 'chacha20', n: 720, result: 'i32', workingSet: '16 KiB buffer', memory: 'L1',
    why: '1.39 ms per 16 KiB encryption: 720 are about 1.0 s' },
  { name: 'crc32', n: 1950, result: 'i32', workingSet: '16 KiB buffer + 1 KiB table', memory: 'L1',
    why: '0.514 ms per 16 KiB CRC: 1950 are about 1.0 s' },
  { name: 'quicksort', n: 5, result: 'i32', workingSet: '1 MiB of u32', memory: 'PSRAM',
    why: '194 ms per 256 Ki sort: 5 are about 0.97 s; the array is 4x L2, so the partitions above 256 KB stream ' +
      'from PSRAM' },
  { name: 'xorshift64', n: 10_000_000, result: 'i64', workingSet: 'none (registers)', memory: 'registers',
    why: '100 ns per 64-bit step (i64 multiply in 32-bit halves): 10 M steps are about 1.0 s' },
  { name: 'jacobi2d', n: 1, result: 'i32', workingSet: '2 x 2 MiB of doubles', memory: 'PSRAM',
    why: 'one time step with the 512x512 initialization takes 1.1 s: n = 1' },
  { name: 'binary_trees', n: 1, result: 'i32', workingSet: '~2 MiB of 8-byte nodes (8 MiB arena)', memory: 'PSRAM',
    why: 'one round of the depth-16 schedule takes 1.0 s: n = 1' },
];
