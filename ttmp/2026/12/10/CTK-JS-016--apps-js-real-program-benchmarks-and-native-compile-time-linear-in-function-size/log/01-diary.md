---
Title: Diary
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
Summary: "The design agent's diary for CTK-JS-016: the measurements of the native compile's time per pass (React with and without inline caches, a synthetic function of growing size, CPU profiles), the feasibility run of ten candidate real programs, and the design doc's writing."
LastUpdated: 2026-12-10T09:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The design agent's diary for CTK-JS-016. Worktree `compiler-toolkit-wt/js-016`, branch `ctk-js-016/real-programs`,
based on PR #59's branch `ctk-js-007/objects` at f421376 (inline caches; not merged yet). Laptop: i7-1165G7, node
v24.18.0 runs the compiler, node v22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`) captures. Scratch
directory: `/tmp/claude-1000/s/183685462892/scratchpad/js-016/` (below: `$S`). Scripts are the ticket's `scripts/`
(run from there). No gate requests, no timing on uu or bling.

## Step 0 — the request (verbatim)

The user: "Ok, two tickets. Create them and write design doc".

The coordinator's brief to this agent, 2026-12-10 (verbatim, abridged only where marked):

> Write the **design document** for ticket **CTK-JS-016** in compiler-toolkit: real-program benchmarks for apps/js's
> compiled JavaScript, and native compile time that grows linearly with function size. This is design only: no
> implementation, and no change outside the ticket folder. […]
>
> ## Why this ticket
> 1. **Real-program benchmarks.** "Parity with V8" is measured today on 16 small kernels (`apps/js/bench/`,
> tools/bench-js, CTK-JS-008's protocol). Small kernels are easy to tune for. The next set should be real programs,
> where V8's inline caches, generational collector and deoptimization matter: Richards, DeltaBlue, NavierStokes
> (Octane-era, BSD-style licensed; check each license and use a pinned source with a sha256), acorn parsing a real
> file, React's `renderToString` of a realistic tree, maybe semver, picomatch or cookie over many inputs. All seven
> ladder packages already run compiled (`npm run ladder -w apps/js`).
> 2. **Native compile time.** CTK-JS-007's inline caches doubled React's program in mid (155k → about 300k values), and
> React's native compile went from 20 s to 48 s; with all cache entries inline it had reached 507 s. The native
> backend's time grows faster than function size. Find out which passes are superlinear (register allocation,
> liveness, interference, scheduling, …) and design them to be linear or n log n, measured on React.
>
> [… read first: AGENTS.md, the toolkit's README, guide and design, the native backend, tools/bench-js, CTK-JS-008,
> the ladder, CTK-JS-007's diary, trace-repl.md, the gate docs …]
>
> ## What the design must contain (design-first, truthful)
> 1. **The benchmark set** […] run each candidate through ign and the compiled engines once now, and record what
> works and what fails (exact errors). Rank them by that.
> 2. **Reporting** […] 3. **Compile time, the evidence** […] 4. **Compile time, the design** […] 5. **Phases in build
> order** […] 6. **Risks and open questions** […]
>
> ## Constraints
> - No analogies. […] Don't invent output. […] No gate requests, and no timing runs on uu or bling […]
> - **Downloads:** pinned and checksummed. […] Don't change `.npmrc` or min-release-age.

## Step 1 — reading

AGENTS.md; packages/backend/src/compile.ts (`compileMid`: legalize, hoist, vectorize, unroll, retdup, select,
allocate+emit, each lapped by common/stopwatch.ts into `times`); x64/module.ts (`emitModule`: per function
splitCriticalEdges, pinPays, splitEntry, `allocate`, coalesceSlots, emitFunction); common/regalloc.ts (iterated
register coalescing; one `Round` per allocation round, rebuilt from scratch); apps/js/src/engines.ts (`runWhole`'s
native engine: `optimizedOnce` = `optimizeMid` on a copy, then apps/wasm's `compileNative` → `compileToSo` →
`compileMid` + `cc`); apps/js/ladder (manifest pins, `bundle` copies a driver into the work directory before esbuild);
tools/bench-js (js.ts, render.ts, README); CTK-JS-008's design; CTK-JS-007's diary step 6 (the React table: native
20.1 s without caches, 506.9 s with four inline entries, 47.7 s at d3e31b9's form); apps/js/docs/trace-repl.md; the
gate's playbook; .gate.d/35-suites-bench.ts and 02-data.ts; the toolkit's guide §14 (instruments).

## Step 2 — the measuring script and the scratch instrumentation

- `scripts/01-native-compile-phases.ts` (new): bundle/capture/translate/compileWhole/optimizeMid/compileMid under
  `tk.instruments.time()`/`cc`, JSON out.
- The backend instrumentation, scratch: `packages/backend/src/common/prof.ts` (new) and timers in x64/module.ts and
  common/regalloc.ts, accumulating into `globalThis.__ctkProf` when the script installs one. Saved as
  `scripts/02-prof-instrumentation.patch` (`git add -N` the new file, `git diff packages/ > …`, `git reset` it); the
  working tree was restored with `git checkout packages/backend/src/common/regalloc.ts packages/backend/src/x64/module.ts`
  and `rm packages/backend/src/common/prof.ts` after the measurements (`git apply --check` on the patch: "patch
  applies"). Nothing outside the ticket is committed.

First run, React without caches, instrumented:

```
node --conditions=ctk-source --stack-size=4000 01-native-compile-phases.ts react --no-ics --out $S/react-noics.json
```

"midValues": 296979, stages capture 309, translate 352, compileWhole 3506, optimizeMid 4612, compileMid 16117, cc 614;
compileMid laps legalize 3751, select 2469, allocate+emit 8867; allocate 7898 of which coalesce 3346, simplify 919,
build 1496 (liveness 376 inside). 26.6 s wall.

Then with caches (after adding a per-function pass instrument to 01):

```
node --conditions=ctk-source --stack-size=4000 01-native-compile-phases.ts react --out $S/react-ics.json
```

"wholeValues": 457861, "midValues": 420398, compileWhole 8989, optimizeMid 17192, compileMid 49651, cc 1079; laps
legalize 4896, select 2966, allocate+emit 39683; allocate 37974: coalesce 18246, simplify 4911, spillRewrite 5367,
build 4645. Optimizer: simplify 10054, gvn 5130 self ms. pushStartInstance#direct: 49 872 values, 3 807 blocks,
allocate 11 220 ms (no caches: 33 520 values, 2 026 ms).

## Step 3 — counters, and where the scans are

Added counters (move-list scans by precoloured or not, `adjacent` scans, `getAlias` steps, coalesce calls, the
spill code's block visits) and timers around `first(Set)` and the spill steps; reran with `--no-cc` (`react-ics2`,
`react-ics3`; 1:29.79 wall for the last). The totals (react-ics3): `#moves` 452121, `#coalesce.calls` 3400716,
`#nodeMoves.scan` 13305718, `#nodeMoves.scan.precolored` 256600469, `#adjacent.scan` 132105962, `#spillParam.calls`
7955, `#spillParam.blocks` 15799822, `ra.spill.param.edgeScan+stores` 5138 ms, `ra.first(Set)` 1869 ms. The timers
themselves cost: allocate 45 498 ms instrumented against 37 974 ms with the first, coarser patch.

