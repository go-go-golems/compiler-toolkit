# Tasks

## TODO

## P0 (coordinator)
- [x] Plan (`design-doc/01-plan-…`), the coordinator's diary
- [ ] PR #7's three review fixes gated, pushed, merged into `ctk-011/realworld`

## P1 harness (agent, `ctk-011/harness`)
- [ ] `apps/c/realworld/` harness and manifest; `scripts/01-reproduce.sh`
- [ ] WASI file system in `src/wasi.ts` (in memory) and `native/wasi-host.c` (confined directory); wazero mounts
- [ ] Rungs 1–4: CoreMark, Embench-IoT, cJSON, zlib; library additions and fixes they need

## P2 setjmp (agent, `ctk-011/sjlj`)
- [ ] setjmp/longjmp on all engines; tests; Emscripten's setjmp/longjmp tests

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
