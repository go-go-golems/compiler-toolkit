---
Title: Diary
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
Summary: "The design agent's diary for CTK-JS-017: what was read, the cheap laptop measurements behind each of the six follow-ups (sizes, counts, compiled code), and the design doc's writing."
LastUpdated: 2026-12-10T18:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The design agent's diary for CTK-JS-017. Worktree `compiler-toolkit-wt/js-017`, branch `ctk-js-017/followups`, at
f7dba5a (origin/main with PR #60, CTK-JS-016, plus PR #61's branch, CTK-JS-015, merged in). Laptop: node v24.18.0 runs
the compiler; captures only under `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`. No gate requests and no timing
runs in this step (the brief). Scripts are the ticket's `scripts/`, evidence its `sources/`.

## Step 0 — the request (verbatim)

The user, 2026-12-10: "Merge both, then new ticket and design doc for: [the follow-ups both agents named:] moving cold
inline-cache miss paths out of line; polymorphic direct calls and inlining (sched); allocation sinking (props); a
division-by-constant pass in mid; fusing conditions into branches in the x86-64 backend; the missing
Number.prototype.toFixed. THen build the same way, with light testing / making progress".

The coordinator's brief (abridged): design only, no change outside the ticket folder; create CTK-JS-017 with docmgr,
the design doc and this diary; read AGENTS.md, apps/js/README.md, CTK-JS-015's and CTK-JS-016's design docs, diaries
and PR bodies, CTK-JS-007's and CTK-JS-012's design docs; for each item the evidence, the design, the alternatives,
focused tests and the expected effect; then 2–3 independent build tracks, risks and questions with recommendations
(the few that are truly the user's marked), and the compatibility breaks ("we can break any backwards compatibility
that would make the design more elegant / streamlined / composable / consistent", the user, 2026-12-10). Light
testing: no gate requests, no timing runs; cheap laptop measurements are fine.

## Step 1 — the ticket, and what I read

    docmgr ticket create --ticket CTK-JS-017 --title "apps/js and shared backends: the follow-ups of CTK-JS-015/016 — …" \
      --topics compiler,javascript,performance,backend
    docmgr doc add --ticket CTK-JS-017 --doc-type design-doc --title "The follow-ups of CTK-JS-015/016: …"
    docmgr doc add --ticket CTK-JS-017 --doc-type log --title "Diary"

Read: AGENTS.md; apps/js/README.md; CTK-JS-015 design-doc/01 (§1–§3, §8–§12) and log/02-build-diary.md (steps 6,
12–15); CTK-JS-016 design-doc/01 (§1, §5–§8); `gh pr view 60` and `gh pr view 61` (#61 still OPEN at the time).

What the two tickets leave, in their words:

- #60's follow-ups: "Q4: cold inline-cache miss paths out of line … that is what keeps allocation at 12 s"; React's
  allocation slope is still 1.48 with caches (1.26 without).
- #61's follow-ups: sched (polymorphic direct calls and inlining), props (allocation sinking), a mid
  division-by-constant pass, x86-64 `setcc` chains, and "`Number.prototype.toFixed` is missing from the runtime".

`npm install` at the worktree's root was needed before anything ran (the first `npm run js` exited 1 with no output:
the new worktree had no node_modules).

## Step 2 — toFixed's real state

    grep -rn -i tofixed apps/js/runtime apps/js/src apps/js/test apps/js/corpus/*.js

finds `NumberPrototypeToFixed` (`runtime/builtins.rtq:563`), `Float64ToFixed` (`runtime/conversions.rtq:1284`), the
method in the image (`src/builtins.ts:308`), the corpus program `corpus/tofixed.js` in the whole-program list
(`test/whole-helpers.ts:40`), and toFixed strings in `test/conversions.test.ts:228`'s seeded round trips.

    git log --oneline -S'Float64ToFixed' -- apps/js/runtime/conversions.rtq
    3eab16e CTK-JS-016 P1: Number.prototype.toFixed in compiled code; react-ssr joins the real programs
    git merge-base --is-ancestor 3eab16e 1c44267   → not an ancestor

So #61's statement was true of its own branch: 1c44267 (CTK-JS-015's head before it merged main) does not contain
CTK-JS-016's toFixed. On f7dba5a it exists:

    npm run -s js -- run corpus/tofixed.listing --whole --engine wasm --check     → same output as node (5.25 s)
    npm run -s js -- run corpus/tofixed.listing --whole --engine native --check   → same output as node (7.62 s)

The corpus program covers f = 0…20 over 43 values (ties, 1.005, 5e-324, 2^70, 1e21, NaN, ±Infinity, -0, -0.0001), f =
100, the argument conversions (undefined, null, '2', 1.9, -0.5, NaN), the RangeErrors (101, -1, Infinity, and NaN with
200: the range check comes before the receiver's NaN test, as the spec orders it), `length`, and a Number wrapper.

## Step 3 — PR #61 merged; the branch moved to origin/main

The coordinator: "PR #61 is merged: origin/main is now 80a7cd2, which contains f7dba5a. Rebase … onto origin/main".
The branch had no commits of its own yet, and 80a7cd2's tree is f7dba5a's (`git diff --stat f7dba5a origin/main`
printed nothing), so: `git fetch origin && git merge --ff-only origin/main` → "Fast-forward", HEAD 80a7cd2.

## Step 4 — the inline caches' miss paths in React, counted

`scripts/01-miss-path-anatomy.ts` compiles the ladder's React rung whole (compileWhole, which includes the precise root
pass; before mid's optimizer) and counts per function: values, values in cold blocks, block parameters, the parameters
the root pass's SSA repair made (a parameter one of whose incoming arguments is a reload, closed over parameters),
calls, calls of IC miss handlers (LoadICMiss, StoreICMiss, DefineICMiss, the global ones, CopyDoubleBox, JSGetKeyed,
JSSetKeyed, GetProperty), root saves (volatile stores of a value), zero stores (volatile stores of `i64.const 0`) and
reloads (volatile loads). Output: `sources/01-miss-path-anatomy-react.txt`.

    cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/01-miss-path-anatomy.ts react [--no-ics]

| React, mid after compileWhole | values | cold | params | repair params | calls | miss calls | saves | zeros | reloads |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| caches on, all 683 functions | 534 750 | 131 083 | 41 291 | 29 904 | 15 098 | 3 722 | 49 208 | 47 591 | 49 254 |
| caches on, the program's `#direct` functions | 366 686 | 114 391 | 29 077 | 26 580 | 9 534 | 3 582 | 43 967 | 42 215 | 44 013 |
| caches on, pushStartInstance | 69 128 | 23 142 | 5 202 | 4 701 | 1 542 | 610 | 8 409 | 14 191 | 8 409 |
| `--no-ics`, the program's `#direct` functions | 152 321 | 8 114 | 5 890 | 5 258 | 5 983 | 1 398 | 32 664 | 31 065 | 32 682 |
| `--no-ics`, pushStartInstance | 33 987 | 1 584 | 1 165 | 1 058 | 1 094 | 290 | 6 312 | 10 488 | 6 312 |

The cold blocks of the program's functions, by kind (same script, a histogram): root reloads 31 209, root saves 31 167,
root zero stores 27 917, `i64.const` 6 347, `i32.const` 5 186, miss-handler calls 3 582, `br` 2 473, `i64.eq` 2 437,
`jump` 1 596, other calls 1 017. So 90 293 of the 114 391 cold values are the precise collector's root traffic around
the cold calls; the calls themselves, their constants and the exception tests are about 20 000. Also: "reloads used only
by later saves 3538; saves whose value is a reload 13308".

What this says: a miss path's size is not the call, it is the root stack. Each collecting call stores its k live roots,
zeroes the other n − k words of the function's reservation (n = the largest k of the function), reloads the k, and the
SSA repair joins each reloaded root with the original at the site's join (a block parameter per root). A shared stub
per site kind would move the call, not this.

## Step 5 — React's native compile without the zero stores (a scratch patch, reverted)

Baseline, laptop, one run each (compile times compare only with each other):

    cd tools/bench-js && node --conditions=ctk-source --stack-size=4000 bench.ts compile-time --rungs react --ics on --min 1000 \
      --work $SP/ct --label base --out $SP/ct-base.json

Then `scripts/02-no-zero-stores.patch` (an environment switch that skips the per-call zero stores in gcroots' precise
mode; measurement only: the program could read stale root words after a collection), the same command with
`CTK_JS017_NO_ZEROS=1 … --label nozeros`, and `git checkout packages/mid/src/opt/gcroots.ts`. Tables:
`sources/compile-time/ct-base.md`, `ct-nozeros.md`.

| React rung, ICs on (laptop) | base | no zero stores |
|---|---:|---:|
| mid values after compileWhole → after optimizeMid | 534 750 → 487 173 | 479 351 → 433 094 |
| machine values | 463 406 | 416 502 |
| compileMid | 23 236 ms | 18 671 ms |
| … allocate | 15 738 ms | 12 933 ms |
| … select / emit / legalize | 3 813 / 1 249 / 876 ms | 3 218 / 1 058 / 605 ms |
| allocate's slope (functions ≥ 1000 values) | 1.40 | 1.36 |
| asm bytes / .so bytes | 19 253 799 / 3 886 144 | 16 559 317 / 3 206 208 |

## Step 6 — sched and props: what the hot code still calls, and why nothing inlines

Kernels with `const N = 200;` prepended (`$SP/sched.js`, `$SP/props.js`), profiles from training runs
(`npm run -s js -- profile $SP/sched.js -o $SP/sched.prof.json`, the same for props). `scripts/03-hot-calls.ts` compiles
whole with the profile, runs mid's optimizer, and lists per function its values, cold values and the calls left in hot
blocks (`sources/03-hot-calls-sched-props.txt`).

- sched's profile: `t.run(this)` saw "Worker.run x67, Handler.run x67, Sink.run x66" (`profile show`); narrow.ts's
  `callTarget` returns null for more than one target, so the call is `call_js` → `CallFunction`. `Scheduler.schedule#direct`
  (1 606 values) still calls `CallFunction`×2 and `Task.ready#direct` in hot blocks; `Worker.run#direct` (3 042) calls
  `Task.take#direct`, `Scheduler.send#direct`, `CallFunction`.
- props, profiled: `run#direct` hot calls `make#direct`×1, `step#direct`×4, `sumX#direct`×4, `CallFunction`×3,
  `Construct`×3. step#direct is 2 417 values (579 cold), sumX#direct 760 (88 cold), make#direct 532 (55 cold): mid's
  inliner takes a HOT_CALL callee of at most 4 × 40 = 160 hot values (`packages/mid/src/opt/inline.ts:202`,
  `pipeline.ts:44`).
- Why so large: `--hist 'step#direct'`: 390 `i32.const`, 185 `i64.load`, 158 `br`, 149 `i32.and`, … for four loads and
  two stores. `npm run js -- mid $SP/sched.js Task.take --whole -O --profile …` (`$SP/take.mid`): the load `this.queue`
  has three inline entries (three receiver maps), each a map compare, the handler loaded and decoded at run time
  (properties bit, holder/constant bits, offset), an own-field path and a holder path, the Double bit test and a cold
  `copy_box` call (every integer field is Double since CTK-JS-015). About 90 values per entry.
- `new Point(…)` allocates inline and calls Point's code through `CallFunction` (`lowerConstruct`, `src/ics.ts:568`).

## Step 7 — branches on combined conditions, and divisions by constants

`scripts/04-branch-and-division-counts.ts` (after mid's optimizer: what the backends take) on nbody with its profile
(`sources/04-nbody-profile.txt`): 5 454 branches on a single compare (fused by x86-64's and AArch64's selectors), 344
on `i32.and` of two compares, 283 on `i32.or` of two compares, 42 on or-chains, 306 on a `select`, 21 on a compare
with other uses or in another block (x86-64 redoes those, `REDO` in `x64/select.ts:315`; AArch64 does not,
`a64/select.ts:253`). Neither selector splits `and`/`or` (read: `x64/select.ts:324-341`, `a64/select.ts:249-267`).
Divisions by a constant that is not a power of two, all in hot blocks of the runtime: `i32.div_s` by 10 ×65,
`i32.rem_s` by 10 ×62, `i64.div_u` by 10 ×4, and single ones by 3, 5, 60, 100, 153, 365, 1000, 1460, 36524, 146096,
60000, 3600000 (date.rtq's calendar arithmetic). mid strength-reduces powers of two only
(`packages/mid/src/opt/simplify.ts:433-450`); mid has `i64.mul` and no high multiply (`opcodes.ts:130`); rtq has
`UMulHigh64` from four 32 × 32 products and `Div10` on it (`runtime/conversions.rtq:32-51`).

## Step 8 — the design, and what was tricky

Written: `design-doc/01-…md` (§1 summary, §2–§7 the items, §8 tracks, §9 questions, §10 breaks).

What was tricky, in the order it came up:

- **"Out of line" did not survive the evidence.** CTK-JS-016's Q4 imagined one shared stub per site kind. The counts
  (step 4) put the cost in the precise root pass: the caller must save its own roots because its registers hold them,
  so no stub can take that over. The cheapest real cut is the per-call zero stores. Making that safe needed an
  invariant for the root stack's unused words; the one that costs nothing on hot paths is "zero or valid", kept by the
  collector filling above the top after each collection. Two other forms were rejected after reading the code: zeroing
  at the entry (hot-path stores in small methods) and lowering the top before each call (the front end reserves argument
  areas at the top before the call, `src/rtq/lib.ts:614`).
- **Inlining is blocked by IC size, not by the callees' JavaScript.** Mid's inliner measures lowered values; a
  monomorphic three-line method is 279–711 hot values, because each inline entry decodes its handler at run time
  (step 6). So inlining decisions move to tjs, where V8's bytecode limits apply.
- **Allocation sinking cannot be done in mid** with run-time IC entries: neither the map nor the field offset of an
  access is a compile-time fact. In tjs, after inlining, accesses still have keys. Copying the callee's whole tjs
  function (its generic region included) keeps CTK-JS-014's resume model: a guard in the inlined body resumes in the
  inlined generic copy, so no frame state crosses functions.
- **toFixed** is done; PR #61's follow-up came from a branch that predated CTK-JS-016 (step 2).

No gate request, no timing run. The scratch patch of step 5 was reverted (`git status` shows only the ticket).
