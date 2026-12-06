---
Title: 'Diary: rv32 backend'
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
Summary: "Phase R2 of CTK-007: RV32 selection, allocation, frames, emission, code images, an emulator runtime and a third spec engine."
LastUpdated: 2026-12-05T22:49:20.917752575-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32 backend

The diary of phase R2 of CTK-007: instruction selection, register allocation, frames, layout and emission for
RV32IMFC, code images, a runtime for `packages/rv32`'s emulator, and a spec engine that runs every spec module on that
emulator. Kept by the R2 agent in the worktree `compiler-toolkit-wt/rv32-backend`, branch `ctk-007/rv32-backend`
(from `ctk-006/wasm` at `d477c00`). Steps are chronological (oldest first).

## Step 1: The brief, what exists, and the design of the backend

I read the brief, the design doc, the three earlier CTK-007 diaries, the legalization reference, CTK-006's native ABI
reference and x86-64 diary, and the code the backend builds on (the shared allocator, edges and layout; the x86-64
selection, emission and module emitter; the `wasm-rv32` IR; the spec runner and native engine; `packages/rv32`'s
assembler, emulator and images). Then I fixed the design below before writing code, and answered one question with
the toolchain: every helper the legalization table names exists in ESP-IDF 5.4.2's libgcc or newlib libm.

### Prompt Context
**User prompts (verbatim), as relayed by the main agent:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"
3. "make sure the subagents keep diaries as well."

Asked whether to start RV32 now or optimize x86-64 first, the user answered: "Both in parallel (Recommended)".

**Assistant interpretation:** Build phase R2 of the design doc: wasm → bounds checks → RV32 legalization → RV32
selection (`tk.lower`) → the shared allocator with an RV32 target → layout → emission through `packages/rv32` → a code
image; a runtime for the emulator; a third spec engine whose counts must equal the interpreter's (v1 18,830, v2
27,343 passed, 0 failed); a subset in `npm test`; benchmarks on the cycle model if context allows. Another agent
changes the x86-64 backend and the allocator at the same time, so shared files get additions only.
**Inferred user intent:** An RV32 backend that is correct on the whole spec suite before any tuning, so that R3 (the
board) and R4 (quality) start from a verified base.
**Commit (code):** N/A (design)

### What I did
- Read: the design doc (§4, §5), diaries 02 (packages/rv32) and 03 (legalization), the legalization reference,
  CTK-006's `reference/02-the-native-runtime-abi.md` and `log/03-diary-x86-64-backend.md`; `apps/wasm/src/backend/`
  (`common/{target,regalloc,edges,layout}.ts`, `x64/{ir,target,select,emit,module}.ts`, `abi.ts`, `compile.ts`,
  `legalize.ts`); `src/rv32/{ir,legalize,engine,boundary,helpers}.ts`; `src/ir.ts`, `src/runtime.ts`,
  `src/spec/{main,runner,native}.ts`; `packages/rv32/src/{emu,asm,image,isa}.ts` and its README; the toolkit's
  `lower.ts` and `b.branch`.
