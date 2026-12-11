---
Title: Track C build diary
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build of CTK-JS-017 Track C (apps/js: D5 own-field sites, D3 call_targets, D4 inlining in tjs, D6 construct_targets, D7 virtual objects): each phase, every failure with its command and error, measurements, commits."
LastUpdated: 2026-12-10T18:53:28.557159481-05:00
WhatFor: ""
WhenToUse: ""
---

# Track C build diary

The build agent's diary for CTK-JS-017 Track C. Worktree `compiler-toolkit-wt/js-017c`, branch `ctk-js-017/track-c`,
from 3b0b671 (origin/main 80a7cd2 plus the ticket's design). Entries in order, oldest first.

## Step 0 — the request (the coordinator's brief, abridged)

"You are the build agent for **Track C** of ticket **CTK-JS-017** in compiler-toolkit's apps/js: inline-cache holder
paths, polymorphic direct calls, inlining in tjs, direct construct, and virtual objects (allocation sinking). Two other
agents build Tracks A (collector root traffic, division by constants, shared code) and B (native fused branches) in
parallel. Your job: implement Track C end to end, up to an opened pull request."

- The design doc is the spec: Track C is C0–C6, D3–D7, Q3, Q5, Q7.
- Decisions (the user, 2026-12-10: "Then build the same way, with light testing / making progress"): every
  recommendation stands; Q7: accept larger profiled programs and longer compiles within V8's limits, report each real
  program's size and compile time before and after; Q4: `HOT_CALL`/`maxHotCallee` stay in mid (Track A removes them),
  packages/mid is not touched; toFixed exists.
- Standing rules: "we can break any backwards compatibility that would make the design more elegant / streamlined /
  composable / consistent" (`check_closure` replaced, not kept); "minimize test burden … tests really should be focused
  on the work at hand to make progress quickly".
- Testing: focused tests only (polymorphic calls, inlining with bailouts inside the inlined copy, `new F`, objects that
  escape on some paths, materialization at bailouts), captured under node 22.23.5, native plus the specific whole and
  guarded tests; no gate requests while working; at the end one narrowed checkpoint, x86-64 only, native only.
- Timing: C0 and C6 on uu (`tools/bench-js/uu.sh`) and bling (`~/ctk-arm64`), kernels and real programs with sizes and
  compile times.
- Don't edit tasks.md, changelog.md, index.md; in the design doc only Track C's sections.

## Step 1 — reading, and C0's timing before

Read: AGENTS.md, apps/js/README.md, the design doc (all of it), the design diary, `src/tjs.ts`, `narrow.ts`,
`numbers.ts`, `whole.ts`, `ics.ts`, the profile format (`profile.ts`), mid's inliner (`packages/mid/src/opt/inline.ts`,
for the block-splitting pattern), tools/bench-js/README.md, tools/uu/README.md, CTK-JS-015's build diary steps 2–13
(its timing commands).

`npm install` at the worktree's root first (no node_modules in the new worktree).

The diary file: `docmgr doc add --ticket CTK-JS-017 --doc-type log --title "Track C build diary"` made
`log/02-track-c-build-diary.md`; renamed to `log/04-track-c-diary.md` as the brief names it (02 and 03 are left to the
other tracks).

C0, on 3b0b671 before any code change, the same builds as CTK-JS-015:

