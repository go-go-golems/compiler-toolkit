---
Title: Track 2 build diary
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/whole.ts
      Note: closure_is lowering (R4), WriteBarrier alwaysInline in compileWhole, retype in speculateWhole
    - Path: apps/js/src/retype.ts
      Note: R5
ExternalSources: []
Summary: "The Track 2 build agent's diary: R4 (closure_is inline, WriteBarrier always-inline) and R5 (retype.ts), measurements, commits."
LastUpdated: 2026-12-11T14:47:43.174395712-05:00
WhatFor: ""
WhenToUse: ""
---

# Track 2 build diary

The Track 2 build agent's diary for CTK-JS-018: R4 and R5 of the design (`design-doc/01-property-access-as-turbofan-does-it.md`
§7, §8). Worktree `compiler-toolkit-wt/js-018t2`, branch `ctk-js-018/track-2`, from 9762d61. Entries oldest first.

## Step 0 — the request (abridged)

The coordinator's brief, 2026-12-11: build Track 2 of CTK-JS-018 end to end up to an opened pull request: R4 (lower
`closure_is` inline, give `WriteBarrier` `meta.alwaysInline`) and then R5 (retyping after inlining: `retype.ts`, local
rules, values only a bailout state uses recomputed in the resume block). Track 1 (R1–R3) is built in parallel by another
agent. Decisions (the user, 2026-12-11): Q3 "Bail out"; Q5 always-inline everywhere, with React's code size and native
compile time compared before and after (more than 10% growth in either: late constants instead); Q6 R5 as local rules.
R4 must not change packages/mid. Standing rules: break compatibility where it makes the design cleaner, list every break;
minimal, focused tests. Conflict avoidance: no edits to tasks.md, changelog.md, index.md; only R4/R5 parts of the design
doc; `whole.ts` edits limited to the `closure_is` branch and one line each in `speculateWhole` and `compileWhole`; R5
runs where R2 will go until Track 1 lands. Tests: focused corpus programs (int32 boundary, -0, NaN, bailouts) captured
under node 22.23.5, the guarded tests touching these ops, native plus Wasm for changed programs; laptop callgrind counts
for sched, props and closures as the progress measure; kernels timed on uu before and after; React size and compile
time on the laptop for Q5. End: one narrowed checkpoint (x86-64, native, apps/js suites), PR, CI, vault report.

## Step 1 — reading, and the baseline

