---
Title: Diary
Ticket: CTK-JS-021
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ics.ts
      Note: the fix
    - Path: repo://apps/js/src/whole.ts
      Note: the fix
ExternalSources: []
Summary: 'The design-and-build agent''s diary for CTK-JS-021: finding why profiled navier-stokes and nbody allocate again after CTK-JS-018, the fix, the test, the gate and the timing.'
LastUpdated: 2026-12-11T21:36:45.664612503-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The design-and-build agent's diary for CTK-JS-021. Worktree `compiler-toolkit-wt/js-021-alloc`, branch
`ctk-js-021/alloc-regression`, from origin/main 08bafb2 (CTK-JS-018's integration report merged). Entries oldest first.
Scratch files are under the session's scratchpad (`$S` below: `/tmp/claude-1000/s/311601399593/scratchpad`); what
matters is copied into `sources/` and `scripts/`.

## Step 1: The request, and reproducing the regression on the laptop

The coordinator's brief opens the ticket. I read AGENTS.md, CTK-JS-018's integration diary (step 8, the finding),
`sources/integration/timing/gc-counts.md` and `laptop-navier-stokes-ir.txt`, then built both trees' profiled
navier-stokes and nbody and ran the Wasm builds, which print their collections. The regression reproduces exactly.

### Prompt Context
**User prompt (verbatim):** The coordinator asked: "Should I open the allocation-regression ticket and the
re-speculation ticket next?" The user said "yes". The standing rules, from the user's earlier messages (as the brief
quotes them): "don't overtest / test just barely enough / set up gate setup up front (and make it part of the design
doc)"; "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)";
"make sure to tell the workers not to overtest and instead move swiftly with targeted tests (using the gate runner
scripting capabilities to the best of your abilities, and assessing midcourse how well the testing is going or if it's
slowing us down)". Mid-task, the coordinator relayed: the user said "again, minimal testing, let's move forward."
**Assistant interpretation:** Find which part of CTK-JS-018 brought allocation back into profiled navier-stokes and
nbody, fix the cause, lock it in with one focused test, one narrowed native checkpoint, one uu timing request, a PR and
a vault report.
**Inferred user intent:** Recover navier-stokes (1.37×/2.07× slower profiled) without losing CTK-JS-018's gains, cheaply.

### What I did
- `git worktree add -b ctk-js-021/alloc-regression ../compiler-toolkit-wt/js-021-alloc origin/main`; `npm install`.
- The before tree is the existing worktree `compiler-toolkit-wt/js-018i-base` (c028429, CTK-JS-018's base).
- In both trees: `node --conditions=ctk-source tools/bench-js/bench.ts build --workloads navier-stokes,nbody --builds
  ours-pgo,ours-pgo-wasm --work $S/{before,after}`.
- `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node tools/bench-js/js/wasm-run.mjs X.pgo.wasm`, stderr:

```
before navier-stokes-N30-SEED49734321
NavierStokes 30 8898 run_ns 558603429 gc 1
before nbody-3000000
-166397 run_ns 3319949306 gc 0
after navier-stokes-N30-SEED49734321
NavierStokes 30 8898 run_ns 1456968091 gc 74
after nbody-3000000
-166397 run_ns 2255115219 gc 858
```

### What worked
- The collection counts are CTK-JS-018's exactly (1 → 74, 0 → 858).

### What didn't work
- `node … apps/js/src/cli.ts tjs --whole --profile P.json X.js` failed with
  `Error: ENOENT: no such file or directory, open '/tmp/ctk-js-uOpSPg/stdout'` from `capture`: the CLI takes the
  program as the first argument after the command, so `--whole` was read as the program. With the program first (and
  its `.listing`, which needs no capture) it works: `cli.ts tjs X.listing --whole --profile P.json`.

### What I learned
- 858 collections of a 4 MiB semispace (`rtq/gc.ts` SEMISPACE_BYTES) over 3,000,000 `advance` calls is about 1,150
  bytes per call: some 70 HeapNumbers, about one per double field store (75 per `advance`).

## Step 2: Isolating the two causes

Two experiments and a reading of the tjs settled it without a bisection: the two workloads allocate for two different
reasons, both in apps/js's lowering of CTK-JS-018's new ops (`whole.ts` and `ics.ts`), neither in maps.ts.

### What I did
- `scripts/01-gcwasm.ts` (compileWhole as ours-pgo-wasm with extra options; prints tjs with `$DUMP`):
  `eliminateLoads: false` still gives navier-stokes `gc 74` and nbody `gc 858`. So not R2/R2c.
- tjs of navier-stokes (`cli.ts tjs …N2….listing --whole --profile …profile.json`) in both trees; `addFields` and
  `project` (`sources/{before,after}-addFields.tjs`, `sources/{before,after}-project-speculative.tjs`). The speculative
  regions have the same ops in both (10 keyed_load, 4 keyed_store, 3 float64_to_tagged…); what changed is that every
  keyed access now carries a bailout state (`bail=1`, R1e), and `p[currentRow] = 0` is
  `keyed_store %a2, %720, %897, %896, doubles=0, bail=1`.
- nbody's `advance` (`sources/after-nbody-advance-speculative.tjs`): `float64_to_tagged %55` then
  `store_field %29, %61, %60 .x @24 double`, for every field.
- `cli.ts run nbody-2000.listing --whole --profile … --count-bailouts` on main: one bailout in the whole run
  (`bailout #d80fb3b42a47@43 check_maps x1`), so nbody's allocation is in the speculative code itself.

### What I learned
- **nbody:** whole.ts's `storedDoubles` (CTK-JS-015: a `float64_to_tagged` whose only uses are stores is not lowered;
  the store takes the f64) recognizes `named_store` and `keyed_store`, not R1's `store_field` and `store_transition`.
  So each split store boxes its double first (a HeapNumber per store), and `lowerStoreField` then copies the box's
  value into the field's own box. Before R1 the same stores were `named_store` and fused.
