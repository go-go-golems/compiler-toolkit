# Our RV32 backend after CTK-007 R5 on the PicoCalc's ESP32-P4, against native gcc, WAMR AOT, R3 and R4 (2026-12-06)

Medians of 5 timed calls of bench_run(n) at the P4 n (Mcycles of mcycle at 360 MHz; in parentheses the ratio to native, lower is better). WAMR AOT, R3, R4 and R5 run the same `.wasm` modules, all with bounds checks. Native, WAMR AOT and R3 are R3's measurements (`2026-12-06-picocalc-p4{,-wamr-aot,-ours-runs}.json`), R4 the runs of R4's table (`ttmp/2026/12/05/CTK-007--apps-wasm-an-rv32-backend-for-the-esp32-p4-after-the-x86-64-backend/various/r4-board/s3-366bce6-ours-runs.json`); R5 is the last board session of the R5 diary (compiler at 3e6783a, `ttmp/2026/12/05/CTK-007--apps-wasm-an-rv32-backend-for-the-esp32-p4-after-the-x86-64-backend/various/r5-board/s3-59a87c4-ours-runs.json`).

| benchmark | n | native Mcyc | WAMR AOT Mcyc | R3 ours Mcyc | R4 ours Mcyc | R5 ours Mcyc | R5 / R4 | R5 / WAMR | checksum | all agree |
|---|--:|--:|--:|--:|--:|--:|--:|--:|---|:-:|
| fib | 48 | 365.5 | 1068.3 (2.92x) | 451.4 (1.23x) | 306.7 (0.84x) | 283.7 (0.78x) | 0.925 | 0.27 | `0x8751db89` | yes |
| sieve | 1 | 1538.9 | 1571.4 (1.02x) | 1592.8 (1.03x) | 1566.5 (1.02x) | 1547.0 (1.01x) | 0.988 | 0.98 | `0xe87734a4` | yes |
| matmul | 2 | 317.2 | 395.1 (1.25x) | 351.8 (1.11x) | 315.1 (0.99x) | 310.3 (0.98x) | 0.985 | 0.79 | `0xb99dc787` | yes |
| nbody | 8000 | 350.3 | 380.5 (1.09x) | 365.8 (1.04x) | 357.4 (1.02x) | 354.5 (1.01x) | 0.992 | 0.93 | `0xbe83e3d3` | yes |
| mandelbrot | 4 | 391.0 | 377.6 (0.97x) | 373.1 (0.95x) | 373.5 (0.96x) | 375.4 (0.96x) | 1.005 | 0.99 | `0x183990e8` | yes |
| fannkuch | 4 | 392.3 | 673.5 (1.72x) | 629.4 (1.60x) | 489.5 (1.25x) | 403.2 (1.03x) | 0.824 | 0.60 | `0x3cc59ab9` | yes |
| sha256 | 270 | 355.0 | 606.2 (1.71x) | 458.5 (1.29x) | 335.6 (0.95x) | 315.0 (0.89x) | 0.939 | 0.52 | `0xe27bf5fa` | yes |
| chacha20 | 720 | 357.3 | 437.0 (1.22x) | 384.4 (1.08x) | 362.7 (1.02x) | 354.2 (0.99x) | 0.976 | 0.81 | `0x2e3e109f` | yes |
| crc32 | 1950 | 352.9 | 673.6 (1.91x) | 593.4 (1.68x) | 371.0 (1.05x) | 306.8 (0.87x) | 0.827 | 0.46 | `0xc520b08a` | yes |
| quicksort | 58 | 360.0 | 880.6 (2.45x) | 464.7 (1.29x) | 450.4 (1.25x) | 417.5 (1.16x) | 0.927 | 0.47 | `0xb0909643` | yes |
| xorshift64 | 10000000 | 361.3 | 366.3 (1.01x) | 411.5 (1.14x) | 351.3 (0.97x) | 351.3 (0.97x) | 1.000 | 0.96 | `0x270079154382b90c` | yes |
| jacobi2d | 44 | 363.5 | 422.8 (1.16x) | 380.0 (1.05x) | 366.8 (1.01x) | 363.1 (1.00x) | 0.990 | 0.86 | `0x6cb38568` | yes |
| binary_trees | 1 | 365.4 | 2057.0 (5.63x) | 853.4 (2.34x) | 705.9 (1.93x) | 509.0 (1.39x) | 0.721 | 0.25 | `0x568c4a97` | yes |
| **geomean** (13) | | 1.00 | **1.60x** | **1.25x** | **1.07x** | **0.993x** | **0.927** | **0.62** | | |

R5's changes (CTK-007 diary 08): entry values split at the entry's branch so that base cases run without a frame (wrapsplit.ts); accesses of one block through one address register share s11 + x (nataddr.ts); a check that an earlier fast test of the same register implies is left out, its slow path continuing in a cold copy (emit.ts); three levels of direct recursion inlined (inline.ts); pure values sunk into the edge block that uses them, so that loop increments coalesce (sink.ts); a call-free loop's accesses at invariant base + index through s11 + base made before the loop (natbase.ts).
