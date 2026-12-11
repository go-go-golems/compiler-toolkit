# Tasks

## Design (done)

- [x] Evidence for each item (scripts 01–04, sources/), toFixed's state
- [x] design-doc/01: six items, three build tracks, questions, breaks

## Track A — shared compiler code (packages/mid, packages/backend, apps/js runtime)

- [ ] A0 timing and React compile table before (uu, bling)
- [ ] A1 D1: no per-call zero stores; the collector fills the root stack above its top; verifier rule
- [ ] A2 D2 (one save per root per path), only if A1 leaves React's allocate slope above 1.3 on uu
- [ ] A3 D8: `i64.mulh_u`/`i64.mulh_s` in mid, the interpreter and every backend
- [ ] A4 D9: division by constants in simplify; rtq's Div10/UMulHigh64 replaced
- [ ] A5 timing after, checkpoint, `pr` verdict

## Track B — native branches (packages/backend)

- [ ] B0 timing before
- [ ] B1 D10: split and/or/select conditions into branch chains before selection (x86-64, AArch64, RV32)
- [ ] B2 AArch64 redoes a compare with other uses
- [ ] B3 timing after, checkpoint, `pr` verdict

## Track C — apps/js calls, inlining, allocation sinking

- [ ] C0 timing before
- [ ] C1 D5: own-field sites without the holder path unless a dictionary receiver was seen
- [ ] C2 D3: `call_targets` (up to four targets, local fallback)
- [ ] C3 D4: inlining of hot calls in tjs (V8's bytecode limits)
- [ ] C4 D6: `construct_targets`
- [ ] C5 D7: virtual objects, `MaterializeObject`
- [ ] C6 timing after, narrowed checkpoint (x86-64, AArch64), CI
