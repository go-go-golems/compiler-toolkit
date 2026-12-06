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
- [ ] Rungs 1–4 built: CoreMark (5 configurations), Embench (19), cJSON (22), zlib (4) all compile with ctk-c
- [ ] Rungs 1–4 run on interp, native, wazero, rv32emu against the reference; failures classified and fixed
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

## Later rungs (added on request, 2026-12-06; all on the ladder)
- [ ] Rung 7: chibicc: its output against gcc's build, then the self-compile fixpoint
- [ ] Rung 8: QuickJS: tests/test_*.js; then the toolkit running on it
- [ ] Rung 9: MicroPython: the .exp tests; ctk-c mode that keeps pointers visible to a conservative GC
- [ ] Rung 10: zstd and xz: round trips, the reference build's compressed bytes, their test vectors
- [ ] Rung 11: Tcl (Jim Tcl first if Tcl 8.6 is too far): Tcl's tests; then SQLite's testfixture and its Tcl tests (veryquick)
- [ ] Rung 12: doomgeneric + Freedoom: per-frame hashes of a timedemo against the reference build; then on the PicoCalc screen
- [ ] Rung 13: TinyCC: its test suite; the earlier rungs rebuilt by the ctk-c-built tcc pass their oracles
- [ ] Rung 14: CPython (wasm32-wasi configuration): a Lib/test subset
- [ ] Rung 15: the fixpoint: ctk-c on our QuickJS compiles QuickJS to the same module as ctk-c on node
- [ ] Rung L (local only): gb-riscv32's generated C per game, ctk-c → Wasm → RV32 → P4, against the gcc build
