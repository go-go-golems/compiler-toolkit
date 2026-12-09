---
Title: Diary
Ticket: CTK-042
Status: active
Topics:
    - gate
    - timing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T20:36:43.459080324-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. The request and the design

The user, verbatim: "can't we have like, 2 timing cpus? out of our 16 cores", and, to the options (a second CPU in the
reserved group; a second group reserved; a second group borrowed): "let's not worry about boost clock, do B".

Read:
- `tools/uu/timed.sh`, `tools/uu/setup.sh` and `tools/bench/uu.sh`;
- uu's host in `.gate.d/01-hosts.ts`, `hostSpec` in `src/deploy.ts`, and the executor's lock watcher;
- the scheduler's `quiet` and `preparing` maps (host to one timed job).

uu's L3 groups, from sysfs:

    cpu15 L3: 12-15,28-31
    cpu11 L3: 8-11,24-27

`~/ctk-uu/env` line 8 pins to `0-11,16-27`.

The job database shows a 20-minute timeout killing every full timed run once (r1379, r1454, r1661, r1672), so the
timeout goes to 60 minutes here as well, as the user had been told.

Branch `ctk-042/two-timing-cpus`, from `ctk-041/elastic` 843353a: CTK-040, CTK-041 and CTK-042 go to `main` in one
pull request, since each needs its gate code deployed before its `pr` gate. The design doc was written before any
code.

## 2. The implementation

**Configuration** (`types.ts`, `config.ts`). A host's `timing` is now `{ cpus: number[] }`; it was `timing: true`. The
loader refuses anything else: `timing is { cpus: [...] }, the CPUs reserved for timed runs, at least one, each once`.

**The timing resource** (`src/deploy.ts`, `hostSpec`). `exclusive.timing` has one unit per timing CPU.

**The executor** (`src/hostd.ts`).
- `timingLocks(cpus, dir)` names the locks. The first CPU's is `.timing.lock`, so trees' older scripts keep working;
  any other's is `.timing.CPU.lock`.
- `watchLock` reports the host measuring while any lock is held.
- A timed host's jobs get `CTK_UU_TIMING_CPUS` in their job file's env.
- The constructor option `timingLock` became `timingLocks`.

**`tools/uu/timed.sh`.** It reads `CTK_UU_TIMING_CPUS` (default `15`), and each CPU's L3 group from
`/sys/devices/system/cpu/cpuN/cache/index3/shared_cpu_list`.
- The throughput set is the online CPUs outside every timing group.
- It takes the first free lock with `flock -n`; with none free, it waits for the first CPU's.
- The idle check and the interference report cover its own group less its CPU, and the state file names the CPU,
  its group and the throughput set.
- The clock probe is now built to a name of its own first, since two runs may build it at once.
- `bash -n` passes. It is not run on the laptop: its re-pin loop would move every process of the laptop's user. It
  is checked on uu after the deployment.

**`tools/uu/setup.sh`.** The env file pins to `0-7,16-23` and exports `CTK_UU_TIMING_CPUS="15 11"`.

**`.gate.d`.**
- uu has `cores` 8, `timing: { cpus: [15, 11] }` and `quietCores: 8`.
- The timed family's `timeout` is 60 (it was 20).
- `npm run gate -- config` loads.

**Tests.** `test/timing.test.ts`, 4 tests:
- `hostSpec` gives 2 units, and the loader refuses `timing: true`, empty lists, duplicates and strings;
- the lock names;
- the executor with two lock files sees a real `flock` on the second one and its release;
- the scheduler runs two timed jobs at once, makes a third wait (`timing on uu is held by j…, j…`), keeps memory-heavy
  work waiting while either measures, and lets the third start when one ends.

**Docs.**
- `tools/uu/README.md`: the reserved groups, the budgets, the timed-run steps, the transition;
- the user guide §7.5, ordering table and introduction;
- `scheduler.md`, `db.md`, `config-api.md` (`timing`, and the example) and the gate README's host table.

**Meanwhile.**
- At 01:38 UTC, with the gate idle, the server was restarted on CTK-041's code (gate code `cd2e0a858c86`).
- The job database migrated to schema 3, and the server loaded the measured use of 41 families.
- CTK-038's timing run r1693 had been cancelled by its agent after waiting 43.9 minutes.

