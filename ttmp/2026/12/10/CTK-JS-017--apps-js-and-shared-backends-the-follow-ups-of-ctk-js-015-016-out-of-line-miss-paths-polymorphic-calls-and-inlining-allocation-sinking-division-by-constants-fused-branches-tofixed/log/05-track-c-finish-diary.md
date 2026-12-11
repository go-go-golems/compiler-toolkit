---
Title: Track C finish diary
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
Summary: "The end of CTK-JS-017 Track C after the build agent: the final narrowed checkpoint, the final kernel timing on uu, the pull request, GitHub Actions and the vault report."
LastUpdated: 2026-12-11T12:23:46.027483895-05:00
WhatFor: ""
WhenToUse: ""
---

# Track C finish diary

The finishing agent's diary for CTK-JS-017 Track C, after the build agent's `log/04-track-c-diary.md` (steps 0–14).
Worktree `compiler-toolkit-wt/js-017c`, branch `ctk-js-017/track-c`, pushed head 03c19a9. Entries oldest first.

## Step 0 — the request (the coordinator's brief, verbatim in its first lines)

"Finish CTK-JS-017 **Track C** in compiler-toolkit up to an open PR. The code is done and pushed. The build agent ran
out of room before the final verdict, so your job is only the end of it: verdict, timing table, PR, CI and vault
report. Don't change compiler code unless the checkpoint shows a new failure; if it does, fix it in a focused way and
say so."

Steps: (1) `npm run gate -- wait r3785`, the narrowed x64 checkpoint (test/apps/js, test/tools/bench-js,
typecheck/apps/js, typecheck/tools/bench-js, ladder/js, bench-js, stress/js-gc, bench-js-programs); bench-js-programs
out of memory is known on main (r3628; on the base tree r3713) and fixed by another agent; any other failure is new.
(2) `npm run gate -- wait r3794`, the final kernel timing on uu; fetch `ctk-js-017c-uu-final3-k.*`, compare with
`ctk-js-017c-uu-before-k`. (3) unlink, commit, push. (4) the PR against main. (5) GitHub Actions. (6) the vault
report. (7) report back. Don't merge.

## Step 1 — state on arrival

- `git status --short`: clean (nothing the build agent left uncommitted). HEAD 03c19a9, merge base with origin/main
  80a7cd2. `.gate.d/95-x64-only.local.ts` links the ticket's `gate-track-c/95-x64-only.ts`.
- `npm run gate -- explain r3785`: all eight suites "queued 2.2 min, rank 2: waiting for … cores on uu", "expected to
  end in about 1 h 15 min (measured times)".
- `npm run gate -- explain r3794`: "bench/timed @x64, 1 items: running on uu for 48 s, about 10.6 min left". Its
  submission (scratchpad `uu-final3-k.log`): "timing timing/ctk-js-017c-uu-final3-k for js-017c on tree
  0fefda23f5adc1a8 (HEAD 03c19a9)", "submitted r3794".
- This diary: `docmgr doc add --ticket CTK-JS-017 --doc-type log --title "Track C finish diary"` made
  `log/05-track-c-finish-diary.md`.

## Step 2 — the final kernel timing on uu (r3794)

`npm run gate -- wait r3794`:

```text
PASS  timing timing/ctk-js-017c-uu-final3-k (r3794) on tree 0fefda23f5adc1a8 after 21:55: 1 items, 1 run, 0 shared, 0 already proven
pass  bench/timed @x64                     uu        1 of 1 items
timed job j3795: at its start 10 cores of other work (j3753 test/apps/js; j3769 bench-js; j3754 test/apps/workbench; j3767 bench), load 12.29 12.53 11.98
timed job j3795: at its end 10 cores of other work (j3753 test/apps/js; j3792 stress/js-gc; j3786 test/apps/js), load 14.65 13.28 12.84
```

The report's header: "commit 03c19a9; 5 round(s)", "tools/uu/timed.sh, CPU 15; clock 3786–3792 MHz over the rounds;
other reserved CPUs at most 3.5 % busy", "every cell's result equals its expected one".

Fetched with `rsync -a 'manuel@uu.local:ctk-uu/results/ctk-js-017c-uu-final3-k.*' sources/track-c/timing/uu/` (.csv,
.js.csv, .json, .md, .state.txt). The scratchpad's `cmp.py` was still there; it became the numbered script
`scripts/11-track-c-uu-compare.py` (one baseline and one run, the three builds the PR reports, `~` for noisy cells, the
ratio to node): `python3 -I scripts/11-track-c-uu-compare.py sources/track-c/timing/uu uu before-k final3-k`. Wall time
of a process, median ms, before (r3622, base 3b0b671) → after (r3794, 03c19a9):