Read the design doc in full, the design diary's first steps, CTK-JS-017's analysis/01 (method, §3 counts, §5 props,
§11), `apps/js/src/whole.ts` (speculateWhole, compileWhole's end, lowerWholeBody's guards), `inline.ts` (all, simplify),
`tjs.ts` (the op set: `checked_float64_to_int32` exists, `untag_int32` refuses −0), `rtq/gc.ts` (WriteBarrier),
`runtime/values.rtq` (`IsClosureOf`: a typeswitch on JSFunction, then `f.shared == sfi`), `ics.ts` (`range`,
`lowerConstruct`'s inline JSFunction test), `packages/mid/src/opt/inline.ts` (`alwaysInline`, `MAX_ALWAYS_CALLER`).

`npm install` in the worktree (it had no node_modules). A second worktree at 9762d61 in the session's scratch space,
with its own `npm install`, holds the baseline builds so that edits here do not mix into them.

`scripts/t2-01-counts.sh OUT [kernel…]`: ours-pgo per unit (sched, props: N 1,000,000 / 3,000,000; closures: 200,000 /
600,000), as v8c-08 counts, plus IsClosureOf and WriteBarrier calls per unit. node is not rerun.

The first baseline run (on 9762d61) was stopped when the coordinator reported CTK-JS-017 merged: origin/main is
874cfa6 (PR #67: #65, #62, #64, #66). Track A's root pass and Track B's branch splitting change the counts, so the
baseline is retaken on origin/main. That needed a fix: origin/main does not have CTK-JS-017's `scripts/v8c-*` (they
are on the V8-comparison branch this one descends from), and the baseline tree's first run failed with

```
Error: Cannot find module '…/base/ttmp/2026/12/10/CTK-JS-017--…/scripts/v8c-07-build-native.ts'
```

so the build script is carried into this ticket as `scripts/t2-02-build-native.ts` (importing `readProfile` from
`@go-go-golems/ctk-js` instead of a relative path), and `t2-01-counts.sh` calls it.

## Step 2 — R4

- `whole.ts`, the `closure_is` branch of lowerWholeBody: a Smi test, the map's instance type compared with
  JSFunction's (`runtimeClass('JSFunction').types`, one type: an `i32.eq`), then the `shared` word compared with the
  target's SharedFunctionInfo; the result an i32 joined in a block parameter. The `runtimeClass` import is the only
  other line touched.
- `rtq/gc.ts`: `defineWriteBarrier` sets `meta.alwaysInline` on the function it defines, so the barrier is inlined into
  every caller of every module (the program's functions and the runtime's builtins), which is Q5's "everywhere". The
  design put the attribute in compileWhole beside the miss handlers' `noinline`; at the definition it needs no line in
  compileWhole and holds for every module that has a barrier.
- `runtime/values.rtq`: `IsClosureOf` removed (no other caller; break 9 of the design).

`npx tsc -p tsconfig.json` clean; props (N 2000) with its profile on wasm and native: "same output as node";
`test/gc.test.ts`: 9 of 9 pass (80 s). Commit e6f1a3c.

## Step 3 — merge of origin/main

`git merge origin/main` (874cfa6) into the branch after e6f1a3c: no conflicts, merge commit 179e167; `npm install`,
type-check clean; pushed to `origin/ctk-js-018/track-2`.

## Step 4 — R5: `retype.ts`

Before writing it, props's `run` (N 2000, its profile) in tjs (`cli.ts tjs … run --whole --profile`) showed the
pattern of analysis/01 §5.3: `sumX` inlined as `int32_to_float64` ×2, `float64_add`, `float64_to_tagged`, then the
caller's `untag_int32` with a bailout state that passes the box. `step`'s result is `untag_float64` of two `named_load`s:
no rule applies there until R2 forwards the stored int32s.

`src/retype.ts`: rules 1–4 as the design lists them (replaceWith with a builder before the value), until none fires,
then `simplify`; then rule 5. Rule 5 as first written stopped after one value: the sunk `float64_add` stayed in the
function unused, so its `int32_to_float64` operands still had a use that was not a state and could not move. The fix:
`sinkInto` erases the value when no use is left. Rule 5 moves a value only out of a state whose resume block that state
alone reaches (no edge into it: an inlined copy's generic `ret` jumps into its caller's resume block with arguments of
its own). It makes a new resume block with the new parameters (block names keep one `.sN` suffix), recomputes the value
first, moves the old block's values into it, and replaces the state.

speculateWhole: `if (T1 !== T0) retypeAll(spec.tjs);` after virtualizeAll (and the import).

Corpus programs (captured with `PATH=~/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH npm run corpus`):

- `corpus/retype.js`: add, sub, sumX (a literal, virtual), mul, neg, div inlined into hot loops; runs at the int32
  boundary (`lo`/`hi` near ±2^31 by `|`); `| 0` truncations; −0 (`1 / neg(0)`), NaN (`div(0, 0)`, `div(k, k)` at k = 0);
  a product past 2^53 under `| 0`. The first draft computed `x = (i & 1023) + lo`, which numbers.ts types as a double in
  `run` itself, so no operand was an `int32_to_float64` and rule 2 never applied; `x = (i & 1023) | lo` keeps it int32.
  With its own profile the boundary runs make the call sites see HeapNumbers (no narrowing); with a profile of Smis
  only every call result is untagged as an int32 and the boundary calls overflow.
- `corpus/closureis.js` (R4): at `apply`'s call site, closures of one function from two contexts, `inc`, a bound `inc`,
  and from a cold caller the number 5 (TypeError, caught). With an object too, the site had five kinds of target and
  the profile made it megamorphic (no dispatch); the object is left out. Its own profile lists a bound function and a
  number, which are not functions of the program, so narrow.ts's `callTargets` makes no dispatch; the test drops those
  targets from the profile (and the slot's count with them: `callTargets` requires the targets' counts to sum to the
  slot's).

Before (smi profile, `run` of retype.js):

```
    %47 = bailout_state run#293f62375a6a@46 to resume3 (%8, %5, %28, %25, %7, %6, %267)
    %48 = checked_float64_to_int32 %267, %47
```

after:

```
    %337 = bailout_state run#293f62375a6a@46 to resume3.s1.s2.s3 (%8, %5, %28, %25, %7, %6)
    %305 = checked_int32_add %25, %28, checks=overflow, state=%337
  resume3.s1.s2.s3:
    …
    %336 = int32_to_float64 %332
    %328 = int32_to_float64 %333
    %319 = float64_add %328, %336
```

(the block-name suffixes were shortened to one afterwards). Runs: retype.js with its own profile and with Smis only,
on native and wasm, plain, `--bail all` and `--bail 7`: "same output as node" in all twelve; closureis.js with its own
profile, native and wasm, plain, `--bail all`, `--bail 3`: "same output as node". `--count-bailouts` with Smis only:
`run#…@46 checked_int32_add x1`, `run#…@58 checked_int32_sub x2`.

Tests:
- `test/retype.test.ts`: the speculative region of `run` (own profile: no truncated double sum of int32s, a wrapping
  `int32_sub`; Smis only: no double sum of int32s, no untag of a box, at least five checked int32 adds/subs whose states
  pass no sum and no box, a resume block computing the sum) and `signs`' product left a double; runs with its own
  profile, Smis only (a checked_int32_add, a checked_int32_sub and a checked_float64_to_int32 failed), and Smis only with
  every guard failing, native and wasm (wasm alone under TK_CHECKS).
- `test/closure-is.test.ts`: the profile without non-program targets; `apply`'s two `closure_is` (inc and maker's
  function); no `IsClosureOf` in the module; node's output on native and wasm.
- `test/guarded.ts`: `closureis` and `retype` join GUARDED (guarded-right, -wrong, -bailouts).

`CTK_JS_GUARDED_PROGRAMS=closureis,retype,polycalls,virtual,closures,profiles,overflow node --test
test/guarded-{right,wrong,bailouts}.test.ts`: 21 pass, 0 fail (8 min 34 s). retype.test.ts 2/2, closure-is.test.ts
1/1.

## Step 5 — measurements: instruction counts, uu timing

**Instruction counts** (laptop, callgrind, `scripts/t2-01-counts.sh`; per unit, the difference over the difference of
sizes). origin/main 874cfa6 in the baseline worktree; R4 alone at 179e167 (e6f1a3c merged with origin/main); R4+R5 at
423c0a6:

```
origin/main  sched: … 1620012036 / 4858012148 -> 1619.0 per unit; calls per unit: IsClosureOf 6.00, WriteBarrier 3.33
             props: … 865771375 / 2595896435 -> 865.1 per unit; calls per unit: IsClosureOf 1.00, WriteBarrier 0.00
             closures: … 141109091 / 426150429 -> 712.6 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
R4 alone     sched: … 1537011007 / 4609011118 -> 1536.0 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
             props: … 814770256 / 2442895316 -> 814.1 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
R4 + R5      sched: … 1537011272 / 4609011383 -> 1536.0 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
             props: … 716707878 / 2148707878 -> 716.0 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
             closures: … 140908235 / 425549573 -> 711.6 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
```

(origin/main's sched and props are lower than analysis/01's 1,776.7 and 928.0: Tracks A and B.) R4: sched −83.0 (the
design: −25 for the barrier, the 6 `IsClosureOf` calls being R3's; without R3, R4 removes them), props −51.0 (the
design: −19). R5: props −98.1 (the design: −50 to −60), sched 0, closures −1.0. props by function: `run#direct`
848,062,659 → 716,000,018 and `IsClosureOf` 17,000,017 → 0 at N = 1,000,000. callgrind's cache and branch simulation
of props at N = 1,000,000 (`--branch-sim=yes --cache-sim=yes`), before → after: data refs 182,513,334 → 99,512,849
(writes 49,207,545 → 13,207,426: the spills of the boxes and the values around them), branches 99,325,658 → 87,294,079,
mispredicts 42,019 → 10,717, D1 misses 9,314 → 9,311.

**uu timing** (`tools/bench-js/uu.sh LABEL --workloads sched,props,closures,nbody --builds node,ours-pgo --rounds 5`):
r3989 `t2-before` (baseline worktree, 874cfa6), r3995 `t2-after` (423c0a6). Run time, median ms (ours-pgo):

| kernel | before | after | node |
|---|---:|---:|---:|
| closures | 127 | 136 | 43 |
| props | 5038 (spread 16.7%) | 6016 | 285 |
| sched | 4132 | 4295 | 263 |
| nbody | 3125 | 2761 | 300 |

props and sched are slower on uu while their instruction counts fell by 17% and 5%, and nbody is 12% faster though
neither item changes its hot loop's work much. A laptop diagnostic (Intel i7-1165G7, wall time of the same `.so`
files the counts used, three runs each, not a timing for the record): props N 3,000,000 0.82/0.74/0.66 s →
0.49/0.57/0.50 s, sched 1.61/1.61/1.62 s → 1.53/1.56/1.40 s. A finding to explain, not yet explained: uu is a Zen 2
(Ryzen 9 3950X); the simulated memory traffic and branches fall, so the next suspects are code layout (the loop's
alignment and the op cache) and stalls the simulation does not model. A second uu pair is queued to check that the
difference repeats.

