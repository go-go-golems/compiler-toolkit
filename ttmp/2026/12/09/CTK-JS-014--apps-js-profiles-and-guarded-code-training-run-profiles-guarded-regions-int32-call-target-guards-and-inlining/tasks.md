# Tasks

## S1 — profiles (done, waiting for #54 before S2)

- [x] Profile recording in the ign interpreter (src/profile.ts, ir.ts hooks): kinds, overflow, call targets, map
      paths, holders, keyed accesses, hotness
- [x] Function keys (program.ts `functionKey`), the same as trace-repl's v8 domain
- [x] `ctk-js-profile/1`: reading, versions, merging runs; CLI `profile`, `profile show|merge`
- [x] tjs reads a profile (`speculateWhole`/`compileWhole` `{ profile }`), not acting on it
- [x] tools/bench-js: train n per kernel, `train`, `--train-n`, builds ours-pgo and ours-pgo-wasm
- [x] corpus/profiles.js; test/profile.test.ts; interp.test.ts records
- [x] tier-1 suite `gate/46-profiles.ts`
- [x] the profiles against V8's feedback through trace-repl (scripts/01, 02; CTK-JS-012 §8.1)

## After CTK-JS-013 (PR #54) merges

- [x] Merge origin/main (16c958e); timing baseline before the first guarded-region change (uu 1.432, bling 1.177)
- [x] S2: guarded regions with a cold generic region (D3), int32 from the profile (where it pays), bailout states
      with resume blocks, bailout counters (S7)
- [ ] S2: derived-pointer verifier after the optimizer (toolkit): open (diary step 7)
- [x] S4: call-target guards (`check_closure`), direct calls of speculated callees, profile-weighted inlining
      (mid HOT_CALL, maxHotCallee)
- [x] S3/S5 parts that need a profile: float64 from feedback (`untag_float64`); escape analysis not done
- [x] S7: failed-guard counts merged into profiles (`--count-bailouts`, `withBailouts`, failed sites not narrowed)
- [x] mid value numbering of pure f64 ops: not needed (coordinator: gvn already merges them)
- [x] mid: `x * 2.0` as `x + x`; x64: signed trunc_sat in one cvttsd2si
- [x] `untag_int32` cold path accepts an int32-valued HeapNumber (CTK-JS-012 §8.1)
- [x] each guarded-region change shown with trace-repl's two-variant comparison (scripts/03, sources/two-variants)
- [x] Adversarial profiles (Smis only, doubles only, seeded, every guard failing, seeded failures under gc stress):
      native and Wasm (TK_CHECKS), `CTK_JS_GUARDED_PROGRAMS=all` against the static compile
- [x] ours-pgo builds into the defaults and the gate's bench-js suite
- [ ] Timing after; series training-size sensitivity (train 40000 vs 50000)
- [ ] Narrowed checkpoint; GitHub Actions (no runs: the branch has no PR)