| kernel | ours ms before → after (×) | ours-pgo ms before → after (×) | ours-pgo-wasm ms before → after (×) | ours ÷ node | ours-pgo ÷ node | ours-pgo-wasm ÷ node |
|---|---:|---:|---:|---:|---:|---:|
| arrays | 2203 → 2208~ (1.00) | 880 → 913 (1.04) | 818 → 829 (1.01) | 6.12 → 5.96 | 2.44 → 2.46 | 2.27 → 2.24 |
| closures | 251 → 250 (0.99) | 179 → 130 (0.73) | 282 → 265 (0.94) | 3.52 → 3.25 | 2.52 → 1.70 | 3.96 → 3.46 |
| collatz | 576 → 577~ (1.00) | 223 → 216~ (0.97) | 488 → 264~ (0.54) | 2.10 → 2.05 | 0.81 → 0.76 | 1.78 → 0.93 |
| fib | 174 → 177 (1.01) | 178 → 178 (1.00) | 321 → 329 (1.02) | 0.48 → 0.48 | 0.48 → 0.48 | 0.87 → 0.88 |
| gcd | 539 → 542 (1.01) | 341 → 342 (1.00) | 424 → 449 (1.06) | 0.94 → 0.94 | 0.59 → 0.59 | 0.74 → 0.78 |
| loop | 176 → 176 (1.00) | 175 → 175 (1.00) | 281 → 291~ (1.03) | 0.37 → 0.36 | 0.36 → 0.36 | 0.59 → 0.60 |
| mandel | 18 → 18 (1.03) | 17~ → 17~ (1.01) | 61 → 65~ (1.07) | 0.37 → 0.36 | 0.36 → 0.35 | 1.28 → 1.30 |
| nbody | 9759 → 9712 (1.00) | 3704 → 2794 (0.75) | 2104 → 2083 (0.99) | 29.78 → 28.28 | 11.30 → 8.14 | 6.42 → 6.07 |
| numstr | 1242 → 1397 (1.12) | 1062 → 1088 (1.02) | 1145 → 1161 (1.01) | 1.54 → 1.70 | 1.32 → 1.32 | 1.42 → 1.41 |
| primes | 1062 → 1063 (1.00) | 1031 → 1028 (1.00) | 1083 → 1084 (1.00) | 1.03 → 1.02 | 1.00 → 0.99 | 1.05 → 1.04 |
| props | 7470 → 7519 (1.01) | 7671 → 5732 (0.75) | 7256 → 7036~ (0.97) | 23.93 → 23.54 | 24.57 → 17.94 | 23.24 → 22.03 |
| sched | 6822 → 6646 (0.97) | 4827 → 4292 (0.89) | 4315 → 4005 (0.93) | 23.39 → 22.54 | 16.55 → 14.55 | 14.79 → 13.58 |
| series | 23 → 24 (1.05) | 22 → 23 (1.01) | 59 → 65 (1.09) | 0.43 → 0.40 | 0.42 → 0.38 | 1.12 → 1.09 |
| strbuild | 578 → 594 (1.03) | 447 → 494 (1.11) | 592 → 600 (1.01) | 4.87 → 4.65 | 3.76 → 3.87 | 4.99 → 4.69 |
| strsearch | 522 → 524 (1.00) | 601 → 612 (1.02) | 379 → 383 (1.01) | 1.71 → 1.67 | 1.97 → 1.95 | 1.24 → 1.22 |
| trycatch | 43 → 45~ (1.03) | 43 → 43~ (1.02) | 93 → 99~ (1.07) | 0.02 → 0.03 | 0.02 → 0.02 | 0.05 → 0.06 |
| geometric mean, after ÷ before | 1.016 (16) | 0.950 (16) | 0.975 (16) | | | |

- The native profiled build: props 0.75, nbody 0.75, closures 0.73, **sched 0.89**. sched moved this time: the earlier
  runs (94263fe, r3659: 1.01; 5bf8f5d, r3729: 1.02) predate 03c19a9's inline ConvertReceiver, which removed 14 runtime
  calls from the inlined schedule loop (diary 04, step 14). Geometric mean over 16 kernels 0.950.
- The profiled Wasm build no longer loses (geometric mean 0.975; 1.202 on 94263fe before the Wasm-only caller rule,
  1.068 on 5bf8f5d with the rule everywhere): nbody 2104 → 2083, sched 0.93, collatz 0.54.