`scripts/06-fit-growth.mjs $S/react-ics3.json 1000` (slope of log ms on log values per pass, functions ≥ 1 000
values): simplify 1.24, gvn 1.46, legalize-mid 1.84, x64.allocate 1.70, coalesce 1.86, wl simplify 1.90,
spillRewrite 2.58, spill.nodeWithParam 2.35, first(Set) 2.08, selectSpill 2.78, build 1.40, liveness 1.24,
emitFunction 0.97 (sources/react-ics-slopes.txt). The 8 functions of ≥ 10 000 values: 39 513 of 45 498 ms of
allocation, 197 358 of 396 787 values.

## Step 4 — the synthetic function

`scripts/03-synthetic-growth.ts` (new). A first try picked the wrong function (`big#call`, 29 values): fixed to the
largest `big…` (`big#direct`). Its first run at k = 500 showed `optimizeMid` 55.6 s: mid's optimizer is
superlinear too (simplify 31.8 s, gvn 20.5 s on that one function), so the script records the optimizer's passes per
function as well.

```
node --conditions=ctk-source 03-synthetic-growth.ts $S/syn --sizes 64,128,256,512
node --conditions=ctk-source 03-synthetic-growth.ts $S/syn --no-ics --sizes 250,500,1000,2000,4000
```

With caches (sources/synthetic-growth-ics.json): k 64/128/256/512 → mid in 10 048/20 080/40 144/80 272, values 7 714
→ 61 586, blocks 1 492 → 11 908, nodes 4 958 → 39 454, edges 8 126 → 65 246; opt simplify 310/1 991/5 988/38 672 ms,
gvn 214/1 037/3 381/27 135, allocate 181/626/2 072/8 407, emit 33/118/396/2 188; precoloured move scans 906 304 →
57 913 184 (×4 each), spill block visits 23 565 → 1 593 469 (×4 each). Whole program at k = 512: optimizeMid 70.0 s,
compileMid 21.2 s.

