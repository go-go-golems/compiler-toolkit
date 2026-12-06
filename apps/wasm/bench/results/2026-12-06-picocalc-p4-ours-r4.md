# Our RV32 backend after CTK-007 R4 on the PicoCalc's ESP32-P4, against native gcc, WAMR AOT and R3 (2026-12-06)

Medians of 5 timed calls of bench_run(n) at the P4 n (Mcycles of mcycle at 360 MHz; in parentheses the ratio to native, lower is better). WAMR AOT, R3 and R4 run the same `.wasm` modules, all with bounds checks. Native, WAMR AOT and R3 are R3's measurements (`2026-12-06-picocalc-p4{,-wamr-aot,-ours-runs}.json`); R4 is the last board session of the R4 diary (compiler at 366bce6, `ttmp/2026/12/05/CTK-007--apps-wasm-an-rv32-backend-for-the-esp32-p4-after-the-x86-64-backend/various/r4-board/s3-366bce6-ours-runs.json`).

| benchmark | n | native Mcyc | WAMR AOT Mcyc | R3 ours Mcyc | R4 ours Mcyc | R4 / R3 | R4 / WAMR | checksum | all agree |
|---|--:|--:|--:|--:|--:|--:|--:|---|:-:|
| fib | 48 | 365.5 | 1068.3 (2.92x) | 451.4 (1.23x) | 306.7 (0.84x) | 0.679 | 0.29 | `0x8751db89` | yes |
| sieve | 1 | 1538.9 | 1571.4 (1.02x) | 1592.8 (1.03x) | 1566.5 (1.02x) | 0.984 | 1.00 | `0xe87734a4` | yes |
| matmul | 2 | 317.2 | 395.1 (1.25x) | 351.8 (1.11x) | 315.1 (0.99x) | 0.895 | 0.80 | `0xb99dc787` | yes |
| nbody | 8000 | 350.3 | 380.5 (1.09x) | 365.8 (1.04x) | 357.4 (1.02x) | 0.977 | 0.94 | `0xbe83e3d3` | yes |
| mandelbrot | 4 | 391.0 | 377.6 (0.97x) | 373.1 (0.95x) | 373.5 (0.96x) | 1.001 | 0.99 | `0x183990e8` | yes |
| fannkuch | 4 | 392.3 | 673.5 (1.72x) | 629.4 (1.60x) | 489.5 (1.25x) | 0.778 | 0.73 | `0x3cc59ab9` | yes |
| sha256 | 270 | 355.0 | 606.2 (1.71x) | 458.5 (1.29x) | 335.6 (0.95x) | 0.732 | 0.55 | `0xe27bf5fa` | yes |
| chacha20 | 720 | 357.3 | 437.0 (1.22x) | 384.4 (1.08x) | 362.7 (1.02x) | 0.944 | 0.83 | `0x2e3e109f` | yes |
| crc32 | 1950 | 352.9 | 673.6 (1.91x) | 593.4 (1.68x) | 371.0 (1.05x) | 0.625 | 0.55 | `0xc520b08a` | yes |
| quicksort | 58 | 360.0 | 880.6 (2.45x) | 464.7 (1.29x) | 450.4 (1.25x) | 0.969 | 0.51 | `0xb0909643` | yes |
| xorshift64 | 10000000 | 361.3 | 366.3 (1.01x) | 411.5 (1.14x) | 351.3 (0.97x) | 0.854 | 0.96 | `0x270079154382b90c` | yes |
| jacobi2d | 44 | 363.5 | 422.8 (1.16x) | 380.0 (1.05x) | 366.8 (1.01x) | 0.965 | 0.87 | `0x6cb38568` | yes |
| binary_trees | 1 | 365.4 | 2057.0 (5.63x) | 853.4 (2.34x) | 705.9 (1.93x) | 0.827 | 0.34 | `0x568c4a97` | yes |
| **geomean** (13) | | 1.00 | **1.60x** | **1.25x** | **1.07x** | **0.855** | **0.67** | | |

R4's changes (CTK-007 diary 07): phase 3's IR passes in the RV32 pipeline (unrolling, check merging, loop versioning) with clang's negative-index loops versioned; constant offsets and constant addresses folded into immediates; large constants hoisted out of loops; a local scheduler for load- and mul-use stalls; inlining of small calls and of one level of direct recursion; shrink-wrapped base cases; stores of 0 from x0.