- Two cells rose: numstr's unprofiled build 1242 → 1397 (1.12) and strbuild's profiled build 447 → 494 (1.11).
  numstr's unprofiled build has no profile, so nothing of D3–D7 runs in it, and it has no sloppy method with `this`
  (`digits` and `run`; String, parseInt, Number and charCodeAt are built-ins): ConvertReceiver's lowering does not reach
  it; it read 1245 (1.00) in r3729 (5bf8f5d). strbuild's profiled native build inlines again on this tree (r3729 had the
  caller rule everywhere, which refused inlining into `run`), but it read 437 (0.98) on 94263fe (r3659) with every
  inlining. uu had 10 cores of other work around the timed CPU during this run. Recorded as findings, not explained.

## Step 3 — sizes of the real programs on the final tree (laptop)

The size table the brief quotes (splay 1.93×, deltablue 1.74×, crypto 1.44×, richards 1.21×, react-ssr 1.06×) is diary
04's second table: ace79d3, the caller rule on every engine. On 03c19a9 the rule is Wasm-only (07547e6), so the native
profiled build inlines as on 94263fe. Measured again on the final tree, one program per process, the build agent's
command:

```text
for w in richards splay deltablue crypto react-ssr; do /usr/bin/time -f "$w maxrss %M KB, %e s" node --max-old-space-size=12000 \
  --conditions=ctk-source --stack-size=4000 tools/bench-js/bench.ts check --workloads $w --builds ours-pgo --work $SP/fin/sz-final …; done
```