Without caches (sources/synthetic-growth-noics.json) k 250/500/1000/2000: mid in 21 760 → 174 017; opt simplify 4 218
/ 30 159 / 112 845 / 405 833 ms; gvn 2 350 / 19 741 / 54 287 / 193 781; allocate 326 / 1 421 / 4 520 / 17 154; emit
271 / 1 374 / 5 633 / 23 905; no spills. k = 4000 was stopped (`kill` of its two processes) after 8 minutes of CPU: at
k = 2000 the optimizer alone took 631 s.

## Step 5 — CPU profiles

```
node --conditions=ctk-source --stack-size=4000 --cpu-prof --cpu-prof-dir=$S/prof --cpu-prof-interval 500 01-native-compile-phases.ts $S/syn/big-loads-256.js --no-cc --out $S/prof/big256.json
node --conditions=ctk-source --stack-size=4000 --cpu-prof --cpu-prof-dir=$S/prof-react --cpu-prof-interval 1000 01-native-compile-phases.ts react --no-cc --out $S/prof-react/react.json
```

Summarized with `scripts/09-profile-top.mjs` (self time by function and line, with the heaviest caller chain) and
`scripts/10-profile-under.mjs` (self time under a named frame). Synthetic k = 256 (37.9 s): `selects` simplify.ts:499
4.59 s, `preds`' filter ir.ts:651 2.84 s (from `arms`), gvn `enter` 2.83 s, `arms` 2.13 s, `get preds` 1.94 s (from
gvn `enter`), `children` graph.ts:116 1.78 s, `dominates` graph.ts:107 1.28 s (from `loops` from `buildInstrs`).
Under `emitFunction` 0.81 s: `dominates` 0.19, `loops` 0.16, `meet` 0.08, `dominators` 0.05. React with caches (139.0
s with the profiler): `decrementDegree` 14.12 s, `coalesce` 8.79, GC 8.44, `_detach` ir.ts:571 7.33 (from `erase`
from `legalizeFunction`), `selects` 6.84, gcroots `scan` 5.03, `enableMoves` 4.13, `addEdge` 3.74, `spillParam` 2.79,
gvn `enter` 2.79, `first` 2.53, `children` 2.29, `get own`/`get edges` (frag.ts, from spillParam) 2.12 + 1.87.
Outputs in sources/.

## Step 6 — the Octane sources

```
gh api repos/chromium/octane/commits/master --jq '.sha + " " + .commit.committer.date'
```

"570ad1ccfe86e3eecba0636c8f932ac08edec517 2017-04-12T17:47:40Z". Downloaded LICENSE, base.js, richards, deltablue,
navier-stokes, raytrace, splay, crypto, earley-boyer with curl into `$S/dl-octane` and `sha256sum`'d them. Licences
read from the headers: richards and splay BSD (V8 project); navier-stokes MIT (Oliver Hunt) + V8; crypto Tom Wu's
BSD-style; **deltablue GPL-2.0-or-later**; raytrace: Adam Burmister's code with no licence of its own, the Prototype
parts MIT; earley-boyer: generated, no licence. `scripts/04-fetch-octane.sh` (new) pins the five used plus LICENSE;
run twice into `$S/octane` (downloads, then verifies only).

## Step 7 — the candidates and the feasibility run

`scripts/programs/` (new): `octane-shim.js`, `octane-run.js`, a `<name>.check.js` per Octane program, a
`<name>.driver.js` per package program. `scripts/05-feasibility.ts` (new).

```
node --conditions=ctk-source --stack-size=4000 05-feasibility.ts $S/octane $S/feas cookie-many richards --engines wasm
```

(a trial: both pass on Wasm.) Then all ten on mid, Wasm and native: richards, deltablue, navier-stokes passed on every
engine (sources/feasibility-1.log; navier-stokes's mid run took 368 964 ms). Splay's mid run did not finish in about
ten minutes; I stopped it (`pkill -f "[0]5-feasibility.ts"`) and reran the rest on Wasm and native only:

```
node --conditions=ctk-source --stack-size=4000 05-feasibility.ts $S/octane $S/feas splay crypto acorn-parse react-ssr semver-many picomatch-many cookie-many --engines wasm,native --out $S/feasibility-2.json
```

splay and crypto passed (crypto: compileWhole 83 162 ms, native 72 490 ms). **A mistake found in the package rows:**
semver-many reported "LdaConstant [8]: the constant is a constant V8 prints only the kind of" and "function
../../../../../../../../../../../node_modules/semver/classes/semver.js has no IR" — semver 6.3.1 has no `classes/`.
esbuild had resolved the packages from the driver's own directory upwards before `nodePaths`: acorn from the
repository's node_modules (8.19.0), semver from `/home/manuel/node_modules/semver`. The ladder avoids this by copying
the driver into the work directory first; 05 and 07 now do the same. feasibility-2's package rows are void (kept in
sources/ with this note); react-ssr used the ladder's react there (the repository has none). A `pkill -f` of the old
run in the same command as the fix's heredoc killed my own shell ("exit code 144", the memory's warning); the fix was
applied again in a separate command.

