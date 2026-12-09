# Tasks

## Done (round 1, 2026-12-08)

- [x] A. `keepGcRoots({ mode: 'precise' })` in packages/mid: root stack, reservation and overflow, reloads, SSA repair,
  derived-pointer check (TK_CHECKS); tests in both modes (`test/gcroots-precise.test.ts`)
- [x] B. Marks in the tjs (lower.ts, whole.ts, boundary.ts) and rtq lowerings; apps/js runs the pass (`keepRoots`)
- [x] C. HeapObjectSize and tagged-field visitors generated from the rtq class declarations; the heap verifier (rules
  1, 2, 3, 5, 6); zapping (0xF1)
- [x] D. The collector (runtime/gc.rtq): semispaces, evacuation, Cheney scan, growth; card table, first-object table,
  `WriteBarrier(slot)`; the pending exception as a root
- [x] E. `--gc-interval N`, `--verify-heap` (CLI `run --compiled` / `run --whole`; `gc:` option of compileWhole,
  lowerProgram, compileProgram); the stress column (`test/gc-programs.test.ts`)
- [x] Merges of CTK-JS-003's branch: before A/B (f5460a4), before the final round (f251476)

## TODO

- [ ] Rule 4 of the verifier (class invariants) once CTK-JS-003 has `VerifyString`/`VerifyDictionary`
- [ ] CTK-JS-004's classes: declare them in rtq; the visitors and sizes follow (check the JSObject in-object tail)
- [ ] The stress column on mid's interpreter as a gate suite (today: `CTK_JS_GC_ENGINES=mid,wasm,native` by hand)
- [ ] Merge origin/main (through CTK-JS-003's branch, whose merge of main resolves its own conflicts)