- **navier-stokes:** a keyed site's `doubles` attribute (keyedDoubles: did the training run see a HeapNumber loaded or
  stored *there*) decides whether double-element arrays are handled inline. `p[i] = 0` always stores a Smi, so it is
  `doubles=0`, but `p` holds doubles. Before R1e the double kinds went to the miss handler, a JSSetKeyed call: slow, no
  allocation. R1e made the miss a bailout, so every call of `project` leaves its speculative region at the first
  `p[i] = 0` and runs the rest (both loops, the `lin_solve` call) in the generic region, which boxes every double it
  stores. The same holds for loads at sites trained on Smis (set_bnd, addFields' `s[i]`).

### What was tricky to build
- The tjs of `project` looks unchanged at a glance (same op counts); the cause is an attribute plus a changed miss
  semantics, visible only when both are read together with `lowerKeyedStore`.

## Step 3: The fix, and the experiments that confirm it

Both fixes are local to apps/js's lowering. The store fusion gets R1's stores; keyed accesses handle every fast
elements kind inline whatever the profile, and the `doubles` attribute is deleted (with `keyedDoubles`).

### What I did
- First as one-line experiments (`whole.ts`: `true` for the doubles argument, then `storedAt` with `store_field` and
  `store_transition`), each measured with `01-gcwasm.ts` + `wasm-run.mjs`:

```
stores only inline for double kinds:        NavierStokes 30 8898 run_ns 801334572 gc 13
loads and stores inline for double kinds:   NavierStokes 30 8898 run_ns 780356051 gc 1
nbody, keyed fix only:                      -166397 run_ns 3046390851 gc 858
nbody, + store_field/store_transition fused: -166397 run_ns 1092429153 gc 0
```

- Then the real change: `ics.ts` `lowerKeyedLoad`/`lowerKeyedStore` lose their `doubles` parameter (every fast kind
  inline); `tjs.ts` `keyed_load`/`keyed_store` lose the `doubles` attribute; `whole.ts` loses `keyedDoubles`, and
  `storedAt` counts `store_field` and `store_transition` (value at index 1). `npx tsc --noEmit -p apps/js`: clean.
- Rebuilt both workloads (`$S/fix-*.wasm`): navier-stokes `gc 1`, nbody `gc 0`.
- Native, named (`scripts/02-native-named.ts`), callgrind (`valgrind --tool=callgrind ./native/ctkc-wasi ./ns.so
  program`), by function (`scripts/03-cg-names.py`; `sources/callgrind-navier-stokes-{before,fix}.txt`):

| | c028429 (before) | 08bafb2 (CTK-JS-018) | fix |
|---|---:|---:|---:|
| total | 6,651,486,917 | 8,109,836,874 (integration diary) | **5,835,951,778** |
| `lin_solve#direct` | 4,195,679,631 | 4,038,577,094 | 4,038,577,094 |
| `project#direct` | 587,914,040 | 1,437,598,968 | 561,356,362 |
| `addFields#direct` | 215,439,151 | 425,919,383 | 233,710,774 |
| SetElement, FastElementStore, GetElement, JSSetKeyed | 621 M together | | SetElement 29 M |

### Why
- Deleting `doubles` rather than keeping it with a JSSetKeyed miss: a training run's values never say which elements
  kind an array has when timed (the interpreter has no elements kinds), so the attribute rested on the wrong fact. The
  inline double path is a few instructions; a load boxes only what is not a Smi (float64ToNumber makes integral doubles
  Smis), as JSGetKeyed did. Unprofiled code already took this path (keyedDoubles returned true without a profile).

### What worked
- navier-stokes now executes 12 % fewer instructions than before CTK-JS-018 (the element builtins it called are gone),
  not just the 22 % it gained back.

### What warrants a second pair of eyes
- `storedDoubles` now skips lowering a `float64_to_tagged` feeding `store_field`/`store_transition`; their lowerings
  take `{ f64 }` on every path (Tagged field: boxed there; Double field: Smi, new box or into the box; bailout: the
  resume state carries the f64, not the box). Checked by reading `lowerStoreField`/`lowerStoreTransition`.

## Step 4: The focused test

A new corpus program and one test file lock in both causes, cheaply, with the collector's interval mode as an
allocation counter.

### What I did
- `apps/js/corpus/inplace.js`: nbody's pattern (a body whose fields start as Smis, double fields updated by split
  stores), addFields, and navier-stokes' `p[i] = 0` into a double array followed by double work in the same loop.
  `npm run corpus -- inplace` (node 22.23.5): `inplace.js: 11 bytes of output`, `1748629248`.
