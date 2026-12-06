---
Title: 'Diary: P4 bring-up and baselines'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:27:46.556439252-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: P4 bring-up and baselines

This is the diary of the subagent that does phase R0 of CTK-007 on the board: the ISA probe, native P4 baselines of
phase 0's benchmarks, code execution from a loaded image, memory growth through the PSRAM MMU, and (scope extension)
WAMR and wasm3 on the board. It works in the worktree `compiler-toolkit-wt/rv32-p4`, branch `ctk-007/rv32-p4`. Steps
are in chronological order.

## Step 1: The brief, the plan, and what the sources say

I was started as the P4 subagent of CTK-007 with phase R0 minus WAMR and wasm3; while I was reading, the coordinator
extended the scope to WAMR and wasm3 (the user approved the downloads). Before writing code I read the design doc,
phase 0's benchmark suite, gb-riscv32's firmware (partition table, `sdkconfig.defaults`, `image.c`, `console.c`), the
lab's calibration firmware, and the ESP-IDF 5.4.2 sources that decide how the probes can work. This step records what
I found and the plan that follows from it.

### Prompt Context
**User prompt (verbatim):** The user's words, as relayed by the coordinator:
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"
3. "can we start work in parallel?"
4. "make sure the subagents keep diaries as well."
5. (scope extension, relayed mid-task) "go ahead and download WAMR / wasm3"

**Assistant interpretation:** Do phase R0 of the CTK-007 design (section 8) on the PicoCalc's ESP32-P4: probe which
ISA extensions the HP core executes (Zba, Zbb, Zbs, Zicond, Zcb, Zcmp, Zfa, hardware loops) with result checks; run
the thirteen phase-0 benchmarks natively at P4 sizes with checksums equal to a host build; show that a hand-made RV32
function delivered at run time executes from the executable PSRAM alias; find out whether the PSRAM MMU can grow a
memory at a fixed base; then time WAMR (AOT and fast interpreter) and wasm3 on the same benchmarks (sources already
downloaded by the coordinator to `compiler-toolkit-wt/_third_party/`).
**Inferred user intent:** Fix the facts and the numbers to beat on the real target before the RV32 backend is
implemented, so the backend's decisions (extensions, bounds checks, memory growth, loader) rest on measurement.
**Commit (code):** N/A (no code yet)

### What I did
- Read `design-doc/01-…` (sections 2, 4.1, 5, 7, 8), `apps/wasm/bench/{README.md,benchmarks.ts,build.ts,src/*.c}`.
- Read gb-riscv32 `firmware/{partitions.csv,sdkconfig.defaults,CMakeLists.txt,main/CMakeLists.txt,main/image.c,
  main/console.c}`, `tools/gbrv.py` (how the port is opened without resetting the board), `tools/board-lock.sh`.
- Read the lab's `firmware/main/calibrate.c` (cycle counters: `mcycle` 0xB00/0xB80, `minstret` 0xB02/0xB82).
- Read IDF 5.4.2: `soc_caps.h`, `riscv/csr_hwlp.h`, `riscv/vectors.S`, `riscv/vectors_clic.S`,
  `freertos/…/riscv/portasm.S`, `esp_mm/esp_mmu_map.c` and `include/esp_private/esp_mmu_map_private.h`,
  `esp_system/ld/esp32p4/{memory.ld.in,sections.ld.in}`, `esp_system/app.lf`, `tools/cmake/toolchain-esp32p4.cmake`.
- Assembled the hardware-loop mnemonics with the IDF toolchain (`riscv32-esp-elf-as` 2.43.1,
  `-march=rv32imafc_zicsr_zifencei_xesppie`) to learn their encodings: `esp.lp.setupi 0,10,+26` is `0x00a6d02b`,
  `esp.lp.setup 1,a1,+22` is `0x00b5c0ab`, `esp.lp.starti 0,+18` `0x0090002b`, `esp.lp.endi 0,+14` `0x0070102b`,
  `esp.lp.counti 0,10` `0x00a0302b`, `esp.lp.count 1,a1` `0x0005a0ab`. All have the major opcode 0b0101011 (custom-1),
  which IDF's panic handler also uses to recognise them.

### Why
- The probe design depends on how IDF handles illegal instructions (lazy coprocessor enabling), and the benchmark
  build depends on how the sources are written (fixed sizes, their own `memcpy`).

### What worked
- Everything needed is on the machine; the lease was free (`board-lock.sh status` → `free` at 2026-12-05T21:37).

### What didn't work
- N/A.

