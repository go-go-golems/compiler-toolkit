# Changelog

## 2026-12-07

- Initial workspace created

## 2026-12-07 - Rung 9: MicroPython on ctk-c

MicroPython 1.29.0 on a WASI port of our own (apps/c/realworld/micropython). ctk-c: setjmp after a comma (2ff3658). mid/ctk-c: -fgc-roots, keepGcRoots (8a79e65; own-frame fix 9dc67d7). Harness: generate/gen:, stdoutFile (f9fdac8). Rung and gate entry (8db6d39, 86d9caf). Oracle: run-tests.py gcc 211/14/121, ctk-c 210/15/121, every failure classified (various/01-oracle-run-tests.md). Merged origin/main 8ac0ded (be3c46a).

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/apps/c/realworld/micropython/manifest.json — the rung
- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/apps/c/realworld/micropython/port/gccollect.c — the shadow-stack scan with interior pointers
- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/packages/mid/src/opt/gcroots.ts — the GC roots pass

## 2026-12-07 - Final checks

Clearing of unused root words (ff77ae6), scan from gc_collect's filled frame (08e6c30); merges of main 8ac0ded (be3c46a) and e822d43 (bdf1449); docs in apps/c/docs (cc1cbcf). Full gate PASS (f0dae72, 45 jobs, 434996 passed). Csmith 0 differences plain and with -fgc-roots. Timing: ctk-c 1.98x clang on micropython, 1.42x on micropython-nothrow (ours 1.29x); -fgc-roots +14%.

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/ttmp/2026/12/07/CTK-024--ladder-rung-9-micropython-on-ctk-c-a-wasi-port-conservative-gc-roots-kept-in-the-shadow-stack-its-own-tests-as-the-oracle/various/02-timing.md — the timing tables
