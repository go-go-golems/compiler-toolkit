---
Title: 'Diary: per-item records'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T18:21:08.386999972-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: per-item records

CTK-029 phase 3 (design doc §6.2, §7 phase 3): the suite runners take a list of items and report one result per item
(`ctk-records/2`); today's gate reads and sums them. Branch `ctk-029/item-records`, worktree
`compiler-toolkit-wt/gated-b`, from main 6e334e7 plus the ticket's two commits (0e1c6d1, 7045155).

## Step 1: Reading the runners, and the shape of `ctk-records/2`

I read the design doc (§3's job contract, §6.2, §7 phase 3), the prototype's README in `reference/`, the prototype's
own `src/local.ts` and `test/fixtures/worker.mjs` (from `~/Downloads/gated.zip`, unpacked to `/tmp/gated-proto`, to
see exactly what its executor reads), `tools/gate` (records.ts, verdict.ts, agent.ts, reporter.ts, suites.ts,
report.ts, gate.ts), and the six runners that write `ctk-records/1` today: apps/wasm's spec runner, apps/c's corpus
runners (corpus.ts, c-testsuite.ts, gcc-torture.ts), wasi-libc's test runner (libc/test.ts, not in the brief's table
but a `records` suite like the others), the real-world harness (realworld.ts, report.ts, build.ts, run.ts), and
`tools/bench` check. No code changed in this step; the decisions below are what the next steps implement.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket + design doc for the new gated." and "ok, do CTK-029"
(the coordinator's brief for phase 3 quotes both; the brief itself is the coordinator's, not the user's).
**Assistant interpretation:** CTK-029 phase 3: per-item records (`GATED_ITEMS` in, `GATED_RESULTS` out) in every
runner behind the gate, a lister per runner, build-once where straightforward; `npm run gate affected/full` keep their
verdicts and counts by summing the item records.
**Inferred user intent:** let gated (phases 4–6) schedule, share, preempt and keep evidence per item rather than per
suite, without changing what any check accepts.
**Commit (code):** none in this step.

### What I did
- Read the files above; listed each workspace's `npm test` script (all are `npm run check && node --test GLOBS [&&
  TK_CHECKS=1 node --test GLOBS]`).
- Looked for main's counts to compare against at the end: CTK-025's affected gate on 1b27196 (main's tree but for the
  ticket files), `ttmp/2026/12/07/CTK-025--*/various/gate-affected-1b27196.md`, has every apps/c suite, bench and the
  real-world ladder; the spec suites and other workspaces' tests come from other main-ancestral runs.

### Why
- The prototype's executor (`src/local.ts` `read()`) keeps the first line per item whose `outcome` is `pass` or `fail`
  and ignores the rest, so a line may carry more fields than `item` and `outcome` without breaking it.

### What worked
- N/A (reading).

### What didn't work
- N/A.

### What I learned
- Spec counts are assertions, not scripts (v1 18830 passed in ~240 scripts): an item line must be able to carry counts,
  not only an outcome.
- gcc-torture's interpreter run counts a KNOWN_UB test twice: in `interp` (as a pass when it raised UBError) and in
  `interp/known-ub`. Its 57 tests "not for this target" are the `skipped` count.
- The real-world native suite runs two engines (ctk-c's native and the reference build `ref`), keys `<project>/native`
  and `<project>/ref`; an engine run whose check compares with the reference needs the reference's run even if only the
  engine's item was asked for.
- Both the corpora and the real-world harness already build once per invocation for every engine of that invocation
  (corpus.ts `compileAll` then `runEngine` per engine; realworld.ts builds each program once, then queues every
  engine's runs). The gate splits engines into separate suites, which is where the corpus compiles three times.
- xz's 19 compiles of liblzma are 19 programs (roundtrip, xzbench, xzfiles, 13 + 3 tuktest programs), each compiled
  whole-program by `compileProgram` (front ends, link, lower, whole-program optimization, then the backend): not a
  harness ordering problem.

### What was tricky to build
- Where GATED_* are read. A package test that calls a runner's library (apps/c/test/realworld.test.ts calls
  `campaign()`) inside a gated job would inherit the job's GATED_RESULTS; so the variables are read only in the runners'
  command-line mains, and libraries take `items` and `onItem` options.

### What warrants a second pair of eyes
- The line format (below), which the planner branch and phase 4 both depend on.

### What should be done in the future
- N/A yet.

### Code review instructions
- N/A (no code).

### Technical details
**`ctk-records/2`, one JSON line per finished item, appended to `$GATED_RESULTS`:**

```json
{"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,"failed":0,"skipped":0}
{"schema":"ctk-records/2","item":"native/00040","key":"native","outcome":"timeout","ms":20004,"error":"timeout"}
```

- `item`: the runner's name for it, as its lister prints it; unique within one invocation.
- `key`: the record key the item counts toward (the suite's expectation keys: `v1`, `native`, `zlib/ref`, `ours`,
  `checks-on`). The gate sums lines per key into today's records, so `judge` and every expectation are unchanged.
- `outcome`: `pass`, `fail`, `timeout`, `error`, `not-run`, and `skip` (an item that does not apply here: a torture
  test not for wasm32; counted as skipped, never as a pass). The brief's five plus `skip`, which today's skipped counts
  need.
- `passed`/`failed`/`skipped`: optional; absent, the outcome gives them (pass → 1 passed; fail, timeout, error → 1
  failed; skip → 1 skipped; not-run → nothing). Present for spec scripts (their assertions).
- `error`: on failure, the first lines (at most 10, at most 2,000 characters).

## Step 2: The contract in every runner, the gate summing the lines

I implemented `ctk-records/2` end to end: a shared contract module for the runners, the six runners, the node:test
reporter, and the gate's agent and records. The gate no longer passes `--json`/`--records` to any runner; it sets
`GATED_RESULTS` to the job's records file and sums the lines per key, so `judge` and every expectation are untouched.
Each runner got `--list-items`, declared as the suite's `list` in suites.ts, and `tools/gate/items.ts` runs it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** implement the contract, the listers, the gate's summing.
**Inferred user intent:** see Step 1.
**Commit (code):** 772f65e — "CTK-029 phase 3: per-item records (ctk-records/2) in every runner behind the gate"

### What I did
- `apps/wasm/src/items.ts` (exported as `@go-go-golems/ctk-wasm/items`): `Items.fromEnv()`, `wants`, `record` (first
  line per item wins), `unknown` (an `error` line per asked-for item the runner lacks), `printItems`, `firstLines`.
- Runners: `apps/wasm/src/spec/main.ts`; `apps/c/corpus/{corpus,c-testsuite,gcc-torture}.ts` (runEngine's `onResult`
  streams each run); `apps/c/libc/test.ts`; `apps/c/realworld/realworld.ts` (`campaignItems`, `CampaignOptions.items`,
  runs judged as soon as they and their reference's run have ended); `tools/bench/bench.ts` (`checkItems`, cells
  judged per kernel at its last round). Removed: every `--json`/`--records` records writer, `report.ts`'s `records()`,
  bench's `checkRecords()`, `verdict.ts`'s `mergeRecords()` (summing is records.ts's now).
- `tools/gate/reporter.ts`: one line per test file and checks mode, on node's per-file `test:summary`; files without
  one (a file that did not load) from their events at the end.
- `tools/gate`: `records.ts` (`parseItems`, `sumItems`, `itemCounts`), `agent.ts` (GATED_RESULTS set, inherited
  GATED_* removed, `records/<suite>.jsonl`), `types.ts` (`Suite.list`), `suites.ts` (listers; tools/gate's count 31 →
  32), `items.ts`, tests (`test/items.test.ts` new; verdict, faults, e2e and the fake runner moved to item lines);
  README "Items, records and verdicts"; `apps/c/docs/testing.md` one paragraph.
- Extended `apps/c/test/realworld.test.ts`'s campaign test (no new test, so apps/c's count is unchanged): the tiny
  project's items, two asked for plus an unknown one.

### Why
- One helper in apps/wasm rather than one in tools/gate: apps/c and tools/bench already depend on ctk-wasm, so no new
  workspace edge; a dependency of apps on tools/gate would have made every gate change reach every app's suites.
- `key` on each line (rather than deriving it from the item's name) because real-world keys have two segments
  (`zlib/ref`) and torture's known-UB key three.
- The node:test probe before writing the reporter (below) showed per-file summaries exist and sum to the run's.

### What worked
- Small item lists through each runner on the laptop (commands as run):
  - `GATED_ITEMS=/tmp/gb-items GATED_RESULTS=/tmp/gb-res node --conditions=ctk-source --stack-size=4000 src/spec/main.ts`
    with `v1/address`, `v2/i32`, `v1/nonesuch` → three lines: `v1/address` pass (242 passed, 1 skipped), `v2/i32` pass
    (458, 2 skipped), `v1/nonesuch` error. `--list-items` → 221 lines.
  - c-testsuite with `native/00001`, `native/00219`, `native/00040`, `native/zzz` → pass, fail (compile error, the
    `_Generic` refusal), pass, error. `--list-items` → 220.
  - gcc-torture `--list-items` → 1,644 (native); `--engines interp --list-items` includes `interp/known-ub/20030316-1`;
    three items run → three passes.
  - libc/test.ts `--list-items` → 120; two items → two passes (12 s).
  - realworld `all zlib --engines native --list-items` → 14 items (7 runs × native and ref); with
    `zlib/native/minigzip/file` and `zlib/ref/example/run` asked for → "running 3 runs" (the reference's minigzip/file
    run too, since the native run is compared with it) and two lines, both pass.
  - `bench.ts check --list-items` → 169 (13 × 13); `ours/fib`, `ctkc-rt/sieve` → "check: 4 of 4 cells" (clang's two
    for the checksums), two lines.
- Tests: `tools/gate` `npm test` → 33 pass, 0 fail (git checkout); `tools/bench` `npm test` → 4 pass; apps/c
  `node --test --test-name-pattern="campaign on the tiny" test/realworld.test.ts` → pass; `tsc` clean in apps/wasm,
  apps/c, tools/bench, tools/gate.

### What didn't work
- `N="node --conditions=ctk-source --stack-size=4000"; $N src/spec/main.ts …` → `(eval):1: command not found: node
  --conditions=ctk-source --stack-size=4000` (zsh does not split a variable into words); spelled out instead.
- My first edit script for gcc-torture.ts failed on an anchor I had misquoted (`AssertionError: const plans = new
  Map<string, Plan>(); …`): the console line reads `${progs.length} for this target`; nothing was written, I re-ran it
  with the right anchor.

### What I learned
- node 24's test runner emits a `test:summary` per file (with `file`) as each file ends, then the run's (without);
  a file that fails to load gets a `test:fail` named after the file and no summary of its own. Probe:
  `node --test --test-reporter=./rep.mjs a.test.mjs b.test.mjs` in /tmp/gb-rep.
- No real-world program on main has a native-module error (`nativeError`): every project's native runs are accounted
  for in CTK-025's record (lua 8 = its 6 runs on every engine + 2 native-only), so emitting an `error` line for that
  case changes no count today.

### What was tricky to build
- The real-world harness judges an engine's run against its reference's run (`check.reference`). Streaming lines
  means judging a run only once both have ended: `judgeReady()` after every task, a run waiting while its reference's
  task exists and hasn't ended. And a job asking only for an engine's run still runs the reference (`needsRef`), but
  writes no line for it.
- Counting exactly as before: a failed ctk-c build fails every run of the program on each engine (report.ts's tally
  counts it once per run); torture's listed tests count in two keys; its tests not for the target are `skip` lines on
  every engine (57 each). Two differences remain, both only when something already fails: a fetch error was one
  failure per key and is now one per run; a failed ctk-c build counted runs restricted to other engines, now only the
  engine's own runs.

### What warrants a second pair of eyes
- `parseItems` drops a last line without its newline (a write cut short by a stop) and throws on a duplicate item.
- Only command lines read GATED_*: the agent deletes inherited ones before setting its own, and `listItems` deletes
  them from the lister's environment.

### What should be done in the future
- Phase 4: build-once across the per-engine corpus suites (`after` and a shared build directory); see the design doc
  §6.2 "As built".
- xz: compiling liblzma once needs separate compilation and linking of mid in ctk-c, or a per-function backend cache.

### Code review instructions
- Start at `tools/gate/README.md` "Items, records and verdicts", then `apps/wasm/src/items.ts`, `tools/gate/records.ts`,
  `tools/gate/agent.ts` (`runOne`), then one runner (`apps/c/corpus/c-testsuite.ts`), then `realworld.ts`'s campaign.
- `cd tools/gate && npm test`; `cd tools/bench && npm test`; the item commands above.

### Technical details
- The lister interface for the planner branch: `Suite.list?: string[]` (argv, placeholders `{thirdParty}`, `{jobs}`,
  run in `cwd`), and `listItems(suite, { tree?, thirdParty?, env? }): Promise<string[] | null>` in
  `tools/gate/items.ts` (null: no lister, the suite is one item).

## Step 3: One representative suite per changed runner, on uu and bling

The coordinator changed the plan mid-work: one PR for all of CTK-029, whose full gate the coordinator runs on the final
branch; so no `gate affected` here, but once, on this branch's final code tree, one representative suite per runner I
changed (the coordinator's message, relayed: "run one representative suite per runner you changed: `npm run gate --
full --suites <list>`"). Every count equals main's.

### Prompt Context
**User prompt (verbatim):** see Step 1; the user's later words as the coordinator relayed them: "we just need one PR
for all of CTK-029 once it's all done".
**Assistant interpretation:** a narrow gate of the changed runners on the final tree, counts compared with main's.
**Inferred user intent:** no duplicate full gates; the coordinator's one full gate on the combined branch decides.

### Evidence and commits
- `npm run -s gate -- full --suites spec/native,corpus/c-testsuite/native,corpus/torture/native,libc-test/native,realworld/coremark/native,bench,test/tools/gate --dry-run`
  → uu 7 suites, bling 2 (spec/native, bench).
- The run, on 772f65e (uncommitted: ticket files only):
  `gate full: PASS: 9 jobs on uu, bling, 36 records, 145519 passed, 3142 skipped; 2 min 19 s; tree b4092aa2dcb5 (HEAD 772f65e + changes)`,
  run `gated-b-20261207-233336-8d59`.
- Counts against main (CTK-025's affected record on 1b27196, `ttmp/2026/12/07/CTK-025--*/various/gate-affected-1b27196.md`,
  and for spec the instrument worktree's run `instrument-20261207-190952-3ab4`, c0be906, on main's history):

  | suite (host) | this branch | main |
  |---|---|---|
  | spec/native (uu, bling) | v1 18830 (430 skipped), v2 52811 (1112 skipped) | the same, on both |
  | corpus/c-testsuite/native | native 219 (1 known failure) | 219 (1) |
  | corpus/torture/native | native 1518 (126 known failures, 57 skipped) | 1518 (126, 57) |
  | libc-test/native | native 120 | 120 |
  | bench (uu, bling) | 13 for each of the 13 builds | the same |
  | realworld/coremark/native | coremark/native 5, coremark/ref 5 | 5, 5 |
  | test/tools/gate | checks-off 32 (1 skipped) | 31 (1 skipped): two new tests (items.test.ts), one removed (mergeRecords); the minimum is raised to 32 |

- Commits: 772f65e (code); this step's ticket commit (diary, design doc §6.2 "As built", tasks, changelog).

### Noteworthy decisions or failures
- Torture added to the coordinator's example list: its counting (known-UB items in two keys, `skip` lines) changed
  the most. No failures.

### Remaining requirements and next action
- Phase 4 (see design doc §6.2 "As built", "For phase 4"): an executor that reads every outcome, treats a lister-less
  suite as one item, needs a rule for `failuresAllowed` suites, and does build-once across per-engine corpus suites.
