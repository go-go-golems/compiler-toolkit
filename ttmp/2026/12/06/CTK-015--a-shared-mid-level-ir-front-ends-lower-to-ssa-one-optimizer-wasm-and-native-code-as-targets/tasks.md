# Tasks

## TODO

- [x] D: the design document (design-doc/01), with spikes 01–04
- [x] Before 1: PR #5, PR #9, ctk-013/vec, ctk-012/arm64, ctk-011/realworld merged to main (design §10.1): #5, #9, #10, #11, #12
- [x] 1 (PR #14): packages/mid (`@go-go-golems/ctk-mid`): the wasm IR as `mid`, the SSA builder out of translate.ts, opt/*, rv32 inline/retdup, bounds legalization, `MidRuntime`; apps/wasm imports it; no behaviour change (gates: apps/wasm tests both modes, spec v1/v2 on 5 engines, checksums)
- [x] 2a: mid-only ops and facts (`ptr`, `ptr.add`, `global.addr`, `func.addr`, `frame.*`, `stack.slot`, nsw/nuw/exact/inbounds/volatile/nontrap), poison and `UBError` in eval, the `mid → wasm subset` legalization
- [x] 2: the structurizer and Wasm emitter (reducibility, out of SSA with IRC coalescing, stackify, Ramsey structuring to wtree, emit/encode reused); round-trip gates
- [x] 3: C → mid behind `--mid` (lower.ts, SSA builder, slots, facts, setjmp, qualifiers kept, `-fwrapv`); C gates with `--mid` on interp, native, rv32emu. As built: no `--mid` flag, C → mid replaced the old code generator directly (the end-results rule), with `-fwrapv-pointer` and torture's known-UB list
- [ ] 4: native path by default for C; backends to packages/backend; passes of design §7.2 in order, measured on uu
  - [x] 4a: the passes on mid (simplify, inline, tre, gvn, licm, sr, dead functions), ctk-c at main's speed: kernels 1.181 = main's 1.181, programs 1.526 vs main's 1.922 (log/06)
  - [x] 4b: the backend items of log/06's Step 8 (loop alignment, cmov conditions, spills, shrink-wrapping, select heuristic), the optimizer items of doomgeneric (whole-program alias rule, speculative LICM, unswitching, scalar promotion, memset idiom), RV32 static addresses: kernels ctkc 1.120 (base 1.160), programs 1.423 (4a 1.526), Doom on the P4 12.47 ms against gcc's 9.57 (base 15.02) (log/08); backends to packages/backend not done
  - [x] 4-backend: backends to packages/backend (CTK-021, @go-go-golems/ctk-backend: x64, a64, rv32 with its legalization, the wasm structurizer; 4074 spec modules byte-identical on every target)
  - [ ] 4c: the loop vectorizer on ctk-c's shapes and reductions (matmul, jacobi2d), RV32 rematerialization of the static-data base and promotion's spills, AArch64 timing (design-doc/02: also always_inline, zstd 6.66x)
- [ ] 5: retire wtree's optimizer and the basic-block scheme
- [ ] 6: Typed onto mid; delete Typed's RV32 backend
