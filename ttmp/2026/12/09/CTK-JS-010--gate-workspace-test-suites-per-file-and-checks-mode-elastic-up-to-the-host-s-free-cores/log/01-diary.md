---
Title: Diary
Ticket: CTK-JS-010
Status: active
Topics:
    - compiler
    - gate
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T15:30:13.08189652-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-09 — the request

Verbatim, from the coordinator's brief:

> You are building ticket **CTK-JS-010** in the compiler-toolkit monorepo: the gate's workspace test suites become
> elastic while running, per test file and checks mode, growing up to the host's free cores.
> […] The problem, measured: `test/<ws>` […] is one job with one item. […] On 2026-12-09 j2957 (apps/js, PR #50's
> checkpoint r2956) got 4 of uu's 16 cores and kept 4 for about 19 minutes while uu was idle. The user wants it
> parallelized, and: "can we elastically go beyond 8? might as well use the max if they are free".
> Design first […] Gates and constraints: tools/gate's own tests in both modes […] `npm run gate -- test --base
> origin/main` while working; at the end `plan checkpoint --base origin/main`, then `checkpoint --base origin/main
> --suites <every suite the plan says it reaches>` on x86-64 and AArch64. […] Record in the diary […] apps/js's,
> apps/c's and apps/wasm's test wall times on idle uu before and after, with the workers granted. […]

(The brief in full is the coordinator's message of 2026-12-09; the ticket's index.md has Why, Scope and Done when.)

Scope additions from the coordinator during the work, approved by the user:

1. bling's cores: "the gate gets bling's 10 Cortex-A725 cores, not 4" […] "Keep `shared: true`. The X925 cores
   10-19 stay out of the gate" […] "Check whether core 7 is an A725 in that numbering. If it is, the timing pin
   conflicts with the gate's new cores: stop and report it to me before changing anything about timing."
2. Then, after I reported the numbering: "Go with the 10 A725 cores, `cores: ['0','1','2','3','4','10','11','12','13',
   '14']`, with `shared: true` kept. […] My "0-9" was wrong numbering, and "10-14 is where the other work runs" was my
   own wording, not a pinning that exists. Core 7 stays the timing pin, outside the gate."
3. From the user about bling: "no need to rerun after the schedule change. we'll see what it does at the next 'real'
   run". No gate run only to measure bling.
4. "settings that only affect scheduling must not change a job's key" (r2965 re-ran apps/js because a commit changed
   only its `timeout` 35 → 40, key `…|79f6101a1d6ebb64` (j2957) → `…|5275a37ffae5e204` (j2966)). Also: "when your
   branch's checkpoint is running, don't commit gate-config changes and resubmit unless the run is actually failing."

## 2026-12-09 — reading the code

- `.gate.d/10-suites-packages.ts`: `test/<ws>` was `npm test`, `report: 'node-test'`, `upTo: 8`, no `batch`,
  `env: { CTK_TEST_JOBS: '{jobs}' }`; `typecheck/<ws>` had tiers `['quick']` only.
- `src/plan.ts` dropped `typecheck/<ws>` where `test/<ws>` was picked ("they type-check first").
- `src/scheduler.ts`: does the scheduler cap a grant at the host's cores? **No.** At a batched job's start it tries
  `w = jobs+1 … upTo` and stops when the charge does not fit; an unmeasured charge is the width `min(w, cap(h))`, so
  it stops growing at the host's capacity and the loop runs on to `upTo`. `resize` grows the same way (the headroom is
  0 for a job as wide as the host). The measured charge is capped at `h.spec.cores`. Nor at the job's batches.
- `src/remote.ts`: a shared host (bling) pins a job to the CPUs it held at its start (`float` false), so a grant that
  grows later piles processes onto those CPUs.
- `src/hostd.ts`: the executor runs the tree's own `agent.ts`/`job.ts` (job-side code), so `job.ts`, `batches.ts`,
  `verdict.ts` (the client's) and `.gate.d/` changes act without a redeploy; `src/scheduler.ts` does not.
- `inputs.ts`: the fingerprint hashes `DEFINITION = cwd, argv, list, env, report, jobs, timeout, engine, prefix`.

bling, checked on the machine (`ssh manuel@bling.local 'lscpu -e; grep -E "^processor|CPU part" /proc/cpuinfo'`):
CPU part 0xd87 (Cortex-A725) on CPUs 0-4 and 10-14, 0xd85 (Cortex-X925) on 5-9 and 15-19; MAXMHZ 2808 vs 3900; L3 0
is CPUs 0-9 and L3 1 is 10-19. So the brief's "0-9 are the A725" was wrong; I stopped and reported before changing
`01-hosts.ts`. No taskset or cpuset in ~/irwb-cuda's scripts. `free -g`: 121 total, 81 available.

Measured start-up of a node --test process (laptop, 3 runs each): an empty test file 0.12-0.13 s, 70 MB; a small
toolkit file 0.17 s. So one test file per runner process (`batch: 1`).

Every workspace's test script parses with the runner; items per workspace (`node ../../tools/gate/node-tests.ts
--list-items`): packages/toolkit 10 (5+5), packages/mid 16, packages/rv32 9 (off), packages/backend 8, apps/c 38
(19+19), apps/query 7 (6 off, 1 on), apps/tensor 4 (on), apps/typed 5, apps/gb 10, apps/wasm 56 (28+28), apps/js 38
(19+19), packages/workbench 12, apps/workbench 6, tools/bench 1, tools/bench-js 1, tools/gate 28.

## 2026-12-09 — "before": the job database

`npm run gate -- db "SELECT … FROM jobs WHERE family IN ('test/apps/js','test/apps/c','test/apps/wasm') AND
end_kind='done' AND exit=0 ORDER BY started_at DESC LIMIT 30"` (run_s = ended − started; used = cpu_ms / run_ms):

