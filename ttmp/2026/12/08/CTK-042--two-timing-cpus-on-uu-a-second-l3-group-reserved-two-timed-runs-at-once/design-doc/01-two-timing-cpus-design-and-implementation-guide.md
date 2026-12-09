---
Title: 'Two timing CPUs: design and implementation guide'
Ticket: CTK-042
Status: active
Topics:
    - gate
    - timing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "uu has two timing CPUs (15 and 11), each in an L3 group of its own: the timing resource has two units, timed.sh takes the first free CPU by its lock, and each run keeps its own group idle. A group is held only while a timed job runs: the gate has all 16 cores otherwise, 12 beside one timed run, 8 beside two. The timed family gets a 60-minute timeout."
LastUpdated: 2026-12-08T20:36:43.244568876-05:00
WhatFor: ""
WhenToUse: ""
---

# Two timing CPUs: design and implementation guide

## 0. The change after the first deployment (2026-12-09)

The first version (§3.2 as first written, option B) reserved both groups permanently: the gate had 8 cores whether or
not a timed run was going. The user, after it was deployed: "why do I only have 8 cores allocatable now? even if no
timing job is running?", then: "can we now do it that we block a timing cpu only when a timing job is scheduled? that
way we have 16, until a timing job comes which would then block a cpu?", and "ok, implement C".

So a timing group is now **held** only while a timed job runs on the host (§3.6): uu's gate has all 16 cores when no
timed job runs, 12 beside one, 8 beside two. §3.2, §3.3 and §3.4 below are amended to match.

## 1. The request and the evidence

The user, on the queue of timed runs (verbatim): "can't we have like, 2 timing cpus? out of our 16 cores", and, to the
options (a second CPU in the reserved group; a second group reserved; a second group borrowed): "let's not worry about
boost clock, do B".

Why timing is the gate's bottleneck on 2026-12-08:
- **One CPU for everything:** every timed run of every agent measures on uu's CPU 15, one after another. A full run (40
  workloads, 3 builds, 5 rounds) takes about 36 minutes: about 5½ to build the benchmarks, about 30½ to measure.
- **A long queue:** at 01:00 UTC three runs of CTK-039 and one of CTK-038 were queued behind each other.
- **A timeout that doubles full runs:** the timed family's timeout is 20 minutes, so every full run was killed once and
  given a second, longer run. The job database shows it four times: r1379 (j1380 20 min, j1420 36.5), r1454 (j1455 20,
  j1456 36.8), r1661 (j1662 20, j1671 36.1) and r1672 (j1673 20, then j1695).
- **The gate's cores are mostly free:** uu's jobs used 34 % of the threads they were given (CTK-037 §9).

## 2. The machine

The Ryzen 9 3950X has 16 cores in four L3 groups of four. Each group shares a 16 MB L3 cache. The kernel's own view,
from `/sys/devices/system/cpu/cpuN/cache/index3/shared_cpu_list`:

| group | cores | hardware threads | today | after |
|---|---|---|---|---|
| 0 | 0–3 | 0–3, 16–19 | gate | gate |
| 1 | 4–7 | 4–7, 20–23 | gate | gate |
| 2 | 8–11 | 8–11, 24–27 | gate | **timing: CPU 11** |
| 3 | 12–15 | 12–15, 28–31 | timing: CPU 15 | timing: CPU 15 |