- `apps/js/test/inplace.test.ts`: self-trained profile (`recordProfile`), `compileWhole(…, { profile, tierUpOnEntry,
  gc: { interval: 1 } })`, built as Wasm, run in-process; the module's `gc_count` is then its allocation count. Both
  `tierUpOnEntry` settings. Asserts node's output and fewer than 1,000 allocations.
- `node --conditions=ctk-source --test test/inplace.test.ts`: with the fix, 247 allocations each; with `src/` stashed
  (main), 40,247 each (20 per iteration): the test fails on main and passes with the fix. 21 s wall.
- The corpus count in `tjs.test.ts` (`assert.equal(functions, 109)`, every integer function of the corpus): ran it,
  passes (68 s): inplace.js adds no integer function.

## Step 5: The V8 comparison, through trace-repl

A short comparison, as the project rule asks of an apps/js optimizer design: does TurboFan's code for the same two
patterns allocate, and how does it avoid it? It does not, and the reasons fit the fix (design doc §4).

### What I did
- `trace-repl capture inplace.js --variant inplace --keep program -o $S/tr` in `apps/js/corpus` (6 functions, 3
  TurboFan compiles, 0 deopts, 2.16 s); `trace-repl serve --archive $S/tr --addr 127.0.0.1:3811`; queries with
  `trace-repl eval`. Result: `sources/v8-inplace-turbofan.json`.
- Allocate nodes in TurboFan's last graph: `{'advance': 0, 'addFields': 0, 'project': 0, 'run': 0}`.
- `p[i] = 0` (offset 12, feedback `StoreKeyedSloppy MONOMORPHIC`): node 110 `StoreElement`, node 143 `Float64Constant`
  at the same site. The store IC's map carries the double elements kind; the value is not consulted.
- `b.x += …`: `CheckMaps`, `LoadField` ×2 (box, value), `StoreField` into the box.