Rerun of the package programs after the fix, on Wasm and native:

```
node --conditions=ctk-source --stack-size=4000 05-feasibility.ts $S/octane $S/feas3 acorn-parse react-ssr semver-many picomatch-many cookie-many --engines wasm,native --out $S/feasibility-3.json
```

(sources/feasibility-3.log) acorn-parse pass on ign, Wasm, native (229 functions, compileWhole 25 139 ms, 596 005 mid
values, native 78 532 ms); semver-many pass (58 functions, nothing untranslated now); picomatch-many pass; cookie-many
pass. react-ssr: ign "pass", Wasm and native "fail: exit 0, line 1: \"uncaught Error: function logRecoverableError
has no IR: node never called it during the capture, or it uses a bytecode the translator does not support\" vs node
\"12781 4286079163\"". Then, by hand:

```
cd apps/js && node --conditions=ctk-source --stack-size=4000 src/cli.ts run $S/feas3/react-ssr.js --whole --engine wasm --check --no-ics
```

"uncaught Error: function logRecoverableError has no IR: …" and "DIFFERENT from node, which printed: 12781
4286079163": not the caches. Bundles at R = 1 and R = 5 (esbuild with the driver copied to `$S/rr`) fail the same way
(node printed "444 1427533305" and "1430 3534164795"). Not debugged further: the design's Q7.

## Step 8 — node sizes

```
node --conditions=ctk-source 07-node-sizing.ts $S/octane $S/sizing
node --conditions=ctk-source 07-node-sizing.ts $S/octane $S/sizing2 acorn-parse react-ssr semver-many picomatch-many cookie-many
```

(the second after the bundling fix; sources/node-sizing-*.log). E.g. richards N 1 000: 339 ms all tiers, 3 405 ms
`--max-opt=1`; semver-many K 1 000 N 10: 4 789 ms.

## Step 9 — bench-js's native build and mid's optimizer

Reading tools/bench-js/js.ts:193-201: `ours-wasm` runs `optimizeMid` on a copy, `ours`/`ours-pgo` call
`compileNative({ module: p.shell, ir: p.ir.clone(), … })` with no optimizer; `runWhole` (engines.ts:91) passes
`optimizedOnce(p)`. `compileWhole` does not call `optimizeMid` (grep: only engines.ts, cli.ts, tier.ts, stages.ts do).
CTK-JS-008's design §5 says "`compileNative` (the native backend runs mid's optimizer)". `scripts/08-bench-native-
optimizer.ts props 50`:

```
bench-js ours (no optimizeMid): 88448 mid values, 105784 lines of assembler, 3533 call instructions
  Point#direct: 194 values, 13 calls
  make#direct: 457 values, 27 calls
  step#direct: 740 values, 23 calls
  sumX#direct: 138 values, 5 calls
  run#direct: 742 values, 24 calls
runWhole native (optimizeMid): 75835 mid values, 97168 lines of assembler, 3762 call instructions
  Point#direct: 270 values, 6 calls
  make#direct: 542 values, 10 calls
  step#direct: 738 values, 16 calls
  sumX#direct: 134 values, 6 calls
  run#direct: 722 values, 33 calls
```

Not timed (kernel timing belongs on uu). Recorded as the design's Q2.

## Step 10 — the uninstrumented React baseline

After restoring the backend (Step 2), with the feasibility run beside it (so slower than alone):

```
node --conditions=ctk-source --stack-size=4000 01-native-compile-phases.ts react --no-ics --out $S/base-react-noics.json
node --conditions=ctk-source --stack-size=4000 01-native-compile-phases.ts react --out $S/base-react-ics.json
```

(sources/react-*-baseline.log) Without caches: wholeValues 302 676, midValues 296 979, compileWhole 4 461,
optimizeMid 5 377, compileMid 18 030 (legalize 4 648, select 2 771, allocate+emit 9 437), cc 826 ms. With caches:
wholeValues 457 861, midValues 420 398, compileWhole 10 459, optimizeMid 19 164, compileMid 58 872 (legalize 5 585,
select 3 492, allocate+emit 47 245), cc 1 112 ms. Both slower than the instrumented first runs because feasibility-3
ran at the same time; the ratio of optimizeMid + compileMid is 3.3 (instrumented: 3.2).

## Step 11 — the design doc

`design-doc/01-real-program-benchmarks-and-native-compile-time-linear-in-function-size.md`. Commit: 4481a15 (the design doc, scripts, evidence and this diary); this line in the next commit.
