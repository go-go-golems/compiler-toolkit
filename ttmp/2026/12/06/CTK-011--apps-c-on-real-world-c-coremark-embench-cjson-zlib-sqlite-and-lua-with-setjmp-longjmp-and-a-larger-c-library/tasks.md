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
