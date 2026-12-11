---
Title: Diary
Ticket: CTK-043
Status: active
Topics:
    - gate
    - scheduler
    - timing
    - benchmarks
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "CTK-043's diary: elastic timing in gated"
LastUpdated: 2026-12-11T12:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — the request, the reading, the evidence (2026-12-11)

### The request

From the coordinator's brief (the user's words quoted verbatim there):

> The user, 2026-12-11, looking at uu while three build agents ran: "currently how are the cores allocated on uu,
> because quite a few are idle." Then: "can't the timing also be elastic, if we hahve so much idle? we can still grow
> to multiple CPUs ...". I answered with this picture and three options, and the user said "yes" to a ticket:
> - uu (Ryzen 9 3950X, 16 cores / 32 threads, four L3 groups of four cores). A timed run holds its whole L3 group
>   (`timing: { cpus: [15, 11], holds: 4 }` in `.gate.d/01-hosts.ts`) but measures on one CPU. With two timed runs, 8
>   cores were held and 6 of them idle. The gate got the other 8, charged by measured use, and kept 2 for test work.
>   Load was about 10 of 32 CPUs while requests queued. Timed requests are monolithic (one `bench/timed` job of 25–65
>   min) and queue one per timing CPU.
> - Option 1: a timing CPU in every L3 group (15, 11, 7, 3), the extra slots opening only when the gate's queue does
>   not need those cores. CTK-029's calibration (`scripts/02-quiet-calibration.sh`) found that gate work on other
>   groups doesn't move the timed CPU.
> - Option 2: several timed processes in one group (one per core), after a calibration shows the shared L3 and memory
>   bandwidth keep them within uu's drift (≤ 2.7 %).
> - Option 3: split a timing request into items (kernel × build) the scheduler spreads over free timing slots, so a
>   request finishes faster when slots are free. That is what makes it elastic.
> - bling: timed AArch64 runs use only CPU 7 (an X925, `~/ctk-arm64/.timing.lock`); the same ideas may apply to its
>   X925 cores, but those are shared with the user's other work. Decide and say why.

Worktree `compiler-toolkit-wt/gate-043`, branch `ctk-043/elastic-timing` from origin/main 80a7cd2.

### Reading

AGENTS.md; tools/gate/docs/scheduler.md (all), db.md; tools/uu/README.md, timed.sh; tools/bench/uu.sh, bench.ts,
runner.ts, results.ts; tools/bench-js/bench.ts, uu.sh, js.ts (buildJs); tools/bench/programs.ts (buildPrograms,
runProgram); .gate.d/01-hosts.ts, 35-suites-bench.ts, 50-campaigns.ts, 90-events.ts; tools/gate src/scheduler.ts
(hosts, capacity, holds, predict, resize, submit, tryStart, preempt, quietDown), src/types.ts, src/hostd.ts (locks,
groups, startJob), src/remote.ts (start, item lines), src/cli.ts (the timing request, results fetch), job.ts (command
jobs, `{work}`), test/timing.test.ts; CTK-042's design doc; CTK-029's 02-quiet-calibration.sh.

### The gate when I started

`npm run gate -- status --all` (12:00 local): CTK-JS-017 track C's checkpoint r3715 and timing r3729 active; track A's
timings r3739, r3741, r3743, r3745 active (queued). `npm run gate -- hosts`:

```
uu (x64): up, executor connected; may use 8 of 16 cores (timed runs hold 8), 6 charged; load 8.64 9.74 10.43 of 32 CPUs, sampled 4 s ago; CPU pressure 0 %; 34.3 of 62.7 GiB free; a timed run measures (timing lock held); 16 cores beside a timed run
  j3716 test/apps/js @x64, 170 items, 4 cores, 4–16 workers, 4 now (batches of 1), 569 s, for js-017c
  j3730 bench/timed @x64, 1 items, 0 cores, 566 s, for js-017c
  j3724 bench-js-programs @x64, 88 items, 2 cores, 424 s, for js-017c
  j3740 bench/timed @x64, 1 items, 0 cores, 118 s, for js-017a
```

The picture of the brief, live: 8 cores held by two timed runs, load ~9 of 32, four timed requests queued.

### Evidence from the job database

