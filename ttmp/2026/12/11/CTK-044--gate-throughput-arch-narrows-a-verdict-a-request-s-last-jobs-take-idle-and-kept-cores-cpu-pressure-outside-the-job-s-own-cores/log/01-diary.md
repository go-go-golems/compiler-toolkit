---
Title: Diary
Ticket: CTK-044
Status: active
Topics:
    - gate
    - scheduler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "CTK-044's diary: gate throughput (--arch narrows, kept cores lent, elastic growth, CPU pressure on the gate's CPUs)"
LastUpdated: 2026-12-11T18:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — the request, the reading, the evidence (2026-12-11)

### The request

From the coordinator's brief (the user's words quoted verbatim there):

> The user, 2026-12-11, asked "what is taking time right now, how could we speed it up do you think?". I found the
> following, proposed fixes, and the user answered "cancel and repace and use the new gate. drop bisect entirely. do 2.
> 3. 4." Items 2–4 are this ticket.
> - **(2) `--arch x64` doesn't narrow a verdict event.** Agents asked for x64-only narrowed checkpoints, but every suite
>   with an arm64 host also ran on bling. Example: CTK-JS-018 Track 1's r4068 ran test/apps/js on bling for 37 min.
>   Several agents reported it ("`--arch` does not narrow a verdict event"). Make `--arch` narrow `test` and
>   `checkpoint` the way `--suites` does, recorded in the verdict ("narrowed to x64"). Decide whether `pr` and
>   `integrate` refuse it. They are the full verdicts; I recommend refusing, as `--also` is refused there.
> - **(3) A nearly finished request waits behind reserved and idle cores.** r4084 (CTK-JS-018 Track 2's checkpoint)
>   waited 13.4 min for 4 cores on uu while uu "may use 8 of 16 cores (timing holds 8)" had only 4 charged. `explain`
>   said: "waiting for 4 cores on uu (and 2 kept for test work)". Also, elastic jobs (test/apps/js: "4–16 workers, 4
>   now") can't grow while anything waits, so the slowest part of every checkpoint runs at its least: 23 min on uu, 37
>   min on bling. Design how a request's last jobs (its critical path) get priority:
>   - they may use the cores kept for test work when nothing else is ready to use them;
>   - an elastic job that is its request's last running job may grow, using cores no waiting job can start on.
>   Keep fairness between requests (CTK-040/041's rules). Measure with the gate's job database (`npm run gate -- db …`,
>   docs/db.md): how much core time was idle while jobs waited, over the last day, before and after (replay/simulation
>   if the gate has one: `tools/gate/sim/`).
> - **(4) CPU pressure on bling comes from the gate's own job.** I checked: bling showed "CPU pressure 46 %; overcommit
>   paused by CPU pressure", while the only processes using CPU were one test/apps/js job's 4 workers (node), each with
>   an `strace -ff --seccomp-bpf -e trace=%file` tracer and node children, pinned to the job's 4 cores. Load was about 7
>   of 20 CPUs. So the pressure that pauses overcommit is the job's own oversubscription of its cpuset, and the gate
>   holds itself back. Fix how pressure is read (e.g. per cgroup/cpuset of the gate's jobs vs the rest, or pressure
>   outside the job's own cores, or the job's runnable count against its grant). Also measure what the `strace` file
>   tracing costs on a heavy test file, and decide whether it should run on every test or only when needed.

Rules from the brief: break compatibility where it makes the design cleaner, list every break; minimal test burden:
the gate's own tests, and a checkpoint narrowed to `--suites test/tools/gate,typecheck/tools/gate` (x86-64 only once
(2) works). Worktree `compiler-toolkit-wt/gate-044`, branch `ctk-044/gate-throughput` from origin/main 7238e1e.

### Reading

AGENTS.md; tools/gate/docs/scheduler.md, db.md; tools/uu/README.md; .gate.d/01-hosts.ts, 90-events.ts; src/plan.ts
(all), src/cli.ts (submitEvent, submitPlanned), src/scheduler.ts (hosts, predict, extrasAllowed, resize, headroom,
schedule, tryStart, preempt), src/policy.ts, src/remote.ts (start: `float`, follow), src/hostd.ts (sample, resize),
src/usage.ts (HostCpu, readHostSignals), lock.ts (Cores), enforce.ts (traceArgv), job.ts (batches' `most`),
test/elastic.test.ts, test/sched-helpers.ts; CTK-040's design §3.5 (jobs float); CTK-043's ticket layout.

### The gate when I started (17:20 local)

`npm run gate -- status --all` and `hosts` (excerpt):

```text
SUPERSEDED by r4089 after 16.7 min  checkpoint ctk-js-018/track-2 on 29b0b0ee9f0acf59 (r4084)
  31 items run, 254 already proven, 174 not run (superseded); about 27.0 min of job time not spent
  j4069 test/apps/js @x64, 174 items, 4 cores, 4–16 workers, 4 now (batches of 1), 1597 s, for js-018t1
  j4082 bench/timed @x64, 1 items, timing slot 11, 0 cores, 459 s, for js-018t1
  j4017 bench/timed @x64, 1 items, timing slot 15, 0 cores, 458 s, for js-017i
  j4096 stress/js-gc @x64, 30 items, 2 cores, 2–30 workers, 2 now (batches of 1), 30 s, for js-018t2
bling (arm64): up, executor connected; may use 10 of 10 cores, 4.4 charged; load 8.27 7.37 7.96 of 20 CPUs, sampled 2 s ago; CPU pressure 57 %; 79.6 of 121.7 GiB free; overcommit paused by CPU pressure
  j4088 test/apps/js @arm64, 65 items, 4 cores, 4–16 workers, 4 now (batches of 1) (charged 4.4), 46 s, for js-018t1
```

bling, again: one job, 4 workers, pressure 57 %, paused.

### Ticket

```text
$ docmgr ticket create --ticket CTK-044 --title "Gate throughput: --arch narrows a verdict, a request's last jobs take idle and kept cores, CPU pressure outside the job's own cores" --topics gate,scheduler
created CTK-044 at ttmp/2026/12/11/CTK-044--gate-throughput-…
$ docmgr doc add --ticket CTK-044 --doc-type log --title "Diary"
$ docmgr doc add --ticket CTK-044 --doc-type design-doc --title "Gate throughput design"
```

### The evidence: the job database

`npm run gate -- db pull /tmp/…/scratchpad/db/before.db` → "70.7 MiB, a copy of the server's database".

The measure, `scripts/01-idle-while-waiting.ts` (node:sqlite on the copy): per 10-s host sample, capacity = cores, less
the last "may use N" limit in the server's log, less 4 per running bench/timed job on uu; idle = capacity − charged;
summed over the samples in which a job of the host's arch waited with a `cores` reason (block_spans).

```text
$ node scripts/01-idle-while-waiting.ts before.db --since 24
window 2026-12-10 22:22 .. 2026-12-11 22:22 UTC (24.0 h)
uu: 5.36 of 23.98 h with a job waiting for cores (66.41 job-hours of waiting); idle (uncharged) capacity meanwhile 12.57 core-hours, of which 12.41 when the smallest waiting job's own need fit (0 with the cores kept for test work); idle hardware 16.9 core-hours; 5.36 h in which a wait named the cores kept for test work
bling: 1.38 of 21.85 h with a job waiting for cores (6.98 job-hours of waiting); idle (uncharged) capacity meanwhile 2.1 core-hours, of which 1.07 when the smallest waiting job's own need fit (0.03 with the cores kept for test work); idle hardware 3.56 core-hours; 1.36 h in which a wait named the cores kept for test work
```

So on uu all of the idle-while-waiting capacity was the kept cores' doing.

r4084's jobs (`job_requests` ⋈ `jobs`):

```text
j4085|test/apps/js|x64||4|||||16.716||waiting for 4 cores on uu (and 2 kept for test work); the jobs holding them have run past their estimates
j4086|typecheck/apps/js|x64|uu|1|1|1.0||11.91|11.95|11.91|waiting for 1 cores on uu (and 2 kept for test work), free in about 66 s
j4087|stress/js-gc|x64|uu|2|2|2.0|2|3.3e-05|11.91|3.3e-05|
```

j4085's block spans: 9.6 min "uu keeps to 8 cores of other work beside the timed j4011 (6 in use)" (two timed items
held 8 cores), then 4.8 min "waiting for 4 cores on uu (and 2 kept for test work)"; uu's samples meanwhile: charged 6
then 4 of 16 (8 held).

Requests over the day by event: checkpoint 20 (9 jobs on average), integrate 1 (89), test 2 (9), timing 86 (2). Kept-core
waits (`why LIKE '%kept for test work%'`) by event: checkpoint x64 43.1 job-hours over 15 requests, integrate x64 22.3,
checkpoint arm64 4.1, integrate arm64 2.6. By whether the waiting job was its request's last queued job: x64 0.51 of 65
job-hours; 1-2 other queued 1.42; 3+ others 63.5. By whether it was its request's longest queued job: x64 5.7 of 65.
These decided the design's lending rule (§4.1): lending only to a request's last job, or only to its longest, would
have recovered little.

bling's last samples: busy_gate 4.0 of 10, cpu_some 0.55-0.57, one job running, charged 4.4: the job's own processes.

### Findings in the code

- `headroom()` keeps `floor(0.17 × cores)` from every job of a rank worse than `test` (forRankAtMost 1), unless it is
  preemptible at fill ranks; `windowMs: 0` means always.
- `resize()`: any waiting job on the host stops growth; one blocked for cores or memory makes every elastic job give
  its extras back "until the waiting job fits", even when it never fits.
- `remote.ts start`: `float = overcommit && !shared`: bling's jobs are pinned (`taskset -c` of `Cores.take(width)`),
  and `job.ts` caps a batched job at `cpuCount(j.cpus)` batches: on bling an elastic job could never exceed its start.
- `usage.ts readHostSignals`: `/proc/pressure/cpu` `some avg10`, the whole host.
- Both hosts have `/proc/schedstat` (bling: version 17, kernel 7.0.0-1019-nvidia; uu: version 15, 6.5.0-41), whose
  per-CPU eighth field is run-queue wait in ns.

### The strace measurement, started

`scripts/02-strace-cost.sh` on uu (copy of gated's tree a45705e83e70023c to ~/ctk-uu/ctk044-strace, apps/js
`test/interp.test.ts` checks-on, 3 rounds plain and traced interleaved, pinned by the env file to CPUs 0-7,16-23),
running in the background.

## Step 2 — `--arch` narrows test and checkpoint (commit 6f68e4b)

`plan.ts`: `--arch A` keeps only architecture A's demands at every event but `timing` (where it stays the timed run's
architecture), campaigns included; a note names what it leaves out; `pr` and `integrate` refuse it. `cli.ts` records it
in the request (`selection.arch`); `render.ts narrowed()` gives "narrowed to x64" / "narrowed to --suites a on x64",
used by `status`, the verdict (`wait`) and `status --head` (where it is "not the event's whole plan").

```text
$ npm run -s gate -- plan checkpoint --base origin/main --changed apps/js/src/x.ts --arch x64
  …
  --arch x64 leaves out test/apps/js @arm64, ladder/js @arm64, bench-js @arm64, stress/js-gc @arm64, bench-js-programs @arm64
$ npm run -s gate -- plan pr --changed apps/js/src/x.ts --arch x64
gate: --arch: pr is a verdict on every architecture the change reaches; narrow a test or a checkpoint instead
```

Tests: plan.test.ts (narrowing at test and checkpoint, the note, refusal at pr and integrate), cli.test.ts (status,
verdict, status --head). One existing expectation changed: status --head's note for a `--suites` request now reads
"narrowed to --suites …". `node --test test/plan.test.ts test/cli.test.ts`: pass 42, fail 0. (The worktree had no
node_modules: `npm install` at the root first; `npx tsc` without it printed "This is not the tsc command you are
looking for".)

## Step 3 — the kept cores and elastic growth

### First attempt: lend to the head of the queue, whatever its rank

`headroom()` returns 0 for a job of the request at the head of its architecture's queue while no job of rank ≤ 1
(using gate cores) is queued. Seven tests failed, among them four scenarios:

```text
✖ scenario waiting-on-an-answer   'none of them waits for a core'
✖ scenario sweep-yields           'with spare cores and no preemption bo does not wait, but the sweep …'
✖ scenario sick-host              '9 jobs died on uu in all …' (expected ≤ 8)
✖ scenario one-at-a-time          'the first of each starts at once, though the pull request has uu busy'
✖ spare cores: long work leaves a sixth of a large host free for urgent work   6 !== 5
```

Each had a `pr`, `integrate` or `sweep` borrowing the kept cores. In one-at-a-time, the pr's sixth job
(realworld-rt/zstd) started in them at 0:00; when ivy's timed run quieted uu to 4 cores, it was one of the two jobs
left, so gus's checkpoint (the board job) waited 7:10 instead of 0:03 (traced with a small script over `sched.log` and
`sim.runs`, against 7238e1e's scheduler).

### Second: a test takes them back

A job that starts in lent cores is marked `borrowed`, and `preempt()` lets a job of rank ≤ `headroom.forRankAtMost`
stop it as it stops preemptible work. Without that, a borrower that cannot be stopped makes a test wait for its end.

### Third: lent only to work urgent work does not stop

Restricting to `!j.preemptible` still lent to the pr in the sim: a suite of one unlisted item is never preemptible
(catalogue.ts: `preemptible` only when `f.items.length > 1`). The rule became the policy's rank:
`baseRank(j) < preempt.victimsRankAtLeast` (3), so checkpoints are lent the cores and pr, integrate, sweep and campaign
are not; and only with preemption on. All scenarios then held; the C9 message test was rewritten so that a waiting test
keeps the cores kept, and two tests were added (lending and take-back; give-back only for a job that then starts, and
growth into what no waiting job can start on).

### resize()

Before: any queued ready job on the host stopped growth, and a job blocked for cores or memory took every extra back
"until it fits" even when it never fit. Now (scheduler.ts `resize`, `atLeast`): of the jobs blocked for this host's cores
or memory, the first that would fit with every extra at its least gets workers back; if one would fit already (held by a
reservation), nothing changes; if none would fit even then, the elastic jobs grow, a request's last job first.
Growth leaves "fits with every extra back" unchanged, so the two rules do not oscillate.

`node --test test/scheduler.test.ts …elastic …overcommit …capacity …timing …scenarios`: pass 108 before the last
fixes, then all.

## Step 4 — placement and pressure (commit 98a5797, with step 3)

- remote.ts `start`: `float = overcommit.enabled` (was `&& !shared`).
- usage.ts `parseSchedstat`, `RunWait`, `readSchedstat`: per-CPU run_delay (the eighth number of each `cpuN` line;
  bling version 17 and uu version 15 both), the mean over the gate's CPUs of min(1, Δwait/Δt).
- hostd.ts `sample()`: `cpuWait` over the host's `cores` less the CPUs of held timing groups; `cpuSome` (PSI) beside.
- scheduler.ts `HostSignals.cpuWait` pauses; `cpuSome` is shown. db.ts schema 4 `host_samples.cpu_wait`; db-cli's hourly
  report `cpu_wait_pct`, `psi_pct`; `hosts`: "CPU wait N % on the gate's CPUs (host PSI M %)".

A failure on the full run: `npm test` in tools/gate → "pass 282, fail 1": the remote test "waited 60 s for the sample
written". My added PSI-only sample and the next one had the same `Date.now()`, and `host_samples` keeps one row per
(server, host, at): the second was ignored. The test now gives the first `Date.now() - 1`; three runs of
overcommit.test.ts pass.

## Step 5 — the strace cost (scripts/02-strace-cost.sh, on uu)

The first run stopped after one round: `grep -E '^# (pass|fail) '` matched nothing (node's spec reporter prints
`ℹ pass`), and under `set -o pipefail` the pipeline's status ended the script. Fixed to `ℹ` and `|| true`.

`test/interp.test.ts`, checks on, 5 rounds interleaved, load 12-16 on uu, pinned to CPUs 0-7,16-23:

```text
round 1 plain: wall 41.66s user 53.71s sys 1.75s   traced: wall 45.84s user 58.63s sys 3.21s; trace files 21, 99026 bytes
round 2 plain: wall 45.55s user 59.33s sys 2.17s   traced: wall 44.99s user 58.80s sys 2.86s
round 3 plain: wall 42.00s user 54.13s sys 2.06s   traced: wall 41.02s user 53.20s sys 1.97s
round 4 plain: wall 42.97s user 54.55s sys 2.23s   traced: wall 42.69s user 56.51s sys 2.62s
round 5 plain: wall 44.15s user 56.62s sys 2.45s   traced: wall 37.91s user 49.50s sys 2.08s
```

Means: wall 43.27 s plain, 42.49 s traced; user+sys 57.8 s and 57.9 s.

`test/generic-programs-native.test.ts` (compiles and runs native programs: many processes), checks off:

```text
round 1 plain: wall 34.63s user 54.51s sys 3.26s   traced: wall 36.04s user 55.58s sys 3.60s; trace files 81, 632353 bytes
round 2 plain: wall 32.12s user 49.44s sys 3.14s   traced: wall 32.04s user 49.10s sys 3.99s
round 3 plain: wall 29.42s user 47.02s sys 2.53s   traced: wall 29.61s user 46.36s sys 3.13s
round 4 plain: wall 53.47s user 79.34s sys 5.25s   traced: wall 58.35s user 85.11s sys 6.50s   (load 17-19)
```

(round 5 still running when written.) The tracer costs within the noise of a loaded uu in wall time and user time, and
adds about 0.4-1.2 s of system time per run (more file system calls stop in the kernel's seccomp filter). Decision:
keep tracing every suite's job. The cost is not measurable against uu's own variation, and it is what makes a job's
passes evidence other trees reuse (an unenforced job's passes prove nothing for anyone else: docs/scheduler.md,
"Evidence across trees").

A side finding: the gate's own items of these files took far longer than these runs (interp.test.ts checks-on: 147 s
mean in the gate's items over 3 days, 42 s here; generic-programs-native checks-off: 49 s against 29-35 s). The tracer
does not explain it. Candidates: four batches of one file each and other jobs on the same 32 CPUs (SMT siblings),
whereas these runs had CPUs 0-7,16-23 with uu at load 12-16. Not pursued in this ticket.

## Step 6 — the simulation, before and after (scripts/03-sim-idle-while-waiting.ts)

The scenarios with the working tree's scheduler (98a5797) and with 7238e1e's (copied over src/scheduler.ts, then
restored); idle = host cores less the cores of the runs on it, summed while a job of its architecture waited for cores
or memory:

| scenario | uu idle while waiting, before → after | requests' mean time, before → after |
|---|---|---|
| phase-4c (a recorded day) | 57.9 → 24.4 core-min | 6.96 → 6.76 min (tests 5.50 → 5.23, checkpoints 8.68 → 8.39) |
| merge-day | 124.4 → 112.6 core-min | 4.59 → 4.66 min (pr 13.21 → 11.82, checkpoints 3.84 → 4.44, campaign 20.0 → 25.1) |
| waiting-on-an-answer, combined-pr, arm64-bottleneck | unchanged | unchanged |
| wide-job | 17.7 → 17.6 | 6.34 → 6.33 |

merge-day's checkpoints are slower: its 35 tests take lent cores back from checkpoint jobs, which then run their
remaining items again. The simulation has no elastic jobs and no measured charges, so it shows only the lending.

merge-day, by request (scripts' trace of `sched.log` and `sim.runs`): 17 starts in lent cores, 2 of them stopped by
tests (1.1 min of work lost); checkpoints before → after: bo 3.10 → 3.10, ada 2.40 → 2.40, cy 3.26 → 2.93, bo
3.12 → 3.05, ada 4.08 → 2.56, dax 7.05 → 12.58. dax's request is two 7-minute zstd jobs: one started at once in lent
cores, the other waited 6.7 min "waiting for 2 cores on uu, free in about 22 s" behind work that took the cores freed
meanwhile (its one preemption request had been spent: `preemptAsked` is asked once per job). Before, both started
together.

## Step 7 — the narrowed checkpoint, the pull request

```text
$ npm run gate -- checkpoint --base 7238e1e --suites test/tools/gate,typecheck/tools/gate --also test/apps/wasm --arch x64 --detach
checkpoint ctk-044/gate-throughput for gate-044 on tree a5aa6479f8d5449c (HEAD 98a5797 + changes): 3 demands, 3 items before listing
  required    test/tools/gate                     x64
  required    typecheck/tools/gate                x64
  required    test/apps/wasm                      x64
  --arch x64 leaves out test/apps/wasm @arm64
  the server runs gate code 783920a009b1; this tree's tools/gate is 2ac74053558b: its scheduler and executors are not this tree's
uu: copied 3643 files of tree a5aa6479f8d5449c in 9.8 s
submitted r4105: checkpoint ctk-044/gate-throughput: 94 items, expected about 10 min (measured times)
$ npm run gate -- wait r4105
PASS  checkpoint ctk-044/gate-throughput (r4105) on tree a5aa6479f8d5449c after 3:13: 94 items, 94 run, 0 shared, 0 already proven
  narrowed to --suites test/tools/gate,typecheck/tools/gate on x64: part of checkpoint's plan
pass  test/tools/gate @x64                 uu        checks-off 278 (5 skipped)
pass  typecheck/tools/gate @x64            uu        ok 1
pass  test/apps/wasm @x64                  uu        checks-on 288 (2 skipped), checks-off 288 (2 skipped)
```

`test/apps/wasm` (the cheapest suite on both architectures) shows `--arch`: its arm64 half was left out, and the tree was
copied to uu only. While it ran, `hosts` listed bling with "0 charged" and none of its jobs. (That `hosts` was printed by
this client against the old server, which still sends the host's PSI as `pressure`: the new label "CPU wait" was the
old figure until the deploy.) The tree's tools/gate is 98a5797's; later commits change only ttmp/.

PR #71: https://github.com/go-go-golems/compiler-toolkit/pull/71. CI run 48893139465 queued.

The deploy waits for a quiet gate: at 17:53 `status --all` listed CTK-JS-018's checkpoints r4068 and r4089 active.

## Step 8 — the deployment (18:43 local) and what bling did

The poll (`status --all` every minute) saw 2 active requests from 17:55, 1 from 18:41, none at 18:43. Then:

```text
$ npm run gate -- db pull …/before2.db          (72.3 MiB)
$ npm run gate -- status --all | grep -cE '^(ACTIVE|RUNNING|QUEUED)'
0
$ npm run gate -- server down
stopped the server (pid 2395355); its state is in ~/ctk-uu/gated/state
$ npm run gate -- server up
uu: the code and deploy.json (config 701d623eac9c096c) are in ~/ctk-uu/gated/app
bling: the code and deploy.json (config 701d623eac9c096c) are in ~/ctk-arm64/gated/app
2026-12-11T23:44:05.859Z gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 3309780, gate code 2ac74053558b)
2026-12-11T23:44:06.055Z uu: executor ready (0 job directories, 0 still ours)
2026-12-11T23:44:06.289Z bling: executor ready (0 job directories, 0 still ours)
```

r4123 (`test --suites test/apps/wasm --also test/apps/wasm --arch arm64`): PASS after 0:38 on bling, 290 + 290. It
started at 10 workers (nobody waited); bling's line, sampled with `hosts` and `/proc/pressure/cpu` every 13 s:

```text
18:44:47 bling: may use 10 of 10 cores, 10 charged; CPU wait 17 % on the gate's CPUs (host PSI 7 %)   j4124 … 10 now
18:45:01 bling: 4.33 charged; CPU wait 61 % on the gate's CPUs (host PSI 28 %); overcommit paused by CPU pressure   … 4 now
18:45:40 bling: 0 charged; CPU wait 0 % (host PSI 5 %)
```

r4125 (`test --suites test/apps/js --also test/apps/js --arch arm64`), the brief's workload, sampled every ~27 s:

```text
18:47:52 | CPU wait 0 % (host PSI 0 %); 84.1 | 10 cores, 4–16 workers, 10 now
18:48:19 | CPU wait 57 % (host PSI 35 %); 73.0; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:48:45 | CPU wait 37 % (host PSI 25 %); 71.5; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:49:12 | CPU wait 6 % (host PSI 7 %); 76.1 | 10 cores, 4–16 workers, 10 now
18:49:39 | CPU wait 55 % (host PSI 29 %); 69.8; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:50:06 | CPU wait 48 % (host PSI 29 %); 72.6; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:50:34 | CPU wait 27 % (host PSI 21 %); 73.0; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:51:01 | CPU wait 23 % (host PSI 15 %); 72.0; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:51:28 | CPU wait 4 % (host PSI 6 %); 75.0 | 10 cores, 4–16 workers, 10 now
18:51:55 | CPU wait 59 % (host PSI 31 %); 69.8; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:52:22 | CPU wait 46 % (host PSI 27 %); 69.0; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:52:48 | CPU wait 35 % (host PSI 22 %); 66.9; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
18:53:15 | CPU wait 28 % (host PSI 18 %); 70.2; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now
```

It flapped: grown to 10 whenever the pause lifted, 55-59 % CPU wait at a load of 12-13, back to 4, three cycles in
five minutes; each shrink stops batches (job.ts, after 60 s over its grant) that then run again. Its model (u.threads
from bling's last jobs) was a thread a worker, measured while pinned to 4 CPUs, and `predict()` caps a charge at the
host's cores, so 10 workers at 1.1 each read as 10, which fits. I cancelled r4125 and added the damping (commit
3111d6c): when CPU pressure takes an elastic job's extras back, its `workersCeiling` becomes one less than the grant it
had. Test: elastic.test.ts, four pressure cycles on a 4-core host give grants 3, 2, 1, 1. `npm test` in tools/gate:
284 pass. Redeployed at 18:55 (status --all: 0 active; gate code 45541a11bc1f).

Final-tree checkpoint r4127 (`checkpoint --base 7238e1e --suites test/tools/gate,typecheck/tools/gate --arch x64`):
PASS after 0:57, test/tools/gate checks-off 279 (5 skipped), typecheck ok, on uu.

r4130, the same apps/js arm64 request on the damped gate:

```text
18:56:10 | CPU wait 0 % (host PSI 0 %); 84.1 | 10 cores, 4–16 workers, 10 now
18:56:36 | CPU wait 69 % (host PSI 37 %); 73.5; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:57:03 | CPU wait 55 % (host PSI 32 %); 69.7; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:57:29 | CPU wait 36 % (host PSI 25 %); 71.2; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:57:56 | CPU wait 40 % (host PSI 22 %); 70.4; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:58:22 | CPU wait 15 % (host PSI 12 %); 71.3; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:58:48 | CPU wait 10 % (host PSI 8 %); 72.4; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:59:15 | CPU wait 32 % (host PSI 18 %); 70.9; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
18:59:42 | CPU wait 25 % (host PSI 17 %); 69.9; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
19:00:08 | CPU wait 23 % (host PSI 15 %); 69.0; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
19:00:35 | CPU wait 19 % (host PSI 10 %); 69.6 | 8 cores, 4–16 workers, 8 now (charged 8.8)
19:01:02 | CPU wait 20 % (host PSI 12 %); 71.5; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
19:01:28 | CPU wait 21 % (host PSI 13 %); 67.6; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
19:01:55 | CPU wait 11 % (host PSI 9 %); 75.6; overcommit paused by CPU pressure | 4 cores, 4–16 workers, 4 now (charged 4.4)
19:02:21 | CPU wait 12 % (host PSI 8 %); 73.1 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:02:48 | CPU wait 9 % (host PSI 7 %); 73.0 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:03:14 | CPU wait 7 % (host PSI 5 %); 73.1 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:03:40 | CPU wait 7 % (host PSI 5 %); 76.1 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:04:07 | CPU wait 8 % (host PSI 5 %); 74.9 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:04:33 | CPU wait 6 % (host PSI 4 %); 73.1 | 7 cores, 4–16 workers, 7 now (charged 7.7)
19:05:00 | CPU wait 7 % (host PSI 4 %); 76.0 | 7 cores, 4–16 workers, 7 now (charged 7.7)
```

Two pauses (10, then 8 workers), then 7 workers, charged 7.7, CPU wait 6-9 %, no pause. Before this ticket the same
suite ran at 4 workers pinned to 4 CPUs for 37 min (r4068's j4070), paused by the host's PSI at 46-57 %.

CI: run 48893139465 (be96a6e) success; 48893242733 (2342d0f) success (gb-firmware, test).

## Step 9 — results

r4130: PASS after 18:17, 160 items run (10 already proven), checks-on 541 (14 skipped), checks-off 648. Its job j4131
used 7.93 cores on average (`cpu_ms / run_ms`), p90 9.54 threads, 18.3 min; the same suite's earlier bling jobs
(j4037, j4049, j4070, j4111) used 3.91-3.99 and the full ones ran 25-40 min. After 19:04 the samples show 7 workers at
6-18 % CPU wait, a pause at 19:08:58 (20 %) → 6 workers, another at 19:12:30 (21 %) → 5: the ceiling only comes down.

Live measure since the deployment (`db pull …/after.db`; scripts/01 `--since 0.51`): 0 h with a job waiting on either
host. The four requests since 23:44 UTC were all this ticket's (`requests.requester = gate-044`). The live "after" needs
a day of other agents' traffic.

## Step 10: redeploy for CTK-JS-018's integrate

The coordinator: "Deploy now, if `npm run gate -- status --all` shows nothing active. I'm about to start CTK-JS-018's full `integrate` verdict (2 h), and it should run on the new gate." #71's code reached main through PR #75 (main 16787a1); `git diff --quiet origin/main HEAD -- tools/gate .gate.d` printed SAME-AS-MAIN, so this branch deploys main's gate.

`npm run gate -- hosts` before: uu and bling up, executors connected, 0 charged, CPU wait 0 %. `status --all` listed no running or queued request. Then `server down` / `server up`:

```
stopped the server (pid 3313058); its state is in ~/ctk-uu/gated/state
uu: the code and deploy.json (config 701d623eac9c096c) are in ~/ctk-uu/gated/app
bling: the code and deploy.json (config 701d623eac9c096c) are in ~/ctk-arm64/gated/app
2026-12-12T00:32:27.911Z gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 3324090, gate code 45541a11bc1f)
2026-12-12T00:32:28.104Z uu: executor ready (0 job directories, 0 still ours)
2026-12-12T00:32:28.326Z bling: executor ready (0 job directories, 0 still ours)
```