| job | suite | arch | host | workers | run s | peak RSS MB | cores used |
|---|---|---|---|---|---|---|---|
| j2955 | test/apps/js (#50's tree, 365/364) | x64 | uu | 8 | 1050 | 7282 | 3.3 |
| j2885 | test/apps/js (321/320) | x64 | uu | 4 | 806 | 4183 | 3.34 |
| j2714 | test/apps/js | x64 | uu | 4 | 1014 | 4152 | 3.27 |
| j2686 | test/apps/js | x64 | uu | 4 | 519 | 2952 | 2.67 |
| j2943 | test/apps/js | arm64 | bling | 4 | 1189 | 4188 | 2.38 |
| j2886 | test/apps/js | arm64 | bling | 4 | 571 | 3272 | 2.67 |
| j2935 | test/apps/c (223/223) | x64 | uu | 4 | 345 | 3611 | 4.95 |
| j2831 | test/apps/c | x64 | uu | 4 | 381 | 3669 | 4.81 |
| j2648 | test/apps/c | x64 | uu | 4 | 232 | 3632 | 4.85 |
| j2940 | test/apps/wasm (276/276) | x64 | uu | 4 | 141 | 1438 | 3.31 |
| j2649 | test/apps/wasm | x64 | uu | 4 | 96 | 1430 | 3.3 |
| j2941 | test/apps/wasm | arm64 | bling | 4 | 99 | 1289 | 2.44 |

These are on different trees and loads; the per-file times in their `inner.jsonl` (uu:~/ctk-uu/gated/jobs/0cfb9f-j…)
are not usable: with node's concurrency a file's `ms` counts from the run's start (j2885: 8 files of checks-on at 479.6
s). The "after" numbers come from this branch's own jobs, where each file is a process of its own.

## 2026-12-09 — design, then the code

Design doc: `design-doc/01-workspace-tests-per-file-and-checks-mode-elastic-up-to-the-host-s-cores.md`.

- `tools/gate/node-tests.ts`: the runner (reads the workspace's `npm test` script; `--list-items`; runs GATED_ITEMS,
  one `node --test` per mode, with `reporter.ts`; exits 0 under the gate when every item has its line).
- `.gate.d/10-suites-packages.ts`: `test/<ws>` → the runner, `report: 'records'`, `list`, `upTo: 16`, `batch: 1`,
  inputs + `TEST_RUNNER` (lib.ts), no npm list; `typecheck/<ws>` in every tier.
- `src/plan.ts`: no more dropping the type-check.
- `src/scheduler.ts`: `most(j, h) = max(cores, min(upTo, ⌈items/batch⌉, cap(h)))` at start and in `resize` — the
  server's code: **needs a redeploy**.
