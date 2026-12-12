---
Title: Gate throughput design
Ticket: CTK-044
Status: active
Topics:
    - gate
    - scheduler
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "--arch narrows test and checkpoint (refused at pr and integrate); the cores kept for test work are lent to the queue's head request while no test waits; elastic extras are given back only when that starts the waiting job, and grow into cores no waiting job can start on; jobs float over the gate's CPUs on every host and CPU pressure is the run-queue wait on the gate's CPUs, not the host's PSI."
LastUpdated: 2026-12-11T18:00:00-05:00
WhatFor: "Why --arch, the kept cores, elastic growth and the CPU pressure reading work as they do since CTK-044"
WhenToUse: "Changing the planner's --arch, the scheduler's headroom or resize, the executor's placement or pressure reading"
---

# Gate throughput design

## 1. The request

The user, 2026-12-11, asked "what is taking time right now, how could we speed it up do you think?". The coordinator
found the four problems below and proposed fixes; the user answered "cancel and repace and use the new gate. drop
bisect entirely. do 2. 3. 4." Items 2-4 are this ticket. The rules for the work: "we can break any backwards
compatibility that would make the design more elegant / streamlined / composable / consistent" (every break is listed
in §6), and "minimize test burden … tests really should be focused on the work at hand".

## 2. The evidence (gated's job database, 2026-12-10 22:22 to 2026-12-11 22:22 UTC)