### What didn't work
- The first query cell, `v8.functions().map(n => … stages("turbofan").names() …)`, failed:
  `QueryError: [absent] (top) was not compiled by TurboFan in inplace`. The second redeclared `const v8`:
  `SyntaxError: Identifier 'v8' has already been declared` (a session's top-level names persist). Plans are lazy:
  `.count()` returns a plan, `q.run(plan)` evaluates it.

## Step 6: Gate plan, the checkpoint request, the timing request, and a mid-course note on testing cost

The gate setup went into the design doc (§5.2) before the request: the plan's real output, then the narrowed command.
The checkpoint and the one timing request were sent together.

### What I did
- `npm run -s gate -- plan checkpoint --base 08bafb2`: `changed: apps/js`; 13 demands (test/apps/js x64+arm64,
  test/tools/bench-js, two type-checks, ladder/js ×2, bench-js ×2, stress/js-gc ×2, bench-js-programs ×2); no real-world
  C suites. Pasted in the design doc.
- `npm run -s gate -- checkpoint --base 08bafb2 --no-supersede --detach --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs`:

```
bling: copied 4011 files of tree 21d70dd2f8568db4 in 24.4 s
uu: copied 4011 files of tree 21d70dd2f8568db4 in 34.7 s
submitted r4370: checkpoint ctk-js-021/alloc-regression: 927 items, expected about 2 h (measured times)
```

- `OUT=$S/timing tools/bench-js/uu.sh js021-after --workloads kernels,programs --rounds 3 --builds
  node,ours,ours-pgo,ours-wasm,ours-pgo-wasm` (26 items). Base numbers come from CTK-JS-018's integration runs:
  `git diff --stat 16787a1 08bafb2 -- apps tools packages .gate.d` printed nothing, so js018i-after-k/p (r4150, r4260)
  timed this branch's base compiler with the same harness. Kernels: 3 rounds here against their 5.

### Mid-course note on testing cost
- Local testing so far: one new test file (21 s, run twice: with the fix and with `src/` stashed to see it fail on main)
  and the corpus-count test (68 s; needed because a corpus program was added). The experiments that found the cause
  were builds plus one Wasm run each (about 20–30 s per build) and two callgrind runs (a few minutes); they did the
  work a bisection would have, without a gate request. No gate `test` request was sent before the checkpoint: the
  change is small, the focused test covers both causes, and the checkpoint's suites are the ones a `test` would run
  plus the JS benchmarks' and stress checks. The cost that dominates is the checkpoint's own: `explain r4370` at start
  estimated test/apps/js on x64 at "about 985.2 min left" (on arm64 27.3 min), so the x86-64 queue, not the testing
  plan, decides when this ends.

## Step 7: The pull request, opened while the requests run

PR #81 (https://github.com/go-go-golems/compiler-toolkit/pull/81) opened with the cause, the fix, the breaks and the
test; verdict and timing are filled in when they arrive. `scripts/04-compare.py` compares three runs per workload
(c028429 = js018i-before, base 08bafb2 = js018i-after, this branch), with the Wasm builds' collections. Checked on
CTK-JS-018's own runs: it reproduces their kernel geometric means (ours 0.997, ours-pgo 0.875, ours-wasm 1.022,
ours-pgo-wasm 0.919).

`explain` 17 min in: r4370's test/apps/js on bling "about 15.9 min left", ladder/js x64 done, bench-js-programs x64
"waiting for memory on uu: 14.7 GiB predicted, 49.7 GiB of 50.2 GiB planned" (the timing request's build holds
memory); r4384's build item "running on uu for 11.4 min". The queue on uu, not the testing plan, sets the pace.

## Step 8: r4370 fails on two things the local tests did not cover; fixed, cancelled, resubmitted as r4505

The first checkpoint found two failures after 47 minutes, both from adding a corpus program and a test, none from the
fix itself: 668 of 675 items that ran passed, including ladder/js, stress/js-gc and the arm64 bench-js suites.

### What didn't work
- `typecheck/apps/js @x64` (`npm run gate -- log r4370 typecheck/apps/js`):