- `batches.ts`/`job.ts`: at most as many batches at once as the job's CPUs (`cpuCount(j.cpus)`).
- `verdict.ts`: a failing key's message names its first failing items (`checks-on/test/b.test.ts: fail: …`).
- `inputs.ts`: the definition hash leaves out `jobs` and `timeout` (scope addition 4); `ctk-inputs/5`.
- `.gate.d/01-hosts.ts`: bling's 10 A725 cores (scope addition 2) — the server uses them **after a redeploy**.
- Docs: user guide §3.2, §4.2, §6.1, §8.7, §9.3; config-api (`report`, `upTo`, the planner); scheduler.md; README.
- Tests: `test/node-tests.test.ts` (new: parser, errors, items, a run of exactly GATED_ITEMS, counts per mode, the
  failing file named in the verdict, a file with no record, this repository's scripts against its suites and the
  shell's globs); `elastic.test.ts` (grants at most the host's cores and the batches; batches at most the CPUs;
  the CTK-041 cases now end at 4 workers on the 4-core test host); `plan.test.ts` (the recorded plans regenerated with
  a scratch script: every change is a `tc:` added beside a `t:`; a new test for the type-check beside the tests);
  `same-plans.test.ts` (differences 10 and 11); `enforce.test.ts` (scheduling fields keep the fingerprint).

