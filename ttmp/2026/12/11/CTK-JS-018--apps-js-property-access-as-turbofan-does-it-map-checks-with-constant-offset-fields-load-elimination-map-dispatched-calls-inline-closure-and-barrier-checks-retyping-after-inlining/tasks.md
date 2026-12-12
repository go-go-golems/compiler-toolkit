# Tasks

## Design
- [x] Design doc (design-doc/01), evidence and diary

## Track 1 — R1 → R2 → R3 (apps/js)
- [x] 1.1 profile: MapPath.made, Receiver.holder/constant, `profile wrong maps:SEED`
- [x] 1.2 runtime: eager prototype maps (I3), mutable bit + epoch, no compiled stores into prototypes (I2), map cells, FillMapCell, GeneralizeField clearing cells
- [x] 1.3 layout.ts and R1d; new tjs ops and lowering; compileWhole's cells and claims
- [x] 1.4 access.ts (R1); speculative slow paths as bailouts (unreached sites, R1e, known_call/char_code_at/string_add, global getters, D3 fallback)
- [x] 1.5 maps.ts (R2): dataflow, folding, loops
- [x] 1.6 R2c: loop-entry states and hoisting
- [x] 1.7 R3: map_dispatch for method calls; virtual.ts folding
- [x] 1.8 dead paths deleted, docs, counts before/after

## Track 2 — R4, R5 (apps/js)
- [x] 2.1 R4: closure_is inline; WriteBarrier always-inline; React's compile time and code size compared
- [x] 2.2 R5: retype.ts (rules 1–5)

## End
- [x] Narrowed checkpoints: Track 1 r4109 (x64, arm64), Track 2 r4089 (x64); PRs #74, #73
- [x] Integrated on main as PR #75 (16787a1, with CTK-044's #71); docs PR #76 (Track 1)
- [x] Integration: the full `integrate` verdict (r4168), native, x64 and arm64
- [x] Integration: timing before c028429 → after 16787a1 on uu and bling (kernels, programs, React's compile)
- [x] Integration: PR #75 comment, docs PR, vault report

## Open (from the tracks and the integration, for a later ticket)
- [ ] navier-stokes and nbody: the profiled code allocates in hot loops again (Wasm collections 1 → 74 and 0 → 858; navier-stokes 1.37 native, 2.07 Wasm on uu; `project` and `addFields` +850 M and +210 M instructions); find the allocating op (log/04 step 8)
- [ ] acorn-parse: still about 1.45× (native) / 1.8× (Wasm) its time before CTK-JS-017 Track C
- [ ] props keeps one map check per loop iteration: the virtual Point's `addition_guard` counts as a transition of unknown objects in maps.ts, so R2c does not hoist it
- [ ] props at bench size overflows int32 in `t` once (iteration 4,660,587) and the rest of `run` is generic; the training size never shows it (S7: stop narrowing after one recompile)
- [ ] uu rises with the same instructions executed (Track 1: collatz 1.31, fib 1.11, numstr 1.07, strsearch 1.08; Track 2: props, sched): code placement suspected, not shown
- [ ] R6: the backend's spills, moves and 32-bit address computation (a later ticket)