`scripts/01-idle-while-waiting.ts` reads a copy of the database (`npm run gate -- db pull`). For each 10-second host
sample it takes the capacity (the host's cores, less its "may use" limit, less 4 cores per running timed item on uu),
subtracts what the running jobs were charged, and sums that idle capacity over the samples in which a job of the host's
architecture waited for cores:

| host | hours with a job waiting for cores | idle capacity meanwhile | of it, enough for the smallest waiting job's own need | enough with the cores kept for test work |
|---|---|---|---|---|
| uu | 5.36 of 23.98 h | 12.57 core-hours | 12.41 core-hours | 0 |
| bling | 1.38 of 21.85 h | 2.10 core-hours | 1.07 core-hours | 0.03 |

Every wait for cores on uu in which cores were idle was a wait for the cores kept for test work (`headroom`: 2 of uu's
16, 1 of bling's 10, kept free by every job of a rank worse than `test`). Over the same day the gate took 2 `test`
requests, 20 `checkpoint`, 1 `integrate` and 86 `timing`: the cores were kept for a kind of request that came twice.

r4084 (CTK-JS-018 track 2's checkpoint) shows the pattern: its `test/apps/js` job waited behind the quiet rule while two
timed items measured (uu "may use 8 of 16 cores"), then 4.8 min "waiting for 4 cores on uu (and 2 kept for test work)"
with 4 charged of 8. Its `typecheck/apps/js` job (1 core, 2 s of work) waited 11.9 min for "1 cores on uu (and 2 kept
for test work)".

bling: when the coordinator looked, it showed "CPU pressure 46 %; overcommit paused by CPU pressure" with one job
running (test/apps/js, 4 workers, each a node with an `strace` tracer and node children, pinned to its 4 CPUs) and a
load of about 7 of 20 CPUs. The database's last bling samples say the same: busy 4.0 of its 10 gate CPUs, `cpu_some`
0.55-0.57. A shared host pins each job to its own cores (`src/remote.ts` start: `float` only when not shared), so the
job's runnable processes queued on 4 CPUs while 6 of the gate's were idle, and the host's PSI, which counts any task
waiting anywhere, paused the overcommit. The pause takes every elastic extra back (`resize`), and pinning also caps an
elastic job's batches at the CPUs it got at its start (`job.ts`: `most: cpuCount(j.cpus)`): on bling an elastic job could
never grow, paused or not.

## 3. `--arch` narrows a verdict event

`--arch A` took effect only at `timing`. At `test` and `checkpoint` it was accepted and ignored, so a narrowed
checkpoint asked "x64 only" still ran every suite on bling too (CTK-JS-018 track 1's r4068: test/apps/js on bling for
37 min).

- The planner (`plan.ts`) keeps only the demands of architecture A at every event that takes it: `test`,
  `checkpoint`, `sweep`, `campaign`, `timing` (where it stays the timed run's architecture). A suite with no
  architecture A is left out, and the plan says so.
- `pr` and `integrate` refuse it, as they refuse `--also`: they are the full verdicts, and a pull request's verdict on
  one architecture would be a pass that says nothing of the other.
- The request records it beside `--suites` and `--also`: `selection: { arch: 'x64' }`. `status`, `wait` and the
  verdict print "narrowed to x64"; `status --head` does not count such a request as its event's whole plan.

## 4. A request's last jobs: the kept cores, and elastic growth

### 4.1 The kept cores are lent to the head of the queue while no test waits

The kept cores exist so that an agent's `test` finds cores at once beside long work. They stay kept whenever a job they
are kept for (a job of rank `headroom.forRankAtMost` or better that uses gate cores: a `test` job, a timing request's
build) is queued and ready for the architecture. When none is, they are **lent** to one request: the request at the
head of the queue for that architecture, the one whose job is first in the scheduling order (rank, fair queueing's
tag, work left, submission). Its jobs, tried longest first as before, may start in them; no other request's may.

- Fairness is unchanged: the head is the request fair queueing serves next, so lending changes how much the next
  request gets, never who is next. A later request cannot use the lent cores to overtake it.
- The critical path comes first: a request's jobs are tried longest first, so its longest queued job (the one whose
  start decides its end) is the first to use them. r4084's test/apps/js starts in them; its typecheck, 2 s of work,
  starts beside it once the request is the head again.
- The cost: a `test` that arrives while a lent core is in use waits for the next cores that free up. It is the most
  urgent rank, so it reserves them (EASY backfilling), preemptible work of worse rank is stopped for it, and elastic
  jobs give extras back. Tests came twice that day; checkpoints twenty times.

Alternatives considered: lending only to a request's last queued job (the kept-core waits of the day: 0.5 of 65
job-hours were of a request's last queued job, since a checkpoint queues several jobs at once); lending only to each
request's longest queued job (5.7 of 65); keeping the cores only in a window after a `test` was seen (the existing
`headroom.windowMs`, 0 today): it keeps them idle less often, but a test after a quiet hour waits, and the rule says
nothing about which request should finish first; dropping the kept cores: every test would wait behind long work.

### 4.2 Elastic extras: given back only when that starts the waiting job; grown into cores nobody waiting can use

Today (CTK-041) an elastic job grows only while no job of its host's architecture waits, and when one waits for cores
or memory every extra of every elastic job is taken back, one worker at a time, "until the waiting job fits", whether
or not it ever fits. A job waiting for 4 cores where giving every extra back frees 2 makes the extras idle, and nothing
grows while it waits: the slowest job of every checkpoint (test/apps/js, 4-16 workers) ran at its least.

The new rule, per host, after the queue was tried:

1. **Give back for a job that can then start.** Of the jobs waiting for this host's cores or memory, in rank and
   queue order, the first that would fit if every extra on the host were given back gets them, most extras first, one
   worker at a time until it fits. If none would fit, nothing is given back.
2. **Grow into what no waiting job can start on.** If no waiting job would fit even with every extra given back (or
   none waits), the elastic jobs grow, one worker at a time, into the free capacity (less the kept cores they do not
   borrow), memory permitting. A job that is its request's last running job (nothing of it queued, nothing else
   running) grows first, then the one with the least of its range, as before.

The two rules cannot oscillate: growing moves free cores into extras, so "fits if every extra were given back" is the
same before and after. When a running job ends and a waiting one would then fit, rule 1 takes extras back in that pass.
A paused host, a quiet one, or one preparing a timed run still takes every extra back.

3. **A grant that brought the host to pressure is not granted again** (added after the deployment, §7): when CPU
   pressure takes an elastic job's extras back, its ceiling (`workersCeiling`) becomes one worker less than the grant it
   had. Without it, bling's `test/apps/js`, whose model said a thread a worker (measured while pinned to 4 CPUs) and
   whose predicted charge is capped at the host's cores, grew to all 10 CPUs each time the pause lifted and was taken
   back to 4, three times in five minutes.

## 5. CPU pressure is the gate's, read on the gate's CPUs

### 5.1 Jobs float on every host

