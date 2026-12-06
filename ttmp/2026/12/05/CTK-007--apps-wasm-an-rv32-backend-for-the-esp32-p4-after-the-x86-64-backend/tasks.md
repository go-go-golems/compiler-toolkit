# Tasks

Implementation starts after CTK-006 phase 3 reaches its goal. Phases from the design doc, section 8.

## TODO

- [ ] R0: ISA probe on the chip; native P4 benchmarks at P4 sizes; WAMR (interp, AOT) and wasm3 on the P4 (needs the user's go-ahead for downloads); PSRAM MMU mapping for memory growth
- [ ] R1: IR legalization (bounds checks, i64 pairs, f64 calls, float fixups, division traps); spec suite on the interpreter after each pass
- [x] R2: packages/rv32 (encoder with RVC and relaxation, emulator, image writer); RV32 selection, allocation, frames, layout; spec suite on the emulator
  - [x] R2 backend (`apps/wasm/src/backend/rv32/`): selection, the shared allocator with an RV32 target, frames, layout, emission, code images; emulator runtime (`emu.ts`), helper library (`tools/rv32-helpers.ts`); `npm run spec:rv32-emu`: v1 18,830 and v2 27,343 passed, 0 failed (diary 05)
  - [x] reference `reference/02-the-rv32-runtime-abi.md`
  - [x] the 13 benchmarks on the emulator's cycle model, checksums against native (scripts/61-rv32-bench.ts): all 13 equal native; 1.28x gcc -O2's cycles (geomean of the 8 that fit 400 M instructions)
- [ ] R3: P4 runtime, loader, firmware app; board engines for spec and benchmark runners; first table on the board
- [ ] R4: check elimination, scheduling, hot/cold layout, f64 fast paths, hardware loops; at or below WAMR AOT's geometric mean on the board
- [ ] R5 (later): compiling on the P4 under QuickJS; PIE for v128