nbody (added to `t2-01-counts.sh`: N 20,000 / 60,000): origin/main 15,120.0 → R4+R5 15,255.0 per advance (+135, +0.9%),
while uu's time fell 12%: another sign that on uu these builds' times do not follow their instruction counts.

## Step 6 — Q5: React's code size and native compile time (laptop)

`CTK_THIRD_PARTY=…/compiler-toolkit-wt/_third_party node --conditions=ctk-source --stack-size=4000
tools/bench-js/bench.ts compile-time --rungs react --ics on`, in the baseline worktree (874cfa6) and in this one
(423c0a6), alternating, twice each (`sources/track-2/q5-react-compile-time-*.md`). Laptop numbers, beside nothing
else heavy but not on a quiet machine:

| | base 1 | after 1 | base 2 | after 2 |
|---|---:|---:|---:|---:|
| mid values after mid's optimizer | 415,433 | 426,647 | 415,433 | 426,647 |
| machine values | 392,884 | 396,697 | 392,884 | 396,697 |
| asm bytes | 15,379,860 | 15,567,189 | 15,379,860 | 15,567,189 |
| .so bytes | 2,985,024 | 3,017,792 | 2,985,024 | 3,017,792 |
| compileWhole + optimizeMid + compileMid + cc, ms | 103,855 | 109,312 | 87,351 | 83,639 |

