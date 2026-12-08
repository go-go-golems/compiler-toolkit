# Tasks

Implementation starts after CTK-006 phase 3 reaches its goal. Phases from the design doc, section 8.

## TODO

- [x] R0: ISA probe on the chip; native P4 benchmarks at P4 sizes; WAMR (interp, AOT) and wasm3 on the P4 (needs the user's go-ahead for downloads); PSRAM MMU mapping for memory growth
- [x] R1: IR legalization (bounds checks, i64 pairs, f64 calls, float fixups, division traps); spec suite on the interpreter after each pass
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
  - [x] cycle model against the board (scripts/71): integer benchmarks with a mean |error| of 2.8 % (geomean 0.999; sieve 11 % low); f64 ones 1.8× high from the emulator's soft-float helpers (diary 06 Step 8)
- [x] R4: at or below WAMR AOT's geometric mean on the board — ours 1.07× native (R3 1.25×), WAMR AOT 1.60×; R4/R3 0.855, R4/WAMR 0.67 (geomean of 13, all checksums equal; `bench/results/2026-12-06-picocalc-p4-ours-r4.md`, diary 07)
  - [x] phase 3's IR passes in the RV32 pipeline (unrolling, check merging, dominated checks, loop versioning); clang's negative-index loops versioned (shared `opt/ranges.ts`, `opt/checks.ts`)
  - [x] constant offsets folded into the 12-bit immediates; constant addresses as off(s11)
  - [x] large constants out of call-free loops (xorshift64's multiplier: the phase 4 writer's finding)
  - [x] a local list scheduler for load- and mul-use stalls
  - [x] inlining of small calls and one level of direct recursion; shrink-wrapped base cases (fib 0.84× native)
  - [x] stores of the constant 0 from x0
  - [x] f64 helpers measured on the board (cycles per call); the model with ROM-cost hooks (`backend/rv32/rom-f64.ts`): f64 benchmarks' mean |error| 87.9 % → 5.4 % at the full n, all 13 3.8 % (nbody −13.6 %, sieve −11.4 % the worst)
  - [x] binary_trees (1.93×), fannkuch (1.25×), quicksort (1.25×): continued in R5 below
  - [x] Zcmp push/pop and hardware loops: decided in R5 below
- [x] R5 (instruction count; diary 08, branch `ctk-007/rv32-r5`): ours 0.993× native on the board (R4 1.07×), WAMR AOT 1.60×; R5/R4 0.927 (geomean of 13, all checksums equal; `bench/results/2026-12-06-picocalc-p4-ours-r5.md`); board spec subset 12,754 passed, 0 failed
  - [x] `p4.ts` never overwrites a results file (-2, -3 appended)
  - [x] entry values split at the entry's branch, so that base cases run without a frame (`backend/rv32/wrapsplit.ts`; binary_trees 0.80 in the model)
  - [x] native addresses as machine values: shared by the accesses of a block, then across blocks where no call lies between (`nataddr.ts`; fannkuch 0.93, quicksort 0.97)
  - [x] a check that an earlier fast test of the same register implies is left out, its slow path continuing in a cold copy (`emit.ts`; binary_trees 0.97)
  - [x] three levels of direct recursion inlined (`rv32/inline.ts`; fib 0.91, binary_trees 0.96)
  - [x] pure values sunk into the edge block that uses them; induction values copied onto exit edges (`sink.ts`; fannkuch 0.93, quicksort 0.99)
  - [x] a call-free loop's accesses at invariant base + index through s11 + base (`natbase.ts`; crc32 0.83, sha256 0.97)
  - [x] address induction values carried natively from an in-bounds constant start (`nativ.ts`; fannkuch 0.96)
  - [x] hardware loops: not used. ESP-IDF v5.4.2 saves and restores the HWLP state across preemption with the firmware's CONFIG_ESP32P4_REV_MIN_FULL=1 (portasm.S, the SOC_CPU_HAS_HWLOOP_STATE_BUG workaround), but a Wasm loop's traps and early exits leave the counter armed, and packages/rv32 (encoder, emulator, model) has no esp.lp; diary 08 Step 14
  - [x] Zcmp push/pop: rejected after a board microbenchmark (`scripts/92-zcmp-microbench.ts`): cm.push + cm.popret of {ra, s0-s7} take 25.1 cycles a call against 18.1 for c.swsp/c.lwsp (4 registers: 16.1 against 8.0); diary 08 Steps 14 and 17
  - [ ] binary_trees (1.39×): a check implied by a dominating fast test in another block (needs the region after it versioned: 3.5 % of binary_trees' instructions); 8 callee-saved registers per framed call after inlining
  - [ ] quicksort (1.16×): its scans run 2.5 iterations per entry, so a check or an inbounds test before them costs more than it saves; the j side of the swap
  - [ ] fannkuch (1.03×): the flip loop's j side starts from a loaded value (a check before the loop: 2 instructions per entry for 2.4 iterations)
- [ ] R6 (later): compiling on the P4 under QuickJS; PIE for v128