### What I learned
- **Illegal-instruction handling.** On the P4 (CLIC), an exception jumps to `mtvec[31:6] << 6`; mode bits are 3
  (`MTVEC_MODE_CSR`). IDF's `_panic_handler` first checks for a *disabled coprocessor* (FPU via `mstatus.FS`, PIE,
  hardware loops) and enables it lazily; otherwise it panics. So the probe can catch illegal instructions itself:
  with interrupts masked on one core, point `mtvec` at a 64-byte-aligned handler that records `mcause`/`mtval`/`mepc`
  and resumes at a landing pad; restore `mtvec` afterwards. The FPU must be enabled for the task *before* the probe
  (execute an F instruction through IDF's handler first), or a Zfa probe would trap for the wrong reason.
- **Hardware loops** are a "coprocessor" in IDF's FreeRTOS port: CSR 0x7F1 (`HWLP_STATE`: off/initial/clean/dirty);
  tasks run with it CLEAN, ISRs with it OFF; the six loop CSRs are saved on a switch when the state is DIRTY. Using
  them in a task is legal. `SOC_CPU_HAS_HWLOOP_STATE_BUG`: the state does not become DIRTY after the last instruction
  of a loop, and the port works around it.
- **Benchmark sizes are fixed in the sources** (`#define N 256` etc., no `#ifndef`), so the P4 configuration can only
  choose `n`. Working sets: fib, nbody, mandelbrot, fannkuch, xorshift64 ~0; sha256, chacha20, crc32 16–17 KiB; matmul
  1.5 MiB, jacobi2d 4 MiB, quicksort 1 MiB, sieve 8 MiB, binary_trees an 8 MiB arena (about 2 MiB touched with 8-byte
  nodes). Four of them cannot fit in the 256 KB L2 without a source change (described in a later step).
- **Each source defines `bench_run`, `memcpy`, `memmove`, `memset`** with external linkage, so thirteen of them do not
  link into one image as they are. Plan: compile each into an object, then `objcopy --redefine-sym
  bench_run=bench_run_<name> --localize-symbol=memcpy …` so each keeps its own copies (as its wasm module does).
- **Static arrays need PSRAM.** Their BSS totals about 22.6 MB; internal RAM is 768 KB. They go to `.ext_ram.bss`
  (`CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY`), which is also where Wasm linear memory will live.
- **`esp_mmu_map_reserve_block_with_caps`** (private API) bumps the region's `free_head`; `esp_mmu_map` creates its
  dummy head at `free_head` only when the region's block list is empty. So the reservation is safe only before the
  first `esp_mmu_map` of the PSRAM region (otherwise either side can overlap the other). There is no public API to map
  at a chosen virtual address; `mmu_hal_map_region` (what `s_do_mapping` calls) can.

### What was tricky to build
- N/A (planning step).

### What warrants a second pair of eyes
- The `mtvec` swap: it relies on interrupts being masked on the probing core (`mstatus.MIE = 0`), and on the probe
  functions being leaf assembly that tolerates `t5`/`t6` being clobbered by the handler.

### What should be done in the future
- N/A.

### Code review instructions
- N/A (no code).

### Technical details
- Plan of the firmware (`apps/wasm/p4/firmware/`): a UART console (as gb-riscv32's) with commands `info`, `isa`,
  `bench <name> <n> <warmup> <runs>`, `exec <hex> …` (run-time code), `mmu` (memory growth); each reply ends with
  `#OK <command>` and machine-readable lines start with `#JSON `.
- Host driver (`apps/wasm/p4/host/`): TypeScript, run by node; the port is set up with `stty` and opened with
  `fs` (cdc-acm raises DTR and RTS together on open, which the CH343's auto-reset circuit ignores).

## Step 2: The p4wasm firmware and its host driver, and four build failures

I wrote the firmware (`apps/wasm/p4/firmware`, ESP-IDF project `p4wasm`) and the host driver (`apps/wasm/p4/host`,
TypeScript run by node, no packages). The firmware has a console with `info`, `isa`, `bench`, `exec` and `mmu`; the
benchmarks are phase 0's C sources compiled with IDF's flags. Getting it to link took four fixes, each recorded below;
the last one (a benchmark's `memset` compiled into a call to itself) would have crashed sieve on the board.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the R0 firmware: ISA probe, native benchmarks, run-time code, MMU growth.
**Inferred user intent:** One firmware that measures everything R0 needs, reproducibly from the repository.
**Commit (code):** see Step 3 (one commit for the firmware, driver, results and docs).

### What I did
- `firmware/partitions.csv` and `firmware/sdkconfig.defaults`: copies of gb-riscv32's (`diff` against the originals:
  identical; the partition table is the factory one, so `/files` survives).
- `main/CMakeLists.txt`: the thirteen benchmarks as CMake OBJECT libraries created *after* `idf_component_register`
  (IDF sets its compile options per directory there, so they inherit them), each post-processed by objcopy
  (`--redefine-sym bench_run=bench_run_<name>`, `--localize-symbol=memcpy/memmove/memset`,
  `--rename-section .bss=p4bench`) and added to the component as external objects.
- `main/isa_probe.{S,c}` (Step 3), `main/bench.c`, `main/exec.c`, `main/mmu_grow.c`, `main/app_main.c` (console,
  a worker task on core 1 with 32 KB of stack, `info` with the measured clock), `main/console.c` (gb-riscv32's).
- `host/serial.ts` (stty + non-blocking `fs`), `host/p4.ts` (commands `info`, `cmd`, `isa`, `exec`, `mmu`, `bench`,
  `suite`, `host-checksums`), `apps/wasm/bench/p4.ts` (the P4 configuration), `apps/wasm/p4/tsconfig.json`
  (`tsc -p apps/wasm/p4`: no errors).
- Ticket scripts `40-isa-probe-encodings.sh` (encodings from the assembler) and `41-isa-probe-verify.sh`
  (disassembles the probe object with every extension enabled; every `.insn` shows as its intended mnemonic).

### Why
- Objcopy instead of `-D` renames: GCC emits calls to the real symbol names for loops it recognises, so each benchmark
  must keep its own `memcpy`/`memset` under those names, local to its object, as its wasm module does.
- A fixed-address section instead of `.ext_ram.bss`: it keeps `sdkconfig.defaults` byte-identical to gb-riscv32's
  and exercises the same MMU mechanism as the memory-growth test.

### What worked
- `idf.py -B build -D P4_NATIVE_BENCH=ON build` → `build exit 0`; `p4wasm.bin` 335,680 bytes; `p4bench` at
  `0x4a000000`, 0x168c590 bytes (23.6 MB); the trap handler `isa_trap_entry` at `0x4ff02100` (IRAM).
- The benchmark objects get IDF's flags (from the compile command): `-march=rv32imafc_zicsr_zifencei_xesppie
  -mabi=ilp32f -ffunction-sections -fdata-sections -Wall -Werror=all … -O2 -fstrict-volatile-bitfields
  -fasynchronous-unwind-tables -fno-jump-tables -fno-tree-switch-conversion -std=gnu17`, then mine.
- f64 helpers resolve to the P4 ROM (`__adddf3` at `0x4fc00868`, `__muldf3` `0x4fc008a4`, `__divdf3` `0x4fc00784`):
  the ROM's libgcc soft-float. `sqrt` is newlib's (`w_sqrt.o` wrapper → `e_sqrt.o`).

### What didn't work
1. `idf.py -B build build` →
   `sha256.c:63:53: error: array subscript 16384 is outside array bounds of 'uint8_t[16384]' [-Werror=array-bounds=]`.
   A GCC 14 false positive (`pad[k] = k < rest ? msg[i + k] : 0`). Fix: `-Wno-error=array-bounds` for the benchmark
   objects (the warning stays visible). Codegen is unchanged by it.
2. Link: `ld: section .flash.text VMA [48000040,4802267f] overlaps section .flash_rodata_dummy VMA [48000020,4803001f]`.
   I first blamed `CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY` (which I had added) and replaced `.ext_ram.bss` by the
   fixed-address section `p4bench`; the error stayed (also with `-D P4_NATIVE_BENCH=OFF`). Comparing with
   gb-riscv32's ELF (`objdump -h`: its `.flash.text` starts at `0x48000020`) showed the real cause: the `.balign 64`
   of my trap handler raised `.flash.text`'s alignment, moving its start to `0x48000040`, and IDF's XIP-from-PSRAM
   linker script then reports the overlap with its dummy section. Fix: the handler lives in `.iram1.p4_isa_trap`; no
   64-byte alignment in `.text`. (So `.ext_ram.bss` was never the problem; I kept `p4bench` anyway, see Why.)
3. The orphan section is placed with a warning per object (`ld: warning: orphan section 'p4bench' from
   'libmain.a(bench_fib.o)' being placed in section 'p4bench'`; IDF links with `--orphan-handling=warn`). Expected.
4. **A recursion that would have crashed the board.** `objdump -dr bench_*.o` showed one `memset` call in *every*
   benchmark object: GCC 14 at -O2 compiles `bench.h`'s byte loop in `memset` into a call to `memset` — after the
   objcopy localization, a call to itself. sieve, sha256 and matmul also had loops turned into `memset` calls. Fix:
   `-fno-tree-loop-distribute-patterns` for the benchmark objects; afterwards no object calls `memset`/`memcpy`/
   `memmove` (only `__adddf3`, `__muldf3`, `__subdf3`, `__divdf3`, `__gtdf2`, `__floatunsidf`, `sqrt`).

### What I learned
- clang does not turn a function named `memset` into a call to itself; GCC 14 does. A freestanding benchmark that
  defines its own `memset` needs `-fno-tree-loop-distribute-patterns` (or `-ffreestanding` is not enough).
- In ESP-IDF's XIP-from-PSRAM layout, `.flash.text` must start at `0x48000020`; any input section with alignment > 32
  bytes in `.text` breaks the link with a misleading message.

### What was tricky to build
- The boot order: `esp_mmu_map_reserve_block_with_caps` only works before the first `esp_mmu_map` of the PSRAM region,
  so `app_main` calls `bench_init` (reserve and map the 23.6 MB of arrays at `0x4A000000`), then `mmu_reserve` (the
  growth window), then `exec_init` (which calls `esp_mmu_map`). `bench_init` checks that IDF's free virtual range
  starts at or below `0x4A000000` and fills any gap with a reservation first.

### What warrants a second pair of eyes
- `p4_map_pages` (mmu_grow.c) calls `mmu_hal_map_region` directly, inside `spi_flash_disable_interrupts_caches_and_
  other_cpu()`, as `esp_mmu_map`'s `s_do_mapping` does; the IDF driver's block list does not know these pages. Nothing
  else in this firmware maps PSRAM after boot except `exec_init`'s `esp_mmu_map`, which lands after both reservations.

### What should be done in the future
- A source change for P4-sized working sets (see Step 4).

### Code review instructions
- `apps/wasm/p4/firmware/main/CMakeLists.txt`, `bench.c` (`bench_init`), `mmu_grow.c` (`p4_map_pages`).
- Build: `source ~/esp/esp-idf-5.4.2/export.sh; idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build build`;
  check the calls: `for f in apps/wasm/p4/firmware/build/esp-idf/main/bench_*.o; do riscv32-esp-elf-objdump -dr $f |
  grep R_RISCV_CALL; done`.

### Technical details
- Benchmark objects' extra flags: `-O2 -fno-data-sections -Wno-error=array-bounds -fno-tree-loop-distribute-patterns`.
- `-fno-data-sections` puts each benchmark's arrays in one `.bss`, which objcopy renames; small variables (≤ 8 bytes,
  `.sbss`) such as `arena_top` stay in internal RAM.

## Step 3: Board session 1 — ISA probe, run-time code, memory growth, native baselines

The first board session ran everything: the ISA probe on both cores, two hand-made functions from the executable PSRAM
alias, the memory-growth test, a calibration of every benchmark, and the native suite. Everything worked on the first
flash; all thirteen checksums equal the host build's.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Measure on the board.
**Inferred user intent:** Facts and baselines for the RV32 backend.
**Commit (code):** (this step's commit; hash in Step 4)

### What I did
- Lease: `board-lock.sh acquire p4-wasm 2` → `acquired by p4-wasm` at **2026-12-05T21:58:20-05:00**; released
  (`released by p4-wasm`) at **2026-12-05T22:03:00-05:00**.
- `idf.py -B build -p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00 app-flash` → `Chip is ESP32-P4
  (revision v1.3)`, `Wrote 335184 bytes (181195 compressed) at 0x00010000 in 4.3 seconds`, `Hash of data verified.`
- `node apps/wasm/p4/host/p4.ts info`: `cpu_hz 360000000`, measured `359999005` (core 0) and `359999615` (core 1),
  L2 262144 bytes, 64-byte lines, PSRAM 33554432 bytes at 200 MHz, XIP true, PSRAM heap free 9.55 MB.
- `bench list`: arrays `mapped`, base `0x4a000000`, 23,658,496 bytes, physical `0x00060000`. `mmu info`: window
  `0x4b690000` (4 MB), and IDF's PSRAM region has one mapped block, the exec page at `0x4ba90000`.
- `p4.ts isa --out apps/wasm/p4/build/isa-1.jsonl`, `p4.ts exec`, `p4.ts mmu`, a calibration loop (`bench NAME n 0 1`
  for each), then `p4.ts suite --runs 5 --warmup 1`.

### Why
- One session for everything keeps the lease short (under five minutes).

### What worked
- **ISA probe** (reference doc `reference/03-esp32-p4-hp-core-instruction-set-probe.md`): 90 probes per core, both
  cores identical. Illegal (`mcause 0x30000002`, `mtval` = the instruction): all of Zba, Zbb, Zbs, Zbc, Zbkb, Zicond,
  Zfa, Zfhmin. Executed with the right result: all of Zcb (11) and Zcmp (4), `amoadd.w`, the four hardware-loop setups
  (10, 7, 5, 4 iterations as asked). `jvt` reads 0. `misa = 0x40901125`. Hardware loop: 2008 cycles for 1000
  iterations of a 2-instruction body, against 4009 with `addi` + `bnez`.
- **Run-time code** (`p4.ts exec`): `call-out: 40 bytes, f(10, 5) = 36 and 36 (expected 36): ok; cycles first 469,
  second 42; cache sync 4301` and `rvc-loop: 12 bytes, f(100, 0) = 5050 and 5050 (expected 5050): ok; cycles first
  545, second 370; cache sync 4260`. The code page is at `0x4ba90000` (heap block `0x49700000`, paddr `0x01700000`).
- **Memory growth** (`p4.ts mmu`): `{"mmu_grow":1,…,"base":"0x4b690000","cycles_per_page":39621,"bad_words":0,
  "mmu_agrees":true}`, then 4 pages (35017 cycles/page), then 16 (56439 cycles/page), every earlier page intact;
  the window's page 3 read back through its heap address (`alias_bad_words 0`); the 16 physical pages are not
  contiguous (`0x01720000`, `0x01740000`, … stride 128 KB), the window is.
- **Native suite**: `apps/wasm/bench/results/2026-12-05-picocalc-p4.{json,md}`; every checksum `= host`; spread
  between runs ≤ 0.1 % (max−min) except mandelbrot (0.06 %).

### What didn't work
- The first `info` reply was preceded by `#ERR unknown command: ÿ` — a 0xFF byte left in the UART from boot; harmless.
- `p4.ts suite` named its files by the UTC date (`2026-12-06-…`); renamed to the local date (`2026-12-05`, as phase 0
  does) and fixed the driver (`getFullYear()…`). The firmware string says `-dirty`: it was built from this working
  tree before the commit; no firmware source changed between the build and the commit (only a comment in the
  project's top `CMakeLists.txt`).

### What I learned
- Calibration (ms per unit of n): fib 21.0, sieve 4275, matmul 8794, nbody 0.122, mandelbrot 4362, fannkuch 270,
  sha256 3.68, chacha20 1.39, crc32 0.514, quicksort 194, xorshift64 0.0001, jacobi2d 1110 (n = 1), binary_trees 1015.
- f64 is expensive: one mandelbrot image (≈ 9 M f64 ops) takes 4.4 s, one 256³ matmul 8.8 s.
- Growing by one 64 KB page costs 35–56 k cycles (≈ 0.1–0.16 ms) here, most of it the 64 KB heap allocation and the
  cache write-back of its heap address; the MMU write itself is a few register stores.

### What was tricky to build
- N/A (it worked first time; see Step 2 for the build).

### What warrants a second pair of eyes
- Interrupts stay enabled during the timed calls (1 kHz tick on core 1). The run-to-run spread is ≤ 0.1 %.
- `l1d_miss`/`l2d_miss` in the JSON are the cache controller's "miss" counters, which count stall cycles (GBRV-007),
  not misses.

### What should be done in the future
- Physical pages for memory growth should come from a dedicated pool: 64 KB-aligned heap allocations waste the
  64 KB between them (stride 128 KB above).

### Code review instructions
- `node apps/wasm/p4/host/p4.ts isa|exec|mmu|suite` with the lease held.

### Technical details
- Native times (median of 5, ms): fib 1015.3, sieve 4275.3, matmul 8794.1, nbody 974.3, mandelbrot 4361.3,
  fannkuch 1082.1, sha256 986.0, chacha20 992.1, crc32 980.2, quicksort 970.3, xorshift64 1003.6, jacobi2d 1109.5,
  binary_trees 1014.8.

## Step 4: The engines build — WAMR (AOT, fast interpreter) and wasm3 on the P4, designed and written

With the native baselines committed (`72c834c`), I started the scope extension: WAMR and wasm3 on the board, as columns
next to native. I read WAMR's ESP-IDF component and platform layer and wasm3's ESP-IDF example, and wrote a second
configuration of the same firmware (`-D P4_ENGINES=ON -D P4_NATIVE_BENCH=OFF`), its wasm3 component, the `engine`
console command, and the host commands that build the modules and run and report the engines. Two things in WAMR's
ESP-IDF port needed working around without changing WAMR: no executable heap on the P4 with our sdkconfig, and linear
memories that may land in internal RAM.

### Prompt Context
**User prompt (verbatim):** "go ahead and download WAMR / wasm3" (relayed by the coordinator; see Step 1).
**Assistant interpretation:** Time WAMR AOT, WAMR's fast interpreter and wasm3 on the P4 at the same n as native, with
checksums, ratios and a geomean.
**Inferred user intent:** Know where native, an LLVM-based Wasm AOT and interpreters stand on the board before the RV32
backend is written: the bar the backend must clear (design doc: "geomean at or below WAMR AOT's").
**Commit (code):** pending (Step 5).

### What I did
- Read `_third_party/wamr-2.4.6/build-scripts/esp-idf/wamr/{CMakeLists.txt,Kconfig}`,
  `core/shared/platform/esp-idf/espidf_memmap.c`, `core/iwasm/common/wasm_memory.c` (linear memory allocation),
  `core/iwasm/aot/aot_loader.c` (code allocation, cache flushes), `core/iwasm/aot/arch/aot_reloc_riscv.c` (the soft-float
  helpers `__adddf3`… it resolves), and `_third_party/wasm3/platforms/embedded/esp32-idf/main/{CMakeLists.txt,linker.lf}`,
  `source/m3_config_platforms.h`, `source/wasm3.h`.
- `firmware/CMakeLists.txt`: `P4_ENGINES` adds `EXTRA_COMPONENT_DIRS` = WAMR's `build-scripts/esp-idf` and our
  `firmware/engines`; `WAMR_ROOT`/`WASM3_ROOT` default to `../../../../../_third_party/…` (the worktrees' shared directory).
- `firmware/sdkconfig.engines`: WAMR release build, AOT + fast interpreter, normal loader, no WASI/pthread/builtin libc.
- `firmware/engines/wasm3/{CMakeLists.txt,linker.lf}`: wasm3's 14 core sources (not the WASI/libc/tracer APIs) with its
  example's flags (`-O3 -freorder-blocks -DESP32 -DM3_IN_IRAM`) and IRAM placement of m3_core/m3_exec/m3_compile.
- `firmware/main/engines.c`: `engine list` and `engine ENGINE NAME N [W [R]]`; modules embedded with
  `target_add_binary_data` from `apps/wasm/p4/build/wasm`; worker stack 64 KB in this build.
- `host/p4.ts`: `wasm-build` (phase 0's wasm flags from build.ts + wamrc → `apps/wasm/p4/build/wasm`, `manifest.json`),
  `engine`, `engines --engine E` (→ `results/<date>-picocalc-p4-<engine>.json`) and `engines-report` (native + engines,
  ratios, geomean → `results/<date>-picocalc-p4-engines.{json,md}`). `tsc -p apps/wasm/p4`: no errors.

### Why
- **A separate build.** The native benchmarks' arrays take 23.6 MB of the 32 MB PSRAM at a fixed address; the largest
  free PSRAM block left is 9.18 MB (`info`: `psram_largest 9175040`), too tight for sieve's or binary_trees' 8 MiB linear
  memory plus the engine's own allocations. So the engines firmware leaves the native benchmarks out; the native column
  comes from Step 3's run of the native firmware.
- **Executable memory.** WAMR's port allocates AOT code with `heap_caps_malloc(MALLOC_CAP_EXEC)`, and the P4 has no
  executable heap with `CONFIG_ESP_SYSTEM_PMP_IDRAM_SPLIT=y` (`components/heap/port/esp32p4/memory_layout.c`: `MALLOC_CAP_EXEC`
  only `#ifndef CONFIG_ESP_SYSTEM_PMP_IDRAM_SPLIT`; our sdkconfig.h has it `1`). Rather than change the memory protection
  or WAMR, the link wraps `os_mmap`, `os_munmap` and `os_icache_flush` (`-Wl,--wrap=`): executable mappings come from a
  1 MB PSRAM arena mapped a second time with `esp_mmu_map` (exec.c's mechanism, which Step 3 showed executes), and the
  icache flush (empty in WAMR's port) writes back the data caches and invalidates the instruction caches. AOT code then
  runs from PSRAM through the caches, like the native code (XIP) and like our compiler's code will.
- **Linear memory in PSRAM.** Without help, WAMR maps a linear memory with `os_mmap` → `heap_caps_malloc(MALLOC_CAP_8BIT)`,
  which takes internal RAM when it fits (fib's small memory would). Building WAMR with `WASM_MEM_ALLOC_WITH_USAGE=1` (a
  compile definition on its component) and passing our allocator (`Alloc_With_Allocator`) lets `Alloc_For_LinearMemory`
  go to `heap_caps_aligned_alloc(16, size, MALLOC_CAP_SPIRAM)`; everything else uses `malloc`, as wasm3 does (ESP-IDF:
  above 4 KB to PSRAM, `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL=4096`).
- **Embedding.** Modules are a few KB; embedding avoids a transfer protocol. They are copied to a PSRAM buffer before
  loading, because both runtimes may write into the buffer they load (WAMR's `wasm_runtime_load` documents it).

### What worked
- N/A yet (nothing built; see Step 5).

### What didn't work
- `pgrep -fa 'bench/[r]un.ts|bench-[n]ative|bench-[w]azero'` at 22:11 and 22:12 showed a phase 0 timing run in another
  worktree (`node apps/wasm/bench/run.ts --no-build --engines native,native-novec,wazero-compiler …` and its
  `bench-native`), so I did not build wamrc or the firmware; a background `until ! pgrep …` waits for it to end.

### What I learned
- wasm3 at `28ecb9a` has a newer API than the released 0.5: `m3_GetMemory` takes the module, not the runtime, and
  `m3_LoadModule` owns the module even when it fails.
- WAMR's allocator callbacks change signature with `WASM_MEM_ALLOC_WITH_USAGE`: `malloc(usage, size)`,
  `realloc(usage, full_size_mmaped, ptr, size)`, `free(usage, ptr)`; the header types them as `void *`, so the build flag
  and the callbacks must agree.

### What was tricky to build
- Deciding where the engines' memory goes so the comparison is fair: linear memory in PSRAM for every engine (as the
  native arrays), small runtime structures where malloc puts them for both runtimes.

### What warrants a second pair of eyes
- The `--wrap` of `os_mmap`: every *executable* mapping WAMR asks for comes from a bump arena that is reset only when all
  its blocks are returned. One module is loaded at a time here, so that holds.

### What should be done in the future
- N/A.

### Code review instructions
- `apps/wasm/p4/firmware/main/engines.c` (top comment), `firmware/main/CMakeLists.txt` (`P4_ENGINES`),
  `firmware/engines/wasm3/`, `firmware/sdkconfig.engines`, `host/p4.ts` (`wasm-build`, `engines`, `engines-report`).

### Technical details
- WAMR 2.4.6: tag `WAMR-2.4.6`, commit `0fa4211`; wasm3: `main` at `28ecb9a` ("Implement Atomics"). Neither is modified
  or committed; both live in `~/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/`.

> **Note (Step 4, added later the same evening):** the coordinator added a rule while I waited: before each heavy host
> step (a full ESP-IDF build, building wamrc), also wait while `~/.cache/ctk-timing.active` exists, because the x86-64
> agent times benchmarks as separate `bench-native` calls with gaps that a process check alone can miss. Check right
> before each heavy step. My wait loop is now
> `until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f 'bench/[r]un.ts|bench-[n]ative|bench-[w]azero' >/dev/null; do sleep 15; done`.
> Board work (flash, serial) is not affected.

## Step 5: wamrc, the modules, the engines firmware — and a pthread assert in WAMR

wamrc built against the system LLVM 18 in 16 s; the thirteen modules compiled to `.wasm` and `.aot`. The engines
firmware took three builds (two CMake mistakes), then crashed on the board on its first WAMR call: WAMR's ESP-IDF port
calls `pthread_self()`, which asserts in a plain FreeRTOS task. wasm3 ran on that firmware already. The fix (engine
jobs on a pthread pinned to core 1) is written; its build waits for an x86-64 timing session to finish.

### Prompt Context
**User prompt (verbatim):** see Step 4.
**Assistant interpretation:** Build and bring up the engines.
**Inferred user intent:** WAMR and wasm3 columns.
**Commit (code):** pending.

### What I did
- Timing check (`~/.cache/ctk-timing.active` absent, no timing process) at 22:30, then in `_third_party/wamr-2.4.6/
  wamr-compiler/build`: `nice -n 10 cmake .. -G Ninja -DWAMR_BUILD_WITH_CUSTOM_LLVM=1 -DLLVM_DIR=/usr/lib/llvm-18/lib/
  cmake/llvm -DCMAKE_BUILD_TYPE=Release` → exit 0; `nice -n 10 ninja -j4` → exit 0, `wall 15.66 s`, `wamrc 2.4.6`.
- `node apps/wasm/p4/host/p4.ts wasm-build`: 13 modules, 357 (fib) to 2564 (nbody) bytes of wasm, 880 to 8316 bytes of
  AOT; `apps/wasm/p4/build/wasm/manifest.json` records clang, rust-lld, the flags and wamrc's.
- wamrc options (from `wamrc --help`): `--opt-level` default 3, `--size-level` default 3, `--bounds-checks` on by default
  on a 32-bit target (software checks), `--stack-bounds-checks` follows `--bounds-checks`. I pass only
  `--target=riscv32 --target-abi=ilp32f --cpu=generic-rv32 --cpu-features=+m,+a,+f,+c`.
- Engines firmware: `idf.py -B build-engines -D P4_ENGINES=ON -D P4_NATIVE_BENCH=OFF -D SDKCONFIG=$PWD/build-engines/
  sdkconfig -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.engines" build` (each time after the timing check).
- Lease `acquired by p4-wasm` **22:33:59**; app-flash (`Wrote 748144 bytes … Hash of data verified.`); `info`:
  internal free 242,191 bytes, PSRAM free 31.8 MB (largest block 31.46 MB); `engine list` showed all 13 modules and
  `arena ESP_OK`. Boot: AOT arena at `0x4a410000` (heap block `0x480d0000`). Lease released **22:39:00** to rebuild.
- Lease acquired **22:39:12** for wasm3 checks on the same firmware at small n; released **22:39:28**.

### Why
- The small-n wasm3 checks used the wait for the build window to find wasm3 problems early (function stack height,
  memory); board work is not covered by the timing rule.

### What worked
- The engines build links with the wraps in place: `objdump -d` shows calls only to `__wrap_os_mmap` (2 sites),
  `__wrap_os_munmap` (5), `__wrap_os_icache_flush` (1), none to the unwrapped functions. The partition table binary is
  identical to the native build's (`cmp`). `.iram0.text` 166,686 bytes (wasm3's core in IRAM).
- Effective flags (compile_commands.json): WAMR gets `-O3 -DNDEBUG` from its `CMAKE_BUILD_TYPE Release` *before* IDF's
  `-O2`, so WAMR is compiled at **-O2**; wasm3 gets IDF's `-O2` then its own `-O3`, so **-O3**.
- wasm3 at small n, one call each (cycles): fib n=1 124.6 M, nbody n=100 7.15 M, sha256 n=1 25.1 M, chacha20 n=1 9.20 M,
  crc32 n=1 5.97 M, xorshift64 n=1000 0.235 M, fannkuch n=1 2116.6 M (checksum `0x91ce352d`, as native), quicksort n=1
  1102.1 M (`0x8629aebf`, as native). Linear memory at `0x481e0818` (PSRAM), 128 KiB for the small modules, 1.125 MiB
  for quicksort. Against native's calibration: fib 16.5×, fannkuch 21.8×, quicksort 15.8×.

### What didn't work
1. First configure: `CMake Error at main/CMakeLists.txt:52 (target_compile_definitions): Cannot specify compile
   definitions for target "__idf_wamr" which is not built by this project.` — main's CMakeLists runs before WAMR's
   component is created. Fix: set `WASM_MEM_ALLOC_WITH_USAGE=1` on WAMR's target in the project CMakeLists after
   `project()`.
2. Second build: `engines.c:39:10: fatal error: platform_api_vmcore.h: No such file or directory` and `However, wamr
   component(s) is not in the requirements list of "main".` — IDF's early expansion runs component CMakeLists in script
   mode without the project's `-D` cache variables, so `if(P4_ENGINES)` was false there and `wamr`/`wasm3` were not
   requirements. Fix: the project CMakeLists sets a build property (`idf_build_set_property(P4_ENGINES 1)`, before
   `project()`), which the early expansion sees through IDF's build-properties file; main reads it with
   `idf_build_get_property`.
3. **Board: the first WAMR call aborted and the chip reset.** `node apps/wasm/p4/host/p4.ts engine wamr-aot fib 2 1 2` →
   `assert failed: pthread_self pthread.c:583 (false && "Failed to find current thread ID!")`, then
   `rst:0xc (SW_CPU_RESET)`. Backtrace (addr2line): `pthread_self` ← `wasm_exec_env_set_thread_info`
   (wasm_exec_env.c:286) ← `aot_call_function` (aot_runtime.c:2614) ← `run_wamr` (engines.c) ← `worker` (app_main.c).
   ESP-IDF's `pthread_self()` asserts in a task that its pthread layer did not create. Fix: every `engine` command now
   runs on a pthread created with `esp_pthread_set_cfg` (core 1, 64 KB internal stack, priority 5) and joined; the JSON's
   `core` is now read with `esp_cpu_get_core_id()` instead of being printed as 1. The worker task's stack is back to
   32 KB. The board recovered by itself (software reset), no power cycle needed.
4. The rebuild with the fix waits: at 22:39 the marker `~/.cache/ctk-timing.active` (created 22:34) and an x86-64 run
   (`node bench/run.ts --no-build --only fib,matmul,chacha20,jacobi2d,binary_trees --engines native,native-novec,
   wazero-compiler …`) were active.

### What I learned
- WAMR's ESP-IDF port needs to be called from a pthread, not from a bare FreeRTOS task (its product-mini example runs
  everything in a pthread, which hides this).
- The interpreters are 16–22× native on the P4 at these sizes, so one call of the whole suite takes about 8 minutes per
  interpreter: interpreters get 1 timed call (no warm-up) to fit the 30-minute lease.

### What was tricky to build
- Getting a variable into IDF's early expansion: only build properties make it there.

### What warrants a second pair of eyes
- The pthread is created per command; `esp_pthread_set_cfg` sets the configuration for the calling (console) task's
  future pthreads only.

### What should be done in the future
- N/A.

### Code review instructions
- `firmware/CMakeLists.txt` (build property, WAMR define after `project()`), `firmware/main/engines.c`
  (`on_core1_pthread`).

### Technical details
- Small-n wasm3 checksums for the host comparison later: fib n=1 `0xffe65144`, nbody n=100 `0xa0b6744d`, sha256 n=1
  `0x7482bb00`, chacha20 n=1 `0xf1efdce5`, crc32 n=1 `0xd373ff2d`, xorshift64 n=1000 `0x9bcd876b886f36e3`.

## Step 6: Board session 3 — WAMR AOT, WAMR fast interpreter and wasm3 at the P4 n

With engine calls on a pthread, all three engines ran every benchmark at the same n as native, and every checksum
equals the host build's. Geometric mean of the ratio to native: **WAMR AOT 1.58×**, wasm3 7.21×, WAMR fast
interpreter 9.70×. The bar for our RV32 backend (design: "at or below WAMR AOT's") is therefore 1.58× native on this
set. The interpreters were faster than I estimated (the f64 benchmarks spend their time in the same soft-float helpers
as native), so the whole session took 12 minutes.

### Prompt Context
**User prompt (verbatim):** see Step 4.
**Assistant interpretation:** Measure the engines; report ratios and the geomean.
**Inferred user intent:** The competitor's numbers on the real board.
**Commit (code):** see the commit after this step.

### What I did
- Timing check clear at 22:40:02; engines build (pthread fix) → `build exit 0`.
- Lease `acquired by p4-wasm` **22:40:17**; app-flash → `Wrote 753440 bytes (374485 compressed) at 0x00010000`,
  `Hash of data verified.` Firmware `v0.2.0-14-g72c834c-dirty`, ELF sha256 `0faf7c50b…`.
- Smoke test, fib n=1 (1 warm-up, 2 runs), cycles: wamr-aot 17,668,301; wamr-interp 160,387,025; wasm3 125,200,910;
  all checksum `0xffe65144` (the same as wasm3's at n=1 in Step 5).
- `p4.ts engines --engine wamr-aot --runs 5 --warmup 1` (22:40–22:44:50), then `--engine wasm3 --runs 1 --warmup 0`
  (to 22:47:58) and `--engine wamr-interp --runs 1 --warmup 0` (to 22:52:12). Lease `released by p4-wasm` **22:52:27**.
- `p4.ts engines-report` → `apps/wasm/bench/results/2026-12-05-picocalc-p4-engines.{json,md}`.

### Why
- One timed call for the interpreters: I estimated about 8 minutes per interpreter call of the suite from the small-n
  checks (16–22×), which with a warm-up and several runs would not fit a lease. They turned out faster (3–4 minutes);
  more runs would fit next time.

### What worked
| benchmark | n | native ms | wamr-aot | wamr-interp | wasm3 |
|---|--:|--:|--:|--:|--:|
| fib | 48 | 1015.3 | 2963.8 (2.92×) | 26892.8 (26.49×) | 20896.0 (20.58×) |
| sieve | 1 | 4275.3 | 4370.3 (1.02×) | 16814.9 (3.93×) | 10813.2 (2.53×) |
| matmul | 1 | 8794.1 | 11178.9 (1.27×) | 25112.4 (2.86×) | 22180.9 (2.52×) |
| nbody | 8000 | 974.3 | 1055.9 (1.08×) | 1583.0 (1.62×) | 1548.4 (1.59×) |
| mandelbrot | 1 | 4361.3 | 4188.0 (0.96×) | 6562.2 (1.50×) | 6635.3 (1.52×) |
| fannkuch | 4 | 1082.1 | 1871.1 (1.73×) | 30428.4 (28.12×) | 23521.0 (21.74×) |
| sha256 | 270 | 986.0 | 1683.9 (1.71×) | 22565.4 (22.88×) | 16739.7 (16.98×) |
| chacha20 | 720 | 992.1 | 1213.9 (1.22×) | 21335.9 (21.51×) | 12071.9 (12.17×) |
| crc32 | 1950 | 980.2 | 1870.9 (1.91×) | 26691.1 (27.23×) | 16886.6 (17.23×) |
| quicksort | 5 | 970.3 | 2176.0 (2.24×) | 23106.2 (23.81×) | 15305.1 (15.77×) |
| xorshift64 | 10000000 | 1003.6 | 1017.5 (1.01×) | 11721.9 (11.68×) | 6426.6 (6.40×) |
| jacobi2d | 1 | 1109.5 | 1255.5 (1.13×) | 2637.6 (2.38×) | 2362.4 (2.13×) |
| binary_trees | 1 | 1014.8 | 5718.3 (5.63×) | 37664.0 (37.11×) | 27413.0 (27.01×) |
| **geomean** | | 1.00 | **1.58×** | **9.70×** | **7.21×** |

- AOT run-to-run spread (max−min over median) ≤ 0.24 % (fib), most ≤ 0.03 %. AOT load 146–2422 µs (nbody's 8 KB
  module the longest), instantiation 30–65 µs; AOT code 304 (fib) to 5752 (nbody) bytes in the arena; the cache sync
  of the arena after loading ≈ 4,650 cycles.
- Linear memories (wasm3's report, which is the module's initial memory): 128 KiB for the small modules, sieve and
  binary_trees 8.125 MiB, jacobi2d 4.125 MiB, matmul 1.625 MiB, quicksort 1.125 MiB — all at `0x481d0020`/`0x481e0818`
  (PSRAM). Internal RAM free during runs: 184–236 KB.

### What didn't work
- The WAMR rows' `memory_bytes` read 65,536 for every module, sieve included: I computed pages × 65,536, but WAMR shrinks a
  memory that never grows to one "page" of the size it needs (`wasm_runtime.c`, `num_bytes_per_page = heap_size`).
  Fixed in engines.c (pages × `wasm_memory_get_bytes_per_page`) and built (`engines build exit 0`), not flashed: the
  committed results were measured with the firmware before this one-line fix, and their WAMR `memory_bytes` are wrong
  (metadata only; timings unaffected).
- The report generator first described every engine with the AOT runs' method (5 runs, 1 warm-up); it now states each
  engine's calls. The AOT results file's `config` text referred to "`wamrc_flags`"; I changed it to "flags below" by
  `sed` (a description, not a measurement).

### What I learned
- **WAMR AOT is close to native where the time goes to soft-float helpers or PSRAM** (mandelbrot 0.96×, xorshift64
  1.01×, sieve 1.02×, nbody 1.08×, jacobi2d 1.13×) and **far from it on call-heavy and byte-loop code**: binary_trees
  5.63×, fib 2.92×, quicksort 2.24×, crc32 1.91×, fannkuch 1.73×, sha256 1.71×. Unverified hypothesis: per-call costs
  (WAMR AOT passes the exec env to every function and, with bounds checks on, checks the native stack at entry) and
  per-access bounds checks. Disassembling `binary_trees.aot` and `fib.aot` is the next step to know.
- mandelbrot is faster under WAMR AOT than native gcc -O2: LLVM's code around the same soft-float calls is better than
  GCC's here.
- wasm3 beats WAMR's fast interpreter on every benchmark but mandelbrot, by 1.0–1.8×.

### What was tricky to build
- N/A (the run itself was routine).

### What warrants a second pair of eyes
- The interpreters' times are single calls (no warm-up). wasm3 compiles functions lazily, so its first call includes
  compilation; at 1.5–37 s per call that is noise, but it is not identical to the AOT method.
- Native and engines ran on two different firmware images (the native arrays leave no room for the engines). Same
  sdkconfig, partition table, clock (360.00 MHz measured in both), and code from PSRAM in both.

### What should be done in the future
- Disassemble WAMR's AOT for binary_trees and fib (`wamrc --format=object` or objdump of the AOT's text) to see where the
  2.9–5.6× goes; that tells the RV32 backend where WAMR is beatable.
- Rerun the interpreters with a warm-up and 3 runs (about 25 minutes of board time for both).

### Code review instructions
- `apps/wasm/bench/results/2026-12-05-picocalc-p4-engines.md` (the table), the per-engine JSON files next to it.
- Reproduce: `ttmp/.../scripts/42-build-wamrc.sh`, `ttmp/.../scripts/43-engines-firmware.sh --flash` (with the lease),
  then the `p4.ts engines …` commands listed at the end of script 43.

### Technical details
- Engine configurations are in the report's "Configurations" section and in each JSON's `config` and `modules` fields
  (clang 18.1.3, rust-lld 20.1.5, `wamrc 2.4.6 --target=riscv32 --target-abi=ilp32f --cpu=generic-rv32
  --cpu-features=+m,+a,+f,+c`, opt level 3, size level 3, bounds checks and stack bounds checks on).

## Step 7: Where WAMR AOT loses on calls, the source change the P4 sizes need, and corrections

A host-only look at WAMR's AOT code for fib explains most of its 2.9×: every Wasm call goes through a stack-checking
wrapper and is followed by an exception-flag test. This step also writes down the benchmark-source change that P4-sized
working sets need (promised in Step 2), and corrects two earlier entries.

### Prompt Context
**User prompt (verbatim):** see Step 1 and Step 4.
**Assistant interpretation:** Close R0's open items in the diary.
**Inferred user intent:** A complete hand-off.
**Commit (code):** N/A (diary only; committed with this entry).

### What I did
- `wamrc --target=riscv32 --target-abi=ilp32f --cpu=generic-rv32 --cpu-features=+m,+a,+f,+c --format=object -o
  fib-aot.o apps/wasm/p4/build/wasm/fib.wasm` (scratch directory), then `riscv32-esp-elf-objdump -d -M no-aliases` and
  `objdump -r`.

### What I learned
- **WAMR AOT's per-call cost** (fib, `aot_func#1` / `aot_func_internal#1`): each function has a wrapper `aot_func#N`
  that saves `ra`, loads the callee's frame size from `aot_stack_sizes` (`lui`+`lw`), compares `sp` minus it against
  `exec_env->native_stack_boundary` (`lw a4,16(a0)`, two `bltu`), and tail-jumps (`auipc`+`jalr`) to
  `aot_func_internal#N`; recursive calls target the wrapper (`R_RISCV_CALL_PLT aot_func#1`). After every call the
  caller reloads the module instance's exception flag (`lbu a1,104(s3)`) and branches. The exec env travels in `a0`
  through every call. That is about 10 extra instructions and two extra branches per call, which matches fib (2.92×)
  and binary_trees (5.63×, the most call-heavy) being the worst ratios. Our backend can avoid most of it: a stack check
  in the prologue only where the frame is large or the function recursive, no exception flag (traps unwind), and the
  instance in a reserved register.
- **The working-set limitation** (Step 2's "see Step 4" meant this step): the benchmark sources fix their sizes
  (`#define N 256` in matmul.c, the 8 Mi flags of sieve.c, jacobi2d's 512×512 grid, quicksort's 256 Ki elements,
  binary_trees' 8 MiB arena), without `#ifndef`. On the P4 only sieve should be PSRAM-bound; matmul (1.5 MiB),
  jacobi2d (4 MiB), quicksort (1 MiB) and binary_trees (~2 MiB touched) also exceed the 256 KB L2, and matmul (8.8 s)
  and mandelbrot (4.4 s, no memory at all: soft-float) cannot get near 1 s at n = 1. The change (not made: the sources
  are not mine to edit) is `#ifndef N` / `#define N 256` / `#endif` guards (and the same for sieve's, jacobi2d's,
  quicksort's and binary_trees' size macros, and mandelbrot's image size), then P4 builds with `-D` overrides for both
  the native objects (firmware CMake) and the `.wasm` modules (`p4.ts wasm-build`), recorded in `apps/wasm/bench/p4.ts`.
  Sizes that fit L2: matmul N = 96 (3 × 72 KiB), jacobi2d 128×128 (2 × 128 KiB), quicksort 32 Ki elements (128 KiB),
  binary_trees depth ≤ 12; mandelbrot 64×64 for about 0.27 s per call.

### Corrections
> **Note on Step 1 (added in Step 7):** Step 1 planned the benchmarks' static arrays in `.ext_ram.bss` through
> `CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY`. That plan was replaced in Step 2 by the fixed-address section
> `p4bench` mapped by bench.c; sdkconfig.defaults stayed identical to gb-riscv32's. Whether `.ext_ram.bss` works with
> XIP from PSRAM was not tested (the link error then blamed on it had another cause, Step 2).
>
> **Note on Step 2 (added in Step 7):** "A source change for P4-sized working sets (see Step 4)" — it is described in
> Step 7, not Step 4.

### What should be done in the future
- The `#ifndef` guards in the benchmark sources (owner of `apps/wasm/bench/src`), then P4-sized runs of native and
  engines.
- Interpreters with warm-up and 3 runs.

### Remaining requirements and next action
- R0 as briefed is complete: ISA probe + reference doc, native baselines, run-time code, memory growth, WAMR AOT/interp
  and wasm3 columns. No board incident needing a power cycle; the one crash (Step 5) reset itself.

> **Note on Step 7 (added right after it):** "jacobi2d 128×128 (2 × 128 KiB)" is 256 KiB, the whole L2, so it does not
> fit; 96×96 (2 × 72 KiB) does. The other sizes stand (matmul N = 96 is 216 KiB, tight).

> **Note (coordinator, 2026-12-06):** on the R3 branch the ISA probe reference was renumbered from `reference/01-esp32-p4-hp-core-instruction-set-probe.md` to `reference/03-…` (01 is the legalization reference, 02 the RV32 runtime ABI); the links in this diary were updated to the new name (1a4fe9b). No other change to this diary.
