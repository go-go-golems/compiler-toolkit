---
Title: 'Diary: rv32 on the board'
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
Summary: "Phase R3 of CTK-007: the P4 runtime and loader in the firmware, board engines for the benchmarks and the spec suite, P4-sized benchmarks, and the first table of our times on the board."
LastUpdated: 2026-12-06T00:01:01.240877852-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32 on the board

The diary of phase R3 of CTK-007: a runtime and loader for the RV32 backend's code images in the P4 firmware, board
engines for the benchmark and spec runners, P4-sized benchmarks, and the first table of our times on the board against
native gcc and WAMR AOT. Kept by the R3 agent in the worktree `compiler-toolkit-wt/rv32-board`, branch
`ctk-007/rv32-board` (from `ed6baf6`, which merges R2's backend and R0's firmware). Steps are chronological (oldest
first), as in diaries 04 and 05.

## Step 1: The brief, what R0 and R2 left, and the design of the runtime

I read the brief, the design doc (sections 5-8), the RV32 runtime ABI reference, the ISA probe reference, diaries 04
(R0, the P4 bring-up) and 05 (R2, the backend), `packages/rv32/README.md`, both AGENTS.md files, and the code the
runtime has to match: the emulator runtime `backend/rv32/emu.ts` (the reference implementation of the runtime side),
`abi.ts`, `module.ts` (the image metadata), `compile.ts`, the spec engine `src/spec/rv32emu.ts`, `packages/rv32`'s
`image.ts` (format and relocator), and R0's firmware (`app_main.c`, `exec.c`, `mmu_grow.c`, `bench.c`, `console.c`,
`engines.c`, the CMake files) and host driver (`host/serial.ts`, `host/p4.ts`). Then I fixed the design below before
writing code.

### Prompt Context
**User prompt (verbatim):** the user's words, as relayed by the coordinator:
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "ik'm going to sleep and was looking for something for you to do wuntil tomorrow  moniing, so do a good job"

**Assistant interpretation:** Do phase R3 of the design (section 8): a runtime and loader in the P4 firmware that
loads, relocates and instantiates images made by `compileRv32Image`, with the ABI's services (memory.grow, tables,
traps with a longjmp-style exit, the stack limit, imports and host functions), code in the executable PSRAM alias,
contexts and the stack in SRAM, linear memory in a fixed-base MMU window; two board engines driven from the host (the
13 benchmarks with checksums, and a spec subset with at least one script per instruction family plus every trap and
linking script); `#ifndef` guards so that `-D` picks P4 sizes, with byte-identical default builds proven; native and
WAMR AOT rerun at those sizes; a results table native / WAMR AOT / ours; our board cycles against the cycle model's
prediction. Overnight, alone, with a shared board: lease discipline, app-only flashing, nothing risky.
**Inferred user intent:** The first real number for the RV32 backend on the target, measured fairly against the two
baselines that matter (gcc and WAMR AOT), plus a calibrated cycle model so that R4's optimizations can be judged
without the board for every step.
**Commit (code):** N/A (design)

### What I did
- Read the documents and code listed above.
- Counted the spec suite's commands per script (wazero v1.9.0's converted v2 suite, 91 scripts without SIMD): the
  board-relevant ones are about 1,500 module instantiations and about 25,000 `assert_return`/`assert_trap` calls; the
  rest (`assert_invalid`, `assert_malformed`) are refused by the host's front end and never reach a runtime.
- Checked `memory_grow.wast`: module 1 grows a `(memory 0)` by 800 pages (to 803 pages, 50 MiB) and expects success.
  The board has 32 MiB of PSRAM, so those two assertions cannot pass on it (a resource limit, which the spec allows
  `memory.grow` to report with -1).
- Checked that ESP-IDF 5.4.2 ships cJSON (`components/json`), and that `packages/rv32`'s CRC-32 is zlib's, which is
  `esp_rom_crc32_le(0, …)` in the ROM.

### Why
- The runtime decisions (who relocates, where things live, how traps unwind, who marshals values) decide the firmware,
  the serial protocol and the host engines at once, so they are fixed first.