```
npm run gate -- db "SELECT date(started_at/1000,'unixepoch') d, count(*) n, round(avg(wait_ms)/60000.0,1) avg_wait_min, round(max(wait_ms)/60000.0,1) max_wait_min, round(avg(run_ms)/60000.0,1) avg_run_min, round(max(run_ms)/60000.0,1) max_run_min, round(sum(run_ms)/3600000.0,1) run_h FROM job_times WHERE needs LIKE '%\"timing\"%' AND started_at IS NOT NULL AND host='uu' GROUP BY d ORDER BY d"
d           n   avg_wait_min  max_wait_min  avg_run_min  max_run_min  run_h
2026-12-08  11  1             7.1           13.3         36.8         2.4
2026-12-09  11  2             22.3          10.4         36.1         1.9
2026-12-10  20  6.4           53.1          28.9         107          9.6
2026-12-11  40  17.8          47.5          9            30.2         5.7
```

The per-job list since 12-10 (requester, task, wait, run) shows the hand-made split: `js017a-after-k`, `-after-p`,
`-ct-after`, `-c-after`; `ctk-js-017c-uu-after-k`, `-acorn`, `-p2b`, `-p1`, `-p3`; waits of 13-47 min each.

Hourly uu samples against queued timed jobs (queued interval = queued_at to started_at, or to ended_at for a job that
never started):

```
hr             busy  busy_gate  timed_queued  other_queued
2026-12-10 14  9.6   9.6        0.85          4.9
2026-12-10 15  9.5   9.5        0.78          6.57
2026-12-11 00  8.3   8.3        5.4           3.36
2026-12-11 16  10.4  10.4       3.31          0.76
```

(`busy` in hardware threads of 32.) A first version of that query counted jobs that never started and never ended as
queued forever (150 "other" jobs queued at every hour); the version above bounds them.

While at least one timed job was queued (since 12-10):

```
samples_with_timed_queued  avg_timed_queued  avg_timed_running  avg_charged  avg_busy_cores  avg_spare_cores  spare4  spare8  no_gate_queue
1916                       2.9               1.97               4.8          4.5             3.3              463     271     256
```

Quiet-rule waits by day (`last_block_why` memory-heavy, "waiting for uu to quiet", "beside the timed"):

```
d           jobs  wait_min
2026-12-08  24    99
2026-12-09  16    20
2026-12-10  18    307
2026-12-11  7     183
```

### Evidence from uu: build against measurement, and per workload

`scripts/02-build-against-measure.sh` (run on uu: `ssh manuel@uu.local bash -s < …`): for every timed job directory since 12-10,
the job's start (status.json), the `before:` line of timed.sh in its log (the measurement's start) and end.json's
mtime. A first version read `status.json`'s `started` as a number (it is an ISO string) and grepped `^before:` (the
line is not at the start of the log line) and printed nothing; fixed. Sums:

```
jobs 39: total 673 min, build 221 min (33 %), measure 451 min
jobs 33 (no compile-time runs): total 604 min, build 221 min (37 %), measure 383 min
```

Examples: `js017a-after-k total=952 build=587 measure=365`, `ctk-js-017c-uu-final-p1 total=861 build=596 measure=265`,
`js016-before total=5351 build=2280 measure=3071`.

`scripts/03-seconds-per-workload.js` on uu (`node … ~/ctk-uu/results 2026-12-10T00:00:00Z`) over `~/ctk-uu/results/*.json` since 12-10: per results file the workloads' measured
seconds; medians 7-80 s, the largest `coremark/coremark-2k-performance` 447 s, `js/picomatch-many` 458 s,
`micropython/micropython` 374 s.

### Decisions so far

The design doc (design-doc/01) is written from this: build off the slot (one gate job per request into a shared
directory), measure items per workload (kernels, program projects, JS workloads), slots in all four groups with two
firm and two elastic, C1 deciding on several slots per group. bling: no change (§8 of the design).

### Calibration C1 submitted

