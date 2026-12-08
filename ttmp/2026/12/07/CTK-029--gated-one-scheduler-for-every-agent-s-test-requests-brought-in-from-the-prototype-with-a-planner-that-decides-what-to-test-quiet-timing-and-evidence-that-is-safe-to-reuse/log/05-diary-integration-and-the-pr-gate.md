---
Title: 'Diary: integration and the PR gate'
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
LastUpdated: 2026-12-07T19:44:39.770850399-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: integration and the PR gate

CTK-029's last step: merge phases 4-5 (`ctk-029/server`, through 837afba) and phase 6 (`ctk-029/inputs`, through
03db924) into `ctk-029/gated` (phases 1-3, 2a09639), wire them together (enforced runs through gated's executor, the
hosts' toolchains to the planner, the server on `REUSE` with evidence that lasts seven days), and run the PR's one gate.
Worktree `compiler-toolkit-wt/gated-a`. All of CTK-029 is one PR; the coordinator opens it.

## Step 1: Reading, and the two merges

The two phases were built in parallel from the same base; I read both phases' reports (relayed by the coordinator),
the design doc with its "As built" notes, and merged. Phases 4-5 merged without a conflict; phase 6 conflicted in six
files, all resolved on the merits. The merged tree's own tests pass and both workspaces type-check.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket + design doc for the new gated.", "ok, do CTK-029", "we just need
one PR for all of CTK-029 once it's all done", and "are we overtesting in the subagents?" (after which the phase 6
agent's enforced run of every suite was stopped, so that the PR's one gate is the enforcement check).
**Assistant interpretation:** merge both branches; wire the reuse switch (enforced runs through the executor,
toolchains to the planner, the server on `REUSE`, evidence persisted for seven days), settle whose `suites.ts` judges
verdicts, fix the 30 s grace waste if small; leave reuse off, with the reason, if anything makes it unsafe; run one
`pr` gate through the new client with enforcement on (fallback: `npm run gate -- --local full --enforce`); fix
"read outside its inputs" failures by declaring, rerunning only the failing suites; compare counts with main's; clean
up on uu and bling. No Csmith, no timing: CTK-029 changes no compiler code.
**Inferred user intent:** one PR for CTK-029 whose gate is the first check of every suite in enforced form, run once,
through the scheduler the PR brings in.
**Commit (code):** 058b918 — "Merge CTK-029 phases 4-5 …"; 6339127 — "Merge CTK-029 phase 6 …"

### What I did
- Read design §1-§10 with the phases' "As built" notes, both branches' diffs, `tools/gate/job.ts` (phase 4's one
  agent per job) and phase 6's `agent.ts` changes.
- `git merge --no-ff ctk-029/server`: no conflict (058b918).
- `git merge --no-ff ctk-029/inputs`: `CONFLICT (content)` in `tools/gate/suites.ts`, `tools/gated/README.md`,
  `tools/gated/sim/scenarios/index.ts`, `tools/gated/src/scheduler.ts`, `tasks.md`, `changelog.md`.
  - `scheduler.ts`: both import lists (`Neighbours` from phase 5, `Proof` from phase 6) and `TIMING`; `keyOf` keeps
    phase 4's `params` suffix and phase 6's rule (keyed by `tree:` under `keyBy: 'tree'` or when the fingerprint ends
    in `?`).
  - `suites.ts`: tools/gated's minimum. Phases 4-5 made it 91 (93 in a checkout), phase 6 87 (89). Merged, measured:
    `cd tools/gated && node --test --test-concurrency=4 test/*.test.ts` → `tests 98, pass 98, fail 0`; so 96 in a
    gate's copy or an enforced run (the two git-history tests skip). tools/gate: `tests 43, pass 43` (phase 6's 42
    minimum: 42 in an enforced run).
  - `scenarios/index.ts`: phase 5's `quietTiming`, `combinedPr` and phase 6's group: `node sim/run.ts` → `128 of 128
    expectations hold`, 28 scenarios (README said 26).
  - README "What is left", tasks, changelog: both sides.
