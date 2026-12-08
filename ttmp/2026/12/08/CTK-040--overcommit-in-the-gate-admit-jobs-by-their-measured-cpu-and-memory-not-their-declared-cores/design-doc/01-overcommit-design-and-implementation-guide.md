---
Title: 'Overcommit: design and implementation guide'
Ticket: CTK-040
Status: active
Topics:
    - gate
    - scheduling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The scheduler admits a job by the CPU and memory its suite was measured to use (CTK-037's record), not the cores it declares; jobs float over the host's gate CPUs; CPU pressure and free memory pause the overcommit; nothing is overcommitted beside a timed run."
LastUpdated: 2026-12-08T18:00:47.823310018-05:00
WhatFor: ""
WhenToUse: ""
---

# Overcommit: design and implementation guide

## 1. The problem, in numbers

CTK-037's record (design doc §9.6 there, `scripts/02-utilization.py`) measured the gate's jobs on uu during two `pr`
gates: the scheduler had 62–83 % of uu's 12 slots handed out while `/proc/stat` saw 24–29 % of the gate's 24 hardware
threads busy, and the jobs account for 97 % of that busy time. A slot on uu is a physical core with its SMT sibling (two
hardware threads); on bling, one CPU. Meanwhile requests waited in the queue: a checkpoint's last job waited 19.4 of its
22.3 minutes. The cores were handed out, not used.

The user, verbatim: "ok the cores were handed out but the actual cpu was apparently idle. do you record that as well?
real core utilization?", then "Can we also optimistically schedule / overcommit? What do you think algorithmically
would be ideal here?", then "yes, do both" (this ticket, and CTK-039 for an unrelated slowdown).

### 1.1 Mean against peak

A job's mean hides its bursts. In 10-second windows of the executor's samples (CTK-037's `job_samples`), the jobs of
the same two `pr` gates:

| family (2 slots = 4 threads, `--jobs 2`) | mean threads | 90th percentile of 10-s windows | max 10-s |
|---|---|---|---|
| realworld/zstd, -rt | 1.31–1.33 | 1.64–1.68 | 2.0 |
| realworld/micropython, -rt | 1.25–1.32 | 1.67–1.79 | 2.0 |
| realworld/sqlite, -rt | 1.23–1.26 | 1.50–1.52 | 1.65 |
| realworld/xz, -rt | 1.26–1.9 | 1.58–1.95 | 1.96 |
| corpus/c-testsuite | 1.40 | 1.60 | 1.70 |
| test/apps/workbench | 1.71 | 2.64 | 3.15 |
| corpus/torture (4 slots) | 1.75 | 2.25 | 2.40 |
| gb/image-check (1 slot) | 1.17 | 1.39 | 1.59 |

Two consequences shape the design.

- **Charging a job its mean would oversubscribe the threads at its peaks.** A two-worker job reaches 2 threads for
  stretches. The 90th percentile of its windows is the honest charge: it covers the bursts that matter and ignores the
  rare spike.
- **Counted in physical cores, the peaks fill what a job is given.** 2 busy threads on 2 slots spread over 2 cores.
  The idle capacity is in the second hardware thread of every core and in the bursts not coinciding. Overcommit
  therefore trades a cost, SMT siblings sharing a core's execution units (each thread slower when both are busy),
  for removing queue time, which dominates a request's latency. The cost is measurable (§6) and not gated: speed is
  reported, correctness gated.

## 2. Principles

1. **CPU is compressible, memory is not.** Too much CPU makes jobs slower; too much memory gets one killed or swaps
   the host. CPU is admitted optimistically on measurement and guarded by live pressure; memory is admitted on a
   conservative prediction against a budget.
2. **Admit by measured use, keep the declared parallelism.** A suite's `jobs:` is its runner's own parallelism
   (`--jobs {jobs}`) and stays as it is. What changes is what a job *counts* against the host: its charge.
3. **Measured, or today's behaviour.** A family with no measurement on that host is charged its width and the
   memory a slot implies today, so unknown work can never be packed denser than now.
4. **The record is the model.** Predictions come from CTK-037's database at the server's start and from each job's end
   afterwards; the scheduler stays a pure state machine that is handed predictions and host signals.
5. **Nothing changes beside a timed run.** While a timed job runs or waits on a host, new jobs there are charged their
   width, as today, and the quiet rules apply unchanged.

## 3. The design

### 3.1 Width and charge

A job keeps its **width**, the slots it is given (`j.width`, as today), and gains a **charge**, what it counts against
the host's capacity, in the same unit (slots):

```text
measured(j, h) = clamp(margin × p90threads(family, h) / threadsPerSlot(h), minCharge, cores(h))

charge(j, h)   = width                         if overcommit is off, the job is timed, or the family is unmeasured
               = max(width, measured(j, h))    if the host is quiet (timed run) or paused (§3.4)
               = measured(j, h)                otherwise
```

The charge may exceed the width. A runner that sizes itself from the CPUs it can see (`node --test` runs
`os.availableParallelism() - 1` test files at once unless told `--test-concurrency`) uses more than it was given once
jobs float (§3.5): r1564's `test/tools/gate` job, given 2 slots on uu, burst to 5.2 threads, 2.9 slots. A first version
clamped the charge to the width and so undercharged such jobs; the pressure guard alone would have caught them. The
charge is now what was measured, at most the host's cores, and a paused or quiet host never charges less than either.
The suite's own fix is to take its parallelism from `{jobs}` (`--test-concurrency {jobs}`); the user guide says so
(§9.3 there).

- `p90threads` is the largest of the last 5 measured jobs' 90th percentiles of 10-second windows (§3.3): the bursts of
  the recent past, conservative against a single quiet run.
- `threadsPerSlot` is 2 on uu (a slot is `'0,16'`) and 1 on bling: a busy hardware thread costs half a slot on uu.
- `margin` 1.1; `minCharge` 0.25 slot.

On uu a realworld job (p90 about 1.7 threads, width 2) is charged 0.94 slot instead of 2; twelve slots take twelve
such jobs instead of six, which is 20 threads at their bursts against 24.

Every place that sums cores counts charges: free capacity, the headroom kept for urgent work, the backfill
reservation's arithmetic, preemption's "what must be free", the utilisation account and fairness billing. The quiet
rule beside a timed run keeps counting widths ("at most N cores of other work"), as it promises today.

### 3.2 Memory

Each job gains a predicted peak memory `mem(j)`: `margin × max(peak RSS of the family's last 5 jobs on that host)`,
an upper bound already (CTK-037's RSS sums count shared pages per process). An unmeasured family is predicted
`budget / slots × width`, today's density.

A job starts only if the predicted memory of the host's running jobs plus its own fits the **memory budget**: 80 % of
the host's memory (`MemTotal`, reported by the executor; on uu 50 of 62 GiB). A job that does not fit waits with the
new block kind `memory`: "waiting for memory on uu: 3.6 GiB predicted, 47.2 of 50.0 GiB predicted in use".

### 3.3 Where predictions come from

- **At a job's end**, the executor's samples (CTK-037) give its 90th-percentile thread count over 10-second windows;
  the recorder writes it on the job's row (new column `jobs.cpu_p90`, schema version 2, computed for the existing rows
  at the migration).
- **At the server's start**, the driver reads, per family, variant and host, the last 5 measured jobs' `cpu_p90` and
  `peak_rss_kb` from the database (read-only), and keeps that table in memory.
- **At each job's end**, the driver folds the new figures into that table. The scheduler receives `use(family,
  variant, host) → { threads, memKb } | undefined` and never reads the database.

A job shorter than 30 s or with fewer than 5 windows contributes no figure.

### 3.4 Live guards

The executor's 10-second load sample gains the kernel's CPU pressure (`/proc/pressure/cpu`, `some avg10`: the share
of time some runnable task waited for a CPU) and `MemAvailable`; its hello gains `MemTotal`.

- **CPU pressure pauses the overcommit.** Above 20 % a host is *paused*: new jobs there are charged their width until
  pressure falls below 10 % (hysteresis). Running jobs are not touched. Pressure catches what a prediction misses, a
  suite whose new code is more parallel. It does not see SMT sharing, which is the accepted cost (§1.1).
- **Free memory stops admission.** If `MemAvailable` minus the job's predicted memory would fall below 4 GiB, the job
  waits (`memory`), whatever the predictions say: the measured state overrides the planned one.

On a host without PSI (old kernel) the CPU guard is absent and the charge alone decides.

### 3.5 Placement: jobs float

Today the driver pins a job to its least-loaded slots (`Cores.take`, `taskset -c` in `job.ts`). Once charges overlap,
pinning would stack two jobs' bursts on the same cores while others idle. With overcommit on, every job is given the
host's whole gate CPU list (`h.cores.all`; uu's CPUs 0–11 and 16–27, the timing group excluded as now) and the
kernel's load balancer, which prefers idle cores to SMT siblings, spreads the threads. The driver still takes nominal
slots with `Cores.take` for the dashboard's lanes and the database's `held`; they no longer restrict the job.

### 3.6 Quiet timing follows the measurement, not the timed job

The user, after r1526's memory-heavy jobs waited for j1539, a timed run of CTK-039 that kept one core busy: "so it's
blocking everything but just using one core, why is that, and why is it expected?", then "yes" to keeping the
memory-heavy exclusion to the measurement.

A timed job (`bench/timed`, `.gate.d/50-campaigns.ts`) runs two phases. It first builds the benchmarks with `bench.ts
build`, one at a time, on one gate core: about 6 minutes per run (CTK-036 §8.1). Then `tools/uu/timed.sh` takes uu's
timing lock (`~/ctk-uu/.timing.lock`, flock), waits at least 2 s for the reserved CPUs to be idle, and measures on CPU 15.
The quiet rule (`quietCores`, no memory-heavy job, preemptible work above the cap stopped) held for the whole job, so the
build phase, in which nothing is timed, kept memory-heavy work off uu too.

The lock marks the measurement exactly: `timed.sh` takes it after the build and holds it until it exits. The executor
reads `/proc/locks` every second (it does not touch the lock: `timed.sh` tries `flock -n` first and would print a wait)
and reports a change at once (`{ev: 'timing', held}`, and `timingLock` in every load sample). The scheduler then
distinguishes:

| phase of the host's timed job | what the quiet rule does |
|---|---|
| building (the executor reports the lock free) | preemptible work runs as usual, memory-heavy included; a memory-heavy job that is **not** preemptible (`test`, `checkpoint`) does not start, since it could not be stopped when the measurement begins |
| measuring (lock held), or an executor that does not report the lock | today's rule: at most `quietCores` of other work, no memory-heavy job starts, running preemptible memory-heavy work and preemptible work above the cap are stopped |
| waiting to start | the timed job waits only for what could not be stopped later: non-preemptible memory-heavy jobs and non-preemptible work above the cap |

The guarantee is unchanged: no memory-heavy job runs beside a measurement. What changes is that preemptible memory-heavy
work (`pr`, `integrate`, `sweep`, `campaign`) uses the build phase; at the measurement's start it is stopped like any
preemption (finished items kept, a new job continues them). Whether the exclusion is needed at all is CTK-036's D6
(the calibration of CTK-029 found torture beside a timed run within uu's drift); this change does not decide it.

### 3.7 The policy

```ts
overcommit: { enabled: true, margin: 1.1, minCharge: 0.25, window: 5, memShare: 0.8, memReserveKb: 4 GiB,
              pressureHigh: 0.20, pressureLow: 0.10 }
```

`TODAY` and the simulator's scenarios run with no `use` model, which makes every charge the width: their outcomes do
not change.

## 4. What the user sees

- `explain` and the dashboard show a job's charge beside its width ("2 cores, charged 0.94 (measured)") and the new
  `memory` waits.
- `hosts` shows the host's CPU pressure, free memory and whether it is paused.
- The database records the charge and predicted memory per job (`jobs.charge`, `jobs.mem_kb`) and the pressure per
  host sample (`host_samples.cpu_some`, `mem_avail_kb`), so CTK-037's reports can compare given, charged and used.

## 5. Alternatives considered

- **One slot for single-threaded suites (configuration only).** Rejected: a suite's `jobs:` is both its width
  (`catalogue.ts`: `cores: s.jobs`) and its runner's `--jobs {jobs}`, and the data shows two-worker suites do reach 2
  threads, so halving it halves their parallelism. It is also a static guess per suite; charges follow the measurement
  and change when the code does.
- **Charge the mean.** Rejected for the bursts (§1.1): a host full of jobs charged 0.65 slot would run 18 jobs whose
  bursts want 36 threads of 24. Pressure would pause it constantly.
- **Charge in physical cores (a busy thread costs a whole slot).** Correct for latency, but it gains almost nothing:
  bursts fill the width. The second hardware thread is where the capacity is.
- **Per-job cgroups with memory limits.** uu delegates the memory and pids controllers to the user (`systemd-run
  --user --scope` works; `memory.peak`, `memory.high`, `cpu.stat` and `cgroup.kill` are there), not the CPU controller.
  A per-job scope would give exact memory and CPU accounting (no double-counted shared pages) and a way to throttle a
  job that outgrows its prediction. Deferred: a limit turns a misprediction into a slow or killed job, a correctness
  risk for a gate, and the predictions are new. The accounting half is the natural next step once these figures have
  been compared with `memory.peak`.
- **CPU weights for urgent jobs.** Needs the CPU controller, which is not delegated; `nice` is weak under autogroup
  (on on uu). Not needed while charges keep pressure low.

## 6. How it is judged

Correctness is gated as always: the gate's own tests (`npm test` in tools/gate, both the scheduler's and the driver's),
then `pr`. Speed is reported: after deployment, CTK-037's database compares, for the same families, before and after:

- jobs running at once on uu, and slots charged against threads busy (`db report`, "Slots given against CPUs busy");
- CPU pressure over time;
- each family's run time (the SMT cost) and each request's wait and total time (the gain).

A family whose run time grows more than its requests' waits shrink is the finding to explain.

## 7. Implementation plan

1. Schema v2 (migration): `jobs.cpu_p90`, `jobs.charge`, `jobs.mem_kb`; `host_samples.cpu_some`, `mem_avail_kb`,
   `mem_total_kb`; `cpu_p90` computed for existing jobs from their samples.
2. Executor: PSI and meminfo in load and hello (`usage.ts` parsers, `hostd.ts`).
3. Scheduler: `charge`, `mem`, `use`, host signals with hysteresis, the `memory` block kind, charges in every sum.
4. Driver: the use table from the database and job ends; host signals; floating CPUs.
5. Display: `explain`, dashboard, `hosts`; `docs/` (scheduler, user guide, db.md).
6. Tests for each; deploy; measure (§6) into this ticket.
7. Quiet timing by phase (§3.6): the executor's lock watch, `setMeasuring`, the building/measuring rules, tests.