- uu: `OUT=$PWD/$T/sources/track-c/timing tools/bench-js/uu.sh ctk-js-017c-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3567: timing timing/ctk-js-017c-uu-before: 1
  items, expected about 1 h 15 min (measured times)".
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js017c ctk-js-017c-bling-before
  --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: pid 3412297.

## Step 2 — C1 (D5): own-field sites without the holder path

The design's rule ("the holder kind only when the profile saw a `dictionary` receiver") would have been wrong here:
every built-in object of the image (Math, console, JSON, the constructors) has a dictionary map (`src/builtins.ts:527`,
`image.ts:276`), while the profile's map paths are node's objects, ordinary ones (polycalls' profile: Math is
`object:Object.prototype [abs:2, acos:2, …]`). So the rule became `mayBeDictionary` (`src/whole.ts`): a `dictionary`
root, a `function:` root, or a path with a property whose attributes are not 0 (the built-ins' methods are not
enumerable). The design doc's D5 has an "as built" paragraph.

Measured with the design's `scripts/03-hot-calls.ts` (mid values after mid's optimizer, laptop, training profiles at
N = 200; `git stash` for the before):

| function | before | after |
|---|---:|---:|
| sched Task.take#direct | 792 | 620 |
| sched Task.ready#direct | 314 | 191 |
| sched Scheduler.send#direct | 2 616 | 2 159 |
| sched Worker.run#direct | 3 042 | 2 558 |
| props step#direct | 2 417 | 1 732 |
| props sumX#direct | 760 | 470 |

Tests: `test/ics-profiles.test.ts` (1 pass), `test/guarded-right.test.ts` (13 pass), sched and props natively with
their profiles (`npm run js -- run $SP/sched.js --whole --profile … --engine native --check`: same output as node).
Commit 5354d58.

## Step 3 — C2 (D3): dispatch on profiled targets

Built as tjs control flow rather than one `call_targets` op (design doc D3 "as built"): `closure_is` per target, an arm
with `call_direct`, a cold `call_js` fallback, a join block. The fallback's guard needed a third untag, `untag_bit`:
`Task.ready` returns a bit, and `guard()` had no tagged → bit case. The guard's bailout state is after the call, built
in the fallback block with `out(v)` set to the fallback's tagged value for `bailoutState(v)`.

`hotCall` stays in narrow.ts, but it no longer sets mid's HOT_CALL: `call_direct` has a `hot` attribute for D4.
`translate.ts` records `fn.meta.bytecodeSize` (the sum of the instructions' sizes), D4's measure.

polycalls.js, first version: one `sumAll` site was called with arrays of 2, 4 and 5 shapes, so its profile united them
into five targets, megamorphic. Split into `sumTwo`, `sumFour`, `sumFive` (and `countBig`, `countBigFive`); the profile
then lists 1, 2, 4 targets and megamorphic at the four sites. (`npm run js -- profile` also prints the profile's text
to standard output; sent to /dev/null after that.)

Tests, all on native:

- `node --test --test-name-pattern=polycalls test/guards.test.ts`: the new test (dispatch counts per site; the profile
  with each multi-target site's last target cut, run with and without `--bail all`): pass.
- `test/guards.test.ts`: 7 pass.
- `CTK_JS_GUARDED_PROGRAMS=polycalls,closures,profiles,shapes` guarded-right, guarded-wrong, guarded-bailouts: 4 + 4 + 4
  pass.

Commit 65f1bfa.

## Step 4 — C0 again: the baseline timing ran out of memory

The first baseline, `tools/bench-js/uu.sh ctk-js-017c-uu-before …` with every workload in one request (r3567), failed:
"bench/timed @x64 on uu: 0 of 1 items passed; timed fail: exited 134", and its results could not be fetched.
`npm run gate -- log r3567 bench/timed@x64` shows the build step dying while it trained acorn-parse, after crypto:
"FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory" (the build
process at about 4 GB, node's default heap). The bling baseline, started the same way, died the same way
("bling.sh: line 9: 3412327 Aborted (core dumped) taskset -c 0-3 $n tools/bench-js/bench.ts build …").

One `bench.ts build` process for all 27 workloads keeps every build in one heap. Split into four requests per host: the
kernels; richards, deltablue, navier-stokes, splay, crypto; acorn-parse, semver-many, picomatch-many, cookie-many;
react-ssr. They run from a separate worktree at the base commit (`git worktree add --detach ../js-017c-base 3b0b671`),
since the branch had moved on:

- uu: r3622 (`ctk-js-017c-uu-before-k`), r3626 (`-p1`), r3624 (`-p2`), r3620 (`-p3`), each `--rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`.
- bling: `01-bling-bench-detached.sh start . js017c-b{k,p1,p2,p3} ctk-js-017c-bling-before-{k,p1,p2,p3} …` (pids
  3440320, 3441370, 3442451, 3444385).

## Step 5 — C3 (D4): inlining in tjs

`src/inline.ts`, run by `speculateWhole` after translation. A hot `call_direct` of the speculative region (D3's arms and
the known-callee calls; `hot` set from narrow.ts's hotCall) whose callee is direct, not in the caller's SCC, at most 460
bytes of bytecode, and within 920 bytes per caller, is replaced by a copy of the callee's blocks. Callees are inlined
first (SCC order), so nested hot calls come along.

The design said the copy's bailouts "rejoin" the caller after the call. As built they do not: a copy's generic `ret`
continues in the caller's *generic* region at the call's resume block (the call's own bailout state, `resume` attribute
on `call_direct`). The speculative region's only way into the continuation after the call is then the copy's
speculative `ret`s, which D7 needs: an object virtual in the caller is never live in a block that the generic region
also reaches. Recorded in the design doc (D4 "as built").

Failures:

- `TkError: block mkB:entry.i13 already ends with jump: b.at(another block) first` in simplify: `f.builder(block)`
  appends after the terminator. Fixed with `f.builder(v)` (inserts before v).
- tsc: `f.values('construct')` is not a typed op name of every IR: `(f.values() as V[]).filter(…)`.

simplify after inlining folds the boxes a copy's parameters and `ret` make: `untag_int32(int32_to_tagged y)` → y, the
float64 and bit pairs, `construct_result` of a non-object, `ConvertReceiver` of a new object; unused pure values go.

Laptop (not timing): sched inlines 11 calls (869 bytes of bytecode), props 5 (184).

## Step 6 — C4 (D6): direct construct

A `construct` whose callee and new.target are the same value, with profiled direct targets, dispatches like D3: per
target `closure_is`, `new_receiver` (the target's initial map, made by the runtime's `InitialMap` when the function has
none yet; allocation and initialization inline, ics.ts `lowerNewReceiver`), `call_direct` with the receiver, then
`construct_result(c, o)` (the call's result if it is a JS receiver, else o). The fallback is `construct_js`.

Laptop: props's `new Point` and `make()` inline; sched and props natively the same output as node (19489, 418912);
polycalls with and without `--bail all` too. Guarded (C3 code): right 14/14, wrong 14/14; with C4: right 14/14.

## Step 7 — C5 (D7): virtual objects

`src/virtual.ts`, run after inlining on each function (design §4.2, D7). What it does is in its header. Pieces it needed:

- A tjs `addition_guard` after every new object of a speculative region (`whole.ts speculativeObject`), with the
  bailout state *before* the allocation and no keys yet. virtual.ts fills in the keys an object adds by assignment, or
  erases the guard. Lowering (`ics.ts lowerAdditionGuard`): per key an IC entry (word 0 the map, word 3 the epoch);
  on a miss a cold call of a new rtq builtin, `CheckAddition(map, key, vector, at)` (runtime/ics.rtq: extensible,
  not dictionary, `MarkChain` + `ChainAllowsAddition` on its prototype, then `SetICEntry`), and a bailout when it
  says no.
- D6's fallback changed: a construction that none of the targets takes no longer joins the arms' result; it is
  `construct_js` and then a new terminator, `deopt state`, into the generic region after the op. With a join, the
  arm's new object reaches the continuation through a block parameter (an escape); without one, each arm continues
  alone (one target: no join at all).
- Every function without an exception handler of a profiled program now computes liveness (bailout states are
  needed for the guards and the `deopt`); the construct arms require it.

Failures along the way:

- All four candidates in props "no addition guard": the guard's bailout state stands between the allocation and the
  guard; then the placeholder constant materialization inserts. `guardOf` skips both.
- `run %52 … a bailout before the allocation reaches a use`: the state map (resume block → state) still held a state
  that the previous object's materialization had replaced. Updated on replacement.
- `TypeError: Cannot read properties of null (reading 'before')` (`whole.ts:566`) on sched: a construct arm in a
  function with no liveness (only guards had needed it). Fixed as above.
- virtual.js, first version: node runs a corpus `.js` as a module (strict), so assigning past a read-only prototype
  property throws ("TypeError: Cannot assign to read only property 'q' of object '#<Rec>'"); the case uses an
  accessor on `Rec.prototype` instead. `Object.keys(o)` in the hot loop made `live`'s object escape (whole-function
  rule, Q5); dropped.

Results (laptop, the pass's statistics): props 2 of 4 new objects virtual (the hot loop's `make()` literal and
`new Point`; the others escape by `ret` and a non-inlined `call_direct`); sched 0 of 6 (all six are passed to calls
that are not inlined: the whole-function rule leaves them real, Q5); polycalls 0 of 27; virtual.js 8 of 14 (the
escapes as designed: call_js 3, ret 1, generic_compare 1, keys differing where paths join 1).

virtual.js natively with its own profile, `--bail all`, `--bail 7`, `--bail 123`: node's output each time.
`test/guards.test.ts`: 8 pass (the new virtual.js test included).

Known limitation (not handled): an object of `new F` materialized at a bailout is made again from F's initial map *at
the bailout*. Had JavaScript assigned `F.prototype` between the allocation and the bailout (a call while the object is
virtual), the object made would have the new prototype, where node's has the old one. Handling it would mean loading
the prototype at the allocation and passing it in the state; left for later, with no corpus program that does it.

Tests after D7 (laptop, native): `CTK_JS_GUARDED_PROGRAMS=polycalls,virtual,shapes,closures,profiles` guarded-right,
guarded-wrong, guarded-bailouts: 5 + 5 + 5 pass.

Real programs, `bench.ts check --workloads programs --builds ours-pgo` in one process, on the branch and (for sizes) on
the base worktree: both ran out of memory ("FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed -
JavaScript heap out of memory"), the base tree too: the same one-process limit as the uu baseline, not this change. To
be run a program at a time.

## Interruption (2026-12-11)

The session was cut off by an API connection error (ECONNREFUSED) with C3–C5 uncommitted; the coordinator relayed the
user's "continue". State on resuming: the uu baseline requests r3620 (`-p3`, react-ssr) PASS after 32.3 min, r3622
(`-k`, kernels) PASS after 50.9 min, r3626 (`-p1`) PASS after 44.9 min, r3624 (`-p2`, acorn-parse, semver-many,
picomatch-many, cookie-many) FAIL after 35.5 min. The guarded runs above had finished. C3, C4 and C5 are committed
together below: whole.ts carries all three, and splitting its hunks after the fact would cost more than it shows.

## Step 8 — C6 begins: baselines completed, checkpoint and after timing submitted

- uu before: the clients of r3620/r3622/r3626 had lost their connection ("gate: the connection closed"), so the
  results were fetched by hand (`rsync manuel@uu.local:ctk-uu/results/ctk-js-017c-uu-before-$t.* …`) into
  sources/track-c/timing/uu/. r3624 (p2) failed: `npm run gate -- log r3624 bench/timed@x64` shows acorn-parse's
  profiled build out of memory right after training ("train: js/acorn-parse N2-INPUTreact.production: recorded in
  20295 ms, 204 functions", then "FATAL ERROR: Ineffective mark-compacts near heap limit …"), at the base commit: a
  limit of the base tree's profiled compile of acorn under node's default heap, not of this branch. Resubmitted as
  r3642 (`-p2b`: semver-many, picomatch-many, cookie-many, every build) and r3640 (`-acorn`: acorn-parse without the
  profiled builds).
- bling: `bling.local` stopped resolving from the laptop ("Could not resolve hostname bling.local"); uu reaches it at
  192.168.0.93. The detached script runs through a PATH wrapper in the scratchpad (`ssh -o HostKeyAlias=bling.local
  -o HostName=192.168.0.93`), nothing in ~/.ssh changed. before-k, -p1, -p3 fetched to sources/track-c/timing/bling/;
  before-p2 died of the same acorn OOM. Started: before-p2b and before-acorn (base worktree), after-k, -p1, -p2b,
  -acorn, -p3 (branch at 94263fe); bling's timing lock runs them one at a time.
- Gate script `gate-track-c/95-x64-only.ts` (the reached suites' x64 column only), linked; committed 94263fe.
- Checkpoint: `npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,
  typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs --detach` → r3650 (455 items).
- uu after: r3659 (`-k`), r3665 (`-p1`), r3663 (`-p2b`), r3661 (`-acorn`), r3667 (`-p3`), from the branch at 94263fe.

## Step 9 — first results: sizes, compile times, uu timing, checkpoint r3650

**Sizes and compile times** (laptop; `bench.ts check --workloads W --builds ours,ours-pgo` one program per process with
`--max-old-space-size=12000`, base worktree and branch at 94263fe; the `.pgo.native.compile.json` files: `bytes` and
the per-stage `ms`). Every program printed node's output on both trees. semver-many's profiled build is named by
another size and is not in the table.

| program | ours-pgo .so before | after | × | compile before (ms) | after | × | of which register allocation before → after |
|---|---:|---:|---:|---:|---:|---:|---|
| acorn-parse | 5,137,480 | 10,691,656 | 2.08 | 41,405 | 131,361 | 3.17 | 14,658 → 64,887 |
| cookie-many | 1,017,720 | 1,038,200 | 1.02 | 7,875 | 8,347 | 1.06 | 1,540 → 1,613 |
| crypto | 3,399,240 | 5,217,864 | 1.54 | 24,422 | 43,717 | 1.79 | 9,660 → 19,422 |
| deltablue | 1,388,696 | 2,539,672 | 1.83 | 10,936 | 22,832 | 2.09 | 2,372 → 6,906 |
| navier-stokes | 1,170,584 | 1,199,256 | 1.02 | 9,900 | 10,041 | 1.01 | 2,211 → 2,290 |
| picomatch-many | 2,725,784 | 2,717,592 | 1.00 | 20,870 | 21,750 | 1.04 | 7,767 → 7,828 |
| react-ssr | 3,297,568 | 3,510,560 | 1.06 | 28,496 | 30,950 | 1.09 | 12,146 → 13,262 |
| richards | 1,110,056 | 1,421,352 | 1.28 | 8,522 | 11,526 | 1.35 | 1,672 → 2,470 |
| splay | 875,656 | 2,063,496 | 2.36 | 7,139 | 23,673 | 3.32 | 1,483 → 11,044 |

The growth is the inlining: splay's tjs has 2,438 values at the base, 2,501 on the branch with inlining switched off,
7,631 with it (23 calls, 3,529 bytes of bytecode inlined); about 60% of each grown function is cold, the copied
generic regions of its callees (SplaySetup 1,285 values, 796 of them cold). Restricting the speculative region of
D6/D7 to hot functions changed little (deltablue 2,539,672 → 2,490,520 bytes, splay 2,063,496 → 2,055,304) and was
reverted.

**uu, before → after** (r3622/r3626/r3620/r3640 against r3659/r3665/r3667/r3661): the native profiled build gains on
props (7671 → 6286 ms, 0.82), nbody (0.75), closures (0.73); sched unchanged (4827 → 4898). The profiled Wasm build
loses: nbody 2104 → 6066 (2.88), crypto 2.21, splay 1.84, sched 1.76; geometric mean of ours-pgo-wasm 1.220.
splay's unprofiled builds also read 25% slower, but every cell of that run is flagged noisy, node's included (467 →
518 ms), and the unprofiled assembly differs only in image tables: the machine, while the checkpoint ran; p1 to be
timed again.

**Why Wasm loses.** Laptop diagnostic: nbody's profiled `.wasm` from each tree run by
`tools/bench-js/js/wasm-run.mjs` on node 22.23.5: base 1922 ms (1954 with `--no-liftoff`), branch 4263 ms (2007 with
`--no-liftoff`, 5894 with `--wasm-tiering-budget=1000`). V8 tiers a Wasm function up from Liftoff only on entry (no
on-stack replacement): inlining moved the loop's callees into a function entered once, which then runs its loop at
Liftoff for the whole run. Rule added to the inliner: no inlining into a caller that training entered fewer than HOT
times ("caller entered rarely"); the profile's invocations, not its back edges.

**Checkpoint r3650** (still running at this point): test/apps/js failed 7 items: generic-coverage-1..3 (checks off
and on) and tjs.test.ts's "random arguments" ("103 !== 97"), the corpus counts that polycalls.js and virtual.js
change: COVERAGE 438/97/142 → 498/103/152, the shares [124,25,40] [168,49,70] [146,23,32] → [154,25,40] [185,46,68]
[159,32,44] (from the local runs' actual values), tjs.test 97 → 103. bench-js-programs: "killed by SIGABRT: FATAL
ERROR: Ineffective mark-compacts near heap limit" while building acorn-parse's profiled build, after crypto (one
process builds every program; the profiled compiles are 1.3–3.3× longer and larger).

With the rule (laptop, one program per process at node's default heap, `/usr/bin/time` peak RSS):

| program | ours-pgo bytes before | after | × | compile ms before | after | × | peak RSS after |
|---|---:|---:|---:|---:|---:|---:|---:|
| crypto | 3,399,240 | 4,890,184 | 1.44 | 24,422 | 43,737 | 1.79 | 4.01 GB |
| deltablue | 1,388,696 | 2,420,888 | 1.74 | 10,936 | 33,412 | 3.06 | 3.22 GB |
| react-ssr | 3,297,568 | 3,498,272 | 1.06 | 28,496 | 32,490 | 1.14 | 3.70 GB |
| richards | 1,110,056 | 1,343,528 | 1.21 | 8,522 | 11,114 | 1.30 | 1.76 GB |
| splay | 875,656 | 1,686,664 | 1.93 | 7,139 | 26,041 | 3.65 | 2.91 GB |
| acorn-parse | 5,137,480 | (out of memory) | | | | | 4.44 GB |

(The compile times ran beside other work on the laptop: indicative only.) acorn-parse's profiled build runs out of
memory at the default heap *at the base too* (`base acorn maxrss 4440712 KB, 96.99 s`, "FATAL ERROR: Ineffective
mark-compacts near heap limit"), so bench-js-programs, which builds every program in one process, is checked on the
base tree: r3713 (`checkpoint --base 1542ac4 --suites bench-js-programs`, from the base worktree with the x64-only
script linked there too).

Laptop diagnostic with the rule (one round, beside other work; the base column ran while the laptop was busier:
startup 43 vs 31 ms): nbody ours-pgo-wasm 3275 → 1980 ms, crypto ours-pgo-wasm 1273 → 1253: the Wasm loss is gone.

bling: after-k and after-p1 were on 94263fe, before the rule; stopped (`kill -TERM -- -221314 -223254`, their own
process groups). after-p2b died on semver-many (OOM), after-acorn and after-p3 finished (on 94263fe: superseded).

## Step 10 — main fails bench-js-programs too; a 16 GB heap; final checkpoint and timing

r3713 (bench-js-programs on the base tree, x64): "FAIL bench-js-programs @x64 uu did not report (88 items): killed by
SIGABRT: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory".
main fails the suite already: acorn-parse's profiled compile alone passes node's default heap since CTK-JS-015. With a
16 GB heap semver-many, which printed nothing in the per-program size runs, also prints node's output on the branch
(laptop: ours 730.8 ms, ours-pgo 523.2 ms; "check: 4 of 4 cells print node's output").

Commit 5bf8f5d: `.gate.d/45-bench-js-programs.ts` runs the suite's node with `--max-old-space-size=16384`; the timing
family's node line in `.gate.d/50-campaigns.ts` too (the timed builds died the same way). Shared configuration, a
commit of its own. The bling script is CTK-JS-008's; copied as `scripts/10-track-c-bling-bench-detached.sh` with the
heap flag and `BLING_ADDR` (bling.local does not resolve from the laptop).

- Checkpoint r3715 (supersedes r3650), the reached suites with test/tools/gate (the config change reaches it), x64.
- uu final: r3729 (`ctk-js-017c-uu-final-k`), r3725 (`-p1`), r3727 (`-p2`: acorn-parse, semver-many, picomatch-many,
  cookie-many), r3731 (`-p3`), on 5bf8f5d; r3733 `ctk-js-017c-uu-before-p2d` from the base worktree with the two gate
  files copied in (configuration only; the code measured is the base's).
- bling: before-p2d (base), final-k, -p1, -p2, -p3 (5bf8f5d) through the copied script.

Design doc D4 "as built": the caller rule, and the copies' generic regions as the growth, with the resume entry as the
next step (not built).

First start of the bling runs failed for each: "cat: /home/manuel/ctk-arm64/results/ctk-js-017c-bling-final-k.pid: No
such file or directory": the script starts the run with `timeout 30 ssh …`, and `timeout` runs the ssh binary, not
the shell function the copy had defined. The copy now puts an ssh wrapper first on PATH. Started: before-p2d 321670,
final-k 322631, final-p1 323591, final-p2 324566, final-p3 325563.

## Step 11 — timing cut back (the user, 2026-12-11)

The coordinator relayed: the user (2026-12-11) asked to cut the timing load, "we can stop r3733. alsos kill the timing
parts that are not needed." The coordinator cancelled r3733 (the repeated before-p2d), r3727 (final-p2) and r3731
(final-p3) with --force, and asked to keep r3715 (the checkpoint) and r3729 (final kernels), not to resubmit the
real-program timing parts: the real programs are timed once at integration, on the combined branch. The PR says so.

r3725 (`uu-final-p1`, richards, deltablue, navier-stokes, splay, crypto) had already passed (16.5 min) and is kept as
a measurement. bling: before-p2d, final-p1, final-p2 and final-p3 stopped (their process groups); final-k had already
finished (exit 0) and is fetched. Its comparison with bling's before-k (bling's runs are not timed runs: "numbers for
a look"): ours-pgo geometric mean 0.992, ours-pgo-wasm 0.956 over 16 kernels; props 2629 → 2589, sched 1833 → 1781,
nbody 1225 → 1225, collatz's Wasm 302 → 132.

## Step 12 — the resume entry, tried and reverted; the shared heap change reverted

uu final p1 (r3725, 5bf8f5d; every cell of ours-pgo-wasm flagged noisy): the profiled Wasm build of the real programs
still loses (crypto 1284 → 2412 ms, deltablue 2947 → 3940, splay 1061 → 1928), the native one does not (deltablue
2998 → 2916, crypto 603 → 618, richards 1403 → 1380). Laptop diagnostic on crypto's profiled `.wasm` (N40): base
2,197,060 bytes, 1506 ms (2688 with `--no-liftoff`); branch 2,953,766 bytes, 2142 ms (3499 with `--no-liftoff`): not
tiering this time but V8 compiling a larger module inside the timed process (Liftoff, then TurboFan for the hot
functions); natively the same growth is compiled ahead of time.

Tried a resume entry per callee (inline.ts: `g#resume`, a direct tjs function holding g's resume blocks and generic
region once; a copy's resume block calls it with g's parameters, the values its generic region takes from the
speculative region, the point's number and its values in per-representation slots). All of sched, props, polycalls
and virtual matched node with and without `--bail all`. But it saved little: splay 5,784 → 5,440 tjs values (cold
3,435 → 2,937), deltablue 16,063 → 16,364 (the slots' zero constants). The cold code is mostly resume blocks (splay:
1,028 block parameters, 397 jumps, then constants). And crypto's build failed: "TkError: select-x64: %5873 (call) in
montReduce:resume1.i27 uses %5 before it is lowered": the resume blocks of g's own inlined copies pass values live at
their call, which do not dominate g's other bailout points, so one signature for every point needs per-point
analysis. Reverted (`git checkout apps/js/src/inline.ts`); the design doc's D4 says so.