Size: +2.7% mid values, +1.0% machine values, +1.2% assembly, +1.1% shared object. Native compile time: +5.3% in the
first pair, −4.2% in the second (the two base runs differ by 16%), +0.9% on the means. Neither grows by more than 10%:
`WriteBarrier` stays always-inline everywhere (Q5), and late constants are not needed.

## Step 7 — the uu timings explained (as far as counts can)

A second uu pair: r4006 `t2-before-2` (874cfa6) and r4020 `t2-after-2` (8c2a878, the same code as 423c0a6). Run time,
median ms (ours-pgo), with the first pair:

| kernel | before r3989 | before r4006 | after r3995 | after r4020 | node |
|---|---:|---:|---:|---:|---:|
| closures | 127 | 128 | 136 | 138 | 43 |
| props | 5038 | 4995 | 6016 | 6010 | 285 |
| sched | 4132 | 4140 | 4295 | 3701 | 263 |
| nbody | 3125 | 3124 | 2761 | 2745 | 300 |

sched's two after runs of the same code differ by 14% (4295 and 3701 ms; each run's own spread is under 1%), so a
single uu run of these builds is not a measure of a change of a few percent.

props: `--count-bailouts` at the timed size (N = 40,000,000) on both trees prints `bailout run#b0ef7b0d4edd@67
checked_int32_add x1`, and none at 1,000,000 or 3,000,000. `t + step(acc, a)` leaves int32 at iteration 4,660,587
(`scripts/t2-03-props-overflow.js`, node), so 88% of the timed run is `run`'s generic region, on both trees. Its cost,
counted past the bailout (callgrind, N 6,000,000 and 7,000,000, the same profile):

```
p40-main 6000000 6916402557
p40-main 7000000 9073247029      -> 2,156.8 per iteration in the generic region
p40-t2   6000000 6221682410
p40-t2   7000000 8378526882      -> 2,156.8 per iteration in the generic region
```