**The full suite.** 252 tests: 251 pass. `same-plans.test.ts` failed on `bench/timed` (`timeoutMin: 60` against 20, and
the timed demand's `timeoutMs: 3600000`). The test now lists this as difference 5, and passes.

## 3. Deployed, and the change to holding a group only while a timed job runs

**Deployed at 01:51 UTC** (gate code `eb1be4c838e4`), after CTK-038's checkpoint r1696 passed and the gate was idle:
`server down`, `tools/uu/setup.sh` (the env file now has `CTK_UU_TIMING_CPUS="15 11"` and pins to `0-7,16-23`), and
`server up`.
- `server down` left the previous server's executors running, reparented to init (pids 1948270 and 1948271). They are
  the design's orphan grace (`ORPHAN_GRACE_MS`, 30 s): they exited on their own, since `hostd.owner` names the new
  executor.
- **Two timed runs at once:** `npm run gate -- timing --label ctk042-two-a --detach -- --workloads fib,sieve --builds
  clang --rounds 2`, and the same with `-b`. They gave r1710 and r1712, which ran as j1711 and j1713 at the same time,
  both PASS after 0:24 and 0:25. Their state files:

      before: load 1.19 3.18 3.31; cpu 15 at 3797 MHz (its group 12 13 14 15 28 29 30 31; throughput CPUs 0,…,7,16,…,23); 2026-12-08T20:52:23-05:00
      other CPUs of CPU 15's group during the run: cpu12 0.3% cpu13 0.0% cpu14 0.1% cpu28 0.1% cpu29 0.5% cpu30 0.0% cpu31 0.1%
      before: load 1.19 3.18 3.31; cpu 11 at 3796 MHz (its group 8 9 10 11 24 25 26 27; throughput CPUs 0,…,7,16,…,23); 2026-12-08T20:52:25-05:00
      other CPUs of CPU 11's group during the run: cpu10 0.0% cpu24 0.0% … cpu9 0.0%

  The same build measured fib at 676 ms on CPU 15 and 693 ms on CPU 11, and sieve at 268 and 269 ms (2 rounds).
- **Main merged in.** `origin/main` (PR #35) was merged into the branch (8418f75). One conflict, in
  `same-plans.test.ts`: both sides had added a difference 4. CTK-032's keeps that number, and CTK-041's and CTK-042's
  become 5 and 6. 252 of 252.
- **The final `pr` gate** was submitted on that tree as r1714.

**The user, then:** "why do I only have 8 cores allocatable now? even if no timing job is running?" Option B reserves
the groups permanently. To the answer: "can we now do it that we block a timing cpu only when a timing job is
scheduled? that way we have 16, until a timing job comes which would then block a cpu?", and "ok, implement C".

The design doc gained §0 and §3.6, and §3.2–3.4 were amended, before the code. r1714 runs on: it checks B and gives
CTK-041's measurements, and nobody waits for uu. The `pr` gate runs again on the final tree.

## 4. A timing group held only while its run runs

**Configuration.** A host's `timing` takes `holds`, the cores each timed run takes from the host's capacity while it
runs. The loader refuses a `holds` that is not a whole number from 1, or whose total over the timing CPUs exceeds the
host's cores. uu has `cores` 16, `timing: { cpus: [15, 11], holds: 4 }` and `quietCores: 16`. `hostSpec` passes the
hold to the scheduler as `timingHolds`.

**Scheduler.**
- `cap(h)` is the cores, or the limit, less `timingHolds` for each timed job running there.
- `quietCap(h, starting)` is the smaller of `quietCores` and that capacity. A timed job about to start counts its own
  hold; a running one, which `quietDown` also quiets for when it starts measuring, is already counted.
- `held(name)` feeds `hosts`, which says `(timed runs hold 4)`.

**Executor.**
- `l3Group(cpu, sys)` reads `cache/index3/shared_cpu_list`, and `withoutHeld(cpus, held)` takes those CPUs out of a
  job's list.
- At a job's start, the job file's `cpus` leaves out the groups whose lock is held then (`heldGroups()`). This applies
  only on a host whose runs hold their groups.

**`timed.sh`.** `away()` lists the online CPUs outside the groups whose lock is held now. It compares the lock files'
inodes with the FLOCK lines of `/proc/locks`, skipping waiters' `->` lines. `repin` computes it on each pass.

Tried on the laptop: the functions extracted into a script with fake groups, and real `flock`s in a temporary home.

    none held: 0,1,2,3,4,5,6,7
    second held: 0,2,3,4,6,7
    both held: 0,2,4,6

The full script is not run on the laptop, since its re-pin would move every process of the user.

**Tests.** `test/timing.test.ts` has 7 tests:
- holds in the configuration;
- `l3Group` and `withoutHeld`;
- `heldGroups` with a real lock, on a host that holds and on one that doesn't;
- the scheduler at 16 → 12 → 8 → 16 cores. A fourth 4-core job waits beside the run. A second run waits, with
  `waiting for uu to quiet: 12 cores of other work running, at most 8 beside a timed run`, until a job ends.

The lock tests now kill the holder's process group: killing `flock` left its `sleep` holding the lock, and the older
test took 30 s. It now takes 0.2 s.

**Docs.** `tools/uu/README.md`, the user guide (§7.5, the introduction, the headroom row), `scheduler.md` (a new row,
"What does a timed run take from the gate?"), `config-api.md`, `db.md`, the gate README, and `AGENTS.md`'s sentence on
timed runs.

## 5. The final tree deployed, checked live, and its `pr` gate

**r1714**, the `pr` gate on the tree with fixed reservations (8418f75), passed:

    PASS  pr ctk-042/two-timing-cpus (r1714) on tree aeedcd0c16b5755a after 26:13: 5989 items, 5989 run, 0 shared, 0 already proven

**Deployment.** At 02:24 UTC the server was restarted on 83b96dc, once CTK-038's `test` requests had ended: r1769
PASS, and r1778 FAIL in its own `test/import.test.ts`, a committed V8 bytecode listing against a fresh capture. Two
jobs submitted just before the restart were carried over (`2 job directories, 2 still ours`). `hosts` then said
`may use 16 of 16 cores`. `setup.sh` was not rerun: the env file is unchanged.

**Checked live.** I ran `npm run gate -- timing --label ctk042-hold --detach -- --workloads fib,sieve --builds clang
--rounds 3`, which became r1805.
- While it ran, `hosts` said `uu (x64): … may use 12 of 16 cores (timed runs hold 4), 5.86 charged`; after it, 16 of 16.
- Its state file shows the other agents' work, about 6 cores of it, moved off CPU 15's group only, and the group
  idle:

      before: load 6.30 5.89 6.73; cpu 15 at 3795 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,4,5,6,7,8,9,10,11,16,17,18,19,20,21,22,23,24,25,26,27); 2026-12-08T21:24:24-05:00
      other CPUs of CPU 15's group during the run: cpu12 0.6% cpu13 0.6% cpu14 0.7% cpu28 0.2% cpu29 0.2% cpu30 0.4% cpu31 0.2%
      cpu 15 clock: 3795 MHz before, 3791 MHz after

**The final `pr` gate:** r1828, on 83b96dc.

## 6. PR #36's review fix merged in, r1884, PR #36 merged, and main merged in

- **PR #36's fix merged in.** Codex's review of PR #36 led to 1e62d68 (CTK-037 diary). The live server runs this branch,
  and PR #36's own gate code cannot write the database's current schema, so its `pr` gate could not run on its tree
  alone: `gate: pr: this branch changes tools/gate and the server runs other gate code 758b6adcb362; this tree's is
  dc1d6fc66874`. Instead, ctk-037/gate-db was merged into this branch (40407a8), which contains all of PR #36.
  r1828, on the tree before that merge, was cancelled after 7.5 minutes. The server was redeployed on 40407a8 once
  CTK-038's checkpoint r1807 had passed.
- **r1884, the `pr` gate on 40407a8:**

      PASS  pr ctk-042/two-timing-cpus (r1884) on tree f041386fd83914cc after 18:45: 5989 items, 5224 run, 0 shared, 765 already proven

- **The user merged PR #36** (94188c8, with 1e62d68).
- **Main merged in.** Main had also gained PR #37 (CTK-038, apps/js) and PR #38 (CTK-039). One conflict, in
  `same-plans.test.ts`: both sides had added a difference 5. CTK-038's keeps it, and CTK-041's and CTK-042's become 6
  and 7.
- **apps/js's test script** gains `${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS}`. It was the only workspace
  without it. Its tests pass with `CTK_TEST_JOBS=2`: 156 pass, 0 fail, in both modes.
- **A flaky test.** In the merged tree's first full run, `remote: an elastic job runs its items in batches…` failed with
  `alone on the host: its most`, `1 !== 4`. The executor in that test reports the laptop's real CPU pressure, which
  another agent's tests had pushed to `some avg10=61.96` (`/proc/pressure/cpu`), past the 20 % at which grants pause.
  The test is about batches, so it now passes a policy with the pressure guard out of reach (`pressureHigh: 2`);
  `elastic.test.ts` tests the guard itself. It then passed 3 times in a row at 62 %. The full suite: 256 of 256.

## 7. The final `pr` gate and the pull request

r1939, the `pr` gate on 309d12f (main merged in):

    PASS  pr ctk-042/two-timing-cpus (r1939) on tree 1c671223dbd61c75 after 27:36: 5991 items, 5991 run, 0 shared, 0 already proven

Nothing counted as already proven: main's merge changed the inputs of every item. The gate accepted the request
without a redeploy, since the merge changed no gate code.

The pull request is go-go-golems/compiler-toolkit#42, with CTK-040, CTK-041 and CTK-042.

**After the PR.**
- The vault agent found a duplicated phrase in `scheduler.md` ("A calibration a calibration found"), from my §4 edit.
  It is fixed in 8dfa5f4.
- PR #42's description said the runner rereads its allowance "before each batch". The job reads it every half second,
  so the description now says that. `gh pr edit` failed on GitHub's Projects (classic) deprecation, so the body went
  through `gh api -X PATCH repos/go-go-golems/compiler-toolkit/pulls/42 -F body=@…`.
- The doc fix changed the tree, so the `pr` gate ran again:

      PASS  pr ctk-042/two-timing-cpus (r2096) on tree 143e14897a396c58 after 12:41: 5991 items, 2089 run, 0 shared, 3902 already proven

## 8. Codex's review of PR #42, and main merged in again

The user: "Address code review issues: https://github.com/go-go-golems/compiler-toolkit/pull/42", then "resolve
conflicts as well, reply to comments when done".

Codex reviewed 309d12f and left two findings.

1. **P1, "Isolate benchmark work directories before allowing concurrent runs"** (`.gate.d/01-hosts.ts`). This is
   right. Two timed runs of the same tree share the tree's directory on uu, `~/ctk-uu/gated/trees/<hash>`, and both
   built and ran in its `tools/bench/out`. `tools/bench/bench.ts` writes its kernels, program builds, program run
   directories and results only under `--work`.
   - The fix: the timing family's command (`.gate.d/50-campaigns.ts`) takes `{work}`, the job's own directory. It
     passes `$work/bench` to both `bench.ts build` and `bench.ts run`. `job.ts` already replaces `{work}` in a command
     job's argv, and removes the directory when the job ends.
   - The shared helpers bench calls, such as `buildWasiHost`, already write to a temporary name and rename, because
     tests run them in parallel processes.
   - Trees from before this commit carry the old command.
   - Test: `timing: the repository's timed command builds and runs in the job's own {work}`. It runs the repository's
     command with a stand-in `node` and `timed.sh`. Against the old command it fails with `The input did not match the
     regular expression / tools\/bench\/bench\.ts build --work \/jobs\/j1\/work\/bench --workloads fib$/`.
   - Docs: `{work}` for timing families in `config-api.md` and the user guide.
2. **P2, "Reset the maximum worker grant for each continuation"** (`src/scheduler.ts`). This is right too.
   `continueJob` spread the old job into the new one, `workersMost` included, and `tryStart` keeps the larger of that
   and the new grant. So a continuation's measured use was divided by the old job's grant.
   - The fix: `continueJob` clears `workers` and `workersMost`.
   - Test: `elastic: a continuation's most workers are its own`. A job grows to 6 workers and is preempted under
     pressure; its continuation starts with 1. Against the old code it fails with `6 !== 1`.

Both fixes are in commit 2df330e. The gate's tests: 258 of 258.

**Main merged in.** Main had gained PRs #39, #40 and #41 (CTK-JS-001 and 002, the JS plan). One conflict, in
`same-plans.test.ts`: main added a sentence to difference 5 (apps/js's package ladder, `ladder/js`), and both were
kept. Every workspace's test script still passes `CTK_TEST_JOBS`. The gate's tests: 258 of 258.

**The `pr` gate on df25cc3**, after redeploying the server on that tree (the review fix changed the scheduler):

    PASS  pr ctk-042/two-timing-cpus (r2144) on tree af6ae2340f0a51f3 after 53:41: 6005 items, 6005 run, 0 shared, 0 already proven

It took 53:41, against about 30 minutes expected.
- **What ran beside it.** CTK-JS agents' requests ran at the same time: r2203 (`pr`), and r2213, r2254 and r2290
  (checkpoints, which rank above a `pr`).
- **Why the real-world jobs waited.** r2144's last real-world jobs (xz, zstd) waited 30 to 40 minutes for cores. Their
  waiting reason was `waiting for 0.89 cores on uu (charged 0.89, given 2, as measured) (and 2 kept for test work)`.
- **uu was booked, not busy.** From `host_samples`, in ten-minute steps:

  | from (UTC) | busy threads (of 32) | charged | CPU pressure |
  |---|---|---|---|
  | 04:06 | 20.8 | 13.8 | 1 % |
  | 04:10 | 16.9 | 13.2 | 0 % |
  | 04:20 | 15.7 | 13.5 | 0 % |
  | 04:30 | 17.1 | 13.4 | 0 % |
  | 04:40 | 11.0 | 12.3 | 0 % |

  The jobs were charged about 13.4 of the 14 cores they may take (2 kept for `test` work). Only 16 to 21 of the 32
  hardware threads were busy, and CPU pressure stayed at 0 to 1 %. The charge, 1.1 × a suite's 90th-percentile
  threads, is the 90th percentile of every job at once, which they rarely reach together. A finding to tune later: for
  example, admit beyond the charges while CPU pressure is low, or charge nearer the mean.

PR #42's description has the gate line; both review comments have replies.
