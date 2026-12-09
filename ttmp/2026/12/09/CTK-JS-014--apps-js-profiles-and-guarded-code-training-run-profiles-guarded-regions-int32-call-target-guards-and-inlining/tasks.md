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

## After CTK-JS-013 (PR #54) merges

- [ ] Merge origin/main; timing baseline (uu, bling) before the first guarded-region change
- [ ] S2: guarded regions with a cold generic region (D3), int32 from the profile, resume frame states, bailout
      counters, derived-pointer verifier after the optimizer (toolkit)
- [ ] S4: call-target guards, direct entries for speculated calls, profile-weighted inlining (toolkit)
- [ ] S3/S5 parts that need a profile (float64 from feedback)
- [ ] S7: failed-guard counts merged into profiles
- [ ] Adversarial profiles (Smi everywhere, doubles everywhere, wrong maps, random, bail-always) on every engine and
      under the collector's stress mode
- [ ] ours-pgo builds into the defaults and the gate's bench-js suite
- [ ] Timing after; series training-size sensitivity (train 40000 vs 50000)
- [ ] Narrowed checkpoint; GitHub Actions