The coordinator: bench-js-programs runs out of memory on origin/main itself (r3628), and a separate agent fixes it on
main. My 16 GB heap commit (5bf8f5d) touched the same shared files: reverted in 1c65722, `.gate.d` equals main again.
r3715's test/tools/gate failure (checks-off/test/plans.test.ts) came from that change.

## Step 13 — the caller rule for Wasm only (`tierUpOnEntry`)

The caller rule of step 9 applied to every build cost the native one most of D4 and D7: with it, props inlined nothing
("caller entered rarely" 6: its loop is in `run`, entered once) and made no object virtual (0 of 3); polycalls
inlined 2 calls (18 refused), virtual.js 0 (10 refused, 5 of 13 objects virtual). uu's final kernels (r3729, on
5bf8f5d, the rule everywhere) show it: props's native profiled build 7671 → 7214 ms (0.94; 0.82 before the rule).
guards.test.ts's D4 and D7 assertions (no hot call left in sumOne…, no allocation left in sumVec…) do not hold with
the rule everywhere; r3715 runs on that tree, so its verdict is superseded by one on the final tree.

The rule is a property of the engine: `WholeOptions.tierUpOnEntry` (and speculateWhole's option), set for Wasm. The
CLI sets it for `--engine wasm`; tools/bench-js compiles a profiled program twice, once for native and once for Wasm
(`compiled whole with the profile of … for Wasm`), instead of one compile for both. Native keeps every inlining.

Correction to earlier steps: `npm run js -- run … --whole` runs on the Wasm engine by default (cli.ts: `--engine`
defaults to wasm). The runs recorded above as "natively" (sched, props, polycalls, virtual.js with and without
`--bail`) ran on Wasm; the guarded tests are the native runs.

## Step 14 — why sched did not move; ConvertReceiver inline

sched's profile (`sched.prof.json`, invocations / back edges): `Scheduler.schedule` 1 / 200 (the loop), `Task.ready`,
`Task.take`, `Scheduler.send` 200 each, `Packet.append` 200 / 264, `Worker.run` 67, `Handler.run` 67, `Sink.run` 66;
the constructors once each (Packet 6, Task 4 through `Task.call`). Its six objects (the scheduler, the three task
kinds' four tasks, the packets) are made once in `run` and live for the whole program: nothing is allocated in the
loop, so D7 has nothing to make virtual (0 of 6; they escape into `s.add`, `Task.call`, the task list). D3 and D4 did
their part: `t.run(this)` dispatches on its three targets and all eleven hot calls are inlined into `schedule`
(869 bytes of bytecode; no call left in its speculative region). What remains in the loop, read from its tjs
(`npm run js -- tjs sched.js Scheduler.schedule --whole --engine native --profile …`): 116 named loads and stores
(`t.queue` with three maps at its sites, the rest monomorphic) and 14 `runtime_call ConvertReceiver`, one at the entry
of each inlined sloppy method (Worker.run, Task.take, Scheduler.send, Packet.append, … in each of the three arms), all
in the speculative region: three to four runtime calls per scheduling step for a receiver that is always an object.

ConvertReceiver is now lowered inline (whole.ts): a JS receiver (not a Smi, its instance type in `receiverRange()`)
is its own `this`; the builtin, cold, for undefined, null and primitives. Check program (scratchpad `recv.js`: a
method on an object, on a string and a number (wrapped), a plain function's `this` = the global object, in a hot
loop): node's output on native and Wasm, with and without `--bail all`; sched and props with `--bail all` on both.

The finding for the design's hope of 8–12× on sched: the loop is property accesses on long-lived objects through
inline caches, not allocation and not calls once D3/D4 run. The next step it points to is the accesses themselves:
polymorphic `t.queue` sites tested in sequence, and loads whose map is known from an earlier access in the same
inlined body (a map check per access today; one per object per body would do).
