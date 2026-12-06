# Tasks

## TODO

- [x] D: the design document (design-doc/01), with spikes 01–04
- [ ] Before 1: PR #5, PR #9, ctk-013/vec, ctk-012/arm64, ctk-011/realworld merged to main (design §10.1)
- [ ] 1: packages/mid (`@go-go-golems/ctk-mid`): the wasm IR as `mid`, the SSA builder out of translate.ts, opt/*, rv32 inline/retdup, bounds legalization, `MidRuntime`; apps/wasm imports it; no behaviour change (gates: apps/wasm tests both modes, spec v1/v2 on 5 engines, checksums)
- [ ] 2a: mid-only ops and facts (`ptr`, `ptr.add`, `global.addr`, `func.addr`, `frame.*`, `stack.slot`, nsw/nuw/exact/inbounds/volatile/nontrap), poison and `UBError` in eval, the `mid → wasm subset` legalization
- [ ] 2: the structurizer and Wasm emitter (reducibility, out of SSA with IRC coalescing, stackify, Ramsey structuring to wtree, emit/encode reused); round-trip gates
- [ ] 3: C → mid behind `--mid` (lower.ts, SSA builder, slots, facts, setjmp, qualifiers kept, `-fwrapv`); C gates with `--mid` on interp, native, rv32emu
- [ ] 4: native path by default for C; backends to packages/backend; passes of design §7.2 in order, measured on uu
- [ ] 5: retire wtree's optimizer and the basic-block scheme
- [ ] 6: Typed onto mid; delete Typed's RV32 backend