- Linked a C file that takes the address of every helper in `src/rv32/helpers.ts` (37 symbols) with ESP-IDF 5.4.2's
  gcc 14.2 (`-O2 -march=rv32imafc_zicsr_zifencei -mabi=ilp32f -nostdlib … -lm -lgcc`, newlib's libm for the ABI).

### Why
- The register convention, the context layout, the call sequence through function objects and the trap path decide
  selection, emission and the runtime at once, so they are fixed first.

### What worked
- libgcc (`lib/gcc/riscv32-esp-elf/14.2.0/rv32imafc_zicsr_zifencei/ilp32f/libgcc.a`) provides all 32 libgcc helpers
  of the table, including `__clzsi2`, `__ctzsi2`, `__popcountsi2` (`__clzsi2` uses `__clz_tab`, 256 bytes of rodata)
  and the whole soft-fp set; newlib's `libm.a` provides `sqrt`, `floor`, `ceil`, `trunc`, `nearbyint`. Linked:
  16,448 bytes of text, 524 of rodata, 4 of bss.

### What didn't work
- The first link failed:
  ```
  libm.a(libm_a-w_sqrt.o): in function `sqrt':
  …/newlib/libm/math/w_sqrt.c:63:(.text+0x44): undefined reference to `__errno'
  collect2: error: ld returned 1 exit status
  ```
  newlib's `sqrt` is a wrapper that sets `errno` for a negative operand (and returns a NaN). The firmware gets
  `__errno` from newlib's libc; the emulator's helper library defines `int *__errno(void)` over a static int.
- My first shell loop did not split the symbol list (zsh does not word-split `$S`); `${=S}` does.

### What I learned
- `tk.lower` accepts a case that returns an existing target value (it only records the mapping), so a `proj` can be
  lowered to a value made by the tuple's case.
- The emulator's ilp32f checks treat s9-s11 as callee-saved; with pinned registers that the memory-grow path reloads,
  the checks need an exception list (an addition to `packages/rv32`).
- The emulator has no way to unwind its checked frames after a trap (the "longjmp"); also an addition.

### What was tricky to build
- N/A (design).

### What warrants a second pair of eyes
- The decisions below, especially the call sequence through function objects and the bounds-check sequences.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
The design, as fixed before coding (the reference doc "The RV32 runtime ABI" will hold the final version):

- **Pipeline** (`backend/rv32/compile.ts`, no node APIs): decode, validate, translate; `boundsChecks` (always: no guard
  region); `legalize` (`src/rv32`); selection with `tk.lower(WasmRv32, RV32)`; per function `splitCriticalEdges`,
  `allocate(fn, rv32Target)`, emission to `packages/rv32` `Inst` lines; `assemble` of all functions; a code image
  whose metadata blob describes the module.
- **Registers.** s11 = linear memory's base, s10 = `memsize - 7` (0 when memsize < 8), s9 = the context; all three
  pinned. t5 and t6 are the emitter's scratch (t6 also carries the trap code into the trap entry), ft11 the float
  scratch. Allocatable: a0-a7, t0-t4, s0-s8 (22) and fa0-fa7, ft0-ft10, fs0-fs11 (31). ra, sp, gp, tp are not
  allocated.
- **Internal convention:** ilp32f's assignment over the legalized (flattened) values: i32 and references in a0-a7,
  f32 in fa0-fa7, the rest in 4-byte stack words; results the same way (overflowing results are written by the
  callee into the caller's outgoing area). So a helper call is an ordinary call of an external symbol.
- **Function objects and cross-instance calls:** `{code, ctx, typeid, array, instance, type}`, 4 bytes each. A call
  through a function object (an import or `call_indirect`) loads s9 from the object and s11/s10 from that context,
  calls, then restores its own s9 (an absolute `__ctkw_ctx` relocation: one image is one instance, as one shared
  object is on x86-64) and reloads s10/s11. Every memory-grow call reloads s10/s11 after it, so the pinned registers
  are always current within an instance.
- **Bounds checks** (`mem.check` from CTK-006's pass): k = 0: `bgeu i, s10, slow`; 0 < k ≤ 2047 and k ≤ min - 8:
  `addi t6, s10, -k; bgeu i, t6, slow`; else an exact inline test against `memsize`. The slow path (out of line)
  loads `memsize` and tests `i + k + n ≤ memsize` exactly, then continues or traps. A constant address whose access
  ends below the memory's declared minimum needs no check. Selection refuses an access that no `mem.check` covers.
- **Traps:** a check branches to a per-function stub `li t6, code; tail __ctkw_trap`. The runtime's trap entry (an
  emulator hook) stops the machine; the engine unwinds (the longjmp).
- **Frames:** one `addi sp, sp, -F` (F 16-aligned), ra and used callee-saved registers at the top, spill slots, the
  outgoing area at sp. Functions that call, or whose frame exceeds 1 KiB, compare the new sp with the context's stack
  limit and trap with "call stack exhausted".
- **The emulator runtime:** one `Machine` per script holds every instance (as one host process does natively):
  images loaded at their own addresses, contexts, tables, function objects and memories in emulator memory, the
  libgcc/libm helper library at a fixed address, and the runtime functions (`memory.grow`, tables, bulk memory, the
  trap entry, host functions) as hooks. Instantiation follows `runtime.ts` (link checks, segments, start).

## Step 2: The whole backend, the emulator runtime and the third spec engine: both suites pass

I wrote the backend in one pass, in the order of the pipeline: the machine IR (`backend/rv32/ir.ts`), the target for
the shared allocator (`target.ts`), selection (`select.ts`), emission (`emit.ts`), the module emitter and the image's
metadata (`module.ts`), the driver (`compile.ts`); then the helper library (`tools/rv32-helpers.ts`, generating
`helpers-lib.ts`), the emulator runtime (`emu.ts`) and the engine (`src/spec/rv32emu.ts`, `npm run spec:rv32-emu`).
The first full run gave the interpreter's counts on both suites: v1 18,830 passed, v2 27,343 passed, 0 failed.

Because a first run that passes everything can also mean an engine that checks nothing, I broke the backend on
purpose twice (an `xor` emitted as `or`; every bounds check dropped) and both were caught: the first by the
arithmetic scripts, the second by the emulator itself, whose memory regions are exactly as large as the Wasm memory.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build order items 1-5 of the brief: the pipeline, the register convention and frames,
selection, the emulator runtime, the third spec engine with the interpreter's counts as the exit criterion.
**Inferred user intent:** A verified RV32 code generator to build R3 (the board) and R4 (quality) on.
**Commit (code):** e82d43b — "packages/rv32: pinned registers, unwind, unmap and resize for the Wasm runtime"; b887cde — "apps/wasm: an RV32 backend, an emulator runtime and the spec suite on it (spec:rv32-emu)"

### What I did
- `backend/rv32/emit.ts`: the frame (outgoing words | saved ra, s0-s8, fs0-fs11 that are used | spill slots, padded
  to 16), the prologue's stack check (functions that call, or whose frame is larger than 1 KiB: `lw t6,
  stackLimit(s9); addi sp,sp,-F; bltu sp,t6,trap9`), every op as an instruction or a fixed sequence, edge copies with
  `sequentialize` (t6 and ft11 as scratch), branches with inversion, forwarding of empty jump blocks, jump tables for
  `switch` (`lla` + table of labels), cold code at the end: slow paths of bounds checks, the element traps of
  `call_indirect`, and one stub per trap code (`li t6, code; tail __ctkw_trap`).
- `backend/rv32/module.ts`: per function `splitCriticalEdges`, `allocate(f, rv32Target)`, `emitFunction`; then
  `assemble` (RVC on) and `imageOf` with an ABI hash and the module's description as JSON metadata (types, imports,
  functions and symbols, tables, memory, globals with constant expressions, exports, segments in base64, start, the
  context offsets). No node APIs (a small base64 coder instead of `Buffer`).
- `backend/rv32/compile.ts`: decode → validate → translate → `ir.apply(boundsChecks)` → `legalize` → `makeSelect`
  → `emitModule`. The bounds checks are applied before the RV32 legalization, so `i64.load`/`f64.load` are checked as
  8-byte accesses before they become `pair.load`; selection refuses a load or store without a covering check in its
  block (it throws), so a missing check cannot reach the emulator silently.
- `tools/rv32-helpers.ts`: links the 37 helpers with ESP-IDF's gcc against libgcc and newlib libm at 0x40800000 and
  writes `src/backend/rv32/helpers-lib.ts` (16,972 bytes + 4 of bss, base64, and every symbol's address). Tests and the
  spec engine need no toolchain.
- `backend/rv32/emu.ts` (`EmuRuntime`): one Machine per script with the ilp32f checks on and s9-s11 pinned; heap,
  stack, hooks, helper library, images, memories (see Technical details); the runtime functions (`memory.grow`,
  `memory.fill/copy/init`, `data.drop`, `table.*`, `elem.drop`) and the trap entry as hooks; host functions as function
  objects whose code is a hook; instantiation as `runtime.ts` does it (link errors, globals, v1 and v2 segment
  semantics, start); `call(f, bits)` from the host.
- `src/spec/rv32emu.ts`: the engine, modelled on `native.ts` (values as bits, `resultMatches` copied) but in-process.
  `main.ts` gets `--rv32-emu`, `package.json` the script `spec:rv32-emu` and the dependency `@go-go-golems/rv32`
  (the lockfile's `apps/wasm` entry edited by hand to match; `npm ls` shows it deduped to the workspace package).
- `packages/rv32`: `Machine` gets `pinned`, `depth`, `unwind(depth)`, `unmap(region)`, `resize(region, size)` (all
  additions; README row updated) and a test.
- Script `scripts/60-rv32-disasm.ts`: compiles a spec module (or a path) and prints the disassembly per function with
  values, spill slots, allocation rounds and frame size.
- `test/rv32-emu.test.ts` (25 tests, 3.2 s): 13 v1 and 9 v2 scripts on the emulator; arguments and results on the stack
  from the host; a memory that outgrows its reservation and moves; the helper library's symbols.

### Why
- Exact-size memory regions: an access the code should have trapped on, but did not check, faults in the emulator
  (`Rv32Fault`), which the engine reports as a failure, never as a trap.
- One machine per script: instances import each other's functions, tables, memories and globals by address, as they
  will on the board.

### What worked
- `npm run spec:rv32-emu -- v1`: `v1: 18830 passed, 0 failed, 430 skipped (text-format modules and unsupported
  values), 0 refused with another message` (12.0 s wall for the whole suite, compilation included).
- `npm run spec:rv32-emu -- v2`: `v2: 27343 passed, 0 failed, 602 skipped (text-format modules and unsupported
  values), 1 refused with another message` (11.7 s). The one refusal is `select:324 assert_invalid: expected "invalid
  result arity", got "type mismatch (in function 0)"`, which the interpreter gives too (the front end's message for a
  module wabt encoded differently; spec.test.ts already explains it).
- Mutation checks (reverted after): emitting `or` for `xor` → `v1: 814 passed, 18 failed` on `i32 i64`; returning
  early from `memcheck` with `NOCHECK=1` → `v1: 216 passed, 199 failed` on `address memory_trap`, with failures like
  `memory_trap:23 assert_trap: store(4294967293, 13) threw emulator fault (a compiler or runtime bug): store of 4 bytes
  at 0x6003fffd outside memory at 0x42000030`.
- `npm test` in `apps/wasm`: 142 tests pass, plain and with `TK_CHECKS=1`. `npm test` in `packages/rv32`: 28 pass.
- `npx tsc -p tsconfig.json` clean in both packages.

### What didn't work
- `npx tsc`: `src/backend/rv32/select.ts(431,35): error TS2304: Cannot find name 'clsOf'.` after replacing the
  `srcType` helper (the class of a returned value) with `clsOf` from `ir.ts`; fixed by importing it.
- The disassembly script's first run: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '…/rv32-backend/ttmp/apps/wasm/src/backend/rv32/compile.ts'` — one `../` too few from the ticket's `scripts/`.
- The first version of the memory-move test: `AssertionError [ERR_ASSERTION]: Expected "actual" to be strictly unequal
  to: actual: 1610612736`. Growing past the 16 MiB reservation did take the move path, but the runtime frees the old
  reservation before searching, and with nothing mapped after it the first fit is the same address. Correct behaviour;
  the test now maps the spectest memory after the instance's, so the memory has to move.

### What I learned
- The shared allocator and the x86-64 backend's emission pattern (forwarding, edge-copy placement, layout with cold
  trap blocks) carried over to RV32 without any change to `src/backend/common/`.
