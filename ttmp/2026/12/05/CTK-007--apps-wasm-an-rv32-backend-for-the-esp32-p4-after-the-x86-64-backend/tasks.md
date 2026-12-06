# Tasks

Implementation starts after CTK-006 phase 3 reaches its goal. Phases from the design doc, section 8.

## TODO

- [ ] R0: ISA probe on the chip; native P4 benchmarks at P4 sizes; WAMR (interp, AOT) and wasm3 on the P4 (needs the user's go-ahead for downloads); PSRAM MMU mapping for memory growth
- [ ] R1: IR legalization (bounds checks, i64 pairs, f64 calls, float fixups, division traps); spec suite on the interpreter after each pass
- [ ] R2: packages/rv32 (encoder with RVC and relaxation, emulator, image writer); RV32 selection, allocation, frames, layout; spec suite on the emulator
- [ ] R3: P4 runtime, loader, firmware app; board engines for spec and benchmark runners; first table on the board
- [ ] R4: check elimination, scheduling, hot/cold layout, f64 fast paths, hardware loops; at or below WAMR AOT's geometric mean on the board
- [ ] R5 (later): compiling on the P4 under QuickJS; PIE for v128
