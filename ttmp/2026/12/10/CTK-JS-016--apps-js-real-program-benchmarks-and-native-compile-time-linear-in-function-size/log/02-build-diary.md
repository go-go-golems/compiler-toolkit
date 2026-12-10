---
Title: Build diary
Ticket: CTK-JS-016
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build agent's diary for CTK-JS-016: phases P0–P6 of design-doc/01, every command, failure, compile-time curve and timing table, and the commits."
LastUpdated: 2026-12-10T07:26:47.144346383-05:00
WhatFor: ""
WhenToUse: ""
---

# Build diary

The build agent's diary for CTK-JS-016 (the design agent's is 01-diary.md). Worktree
`compiler-toolkit-wt/js-016`, branch `ctk-js-016/real-programs`. Laptop: i7-1165G7, 8 threads; node v24.18.0 runs the
compiler; node v22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`) captures. Scratch:
`/tmp/claude-1000/s/311601399593/scratchpad` (below: `$S`). Chronological, oldest first.

## Step 0 — the request

The user, 2026-12-10, on the design's questions: "design questions: go with your recommendations".

The coordinator's brief to this agent (abridged where it only lists paths):

> You are the build agent for ticket **CTK-JS-016** in compiler-toolkit: "apps/js: real-program benchmarks, and native
> compile time linear in function size". The design is written and approved; your job is to implement it, end to end,
> up to an opened pull request. […] Its base, PR #59 (`ctk-js-007/objects`), is now merged into origin/main (merge
> commit e8172b7). First `git fetch origin && git rebase origin/main` […]
>
> ## The user's decisions
> The user answered the design's questions Q1–Q8 (§8) on 2026-12-10: "design questions: go with your
> recommendations". So the decisions are:
> - Q1: DeltaBlue is downloaded data only (the gate fetches it with `g.fetch`), never vendored or in an npm package;
>   raytrace and earley-boyer stay out.
> - Q2: one function builds a program's native code, with `optimizeMid`, for both runWhole and bench-js. The P6
>   "before" timing runs both forms.
> - Q3: `uses` stops being in creation order. That is toolkit 0.3.0 (a minor version). The commit and `docs/guide.md`
>   say how the API changed; add to `docs/design.md`'s decisions.
> - Q4: cold IC miss paths out of line is a separate ticket, not this one.
> - Q5: a size threshold for the allocator only if P5's numbers need it.
> - Q6: a gate suite of its own (`bench-js-programs`) added in P1, with a generous timeout that is cut after P4.
> - Q7: P1 bisects react-ssr's compiled failure at R = 1 and fixes it in apps/js with a corpus case before react-ssr
>   joins the set. Until then the set has nine programs.
> - Q8: report collections per run next to times for splay, deltablue, react-ssr and acorn-parse.
> […]
> ## How to work
> - Your own diary […] Never invent output.
> - Commits: commit and push your own work, in small commits by phase. A toolkit change gets its test, and a type
>   change a case in `packages/toolkit/test/types.test.ts`. […]
> - Phases: follow design §7 in order. If the code shows that the design is wrong somewhere, change the design doc
>   first […]. The compile-time aim is measured: the slopes per pass from the design's scripts […], before and after,
>   on React with and without caches.
> - Refactors: the end result is gated, not each step. Replace old paths directly; no shims. […]
> - Timing (P6): only on uu (`tools/bench/uu.sh`) and bling (`~/ctk-arm64`), never on the laptop. The kernels and the
>   real-program set, before P2 and after P5. Also make the compile-time table. […]
> - Another agent (CTK-JS-015, worktree `js-015`) works in parallel inside apps/js runtime […]. Your apps/js changes
>   (react-ssr's fix, the native build function) should stay small and local so merges stay easy.
> ## Finishing
> 1. The `pr` verdict passes. Push. 2. Open the PR with `gh pr create` […] 3. Wait for the GitHub Actions run […]
> 4. Vault report […] 5. Final message […] Don't merge the PR.

A course correction from the coordinator while I read, quoting the user (2026-12-10): "minimize test burden in both
subagents. things will be tested in full at integration timie, and tests really should be focused on the work at hand
to make progress quickly. btw we can break any backwards compatibility that would make the design more elegant /
streamlined / composable / consistent". What changes: only focused tests of what I touch while working (every toolkit
change still has its test, in both `TK_CHECKS` modes); no milestone `test` requests, no separate checkpoint, no `pr`
event; the final verdict is **one checkpoint with `--suites` limited to what the change reaches, x86-64 only**, with a
few real-world C suites kept as a correctness check on shared code; `test:quickjs` and `test:dist` only if quick;
GitHub CI still checked. Compatibility may be broken where it makes the design cleaner, with no shims; each break is
listed in the minor-version commit, docs/guide.md, the design doc and this diary. The measurements stay.

## Step 1 — rebase, reading, the ticket's decisions

`git fetch origin && git rebase origin/main`: the three ticket commits replayed onto e8172b7 (45c087f now);
`git push --force-with-lease origin ctk-js-016/real-programs:ctk-js-016/real-programs` ("+ 16b7549...45c087f
(forced update)"). Read design-doc/01 in full, 01-diary.md, scripts/ and scripts/programs/, tools/bench-js (js.ts,
bench.ts, render.ts, the test), .gate.d/35-suites-bench.ts and 02-data.ts, the gate user guide chapters 1 and 8.
tasks.md: the answers ticked; changelog: the decisions and the user's testing message; index.md: Overview and Summary
filled.

No `qjs-run` binary on this laptop (searched ~/.cache, ~/code/wesen, the third-party directory: only plain `qjs`
builds, which the check script does not take); with the user's "minimize test burden", `test:quickjs` is skipped
unless one turns up.

## Step 2 — P0 and P1: the programs in tools/bench-js, compile time per stage, one native build (1cef6c6)

- packages/backend: the module emitters (x64, a64) lap `allocate` (critical edges, the memory-size pin, allocate,
  spill slots) and `emit` into compileMid's `times`; the `allocate+emit` lap is gone. Each FunctionStats has
  `ms: { allocate, emit }`. apps/wasm: compileToSo laps `cc`; compileNative returns the Compiled record.
- apps/js: `buildNative(p, so, { optimize, dir })` and `buildWasm(p)` (engines.ts), the one build of a program
  (design Q2): mid's optimizer once per program (its ms kept with the IR), then the backend. runWhole uses both.
- tools/bench-js: `JsWorkload` (kind kernel | program), `JS_WORKLOADS`, `Size` = { n, consts, tag }; programs.ts
  makes a program (Octane pieces concatenated; a driver bundled by esbuild with its constants as a banner, `INPUT`
  a file of the ladder's node_modules); programs/octane.ts the pinned download (`node tools/bench-js/programs/octane.ts`
  printed "downloaded LICENSE … crypto.js" into `_third_party/ctk-js-octane-570ad1c`). Compile records
  (`<build>.compile.json`), a table in the report, two geometric means, a `kind` CSV column; `bench.ts
  compile-time` (compile-time.ts: the design's scripts 01, 03, 06 as one command).
- Failure: `npx tsc` on bench-js: "Type 'Record<string, unknown>' is not assignable to type 'Record<string, string |
  number | number[]>'" — tools/bench's Cell.detail widened to `Record<string, unknown>` (a compile record is an
  object). Failure: the end-to-end test "Cannot read properties of null (reading 'tag')" (the startup program has
  no training size): fixed in the build's log line.
- First check of two programs: `bench.ts check --workloads richards,cookie-many` → "check: 24 of 24 cells print
  node's output (3 workloads × 8 builds)", 1:19 wall.
- First compile-time try (laptop, noisy): `compile-time --synthetic 32,64,128 --workloads cookie-many --no-cc`:
  synthetic slopes simplify 2.37, gvn 2.33, licm 2.10, vectorize 2.07, unroll 2.08, allocate 1.58, emit 1.56.
- Gate: ticket script gate/45-bench-js-programs.ts (suite `bench-js-programs`, fetch `js-octane` with its pin), linked
  (`npm run gate -- link …/gate` → `.gate.d/45-bench-js-programs.local.ts`); `bench-js` now runs `--workloads
  kernels`; the timing family runs `bench-js compile-time …` under timed.sh with no build, timeout 60 → 120 min.
  `npm run gate -- plan checkpoint --base origin/main` loads it (52 demands: the change reaches every suite through
  package-lock.json and packages/).

## Step 3 — react-ssr: the bisection and the fix (3eab16e)

At N 1, R 1 on Wasm (`src/cli.ts run r1.js --whole --engine wasm --check`, 58 s): "uncaught Error: function
logRecoverableError has no IR …", node "444 1427533305". React's renderer had caught an error and gone to its
recovery path, which node never runs. I patched the bundle so node calls logRecoverableError and getThrownInfo once
(captured) and logRecoverableError prints and rethrows: "RECOVERABLE TypeError: undefined is not a function". A
probe program of the page's builtins (toFixed, Array.from with a map function, replace with a function, Object.is,
Symbol.for, …) compiled whole: only `toFixed` threw ("toFixed THROWS TypeError: undefined is not a function"; the
probe's `join` and `map` entries failed in the translator for an unrelated reason, a method in an object literal:
"CreateArrayLiteral … the literal's boilerplate: a constant V8 prints only the kind of"; WeakMap and Promise are
not defined in compiled code; React does not need them here).

Fix: Number.prototype.toFixed in the runtime (Float64ToFixed in conversions.rtq on the exact decimal
DecimalToFloat64 already has; NumberPrototypeToFixed in builtins.rtq). corpus/tofixed.js captured (`npm run corpus
tofixed`: 14511 bytes of output). First compiled run differed on one line: 1e-7 rounded to 1, 0.1, 0.01 …: when the
kept digits are fewer than none (dp + f < 0) the first digit was still tested for rounding up. Fixed; the Wasm
output equals node's ("SAME" on diff); native too. react-ssr at R 1 then "same output as node"; `bench.ts check
--workloads react-ssr`: every compiled build printed "5179 2944188655" as node (the ign cell failed only because I
was editing the toolkit while it ran). react-ssr joined the set (R 200 N 200; check R 20; training R 50 seed 54321).

## Step 4 — the "before" timings

- Old native form (bench-js's `ours` without mid's optimizer, design Q2): a worktree at origin/main e8172b7
  (`compiler-toolkit-wt/js-016-base`), kernels only, `--builds node,ours,ours-pgo --rounds 5`:
  uu `tools/bench-js/uu.sh js016-before-main …` → r3403 PASS after 8:00 (timed job j3404, "at its start 0 cores of
  other work"); bling `01-bling-bench-detached.sh start … js016-before-main …` (exit 0). Results in
  sources/timing/.
- New form, P1 complete (343a064, the base worktree moved there): bling `js016-before` started (pid 2598493); uu
  `js016-ct-before compile-time --rungs react --ics both --workloads programs --synthetic 64,128,256,512,1024`
  submitted. A mistake: I passed `--detach` after the label, which uu.sh hands to the bench runner, not to the gate:
  `js016-before --rounds 5 --detach` failed at once (bench.ts: unknown option; "rsync: … js016-before.csv … No such
  file"); resubmitted without it. The compile-time job ignores the unknown option.

## Step 5 — P2: the toolkit (dd08546, toolkit 0.3.0)

T1 (preds map per control-flow revision and block order), cfgRevision only for control-flow changes, T2 (dominator
children lists, pre/post numbers), T3 (loop nest from headers), T4 (use slots, O(1) removal), T6 (block-name counts;
`Block.name` an accessor, since apps/gb renames a block). test/linear.test.ts: 6 tests against the plain
definitions on random functions; `npm test` in packages/toolkit: "pass 58, fail 0" twice (checks off, on). A test
mistake on the way: I placed a replacement constant before the entry's terminator, after its users ("%3 (sum)
reads %9 before it is computed").

Laptop, synthetic function after P2 (`compile-time --synthetic 32,64,128,256 --no-cc`, noisy): opt:gvn 14 / 88 /
117 / 219 ms (k = 128 was 1340 before), slope 1.24; opt:simplify 824 ms at k = 128 (2147 before), slope still 1.84;
allocate 1.86, licm 2.08, unswitch 2.03, hoist-v128 1.83, vectorize 1.69, unroll 1.56, emit 1.65.

## Step 6 — P2 revised: incremental predecessors, Lengauer-Tarjan (60098f0)

CPU profile of `compile-time --synthetic 256 --no-cc` after dd08546 (`--cpu-prof-interval 500`, the ticket's
scripts/09-profile-top.mjs): `_predsOf` from simplify's `arms` 0.94 s self, `meet` (dominators from loops from
ranges) 0.72 s; at k = 512 `meet` 2.68 s self (9.4 %). simplify changes the control flow between two `preds`
questions, so the per-revision map was rebuilt per change; Cooper-Harvey-Kennedy's `meet` walks up the tree from each
predecessor. Design-first: design-doc T1 revised (each block keeps a predecessor → edge-count map, updated where edges
are made and unmade; order = order the edges were made, a 0.3.0 break), then the code; dominators became Lengauer and
Tarjan with path compression (iterative). Tests: preds after random control-flow edits vs the filter over the blocks;
idom vs the dataflow definition Dom(n) = {n} ∪ ⋂ Dom(preds) on random graphs. Toolkit "pass 60, fail 0" in both
modes; mid "pass 76" both; backend "pass 13" both.

Laptop synthetic after the revision (`--synthetic 64,128,256,512 --no-cc`): opt:simplify 56/77/154/300 ms (slope
0.83), opt:gvn 15/25/51/102 (0.92), licm 1.01, unswitch 1.12, legalize 0.85, vectorize 0.81, unroll 1.08, allocate
159/431/1393/5098 (1.67), emit 1.24.

Laptop React after P2 (`compile-time --rungs react --ics both`): ICs on: compileWhole 7978, optimizeMid 3717 (was
13021 on uu before), compileMid 45037, of which allocate 39083; ICs off: optimizeMid 2685, compileMid 11032, allocate
7643. Slopes (ICs on): allocate 1.76, simplify 0.88, gvn 0.88, legalize 1.29. Saved as
sources/compile-time/laptop-after-P2-*.

## Step 7 — P3 and P4: mid and the allocator

uu's before run arrived: `js016-ct-before` (343a064; timed job j3408, "at its start 0 cores of other work"), copied to
sources/compile-time/js016-ct-before.*. Synthetic k = 1024, ICs on: simplify 248780 ms, gvn 154819, allocate 29455,
emit 6863; crypto's compileWhole 94312 ms and its legalize-mid 12538 ms; React (ICs on) optimizeMid 13021, compileMid
48123, allocate 37290.

The allocator (profile at k = 512 after P2: decrementDegree 2.72 s self, enableMoves 0.71, coalesce 0.80):
- R1 (decrementDegree enables the moves of m and its non-precoloured neighbours, no array), R4 (path compression),
  R6 (spillParam and paramSpillable over B.preds, not every block), R7 (loops once per allocate; liveness order by an
  index map, it was `postorder.map(indexOf)` and `order.includes`), R8 (a function-index map in x64/a64 module.ts),
  pruneParams as a worklist backwards along the edges.
  Synthetic (laptop) allocate at k = 512: 5098 → 1825 ms.
- R3: worklists as `Fifo` (insertion-ordered, stamps, O(1) amortized `first`; same order as the Sets, so the same
  decisions). R5: spill choice from a heap keyed (score, stamp), lazy re-scoring; a score that drops (combine) gets a
  fresh entry. Briggs and George tests without building sets. React ICs on: allocate 27904 → 15606 ms.
- R9 (found here): per-round debug logging (removed again) showed React's biggest functions with sparse graphs
  (renderElement: 18636 nodes, 169678 edges, 2690 spilled in round 1) but 250–1400 ms per round: `adjSet` keys
  u·2^21+v are heap numbers, made at every call's clobbers × live values. Replaced by the adjacency lists and a byte
  array nodes × registers. React ICs on: allocate 12544 ms, slope 1.33 (was 39083, 1.76).

mid: M3 (legalize-mid erases dead address chains by a worklist), M4 (gcroots' liveAcross a worklist of blocks; the SSA
repair's positions from a per-block map). M1/M2 needed nothing more after T1/T2 (simplify 0.83, gvn 0.92 on the
synthetic curve).

T5 (design-first: the doc's T5 "decided in the build"): crypto profile (`--workloads crypto --ics on`) after the above:
compileWhole 94312 → 6627 ms; `_insert` 1.9 s self; spillNode's `blk.values()` copy 0.84 s. Each block remembers where
its last position search ended (`_indexOf`, outward from there); a parameter insert counts the leading parameters;
public `Value.next` (guide §8, types test). spillNode stores at `w.next`. Toolkit test: random inserts, erasures and
moves in a block vs a list ("pass 61" both modes).

## Step 8 — checks, commits, the compile-time "after" on uu

- `bench.ts check --workloads richards,splay,crypto,react-ssr,fib,nbody` (laptop, after P3/P4 and R9): "check: 56 of 56
  cells print node's output (7 workloads × 8 builds)", 7:00 wall; react-ssr's ign cell passes ("5179 2944188655"),
  so step 3's ign failure was my concurrent edit.
- Q8: gc_count (GLOBAL 12), exported; wasm-run.mjs prints `gc <n>`; a report table. Functional run (laptop, not a
  timing): `bench.ts run --workloads splay,startup --builds node,ours-wasm --rounds 1` → "js/splay | ours-wasm | 12".
  gc.test "pass 9".
- tools/gate: `npm test` "pass 270, fail 1": plans.test ("the plans differ from fixtures/plans.json in 63 places:
  + request 1: checkpoint | bench-js-programs @arm64 …"): the new suite. `npm run -w tools/gate plans:update`, then
  "pass 2".
- Commits ac86747 (T5, Value.next), 3a13d3b (P3, P4), d4ae8f2 (Q8), 000def1 (gate script into .gate.d/, timeout
  120 → 60, octane.ts in GATE_READS, `npm run gate -- unlink`: "removed .gate.d/45-bench-js-programs.local.ts").
- uu `tools/bench-js/uu.sh js016-ct-after compile-time --rungs react --ics both --workloads programs --synthetic
  64,128,256,512,1024` → r3411 PASS after 7:44 (timed job j3412, "at its start 0 cores of other work (j3410
  bench/timed)": the before run of the kernels on the other timing CPU). sources/compile-time/js016-ct-after.*, and
  before-after.md (scripts/11-compile-time-compare.mjs). Totals (compileWhole + optimizeMid + compileMid), before →
  after: synthetic k = 1024 ICs on 473.3 s → 13.2 s (optimizeMid 412.4 s → 2.6 s); crypto ICs on 162.4 s → 27.5 s
  (compileWhole 94.3 s → 4.6 s); acorn-parse 95.9 → 32.4 s; react-ssr 75.1 → 31.7 s; rung/react 70.8 → 26.9 s
  (allocate 37.3 → 12.3 s); the kernels-sized programs (richards, deltablue, splay, cookie) about the same (± noise,
  richards' compileMid 5.5 → 6.4 s).
- Slopes after (synthetic, ICs on): simplify 2.35 → 1.02, gvn 2.34 → 1.13, licm 2.17 → 1.45, unswitch 2.19 →
  1.42, vectorize 1.97 → 1.26, unroll 2.03 → 1.24, allocate 1.82 → 1.18, emit 1.99 → 1.15. React (ICs on, over
  functions ≥ 1000 values): allocate 1.78 → 1.48, simplify 1.31 → 1.00, gvn 1.45 → 0.96, legalize 1.94 → 1.43.
  Above 1.2 still: React's allocate and legalize-mid across functions, synthetic licm/unswitch (231 and 98 ms at
  k = 1024). Q5 (a size threshold): not taken; React's biggest functions spill more and take more rounds (4 rounds
  for renderElement), which a per-round linear allocator does not remove; recorded as a follow-up.
- Final checkpoint: first `npm run gate -- checkpoint --base origin/main --detach`, then with `--suites <the 47 reached
  suites>`: both refused by the session's permission classifier ("Permission for this action was denied by the
  Claude Code auto mode classifier. Reason: [Destructive or Unwanted Actions]"). Not worked around; to retry after
  the timing runs, else to the coordinator.

## Step 9 — the pull request, the checkpoint, waiting for the timings

- PR #60 opened (https://github.com/go-go-golems/compiler-toolkit/pull/60), with the compile-time tables; timing to
  follow in an update of its description.
- A third try of the final checkpoint, with the reached suites listed (`npm run gate -- plan checkpoint --base
  origin/main`, 46 suite names) and `--detach`, went through: "submitted r3415: checkpoint ctk-js-016/real-programs:
  4533 items, expected about 2 h 15 min". `--arch x64` does not narrow a verdict event (plan.ts uses it for timing
  only), so its AArch64 jobs run as well.
- The before timings are slow to build: bling's `js016-before` has been in the training run of navier-stokes N2 (the
  ign interpreter with the profile recorder) since 08:03, over an hour; uu's r3409 likewise (started about 07:56).
  The after runs repeat it. A follow-up: smaller training sizes for the long numeric programs.

## Step 10 — the timed runs stalled in a training run; the recorder fixed; everything resubmitted

- bling's `js016-before` sat at "build: js/deltablue N10…: captured" for 95 minutes: its work folder's newest file
  was navier-stokes-N2's listing (08:03), i.e. the training run. Locally, `bench.ts build --workloads navier-stokes
  --builds ours-pgo` did not finish either, while `check --workloads navier-stokes --builds node,ign` printed
  "js/navier-stokes ign 6028.8 ms (run 5524.3 ms) NavierStokes 1 3049": the interpreter alone is fast.
- `node --prof` of a 75 s training run (scratch script calling trainJs), `--prof-process`, bottom up: "33553 98.7%
  JS: *mapPath … profile.ts:616" < receiver < before < eval; "13513 19.2% Builtin: RegExpPrototypeTestFast" and
  "RegExp: ^(0|[1-9]\d*)$" under mapPath: Reflect.ownKeys and isIndex over each grid's 16 900 indices at every access.
- Fix (d1af2e5, apps/js/src/profile.ts): an object of more than 256 own keys keeps its map path while its length
  stays, recomputed at the 2nd, 4th, 8th … sighting. navier-stokes N 2: "recorded in 30783 ms, 33 functions".
  profile.test "pass 14" in both modes (a new case for the cache).
- Cancelled my timing requests r3413 (after) and r3409 (before), and killed bling's js016-before (pids 2598493/4,
  2598523). The before tree is now 343a064 + the recorder fix (034594d, detached HEAD in js016-base): the fix touches
  only the training run's speed, so before and after differ in the compiler only. All four timed runs resubmitted.

## Step 11 — AArch64 branches out of range; the checkpoint again

- Checkpoint r3487 (on d1af2e5): bench-js-programs @arm64 (j3502 on bling) "88 items … did not report: exited 1:
  …/semver-many-N1-K50-SEED7.pgo.s:168743: Error: conditional branch out of range", dozens of lines; everything else
  that had run passed (1837 of 1925 by then). The a64 emitter wrote b.cond (±1 MiB), cbz/cbnz (±1 MiB) and
  tbz/tbnz (±32 KiB) to any label of a function, with no relaxation; the programs are the first functions that big.
- Fix (fa885e3): packages/backend/src/a64/relax.ts, run on each function's lines: estimated byte positions, each
  conditional branch farther than its reach less 1/8 becomes the inverted branch over `b`, repeated to a fixpoint.
  test/a64-relax.test.ts (2 tests); backend "pass 15" in both modes. A local AArch64 build to assemble with
  aarch64-linux-gnu-as was not possible: faking process.arch made the capture pick the arm64 node
  ("aarch64-binfmt-P: Could not open '/lib/ld-linux-aarch64.so.1'"); the gate's arm64 job is the check.
- Resubmitted: checkpoint r3503 ("supersedes r3487"). The before tree for bling also gets the fix (904748e on
  034594d): bling's js016-before restarted (pid 2775614); without it, its profiled semver-many build would not link.
  uu's runs are x86-64 and keep their trees (before 034594d, after d1af2e5).

## Step 12 — CI's coverage counts; the checkpoint once more

- The old recorder's training of navier-stokes N 1 (started before the fix, as a measurement): `timeout 1800` ended
  it: "1800.03 s", not finished. With the fix, N 2: 30.8 s.
- GitHub Actions on PR #60 (run 48576759147, head 0200793): `test` failed after 22m55s; apps/js "pass 602, fail 3":
  "not ok 26 - coverage of the corpus (programs 1 of 3) … + 114 - 113" (and 2 of 3, 3 of 3). tofixed.js moved the
  corpus's every-third shares. test/generic.ts: COVERAGE 386/91/127 → 390/91/127, shares 114/90/186 functions (the
  printed values of `CTK_JS_COVERAGE=1`); the three tests pass. Every other workspace passed in CI (backend 15, mid
  76, toolkit 61, workbench 14, c 223, gb 13, query 36, …).
- Commit 8884438; checkpoint r3552 ("supersedes r3503"), which had 1200 of 4535 items passed and none failed when
  superseded (its test/apps/js would have failed the same way).

## Step 13 — uu's timed runs, before and after

- `timing/js016-before` r3481 (tree 034594d: 343a064 + the recorder fix) PASS after 92:59 (timed job j3482: "at its
  start 11 cores of other work (… test/apps/js; … stress/js-gc; …)"); `timing/js016-after` r3485 (d1af2e5) PASS after
  95:16 (j3486, "at its start 6 cores of other work"). Both ran at the same time, on uu's two timing CPUs, while my
  checkpoint and the CTK-JS-015 agent's tests used other cores: the timing CPUs' L3 groups are reserved, the rest
  of the machine was not idle. sources/timing/js016-{before,after}.*, uu-before-after.md (scripts/12-timing-compare.mjs).
- Run time relative to node, geometric means, before → after: kernels ours 2.117 → 2.105, ours-pgo 1.747 → 1.760,
  ours-wasm 2.520 → 2.501; programs ours 13.129 → 12.715, ours-pgo 6.572 → 6.597, ours-wasm 15.824 → 15.922.
  Per program (ours, ms): react-ssr 8438 → 7602 (0.90), picomatch-many 25659 → 22842 (0.89), acorn-parse 7587 →
  7023 (0.93), semver-many 17526 → 16281 (0.93); ours-pgo: deltablue 2261 → 2445 (1.08), nbody 4679 → 5063 (1.08),
  splay 873 → 919 (1.05), cookie-many 2267 → 2381 (1.05). The compiler's decisions differ only in the allocator's
  coalescing order (R1) and, for the large programs, in which moves get coalesced first; the gains on the four large
  programs and the 5–8 % losses on four profiled builds are findings not yet explained by a look at the code.
- Collections per run (Wasm, after): richards 0, deltablue 72, navier-stokes 343 (73 profiled), splay 12, crypto 0,
  acorn-parse 68, react-ssr 482, semver-many 6067, picomatch-many and cookie-many in the table.
- bling: js016-before (034594d + 904748e) in its timed run since about 11:55; the after run starts when it ends.

## Step 14 — the final checkpoint passes; CI green

- r3552 (tree 5968f694…, head 8884438): "PASS after 76.0 min", "4535 required items: 4408 passed, 127 known failures
  (suites that allow them)". Among them: test/apps/js, bench-js-programs (x64 and arm64, 8 engines × 11),
  bench-js, bench, spec/native(-checked) on both arches (v1 18830, v2 52811, eh 205), ladder/js, stress/js-gc,
  c-testsuite (219, 1 known), torture (1518, 126 known), libc-test 120, realworld doom/lua/sqlite/zstd native.
- GitHub Actions on 8884438: test pass (1h10m7s), gb-firmware pass.
- bling js016-before fetched (sources/timing/bling/js016-before.*); js016-after started from this worktree (pid
  2907383), 5 rounds.

## Step 15 — bling's timed runs: no change

- js016-after: "== done 12:21:47 exit 0"; state "before: load 1.39 1.49 1.61 … after: load 1.17 1.22 1.30; governor
  performance; cpu7 3900000 kHz". Fetched to sources/timing/bling/; bling-before-after.md (scripts/12).
- Geometric means × node, before → after: kernels ours 1.829 → 1.839, ours-pgo 1.486 → 1.477; programs ours 13.024
  → 13.005, ours-pgo 6.236 → 6.207, ours-wasm 19.142 → 19.086. Every program within ±2 % (react-ssr ours 5136 →
  5126 ms, picomatch-many ours 14565 → 14664 ms, semver-many ours-pgo 5392 → 5393 ms).
- So the ±5–10 % per-program shifts of step 13 on uu are noise: uu ran both timed jobs at once while my checkpoint and
  another agent's tests loaded the other cores; bling, idle, shows none. Run time is unchanged by this ticket, as the
  design expected (the compiler's output differs only in the allocator's coalescing order).
- PR #60's body updated (timing, checkpoint r3552, the a64 relaxation, follow-ups) with `gh api -X PATCH …/pulls/60`:
  `gh pr edit 60 --body-file` failed with "GraphQL: Projects (classic) is being deprecated …".