- The emulator is fast enough to run the whole spec suite with the ilp32f checks on in about 12 s per suite.

### What was tricky to build
- The order of a call's results: precolored `resreg`s must all come right after the call, before any `resload` (stack
  result), or the allocator may put a `resload` into a result register whose value it does not yet consider defined.
  `select.ts`'s `call()` now creates the registers first.
- Cross-instance calls change s9-s11 on purpose; the emulator's callee-saved check had to exempt pinned registers, and
  every call through a function object restores s9 from the image's own `__ctkw_ctx` (`lui/addi %hi/%lo`) and reloads
  s10/s11 from the context, as after `memory.grow` (a memory that moves updates every context that uses it).

### What warrants a second pair of eyes
- `emu.ts`'s `reserve`/`grow`: the address-space search for memories, and the move path (unmap + map + update every
  context of the memory). The test covers one move; nested moves of several shared memories are untested.
- `emit.ts`'s `memcheck` fast path assumes `s10 = memsize - 7` and `min` = the declared minimum in bytes of memory 0;
  `k ≤ min - 8` makes `s10 - k` positive for every reachable size.

### What should be done in the future
- The reference doc "The RV32 runtime ABI", the benchmarks on the cycle model (next steps).

### Code review instructions
- Start with `apps/wasm/src/backend/rv32/compile.ts`, then `select.ts` (cases by op), `emit.ts` (`instr`, `terminator`,
  `callThrough`, `exactCheck`), `emu.ts` (`instantiate`, `call`, `installRuntime`).