CTK-040 §3.5 let jobs float over the host's gate CPUs ("once charges overlap, pinning would stack two jobs' bursts on
the same cores while others idle"), except on a shared host. On bling that exception produced exactly that: a job's
processes queued on its 4 CPUs while 6 idled, and an elastic job could not grow past its start. Jobs now float over the
gate's CPUs on every host (bling's 10 A725 CPUs, never its X925s); `Cores.take` still names each job's lanes for the
dashboard and the database. bling's capacity still follows what its other work leaves (the load average).

### 5.2 Pressure is the run-queue wait on the gate's CPUs

`/proc/pressure/cpu` is one number for the whole host: a task waiting on any CPU counts, including the user's work on
bling's X925s, which the gate never uses, and a job's own processes queued on its own CPUs. The executor now reads
`/proc/schedstat`, whose eighth field per CPU is the time tasks spent waiting on that CPU's run queue (ns, cumulative),
and reports `cpuWait`: the mean over the gate's CPUs (those of the host's `cores`, less the CPUs of timing groups held
now) of `min(1, Δwait / Δt)`, the share of the last sample's interval in which work waited on a gate CPU, per CPU. The
scheduler pauses and resumes the overcommit on it at the same marks (20 %, 10 %). A host without schedstat reports no
pressure, as a host without PSI did. The host's PSI is still recorded (`cpu_some`) beside it (`cpu_wait`, schema 4),
for comparison.

### 5.3 The enforcement tracer

Every suite's job runs under `strace -ff --seccomp-bpf -e trace=%file -Z` (enforce.ts), so its passes are evidence
other trees may reuse. The cost was measured on uu (scripts/02-strace-cost.sh, the diary): see §7.

## 6. What breaks

- `--arch` at `pr` and `integrate` is an error (it was ignored); at `test` and `checkpoint` it narrows (it was ignored).
- `RequestSpec.selection` gains `arch`; a request narrowed by architecture is not its event's whole plan in `status --head`.
- The load event's `cpuSome` no longer pauses the overcommit; `cpuWait` does. An executor from before CTK-044 sends no
  `cpuWait`, so its host never pauses: the deploy updates both executors.
- bling's jobs are no longer pinned to their own cores; the job database's `cpus` of a bling job is the gate's list.
- `hosts` says "CPU wait N % on the gate's CPUs (host PSI M %)" instead of "CPU pressure N %".

## 7. Results

- **`--arch`:** checkpoint r4105 (`--suites test/tools/gate,typecheck/tools/gate --also test/apps/wasm --arch x64`):
  the plan left out `test/apps/wasm @arm64`, the tree went to uu only, nothing ran on bling, PASS after 3:13, verdict
  "narrowed to --suites test/tools/gate,typecheck/tools/gate on x64". The final tree's r4127 passed the same way.
- **Idle while waiting, before:** the job database, 24 h to 2026-12-11 22:22 UTC: uu 12.57 core-hours idle while a job
  waited for cores, 12.41 of them only because of the kept cores; bling 2.10. **After, simulated** (scripts/03, the
  same scenarios on both schedulers): phase-4c, a recorded day, 57.9 → 24.4 core-min on uu; merge-day 124.4 → 112.6
  (one of six checkpoints slower, five as fast or faster). **After, live:** the half hour after the deployment had only
  this ticket's requests and no waits; scripts/01 measures it again over a day of real traffic (`--since 24`).
- **bling's pressure:** with `test/apps/js` running arm64-only (r4130), the new reading settled at 6-18 % CPU wait on
  the gate's CPUs (host PSI 4-13 %) with the job at 5-7 workers floating over the 10 CPUs; it paused four times as the
  grant came down from 10 (10, 8, 7, 6 workers). The job used 7.93 cores on average and ended in 18.3 min; the same
  suite's earlier bling jobs used 3.9 and ran 40 min (r4068's j4070), paused by PSI at 46-57 %.
- **strace:** within uu's noise: `interp.test.ts` 43.3 s plain, 42.5 s traced (5 rounds each); the native-programs file
  41.2 s and 42.5 s, system time 3.8 s and 4.7 s. Tracing stays on every suite's job.
- **Open:** the ceiling only comes down within a job (r4130 ended at 5 workers as heavier files came); a job's model on
  bling was measured while pinned and is relearned from floating runs (its last five jobs).