The generic region executes the same instructions per iteration on both trees, and the speculative part is cheaper on
Track 2 (6,916,402,557 − 6,221,682,410 = 694.7 M at N 6,000,000: the 4,660,587 speculative iterations × 149). The
+20% on uu is therefore not executed work: the same 2,156.8 instructions per iteration run 20% slower in Track 2's
build on uu's Zen 2, and as fast or faster on the laptop. The hot speculative loop is also smaller and denser after
(callgrind per instruction, objdump): 716 instructions per iteration against 865, stack accesses 107 → 26, hot code
spread over 64 cache lines against 96. The cause on uu is not found; code placement is the remaining suspect (the
generic region's code is laid out after a speculative region that changed size). The bailout itself is a property of
the kernel at N = 40,000,000 with a training run of 20,000 (S7 would stop narrowing that add after one recompile).

## Step 8 — the checkpoint, and what it found

Gate script `gate/95-x64-only.ts` (CTK-JS-017 Track C's, renamed: the reached suites keep their x64 column; the
checkpoint CLI has no architecture filter), linked with `npm run gate -- link $T/gate`. `npm run gate -- checkpoint
--base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,
bench-js,stress/js-gc,bench-js-programs --detach` → r4022 on tree 106dddb5ca7a (459 items):

```
ledger: 459 required items: 448 passed, 0 known failures (suites that allow them), 11 fail; 0 recommended or diagnostic
  fail     test/apps/js @x64  checks-{on,off}/test/generic-coverage-{1,2,3}.test.ts, …/tjs.test.ts, …/generic-tjs.test.ts
  fail     typecheck/apps/js @x64  typecheck/apps/js
```

ladder/js, bench-js, stress/js-gc, bench-js-programs (11 programs × 8 builds) and test/tools/bench-js passed.
The failures were mine, not the code's:

- typecheck: `test/closure-is.test.ts(33,65): error TS2345: Argument of type '"closure_is"' is not assignable to
  parameter of type 'OpNames<…>'` and the same for `'"bailout_state"'` in retype.test.ts: `fn.values(kind)` is typed
  by the toolkit's op names, and these ops come from fragments the type does not list. The tests cast the function, as
  guards.test.ts does. (My `npx tsc` ran before the tests existed.)
- the corpus counts: two programs more change the coverage totals (`498/103/152 → 514/109/158`), the shares
  (programs are dealt to the three shares in turn, so every share moves: `145/34/43, 148/28/45, 221/47/70`), and
  tjs.test.ts's count of integer functions (103 → 109). Taken with `CTK_JS_COVERAGE=1` per share; updated in
  `test/generic.ts` and `test/tjs.test.ts`. Track 1 adds corpus programs too: these counts will conflict, and the
  coordinator resolves them.

Locally: `npx tsc -p tsconfig.json` clean; generic-coverage-1..3, tjs.test.ts, generic-tjs.test.ts: 9 pass, 0 fail.

Checkpoint r4084 on 7f13daf was submitted, then the coordinator reported CTK-043's elastic timing merged (origin/main
7238e1e). This track's timing requests were all done already (r3989, r3995, r4006, r4020, in the old monolithic
format); none is planned after. origin/main was merged anyway, so that the checkpoint and the pull request are on a
tree that contains main: merge commit 1946c7d (no conflicts; it changes tools/bench-js/bench.ts, tools/uu and three
`.gate.d` files, which the checkpoint reaches), `npm install`, type-check clean, pushed. The checkpoint was sent again
on that tree: r4089, which superseded r4084.

r4089 on tree 4263edf0b4348649 (1946c7d), after 67:58:

```
PASS  checkpoint ctk-js-018/track-2 (r4089) on tree 4263edf0b4348649 after 67:58: 459 items, 459 run, 0 shared, 0 already proven
pass  test/apps/js @x64                    uu        checks-on 558 (14 skipped), checks-off 665
pass  test/tools/bench-js @x64             uu        checks-off 6
pass  typecheck/apps/js @x64               uu        ok 1
pass  typecheck/tools/bench-js @x64        uu        ok 1
pass  ladder/js @x64                       uu        interp 7, mid 7, wasm 7, native 7
pass  bench-js @x64                        uu        node 17, …, ours-pgo 17, ours-pgo-wasm 17
pass  stress/js-gc @x64                    uu        checks-off 126
pass  bench-js-programs @x64               uu        node 11, …, ours-pgo 11, ours-pgo-wasm 11
```

Narrowed as the brief asks: the suites `plan checkpoint --base origin/main` lists for this change (test/apps/js,
test/tools/bench-js, the two type-checks, ladder/js, bench-js, stress/js-gc, bench-js-programs), x86-64 only (the
linked `95-x64-only.ts`), native engines by default. bench-js-programs passed (#65 is on main). The script is unlinked
(`npm run gate -- unlink`); later commits change only `ttmp/`.

## Step 9 — pull request, CI, vault report

- PR #73, https://github.com/go-go-golems/compiler-toolkit/pull/73, "CTK-JS-018 Track 2: closure checks and the write
  barrier inline (R4), retyping after inlining (R5)", against main, from f7ffe63.
- GitHub Actions run 48898346422 on the PR's head: `test` passed in 1h36m54s, `gb-firmware` in 2m58s (the first
  `gh run watch` died of "net/http: TLS handshake timeout" while it ran; polled again with `gh run view`).
- Vault report: `go-go-parc/Projects/2026/12/11/PROJECT REPORT - CTK-JS-018 Track 2 Inline Closure Checks, an
  Always-Inline Write Barrier and Retyping after Inlining - A Technical Deep Dive.md`, committed 41cfe67 and pushed
  (only that file).

Left open: retype's place after Track 1's `maps.ts` once both are merged, and props's count then; the uu timings
that do not follow the counts (a counter run on uu); the coverage counts in `test/generic.ts` and `test/tjs.test.ts`,
which Track 1's corpus programs will also change.