- Validate: `cd apps/wasm && npm run spec:rv32-emu` (both suites), `node --conditions=ctk-source --test
  test/rv32-emu.test.ts`; the disassembly of a module: `node --conditions=ctk-source
  ../../ttmp/2026/12/05/CTK-007--*/scripts/60-rv32-disasm.ts v1 fac.0.wasm`.

### Technical details
- Address space of the emulator runtime: heap 0x20000000 (32 MiB, bump allocator: contexts, function objects, tables,
  global cells), stack 0x30000000 (1 MiB; stack limit = bottom + 8 KiB), hooks from 0x3f000000 (16 bytes apart),
  helper library 0x40800000, images from 0x42000000 (each at its own 4 KiB-aligned address, relocated by
  `loadImage`), memories from 0x60000000 in reservations of max(16 MiB, 2 × size) (capped by the declared maximum)
  with a guard page between them; MAX_PAGES 16384 as in the interpreter.
- Trap entry: `t6` = trap code (abi.ts `TRAP`), `t5` = the element index for codes 6 and 7 ("undefined element N",
  "uninitialized element N"); the hook stops the machine with reason `trap`, the host unwinds the emulator's frames.
- Shared files: no edit to `src/backend/common/` or `src/backend/abi.ts` (only imports). Edits elsewhere outside my
  directories: `src/spec/main.ts` (the `--rv32-emu` flag and its dispatch, 5 lines), `apps/wasm/package.json` (script
  and dependency), `package-lock.json` (the dependency), `packages/rv32/{src/emu.ts,README.md,test/emu.test.ts}`.