```
test/inplace.test.ts(23,34): error TS2322: Type '(fd: number, b: number[]) => undefined' is not assignable to type '(fd: number, bytes: Uint8Array<ArrayBufferLike>) => void'.
```

  My one local `npx tsc --noEmit -p apps/js` ran before the test file existed (step 3). Node's type stripping does not
  check types, so `node --test` passed.
- `test/apps/js @arm64`: `generic-coverage-{1,2,3}.test.ts`, checks off and on: "coverage of the corpus (programs N of
  3) … Expected values to be strictly deep-equal". `test/generic.ts` pins the corpus's function counts per share
  (every third program), so a new corpus program changes them. I had checked tjs.test.ts's corpus count but not these.

### What I did
- `test/inplace.test.ts`: the WASI `write` takes `b: Uint8Array`. `npx tsc --noEmit -p .` in apps/js: clean.
- `CTK_JS_COVERAGE=1 node --conditions=ctk-source --test test/generic-coverage-$i.test.ts` for i = 1..3:
  `functions: 232, int32: 56, generic: 84`, `141, 28, 41`, `147, 25, 33`; totals 520/109/158 (514/109/158 before:
  inplace.js adds 6 functions, none with an int32 or a generic version). `COVERAGE` and `COVERAGE_SHARES` updated.
- Committed and pushed; `npm run gate -- cancel r4370` (no point running the rest of a known
  failure); record in `sources/r4370-cancelled.txt`.
- Resubmitted the same narrowed checkpoint: `submitted r4505: checkpoint ctk-js-021/alloc-regression: 927 items,
  expected about 2 h 45 min (measured times)`.
- The timing request r4384 keeps running: it timed tree 21d70dd2, whose compiler is this branch's (the fixes touch
  only tests).

### What I learned
- Adding a corpus program has three pinned counts to update, not one: `tjs.test.ts` (integer functions),
  `generic.ts` COVERAGE and COVERAGE_SHARES. A `test` request first would have found both failures in minutes; I
  skipped it to save a round trip and paid 47 minutes instead. Testing-cost note: the right minimal step after adding
  a corpus program is one gate `test`, not a local guess at which pinned counts it moves.

## Step 9: Every step as a script, every intermediate in the ticket

At the coordinator's relay of the user's request ("save scripts and other important intermediary files in the ticket's
scripts/ and co as well, so we can trace your steps"), the commands of steps 1–8 that ran inline are now numbered
scripts, and the dumps they produced are under `sources/`.

### What I did
- `scripts/05-build-both.sh` (step 1's builds), `06-wasm-gc.sh` (the collection counts), `07-dump-ir.sh` (tjs, mid and
  the extracts of step 2), `08-bailouts.sh` (nbody's bailout count), `09-experiments.sh` (the `eliminateLoads` toggle
  and the three one-line experiments, applied to a scratch worktree and reverted), `10-callgrind.sh` (named native
  builds and callgrind, step 3), `11-local-tests.sh` (every test run by hand: steps 4 and 8), `12-v8-trace-repl.sh` with
  `12-v8-query.js` (step 5), `13-gate.sh` (the plan, the checkpoint, the timing request). `bash -n` on each: clean.
- `sources/ir/`: nbody's Wasm-build `run`/`advance` tjs, `project`'s tjs before and after with `project.tjs.diff`, `addFields.tjs.diff`, `addFields`' optimized mid before and after,
  the calls of nbody's `advance#direct` before and after. `sources/plan-checkpoint.txt`: the plan of step 6.
- Not kept (the user: "big files that don't relaly have to be committed, no real need"): the whole-program tjs dumps
  (320–410 KB each; `07-dump-ir.sh TREE OUT SIDE` writes them as `OUT/SIDE-ns.tjs`, `OUT/SIDE-nb.tjs`), the `.so`/`.wasm`
  builds and callgrind's raw outputs (tens of MB; `05-build-both.sh`, `09-experiments.sh`, `10-callgrind.sh`). The
  function excerpts and counts the design doc cites are kept.

## Step 10: After the laptop's reboot: the timing recovered, and a cost found

The laptop rebooted at 22:53 on 2026-12-11 and killed the clients of both requests. The requests themselves went on at
uu. This step used no local build or test. The timing confirms the fix on its two targets and shows a regression in
crypto that the design doc had argued would not matter; the doc is corrected.

### What I did
- r4384 (`PASS after 71.6 min`, 27 items, tree 21d70dd2, HEAD cc492ba): merged results were on uu,
  `~/ctk-uu/results/js021-after.{json,md,state.txt}`; copied with scp into `sources/timing/`.
- `scripts/04-compare.py` on js018i-before-{k,p}, js018i-after-{k,p} and js021-after → `sources/timing/uu-compare.md`;
  `scripts/14-timing-summary.py` (means without splay, binary sizes) → `sources/timing/summary.txt`.

### What worked
- Profiled, ms, c028429 → main → this branch: navier-stokes native 378 → 518 → 342, Wasm 790 → 1637 → 863; nbody native
  3123 → 1748 → 996, Wasm 2057 → 1879 → 896. Collections 1 → 74 → 1 and 0 → 858 → 0; no other count changed.

### What didn't work
- crypto, profiled: native 447, 447, 447 → 518, 521, 518 ms; Wasm 2157, 2167, 2111 → 2835, 2862, 2946 ms, both runs on
  CPU 15, unprofiled builds and node within 4 %. Binaries +2.3 % and +5.2 %. Probably the double path now inline at every
  keyed site; not profiled, so a hypothesis. acorn-parse (1.13, 1.21) and deltablue's Wasm (1.17) rose too, less clearly.
- splay's rise (1.42 to 1.65) is in every build, node included: the machine.

### What I learned
- navier-stokes' instruction count (12 % below c028429's) did not stand for the other programs. I had measured only the
  two targets locally and wrote in the design doc that nothing said the inline path's code size mattered.

