# Tasks

## TODO

### V1: signed ranges and exact folding
- [x] Verify the coordinator's findings (jacobi2d IR, the failing fold, instruction counts)
- [x] Fingerprint script (13 bench modules, x86-64 and RV32, before/after; byte identity dropped as a gate, Step 2)
- [x] `opt/ranges.ts`: signed intervals, signed induction variables, no-signed-overflow (nsw) facts; `of()` unchanged
- [x] x86-64 selector: sign-extended register form where it makes an address exact; every 64-bit consumer gets the form it expects
- [x] `opt/checks.ts`: signed ranges bound such loops (x86-64 only unless RV32 is unaffected)
- [x] The 0.2 reload in jacobi2d's first sweep
- [x] Tests: wrap to low memory, negative final address, sign-extended value into i64.extend_i32_u, loops through zero
- [x] Gates: npm test, check, spec (native, checked, legalize bounds,checks, rv32-emu), checksums, P4 model of the changed RV32 images
- [x] Measure V1: inner loop instruction counts, changed x86-64 output per benchmark
- [ ] Time V1 (in the session that times V2: V1 = the V2 build with --no-vectorize)
- [x] Commit V1

### V2: the loop vectorizer
- [x] `opt/vectorize.ts` with legality rules in its header, each tested (test/vectorize.test.ts)
- [x] Runtime overlap and bounds versioning; remainder loop
- [x] Cost model (values per vector iteration, at least 4 vector iterations)
- [x] Targets: jacobi2d, matmul (clang scalar), ctk-c modules; census over the 13 benchmarks
- [x] Off on RV32 (rv32/prepare.ts does not run it; RV32 images unchanged by V2)
- [x] Gates (diary Step 7)
- [ ] Timing session: base, V1, V2 (scripts/09-timing.sh)
- [x] Commit V2

### Wrap-up
- [ ] Reference document "Signed ranges and loop vectorization in apps/wasm" (written; timing section pending)
