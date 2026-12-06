# Tasks

## TODO

## P0 (coordinator)
- [x] Plan (`design-doc/01-plan-…`), the coordinator's diary
- [ ] PR #7's three review fixes gated, pushed, merged into `ctk-011/realworld`

## P1 harness (agent, `ctk-011/harness`)
- [x] `apps/c/realworld/` harness and manifest; `scripts/01-reproduce.sh` (tested on a tiny project, no network)
- [x] WASI file system in `src/wasi.ts` (in memory) and `native/wasi-host.c` (confined directory); wazero mounts
- [x] stdio over WASI fds; `unistd.h`, `fcntl.h`, `sys/stat.h`, `sys/types.h`; glibc's strerror texts
- [x] rv32emu: host functions with arguments on the stack (path_open)
- [x] Corpus runs (CTK-008 `11-corpus.ts`) give each run an empty file system (c-testsuite 00187 writes a file)
- [x] Linker: a program's variable may share its name with a library function (Embench statemate's `time`)
- [x] Rungs 1–4 built: CoreMark (5 configurations), Embench (19), cJSON (22), zlib (5) all compile with ctk-c
- [x] Rungs 1–4 pass on interp, native, rv32emu and agree with the reference (zlib: fixed by PR #7's evaluation-order
  fix, merged); 2 Embench references do not link (clang's __multi3, __extenddftf2)
- [x] `time` step (gcc, clang, clang→wasm32, ctk-c on x86-64; manifest `workload`); scripts/02-time-on-uu.sh
- [x] Timed runs of rungs 1–4 on uu's reserved CPU; results in the diary (Step 9)
- [x] Gates after the merge of ctk-008/c (uu): npm test, spec ×5, c-testsuite 216/217/217, torture 1455/1455, bench checksums
- [ ] Follow-ups: ctk-c slow on Embench wikisort (6.2× gcc) and nsichneu (2.3×); `__multi3` for the reference; `weak`; `dirent.h`
- [ ] Board: the P4 firmware's WASI has no file calls; a program that opens files does not link there (coordinator)

## P2 setjmp (agent, `ctk-011/sjlj`)
- [ ] setjmp/longjmp on all engines; tests; Emscripten's setjmp/longjmp tests
  - [x] Mechanism in the compiler: may-unwind analysis, pads, setjmp sites, landing (`codegen.ts`, `emit.ts`, `sema.ts`, `tre.ts`, `opt.ts`)
  - [x] `setjmp.h` (`jmp_buf`, `_setjmp`/`_longjmp`, `sigsetjmp`/`siglongjmp`) and `libc/src/setjmp.c`
  - [x] Our programs `apps/c/test/sjlj/` (expectations from clang, `scripts/21-sjlj-expected.ts`) and `test/sjlj.test.ts` on interp, native, wazero, rv32emu
  - [x] Emscripten 7.0.2's tests (`scripts/22-emscripten-sjlj.ts`): 18/20 everywhere; [ ] later into P1's manifest
  - [x] GCC torture's setjmp tests by name (`scripts/23-torture-sjlj.ts`): 5/6
  - [x] Overhead on a call-heavy program (`scripts/24-sjlj-overhead.ts`); [x] modules without longjmp unchanged (`scripts/20-module-hashes.ts`: 4432 of 4442 identical, the 10 others the setjmp torture tests)
  - [x] Reference `reference/01-setjmp-and-longjmp-in-ctk-c.md`; README
  - [x] Gates (npm test both modes, check, c-testsuite, torture, checksums); commit
  - [x] Merge `ctk-008/c` once PR #7's fixes are there (65d7d9b; gates rerun, diary 03 Steps 5-6)

## P3 fuzz (agent, `ctk-011/fuzz`)
- [ ] Csmith differential testing with cvise reduction; YARPGen; the rule checker for the optimizer (most done; see below)
  - [x] Csmith's runtime headers, pinned (`scripts/41-csmith-runtime.sh`)
  - [x] Differential driver (`scripts/40-csmith.ts`): batch, `--seed` repro, native compile in its own child with a
        timeout, the clang-wasm32 ILP32 arbiter
  - [x] Reduction: `scripts/42-interesting.sh`, `scripts/43-reduce.sh` (end-to-end test pending)
  - [x] Rule checker library (`apps/c/test/rulecheck.ts`), long runs (`scripts/45-rule-check.ts`); finds PR #7's
        if-select bug on this base
  - [x] `apps/c/test/rules.test.ts` in `npm test` (merged ctk-008/c with PR #7's fixes: 2f80ce7; f232007)
  - [x] tre on basic-block functions (found by the rule checker): fix in codegen.ts + `test/programs/tre-goto.c`
        (f3c73b5)
  - [x] combine-stores crash under TK_CHECKS=1 (found by the rule checker; 865d019)
  - [x] licm: at most 8 hoists per loop (seed 2: 9x slower at -O1, x86-64 backend crash; fd2c1b1)
  - [x] `scripts/46-narrow-ops.ts`: compound assignment / `?:` on narrow lvalues; finds PR #5's bugs (a) and (b), not
        fixed here (another agent's)
  - [x] uu.local set up (`~/ctk-uu/fuzz`)
  - [x] Csmith batch b1 on uu: seeds 100–1099: 803 agreed, 0 differed, 174 discarded, 8 crashed (apps/wasm backends),
        15 timed out (rv32emu 13, slow interp 2)
  - [x] `scripts/47-neg-index.ts`: negative index parts into global arrays; finds the offset-fold bug on 05c4489, none
        on 8b7d3e7 (the fix, ctk-011/sqlite-lua)
  - [ ] After the ?:, bit-field and offset-fold fixes are merged: 46 and 47 at 0; narrow the checker's 'addr-wrap'
  - [ ] YARPGen from source on uu (allowed); more Csmith batches with other options
  - [x] YARPGen: what it would take and add (diary Step 7; not built)

## Later
- [ ] P4 suites: LLVM SingleSource, Emscripten `test/core`, musl libc-test, gcc.dg run tests
- [ ] P5 SQLite + speedtest1; LLVM MultiSource/Applications
- [ ] P6 Lua and its test suite
- [ ] P7 board and x86-64 numbers, the dashboard, the vault report

## Later rungs (added on request, 2026-12-06; all on the ladder)
- [ ] Rung 7: chibicc: its output against gcc's build, then the self-compile fixpoint
- [ ] Rung 8: QuickJS: tests/test_*.js; then the toolkit running on it (agent "quickjs", `ctk-011/quickjs`, diary 06)
  - [x] Bellard's 2026-06-04 release pinned; `realworld/quickjs/` manifest (qjs, 8 runs), quickjs-wasm32.c configuration
  - [x] ctk-c: Object.prototype names as identifiers (e8e99bc); `_Atomic(T)`, `__builtin_frame_address(0)`, stdatomic.h (cdb0b4e)
  - [x] libc: the POSIX layer of quickjs-libc.c (26be527); harness: stderrEmpty, runtime before the reference .so (50d64e8); CTK_NO_TIMING_WAIT (302ef96)
  - [x] Native gcc qjs as the third oracle: the Makefile's tests all pass
  - [x] The dispatch fix cherry-picked (65d80f5, from 05c4489); native: all 8 runs pass, hello.js on rv32emu equals the reference
  - [x] The full campaign on interp, native, rv32emu on uu: 8/8 on each, and 8/8 reference (diary 06 Step 12)
  - [x] Deep recursion: frames on both backends (script 65), depth per engine (66); RV32 slot coalescing (949378e) took JS_CallInternal 3,104 -> 752 B
  - [ ] Frame address that sees the machine stack (diary 06 Step 9 idea; not built)
  - [x] Timing: scripts 61-63 on uu CPU 15; toolkit bundles gcc 1.00, clang 0.98, clang wasm32 1.28, ctk-c 2.22 (diary 06 Step 11)
  - [x] The toolkit's tests (quickjs-check.mjs bundles) on ctk-c's qjs (script 64): 36 tests, both modes, native engine
  - [ ] Board: the P4 firmware's WASI lacks the 12 file calls qjs imports
- [ ] Rung 9: MicroPython: the .exp tests; ctk-c mode that keeps pointers visible to a conservative GC
- [ ] Rung 10: zstd and xz: round trips, the reference build's compressed bytes, their test vectors
- [ ] Rung 11: Tcl (Jim Tcl first if Tcl 8.6 is too far): Tcl's tests; then SQLite's testfixture and its Tcl tests (veryquick)
- [ ] Rung 12: doomgeneric + Freedoom: per-frame hashes of a timedemo against the reference build; then on the PicoCalc screen
- [ ] Rung 13: TinyCC: its test suite; the earlier rungs rebuilt by the ctk-c-built tcc pass their oracles
- [ ] Rung 14: CPython (wasm32-wasi configuration): a Lib/test subset
- [ ] Rung 15: the fixpoint: ctk-c on our QuickJS compiles QuickJS to the same module as ctk-c on node
- [ ] Rung L (local only): gb-riscv32's generated C per game, ctk-c → Wasm → RV32 → P4, against the gcc build