- `npx tsc -p tsconfig.json` in tools/gate and tools/gated: no output (clean).
- Both phase diaries were `log/03-…`: phase 6's is `log/04-diary-declared-inputs-enforced.md` now; its scripts were
  also numbered 02 and 03 beside phase 5's `02-quiet-calibration.sh`, so they are `03-sim-test-files.ts` and
  `04-selection-before-after.ts`, references updated (`tools/gated/sim/model.ts`, the design doc, the diary, with a note
  at the diary's top).

### Why
- One branch, so that the switch can be wired across both phases' code.

### What worked
- `agent.ts` merged by itself: phase 4 moved `checkNodeModules`/`provision` to `prepare.ts`, phase 6 changed `runOne`.

### What didn't work
- N/A

### What I learned
- **gated's jobs don't go through `runOne`.** Phase 4 runs one agent per job through `tools/gate/job.ts` (`node
  tools/gate/agent.ts --job DIR`); `runOne`'s enforced block serves only the old driver. "Make the executor send
  `plan.enforce: true`" therefore means: enforcement in `job.ts`, and an `enforce` field in the job file.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `keyOf`: a demand with `params` (Csmith's seeds) keyed by inputs carries its params suffix as before.

### What should be done in the future
- N/A

### Code review instructions
- `git show 6339127 --cc -- tools/gated/src/scheduler.ts tools/gate/suites.ts`.

### Technical details
- N/A

## Step 2: origin/main (PR #27) merged in

The coordinator relayed that PR #27 (phase 4c) had merged into main (eb32b09) and asked for `origin/main` in the
branch before the gate, keeping main's `tools/gate/suites.ts` minimums for apps/c. The merge was clean, and #27 does
not touch `suites.ts` at all, so there was nothing to keep.

### Prompt Context
**User prompt (verbatim):** see Step 1. Relayed by the coordinator: "PR #27 (phase 4c) just merged into main (eb32b09).
Before you run the PR's one gate, merge `origin/main` into `ctk-029/gated` (after `git fetch`), so the gate runs on the
tree the PR will merge. #27 changed `tools/gate/suites.ts` minimums for apps/c. Keep main's values for those, together
with CTK-029's own changes."
**Assistant interpretation:** merge main now, so that the gate's tree is the PR's.
**Inferred user intent:** the gate verifies what will actually land.
**Commit (code):** d4a14de — "Merge origin/main (PR #27, phase 4c, eb32b09) into the CTK-029 branch"

### What I did
- `git fetch -q origin && git merge --no-ff --no-commit origin/main`: no conflict; 134 files.
- `git diff 6e334e71 origin/main -- tools/gate/suites.ts`: empty; `git log --oneline -3 origin/main --
  tools/gate/suites.ts` → `14af02f PR #25 review: …` as its last change. #27's new tests (apps/c `compile.test.ts`,
  apps/wasm `remat`, `statbase`, `rv32-mulh`) raise counts above the `at()` minimums, which are minimums.
- `npm ci` (exit 0) for #27's tree.

### Why
- See the prompt.

### What worked
- A clean merge.

### What didn't work
- N/A

### What I learned
- #27 changed no gate minimum; the coordinator's expectation that it had was checked rather than assumed.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- #27 adds `apps/c/realworld/zstd/ctkc-force-inline.patch` and changes zstd's manifest: the real-world suites'
  declared inputs include `apps/c/realworld/*/**/*.patch` (GATE_READS), and the enforced gate will say if not enough.

### What should be done in the future
- N/A

### Code review instructions
- `git show d4a14de --stat`.

### Technical details
- N/A

## Step 3: The switch, wired: enforced jobs, toolchains, REUSE, evidence that lasts its 7 days

Reuse is on. Phase 6 left the switch "ready and off" with three conditions (every job enforced, the hosts'
toolchains to the planner, `REUSE` on the server), and phase 4 left two gaps (evidence pruned with its jobs after two
days; whose `suites.ts` judges). Wiring them, I found that the fingerprint did not cover how a suite runs, which would
have made reuse unsafe, and closed that too.

### Prompt Context
**User prompt (verbatim):** see Step 1. Relayed by the coordinator during this step: "uu can now reach bling directly.
Run from uu, `ssh -o BatchMode=yes bling.local hostname` prints `bling`. […] So uu's server should start bling's executor
itself. Don't use `server attach bling` from the laptop, unless the executor needs something `restrict` forbids; if it
does, report what, rather than loosening it. Update tasks.md's item on bling's trust: done, with this key and these
restrictions."
**Assistant interpretation:** wire the switch; turn reuse on only if it is safe; start bling's executor from uu.
**Inferred user intent:** evidence reused across trees, without a false pass.
**Commit (code):** 0bde31b — "gated: evidence reuse switched on (REUSE), behind enforced jobs, the hosts' toolchains
and fingerprints that cover how a suite runs"

### What I did
- **Enforced jobs.** gated's jobs are `tools/gate/job.ts`, so phase 6's enforced block went there too: `enforce` in
  the job file; a copy of the suite's declared inputs in the job's directory (outside every tree), under strace; the
  end says `enforced: {files, traced}`, `outside: [...]`, or `unenforced: why`. No strace on a host: the job ends
  `infra` (it would not be evidence). `remote.ts` sends `enforce` with every suite's job (not a timed run's command)
  and vets each end (`vet`): a read outside makes every item of the job fail with `read outside its inputs: …`; a job
  without an enforced end (agent killed outright, host lost) has its streamed lines dropped, and the items run again.
- **Toolchains.** `hostd.ts`'s hello carries `toolchain(env)` (tools/gate/agent.ts's, with the host's env: the jobs'
  node and environment). The server's new `toolchains` op answers per architecture when every host of it is connected
  and they agree. `cli.ts` connects first, asks, and plans with them (a dry run plans without, and says so).
