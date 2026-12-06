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
- **ISA probe** (reference doc `reference/01-esp32-p4-hp-core-instruction-set-probe.md`): 90 probes per core, both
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
