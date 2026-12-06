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
- [ ] Csmith differential testing with cvise reduction; YARPGen; the rule checker for the optimizer
  - [x] Csmith's runtime headers, pinned (`scripts/41-csmith-runtime.sh`)
  - [x] Differential driver (`scripts/40-csmith.ts`): batch, `--seed` repro, native compile in its own child with a
        timeout, the clang-wasm32 ILP32 arbiter
  - [x] Reduction: `scripts/42-interesting.sh`, `scripts/43-reduce.sh` (end-to-end test pending)
  - [x] Rule checker library (`apps/c/test/rulecheck.ts`), long runs (`scripts/45-rule-check.ts`); finds PR #7's
        if-select bug on this base
  - [ ] `apps/c/test/rules.test.ts` in `npm test` (after merging ctk-008/c with PR #7's fixes)
  - [ ] tre on basic-block functions (found by the rule checker): fix in codegen.ts + `test/programs/tre-goto.c`
        (gates running)
  - [ ] Csmith batches; triage; reduce; fix
  - [x] YARPGen: what it would take and add (diary Step 7; not built)

## Later
- [ ] P4 suites: LLVM SingleSource, Emscripten `test/core`, musl libc-test, gcc.dg run tests
- [ ] P5 SQLite + speedtest1; LLVM MultiSource/Applications
- [ ] P6 Lua and its test suite
- [ ] P7 board and x86-64 numbers, the dashboard, the vault report