### Corrections to earlier entries
- Step 2 says every call of `project` bails out. navier-stokes' bailouts were not counted; that is read from the IR and
  from the experiments (74 → 13 with the stores fixed, → 1 with the loads too). That `set_bnd` and `addFields` are the
  loads concerned was not traced either.
- Step 9's scripts 05 to 13 were written afterwards from the commands of steps 1 to 8, which ran inline. They passed
  `bash -n` but were not run in that form.

### What should be done in the future
- Measure sending double arrays at untrained *load* sites to a cold runtime call (not a bailout), stores staying inline,
  on crypto, acorn-parse and navier-stokes together (design doc §8).

## Step 11: r4505 cancelled unfinished; the verdict moves to the integration run

The user wants all open tickets merged together and tested once on the combined result, so the coordinator asked for this
branch's checkpoint to be cancelled. It was still active when I checked (the gate accepts a cancel only from the
worktree that sent the request), so I cancelled it from here. No new checkpoint is sent.

### What I did
- `npm run gate -- cancel r4505`, then `status r4505`:

```
CANCELLED after 97.2 min  checkpoint ctk-js-021/alloc-regression on 68b7ae620eab7f06 (r4505)
  386 items run, 418 already proven, 123 not run (cancelled); about 33.5 min of job time not spent
```

- The ledger just before: "927 required items: 804 passed, 0 known failures (suites that allow them), 123 pending", all
  123 of them `test/apps/js @x64`. Everything else asked for had passed on both architectures, `test/apps/js @arm64`
  (which failed in r4370) and the type-checks included.
- GitHub Actions on 2f9c6a3: `test` pass (1h20m36s), `gb-firmware` pass.

### What warrants a second pair of eyes
- This branch has no passing verdict of its own. The integration run should include `test/apps/js` on x86-64.

## Step 12: crypto: the cause measured, and not quite the one I had guessed

The user had PR #81 merged (b1550ba), so crypto's slowdown is on main. The coordinator asked for it to be fixed here:
confirm the cause with one count, then the smallest fix that keeps the navier-stokes and nbody gains. Branch
`ctk-js-021/crypto` from origin/main (203806b) with 0ec75d0b cherry-picked; no checkpoint and no timing request, since one
integration run covers everything. Every heavy command goes through `batch`.

