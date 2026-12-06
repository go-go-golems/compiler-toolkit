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

## P3 fuzz (agent, `ctk-011/fuzz`)
- [ ] Csmith differential testing with cvise reduction; YARPGen; the rule checker for the optimizer

## Later
- [ ] P4 suites: LLVM SingleSource, Emscripten `test/core`, musl libc-test, gcc.dg run tests
- [ ] P5 SQLite + speedtest1; LLVM MultiSource/Applications
- [ ] P6 Lua and its test suite
- [ ] P7 board and x86-64 numbers, the dashboard, the vault report