- **REUSE** in `remote.ts`, also after a restart (the policy is taken from code, not from the snapshot).
- **Evidence for 7 days.** `Scheduler.prune` dropped jobs after 2 days even when evidence named them, and `records()`
  reads an evidence item's line from the job that proved it: a request reusing 3-day-old evidence would have had items
  with no line, a failing verdict. Now prune drops evidence past `evidenceMaxAgeMs` and keeps the jobs that live
  evidence names (with their dependents cleared). The store stays the snapshot: `restore()`, the restart scenario
  and the per-job lines files exist; node:sqlite would be new code for the same thing.
- **The fingerprint (found while wiring).** It covered the declared files, data pins and tool versions, but not the
  suite's own definition in `suites.ts` nor tools/gate's harness (job.ts, the reporter, records.ts, hosts.ts's env).
  Under `REUSE`, a change to a suite's argv, or to the reporter that counts tests, would have reused another tree's
  passes. `ctk-inputs/3` adds a hash of the definition (cwd, argv, lister, env, report, jobs, timeout, engine; not the
  expectations, which the client applies to the records afterwards) and the git ids of `tools/gate/*.ts` but
  `suites.ts` and `events.ts`. Selection is unchanged (what a change reaches is still the declared inputs).
- **The verdict:** the client's, with its own `suites.ts`, which is the request's tree's: the client submits the
  worktree it runs in. A server-side judge would mean importing each tree's `suites.ts` into the long-lived server (or a
  judging agent per request) for no case that occurs. `wait`, `status` and `ledger` from another checkout now print
  that they judge another tree's request.
- **bling's executor from uu:** `server.ts --ssh-hosts bling`, `deploy.ts sshExecutor` (the same command `attach`
  ran from the laptop: `cd …/gated/app && exec node tools/gated/src/hostd.ts --name bling`), restarted with backoff up
  to 5 minutes; `server attach` refuses a host the server starts itself (two executors would displace each other).
- **The 30 s grace waste:** not fixed. Taking a lost job's late results needs a new scheduler entry (results for a job
  already ended, delivered to the continuation job's items still queued) and the executor not to `forget` such jobs on
  hello. Not small; it stays in tasks.md. Under enforcement it also needs the end's trace verdict, so it waits for the
  end anyway.
- Tests: `remote.test.ts` "every job enforced; a read outside the declared inputs fails each item by name; toolchains
  from the hello" (fixture runner mode `peek`, which looks for `secret.txt`: undeclared → 20 failing items naming it;
  declared → pass, `enforced.traced`, 20 items of evidence); the prune test now checks expiry; `enforce.test.ts`: argv
  changes the fingerprint, expectations don't, `tools/gate/job.ts` does, `suites.ts`/`events.ts`/tests don't.

### Why
- The design: evidence reuse is switched on last, behind enforced inputs; "a false pass is worse than any amount of
  overtesting".

### What worked
- `node --test test/*.test.ts`: tools/gated `tests 99, pass 99`; tools/gate `tests 43, pass 43`; `node sim/run.ts` →
  `128 of 128 expectations hold`; tsc clean.
- `npm run -s gate -- --local full --enforce --hosts laptop --suites test/tools/gated --no-cache` → `pass laptop
  test/tools/gated checks-off 96 (3 skipped) 31 s`.

### What didn't work
- The first enforced run of test/tools/gated (`npm run -s gate -- --local full --enforce --hosts laptop --suites
  test/tools/gated,test/tools/gate --no-cache`) hung after `pass test/tools/gate: checks-off 42 (23 s)`: inside the
  enforced job (under strace), the remote tests' own enforced jobs found no working strace (strace does not nest),
  ended `infra`, and their requests waited. Stopped the task; no process was left (`pgrep -af
  "test_tools_gated|remote.test|items-runner|agent.ts --job"`: none), removed `/tmp/gated-remote-sCnjpA`. Fix: the
  remote tests enforce where `haveStrace()`, and the enforced test skips otherwise, as tools/gate's own does.
  tools/gated's minimum is 96 (99 in a checkout, 97 in a gate's copy, 96 enforced).

### What I learned
- An item's line is the evidence the client judges; evidence without its line is a failing verdict, so jobs must
  live as long as their evidence.

### What was tricky to build
- `vet` on items already streamed: lines arrive before the end, and only the end says whether the run was enforced and
  clean. Lines stay with the server until the end; the scheduler sees results only at `endJob`, so vetting there is
  enough, and the lines file is rewritten (the reload takes the first line per item).

### What warrants a second pair of eyes
- `remote.ts vet` and `toolchains()`; `inputs.ts` `HARNESS` (gate.ts is in it: a change to the old driver re-runs
  everything under reuse, which is conservative).