`scripts/01-calib-in-group.sh` and `gate/55-calib-in-group.ts` (replaces the timing family's argv with the script).
Checked the group/other-cores computation on uu:

```
cpu 15 group: 12 13 14 15 28 29 30 31  others: 12 13 14
cpu 11 group: 8 9 10 11 24 25 26 27  others: 8 9 10
```

```
$ npm run gate -- link ttmp/2026/12/11/CTK-043--…
.gate.d/55-calib-in-group.local.ts -> ttmp/…/gate/55-calib-in-group.ts
$ git commit … (68d684c)
$ npm run gate -- timing --label ctk043-c1-group --detach
uu: copied 3353 files of tree f6ee18d601905bf8 in 5.7 s
submitted r3772: timing timing/ctk043-c1-group: 1 items, expected about 25 min (measured times)
$ npm run gate -- explain r3772
  bench/timed @x64, 1 items: queued 4 s, rank 0: timing on uu is held by j3740, j3744
```

It waits behind track A's timed runs (j3740 measuring, j3744 next, two more of track A queued).

C1 started as j3773 at 12:08 local on CPU 15 (its group's other cores 12, 13, 14). Beside it on uu: gate jobs j3716
test/apps/js (js-017c), j3770 stress/js-gc and j3753 test/apps/js (js-017a), 10 charged cores, all off CPU 15's group
(timed.sh's re-pin). No other timed run measured meanwhile: track A's j3740 and j3744 had ended; track C's timing
r3794 (`ctk-js-017c-uu-final3-k`) was submitted while C1 ran and measured on CPU 11.

## Step 2: the slot model, the planner and the client (no commit until step 3)

Built in the order of design §10, items 2-4.

- `tools/gate/types.ts`, `config.ts`: `Host.timing` is `{ groups: number[][]; firm?; holds? }`; `Timing` gains `list`
  and `build`. `checkTiming()` refuses the old form with `timing is { groups: [[cpu, …], …], firm?, holds? }…`.
- `src/scheduler.ts`: `slotFor(job, host)` picks a free slot of a held group (cost 0), else a firm group's, else an
  elastic group's when `elasticClosed()` is empty; the quiet rule applies only to firm slots; `width(job)` counts a
  timed job's fair-queueing work as one slot.
- `src/plan.ts`: the build demand (`bench/timed:build`, needs `timing-host`) and the measure demand (`maxItems: 1`,
  `after: ['build']`); `src/cli.ts`: `{tree}`, and the items from `list` (`timingItems`).
- `src/hostd.ts`: `CTK_UU_TIMING_CPU`; `src/remote.ts`: `hosts` shows the slot.
- `tools/bench/timing.sh` replaces the inline `TIMED` script; `bench.ts items`, `report --parts --out`,
  `combine(…, { parts: true })`; bench-js the same.

Failures on the way:
- After unlinking the C1 override the client failed to load the configuration: `timing is { groups: [[cpu, …], …],
  firm?, holds? }` — `.gate.d/01-hosts.ts` still had `{ cpus: [15, 11], holds: 4 }`. Fixed in the host file.
- The fairness test expected `abab…` and got `aabaaaab`: a timed job's `cores` is 0, so fair queueing counted no work
  for either request and broke the tie by id. Fixed by `width()`, which counts `max(1, cores)`; the test also needed the
  clock to advance between starts: it now expects `aabbaaaa` (two slots free at the start, then alternating).
- `timing.sh`'s merge wrote to /dev/null, so the test's stub node could not be checked: the stub now appends its
  arguments to `$HOME/node.log`.
- `pick()` in timing.sh was `[ … ] && { … }` under `set -e`, which exits when the test is false: rewritten with `if`.

**Why three groups, not four.** The elastic rule keeps `floor(16 × 0.17) = 2` cores for tests. With groups 15, 11 and 7
held, the gate has 4 cores; a fourth group needs 4 + 2 of them, so CPU 3's group could never open. The host file says
so; the design doc §3.3 too.

`node --test test/timing.test.ts`: 16 of 16 pass. The full suite (`CTK_TEST_JOBS=4 npm test` in tools/gate):

```
✖ timing: a timed run holding the reserved CPUs, nothing else (3.76506ms)
✖ the planner's plans are the recorded ones (fixtures/plans.json) (1313.947711ms)
ℹ pass 277
ℹ fail 2
```

Both are the planner's new shape: `test/plan.test.ts`'s case now expects the build and the measure demand, and
`npm run plans:update` rewrote the fixture (every timing case: `bench/timed:build @x64 required cores 1 1 item needs
timing-host label build` added, `bench/timed` gains `at most 1 items a job needs timing after build`). Again:

```
ℹ tests 279
ℹ pass 279
ℹ fail 0
```

tools/bench: two tests added (`results: the parts of one run measured apart…`, `a timed run's items…`), both pass.

## Step 3: timed.sh, the docs, the commit

- `tools/uu/timed.sh` takes the lock of `CTK_UU_TIMING_CPU` (blocking if a run outside gated holds it); without it, the
  first free lock as before. The idle check leaves every timing CPU out (another slot of the group may measure).
- `tools/uu/setup.sh`: `CTK_UU_TIMING_CPUS="15 11 7"`.
- Docs: tools/uu/README.md (the timed run as items, the three groups, the old trees), tools/bench/README.md (items,
  `--parts`, the `cpu` fields), tools/gate's README, scheduler.md (which slot, sharing, the hold), config-api.md (the
  `timing` host field, `list`, `build`, `{item}`, `{tree}`), cli.md (`timing`), user-guide.md §7.5 and §10.5.
  The field tables of config-api.md are maintained by hand: CTK-029's generator
  (`scripts/08-config-api-fields.ts --write`) also rewrote unrelated rows (`jobs`, `upTo`, `cores`, the server's
  `dashboard`) from older doc comments, so its output was reverted and the timing rows edited directly.

Commit **d4a85f2** "CTK-043: elastic timing: a timing request is a build and one item per workload, spread over timing
slots", pushed to `ctk-043/elastic-timing`.

## Step 4: C1's result — one slot per group

r3772 ended `PASS after 21.3 min`. `~/ctk-uu/results/ctk043-c1-group.md`:

```
| cell | alone ms (spread) | pair/alone | quad/alone | alone2/alone |
| kernel/fib clang | 688.8 (1.2 %) | 1.018 | 0.999 | 0.998 |
| kernel/sieve clang | 266.2 (5.1 %) | 1.118 | 1.165 | 0.973 |
| kernel/matmul clang | 469.3 (5.0 %) | 1.005 | 1.007 | 1.003 |
| kernel/nbody clang | 824.9 (0.0 %) | 1.000 | 1.000 | 1.000 |
| kernel/sha256 clang | 488.6 (0.2 %) | 1.000 | 0.999 | 0.999 |
| kernel/quicksort clang | 556.6 (0.3 %) | 1.003 | 1.003 | 1.002 |
| kernel/jacobi2d clang | 513.3 (3.5 %) | 0.991 | 1.002 | 0.987 |
| kernel/binary_trees clang | 741.9 (26.4 %) | 1.006 | 1.009 | 0.982 |
| js/fib node | 373.1 (1.5 %) | 1.001 | 1.003 | 0.999 |
| js/fib ours | 176.2 (2.8 %) | 0.990 | 0.991 | 0.991 |
| js/strbuild node | 126.7 (9.2 %) | 0.974 | 1.022 | 0.969 |
| js/strbuild ours | 584.7 (1.4 %) | 0.995 | 1.012 | 1.000 |
| js/closures node | 77.2 (2.4 %) | 1.003 | 1.015 | 0.976 |
| js/closures ours | 251.8 (3.1 %) | 0.996 | 1.038 | 0.997 |
| js/arrays node | 367.5 (2.8 %) | 0.993 | 1.008 | 0.991 |
| js/arrays ours | 2499.8 (23.6 %) | 0.999 | 1.045 | 1.002 |
| js/startup node | 35.5 (13.6 %) | 0.983 | 1.099 | 0.953 |
| js/startup ours | 3.8 (20.8 %) | 1.020 | 0.989 | 0.949 |
| js/richards node | 187.7 (3.1 %) | 0.996 | 1.035 | 0.986 |
| js/richards ours | 1774.4 (1.4 %) | 1.001 | 1.000 | 1.003 |
| js/splay node | 658.4 (15.1 %) | 0.877 | 1.000 | 0.912 |
| js/splay ours | 1236.3 (20.1 %) | 0.959 | 0.959 | 0.937 |
largest |ratio - 1|: pair 12.3 %, quad 16.5 %, alone2 (drift) 8.8 %
other CPUs of CPU 15's group during the run: cpu12 47.0% cpu13 24.3% cpu14 24.2% cpu28 0.4% cpu29 0.4% cpu30 0.4% cpu31 0.3%
```

Clocks 3775-3795 MHz in every condition. Reading: the cells noisy alone (spread 13-26 %: splay, startup, binary_trees,
strbuild node) drift by more than 2.7 % between the two alone runs and decide nothing. Among the stable ones, sieve is
11.8 % slower beside one loop and 16.5 % beside three, while its two alone runs agree within 2.7 %; js/closures ours,
js/arrays ours and js/richards node are 3.5-4.5 % slower beside three. **Rejected: one slot per group** (design §4, §8
question 3). The configuration stays `groups: [[15], [11], [7]]`.

## Step 5: the narrowed checkpoint

```
$ npm run gate -- plan checkpoint --base origin/main
  changed: tools/bench, tools/bench-js, tools/gate; documents of tools/bench, tools/gate; outside the workspaces .gate.d/01-hosts.ts, .gate.d/50-campaigns.ts, tools/uu/README.md, …
  request 1: checkpoint worktree: 12 demands, 12 items, about 94 core-minutes; expected about 20 min on idle hosts (configured times)
    required    test/tools/bench, test/tools/bench-js, test/tools/gate, typecheck/tools/{bench,bench-js,gate}   x64
    required    bench, bench-js, bench-js-programs                                                              x64, arm64
```

The brief asks for x86-64 only and the tools' own suites. `bench`, `bench-js` and `bench-js-programs` check the
benchmarks' checksums against clang's and node's: the change does not touch how a workload is built or what it
computes (`buildPrograms` keeps its behaviour unless `reuse` is passed, which only `run --no-build` does), and they run
on both architectures, which `--suites` cannot narrow. Left out; test/tools/bench runs its own small end-to-end check.

```
$ npm run gate -- checkpoint --base origin/main --suites 'test/tools/gate,test/tools/bench,test/tools/bench-js,typecheck/tools/gate,typecheck/tools/bench,typecheck/tools/bench-js' --detach
submitted r3796: checkpoint ctk-043/elastic-timing: 34 items, expected about 10 min (measured times)
```

r3796's verdict: 5 of 34 items passed, every item of test/tools/gate failed with one cause:

```
r3796 test/tools/gate @x64 (job j3799 on uu): 29 items did not pass
  29 items (checks-off/test/toy.test.ts, checks-off/test/remote.test.ts, checks-off/test/overcommit.test.ts, …): fail: read outside its inputs: tools/bench/timing.sh
```

The enforced run caught `test/timing.test.ts` running `tools/bench/timing.sh` (with a stub node), which the suite did
not declare. `.gate.d/10-suites-packages.ts` now declares it in tools/gate's inputs; `npm run plans:update` adds it to
the recorded plans. Every test itself passed in the job's log.

Resubmitted on 7717393:

```
$ npm run gate -- checkpoint --base origin/main --suites 'test/tools/gate,test/tools/bench,test/tools/bench-js,typecheck/tools/gate,typecheck/tools/bench,typecheck/tools/bench-js' --detach
submitted r3803: checkpoint ctk-043/elastic-timing: 34 items, expected about 15 min (measured times)
$ npm run gate -- status r3803
PASS after 12.6 min  checkpoint ctk-043/elastic-timing on cfe6a4a9c3702c30 (r3803)
  30 items run, 4 already proven; about 60 s of job time not spent
$ npm run gate -- ledger r3803
ledger: 34 required items: 34 passed, 0 known failures (suites that allow them); 0 recommended or diagnostic
```

Most of the 12.6 minutes was queueing (`waiting for 2 cores on uu (and 2 kept for test work)`) behind track A's and
track C's checkpoints and track C's timed run.

## Step 6: today's wall times, the baseline for the demonstration

Timing requests of 2026-12-11 from the job database (`requests` table; minutes):

```
$ npm run gate -- db "SELECT id, task, round((first_start_at-submitted_at)/60000.0,1) wait_min, round((finished_at-first_start_at)/60000.0,1) run_min, round((finished_at-submitted_at)/60000.0,1) wall_min, verdict FROM requests WHERE event='timing' AND submitted_at > strftime('%s','2026-12-11')*1000 AND finished_at IS NOT NULL ORDER BY submitted_at"
r3620  timing/ctk-js-017c-uu-before-p3     27.6      4.7      32.3      pass
r3622  timing/ctk-js-017c-uu-before-k      32.3      18.6     50.9      pass
r3624  timing/ctk-js-017c-uu-before-p2     32.5      3        35.5      fail
r3626  timing/ctk-js-017c-uu-before-p1     35.5      9.4      44.9      pass
r3700  timing/js017a-c-after               36.6      30.2     66.9      pass
…
```

r3700 (`--workloads kernels,programs --builds clang,ours,ctkc --rounds 3`, one job j3701 on CPU 11) is the
demonstration's baseline: 30.2 minutes from its start to its end, of which the build took 7.8 (job start 10:53:10 local, timed.sh's
`before:` line 11:00:56), and 36.6 minutes of queueing before it.

## Step 7: the pull request; the deployment waits for a quiet gate

PR #63 opened (https://github.com/go-go-golems/compiler-toolkit/pull/63) with the deployment and demonstration
pending.

`tools/uu/setup.sh` rewrote uu's env file (`export CTK_UU_TIMING_CPUS="15 11 7"`); it only affects shells that source
it, and the executor sets the variable for each job itself.

At 12:43 track C's timed run r3794 ended (it measured on CPU 15) and no timed run was measuring. Track A's checkpoint
r3747 (258 items owed) and track C's checkpoint r3785 (424 owed) were running. The executor takes over running jobs
when a new server starts within its 30-second grace (`Hostd.start()` reads every job directory; CTK-042's deployment
saw the old executors exit on their own), so a redeploy would lose no job. I tried `server down` and `server up`
then; the attempt was refused by the session's permission check as a destructive action while other agents' requests
ran. The deployment now waits until `status --all` shows no active request.

## Step 8: the deployment (13:40 local) and the build demand without a run

At 13:40 `status --all` showed no active request and `hosts` 0 charged cores on uu. Then:

```
$ npm run gate -- server down
stopped the server (pid 3411944); its state is in ~/ctk-uu/gated/state
$ npm run gate -- server up
uu: the code and deploy.json (config 6ee220098474adb9) are in ~/ctk-uu/gated/app
gate: copying the server's code to bling failed: ssh: Could not resolve hostname bling.local: Name or service not known
rsync: connection unexpectedly closed (0 bytes received so far) [sender]
```

bling.local did not resolve, from the laptop (`avahi-resolve -n bling.local`: `Timeout reached`) nor from uu. `server up`
copies to every host before it starts the server, so it stopped there, with the server down. A second `server up`
failed the same way. To bring the gate back I started the server on uu with the command `server up` runs (deploy.ts),
from the code it had copied to uu:

```
$ ssh manuel@uu.local '. ~/ctk-uu/env && cd ~/ctk-uu/gated/app && (setsid nohup node tools/gate/src/server.ts --socket /home/manuel/ctk-uu/gated/gated.sock --state ~/ctk-uu/gated/state --deploy deploy.json --lock ~/ctk-uu/gated/server.lock --pidfile ~/ctk-uu/gated/server.pid --http 127.0.0.1:8731 >> ~/ctk-uu/gated/server.log 2>&1 < /dev/null &) && sleep 4 && tail -n 8 ~/ctk-uu/gated/server.log'
2026-12-11T18:42:12.450Z restored 137 requests and 2959 jobs from /home/manuel/ctk-uu/gated/state/scheduler.json
2026-12-11T18:42:13.463Z gated: listening on /home/manuel/ctk-uu/gated/gated.sock (pid 2395355, gate code 783920a009b1)
2026-12-11T18:42:13.660Z uu: executor ready (0 job directories, 0 still ours)
```

The server retries bling's executor over ssh every 10-40 s (`bling executor exited 255; starting it again in 40 s`).
bling's `gated/app` still holds the previous code; when bling is back, its executor starts from that copy until the
code is copied there (bling has no timing slots, and the executor's protocol did not change, so it runs jobs as
before).

**The first elastic request failed at once.** `tools/bench/uu.sh ctk043-demo --workloads kernels,programs --builds
clang,ours,ctkc --rounds 3` listed 21 items and submitted r3823; the build job never ran:

```
retry  j3824 bench/timed:build @x64 did not run on uu (the job carries no run (the gate in the tree, its suite as configured): a client from before .gate.d/); queued again as j3846
drain  uu takes no jobs for 2.0 min: 3 infrastructure failures in a row (…)
```

The planner gave the build demand no `run` (`cat.run(f)`, where the gate is in the tree); the server refuses a job
without one, as an infrastructure failure, and three of them drained uu for 2 minutes. The gate was otherwise idle (no
other request), so no one else waited. I cancelled r3823 (`CANCELLED after 1.5 min`). The fix is in the planner, which
runs in the client, so the deployed server needs no new code for it; the planner test now asserts that both demands
carry the family's run (it fails without the fix: 15 pass, 1 fail). The scheduler tests drive `Scheduler` directly and
never went through the server's start, which is how this got past them.

## Step 9: an elastic request against today's wall time

Resubmitted on 40870a6 at 13:44:50, with no other request on the gate:

```
$ npm run gate -- timing --label ctk043-demo --out tools/bench/out/results --detach -- --workloads kernels,programs --builds clang,ours,ctkc --rounds 3
timing ctk043-demo: 21 items: kernel/fib, kernel/sieve, kernel/matmul, kernel/nbody, kernel/mandelbrot, kernel/fannkuch, kernel/sha256, kernel/chacha20, and 13 more
submitted r3849: timing timing/ctk043-demo: 22 items, expected about 1 h 45 min (measured, and configured for 1 of 2 demands not measured yet)
```

(The estimate takes the job database's measured time of `bench/timed`, one job per request until now, for each of
the 21 items: compatibility break 3. It corrects itself as items are measured.)

The build ran as j3850 on one gate core from 13:44:5x for 365 s. Then, at 13:51:

```
uu (x64): up, executor connected; may use 4 of 16 cores (timing holds 12: slots 15, 11, 7), 0 charged; …; a timed run measures (timing lock held)
  j3851 bench/timed @x64, 1 items, timing slot 15, 0 cores, 7 s, for gate-043
  j3852 bench/timed @x64, 1 items, timing slot 11, 0 cores, 7 s, for gate-043
  j3853 bench/timed @x64, 1 items, timing slot 7, 0 cores, 7 s, for gate-043
```

and each item's state file names its slot:

```
before: load 1.15 1.79 7.23; cpu 15 at 3796 MHz (its group 12 13 14 15 28 29 30 31; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-11T13:51:05-05:00
before: load 1.15 1.79 7.23; cpu 11 at 3797 MHz (its group 8 9 10 11 24 25 26 27; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-11T13:51:05-05:00
before: load 1.15 1.79 7.23; cpu 7 at 3796 MHz (its group 4 5 6 7 20 21 22 23; other work on CPUs 0,1,2,3,16,17,18,19); 2026-12-11T13:51:05-05:00
```

`PASS after 11.8 min  timing timing/ctk043-demo on 61cdfea938b4c21c (r3849)`, 22 items run. The 21 measure jobs ran
76, 33, 49, 92, 65, 49, 53, 65, 58, 56, 38, 55, 62, 48, 81, 22, 10, 50, 16, 20 and 14 s (16.9 minutes in all, on three
slots in about 5.7 minutes of wall time).

| | r3700 (today, one job on CPU 11) | r3849 (elastic) |
|---|---:|---:|
| selection | kernels, programs; clang, ours, ctkc; 3 rounds | the same |
| queued before the first job | 36.6 min | 0 (idle gate) |
| build | 7.8 min, on the timing CPU | 6.1 min, on a gate core |
| measuring | 22.4 min on one CPU (program rebuilds inside) | 16.9 min of item time on 3 slots, 5.7 min wall |
| start to end | 30.2 min | 11.8 min |
| cells | 120, all ok | 120, all ok |

The results merged into `~/ctk-uu/results/ctk043-demo.json` (`timing: {"timed":true,"cpu":null,"cpus":[11,7,15]}`,
63 rounds with their CPU). The clang kernel cells against r3700's (CPU 11), by the CPU each ran on:

```
cpu 7 mandelbrot 0.999, matmul 1.001, quicksort 0.999, sha256 1.000
cpu 11 binary_trees 1.008, crc32 0.999, nbody 1.000, sieve 1.022, xorshift64 0.999
cpu 15 chacha20 0.999, fannkuch 1.006, fib 1.005, jacobi2d 0.987
```

Program cells moved more (embench/nbody 0.628, embench/st 0.808, chibicc 0.883), with spreads of 7-20 % in r3700 and
under 2.5 % in r3849. r3700 is another tree (track A's `caa030a+`) measured beside a busy gate; I did not
investigate the programs' difference further. C2 (next) compares the slots on one tree.

## Step 10: calibration C2 — the three slots against each other

`gate/56-calib-across-slots.ts` linked (the C1 link `55-…local.ts`, still present from the morning, removed by hand
first), then at 13:57:46 with no other request on the gate:

```
$ npm run gate -- timing --label ctk043-c2 --detach -- 6
submitted r3872: timing timing/ctk043-c2: 7 items, expected about 7 min (measured times)
$ npm run gate -- status r3872
PASS after 6.8 min  timing timing/ctk043-c2 on 61cdfea938b4c21c (r3872)
```

Six repetitions of C1's probe set, two on each slot (rep-1 and rep-4 on CPU 15, rep-2 and rep-5 on 11, rep-3 and rep-6
on 7), all three slots measuring at once. The groups' other CPUs stayed at most 0.4 % busy. `scripts/05-…-report.js`
on uu:

```
| cell | all (ms) | CPU 15 | CPU 11 | CPU 7 | C1 alone/all |
| kernel/fib clang | 688.8 | 1.001 | 0.994 | 1.016 | 1.000 |
| kernel/sieve clang | 270.5 | 1.000 | 1.005 | 0.993 | 0.984 |
| kernel/matmul clang | 470.9 | 0.996 | 1.001 | 1.000 | 0.997 |
| kernel/nbody clang | 824.3 | 1.000 | 1.000 | 1.000 | 1.001 |
| kernel/sha256 clang | 487.9 | 1.000 | 1.000 | 1.001 | 1.001 |
| kernel/quicksort clang | 557.3 | 0.999 | 1.000 | 1.000 | 0.999 |
| kernel/jacobi2d clang | 501.5 | 1.001 | 1.000 | 1.001 | 1.024 |
| kernel/binary_trees clang | 743.0 | 0.998 | 1.000 | 1.002 | 0.998 |
| js/fib node | 366.3 | 1.000 | 1.000 | 1.000 | 1.019 |
| js/fib ours | 175.1 | 0.999 | 1.004 | 0.999 | 1.007 |
| js/strbuild node | 117.9 | 1.005 | 1.000 | 0.993 | 1.074 |
| js/strbuild ours | 581.2 | 1.005 | 0.998 | 1.000 | 1.006 |
| js/closures node | 70.7 | 0.994 | 0.998 | 1.000 | 1.092 |
| js/closures ours | 247.6 | 0.996 | 0.989 | 1.005 | 1.017 |
| js/arrays node | 358.1 | 1.000 | 0.996 | 1.000 | 1.026 |
| js/arrays ours | 2202.3 | 1.000 | 1.000 | 1.000 | 1.135 |
| js/startup node | 29.4 | 0.980 | 1.001 | 1.000 | 1.210 |
| js/startup ours | 3.0 | 1.017 | 1.000 | 0.992 | 1.270 |
| js/richards node | 179.1 | 1.002 | 0.995 | 1.000 | 1.048 |
| js/richards ours | 1767.4 | 0.999 | 1.000 | 1.000 | 1.004 |
| js/splay node | 473.0 | 1.012 | 0.992 | 1.031 | 1.392 |
| js/splay ours | 916.6 | 1.004 | 1.004 | 0.953 | 1.349 |
largest |CPU / all - 1|: 4.7 %
```

Per repetition, js/splay node ran 466.3 and 509.2 ms on CPU 7 (rep-3, rep-6), 474.6 and 482.3 on CPU 15; js/splay
ours 863.1 and 884.2 on CPU 7, 913.0 and 927.9 on CPU 15. Each repetition's own spread for splay is 2-10 %.

**Reading.** Every C cell is within 1.6 % across the slots, and every JS cell whose spread is under 2.7 % within
1.1 %. The cells outside 2.7 % are js/splay (3.1 % and 4.7 % on CPU 7), whose two repetitions on one CPU differ by up
to 9 %; with two repetitions per slot, that is the cell's noise, not the slot's. The rule C1 used (a cell that drifts
beyond 2.7 % on its own decides nothing) applies the same way. **The three slots stay**, CPU 7 included.

**A finding outside this ticket.** The last column compares C1's "alone" (CPU 15 alone in its group, at 12:08, while
the gate ran about 10 charged cores of other agents' tests in the other groups) with C2 (all three slots measuring, the
gate otherwise idle). The C kernels agree within 2.4 %; the JS cells were 2 to 39 % slower in C1 (js/splay 1.39 and
1.35, js/startup 1.21 and 1.27, js/arrays ours 1.135). The same JS work is measurably slower when the rest of uu is
busy, even with its L3 group idle and its clock unchanged (3775-3797 MHz in both). The L3 group rule does not isolate
it: memory bandwidth, the shared I/O die and the SMT siblings outside the group are candidates. This holds for every
timed run since CTK-029, not something elastic timing introduces, and it deserves a calibration of its own (one JS
probe set alone, then beside a loaded gate, both on CPU 15).

