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
