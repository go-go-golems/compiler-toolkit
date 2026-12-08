# Tasks

## Done
- [x] Survey the workbench's Tix compiler, the toolkit, the corpus (Step 1)
- [x] Toolkit: a rule's `.when`/`.to` receive the matched value (08752d5; test, types test, guide)
- [x] Parser with positioned errors, Tix IR, f32/f64 evaluator with running error bounds
- [x] Passes: inline, split-sum, split-k, split-max, contract
- [x] Fusion (thread and block mode, gate), loop scheduling (tiled contractions, split-k), warp lanes, as passes over a kernels IR
- [x] CUDA emitter: byte-identical to the workbench on 120 units (6 programs + 6 fixture functions x 10 configurations)
- [x] Stage graph, CLI (`bin/tix.ts`), README
- [x] GPU runner (`src/remote.ts`), `npm run test:gpu`: 95 units, 8,900 case-runs bit-exact on the GB10
- [x] Decide on the C target: not built (diary Step 3)
- [x] README as a showcase (diary Step 5); script 03 regenerates and checks its outputs and excerpts

## Open
- [x] Decide on the bounds-check gap inherited from the workbench: a read whose bound depends on the shape symbols is not checked (diary Step 5). Closed after the PR #2 review: such a read must be proven inside its axis, or it is refused (`03-diary-review-fixes.md` Step 2)
- [ ] Measured autotuning by GPU time (optional): time the `SchedulePlan` alternatives with `runCuda({benchmark, timed})`