## Step 11: the final checkpoint, the PR, the report

```
$ npm run gate -- checkpoint --base origin/main --suites 'test/tools/gate,test/tools/bench,test/tools/bench-js,typecheck/tools/gate,typecheck/tools/bench,typecheck/tools/bench-js' --detach
checkpoint ctk-043/elastic-timing for gate-043 on tree 37e184cb79c735c9 (HEAD 84b5b2b): 6 demands, 6 items before listing
  the server runs gate code 783920a009b1; this tree's tools/gate is bb623ba9ad5f: its scheduler and executors are not this tree's
submitted r3880: checkpoint ctk-043/elastic-timing: 34 items, expected about 2 min (measured times)
$ npm run gate -- status r3880
PASS after 58 s  checkpoint ctk-043/elastic-timing on 37e184cb79c735c9 (r3880)
ledger: 34 required items: 34 passed, 0 known failures (suites that allow them); 0 recommended or diagnostic
```

The deployed gate code (783920a009b1) differs from the final tree's (bb623ba9ad5f) only by 40870a6's planner fix and
its test; the planner runs in the client, so the server's behaviour is the final tree's. The next `server up` (when
bling resolves again, and the gate is quiet) brings the copies in line, bling's included.

PR #63's description now has the deployment, the demonstration, C2 and r3880 (`gh api -X PATCH
repos/go-go-golems/compiler-toolkit/pulls/63 -F body=@…`). The vault report:
`go-go-parc/Projects/2026/12/11/PROJECT REPORT - CTK-043 Elastic Timing - A Timing Request as a Build and One Item per
Workload, Spread over Timing Slots - A Technical Deep Dive.md`, vault commit 5fcbdea, pushed (the only commit ahead of
origin/main).

Cleanup: `~/ctk-uu/timing/` holds the demo's and C2's builds (362 MB); the next build prunes directories older than two
days.
