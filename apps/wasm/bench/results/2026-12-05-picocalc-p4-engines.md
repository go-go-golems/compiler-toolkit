# Wasm engines on the PicoCalc's ESP32-P4 (2026-12-05)

Times are medians in ms at the P4 n of `apps/wasm/bench/p4.ts`; in parentheses the ratio to native (lower is better). Every engine runs phase 0's `.wasm` modules (clang `--target=wasm32 -O2`, unchanged C), on core 1 at 360 MHz; native is gcc -O2 with ESP-IDF's flags, from `apps/wasm/bench/results/2026-12-05-picocalc-p4.json`.

| benchmark | n | native ms | wamr-aot | wamr-interp | wasm3 | checksums |
|---|--:|--:|--:|--:|--:|:-:|
| fib | 48 | 1015.3 | 2963.8 (2.92×) | 26892.8 (26.49×) | 20896.0 (20.58×) | agree |
| sieve | 1 | 4275.3 | 4370.3 (1.02×) | 16814.9 (3.93×) | 10813.2 (2.53×) | agree |
| matmul | 1 | 8794.1 | 11178.9 (1.27×) | 25112.4 (2.86×) | 22180.9 (2.52×) | agree |
| nbody | 8000 | 974.3 | 1055.9 (1.08×) | 1583.0 (1.62×) | 1548.4 (1.59×) | agree |
| mandelbrot | 1 | 4361.3 | 4188.0 (0.96×) | 6562.2 (1.50×) | 6635.3 (1.52×) | agree |
| fannkuch | 4 | 1082.1 | 1871.1 (1.73×) | 30428.4 (28.12×) | 23521.0 (21.74×) | agree |
| sha256 | 270 | 986.0 | 1683.9 (1.71×) | 22565.4 (22.88×) | 16739.7 (16.98×) | agree |
| chacha20 | 720 | 992.1 | 1213.9 (1.22×) | 21335.9 (21.51×) | 12071.9 (12.17×) | agree |
| crc32 | 1950 | 980.2 | 1870.9 (1.91×) | 26691.1 (27.23×) | 16886.6 (17.23×) | agree |
| quicksort | 5 | 970.3 | 2176.0 (2.24×) | 23106.2 (23.81×) | 15305.1 (15.77×) | agree |
| xorshift64 | 10000000 | 1003.6 | 1017.5 (1.01×) | 11721.9 (11.68×) | 6426.6 (6.40×) | agree |
| jacobi2d | 1 | 1109.5 | 1255.5 (1.13×) | 2637.6 (2.38×) | 2362.4 (2.13×) | agree |
| binary_trees | 1 | 1014.8 | 5718.3 (5.63×) | 37664.0 (37.11×) | 27413.0 (27.01×) | agree |
| **geomean ratio** | | 1.00 | **1.58×** (13) | **9.70×** (13) | **7.21×** (13) | |

## Configurations

- **native:** riscv32-esp-elf-gcc 14.2.0 (esp-14.2.0_20241119), ESP-IDF 5.4.2 flags (-march=rv32imafc_zicsr_zifencei_xesppie -mabi=ilp32f -O2 -ffunction-sections -fstrict-volatile-bitfields -fno-jump-tables -fno-tree-switch-conversion -fasynchronous-unwind-tables -std=gnu17) plus -fno-data-sections -fno-tree-loop-distribute-patterns; f64 arithmetic from the P4 ROM's libgcc soft-float, sqrt from newlib's libm.
- **wamr-aot:** WAMR 2.4.6 (tag WAMR-2.4.6, commit 0fa4211) AOT: modules compiled by wamrc (flags below; bounds checks on), loaded by WAMR's ESP-IDF component (build-scripts/esp-idf/wamr, release, sdkconfig.engines) built with ESP-IDF's flags; AOT code in PSRAM (an executable alias, engines.c), linear memory in PSRAM, 64 KB exec-env stack
- **wamr-interp:** WAMR 2.4.6 (tag WAMR-2.4.6, commit 0fa4211) fast interpreter (CONFIG_WAMR_INTERP_FAST, normal loader), the same component and build; linear memory in PSRAM, 64 KB wasm stack
- **wasm3:** wasm3 main 28ecb9a, configured as its ESP-IDF example: -O3 -freorder-blocks -DESP32 -DM3_IN_IRAM, m3_core/m3_exec/m3_compile in IRAM, ESP32 defaults (d_m3MaxFunctionStackHeight 256, d_m3CodePageAlignSize 1024); 64 KB runtime stack; linear memory in PSRAM (malloc)
- **Engines firmware:** p4wasm v0.2.0-14-g72c834c-dirty (ELF sha256 0faf7c50b…), ESP-IDF v5.4.2, built without the native benchmarks.
- **Modules:** Ubuntu clang version 18.1.3 (1ubuntu1), LLD 20.1.5 (/checkout/src/llvm-project/llvm c1118fdbb3024157df7f4cfe765f2b0b4339e8a2) (/home/manuel/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld); wamrc: `wamrc 2.4.6`, `--target=riscv32 --target-abi=ilp32f --cpu=generic-rv32 --cpu-features=+m,+a,+f,+c`.
- **Method:** each engine time is the median of its timed calls of bench_run(n) on core 1, on one instance (loaded and instantiated once per benchmark), measured with mcycle and converted to ms with the measured clock; interrupts stay enabled (the 1 kHz FreeRTOS tick). Calls: wamr-aot 5 timed call(s) after 1 warm-up(s); wamr-interp 1 timed call(s) after 0 warm-up(s); wasm3 1 timed call(s) after 0 warm-up(s); native 5 timed calls after 1 warm-up.