### What worked
- N/A (design).

### What didn't work
- N/A.

### What I learned
- R0's console reads lines of up to 4,095 bytes into an 8 KB UART buffer at 115200 baud (about 11 KB/s): enough to
  upload images in base64 lines; a full spec suite is about 2 MB of images and 1.5 MB of call lines, a few minutes, so
  the whole suite may be possible, not only a subset.
- The P4's misaligned-access behaviour is not recorded anywhere I looked (gb-riscv32's platform reference says it was
  not captured). Wasm loads and stores may be misaligned and the backend emits plain `lw`/`sw`/`flw`, so this must be
  probed on the board before any spec script runs.

### What was tricky to build
- N/A (design).

### What warrants a second pair of eyes
- The design choices below, especially the trap path (a longjmp out of compiled code and out of C runtime functions)
  and the decision to keep failed instances allocated until the script ends.

### What should be done in the future
- N/A.

### Code review instructions
- N/A (no code yet).

### Technical details
The design, as fixed before coding:

- **Relocation on the firmware.** The firmware parses the image (header, CRC-32, ABI hash), copies the code into an
  executable arena and applies the relocations itself (a C port of `packages/rv32` `relocate`): `__ctkw_ctx` binds to
  the instance's context, `__ctkw_trap` and the 13 `__ctkw_*` runtime functions to the runtime, the 37 helper names to
  the firmware's own libgcc (ROM soft-float) and newlib libm through a name table. Host-side relocation would need a
  round trip for the address and would be thrown away by R5 (compiling on the P4); firmware-side relocation is what a
  loader reading images from the SD card needs anyway.
- **Instantiation on the firmware, from the image's JSON metadata** (cJSON with its allocations in PSRAM): imports
  checked before anything is allocated, then context, code, function objects, tables, memory, globals, exports,
  segments (Wasm 1.0 and 2.0 semantics, as `emu.ts`), start function. One format, one runtime, usable without a host.
