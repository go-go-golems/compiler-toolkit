---
Title: 'Diary: the server, the executor and quiet timing'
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
LastUpdated: 2026-12-07T18:49:07.956680397-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: the server, the executor and quiet timing

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-07 - Entry Title

<!-- Log entry content -->

## 2026-12-07 - Entry Title

<!-- Previous log entry -->
# Diary: the server, the executor and quiet timing

CTK-029 phases 4 and 5 (design doc §4, §6.3, §6.4, §6.5, §7 phases 4-5, §8, §9). Worktree
`compiler-toolkit-wt/gated-c`, branch `ctk-029/server`, from `ctk-029/gated` 2a09639 (phases 1-3 merged). Phase 6
(declared inputs) is done in parallel on `ctk-029/inputs`. All of CTK-029 becomes one PR, which the coordinator opens.

## Step 1: Reading, a baseline, and what the machines allow

I read the design doc in full, both earlier diaries (their open issues and "What phase 4 needs to know"), all of
`tools/gated/src`, the scenarios' kit and the fairness, day and resources scenarios, `tools/gate/{gate,agent,reap,hosts,
items,records,events,verdict,schedule,lock,proc,types,suites}.ts`, `tools/bench/uu.sh`, `tools/uu/timed.sh` and
`tools/uu/README.md`, `tools/gate/README.md` and AGENTS.md. Then I checked what uu and bling allow, because the design
assumes the server on uu drives bling over ssh. It cannot.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket + design doc for the new gated." and "ok, do CTK-029"; and,
relayed by the coordinator: "we just need one PR for all of CTK-029 once it's all done".
**Assistant interpretation:** Phase 4: a remote executor (one `tools/gate/agent.ts` per job on the target host,
detached with `setsid`, in a job directory, item results streamed back, preemption by process group, `reap.ts` for
killed agents); the server on uu under `~/ctk-uu/` as a user process with persisted state, reached over ssh through a
forwarded unix socket; hosts from `hosts.ts`, bling's capacity following its load; `npm run gate -- EVENT` as the
client (plan, submit, wait; `--detach`, `wait`, `explain`, `hosts`), the old driver as `--local`; verdicts that list
every required item and use suites.ts's per-key minimums for suites with known failures; results keyed by tree; a
fairness decision for `integrate`/`pr` shown by a scenario; AGENTS.md. Phase 5: the timing cap (`quietCores`,
memory-heavy jobs excluded), load and neighbours recorded with each timed result, `tools/bench/uu.sh` submitting a
`timing` request, a calibration that sets `quietCores`. Narrow testing; small live checks; nothing left running.
**Inferred user intent:** one scheduler every agent's tests go through, so that the overtesting and the timing noise of
2026-12-07 cannot recur, with the old driver kept only as a fallback for a short while.
**Commit (code):** none in this step.

### What I did
- `npm install` in the worktree; baseline: `cd tools/gated && npm test` → `tests 84, pass 84, fail 0`;
  `cd tools/gate && npm test` → `tests 33, pass 33, fail 0`.
- Checked the machines (read-only):
  - uu: load 0.00, 32 CPUs, node v24.18.0 through `~/ctk-uu/env`, `flock`, `setsid`, `nc`; no `~/ctk-uu/gated` yet.
  - bling: 20 CPUs, load 0.14, node v26.8.1 at `/usr/local/bin/node`, `setsid`, `flock`.
  - `ssh manuel@uu.local 'ssh -o BatchMode=yes manuel@bling.local true'` → `Host key verification failed.`; uu has no
    private key at all (`ls ~/.ssh/id_*` → `No such file or directory`; its `~/.ssh/config` uses a 1Password agent
    socket that exists only in an interactive session).
  - `ssh manuel@bling.local 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes manuel@uu.local …'` → `No ED25519 host
    key is known for uu.local and you have requested strict checking.` bling has a key, but uu does not know it.

### Why
- The design's "a remote executor for uu and bling" with the server on uu needs one of the two to reach the other.

### What worked
- Everything the brief needs on uu itself: a user directory, node, flock, setsid.

### What didn't work
- uu → bling and bling → uu ssh, as above.

### What I learned
- The server on uu cannot start anything on bling. Trusting bling's key on uu (or giving uu a key for bling) is a change
  to the user's machines' ssh trust, which I will not make on my own; it is the user's decision.
- So the executor dials in: a host executor is a process on its host that speaks JSON lines to the server. uu's is the
  server's own child. bling's is started from any machine that reaches both (today the laptop, through `ssh bling`
  and the forwarded socket); once the user lets bling reach uu, the same command runs on bling itself. Stopping it is
  "losing bling", which is also the brief's live check.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- The dial-in design (Step 2) replaces "the server ssh-es to each host".

### What should be done in the future
- The user decides whether bling may reach uu by ssh (one authorized key); then bling's executor needs no laptop.

### Code review instructions
N/A

### Technical details
- Commands as run: `ssh -o BatchMode=yes -o ConnectTimeout=10 manuel@uu.local '…'` and the same for bling.

## Step 2: The core: capacity, outcomes, the timing cap, and a weight for combined pull requests

The scheduler needed four things before a server could drive it: a host capacity that can fall below what the host
declares (bling, §6.5), the runners' own outcomes (`ctk-records/2` has `timeout`, `error`, `not-run`), the timing cap
(§6.4) and a decision on fairness for combined pull requests (phase 2's finding). All four are in the core, with unit
tests and two scenarios. Committed as 7d90234.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the parts of phases 4 and 5 that are policy, before any process or socket.
**Inferred user intent:** see Step 1.
**Commit (code):** 7d90234 — "gated core for phases 4-5: host capacity, runners' outcomes, the timing cap, integrate weight"

### What I did
- `src/types.ts`: `HostSpec.quietCores`; `Demand.suite`, `itemize`, `params`, `memoryHeavy`; `RequestSpec.weight`;
  `ItemEnd` (JobEnd results: pass, fail, timeout, error, not-run); `Job.width`, `Job.neighbours`; block kind `quiet`.
- `src/scheduler.ts`:
  - `setCapacity(host, cores|null, now, why)` and `capacity(host)`; every "free cores" computation uses it; a job's
    width at its start is recorded (a two-core job on a host down to one core runs on one), and `busy()` sums widths.
  - `jobEnded` keeps a runner's outcome as it is; anything but a pass marks the job bad (jobs `after` it do not run).
  - The cap: a pass of `schedule()` first marks hosts where a `timing` job runs; a timed job that cannot start because
    more than `quietCores` cores of other work run there (or a memory-heavy job) marks the host as quieting and waits
    (`explain`: "waiting for uu to quiet: 8 cores of other work running, at most 4 beside a timed run"). On a quiet
    or quieting host other jobs start only within the cap, memory-heavy ones not at all. After `preempt.afterMs` the
    timed job stops preemptible work above the cap, memory-heavy first.
  - A timed job's `neighbours`: the other jobs and their cores at its start and at its end.
  - The params of a demand (a timed run's command) are part of its job key.
  - Fair queueing: equal start tags are ordered by work left / weight; a requester's finish tag advances by work /
    weight.
- `src/plan.ts`: an `integrate` with more than one part gets `weight` = the number of parts.
- `tools/gate/suites.ts` (`Suite.memoryHeavy`, a reason): `corpus/torture/*`, and every engine of `realworld{,-rt}/xz`
  and `realworld{,-rt}/micropython`. The design names "the xz and MicroPython round trips, the torture corpus"; I
  marked xz's and MicroPython's native suites too, because their builds are what uses the memory (each program
  compiled whole), and the cap only delays them during a timed run. `src/catalogue.ts` carries it into demands, with
  the suite's name and `itemize` (a suite with a lister whose items are still the one coarse item).
- Scenarios (`sim/scenarios/timing.ts`): `quiet-timing` and `combined-pr`; the model's uu has `quietCores: 4`.
- `test/capacity.test.ts`: capacity, outcomes, the cap with work it cannot stop, the cap with preemptible work.

### Why
- **The weight.** In fair queueing a request's start tag decides first, then the work it has left. Of requests
  submitted together the smallest goes first, so a combined branch, which reaches almost everything, goes last.
  Ordering by work / weight is Smith's rule, which minimizes the weighted sum of completion times; with the combined
  branch weighted by its parts, that is the mean time to a verdict per pull request merged. A plain `pr` stays 1.

### What worked
- `node sim/run.ts` → `119 of 119 expectations hold` (108 before plus the two new scenarios' 11), also with the
  model's uu capped at 4.
- `npm test` in tools/gated → `tests 90, pass 90, fail 0`; in tools/gate → `tests 33, pass 33, fail 0`.

### What didn't work
- The first `combined-pr` script showed no effect: `FAIL the combined branch's verdict comes at 18:53 instead of
  18:53`. The combined request was submitted first, its jobs started before the others existed, and the other pull
  requests (apps/query, apps/gb, tools/gate) were tiny. The weight matters only when the others are large too, which
  is phase 2's merge-day case. A throwaway `sim/_explore.ts` (deleted) measured both setups:

  | setup | weight | eve (apps/query) | dax (toolkit, first) | bo (backend) | cy (apps/c) | combined |
  |---|---|--:|--:|--:|--:|--:|
  | uu busy with dax's `pr` first | 1 | 7:26 | 18:44 | 53:44 | 36:01 | 72:01 |
  | uu busy with dax's `pr` first | 3 | 7:26 | 36:59 | 71:55 | 53:51 | 28:19 |
  | all at once | 1 | 7:14 | | 18:37 | 35:32 | 53:23 |
  | all at once | 3 | 7:14 | | 36:03 | 53:21 | 27:45 |

  The scenario now uses "all at once".
- My first capacity test expected a one-core job to start beside a timed run with four cores of other work; that is
  above the cap. The test was wrong, not the scheduler.

### What I learned
- **The decision:** `integrate` with n parts has weight n; `pr` has 1. In `combined-pr` the combined verdict comes at
  27:45 instead of 53:23; bo's and cy's large pull requests wait for it (18:37 → 36:03, 35:32 → 53:21); eve's small
  one is unaffected (7:14); the mean per merged pull request, the combined one counting three, is 29:59 instead of
  36:55.
- A newcomer with less (weighted) work also overtakes a request that has already started (dax in the first setup):
  that is how fair queueing's tie-break already treats any large request, weight or not.
- **quiet-timing:** with the cap, the other jobs beside the timed run hold at most 4 cores (10 without it), no
  memory-heavy job overlaps it (without the cap: the xz and MicroPython suites), it starts 3 s after it is asked for
  (4 preemptions), and dax's pull request ends at 22:38 instead of 18:42.

### What was tricky to build
- The cap has to hold *before* the timed job starts, or a stream of short jobs keeps the host above the cap forever:
  the quieting host takes no new work above the cap while the timed job waits. Because `timing` has rank 0 it is
  considered first in each pass, so the mark is in place before other jobs are placed.

### What warrants a second pair of eyes
- Running jobs above the cap that cannot be preempted are waited for. A `test` or `checkpoint` (never preemptible) can
  delay a timed run by its length; that is the rule the design wrote.

### What should be done in the future
- `quietCores` is 4 until the calibration (phase 5, below) says otherwise.

### Code review instructions
- `git show 7d90234 -- tools/gated/src/scheduler.ts`; then `test/capacity.test.ts` and `sim/scenarios/timing.ts`.
- `cd tools/gated && npm test`; `node sim/run.ts quiet-timing combined-pr`.

### Technical details
- The cap's text in `explain`: "keeps to 4 cores of other work beside the timed jN (k in use)" and "memory-heavy: it
  waits while jN times on uu".

## Step 3: The executor, the server's driver, the client, and their end-to-end test

The pieces that turn the scheduler into a service: an agent per job on a host, a host executor that starts and follows
those agents, the server's driver that joins executors to the scheduler, and `npm run gate -- EVENT` as the client.
A test runs all of it on the laptop with real agents in a temporary host root. Committed as e9a76be.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** phase 4's code, before deploying it.
**Inferred user intent:** see Step 1.
**Commit (code):** e9a76be — "gated phase 4: the remote executor, the server's driver, and npm run gate as its client"

### What I did
- **The job** (`tools/gate/job.ts`, entered as `node tools/gate/agent.ts --job DIR`): runs from the tree under test (so
  its own suites.ts, runners and reporter). Its directory holds job.json, items, results.jsonl, inner.jsonl, log,
  status.json and end.json. It prepares node_modules once per tree (a flock in the tree; `provision()` from the
  host's cache or npm ci), fetches the spec data when the suite needs it, checks the suite's data, and runs the
  runner pinned to the CPUs it was given. A listed suite gets GATED_ITEMS; a suite run whole (no lister, or not
  listed) writes its lines to inner.jsonl and the job writes one line for the suite's one item, judged by
  verdict.ts, with the summed records attached. It registers for reap.ts. SIGTERM stops the runner's group and the
  end says `stopped`. `--list` lists a tree's suites' items (eight listers at a time).
- **The host executor** (`tools/gated/src/hostd.ts`): JSON lines on stdio. It starts each job's agent detached (node's
  `detached`, which is setsid), follows results.jsonl every 300 ms and streams each complete line, sends the end
  once end.json exists (read before the last results, so no line is missed), stops a job by SIGTERM to its process
  group and SIGKILL 10 s later (with the runner groups the job registered), answers `list`, `has` (data paths),
  `trees`, and samples /proc/loadavg every 10 s. When its input ends it keeps its jobs 30 s for a new executor to
  adopt (`hostd.owner`), then stops them. It prunes collected job directories after 3 days and trees unused for a
  day.
- **The server's driver** (`tools/gated/src/remote.ts`): see the file's header. Before submitting it lists the items of
  every suite still at its coarse item, on uu in the request's tree, and recomputes the per-item estimate and
  `preemptible` (the event's policy, once there is more than one item); it asks the hosts which data paths they have.
  It pins each job to cores from the host's list (lock.ts `Cores`), turns the streamed lines into the JobEnd
  (`skip` is a pass; `stopped` only when the scheduler asked, otherwise lost), follows bling's load, holds a host
  whose link dropped at capacity 0 and calls it lost 45 s later, reconciles on a new hello (jobs no longer ours are
  stopped), and writes the snapshot after each change (at most once a second, written whole and renamed) and each
  job's lines to `state/lines/<job>.jsonl`.
- **The server** (`src/server.ts`): a `Backend` interface (Local or Remote); new ops `ledger`, `records`, `requests`;
  a host executor dials in with `{"op":"host","name":…}` as its first line; `--state --hosts --here --lock
  --pidfile` start the deployment, with the executor of `--here` as a child, restarted if it exits.
- **The deployment** (`src/deploy.ts`): `remoteHosts()` from hosts.ts (new fields `timing`, `quietCores`, `shared`,
  `node`), `forward()` (ssh `-L` of uu's socket to a temporary local socket, or `CTK_GATED_SOCKET`), `upload()` (the
  tree's files by rsync into `<root>/gated/trees/<tree>/`, then `.complete`), `server up|down|status|attach HOST`.
- **The client** (`src/cli.ts`, dispatched from gate.ts for an event or a client command): plan, upload (uu, and
  bling when a demand is arm64), submit, wait (a progress line a minute), then judge (`src/verdict.ts`) with the
  client's suites.ts and print one line per suite, a `pr`/`integrate` ledger, and a timed job's neighbours.
  `--suites` filters the plan; `--detach`, `--dry-run`, `--json`. Families without a runner (Csmith) are reported
  and not submitted.
- **The verdict rule** (`src/verdict.ts`): the demand's lines summed per key (or the whole run's records), then
  tools/gate's `judge()`; known failures pass by the counts of a `failuresAllowed` suite; any item without an
  outcome fails the demand, unless the budget deferred it.
- **The old driver**: `npm run gate -- --local quick|affected|full …`; without `--local` the tiers print what to use
  instead and exit 2.
- **Timing's path**: `tools/bench/uu.sh LABEL [bench options…]` is `node tools/gate/gate.ts timing --label LABEL --out
  OUT -- …`; the job's command (`params.argv`, part of its key) builds the benchmarks on a throughput core, then runs
  `tools/uu/timed.sh`. timed.sh keeps its flock as the guard against timed runs outside gated, and now says when
  one holds it.
- **Tests:** `test/remote.test.ts` (a Remote and an in-process Hostd in a temporary root, real agents on a tree whose
  suites.ts is a stub naming `fixtures/items-runner.mjs`'s suites). `suites.ts`: test/tools/gated 82 → 91.

### Why
- Running the tree's own agent keeps today's rule that a branch changing the gate tests its own gate.
- Listing on the server, not the client: the listers need the corpora (`--dir {thirdParty}/…`), which the laptop does
  not have.
- Snapshot over node:sqlite: the scheduler is one object graph that `snapshot()`/`restore()` already serialize and the
  `scheduler-restart` scenario already tests; written whole and renamed, it cannot be half-written. Its size stays
  bounded because `prune()` drops requests and jobs two days after they end. node:sqlite would need a relational
  mapping of the scheduler's maps; it becomes worth it when evidence outlives requests (phase 6, with the 7-day expiry
  and evidence across trees), and then for evidence only. The item lines, which are the bulk, are append-only files
  per job, not in the snapshot.

### What worked
- `test/remote.test.ts`: 3 of 3 (listing, streaming, a whole suite with records, known failures by count, a
  preemption that keeps what it finished, a lost host reconciled when its executor is back).
- `npm test` in tools/gated → `tests 93, pass 93, fail 0`; in tools/gate → `tests 33, pass 33, fail 0`.
- `ps -eo pid,etime,args | grep -E "agent\.ts --(job|list)|items-runner"` after the tests: none left.

### What didn't work
- First run of the remote test: `listed: not listed, it runs whole (the lister exited 13: ^)`, then the next test hung
  until my `timeout 120` (`Promise resolution is still pending but the event loop has already resolved`). By hand,
  `node t/tools/gate/agent.ts --list` printed `Warning: Detected unsettled top-level await at
  file:///tmp/gated-c-scratch/t/tools/gate/agent.ts:384  const job = await import('./job.ts');`. job.ts imported
  helpers from agent.ts, whose evaluation was waiting on that very import: a cycle that never settles. The helpers
  (`provision`, `checkNodeModules`, `errorLine`) moved to `tools/gate/prepare.ts`.
- The preemption test first saw one job: the slow suite (20 × 150 ms) ended before the test request had waited the
  2 s that preemption requires. 400 ms per item fixed it.

### What I learned
- Node's `detached: true` is setsid(2) on Linux: the job leads a session and a process group of its own.

### What was tricky to build
- The order in hostd's poll: check for end.json first, then read the results, so every line written before the end is
  streamed before it.
- A job that ended `stopped` without the scheduler asking (the orphan grace after a lost link) is lost, not stopped:
  otherwise its unfinished items would be reported "no outcome" instead of retried.

### What warrants a second pair of eyes
- The server accepts any argv in a timing request's `params.argv` and runs it on uu. That is today's trust (the gate
  runs any tree's code on uu), but it is now one socket away rather than one ssh away; the socket is only reachable
  as the user on uu.

### What should be done in the future
- Build-once across the per-engine corpus suites (phase 3's note) is not done: it needs a build job whose output the
  engine jobs read; the job directory per job makes a shared build directory a separate decision.

### Code review instructions
- `tools/gate/job.ts`, `tools/gated/src/hostd.ts`, `src/remote.ts`, `src/verdict.ts`, `src/cli.ts`, `src/deploy.ts`.
- `cd tools/gated && node --test test/remote.test.ts`.

### Technical details
- Host layout: see `src/deploy.ts`'s header.

## Step 4: Deployed on uu and bling; a test request, a preemption and a lost host, live

The server went up on uu and bling's executor attached from the laptop. A `test` request of this branch passed on both
hosts in 2:15 with main's counts. A `pr` request of five suites then served as the agreement run (Step 5); while it
ran, a probe `test` preempted one of its jobs, and I stopped bling's executor: bling was lost 45 s later, its queued
items said so in `explain`, and when its executor came back the leftovers were reconciled and the items ran again.
Docs commit: e5ed373.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the brief's live checks: the server up, a `test` request on this tree, a preemption, a
lost host (stop the bling executor).
**Inferred user intent:** see Step 1.
**Commit (code):** e5ed373 — "AGENTS.md and READMEs: tests go through gated; agents send test and checkpoint, the
coordinator pr and integrate"

### What I did
- `npm run -s gate -- server up` → `uu: the code is in ~/ctk-uu/gated/app`, `bling: the code is in
  ~/ctk-arm64/gated/app`, `gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 3714319)`, `uu: executor
  ready (0 job directories, 0 still ours)`.
- `(setsid nohup node tools/gate/gate.ts server attach bling > /tmp/gated-c-scratch/attach-bling.log 2>&1 < /dev/null &)`
  → `bling: executor attached to the server (ssh pid 2885998)`.
- `npm run -s gate -- hosts` →
  `uu (x64): up, executor connected; may use 12 of 12 cores; load 0.15 0.06 0.17 of 32 CPUs, sampled 4 s ago; 4 cores beside a timed run`,
  `bling (arm64): up, executor connected; may use 4 of 4 cores; load 0.12 0.09 0.09 of 20 CPUs, sampled 6 s ago`.
- `npm run -s gate -- test --base 2a09639` (19 demands: three package tests, twelve type-checks, spec/native and bench
  on both architectures): r1, tree fd0c1bf53cd7c781 (2111 files, 7.2 s to uu, 6.4 s to bling), `listed 2 of 2 suites'
  items on uu in 0.6 s`, **PASS after 2:15**, 795 items: test/tools/gate checks-off 32 (1 skipped), test/tools/gated
  91 (2 skipped), spec/native v1 18830 (430 skipped) and v2 52811 (1112 skipped) on uu and on bling, bench 13 for
  each of the 13 builds on both, every type-check ok.
- After the docs commit (a new tree, so nothing from r1's evidence): `npm run -s gate -- pr --base 2a09639 --suites
  spec/native,corpus/c-testsuite/native,realworld/coremark/native,bench,test/apps/wasm --detach` → r21 (8 demands,
  `listed 4 of 4 suites' items on uu in 0.6 s`).
- **Preemption:** `npm run -s gate -- test --base 2a09639 --suites test/tools/gate,test/tools/gated --requester probe
  --detach` → r30. uu had 10 of its 12 cores busy with r21 (the other 2 are the headroom kept for `test`); the first
  probe job took them, the second waited 2 s, and the server log says `stop j27 on uu: preempted for j31 (probe
  test)` (j27: r21's bench @x64). r30: `PASS after 23 s`. bench @x64's 169 items then ran again as a new job (bench
  writes its lines per kernel at the last round, so the stopped job had finished none).
- **A lost host:** `kill -TERM 2885988` (the attach process) at 00:18:18. Server log: `00:18:19 bling: executor gone;
  lost in 45 s unless it is back`, `00:19:04 bling: lost`. `explain r21` then: `spec/native @arm64, 163 items: queued
  63 s, rank 3: bling unreachable` (58 of its 221 items had streamed before the drop and were kept), `bench @arm64, 169
  items: … bling unreachable`, `test/apps/wasm @arm64 … bling unreachable`. On bling, the executor kept its two jobs
  through its 30 s grace and then stopped what was still running: `fd8d59-j28 {"exit":null,"signal":"SIGTERM",…,"stopped":true}`
  (bench); spec/native `fd8d59-j25` had ended in the grace (`exit 0`).
- Re-attached: `bling: executor connected`, `bling: executor ready (2 job directories, 0 still ours)`: the two old
  jobs were stopped and forgotten, and r21's remaining bling items started again.

### Why
- One request for the agreement, the preemption and the loss, to keep uu's and bling's time small. The agreement
  compares counts, which a preemption or a loss must not change.

### What worked
- Everything above, as designed. Listing a suite's items on uu takes 0.6 s once the tree has node_modules.

### What didn't work
- N/A so far (the agreement's verdict is in Step 5).

### What I learned
- A job that ends during the executor's grace, after the server lost its link, is thrown away: spec/native @arm64
  finished all 221 items there, but the server, having called bling lost, ran its 163 unreported items again. Taking
  such a job's results when its executor comes back (if its items are still owed) would save that work.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- bling's executor depends on the laptop running `server attach bling` until bling may reach uu itself (Step 1).

### What should be done in the future
- Harvest the results of jobs that ended while their host was lost, when its executor comes back.

### Code review instructions
- `~/ctk-uu/gated/server.log` on uu has the lines quoted above.

### Technical details
- Job ids on the hosts are `<server id>-<job id>`: `fd8d59-j28`.

## Step 5: Agreement with the old driver on one tree; two client fixes

r21 (Step 4) and the old driver ran the same five suites on the same tree, ca3ad4886bd8173d: the same 37 records with
the same counts, and PASS from both. Two client bugs surfaced on the way and are fixed: `wait ID --json FILE` took FILE
for a request id (c8e2f79), and `status` printed the scheduler's per-item verdict (FAIL, for c-testsuite's one known
failure) where `wait` printed suites.ts's (PASS).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the brief's agreement check: one mid-sized suite set through the new client and through
`--local` on the same tree; compare counts and verdicts.
**Inferred user intent:** see Step 1.
**Commit (code):** c8e2f79 — "gated client: wait ID --json FILE took FILE for a request id"; 8e4519e — "gated client:
status judges an ended request by suites.ts, as wait does"

### What I did
- Through gated: r21, `npm run -s gate -- pr --base 2a09639 --suites
  spec/native,corpus/c-testsuite/native,realworld/coremark/native,bench,test/apps/wasm --detach`, then `npm run -s gate
  -- wait r21 --json /tmp/gated-c-scratch/r21.json`: `PASS pr ctk-029/server (r21) on tree ca3ad4886bd8173d after
  4:33: 1012 items, 1012 run, 0 shared, 0 already proven` (4:33 includes the preemption and bling's loss and return),
  `ledger: 1012 required items: 1011 passed, 1 known failures (suites that allow them)`.
- The old driver on the same tree: the worktree reset to the committed tree (the fix to cli.ts and the diary set aside
  and put back after), `node -e "…treeInfo(process.cwd()).hash"` → `ca3ad4886bd8173d`; then `npm run -s gate -- --local
  full --suites … --no-cache --json /tmp/gated-c-scratch/local.json` → `gate full: PASS: 8 jobs on uu, bling, 37
  records, 144873 passed, 3088 skipped; 3 min 27 s`.
- Compared the two JSON files by (suite, host, runner key) → `records: 37 through gated, 37 through --local; 37 equal; 0
  differ`. Per suite: test/apps/wasm checks-off/on 255 (2 skipped) on uu, 257 on bling; spec/native v1 18830 (430
  skipped), v2 52811 (1112 skipped) on both; c-testsuite native 219 (1 known failure); bench 13 for each of 13 builds on
  both; coremark native 5, ref 5.
- `npm run -s gate -- status r21` said `FAIL after 4.6 min … corpus/c-testsuite engine=native @x64: fail: native/00219`:
  the scheduler's verdict is per item and does not know suites.ts's known failures. `status` now judges an ended
  request by suites.ts as `wait` does and says when the two differ: `PASS after 4.6 min …` / `(by suites.ts; the
  scheduler's item verdict is fail)`.

### Why
- One tree, as the brief asks (the design's "three trees" stays open in tasks.md). The suites cover each runner kind:
  node tests, a listed suite (spec), a corpus with a known failure, a real-world workload and bench, on both
  architectures.

### What worked
- Counts identical; verdicts identical once status judges by suites.ts.

### What didn't work
- `npm run gate -- wait r21 --json /tmp/gated-c-scratch/r21.json` → `gate: no request /tmp/gated-c-scratch/r21.json`
  (exit 2): the id filter kept option values.
- The status mismatch above.

### What I learned
- The wall times are not comparable here: r21 included a preemption and a lost host. Without them the old driver's
  3:27 is a fair figure; gated's r1 (19 demands) took 2:15.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- `status` and `wait` judge with the client's suites.ts, not the tree's; a client in another worktree judges by its own
  expectations. The server could judge with the tree's suites.ts, at the cost of loading tree code into the server.

### What should be done in the future
- Agreement on two more trees (a backend change, an apps/c change) before the old driver is deleted.

### Code review instructions
- `tools/gated/src/cli.ts` (`status`, `waitFor`), `src/verdict.ts`.

### Technical details
- The comparison: `/tmp/gated-c-scratch/{r21,local}.json` (not kept).

## Step 6: Calibrating quietCores; a timing request through gated

`scripts/02-quiet-calibration.sh` timed four clang kernels on uu's reserved CPU alone, beside 4 cores of gate work,
beside 12 (with the memory-heavy torture corpus), and alone again. No condition moved the medians by more than the
machine drifted between the two alone runs, so uu's `quietCores` is now 12, all of gated's cores there (design §10
question 3 answered). A small timed run through the new `tools/bench/uu.sh` worked end to end.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** phase 5's calibration (same small workload alone / at the cap / unconstrained beside a
gate; record the spread; set quietCores; a few minutes of uu; a ticket script), and the timing path live.
**Inferred user intent:** see Step 1.
**Commit (code):** see the commit after this step ("gated phase 5: quietCores 12 on uu, from the calibration").

### What I did
- `ssh manuel@uu.local 'bash -s' -- ~/ctk-uu/gated/trees/ca3ad4886bd8173d < scripts/02-quiet-calibration.sh` (r21's
  tree, which gated had given node_modules). Four `timed.sh` runs of `bench.ts run --workloads
  matmul,jacobi2d,sieve,fib --builds clang --rounds 5`, each 102 s; the load in loops, each in its own process group,
  killed by the script's trap. About 8 minutes of uu in all.
- The table it printed (median per cell, spread over the 5 rounds, ratio to alone):

  | cell | alone | cap (4 cores) | full (12 cores, torture) | alone2 | cap/alone | full/alone | alone2/alone |
  |---|---|---|---|---|---|---|---|
  | matmul | 471.33 ms (1.5%) | 471.23 ms (1.2%) | 470.29 ms (0.6%) | 471.55 ms (4.6%) | 1.000 | 0.998 | 1.000 |
  | jacobi2d | 502.88 ms (0.6%) | 502.05 ms (1.6%) | 502.46 ms (0.5%) | 503.16 ms (2.5%) | 0.998 | 0.999 | 1.001 |
  | sieve | 267.80 ms (5.6%) | 270.91 ms (1.9%) | 265.46 ms (6.5%) | 274.99 ms (9.3%) | 1.012 | 0.991 | 1.027 |
  | fib | 687.32 ms (3.8%) | 701.33 ms (4.9%) | 701.47 ms (3.6%) | 679.89 ms (2.6%) | 1.020 | 1.021 | 0.989 |

- timed.sh's state files: the other reserved CPUs at most 1.1 % busy in any run; the timed CPU at 3790–3797 MHz
  throughout; load at the end of cap 7.93, of full 5.51.
- Checked that the load commands really ran (the load average lagged): `gcc-torture.ts --engines native --jobs 4` for
  15 s → `1701 tests, 1644 for this target; compiling 1644`, `compiled 400/1644`; `spec/main.ts --native --jobs 8` →
  its per-script table.
- `hosts.ts`: uu `quietCores: 4` → `12`, with the reason. uu's README, gated's README and the design doc (§6.3–6.5 "As
  built", §10 question 3) say so. The scenario model keeps 4, to exercise the cap.
- A timing request: `tools/bench/uu.sh ctk029-check --workloads fib,sieve --builds clang --rounds 2` → r36, `PASS …
  after 0:26`, `timed job j37: at its start 0 cores of other work (none), load 8.99 5.75 3.29`, `… at its end 0 cores
  of other work (none), load 8.70 6.00 3.45`, results fetched to `tools/bench/out/results/ctk029-check.*` (fib 688 ms).

### Why
- 12, not 4: the cap costs `pr` latency (the `quiet-timing` scenario: 22:38 instead of 18:42) and bought nothing
  measurable. The reserved L3 group already does the isolating; the 2.5× of 2026-12-07 came at load 37, beyond
  uu's CPUs, which gated (holding uu to 12 cores) does not produce.

### What worked
- The table, the timing request, the neighbours record.

### What didn't work
- `alone2` was not fully alone: another agent (the phase 6 worktree, `gate-gated-d-20261208-003427-5e82`) started an
  old-driver gate on uu at 19:34:27 local, during alone2's last minute (`ps` on uu: six `realworld/realworld.ts all
  {zstd,micropython,xz} … --roundtrip`, under `strace -ff` for its input enforcement). alone2's sieve spread (9.3 %) may
  owe something to it. The same gate was running beside r36: hence load 9 with "0 cores of other work": work outside
  gated, which is exactly what recording the load is for.

### What I learned
- At 12 cores of gate work the reserved CPU's clock stayed within 7 MHz; the 3950X's power budget was not the issue
  at this load.

### What was tricky to build
- The load loops: `set -m` gives each background loop its own process group, so the trap can kill each loop with its
  children (spec's workers, the torture corpus's clang processes) without a broad pkill.

### What warrants a second pair of eyes
- The workload is four kernels of one build. Real-world programs as the timed workload (more memory traffic) were not
  measured; if their numbers wander, rerun the script with `--workloads programs`-style cells and revisit 12.

### What should be done in the future
- Once timed runs only go through gated, timed.sh's flock can go.

### Code review instructions
- `scripts/02-quiet-calibration.sh`; `tools/gate/hosts.ts`.
- Results on uu: `~/ctk-uu/results/ctk029-calib/{alone,cap,full,alone2}.{json,md,csv,state.txt}`.

### Technical details
- A cell's spread is (max − min) / median over its rounds (tools/bench/results.ts).

## Step 7: Teardown; what is left on uu and bling

`npm run -s gate -- server down` → `stopped the server (pid 3714319); its state is in ~/ctk-uu/gated/state`; bling's
attach ended with it (`bling: the server closed the connection`). Both executors kept their 30 s grace and then exited
(`19:39:51 uu=0 bling=0`). No gated process is left on uu, bling or the laptop.

### Evidence and commits
- Branch `ctk-029/server`: 7d90234, e9a76be, e5ed373, c8e2f79, 8e4519e, 52e0d7c, 2aa216d, and this entry's commit.
- Left on uu (user files only, no service): `~/ctk-uu/gated/` — `app/` (tools/gate and tools/gated, 832K), `state/`
  (snapshot and job lines, 744K), `trees/` (three uploaded trees with node_modules, 318M), `jobs/` (880K),
  `server.log`, `server.pid`, `server.lock`, `hostd.owner`; `~/ctk-uu/results/ctk029-calib/` (104K, the calibration).
  On bling: `~/ctk-arm64/gated/` — `app/` (832K), `trees/` (193M), `jobs/` (400K), `hostd.owner`. The executors prune
  jobs after 3 days and trees after a day unused; `rm -rf ~/ctk-uu/gated ~/ctk-arm64/gated` removes it all.

### Noteworthy decisions or failures
- Nothing was installed system-wide; no sudo, no ssh trust changed.

### Remaining requirements and next action
- Phase 6 switches `keyBy` to `'inputs'` (Remote's option) once inputs are enforced; tasks.md lists what else is open.
