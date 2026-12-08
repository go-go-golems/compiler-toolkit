# Our RV32 backend on the PicoCalc's ESP32-P4, against native gcc and WAMR AOT (2026-12-06)

Times are medians in ms (and Mcycles at the measured 360.00 MHz) of bench_run(n) at the P4 n and size of `apps/wasm/bench/p4.ts`; in parentheses the ratio to native (lower is better). WAMR AOT and ours run the same `.wasm` modules (clang `--target=wasm32 -O2` of the same C at the same `-D` sizes), both with bounds checks.

| benchmark | n | size | native ms | native Mcyc | WAMR AOT ms | WAMR Mcyc | ours ms | ours Mcyc | ours / WAMR | checksum | all agree |
|---|--:|---|--:|--:|--:|--:|--:|--:|--:|---|:-:|
| fib | 48 | — | 1015.3 | 365.5 | 2967.4 (2.92×) | 1068.3 | 1253.8 (1.23×) | 451.4 | 0.42 | `0x8751db89` | yes |
| sieve | 1 | — | 4274.8 | 1538.9 | 4365.1 (1.02×) | 1571.4 | 4424.4 (1.03×) | 1592.8 | 1.01 | `0xe87734a4` | yes |
| matmul | 2 | N=96 | 881.0 | 317.2 | 1097.5 (1.25×) | 395.1 | 977.3 (1.11×) | 351.8 | 0.89 | `0xb99dc787` | yes |
| nbody | 8000 | — | 973.0 | 350.3 | 1057.0 (1.09×) | 380.5 | 1016.2 (1.04×) | 365.8 | 0.96 | `0xbe83e3d3` | yes |
| mandelbrot | 4 | W=64 | 1086.1 | 391.0 | 1048.9 (0.97×) | 377.6 | 1036.4 (0.95×) | 373.1 | 0.99 | `0x183990e8` | yes |
| fannkuch | 4 | — | 1089.8 | 392.3 | 1870.8 (1.72×) | 673.5 | 1748.3 (1.60×) | 629.4 | 0.93 | `0x3cc59ab9` | yes |
| sha256 | 270 | — | 986.0 | 355.0 | 1683.9 (1.71×) | 606.2 | 1273.7 (1.29×) | 458.5 | 0.76 | `0xe27bf5fa` | yes |
| chacha20 | 720 | — | 992.5 | 357.3 | 1214.0 (1.22×) | 437.0 | 1067.7 (1.08×) | 384.4 | 0.88 | `0x2e3e109f` | yes |
| crc32 | 1950 | — | 980.3 | 352.9 | 1871.1 (1.91×) | 673.6 | 1648.3 (1.68×) | 593.4 | 0.88 | `0xc520b08a` | yes |
| quicksort | 58 | LEN=32768 | 1000.0 | 360.0 | 2446.0 (2.45×) | 880.6 | 1290.7 (1.29×) | 464.7 | 0.53 | `0xb0909643` | yes |
| xorshift64 | 10000000 | — | 1003.5 | 361.3 | 1017.4 (1.01×) | 366.3 | 1142.9 (1.14×) | 411.5 | 1.12 | `0x270079154382b90c` | yes |
| jacobi2d | 44 | N=96 | 1009.7 | 363.5 | 1174.4 (1.16×) | 422.8 | 1055.5 (1.05×) | 380.0 | 0.90 | `0x6cb38568` | yes |
| binary_trees | 1 | — | 1015.0 | 365.4 | 5713.9 (5.63×) | 2057.0 | 2370.5 (2.34×) | 853.4 | 0.41 | `0x568c4a97` | yes |
| **geomean** | | | 1.00 | | **1.60×** (13) | | **1.25×** (13) | | **0.79** (13) | | |

## Configurations

- **native:** riscv32-esp-elf-gcc 14.2.0 (esp-14.2.0_20241119), ESP-IDF 5.4.2 flags (-march=rv32imafc_zicsr_zifencei_xesppie -mabi=ilp32f -O2 -ffunction-sections -fstrict-volatile-bitfields -fno-jump-tables -fno-tree-switch-conversion -fasynchronous-unwind-tables -std=gnu17) plus -fno-data-sections -fno-tree-loop-distribute-patterns; f64 arithmetic from the P4 ROM's libgcc soft-float, sqrt from newlib's libm. From `apps/wasm/bench/results/2026-12-06-picocalc-p4.json`.
- **WAMR AOT:** WAMR 2.4.6 (tag WAMR-2.4.6, commit 0fa4211) AOT: modules compiled by wamrc (flags below; bounds checks on), loaded by WAMR's ESP-IDF component (build-scripts/esp-idf/wamr, release, sdkconfig.engines) built with ESP-IDF's flags; AOT code in PSRAM (an executable alias, engines.c), linear memory in PSRAM, 64 KB exec-env stack. From `apps/wasm/bench/results/2026-12-06-picocalc-p4-wamr-aot.json`.
- **ours:** CTK-007's RV32 backend (apps/wasm/src/backend/rv32, compileRv32Image: bounds checks always on, RVC) on the firmware's runtime (wasmrt.c): code in a PSRAM arena behind an executable alias, contexts in SRAM, linear memory in a fixed-base MMU window over PSRAM, f64 helpers from the firmware's libgcc (ROM) and libm. From `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-runs.json`; images: apps/wasm compileRv32Image (backend/rv32), v0.2.0-62-gad52972-dirty.
- **Firmware:** native: p4wasm v0.2.0-62-gad52972-dirty (ELF sha256 aca8a15fd…); WAMR AOT: p4wasm v0.2.0-62-gad52972-dirty (ELF sha256 c55c37721…); ours: p4wasm v0.2.0-62-gad52972-dirty (ELF sha256 c55c37721…).
- **Method:** native: each time is the median of 5 timed calls of bench_run(n) on core 1 after 1 untimed warm-up call(s), measured with mcycle and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick). The benchmarks' static arrays are in PSRAM (mapped at 0x4A000000), behind the 256 KB L2. WAMR AOT: each time is the median of 5 timed calls of bench_run(n) on core 1 after 1 untimed warm-up call(s) on one instance (loaded and instantiated once per benchmark), measured with mcycle and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick). Ours: each time is the median of 5 timed calls of bench_run(n) on core 1 after 1 untimed warm-up call(s) on one instance (uploaded and instantiated once per benchmark, after w reset), measured with mcycle around ctkw_enter and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick).