- Evidence and the snapshot's size: every proven item is a `Proof` in `scheduler.json`, written whole at most once a
  second. Its size after the gate is in Step 5.

### What should be done in the future
- Late results of jobs that ended in the executor's grace (tasks.md).

### Code review instructions
- `git show 0bde31b -- tools/gate/job.ts tools/gated/src/remote.ts tools/gated/src/scheduler.ts tools/gate/inputs.ts`.
- `cd tools/gated && node --test test/remote.test.ts`.

### Technical details
- The fail line for an item without a line: `{schema, item, key: 'suite', ms: 0, outcome: 'fail', error}`.

## Step 4: The PR's gate, first request (r1): a stack overflow in reading traces, and a wait that never returned

The gate goes through the new client: `server up` on uu (which now starts bling's executor itself over ssh), then one
`pr` request. Its first request found two bugs in five minutes, both on paths nothing had exercised: an enforced
MicroPython build's traces overflowed the stack, and the wait on the request I then cancelled never returned. Fixed
both, redeployed, and submitted the `pr` again (r62, Step 5).

### Prompt Context
**User prompt (verbatim):** see Step 1, and Step 3 for bling.
**Assistant interpretation:** the PR's one gate, through gated, enforced.
**Inferred user intent:** see Step 1.
**Commit (code):** 37410ff — "gate: an enforced build's traces read without overflowing the stack; gated: a
cancelled request's wait returns"

### What I did
- Phase 4's state on uu moved aside (not deleted): `mv ~/ctk-uu/gated/state ~/ctk-uu/gated/state.phase4-20261207`, so
  the server starts under REUSE without phase 4's tree-keyed snapshot.
- `npm run -s gate -- server up` → `uu: executor connected`, `bling: executor connected`, `the server runs on uu (pid
  3927278); it starts the executors of bling over ssh`. `npm run -s gate -- hosts`: both `executor connected`. bling's
  executor needed nothing that `restrict` forbids (no pty, no forwarding): **uu → bling by ssh, not `server attach`.**
- `npm run -s gate -- pr --detach` → 55 demands, `fingerprints with the toolchains of x64, arm64 (from the server's
  executors)`, `uu: copied 2234 files of tree 6db214cc879722ae in 3.0 s`, `submitted r1`, `listed 31 of 31 suites'
  items on uu in 2.3 s`. The plan: every suite of the full tier but Csmith (no runner) — the change reaches every
  workspace (the root package.json's workspace list changed in phase 1); gb/cpu-test and gb/pie-test `recommended`.
- Server log, 01:06:23: `j36 realworld/micropython/native on uu: 782 item lines dropped (no enforced end: its end
  does not say it was enforced); they run again`. The job's `agent.log`:
  `RangeError: Maximum call stack size exceeded at readTraces (…/tools/gate/enforce.ts:150:71)`; its end, written by
  the executor: `{"exit":null,"signal":"SIGKILL",…,"infra":"the job's agent (pid 3927824) died without an end"}`. The
  run itself had finished (`report: …/work/report.md`). `readTraces` did `out.push(...missedPaths(…))`: a whole-program
  build's trace misses hundreds of thousands of paths (the include search), and spread arguments live on the stack.
  The old driver's `runOne` has the same call; no suite this large had run enforced before.
- `npm run -s gate -- cancel r1` at 01:06:49 (the fix changes the harness, so every fingerprint changes and nothing
  of r1 could count; letting it run would have retried the MicroPython and xz jobs into the same crash and could
  have paused uu after three infrastructure failures). Then `npm run gate -- wait r1` hung: its progress line stopped
  once the request ended, but the wait never answered. `Scheduler.endRequest` (cancel, supersede) did not call
  `onReport`, so `Remote.report`'s waiters were never resolved (Local's too). Stopped the wait.
- Fixes: `readTraces` collects paths in a Set (each once); `job.ts` ends `infra` if the trace cannot be read;
  `endRequest` reports. Tests: a 300,000-line trace (fails on the old `readTraces` with the RangeError, passes now); a
  cancelled request is reported. tools/gate 44 (minimum 43, enforced), tools/gated 100 (minimum 97, enforced);
  scenarios `128 of 128`, the phase-4c table unchanged.
- `server down`, `server up` (the new code), `pr --detach` → **r62**, tree `3cd21d50cca1dcf7`.

### Why
- The gate must run on the fixed harness: an enforced job that dies after its run makes its items run again forever.

### What worked
- `vet` did its job: the dying job's 782 streamed passes were not taken as evidence.
- bling's executor over ssh from uu, with the restricted key.

### What didn't work
- r1, as above: `RangeError: Maximum call stack size exceeded` in `readTraces`; `wait r1` hanging on a cancelled
  request.

### What I learned
- Enforcement's cost is in the trace: MicroPython's whole-program build misses paths by the hundred thousand.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether `infra` is right for an unreadable trace: it retries, and three in a row pause the host.

### What should be done in the future
- N/A

### Code review instructions
- `git show 37410ff`.

### Technical details
- r1's server log: `ssh uu.local 'grep 2026-12-08T01:0 ~/ctk-uu/gated/server.log'`.

## Step 5: The PR's gate (r62): every suite enforced, no read outside; one merge-made failure, fixed and rerun

The PR's one gate ran through the new client, enforced, in 21 minutes 48 seconds: 55 demands, 5,958 items, all run.
Every suite passed but `check/ticket-references`, which phases 5 and 6 broke between them without a textual
conflict. No job read outside its inputs, so the twenty suites that had never run enforced (the gb checks, the
corpora, libc-test, spec checked and rt, the real-world suites, realworld-rt, apps/workbench's tests) needed no
declaration. I fixed the reference check, narrowed the fingerprint's harness so that the fix did not make all
evidence stale, and reran only the suites those two changes reach.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the gate through gated (`server up`, a `pr` request with enforcement on); rerun only
failing suites; report the full gate's line and the reruns'; compare counts with main's last gate records.
**Inferred user intent:** see Step 1.
**Commit (code):** 4e56940 — "refs.ts: drop the NAMES entry for tools/bench/uu.sh's rsync exclude, which phase 5
removed"; ea1576f — "gate: the fingerprint's harness is what a job runs (its import closure, the reporter,
hosts.ts)".

### What I did
- **The path:** gated, the new client (not the old driver's fallback): `npm run -s gate -- pr --detach` → r62, then
  `npm run -s gate -- wait r62 --json /tmp/ctk029-pr-r62.json`. Every suite's job enforced (the server sends
  `enforce`); bling's executor started by uu's server over ssh.
- **The gate's line:**
  `FAIL  pr ctk-029/gated (r62) on tree 3cd21d50cca1dcf7 after 21:48: 5958 items, 5958 run, 0 shared, 0 already proven`
  and `ledger: 5956 required items: 4950 passed, 1005 known failures (suites that allow them), 1 fail; 2 recommended or
  diagnostic`. 54 of 55 demands pass; the failure:
  `FAIL  check/ticket-references @x64  uu  ok 0 (1 failed)` — its log: `stale: tools/bench/uu.sh no longer has
  "--exclude 'ttmp/**/sources'" (refs.ts NAMES)`.
- **Enforcement held everywhere:** the server log has no `read outside` and no dropped lines for r62; all 68 job ends
  of r62 and the reruns say `enforced: {…, traced: true}`, none has `outside` (the 5 others are r1's crashed jobs).
- **The failure is not a missing declaration:** phase 6 declared `tools/bench/uu.sh`'s rsync exclude as the one line of
  workspace code that names `ttmp/`; phase 5, in parallel, replaced that rsync with a gated `timing` request. Fixed by
  dropping the stale entry (4e56940); `node tools/gate/refs.ts` → `No workspace's code names a path under ttmp/`.
- **The harness, narrowed:** the fix touches `tools/gate/refs.ts`, which Step 3's harness (every `tools/gate/*.ts` but
  `suites.ts`, `events.ts`) counted, so every suite's evidence would have gone stale for a file no job loads. The
  harness is now `HARNESS_FILES`: the import closure of `agent.ts` and `job.ts` (less `suites.ts`), the reporter and
  `hosts.ts`, with a test that keeps it equal to the closure. tools/gate: 45 tests (minimum 44, enforced).
- **What the fixes reach** (`npm run -s gate -- plan pr --changed tools/gate/inputs.ts,tools/gate/refs.ts,
  tools/gate/test/enforce.test.ts,tools/gate/suites.ts`): required `test/tools/gate`, `test/tools/gated`,
  `check/ticket-references`. The other suites' jobs run no changed code (`inputs.ts`'s change is the harness list,
  which only the fingerprint reads).