A timed run measures on one hardware thread and keeps the rest of its group idle: its SMT sibling (the same core) and
the group's other three cores, which share its L3. Two timed runs in two groups therefore do not share a cache, as a
second CPU inside group 3 would. What they still share, the memory controller and the chip's power budget, is also
shared with the gate's own work today: the gate's 12 cores beside a timed run moved timings by no more than uu's own
drift (≤ 2.7 %, CTK-029 phase 5's calibration).

Two CPUs of one chip may boost to slightly different clocks. The user chose not to calibrate this ("let's not worry
about boost clock"). Each run's state file already records its CPU and that CPU's clock before and after, so a
comparison across the two CPUs can be checked by whoever makes it.

## 3. The design

### 3.1 Who picks the CPU: the lock

`timed.sh` picks the CPU, not the scheduler. There is one lock file per timing CPU:
- CPU 15's lock is `~/ctk-uu/.timing.lock`, the file every timed run has used so far;
- CPU 11's lock is `~/ctk-uu/.timing.11.lock`.

The script tries each CPU's lock in order, without waiting, and measures on the first it takes. If neither is free (a
timed run outside the gate, or an older script), it waits for CPU 15's lock as it does today.

Keeping CPU 15's lock file unchanged makes old and new scripts safe together. Trees from before this change carry the
old `timed.sh`, which knows only CPU 15 and that lock, so an old and a new script never measure on CPU 15 at once.

The scheduler does not need to know which CPU a job got. It needs only how many timed runs a host may hold at once,
and whether one of them measures. The state file says which CPU a run used.

### 3.2 The host's configuration

`timing` becomes the list of a host's timing CPUs: `timing: { cpus: [15, 11] }` (it was `timing: true`).
- **The scheduler:** the `timing` resource gets as many units as CPUs (`exclusive: { timing: 2 }`), so two timed jobs
  may run on uu at once.
- **The executor:** it watches every CPU's lock (`/proc/locks`, as CTK-040 does for one). The host measures while any
  of them is held, and the quiet rules apply then.
- **The jobs:** they see the list as `CTK_UU_TIMING_CPUS` (`15 11`), so `timed.sh` takes it from the configuration.
- **The cores:** uu's gate cores are all 16 (`Array.from({ length: 16 }, (_, c) => `${c},${c + 16}`)`), and each
  timed run holds a group of them while it runs: `timing: { cpus: [15, 11], holds: 4 }` (§3.6). `quietCores` is 16,
  all of them; beside a timed run the capacity left is the cap.

### 3.3 timed.sh

- The CPUs come from `CTK_UU_TIMING_CPUS`, or `15` by default.
- Each CPU's group (the hardware threads that share its L3) comes from sysfs, so the script names no group itself.
- **The held set** is the union of the groups of the timing CPUs whose lock is held now, its own included; it is
  read again on every pass of the re-pin loop (`/proc/locks`, as the executor reads it). The re-pin loop moves every
  process that is not a timed one onto the CPUs outside the held set. A group whose run ended is the gate's again.
  (As first written the reserved set was every timing CPU's group, always.)
- **The idle check and the interference report** cover the run's own group less its CPU: what can disturb this run.
  The other group may be measuring at the same time.
- The command sees `CTK_UU_CPU` and `CTK_UU_RESERVED` (its own group's other CPUs), as before.

### 3.4 The environment file

`tools/uu/setup.sh` writes `~/ctk-uu/env`. It pins every shell that sources it to the CPUs outside both timing groups,
0–7,16–23 (from 0–11,16–27), and it exports `CTK_UU_TIMING_CPUS`. Running `setup.sh` once on uu rewrites the file.
This pin is for work started by hand, which nothing else moves off a group when a timed run begins; the gate's jobs
get their CPUs from the executor (§3.6), which may include the timing groups.

### 3.5 The timed family's timeout

The timeout goes from 20 to 60 minutes: a full run takes about 36. The estimate (`minutes: 6`) stays: it is the quick
runs' figure. Estimating from past runs of the same arguments is a separate change.

### 3.6 A group held only while a timed job runs

- **The scheduler.** A host's capacity is its cores less `holds` cores for each timed job running there:
  `cap = min(cores, limit) - holds × running timed jobs`. The quiet rules use the smaller of `quietCores` and that
  capacity, and a timed job about to start counts its own hold. So when a timed job starts, no new work starts beyond
  12 cores, and a timed job waiting for its host to quiet stops preemptible work above 12, as it stopped work above
  `quietCores` before.
- **Jobs already on the group.** Work that started while the group was the gate's keeps running. When the timed run
  takes its lock (after it built its benchmarks), `timed.sh` moves it off the group within its first re-pin pass,
  before its idle check, and it runs on, more slowly, on the rest. CPU pressure (CTK-040) pauses new starts while
  that crowds the host.
- **Jobs started during a run.** The executor starts a job on its CPUs less the groups of the timing locks held at that
  moment (it reads each timing CPU's group from sysfs), so a job started while a run measures never touches that
  group, even for the 5 seconds before the next re-pin pass.
- **What the user sees.** `hosts` says `may use 12 of 16 cores (a timed run holds 4)`.

## 4. The transition

Trees from before this change keep the old `timed.sh` until their worktrees move past it:
- **On CPU 15:** an old script measures there and takes the same lock, so it is safe beside a new one.
- **Its re-pin loop:** it moves processes onto 0–11 and 16–27, that is, onto group 2 as well. While an old-tree run
  and a new run on CPU 11 time at once, the old loop can put gate processes into CPU 11's group.

The new run's state file records how busy its group's other CPUs were, so such a run is visible. Its own loop moves
the processes back within 5 seconds. The window closes as worktrees rebase onto main.

## 5. Alternatives

- **A second CPU in group 3** (CPU 13 beside 15). The gate would keep 12 cores, but both runs would share one L3,
  which matters for zstd, xz, MicroPython and Doom.
- **Group 2 borrowed only while two runs are queued.** The gate would keep 12 cores most of the time, but would need
  to re-pin running jobs off group 2 and change the host's capacity mid-run. Worth it only if the database shows the
  4 cores are missed.
- **The scheduler assigns the CPU.** That would mean another field in the job, and an executor that tells `timed.sh`.
  The locks already decide, and they also cover runs started outside the gate.

## 6. Tests and checks

- `hostSpec`: a host with two timing CPUs has `exclusive.timing` 2; one with none has none.
- The executor: with two lock files and a real `flock` on the second, it reports the host measuring.
- The scheduler: two timed jobs run on uu at once, a third waits for `timing`, and a memory-heavy job waits while
  either measures.
- `timed.sh`: two runs at once take CPUs 15 and 11. They are checked on uu with a short command (`true` under the
  script) after the deployment.
- The configuration loads; the plans are unchanged except uu's cores.