- **Imports by index.** Export names in the spec suite contain spaces and arbitrary UTF-8, which the console's
  tokenizer cannot carry, so the host resolves each import to `instance:export-index` (it compiled both modules and
  has their metadata) and the firmware checks kinds and types (link errors with `emu.ts`'s messages). Calls name an
  export as `#index` (or by name, for use from a terminal). Instance ids are assigned in order, failed instantiations
  included, so the host can predict them.
- **Memory placement.** Contexts (with their function objects and global cells), table objects and small element
  arrays in internal SRAM; code in a 1 MiB PSRAM arena mapped a second time with `esp_mmu_map` (R0's `exec.c`
  mechanism) and synced (`esp_cache_msync` data write-back, instruction invalidate, `fence.i`); linear memories in one
  MMU window reserved at boot (before any `esp_mmu_map` of PSRAM, as R0 requires), each memory a fixed-base slot of it
  (its declared maximum, or its minimum plus 16 pages of headroom), its pages mapped on demand from PSRAM heap blocks
  (one block per instantiation or `memory.grow`, so no 64 KiB is wasted per page as with R0's one-page blocks).
- **Execution.** Every `w` console command runs on a dedicated task on core 1 with a static 64 KiB stack in internal
  RAM; `stackLimit` in every context is the stack's bottom + 16 KiB (C runtime functions, host functions, helpers and
  interrupt frames run below it). An assembly trampoline `ctkw_enter` saves the callee-saved registers, links a jump
  buffer, sets s9/s10/s11 from the function object's context, loads a0-a7/fa0-fa7 and the stack words of the internal
  convention, calls, and stores the result registers and words back.
- **Traps.** `__ctkw_trap` (t6 = code, t5 = element index) restores the innermost `ctkw_enter`'s registers and makes
  it return the code: the longjmp. C runtime functions trap through the same path. Failed instances stay allocated
  until the script ends (`w reset`): Wasm 2.0 keeps the table elements a trapping instantiation already wrote, and
  they point into its code.
- **Host functions** (the spectest module) are function objects whose code is an assembly stub that saves the
  argument registers and calls a C dispatcher with the function object (in t6 by the calling sequence).
- **Two board engines.** A spec engine `src/spec/rv32board.ts` (the logic of `rv32emu.ts` over the serial link) and
  benchmark commands in `p4/host/p4.ts` (compile with `compileRv32Image`, upload, instantiate, `w bench`, checksums
  against the host build at the same sizes, results files like R0's).
- **One firmware for WAMR AOT and ours.** The runtime is in every build; the engines build (no native arrays) gives
  it a large window, and timing WAMR AOT and ours from the same image keeps the comparison fair. Native runs come from
  the native build, at the same P4 sizes.

## Step 2: `#ifndef` guards on the benchmark sizes, with byte-identical default builds

The P4 sizes need the size macros of nine benchmark sources to be overridable with `-D`. I wrapped each in `#ifndef`
with a one-line comment, and proved that a build without overrides is unchanged: every artefact of
`apps/wasm/bench/build.ts` (the `.wasm` modules, the native shared objects and the rest of `bench/out`) and every
benchmark compiled by ESP-IDF's gcc with the firmware's flags hashes the same before and after.

### Evidence and commits
- Commit `1dfca24` — "apps/wasm bench: #ifndef guards on the size macros, so -D picks P4 sizes (CTK-007 R3)": guards in
  `matmul.c` (N), `jacobi2d.c` (N), `quicksort.c` (LEN), `mandelbrot.c` (W), `sieve.c` (SIEVE_SIZE), `binary_trees.c`
  (MAX_DEPTH, ARENA_SIZE), `sha256.c`/`chacha20.c`/`crc32.c` (BUF_SIZE); the script and its output.
- `scripts/70-bench-artefacts.sh DEST`: runs `node bench/build.ts`, copies `bench/out` (67 files), compiles every source
  with `riscv32-esp-elf-gcc` and the firmware's flags (26 files: objects with debug sections stripped, and their
  disassembly), and writes `sha256sum` of all 93 files. Saved as `scripts/70-bench-artefacts.sha256sums`.
- Three runs — before the guards, a second build before the guards (to show the build is reproducible), after the
  guards — gave the same sums file, sha256 `fa5d9a45db635bfe1ecff3d6e5f7ceb781b32958830c1ffae81d172bd657a400`; `cmp`
  of each file pair found no difference. `build.ts` took 3.8 s.

### Noteworthy decisions or failures
- The firmware compiles with `-ggdb`, and an `#ifndef` line moves the line table, so the gcc objects are compared with
  their debug sections stripped (`objcopy --strip-debug`); the code and data sections are what the guards could change.
- The nine sources get guards, not only the four the P4 sizes use: the brief names four overrides, but sieve,
  binary_trees and the buffer sizes may need them later (R4), and each guard is free.

### Remaining requirements and next action
- The runtime (Step 3), then P4 sizes in `bench/p4.ts` and every build.

## Step 3: The runtime in the firmware, the P4 sizes, and the host side of both board engines

I wrote the runtime as designed in Step 1: `apps/wasm/p4/firmware/main/wasmrt.c` (loader, relocator, instantiation,
runtime functions, the spectest instance, console commands, the wasm task) and `wasmrt_asm.S` (the entry trampoline,
the trap exit, the host-function stub), wired into every firmware build. On the host: P4 sizes in every build,
commands for our engine in `p4/host/p4.ts`, a small protocol module `p4/host/wasmrt.ts`, the spec engine
`src/spec/rv32board.ts` (`npm run spec:rv32-board`), and a script comparing the cycle model with the board. Nothing of
this has run yet: the machine was in another agent's timing window (`~/.cache/ctk-timing.active`: "ctk-006 phase3: A/B
native vs steps 9 and 10"), so the firmware build waits.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the runtime, loader and both board engines.
**Inferred user intent:** Our code running on the board, measured the same way as native and WAMR.
**Commit (code):** pending (with the first successful build, Step 4).

### What I did
- `wasmrt_asm.S`: `ctkw_enter(c)` saves ra, s0-s11, fs0-fs11 in a 112-byte frame that is also the jump buffer, links
  it into `ctkw_jb`, reserves the outgoing area (the call's stack words, 16-aligned), loads s9 = the context, s11 =
  membase and s10 = memlimit from it, a0-a7/fa0-fa7 and t6 = the function object, calls, stores the result registers
  and stack words back, and records `sp` drift (`ctkw_sp_delta`, a backend bug if it is not the area). `__ctkw_trap`
  records t6/t5 and restores the innermost frame (the longjmp); `ctkw_trap_c(code, index)` is the same for C.
  `ctkw_host_entry` saves the argument registers and calls `ctkw_host_dispatch(obj, regs, stack)`.
- `wasmrt.c` (about 1,600 lines): image header, bounds, CRC-32 (`esp_rom_crc32_le`) and ABI hash checks; a C port of
  `packages/rv32` `relocate` (all six kinds, words read and written bytewise since RVC leaves instructions 2-aligned);
  binding by name (`__ctkw_ctx`, `__ctkw_trap`, the 13 runtime functions, the 37 helpers from libgcc/libm);
  instantiation from the JSON metadata with cJSON (hooks to PSRAM) in `emu.ts`'s order and with its link-error
  messages and v1/v2 segment semantics; types interned as signature strings (`"iF:i"`) whose index + 1 is the
  canonical type id; the internal calling convention's marshalling (`place`/`unplace`); the spectest instance (id 0);
  commands `w info|reset|up|put|inst|call|get|bench|mem`, executed by a task pinned to core 1 with a static 64 KiB
  stack in internal RAM (`stackLimit` = its bottom + 16 KiB).
- Memories: a window reserved at boot (`wasmrt_reserve`, right after R0's `mmu_reserve`: min(24 MiB, largest free
  block - 4 MiB)); each memory gets a slot (declared maximum up to min + 256 pages; min + 16 pages without a maximum;
  only min when the window is short), its pages come from one PSRAM heap block per instantiation or `memory.grow`,
  mapped with R0's `p4_map_pages`; `w reset` writes back and invalidates, unmaps (new `p4_unmap_pages` in
  `mmu_grow.c`) and frees. Code: a 1 MiB PSRAM arena (physical contiguity checked) mapped a second time with
  `esp_mmu_map`, as R0's `exec.c`.
