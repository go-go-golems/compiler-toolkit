# Changelog

## 2026-12-07

- Initial workspace created

## 2026-12-07 - Rung 9: MicroPython on ctk-c

MicroPython 1.29.0 on a WASI port of our own (apps/c/realworld/micropython). ctk-c: setjmp after a comma (2ff3658). mid/ctk-c: -fgc-roots, keepGcRoots (8a79e65; own-frame fix 9dc67d7). Harness: generate/gen:, stdoutFile (f9fdac8). Rung and gate entry (8db6d39, 86d9caf). Oracle: run-tests.py gcc 211/14/121, ctk-c 210/15/121, every failure classified (various/01-oracle-run-tests.md). Merged origin/main 8ac0ded (be3c46a).

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/apps/c/realworld/micropython/manifest.json — the rung
- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/apps/c/realworld/micropython/port/gccollect.c — the shadow-stack scan with interior pointers
- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ladder-mpy/packages/mid/src/opt/gcroots.ts — the GC roots pass
