// The benchmark set on the PicoCalc's ESP32-P4 (CTK-007 phases R0 and R3): the n of bench_run for every P4 engine
// (native, WAMR, wasm3, ours), the P4 sizes, and why. The sources are phase 0's (src/*.c); benchmarks.ts holds the
// desktop sizes. The firmware and the driver that run them are in apps/wasm/p4 (README there).
//
// How n was chosen: about 1 s per call natively on the board (gcc -O2 with ESP-IDF 5.4.2's flags, 360 MHz), from a
// calibration run at a small n (CTK-007 diaries 04 and 06). Work is linear in n, but n is an integer, so a benchmark
// whose smallest unit is already long cannot get closer.
//
// P4 sizes (R3): the sources' size macros have `#ifndef` guards, so `defines` below override them for every P4 build
// (the firmware's native objects through firmware/main/p4_sizes.cmake, which `p4.ts sizes` writes from this file; the
// .wasm modules and AOT files of `p4.ts wasm-build`; our images; the host checksums). Without the defines the sources
// build byte-identically to before the guards (CTK-007 scripts/70). matmul, jacobi2d and quicksort now fit the 256 KB L2
// and mandelbrot is short enough for n > 1; sieve (8 MiB) stays the deliberate PSRAM-bound benchmark and binary_trees
// keeps its depth-16 schedule (about 2 MiB of nodes touched).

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
  /** -D overrides of the source's size macros for every P4 build (R3); none: the desktop size. */
  readonly defines?: Readonly<Record<string, number>>;
}

/** The -D flags of a benchmark's P4 size. */
export const p4Defines = (b: P4Benchmark): string[] =>
  Object.entries(b.defines ?? {}).map(([k, v]) => `-D${k}=${v}`);

// Calibration at the desktop sizes (R0, 2026-12-05, firmware p4wasm v0.2.0-13-g9862ad3-dirty, one call each, warm-up 0,
// mcycle at 360 MHz):
// ms per unit of n: fib 21.0, sieve 4275, matmul 8794, nbody 0.1217, mandelbrot 4362, fannkuch 270, sha256 3.68,
// chacha20 1.389, crc32 0.514, quicksort 194, xorshift64 0.0001004, jacobi2d 1110 (n = 1, with the grid's
// initialization), binary_trees 1015.
// Calibration at the P4 sizes (R3, 2026-12-06, firmware p4wasm v0.2.0-62-gad52972-dirty, warm-up 1, median of 3, two
// n each to separate the per-call initialization): matmul 431.7 per product + 17.7, mandelbrot 272.5 per image,
// quicksort 17.30 per sort, jacobi2d 22.35 per step + 24.7 (CTK-007 diary 06).
export const p4Benchmarks: readonly P4Benchmark[] = [
  { name: 'fib', n: 48, result: 'i32', workingSet: 'stack (28 frames)', memory: 'registers',
    why: '21.0 ms per fib(27|28) call: 48 calls are about 1.0 s' },
  { name: 'sieve', n: 1, result: 'i32', workingSet: '8 MiB of flags', memory: 'PSRAM',
    why: 'one 8 Mi sieve takes 4.3 s, already above 1 s: the deliberate PSRAM-bound benchmark (every pass over the ' +
      'flags misses L2)' },
  { name: 'matmul', n: 2, result: 'i32', workingSet: '3 x 72 KiB of doubles', memory: 'L2', defines: { N: 96 },
    why: 'N = 96 (R3): the three matrices nearly fit L2 (8.6 k L2 data misses per call); 432 ms per product of 0.88 M ' +
      'soft-float multiply-adds plus 18 ms of initialization: 2 products are 0.88 s, 3 would be 1.31 s' },
  { name: 'nbody', n: 8000, result: 'i32', workingSet: '5 bodies (280 bytes)', memory: 'registers',
    why: '0.122 ms per step (soft-float f64, sqrt from libm): 8000 steps are about 0.97 s' },
  { name: 'mandelbrot', n: 4, result: 'i32', workingSet: 'none (registers)', memory: 'registers', defines: { W: 64 },
    why: 'W = 64 (R3): 272 ms per 64x64 image of soft-float f64 (a sixteenth of the 256x256 one): 4 images are 1.09 s' },
  { name: 'fannkuch', n: 4, result: 'i32', workingSet: 'three 10-int arrays', memory: 'L1',
    why: '270 ms per fannkuch(9): 4 are about 1.08 s' },
  { name: 'sha256', n: 270, result: 'i32', workingSet: '16 KiB buffer', memory: 'L1',
    why: '3.68 ms per 16 KiB hash: 270 are about 0.99 s' },
  { name: 'chacha20', n: 720, result: 'i32', workingSet: '16 KiB buffer', memory: 'L1',
    why: '1.39 ms per 16 KiB encryption: 720 are about 1.0 s' },
  { name: 'crc32', n: 1950, result: 'i32', workingSet: '16 KiB buffer + 1 KiB table', memory: 'L1',
    why: '0.514 ms per 16 KiB CRC: 1950 are about 1.0 s' },
  { name: 'quicksort', n: 58, result: 'i32', workingSet: '128 KiB of u32', memory: 'L2', defines: { LEN: 32768 },
    why: 'LEN = 32 Ki (R3): the array fits L2 (no L2 data misses); 17.3 ms per sort: 58 sorts are 1.0 s' },
  { name: 'xorshift64', n: 10_000_000, result: 'i64', workingSet: 'none (registers)', memory: 'registers',
    why: '100 ns per 64-bit step (i64 multiply in 32-bit halves): 10 M steps are about 1.0 s' },
  { name: 'jacobi2d', n: 44, result: 'i32', workingSet: '2 x 72 KiB of doubles', memory: 'L2', defines: { N: 96 },
    why: 'N = 96 (R3): both grids fit L2 (no L2 data misses); 22.4 ms per time step (2 x 94 x 94 points) plus 25 ms of ' +
      'initialization: 44 steps are 1.01 s' },
  { name: 'binary_trees', n: 1, result: 'i32', workingSet: '~2 MiB of 8-byte nodes (8 MiB arena)', memory: 'PSRAM',
    why: 'one round of the depth-16 schedule takes 1.0 s: n = 1' },
];
