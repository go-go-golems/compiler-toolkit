# Tasks

Implementation starts after CTK-006 phase 3 reaches its goal. Phases from the design doc, section 8.

## TODO

- [ ] R0: ISA probe on the chip; native P4 benchmarks at P4 sizes; WAMR (interp, AOT) and wasm3 on the P4 (needs the user's go-ahead for downloads); PSRAM MMU mapping for memory growth
- [ ] R1: IR legalization (bounds checks, i64 pairs, f64 calls, float fixups, division traps); spec suite on the interpreter after each pass
- [x] R2: packages/rv32 (encoder with RVC and relaxation, emulator, image writer); RV32 selection, allocation, frames, layout; spec suite on the emulator
  - [x] R2 backend (`apps/wasm/src/backend/rv32/`): selection, the shared allocator with an RV32 target, frames, layout, emission, code images; emulator runtime (`emu.ts`), helper library (`tools/rv32-helpers.ts`); `npm run spec:rv32-emu`: v1 18,830 and v2 27,343 passed, 0 failed (diary 05)
  - [x] reference `reference/02-the-rv32-runtime-abi.md`
  - [x] the 13 benchmarks on the emulator's cycle model, checksums against native (scripts/61-rv32-bench.ts): all 13 equal native; 1.28x gcc -O2's cycles (geomean of the 8 that fit 400 M instructions)
- [x] R3: P4 runtime, loader, firmware app; board engines for spec and benchmark runners; first table on the board (diary 06)
  - [x] `#ifndef` guards on the benchmark sizes; default builds byte-identical (93 artefacts, scripts/70; diary 06 Step 2)
  - [x] runtime and loader in the firmware (`apps/wasm/p4/firmware/main/wasmrt.c`, `wasmrt_asm.S`): relocation and instantiation on the board, code in an executable PSRAM alias, contexts in SRAM, memories in a fixed MMU window (moved when they outgrow their slot), traps by longjmp, host functions, spectest
  - [x] misaligned loads/stores probed on the board: done in hardware (diary 06 Step 4)
  - [x] P4 sizes (`bench/p4.ts` defines; matmul/jacobi2d N=96, quicksort 32 Ki, mandelbrot W=64) in every P4 build; n calibrated natively
  - [x] benchmarks on the board, native / WAMR AOT / ours, all checksums equal: ours 1.25× native, WAMR AOT 1.60× (geomean of 13); `bench/results/2026-12-06-picocalc-p4-ours.md`
  - [x] spec suite on the board, all scripts (`npm run spec:rv32-board`): v2 27,341 and v1 18,828 passed; 2 failures each, `memory_grow`'s 50 MiB grow on a 32 MiB board (diary 06 Step 7)
  - [x] cycle model against the board (scripts/71): integer benchmarks within 2.8 % (geomean 0.999); f64 ones 1.8× high from the emulator's soft-float helpers (diary 06 Step 8)
- [ ] R4: check elimination, scheduling, hot/cold layout, f64 fast paths, hardware loops; at or below WAMR AOT's geometric mean on the board
- [ ] R5 (later): compiling on the P4 under QuickJS; PIE for v128