### What I did
- `bench.ts build --workloads crypto,navier-stokes,nbody,acorn-parse --builds ours-pgo --work …/compiler-toolkit-wt/_js021`
  once, then `scripts/15-counts.sh WORK SIDE TREE PROGRAM…`: the same listings and profiles compiled by each tree, run
  at the timed size under callgrind, output compared with node's. A second worktree, `js-021-base`, holds 08bafb2 and
  later 203806b.
- crypto, 08bafb2 against main now: **7,459,891,201 → 8,967,294,572** (+20.2 %). All of it is in the functions that
  inline `am3`'s loop (`montSqrTo` 3,023 M → 3,535 M, `bnpSquareTo` 2,164 M → 2,644 M, `montMulTo`, `montReduce`,
  `bnModPow`, `bnpExp`); the runtime builtins are unchanged.
- Variants, the first in the tree, the next three through temporary environment switches (not committed):

| variant | crypto, instructions |
|---|---:|
| a double at an untrained load: a cold runtime call (my candidate) | 8,534,779,176 |
| … a miss, as 08bafb2; stores inline | 7,456,243,195 |
| … a Smi when it is one, else a miss; stores inline | 7,551,280,212 |
| loads and stores both a miss | 7,454,954,646 |

- The fix: at a load that bails out on a miss and whose profile saw no double, `untag_int32` as the only reader gives the
  third variant and any other reader the cold call; other loads and all stores stay inline.

### What I learned
- The design doc's guess (code size, or values forced out of registers) was the wrong level. The stores' inline double
  path costs nothing. What costs is a path that calls or allocates and **returns** into the loop. In 08bafb2 every rare
  path of the loop bailed out of it. The likely mechanism is that what mid knows about memory does not survive a call, so
  the array's map, elements and length are read again; I did not trace which pass loses what.
- A load read only as an int32 loses nothing by missing on 1.5: its guard would bail out on it anyway.

### What didn't work
- The candidate alone recovered 29 % of the regression.
- First version of the structural test: it counted `JSGetKeyed` calls, found 2 where 1 was expected, and so showed that
  the *generic* region's load had also been given the cold call. The rule is now limited to loads that bail out. That
  test would have passed on main's code, whose extra path allocates without calling `JSGetKeyed`; it now asks that the
  speculative loop contain no call at all, and fails with main's `src/`.
- Scripts 09 and 10, written after the fact (step 9), compiled with the ticket's own tree whatever tree they were given:
  an import resolves from the script's place, not the working directory. Fixed (the script is copied into the tree).

### Tests
- `test/inplace.test.ts`, 4 of 4: the two allocation counts, the loop without a call, and loads trained on integers given
  arrays with fractions, -0, NaN, 2^32 - 1, -2^31 and a hole, against node's own results.
- `CTK_JS_GUARDED_PROGRAMS=elementkinds,arrays … test/guarded-wrong.test.ts` (profiles of Smis only, of doubles only, a
  seeded mix; native): 2 of 2. `npx tsc --noEmit -p .`: clean.

## Step 13: The four programs on the committed fix

Instructions of the profiled native builds at their timed sizes (`sources/counts-crypto.txt`), 08bafb2 → main (203806b)
→ 5c15b73:

| program | 08bafb2 | main | fix | ÷ 08bafb2 | ÷ main |
|---|---:|---:|---:|---:|---:|
| crypto | 7,459,891,201 | 8,967,294,572 | **7,567,847,038** | 1.014 | 0.844 |
| navier-stokes | 8,109,839,319 | 5,835,954,908 | **5,824,191,880** | 0.718 | 0.998 |
| nbody | 25,621,485,950 | 14,385,736,035 | **14,235,736,048** | 0.556 | 0.990 |
| acorn-parse | 26,142,579,972 | 26,142,694,546 | **26,142,599,534** | 1.000 | 1.000 |

### What I learned
- acorn-parse executes the same instructions with and without PR #81, so its 1.13 and 1.21 in r4384 were not extra work.
  Step 10 had called it probably affected; the report is corrected.
- crypto's count moved from 7,551 M to 7,568 M when the rule was limited to loads that bail out on a miss: the others
  read doubles inline again, as on main.

### What warrants a second pair of eyes
- Nothing here was timed, and the Wasm builds were not measured at all. crypto's Wasm build had regressed the most (1.33).

