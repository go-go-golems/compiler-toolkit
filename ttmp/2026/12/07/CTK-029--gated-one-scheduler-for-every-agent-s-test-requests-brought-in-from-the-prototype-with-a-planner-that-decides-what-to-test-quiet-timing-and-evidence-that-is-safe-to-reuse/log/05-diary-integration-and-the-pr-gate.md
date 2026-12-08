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