## Step 3: The coordinator's facts from the P4 bring-up, and the ABI document

While the benchmark run waited for another agent's timing lock, I wrote the reference document "The RV32 runtime
ABI" and received a message from the coordinator with three results of R0 (branch `ctk-007/rv32-p4`, not merged here,
not checked out). I recorded the choice it asked for in the document.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator's message (relayed, not the user's): memory growth with a
fixed base works on the board (64 KB PSRAM pages mapped on demand into one reserved 4 MB window; "So the memory base
(s11) can stay constant for an instance's lifetime. Only the limit (s10 = memsize−7) has to change after
memory.grow… State your choice in 'The RV32 runtime ABI'"); code loaded at run time runs from an executable PSRAM
alias after a cache sync, so "A position-independent image loaded and relocated at an arbitrary address is the right
target"; the ISA probe found "no Zba, Zbb, Zbs, Zicond or Zfa. Zcb, Zcmp (cm.push/pop/popret) and the Espressif
hardware loops are present. Keep R2 at RV32IMFC with the no-Zbb legalization". "No reply needed. Note in your diary
that you received this."
**Assistant interpretation:** Check that the backend already fits these facts, state the memory-growth choice in the
ABI document, and record the message.
**Inferred user intent:** R3 can build the firmware runtime on the R2 images without an ABI change.
**Commit (code):** e45eeba — "CTK-007 R2: the RV32 runtime ABI reference, diary steps 2-3, README section, tasks"

### What I did
- `docmgr doc add --ticket CTK-007 --doc-type reference --title "The RV32 runtime ABI"` →
  `reference/02-the-rv32-runtime-abi.md`: registers, context, function objects, tables, bounds checks, memory
  growth, calling conventions, frames and the stack check, traps, the image and its metadata, the instruction set,
  the helper library; each with its difference from CTK-006's x86-64 ABI.
- Checked the images' relocatability on two spec modules (a one-off check, not kept): `br_table.0.wasm` →
  `baseFree true relocatable 1 {"pcrel:":33,"call:__ctkw_trap":5,"abs32:":24668}` (the abs32 relocations are jump-table
  entries); `fac.0.wasm` → `baseFree true relocatable 1 {"call:__ctkw_trap":2}`.
- Checked that `compileRv32Image` calls `legalize` without `zbb` (clz/ctz/popcnt as libgcc calls).
- Updated `apps/wasm/README.md` (a section on the RV32 backend and a row in the table of pieces) and `tasks.md`.

### Why
- The choice: memory.grow stays a runtime call, and compiled code reloads s10 and s11 from the context after it and
  after every call through a function object; s9-s11 are global (not callee-saved), so a grow in a direct callee
  propagates to its callers. It serves the emulator (which moves memories) and the board (fixed base, where the s11
  reload is redundant and may go in R4).

### What worked
- The backend already matched all three facts: no ABI change.

### What didn't work
- N/A

### What I learned
- The P4 needs no moving memories; the emulator runtime's move path is only for the host.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The argument that no call other than memory.grow and calls through function objects can change the memory's size
  (helpers and the other runtime calls do not), which is what makes the reloads sufficient.

### What should be done in the future
- R4: drop the s11 reload under a fixed-base ABI flag; use Zcmp for prologues and epilogues, Zcb, hardware loops.

### Code review instructions
- Read `reference/02-the-rv32-runtime-abi.md`, sections "Memory growth: the choice", "The image", "Instruction set".

### Technical details
- N/A

## Step 4: The benchmarks on the P4 cycle model, against gcc -O2 for the same C

The brief's last item: the 13 benchmarks compiled by the backend, their checksums checked against native at a small
n, and cycle-model estimates. I added a P4 address map to the emulator runtime (`P4_LAYOUT`: contexts and stack in
SRAM, code and helpers in flash, linear memories in PSRAM, where `packages/rv32`'s `memOf` classifies them) and a
pluggable executor (`rt.exec`, so the cycle model's `run` drives the machine). As a reference I ran the same C
compiled by ESP-IDF's gcc -O2 for the P4 on the same model and the same map.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build order item 6: benchmarks on the emulator with the cycle model, no host timing.
**Inferred user intent:** A first estimate of where the backend stands before the board (R3) and tuning (R4).
**Commit (code):** 5ce6c11 — "apps/wasm rv32: a P4 address map for the cycle model, the benchmarks against gcc -O2, x+0 as a copy"

### What I did
- `emu.ts`: `EmuLayout`, `HOST_LAYOUT` (unchanged addresses), `P4_LAYOUT`; `exec` and `stepLimit` fields.
- `select.ts`: x + 0, x − 0, x | 0, x ^ 0 select a copy (the i64 legalization makes them from constants with a zero
  half; `fac`'s `i64.sub x, 1` had a `c.mv a1,a1` for `hi - 0`). Both suites re-run after it: v1 18,830 / v2 27,343
  passed, 0 failed.
- Script `scripts/61-rv32-bench.ts`: per benchmark, wasm32 with bench/build.ts's flags (clang 18, rust-lld), a native
  x86-64 `.so` and a 10-line dlopen driver of its own (`checksum-native`, so the machine-sharing `pgrep` patterns do
  not match it) for the checksum, our image on `EmuRuntime({ layout: P4_LAYOUT })` under `CycleModel(P4_V1)`, and
  gcc -O2 (`-march=rv32imafc_zicsr_zifencei -mabi=ilp32f -ffreestanding -nostdlib -fno-math-errno`, libm + libgcc,
  .text/.rodata in flash, .data/.bss in PSRAM) on the same model. n = max(1, round(nInterp / 10)).

### Why
- gcc -O2 on the same model is the fairest reference available off the board: the same chip model, the same memory
  map, the same soft-float helpers for f64.

### What worked
- `node --conditions=ctk-source …/61-rv32-bench.ts --div 10` (7 min 50 s, one core):

| benchmark | n | checksum (native) | rv32 = native | cycles (ours) | instret (ours) | cycles (gcc -O2) | instret (gcc) | ours / gcc (cycles) | code bytes ours / gcc |
|---|---:|---:|:---:|---:|---:|---:|---:|---:|---:|
| fib | 1 | 4293284164 | yes | 7.90 M | 7.26 M | 6.44 M | 6.21 M | 1.23 | 152 / 930 |
| sieve | 1 | 3900126372 | yes | 1.42 G | 215.34 M | 1.33 G | 135.03 M | 1.07 | 896 / 280 |
| fannkuch | 1 | 2446210349 | yes | 159.81 M | 143.92 M | 95.18 M | 88.99 M | 1.68 | 2012 / 436 |
| sha256 | 6 | 2161499542 | yes | 10.47 M | 9.88 M | 8.05 M | 7.99 M | 1.30 | 3996 / 1360 |
| chacha20 | 15 | 3936846617 | yes | 8.28 M | 8.13 M | 7.64 M | 7.56 M | 1.08 | 2232 / 1242 |
| crc32 | 40 | 1986810826 | yes | 12.40 M | 12.02 M | 7.42 M | 6.72 M | 1.67 | 584 / 280 |
| quicksort | 1 | 2250878655 | yes | 87.82 M | 61.06 M | 70.51 M | 46.31 M | 1.25 | 1376 / 668 |
| xorshift64 | 400000 | 13630451107296880205 | yes | 16.40 M | 15.60 M | 14.40 M | 14.40 M | 1.14 | 476 / 276 |
| matmul, nbody (n 10000), mandelbrot, jacobi2d | 1 | — | over 400 M instructions, ours and gcc's | — | — | — | — | — | |
| binary_trees | 1 | 1452034711 | over 400 M instructions | — | — | 366.22 M | 244.18 M | — | 1304 / 3608 |

  Geometric mean of ours / gcc over the eight that fit: 1.28 (cycles). The "code bytes" column compares our whole
  image with gcc's .text+.rodata (gcc's includes the libm/libgcc routines it links; ours calls the shared library).
- At 360 MHz (the P4's clock), e.g. sieve n=1 is 1.42 G cycles ≈ 3.9 s on the model, and fannkuch n=1 ≈ 0.44 s.
- The five over the limit, checksums only (`--only matmul,nbody,mandelbrot,jacobi2d,binary_trees --div 10
  --checksums-only --limit 2e10`, bare emulator, 5 min 0 s for 9.7 G instructions, about 32 M a second against the
  cycle model's 6-7 M): all equal native. Instructions retired by our code: matmul n=1 5.23 G (415240712), nbody
  n=10000 692.8 M (3991771906), mandelbrot n=1 2.51 G (4015122856), jacobi2d n=1 553.3 M (4011477293), binary_trees
  n=1 690.2 M (1452034711; gcc: 244.2 M, so 2.8× the instructions; the largest gap of the table, not yet analysed —
  the first R4 candidate to look at with `scripts/60-rv32-disasm.ts`). **All 13 checksums equal
  native.**

### What didn't work
- The first full run stopped at matmul: `Error: emu runtime: the call stopped (limit) after 2000000000 instructions`
  (from `EmuRuntime.call`). Even n = 1 is billions of instructions for the f64 benchmarks (soft-float f64 on both
  sides; the sizes are compile-time constants in bench/src, which I may not change). The script now takes `--limit`
  (default 4e8) and reports such runs as over the limit instead of aborting; `--checksums-only` runs our code on the
  bare emulator, which is several times faster, to check their checksums anyway.

### What I learned
- Where the cycles go (sieve's inner loop, `scripts/60-rv32-disasm.ts out/rv32-bench/sieve.wasm`): every byte store
  is `addi; bgeu i, s10, slow; add t6, s11, i; sb` against gcc's `sb` with an offset; the unrolled memset of clang's
  wasm has eight checks where one would do. Check elimination and address-offset folding are the first R4 items.
- sieve is memory-bound on the model (1.42 G cycles for 215 M instructions; gcc 1.33 G for 135 M): PSRAM traffic
  dominates, so the extra instructions cost only 7 %.

### What was tricky to build
- The cycle model classifies memory by address (`memOf`): the host layout's addresses all fall in `M_NONE`, which
  would have made the numbers meaningless; hence `P4_LAYOUT`.

### What warrants a second pair of eyes
- The gcc reference build's flags and map (`.data/.bss` in PSRAM like our linear memory, the stack in SRAM for both).

### What should be done in the future
- R4: check elimination (one check per unrolled group, loop-invariant ranges), folding constant address offsets into
  the load/store immediate, Zcmp prologues; then compare again with this table.

### Code review instructions
- `scripts/61-rv32-bench.ts`; `emu.ts` (`P4_LAYOUT`, `exec`, `stepLimit`). Re-run:
  `cd apps/wasm && node --conditions=ctk-source ../../ttmp/2026/12/05/CTK-007--*/scripts/61-rv32-bench.ts --div 10`.

### Technical details
- Cycle model: `packages/rv32` `CycleModel(machine, P4_V1)`, the GBRV-003 model fitted over 196 board kernels; the
  ilp32f checks are off for the benchmark runs (`checks: false`), on for the spec suite.
