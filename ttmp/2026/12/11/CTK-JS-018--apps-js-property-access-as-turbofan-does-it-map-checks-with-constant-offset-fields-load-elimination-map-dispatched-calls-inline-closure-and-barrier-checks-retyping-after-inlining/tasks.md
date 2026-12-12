# Tasks

## Design
- [x] Design doc (design-doc/01), evidence and diary

## Track 1 — R1 → R2 → R3 (apps/js)
- [ ] 1.1 profile: MapPath.made, Receiver.holder/constant, `profile wrong maps:SEED`
- [ ] 1.2 runtime: eager prototype maps (I3), mutable bit + epoch, no compiled stores into prototypes (I2), map cells, FillMapCell, GeneralizeField clearing cells
- [ ] 1.3 layout.ts and R1d; new tjs ops and lowering; compileWhole's cells and claims
- [ ] 1.4 access.ts (R1); speculative slow paths as bailouts (unreached sites, R1e, known_call/char_code_at/string_add, global getters, D3 fallback)
- [ ] 1.5 maps.ts (R2): dataflow, folding, loops
- [ ] 1.6 R2c: loop-entry states and hoisting
- [ ] 1.7 R3: map_dispatch for method calls; virtual.ts folding
- [ ] 1.8 dead paths deleted, docs, counts before/after

## Track 2 — R4, R5 (apps/js)
- [ ] 2.1 R4: closure_is inline; WriteBarrier always-inline; React's compile time and code size compared
- [ ] 2.2 R5: retype.ts (rules 1–5)

## End
- [ ] Narrowed checkpoint (x64, arm64) + CI; counts and timing reported