- **Reruns of only those** (`npm run -s gate -- pr --suites check/ticket-references,test/tools/gate,test/tools/gated`):
  - after the refs fix: `PASS  pr ctk-029/gated (r118) on tree 232926bae12e2948 after 0:24: 3 items, 3 run, 0 shared, 0
    already proven` (test/tools/gate 43 (1 skipped), test/tools/gated 97 (3 skipped), ticket-references ok 1);
  - after the harness change, on the final code: `PASS  pr ctk-029/gated (r122) on tree d940393b7bf78641 after 0:24:
    3 items, 3 run, 0 shared, 0 already proven` (`test/tools/gate checks-off 44 (1 skipped)`, `test/tools/gated
    checks-off 97 (3 skipped)`, `check/ticket-references ok 1`);
  - the same request again on the same tree: `PASS … (r126) … after 0:00: 3 items, 0 run, 0 shared, 3 already proven`.
- **The snapshot** after the gate: `scheduler.json` 2,388,412 bytes, 71 evidence keys, 5,791 proven items; `lines/`
  1.4 MB for 144 files. Seven days of several `pr`s a day stays in the tens of MB: the snapshot is enough for now.
- **Counts against main** (`scripts/05-counts-vs-main.ts /tmp/ctk029-pr-r62.json` with main's last records: phase
  4c's combined gate `p4c-combined-gate.log` (92b3a67, main's #27 but its review fix), then CTK-028's
  `gate-affected-c7c2754.txt`, CTK-025's `gate-affected-1b27196.md`, `-9dffe63.md` and `gate-full-45ed44d.md` for the
  suites 4c's gate did not run): **50 equal, 3 different, 2 without a record on main.**
  - `test/packages/toolkit`: 51/51 here, 36/36 in CTK-025's record (and 49 in CTK-027's diary). CTK-029 changes
    nothing in packages/toolkit (`git diff --stat origin/main -- packages/toolkit`: empty): main's own count grew
    after those records; 51 is main's.
  - `test/tools/gate`: 43 (1 skipped) against 31 (1 skipped): CTK-029's tests of refs, roots, inputs, enforcement, items.
  - `corpus/torture/native`: `native 1518 (126 known failures)` here, `native 1518 (126 known failures, 57 skipped)`
    on main: the same passes and known failures; gated asks only for the items its lister lists, and a program that
    does not apply to native (a `skip`) is never listed (§6.2: "counted as skipped, never listed"), so nothing is
    skipped. A counting difference of the item contract, not a result.
  - New: `test/tools/gated` 97 (3 skipped), `check/ticket-references` (phase 6's).

The full table:

| suite | gated (this PR) | main | same |
|---|---|---|---|
| test/packages/toolkit@x64 | checks-off 51, checks-on 51 | checks-off 36, checks-on 36 (gate-full-45ed44d.md) | **no** |
| test/packages/mid@x64 | checks-off 63, checks-on 63 | checks-off 63, checks-on 63 (p4c-combined-gate.log) | yes |
| test/packages/rv32@x64 | checks-off 43 | checks-off 43 (gate-full-45ed44d.md) | yes |
| test/packages/backend@x64 | checks-off 12, checks-on 12 | checks-off 12, checks-on 12 (p4c-combined-gate.log) | yes |
| test/apps/c@x64 | checks-off 220 (1 skipped), checks-on 220 (1 skipped) | checks-off 220 (1 skipped), checks-on 220 (1 skipped) (p4c-combined-gate.log) | yes |
| test/apps/query@x64 | checks-off 36, checks-on 4 | checks-off 36, checks-on 4 (gate-full-45ed44d.md) | yes |
| test/apps/tensor@x64 | checks-on 31 | checks-on 31 (gate-full-45ed44d.md) | yes |
| test/apps/typed@x64 | checks-off 35 | checks-off 35 (gate-full-45ed44d.md) | yes |
| test/apps/gb@x64 | checks-off 13, checks-on 13 | checks-off 13, checks-on 13 (gate-full-45ed44d.md) | yes |
| test/apps/wasm@x64 | checks-off 264 (2 skipped), checks-on 264 (2 skipped) | checks-off 264 (2 skipped), checks-on 264 (2 skipped) (p4c-combined-gate.log) | yes |
| test/apps/wasm@arm64 | checks-off 266, checks-on 266 | checks-off 266, checks-on 266 (p4c-combined-gate.log) | yes |
| test/packages/workbench@x64 | checks-off 10, checks-on 10 | checks-off 10, checks-on 10 (gate-affected-c7c2754.txt) | yes |
| test/apps/workbench@x64 | checks-off 16, checks-on 16 | checks-off 16, checks-on 16 (p4c-combined-gate.log) | yes |
| test/tools/bench@x64 | checks-off 4 | checks-off 4 (p4c-combined-gate.log) | yes |
| test/tools/gate@x64 | checks-off 43 (1 skipped) | checks-off 31 (1 skipped) (gate-affected-9dffe63.md) | **no** |
| test/tools/gated@x64 | checks-off 97 (3 skipped) | not in the records | – |
| check/ticket-references@x64 (FAIL) | ok 0 (1 failed) | not in the records | – |
| spec/native@x64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| spec/native@arm64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| spec/native-checked@x64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| spec/native-checked@arm64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| spec/rt-native@x64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| spec/rt-native@arm64 | v1 18830 (430 skipped), v2 52811 (1112 skipped) | v1 18830 (430 skipped), v2 52811 (1112 skipped) (p4c-combined-gate.log) | yes |
| corpus/c-testsuite/native@x64 | native 219 (1 failed) | native 219 (1 failed) (p4c-combined-gate.log) | yes |
| corpus/torture/native@x64 | native 1518 (126 failed) | native 1518 (126 failed) (57 skipped) (p4c-combined-gate.log) | **no** |
| libc-test/native@x64 | native 120 | native 120 (p4c-combined-gate.log) | yes |
| bench@x64 | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 (p4c-combined-gate.log) | yes |
| bench@arm64 | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 | clang 13, clang-novec 13, gcc 13, ours 13, ours-checked 13, ours-novec 13, ours+simd 13, ours-checked+simd 13, ctkc 13, ctkc-checked 13, ours-rt 13, ours-rt+simd 13, ctkc-rt 13 (p4c-combined-gate.log) | yes |
| realworld/chibicc/native@x64 | chibicc/native 52, chibicc/ref 52 | chibicc/native 52, chibicc/ref 52 (p4c-combined-gate.log) | yes |
| realworld/cjson/native@x64 | cjson/native 22, cjson/ref 22 | cjson/native 22, cjson/ref 22 (p4c-combined-gate.log) | yes |
| realworld/coremark/native@x64 | coremark/native 5, coremark/ref 5 | coremark/native 5, coremark/ref 5 (p4c-combined-gate.log) | yes |
| realworld/doom/native@x64 | doom/native 8, doom/ref 9 | doom/native 8, doom/ref 9 (p4c-combined-gate.log) | yes |
| realworld/embench/native@x64 | embench/native 19, embench/ref 19 | embench/native 19, embench/ref 19 (p4c-combined-gate.log) | yes |
| realworld/lua/native@x64 | lua/native 8, lua/ref 5 (30 failed) | lua/native 8, lua/ref 5 (30 failed) (p4c-combined-gate.log) | yes |
| realworld/micropython/native@x64 | micropython/native 387 (4 failed), micropython/ref 2 (389 failed) | micropython/native 387 (4 failed), micropython/ref 2 (389 failed) (p4c-combined-gate.log) | yes |
| realworld/quickjs/native@x64 | quickjs/native 8, quickjs/ref 8 | quickjs/native 8, quickjs/ref 8 (p4c-combined-gate.log) | yes |
| realworld/sqlite/native@x64 | sqlite/native 4, sqlite/ref 5 | sqlite/native 4, sqlite/ref 5 (p4c-combined-gate.log) | yes |
| realworld/xz/native@x64 | xz/native 20, xz/ref 4 (16 failed) | xz/native 20, xz/ref 4 (16 failed) (p4c-combined-gate.log) | yes |
| realworld/zlib/native@x64 | zlib/native 7, zlib/ref 7 | zlib/native 7, zlib/ref 7 (p4c-combined-gate.log) | yes |
| realworld/zstd/native@x64 | zstd/native 14, zstd/ref 14 | zstd/native 14, zstd/ref 14 (p4c-combined-gate.log) | yes |
| realworld-rt/chibicc/native@x64 | chibicc/native 52, chibicc/ref 52 | chibicc/native 52, chibicc/ref 52 (p4c-combined-gate.log) | yes |
| realworld-rt/cjson/native@x64 | cjson/native 22, cjson/ref 22 | cjson/native 22, cjson/ref 22 (p4c-combined-gate.log) | yes |
| realworld-rt/coremark/native@x64 | coremark/native 5, coremark/ref 5 | coremark/native 5, coremark/ref 5 (p4c-combined-gate.log) | yes |
| realworld-rt/doom/native@x64 | doom/native 8, doom/ref 9 | doom/native 8, doom/ref 9 (p4c-combined-gate.log) | yes |
| realworld-rt/embench/native@x64 | embench/native 19, embench/ref 19 | embench/native 19, embench/ref 19 (p4c-combined-gate.log) | yes |
| realworld-rt/lua/native@x64 | lua/native 8, lua/ref 5 (30 failed) | lua/native 8, lua/ref 5 (30 failed) (p4c-combined-gate.log) | yes |
| realworld-rt/micropython/native@x64 | micropython/native 387 (4 failed), micropython/ref 2 (389 failed) | micropython/native 387 (4 failed), micropython/ref 2 (389 failed) (p4c-combined-gate.log) | yes |
| realworld-rt/quickjs/native@x64 | quickjs/native 8, quickjs/ref 8 | quickjs/native 8, quickjs/ref 8 (p4c-combined-gate.log) | yes |
| realworld-rt/sqlite/native@x64 | sqlite/native 4, sqlite/ref 5 | sqlite/native 4, sqlite/ref 5 (p4c-combined-gate.log) | yes |
| realworld-rt/xz/native@x64 | xz/native 20, xz/ref 4 (16 failed) | xz/native 20, xz/ref 4 (16 failed) (p4c-combined-gate.log) | yes |
| realworld-rt/zlib/native@x64 | zlib/native 7, zlib/ref 7 | zlib/native 7, zlib/ref 7 (p4c-combined-gate.log) | yes |
| realworld-rt/zstd/native@x64 | zstd/native 14, zstd/ref 14 | zstd/native 14, zstd/ref 14 (p4c-combined-gate.log) | yes |
| gb/cpu-test@x64 | ok 1 | ok 1 (gate-full-45ed44d.md) | yes |
| gb/pie-test@x64 | ok 1 | ok 1 (gate-full-45ed44d.md) | yes |
| gb/image-check@x64 | ok 1 | ok 1 (gate-full-45ed44d.md) | yes |

50 equal, 3 different, 2 without a record on main

### Why
- One gate per PR, through the scheduler the PR brings, enforced: the first run of every suite with only its inputs.

### What worked
- Every suite enforced and traced, with nothing read outside its inputs; 21:48 for the whole PR on uu and bling.

### What didn't work
- `check/ticket-references`, as above (a semantic merge conflict between phases 5 and 6).

### What I learned
- The twenty never-enforced suites' declarations were complete; the risk the coordinator flagged (libc-test above
  all) did not materialize.