Every program: "check: 2 of 2 cells print node's output". Peak RSS / wall: richards 2.08 GB 31.9 s, splay 3.10 GB
63.4 s, deltablue 3.47 GB 47.9 s, crypto 5.75 GB 132.9 s, react-ssr 3.80 GB 60.3 s. The `.pgo.native.compile.json`
files (bytes, and the sum of the stages' ms), against diary 04's base and its 94263fe and ace79d3 runs:

| program | .so base | 03c19a9 | × | 94263fe | ace79d3 (rule everywhere) | compile ms base | 03c19a9 | 94263fe | ace79d3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| richards | 1,110,056 | 1,429,544 | 1.29 | 1,421,352 | 1,343,528 | 8,522 | 15,969 | 11,526 | 11,114 |
| splay | 875,656 | 2,067,592 | 2.36 | 2,063,496 | 1,686,664 | 7,139 | 29,021 | 23,673 | 26,041 |
| deltablue | 1,388,696 | 2,551,960 | 1.84 | 2,539,672 | 2,420,888 | 10,937 | 29,081 | 22,832 | 33,412 |
| crypto | 3,399,240 | 5,226,056 | 1.54 | 5,217,864 | 4,890,184 | 24,422 | 51,486 | 43,717 | 43,737 |
| react-ssr | 3,297,568 | 3,510,560 | 1.06 | 3,510,560 | 3,498,272 | 28,496 | 45,104 | 30,950 | 32,490 |

The binaries match 94263fe within 0.6 % (react-ssr to the byte). The compile times of this run are not comparable:
react-ssr's binary is the same as on 94263fe, yet its compile took 45.1 s against 31.0 s; `bench.ts check` now also
compiles the profiled Wasm build (07547e6) and the laptop was not idle. The PR reports the binaries of 03c19a9 and the
compile-time ratios of 94263fe (the same native inlining): splay 3.32×, deltablue 2.09×, crypto 1.79×, richards 1.35×,
react-ssr 1.09×; and the ace79d3 figures the brief quotes, labelled as such.

## Step 4 — checkpoint r3785: one new failure, in profile.test.ts

`npm run gate -- wait r3785`:

```text
FAIL  checkpoint ctk-js-017/track-c (r3785) on tree 0fefda23f5adc1a8 after 54:22: 455 items, 455 run, 0 shared, 0 already proven
FAIL  test/apps/js @x64                    uu        checks-on 540 (1 failed) (14 skipped), checks-off 647 (1 failed)
      … checks-off/test/profile.test.ts: fail: speculateWhole finds each function's entry by key; a stale entry goes unused, and its function compiles as without a profile: Expected values to be strictly equal:
pass  test/tools/bench-js @x64             uu        checks-off 6
pass  typecheck/apps/js @x64               uu        ok 1
pass  typecheck/tools/bench-js @x64        uu        ok 1
pass  ladder/js @x64                       uu        interp 7, mid 7, wasm 7, native 7
pass  bench-js @x64                        uu        node 17, node-sparkplug 17, node-jitless 17, ours 17, ours-wasm 17, ign 17, ours-pgo 17, ours-pgo-wasm 17
pass  stress/js-gc @x64                    uu        checks-off 126
FAIL  bench-js-programs @x64               uu        did not report (88 items): killed by SIGABRT: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
ledger: 455 required items: 365 passed, 0 known failures (suites that allow them), 2 fail, 88 error; 0 recommended or diagnostic
```

bench-js-programs is the known failure of main (r3628; base tree r3713). profile.test.ts is new.

Locally (`node --conditions=ctk-source --test --test-name-pattern="stale entry goes unused" test/profile.test.ts`):

```text
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    'fn square(%closure, %receiver, %a0) {\n' +
      '  entry:\n' +
  -   '    %3 = runtime_call FunctionContext %closure\n' +
      '    jump b0()\n' +
  …
      at TestContext.<anonymous> (…/apps/js/test/profile.test.ts:232:10)
```

The test gives `square` a stale profile entry and expects its tjs to equal the unprofiled compile's. With a profile,
`speculateWhole` now runs `inlineHotCalls` and `virtualizeAll` on every function, and both end with inline.ts's
`simplify`, which drops unused pure values and unused `FunctionContext`/`ConvertReceiver` calls (`UNUSED_CALLS`). So
the profiled compile of `square` lacks the dead `runtime_call FunctionContext` that the unprofiled one keeps: the same
code less one dead call, no speculation in it. Bisected in a scratch worktree (node_modules linked from js-017c): the
test passes at 3b0b671, 5354d58, 65f1bfa and fails from be5b6e1 (C3–C5) on, including 94263fe, 5bf8f5d, 07547e6. No
earlier verdict reported it: r3715 never ran test/apps/js (superseded by r3774 with 170 items not run), and r3650's
list of failures (on 94263fe) does not include it; not resolved why.

Fix, test only (the compiler's behaviour is the intended one): the test compares with the unprofiled `square` after
`simplify` (imported from `src/inline.ts`), with a comment saying why. The test's claim, that a stale entry goes unused
and the function gets no speculation, is unchanged.

- `--test-name-pattern="stale entry goes unused"`: pass, checks off and with `TK_CHECKS=1`.
- `node --conditions=ctk-source --test test/profile.test.ts`: "pass 14, fail 0".
- `npx tsc --noEmit -p .` in apps/js: exit 0.

## Step 5 — re-run narrowed to test/apps/js; push; the pull request

- Committed 14d79a7 (the test fix, this diary, script 11, the final3-k records).
- `npm run gate -- checkpoint --base origin/main --suites test/apps/js --detach`: "submitted r3821: checkpoint
  ctk-js-017/track-c: 170 items, expected about 35 min", tree 2bb9af04b3a2e096 (HEAD 14d79a7). The planner noted
  "--suites leaves out test/tools/bench-js: the tests of what you changed"; it passed in r3785 and the change since is
  one test file of apps/js.
- `git push origin HEAD:ctk-js-017/track-c`: "03c19a9..14d79a7".
- GitHub Actions' `test` job took 53 min on PR #62, so the PR was opened while r3821 ran, its gate line marked
  pending: `gh pr create --base main --head ctk-js-017/track-c --title "CTK-JS-017 Track C: polymorphic direct calls,
  inlining in tjs, direct construct, virtual objects" --body-file …` → https://github.com/go-go-golems/compiler-toolkit/pull/66.
- The PR's size table: binaries of 03c19a9 (step 3), compile-time ratios of 94263fe, and ace79d3's figures in their
  own column.

## Step 6 — r3821 passes; unlink

`npm run gate -- wait r3821`:

```text
PASS  checkpoint ctk-js-017/track-c (r3821) on tree 2bb9af04b3a2e096 after 22:16: 170 items, 170 run, 0 shared, 0 already proven
pass  test/apps/js @x64                    uu        checks-on 541 (14 skipped), checks-off 648
```

The final verdict is r3785 (03c19a9) for every reached suite but test/apps/js, and r3821 (14d79a7) for test/apps/js;
between the two trees only `apps/js/test/profile.test.ts` and `ttmp/` changed. bench-js-programs fails as on main.

`npm run gate -- unlink`: "removed .gate.d/95-x64-only.local.ts". The PR body's gate line updated (`gh api -X PATCH
repos/go-go-golems/compiler-toolkit/pulls/66 -F body=@…`).