- `bench/p4.ts`: `defines` per benchmark (matmul `N=96`, jacobi2d `N=96`, quicksort `LEN=32768`, mandelbrot `W=64`)
  with first n estimates (2, 25, 50, 4) from R0's per-unit rates, to be calibrated on the board; `p4Defines(b)`.
- `p4/host/p4.ts`: the defines in `hostChecksum` and `wasm-build` (and the manifest); `sizes [--check]` writes
  `firmware/main/p4_sizes.cmake`, which `main/CMakeLists.txt` includes for the native objects; `suite` refuses a stale
  file, `engines` refuses modules built at other sizes; new commands `ours-build` (compileRv32Image of
  `build/wasm/NAME.wasm`, the very modules WAMR runs), `ours`, `ours-suite`, `ours-report` (native, WAMR AOT and ours
  in ms and Mcycles with geomeans: `<date>-picocalc-p4-ours.{json,md}`).
- `src/spec/rv32board.ts`: `rv32emu.ts`'s logic over the serial link; `main.ts --rv32-board`.
- `scripts/71-model-vs-board.ts`: our images on the cycle model at the P4 n, against an `ours-suite` results file.

### Why
- The host compiles, the board only loads: R5 will move the compiler onto the P4, and the loader is the part that
  stays.

### What worked
- `tsc -p apps/wasm` and `tsc -p apps/wasm/p4` are clean.