### What was tricky to build
- Keeping the rerun narrow while changing the harness: the narrowing itself is what made it narrow.

### What warrants a second pair of eyes
- The torture corpus's skipped count (57 on main, 0 through gated): see above.

### What should be done in the future
- N/A

### Code review instructions
- `npm run gate -- wait r62` from a checkout of tree 3cd21d50cca1dcf7 (it is in uu's state until it is pruned).

### Technical details
- r62's JSON: `/tmp/ctk029-pr-r62.json` on the laptop (not committed).

## Step 6: Reuse across trees, live; teardown; what is left

One more request showed reuse across trees with the audit: after the Step 5 diary commit (a ticket file only, a new
tree), the same three suites took two items from r122's tree and the audit re-ran the third. Then I stopped the server
and the executors and removed what r1's crashed jobs had left.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** stop the server and executors after the gate; say what is left on uu and bling.
**Inferred user intent:** nothing left running; the next user of gated knows the state.
**Commit (code):** N/A (this diary step and the changelog).

### What I did
- `npm run -s gate -- pr --suites check/ticket-references,test/tools/gate,test/tools/gated` on the new tree →
  `PASS  pr ctk-029/gated (r127) on tree b4832c6bfa880938 after 0:24: 3 items, 1 run, 0 shared, 2 already proven`.
  The tree differs from r122's (d940393b7bf78641) by a diary file: every fingerprint is equal, two items came from
  r122's evidence, and the audit (5% at `pr`, at least one item) re-ran the third, which agreed.
- `npm run -s gate -- server down` → `stopped the server (pid 3935316); its state is in ~/ctk-uu/gated/state`; server
  log `SIGTERM: saving state and stopping`. bling's executor (the server's ssh child) saw its input end, kept its 30 s
  grace and exited: `pgrep -af "gated/src/[h]ostd|agent.ts [-][-]job"` is empty on both hosts, and so is uu's for the
  server.
