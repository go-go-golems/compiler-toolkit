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
- [ ] Csmith differential testing with cvise reduction; YARPGen; the rule checker for the optimizer

## Later
- [ ] P4 suites: LLVM SingleSource, Emscripten `test/core`, musl libc-test, gcc.dg run tests
- [ ] P5 SQLite + speedtest1; LLVM MultiSource/Applications
- [ ] P6 Lua and its test suite
- [ ] P7 board and x86-64 numbers, the dashboard, the vault report