First runs of the gate's tests, before fixing them (`node --test --test-reporter=dot test/*.test.ts`): 15 failures,
all expected: elastic's "4 !== 6" (the old grant of 6 on a 4-core host), the recorded plans (type-checks now beside the
tests), same-plans (the test families' definitions). After: `TK_CHECKS=0` and `TK_CHECKS=1 node --test
test/*.test.ts`: 270 tests, 270 pass, 0 fail, each mode.

`sim/config.json` not refrozen: the scenarios simulate their own frozen hosts (`sim/model.ts`, bling 4 cores) and
suites, and pass unchanged.

## 2026-12-09 — r2970 (`test`): every gate test passed, but the job read outside its inputs

Commit d8ea63b. `npm run gate -- test --base origin/main --detach` → r2970 (23 demands, 855 items). Verdict FAIL:

```
FAIL  test/tools/gate @x64                 uu        checks-off 0 (265 failed) (5 skipped)
      test/tools/gate on uu: read outside its inputs: packages/toolkit/test (declare them in the suite's inputs in .gate.d/, …)
      test/tools/gate/checks-off on uu: 0 passed, expected at least 137; 265 failed, 5 skipped: checks-off/test/cache.test.ts: fail: read outside its inputs: packages/toolkit/test; …
```

Every other demand passed (16 type-checks, ladder/js, spec/native and bench on both architectures). The job's log:
every file's tests passed (`#gate batches: 29 runner processes, at most 15 at once`). The read was my new test "each
mode's files are the ones the shell gives npm test", which globbed every workspace's test directory: not tools/gate's
declared inputs. Replaced by the same comparison on a workspace of its own (patterns in several directories). The
verdict already shows the new naming: the failing key lists `checks-off/test/cache.test.ts: fail: …`.

## 2026-12-09 — scope addition 5: the recorded plans regenerated by one command

The coordinator, from the user ("just tell the CTK-JS-010 agent to do 3"): "the planner's recorded plans should be
regenerated by one command, so a merge never hand-edits them." Design: design doc §6b (written before the code).

- `tools/gate/test/plans.ts`: `currentPlans()` (19 cases × 7 events, one line per demand; 131 families with their
  inputs), `diffPlans()`, and `--update`; `npm run -w tools/gate plans:update` writes `test/fixtures/plans.json`
  (17,456 lines).
- `test/plans.test.ts`: compares, prints the demands added/removed per case and event and the command.
- `test/plan.test.ts`: the EXPECTED table gone; the rules kept (pr requires the reached, Csmith once; phase-4c bounds;
  nothing below pr takes everything; slow engines on request).
- Retired `test/same-plans.test.ts`, `test/plan-snapshot.ts`, `test/fixtures/plans-phase7.json` (history in git).
- Checked the diff output by setting `batch: 2` in `.gate.d/10-suites-packages.ts`: `plans.test.ts` failed with "the
  plans differ … in 102 places", `- request 1: test | test/apps/c @x64 required cores 4-16 batch 1 listed …` / `+ … batch
  2 …`; reverted.

`TK_CHECKS=0` and `TK_CHECKS=1 node --test test/*.test.ts` in tools/gate: 270 tests, 270 pass, each mode.

## 2026-12-09 — r2994 (`test`): PASS; tools/gate's tests per file

Commit 401b6c9. `npm run gate -- test --base origin/main` → r2994: `PASS test ctk-js-010/elastic-ws-tests (r2994) on
tree 2e83d4397bd3a480 after 0:58: 855 items, 30 run, 0 shared, 825 already proven`; `test/tools/gate @x64 uu
checks-off 265 (5 skipped)`. Raised tools/gate's expectation 137 → 265 (299de0a).

test/tools/gate, from the job database (`npm run gate -- db "SELECT … FROM jobs WHERE family='test/tools/gate' …"`):

| job | workers (most) | run s | peak RSS MB | cores used | items |
|---|---|---|---|---|---|
| j2718, j2888, j2921, j2948, j2960, j2968 (before) | 2 | 87, 113, 103, 95, 85, 83 | 835-889 | 1.21-1.36 | 1 |
| j2971 (r2970) | 16 | 64 | 3604 | 1.84 | 29 |
| j2995 (r2994) | 16 | 59 | 3685 | 1.89 | 29 |

Its slowest file, remote.test.ts, took 58 s (j2971's log): the job's wall time is now about that file's.

## 2026-12-09 — r2997: the three long suites alone (a narrowed checkpoint, to measure them on idle hosts)

`hosts` before: uu "may use 16 of 16 cores, 0 charged; load 0.59 …; 57.8 of 62.7 GiB free"; bling "4 of 4, 0
charged". `npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/apps/c,test/apps/wasm --detach
--no-supersede` → r2997 (226 items). The full checkpoint after it takes these from evidence (same fingerprints), so
it costs nothing extra. uu's memory sampled every 5 s (`ssh uu 'free -m; /proc/loadavg; pgrep -fc node-tests.ts'`)
into the scratchpad.

## 2026-12-09 — r2997 and r3019 failed: the runner's package.json was not declared

r2997's jobs all finished with exit 0 and every file passing, then every item was failed by enforcement. Its counts per
job (`npm run gate -- db "… WHERE r.request IN ('r2997','r3019') …"`), kept because the measurement stands:

| job | suite | arch | host | workers (most) | run s | peak RSS MB | cores used |
|---|---|---|---|---|---|---|---|
| j2998 | test/apps/c | x64 | uu | 8 | 253 | 6292 | 6.17 |
| j2999 | test/apps/wasm | x64 | uu | 9 | 84 | 3503 | 5.9 |
| j3001 | test/apps/js | x64 | uu | 16 | 528 | 7625 | 4.69 |
| j3002 | test/apps/js | arm64 | bling | 4 | 532 | 4618 | 2.88 |

Counts from their results files (uu:~/ctk-uu/gated/jobs/0cfb9f-j…/results.jsonl): apps/js 321 / 320, apps/c 223 /
223, apps/wasm 276 / 276 — main's. Slowest files: apps/js `checks-on/test/generic.test.ts` 407.0 s, `checks-on/test/
whole.test.ts` 363.4 s; apps/c `checks-on/test/native.test.ts` 153.1 s; apps/wasm `checks-on/test/vectorize.test.ts`
50.3 s. The three ran at once on uu (not alone); uu's memory, sampled every 5 s: at most 14.1 GB used of 62.7 (8.1 GB
before), at most 35 processes naming node-tests.ts (runners and their strace wrappers).

Why they failed: j2999's end.json `"outside":["tools/gate/package.json"]`; the server log `j2999 test/apps/wasm on uu:
read outside its inputs: tools/gate/package.json`. node reads the package.json beside a .ts module for its type; the
suites declared only node-tests.ts and reporter.ts. I found it only when r3019 (the full checkpoint, sent while r2997's
last job waited for bling) re-ran the same keys instead of taking evidence: r2997 had proven nothing. Cancelled both
(`npm run gate -- cancel r3019`, `… cancel r2997`): CANCELLED r2997 after 21:54 (170 fail, 56 not run), r3019 after
0:56.

Fix: `TEST_RUNNER` also declares tools/gate/package.json. Checked enforced on the laptop before sending anything:
`npm run gate -- checkpoint --here --suites test/packages/toolkit,test/apps/typed,test/apps/query --base origin/main`
→ `PASS … (r1) … after 0:22: 22 items`; `test/packages/toolkit checks-off 52, checks-on 52`, `test/apps/query
checks-off 36, checks-on 4`, `test/apps/typed checks-off 35`. plans.json regenerated (the test families' globs).

The ordering commit (ea3062a): the server lists a `batch: 1` suite's items longest first from the job database
(`Recorder.itemTimes`, `longestFirst` in remote.ts) — design doc §4a, written first. Server code: after a redeploy.

## 2026-12-09 — r3054: the three long suites again (8baddd5), enforced cleanly

Before sending, another agent's apps/js job on main's mechanism ran on uu: j3047 test/apps/js x64, 5 workers, 544 s,
peak 4184 MB, 3.33 cores used (a "before" sample, other work beside it). `npm run gate -- checkpoint --base origin/main
--suites test/apps/js,test/apps/c,test/apps/wasm --detach --no-supersede` → r3054. uu was not idle: a timed run held 4
cores (j3053) and another agent's checkpoint (realworld, stress/js-gc, test/apps/c, bench-js) ran beside it, so the
grants stayed near the least most of the time. j3055's end: `{"exit":0,…,"enforced":{"files":532,"traced":true}}` —
nothing outside.

| job | suite | arch | workers (most) | at most at once | run s | peak RSS MB | cores used | slowest file |
|---|---|---|---|---|---|---|---|---|
| j3055 | test/apps/c | x64 | 4 | 4 | 272 | 4597 | 5.03 | checks-on/test/native.test.ts 157.0 s |
| j3056 | test/apps/wasm | x64 | 7 | 5 | 72 | 2096 | 3.89 | checks-on/test/vectorize.test.ts 40.5 s |
| j3058 | test/apps/js | x64 | 15 | 4 | 701 | 4850 | 3.59 | checks-on/test/generic.test.ts 492.9 s |
| j3059 | test/apps/js | arm64 (bling) | 4 | 4 | 529 | 4810 | 2.88 | — |

Counts (results.jsonl): apps/js 321 / 320, apps/c 223 / 223, apps/wasm 276 / 276. uu's memory every 5 s: at most 19.4
GB used of 62.7 (7.0 GB at the start; the other agent's checkpoint included).

r3054: `PASS checkpoint ctk-js-010/elastic-ws-tests (r3054) on tree e847a36613e4ccd1 after 14:23: 226 items, 226 run`;
`test/apps/c @x64 checks-off 223 (1 skipped), checks-on 223 (1 skipped)`; `test/apps/wasm @x64 276 (2 skipped) / 276
(2 skipped)`; `test/apps/wasm @arm64 278 / 278`; `test/apps/js @x64 321 / 320 (1 skipped)`; `test/apps/js @arm64 321
/ 320 (1 skipped)`. j3057 (apps/wasm arm64): 88 s, granted 16 by main's scheduler on bling's 4 cores, and the job-side
bound held: its log says `on CPUs 0,1,2,3; 56 items in batches of at most 1, 16 at once to start` and `batches: 56
runner processes, at most 4 at once`. Before: 99 s (j2941, j2771, j2713) with 4.

## 2026-12-09 — the final narrowed checkpoint: r3076 PASS

`npm run gate -- plan checkpoint --base origin/main --json` → 41 suites; `npm run gate -- checkpoint --base origin/main
--suites <those 41> --detach --no-supersede` → r3076: `PASS checkpoint ctk-js-010/elastic-ws-tests (r3076) on tree
6eb4b5caa028a434 after 9:45: 1425 items, 374 run, 0 shared, 1051 already proven`. Every demand passed on x64 and
arm64, among them: test/packages/toolkit 52 / 52, packages/mid 74 / 74, packages/rv32 43, packages/backend 13 / 13,
apps/c 223 / 223, apps/query 36 / 4, apps/tensor 31 (on), apps/typed 35, apps/gb 13 / 13, apps/wasm 276 / 276 (x64),
278 / 278 (arm64), apps/js 321 / 320 (both), packages/workbench 14 / 14, apps/workbench 16 / 16, tools/bench 4,
tools/bench-js 5, tools/gate 266 (5 skipped); the 16 type-checks; ladder/js, spec/native, bench, bench-js,
realworld doom/lua/sqlite/zstd, stress/js-gc. The tree differs from HEAD only under ttmp/ (this diary).

GitHub Actions: `gh run list --branch ctk-js-010/elastic-ws-tests` lists nothing; test.yml runs on pushes to main and on
pull requests only, and there is no pull request yet (the coordinator opens it).