- r1's five crashed jobs had left their traces and sparse copies (the agent died before its cleanup): 1.2 GB in
  `~/ctk-uu/gated/jobs` (`0cfb9f-j39/trace` 377M, `j51/trace` 376M, …). Removed their `trace`, `enforce`, `work`, `tmp`
  directories: `jobs` is 4.4 MB now. A normal job removes them at its end; an agent killed outright leaves them until
  the executor prunes collected job directories after 3 days.

### Why
- See the prompt.

### What worked
- Reuse and the audit, as designed, on real trees.

### What didn't work
- N/A

### What I learned
- An enforced job's trace can be hundreds of MB while it runs (xz: 377 MB of failed calls).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- **The old driver's deletion** (`npm run gate -- --local`, gate.ts's main, the per-run copies): a week after gated is
  in use (tasks.md).
- **Late results** of jobs that end in the executor's grace (tasks.md).
- **Agreement with the old driver on two more trees** (tasks.md); r62's counts against main's records (Step 5) are
  50 of 53 equal, the three differences explained.
- **sqlite:** not needed; revisit if `scheduler.json` (2.4 MB after one full `pr`) grows slow to write.
- **bling's trust:** done (uu's `id_ed25519_gated`, `from="192.168.0.200",restrict` on bling).
- An agent killed outright leaves its trace in its job directory until the 3-day prune; reap.ts could take it.

### Code review instructions
- N/A

### Technical details
- **Left on uu** (`~/ctk-uu/gated/`): `app/` (984K, tools/gate and tools/gated of this branch), `state/` (3.7M: the
  scheduler's snapshot with r62's evidence, under REUSE; the next `server up` resumes from it), `state.phase4-20261207/`
  (744K: phase 4's snapshot, moved aside in Step 4; delete at will), `jobs/` (4.4M), `trees/` (725M: the uploaded
  trees, pruned by the executor a day after their last use when it runs), `server.log`, `server.pid`, `server.lock`,
  `hostd.owner`. Nothing running.
- **Left on bling** (`~/ctk-arm64/gated/`): `app/` (984K), `jobs/` (1.1M), `trees/` (349M), `hostd.owner`. Nothing
  running.