### What didn't work
- `p4/tsconfig.json` (bench's settings: `noUncheckedIndexedAccess`) would type-check the whole compiler if `p4.ts`
  imported `compile.ts` statically, and the compiler is not written for that flag. `p4.ts` imports the backend at run
  time through a variable module path, with a small structural type for what it uses.

### What I learned
- ESP-IDF's `idf.py build` runs ninja without `-j` (cores + 2 jobs); to stay at `-j4` the build is configured by
  `idf.py reconfigure` and built with `ninja -j4`.

### What was tricky to build
- Host functions called directly from the host (a spectest `print` exported and invoked) need t6 = the function
  object, as a call through a function object leaves it; `ctkw_enter` got an `obj` field for that.
- Instance ids must be predictable for the host to resolve imports without a round trip: every `w inst` takes an id,
  failed or not.

### What warrants a second pair of eyes
- `wasmrt.c`'s instantiation against `emu.ts`: the order of side effects matters for the v2 scripts that trap during
  instantiation (the elements written before the trap stay).
- The memory window policy (Step 1) when a script declares many memories: later ones get no headroom.

### What should be done in the future
- N/A yet.

### Code review instructions
- Start with `wasmrt_asm.S`, then `wasmrt.c` from `instantiate`; compare with `apps/wasm/src/backend/rv32/emu.ts`
  `instantiate` and `packages/rv32/src/image.ts` `relocate`.

### Technical details
- Console protocol: see `wasmrt.c`'s header comment; replies `#I id us code_bytes ctx_bytes pages`, `#LINK id msg`,
  `#TRAP id code index`, `#ERR id msg`, `#R hex...`, `#TRAP code index`.

## Step 4: First build, board session 1 — misaligned access works, all 13 benchmarks right, v2 spec 50 scripts

The engines firmware built after two compile errors that were real bugs, ran our code on the first try, and gave the
right checksum for all 13 benchmarks at the P4 sizes. The misaligned-access probe settled the open question from Step
1: the P4 does misaligned loads and stores in hardware. The whole v2 spec suite on the board ran at about 8 ms per
command; 50 scripts passed except three assertions with one cause (a `memory.grow` by 306 pages). I broke the
machine-sharing rule once in this step (below) and stopped the spec run when I noticed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Bring the runtime up on the board; probe misaligned access before the spec suite.
**Inferred user intent:** Our code on the target, correct.
**Commit (code):** see Step 5.

### What I did
- Waited for the timing lock (free at 00:36:48), then `scripts/72-r3-firmware.sh engines` (new: `p4.ts sizes --check`,
  `p4.ts wasm-build` at the P4 sizes, `idf.py reconfigure`, `ninja -j4`).
- `p4.ts ours-build`: the 13 images, 152 (fib) to 6,124 (nbody) bytes of code, 3-67 ms to compile each.
- **Board session 1**: lease `rv32-board` 00:38:53-00:45:22. App-flashed the engines build (`idf.py ... app-flash`,
  810,720 bytes at 0x10000; firmware `v0.2.0-61-g1dfca24-dirty`, ELF sha256 `9bb127327…`). Then `w info`, `p4.ts isa`,
  `p4.ts ours fib 2 1 3`, `p4.ts ours-suite --runs 1 --warmup 0 --no-write`, `npm run spec:rv32-board -- v2 i32 traps
  linking`, then the whole v2 suite (stopped after 50 scripts, see below). Released the lease while waiting.

### Why
- The misaligned probe first: the backend emits plain `lw`/`sw`/`flw` for Wasm accesses of any alignment.

### What worked
- `w info` after boot: window `0x4a400000`, 384 pages (24 MiB), arena `0x4bd10000` (1 MiB), ABI hash `0xaa9c120f`,
  204,887 bytes of internal RAM and 30.7 MB of PSRAM free.
- Misaligned access, all 12 probes `ok` on both cores (no trap, right value): `lw`/`lh` at SRAM+1, `lw`/`flw` at
  PSRAM+1, `lw`/`flw` at PSRAM+62 and `lh`/`lhu` at PSRAM+63 (across a 64-byte line), `sw` at SRAM+1, `sw`/`fsw` at
  PSRAM+62 and `sh` at PSRAM+63. No runtime or backend change is needed.
- `ours fib 2 1 3`: `#I 1 2018 152 88 2` (instantiated in 2.0 ms), 14,955,520 cycles = 41.5 ms for n = 2 (R0's
  native rate: 21.0 ms per unit), instret 14,552,953, checksum `0x1aa73281`.
- `ours-suite --runs 1 --warmup 0` (one cold call each, the first n estimates): every checksum = host. ms: fib (48)
  1253.8, sieve (1) 4424.1, matmul (2, N=96) 976.7, nbody (8000) 1016.8, mandelbrot (4, W=64) 1036.4, fannkuch (4)
  1748.5, sha256 (270) 1273.7, chacha20 (720) 1067.8, crc32 (1950) 1648.3, quicksort (50, LEN=32Ki) 1113.4, xorshift64
  (10 M) 1143.0, jacobi2d (25, N=96) 609.8, binary_trees (1) 2371.2.
- Spec v2 on the board: i32 458 passed in 3.6 s, linking 123 in 4.2 s, traps 36 in 1.2 s; then the suite from
  `address` to `memory` (50 scripts) all passed except 3 assertions; `br_table` (huge functions) took 40 s, `f32`,
  `f64`, `*_cmp` and `const` 24-28 s each.

### What didn't work
- First build, two errors of mine caught by `-Werror`:
  `wasmrt.c:713:37: error: '__builtin_memcpy' forming offset [72, 75] is out of the bounds [0, 72] of object 'im' with
  type 'wr_image_t' [-Werror=array-bounds=]` — `image_parse` read 17 header words into a struct of 16 (a real
  overflow); now it reads 16 words into an array and assigns the fields by name. And
  `wasmrt.c:974:22: error: '%s' directive output may be truncated writing up to 95 bytes into a region of size between
  68 and 163 [-Werror=format-truncation=]` — the link-error buffer grew to 400 bytes.
- Spec failures, one cause: `call:359 assert_return: as-memory.grow-value() = [ffffffff], expected [i32:1]`, the same
  at `call_indirect:603` and `local_tee:345` (`as-memory.grow-size(0)`). The functions grow a `(memory 1)` without a
  maximum by 0x132 = 306 pages; the memory's slot had 16 pages of headroom. Fix (built, not yet flashed): a memory that
  outgrows its slot moves to a new slot (`mem_move`: the same physical pages mapped at the new address, every
  context's membase updated). The ABI reference (section on memory growth) allows a runtime to move a memory, because
  compiled code reloads s10/s11 after `memory.grow` and after every call through a function object.
- **Machine sharing, my mistake:** another agent's timing session ("ctk-006 phase3: final table (run.ts)", lock taken
  00:39:46) started 33 s before I started the full v2 run (00:40:19); I had checked the lock before the build at
  00:36, not before the spec run. At about 00:44 I also rebuilt the firmware (an incremental build: one file and the
  link, `ninja -j4`) while the lock was present. When I saw the lock at 00:45:08 I stopped the spec run (`pkill`;
  load average 1.58 then) and released the board. From here on, every heavy step is gated by the wait loop.

### What I learned
- The P4's HP core handles misaligned accesses in hardware, in SRAM and PSRAM and across cache lines; ESP-IDF has no
  misaligned-trap emulation (`panic_arch.c` only names the exception), so this is the hardware.
- The serial link is not the bottleneck: about 8 ms per command, and image uploads (base64 lines of 2,400 bytes) are
  small next to the calls. The whole suite fits a lease.

### What was tricky to build
- Memory slots in one 24 MiB window: generous slots run the window out when a script declares many memories, small
  ones fail growth tests. Moving on demand removes the trade-off for growth (until the window is exhausted, which
  `w reset` per script makes rare).

### What warrants a second pair of eyes
- `mem_move`: write-back and invalidate of the old virtual range before mapping the physical pages at the new one
  (the caches are virtually addressed), then unmapping the old range.

### What should be done in the future
- Finish the v2 suite and run v1 after the fix (next session).

### Code review instructions
- `wasmrt.c` `mem_move` and `__ctkw_memory_grow`.

### Technical details
- Commands: `node --conditions=ctk-source apps/wasm/p4/host/p4.ts ours fib 2 1 3`; `npm run spec:rv32-board -- v2`
  (in `apps/wasm`).
