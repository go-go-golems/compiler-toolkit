---
Title: 'Timed runs that answer fast: analysis, design and implementation guide'
Ticket: CTK-036
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://.gate.d/50-campaigns.ts
      Note: 'The timing family and its TIMED script (build then timed.sh in one job): F1, F3, F4; D1''s new declaration'
    - Path: repo://tools/bench/bench.ts
      Note: buildAll rebuilds programs on run --no-build (F2), rounds-outer loop and exit code (F7, F10); D1-D3 change it
    - Path: repo://tools/bench/programs.ts
      Note: Sequential program builds whose launch closures force the rebuild; D1's launch manifests
    - Path: repo://tools/gate/src/render.ts
      Note: 'The status line''s still-owed count (line 26): F9, D9'
    - Path: repo://tools/gate/src/scheduler.ts
      Note: 'timing/quietCores/memoryHeavy rules (917-941), timeout retry (725-729), history (662-667): F3, F4, F8; D5, D6'
    - Path: repo://tools/uu/timed.sh
      Note: The reserved-CPU protocol every timed run goes through; D7's per-lane lock
    - Path: repo://ttmp/2026/12/08/CTK-036--timed-runs-that-answer-fast-build-in-parallel-outside-the-timed-core-paired-a-b-on-one-core-early-stopping-itemized-timing-scaled-timeouts-and-the-memory-heavy-rule-recalibrated/scripts/01-timeline-from-snapshot.py
      Note: Reconstructs the requests' job timelines and gate-core use from gated's saved state (read-only)
ExternalSources: []
Summary: 'Why a before/after speed measurement of one change took two hours on 2026-12-08 while uu''s gate cores sat idle, and how to make timed runs answer in minutes: build outside the timed job and in parallel, a paired A/B comparison interleaved on the one reserved core, early stopping per cell, one item per workload, timeouts and estimates from the arguments, a recalibrated memory-heavy rule, an expected-not-runnable cell, and a status line that says what is running.'
LastUpdated: 2026-12-08T16:40:00-05:00
WhatFor: 'The guide an implementer of CTK-036 reads first: the gate and the timing path from the ground up, the evidence, the analysis, the design with APIs, and the phased plan'
WhenToUse: Before changing tools/bench, tools/uu/timed.sh, the timing family in .gate.d/, or the scheduler's timing, quiet-core and memory-heavy rules
---

# Timed runs that answer fast: analysis, design and implementation guide

This guide is for the person who will implement ticket CTK-036. It assumes you know TypeScript, Node and Linux. It does
not assume you know this repository's gate, its benchmark runner or its test machines: Part I explains them from the
ground up, with the files and functions to read. Part II reconstructs what happened on 2026-12-08, from the
server's log, the job directories and the scheduler's saved state. Part III takes each problem to its cause in the code.
Part IV is the design, with types, pseudocode and tests. Part V estimates the gain and plans the work in phases.

All times are UTC. uu's job logs print US Eastern time (UTC−5); every such time below has been converted. Every number
comes from a file or command named beside it; numbers that are estimates say so and show how they were derived. The
evidence was read on 2026-12-08 at main 9f3b7f5 (this worktree) and `ctk-032/eh` a55621e.

## Summary

**What happened.** A developer landing WebAssembly exception handling (CTK-032) wanted to know what it costs in speed:
the change adds a check of a pending exception (a C call, `ctkw_exn_pending`) after every `call_indirect` and every
call that can reach an import, in every module. They sent two timed runs through the gate, one of main ("before",
r1379) and one of their branch ("after", r1454), each over every benchmark workload with three builds and five rounds.
Each run went the same way. Its first attempt was **stopped by its 20-minute timeout** in round 2 of 5, and everything
it had measured was lost. The second attempt, with 40 minutes, did the whole job:

- it first **built** every benchmark on **one core** (6.0 min in r1379, 5.9 in r1454), inside the timed job, while
  holding uu's `timing` resource;
- then **built the program workloads again**, this time on the reserved timing CPU itself (5.9 and 6.1 min);
- then **measured** for 24.6 and 24.8 min.

r1379 took 56.5 min and ended `FAIL` because of one *cell* (one workload built one way) that cannot work on main. While it ran, a checkpoint of the
same developer waited 39.7 min for one 1.9-minute job, because memory-heavy jobs are not admitted beside a timed run,
and a third request (a timing of another tree) waited 30.2 min and was cancelled. During the timed jobs, uu's twelve gate
cores were 0–27 % busy. r1454 repeated the pattern an hour later: 56.8 min, the first attempt lost the same way, and
`FAIL` again, this time because `micropython/micropython ours` trapped at run time on the branch. The run had printed
that trap in round 1, before 20:38:12; the request reported it at 21:14:58 (§6.4). From the first submission to having
both numbers took 2 h 10 min, and 1,280 gate core-minutes sat idle while timed jobs ran (§7).

**Why.** The timing family is one shell command that builds and then measures, so the build holds the timing resource
and gets one core (§8.1). The benchmark runner rebuilds the programs inside the timed command (§8.2). The timed job is
one item, so a timeout loses everything (§8.3). The timeout and the estimate are fixed per family, not derived from the
arguments (§8.4). Every run times `clang`, which cannot differ between the two trees (§8.5). "Before" and "after" are
two runs an hour apart, compared afterwards (§8.6). Nothing answers before the end (§8.7). The memory-heavy exclusion
was never measured with memory-bound workloads (§8.8).

**What to change.** Build both trees outside the timed job, in parallel, without holding `timing` (D1). Measure "before"
and "after" in one timed run, interleaved round by round on the one reserved core (D2). Stop each comparison as soon as
it is decided, and stop the whole run early when the first, most sensitive workloads already answer the question (D3).
Make each workload an item, so results stream out and survive a timeout (D4). Derive timeouts and estimates from the
arguments and from measured costs (D5). Recalibrate the memory-heavy rule with memory-bound workloads (D6). Smaller
fixes: an "expected not runnable" cell (D8) and a status line that says a job is running (D9). A second timed lane is
an option with a cost (D7).

**What it gains.** For the same question, the timing resource would be held about 34–40 min instead of 113 min, the
first answer (the most call-heavy kernel, both builds) would arrive about 6–7 min after submission instead of more than
two hours, and gate jobs would not wait behind a build. §21 works the numbers out.

---

# Part I — The system, from the ground up

## 1. Why this repository times things, and what "reported, not gated" means

The repository is a compiler toolkit: front ends (C, WebAssembly), a shared intermediate representation called **mid**,
and native backends (x86-64, AArch64, RV32) (`AGENTS.md`, `README.md`). A change to a compiler can make generated
code faster or slower. The repository separates two questions:

- **Is it correct?** This is *gated*: a change may not land unless every affected suite passes (unit tests, the
  WebAssembly spec suite, C corpora, real-world programs, the benchmarks' checksums).
- **Is it fast?** This is *reported, not gated*: "speed and size, measured with the app's documented protocol and
  recorded in the diary. A slowdown is a finding to explain" (`AGENTS.md`, "Gates: correct output, not identical
  output"). A timed run never blocks a change; it produces numbers a person reads.

The documented protocol for speed is a **timed run** on a test machine called **uu**, sent through the same scheduler as
every test request: `tools/bench/uu.sh LABEL [bench options…]`. A timed run of one tree answers "how fast is this
tree?". The question a developer usually has is different: "how much faster or slower is my branch than the commit it
started from?". Today that question takes two timed runs and a manual comparison. This ticket is about answering it
directly, quickly, and without wasting the machine.

## 2. The machines

### 2.1 uu

uu is an AMD Ryzen 9 3950X: 16 cores, 32 hardware threads (two per core, SMT), one socket, 62 GiB of memory, Ubuntu
22.04 (`tools/uu/README.md` line 3; `lscpu` and `free -g` on uu, read 2026-12-08). Its L3 cache is 64 MiB in four
instances of 16 MiB, each shared by four cores. Linux numbers the first thread of core *c* as CPU *c* and its SMT
sibling as CPU *c*+16 (`/sys/devices/system/cpu/cpu15/topology/thread_siblings_list` is `15,31`):

```text
            L3 group 0          L3 group 1          L3 group 2          L3 group 3
          (16 MiB shared)     (16 MiB shared)     (16 MiB shared)     (16 MiB shared)
        +----------------+  +----------------+  +----------------+  +----------------+
cores   |  0   1   2   3 |  |  4   5   6   7 |  |  8   9  10  11 |  | 12  13  14  15 |
CPUs    | 0,16 ... 3,19  |  | 4,20 ... 7,23  |  | 8,24 ... 11,27 |  |12,28 ... 15,31 |
        +----------------+  +----------------+  +----------------+  +----------------+
use     |<----------- the gate: 12 cores, jobs pinned per core ----->|  | reserved for   |
        |                                                          |  | timing; the    |
        |                                                          |  | timed command  |
        |                                                          |  | runs on CPU 15 |
        +----------------------------------------------------------+  +----------------+
shared by all four groups: memory controllers and bandwidth, the chip's power and boost budget
```

(`/sys/devices/system/cpu/cpu{0,4,8,12}/cache/index3/shared_cpu_list` on uu: `0-3,16-19`, `4-7,20-23`, `8-11,24-27`,
`12-15,28-31`.)

The rules of the machine (`tools/uu/README.md`, "The reserved L3 group" and "Timed runs"):

- **The reserved group.** Cores 12–15 (CPUs 12–15 and 28–31) are reserved for timed runs. Everything started through
  `~/ctk-uu/env` is pinned to CPUs 0–11 and 16–27.
- **The gate's share** is the other 12 cores. `.gate.d/01-hosts.ts` lines 96–110 declare uu's `cores` as the twelve
  strings `'0,16'`, `'1,17'`, … `'11,27'`, each a core and its SMT sibling. A job runs pinned to as many of them as it
  is wide.
- **The timed command** runs pinned to CPU 15. Its sibling (31) and cores 12–14 stay idle, so it has a core, its L2
  and a 16 MiB L3 to itself. Memory bandwidth and the power budget stay shared with the rest of the chip.

The cores of one chip are not identical. The firmware ranks them, and Linux exposes the ranking as ACPI CPPC
`highest_perf` per CPU. On uu (`/sys/devices/system/cpu/cpuN/acpi_cppc/highest_perf`, read 2026-12-08):

| CPU | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| highest_perf | 236 | 236 | 231 | 226 | 221 | 211 | 216 | 206 | 201 | 191 | 186 | 196 | 181 | 171 | 166 | 176 |

Even inside the reserved group, CPU 14 (166) and CPU 15 (176) differ. This matters in §11.3: two programs timed at the
same moment on two different cores are not measured on equal hardware.

### 2.2 bling

bling is an NVIDIA GB10 (AArch64). The gate may use at most four of its cores, and only what the owner's other
projects leave (`shared: true`, `.gate.d/01-hosts.ts` lines 111–120). It has no reserved timing CPU (no `timing:
true`), so every timed run of this repository runs on uu.

## 3. The gate in one chapter

"The gate" (`tools/gate`) answers "does this tree pass?" for every agent and person working on the repository at once.
Its user guide (`tools/gate/docs/user-guide.md` §1.2) names three parts:

- **The planner** (`tools/gate/src/plan.ts`) turns an *event* (the reason for a request: `test`, `checkpoint`, `pr`,
  `timing`, …) and the tree's changes into a list of *demands*: which checks, on which architecture.
- **gated, the server** (`tools/gate/src/server.ts`, `src/remote.ts`, with the core in `src/scheduler.ts`), runs on
  uu. It is one scheduler for every requester: it decides which job runs where and when, keeps evidence of what
  passed, and keeps its state on disk (`~/ctk-uu/gated/state/scheduler.json`).
- **Evidence** makes passes reusable across trees (not needed for this ticket: a timed run is never evidence).

The repository describes itself to the gate in numbered TypeScript scripts in `.gate.d/` (suites, hosts, events, the
timing family). The gate itself knows nothing about the repository.

### 3.1 The objects: requests, demands, jobs, items, records

These five objects appear in every message the gate prints. Their types are in `tools/gate/src/types.ts`.

- A **request** (`RequestSpec`, `RequestState`) is what a client submits: a requester (the worktree's directory name),
  a task (the branch, or `timing/LABEL`), an event, a tree hash, and demands. Its id looks like `r1407`.
- A **demand** (`Demand`, `types.ts` lines 39–81) is one check family on one architecture for some items: family,
  variant, arch, items, cores, `fixedMs` and `perItemMs` (the time estimate), `timeoutMs`, `needs` (data or exclusive
  resources), and flags such as `preemptible`, `memoryHeavy`, `after` (labels of demands that must end first).
- A **job** (`Job`) is a demand's work placed on a host: an id like `j1413`, the items it runs, its state (`queued`,
  `running`, `stopping`, `done`, `cancelled`), when it was queued, started and ended, its attempt number and timeout.
- An **item** is the smallest unit a check reports on: a spec script, a corpus program, a test file. A suite without a
  lister is a single item.
- A **record line** (schema `ctk-records/2`, `tools/gate/records.ts` lines 9–27) is one JSON line per finished item:
  `{"schema":"ctk-records/2","item":"…","key":"…","outcome":"pass","ms":123}`. The runner appends it to the file
  named by the environment variable `GATED_RESULTS`; it reads the items to run from the file named by `GATED_ITEMS`
  (user guide §3.1, "The job contract").

A concrete instance from 2026-12-08 (from the scheduler's saved state, read with this ticket's
`scripts/01-timeline-from-snapshot.py`): request **r1407** (`eh-land`, `checkpoint`, task `ctk-032/eh`) had twelve
demands. One of them, `corpus/torture engine=native @x64`, became job **j1413** with **1,644 items** (one per GCC
torture-test program), 4 cores, `memoryHeavy`, timeout 30 min. It was queued at 19:21:59, started at 20:01:42 and
ended at 20:03:39. Its runner wrote one record line per program.

### 3.2 Events and ranks

The planner's event table is `.gate.d/90-events.ts`. The `timing` event (lines 86–95) takes no suites
(`take: []`); it plans the configuration's one timing family (§4.2). Each event has a **rank**, used to order queued
jobs: `timing` 0, `test` 1, `checkpoint` 2, `integrate` and `pr` 3, `sweep` 5, `campaign` 6
(`tools/gate/src/policy.ts` line 15). Every five minutes a queued job waits raises it one rank (aging), so a checkpoint
job that has waited ten minutes has rank 0 (user guide §7.2). That is why `explain r1407` printed `rank 0` for a
checkpoint job.

### 3.3 The server, the executors, `hostd`, `job.json`

The server runs on uu as a user process under `~/ctk-uu/gated/`. Each host has an **executor**
(`tools/gate/src/hostd.ts`): uu's is the server's child, bling's the server's ssh child. To start a job, the server's
driver (`src/remote.ts` `start`, lines 398–420) picks the job's CPUs and sends the executor a start message. The
executor writes a **job directory** `~/ctk-uu/gated/jobs/<server-id>-<job-id>/` with a `job.json` and starts
`node TREE/tools/gate/agent.ts --job DIR` (the tree's own job code, `tools/gate/job.ts`), detached. The job runs its
command under `taskset -c <cpus>` (`job.ts` line 262), appends to `log`, and writes item lines to `results.jsonl`,
which the executor streams to the server.

Here is r1454's first job file, `~/ctk-uu/gated/jobs/0cfb9f-j1455/job.json`, with the shell script elided:

```json
{"schema":"ctk-gated-job/1","id":"0cfb9f-j1455",
 "tree":"/home/manuel/ctk-uu/gated/trees/416725587ea7676e","run":{"tool":"tools/gate"},
 "argv":["bash","-c","<the TIMED script, §4.3>","timed","eh-final-9fb10f8","9fb10f8",
         "--workloads","kernels,programs","--builds","clang,ours,ctkc","--rounds","5"],
 "items":["timed"],"coarse":true,"cpus":"0,16","timeoutMs":1200000,"commit":"9fb10f8",
 "host":"uu","arch":"x64","root":"/home/manuel/ctk-uu",
 "env":{"CTK_THIRD_PARTY":"~/ctk-uu/_third_party","CTK_NO_TIMING_WAIT":"1"}}
```

What to notice:

- `items: ["timed"]` and `coarse: true`: the whole run is **one item**. A coarse job writes its single record line
  only when its command exits (`job.ts` lines 280–295). A job that is stopped writes none.
- `cpus: "0,16"`: the job got one gate core. The timing family declares `jobs: 0` (no gate cores), but the driver
  takes at least one: `h.cores.take(Math.max(1, j.width ?? j.cores))` (`remote.ts` line 408). The scheduler counts
  the job as 0 cores (`npm run gate -- hosts` printed `j1455 bench/timed @x64, 1 items, 0 cores`).
- `timeoutMs: 1200000`: 20 minutes, from the family's `timeout: 20`.

### 3.4 Resources: `timing`, `quietCores`, `memoryHeavy`

Three declarations make a timed run quiet. They are enforced in `Scheduler.tryStart`
(`tools/gate/src/scheduler.ts` lines 880–990).

1. **`timing` is an exclusive resource.** uu declares `timing: true` (`01-hosts.ts` line 105), which the
   deployment turns into `exclusive: { timing: 1 }` (`src/deploy.ts` line 83). The timing family declares `needs: ['timing']`. A job holds the resource
   from its start to its end; a second job that needs it waits with `timing on uu is held by jNNN`
   (scheduler.ts lines 911–915).
2. **`quietCores`** caps other work beside a timed job. While a job that needs `timing` runs on a host (or waits to
   start there), other jobs may use at most `quietCores` cores of it (lines 924–930), and a timed job waits for the
   host to come down to the cap, stopping preemptible work above it (lines 931–940 and 1066–1084). uu's `quietCores`
   is 12, all of the gate's cores (`01-hosts.ts` line 109), so on uu this cap never bites.
3. **`memoryHeavy`** marks a suite whose jobs use much memory. While a timed job holds or waits for `timing` on a host,
   no memory-heavy job starts there (lines 917–923):

   ```ts
   const quietBy = this.quiet.get(h.spec.name);
   if (quietBy && quietBy !== j.id && !timed) {
     if (j.memoryHeavy) {
       why ||= `memory-heavy: it waits while ${quietBy} times on ${h.spec.name}`;
       j.blockKind = 'quiet';
       continue;
     }
     …
   ```

   The memory-heavy suites are `corpus/torture/*` ("1,644 programs compiled and run four at a time",
   `.gate.d/30-suites-c.ts` line 55) and the real-world suites of xz ("liblzma compiled whole into each of 19
   programs") and MicroPython ("the MicroPython interpreter compiled whole, several programs at once")
   (`.gate.d/36-suites-realworld.ts` lines 44–47, applied at line 87).

The rule is "the timed job holds `timing`", not "the reserved CPU is measuring". Whatever the timed job does (build,
wait, measure) the rule applies for its whole life.

### 3.5 Timeouts and retries

When a running job reaches `startedAt + timeoutMs`, the scheduler marks it `stopping` and sends a kill
(`scheduler.ts` lines 847–850). The executor sends SIGTERM to the job's process group. When the job ends, the items
without an outcome are handled by `unfinished` (lines 714–733): on the first attempt, a new job runs them once more with
twice the timeout:

```ts
if (end.kind === 'stopped' && reason === 'timeout') {
  if (this.policy.retryTimeout && j.attempt === 1) {
    const c = this.continueJob(j, rest, now, { attempt: 2, timeoutMs: j.timeoutMs * 2, queuedAt: now, bad });
    …
    return;
  }
  this.deliver(j, rest, () => ({ outcome: 'timeout', … }));
```

For a suite with 1,644 items, "the rest" is the programs not yet run. For a coarse job, "the rest" is everything: the
single item has no outcome until the command exits. A timed job that times out therefore starts again from the
beginning, build included.

### 3.6 Estimates and the forecast

Every demand carries an estimate. The catalogue makes it from the family's declared `minutes` (`src/catalogue.ts`
lines 243–260): a fixed part of 15 % of the total, at most 8 s, and the rest spread over the items:

```ts
const total = f.minutes * MIN;
const fixedMs = Math.min(total * 0.15, 8_000);
… perItemMs: (total - fixedMs) / f.items.length, timeoutMs: f.timeoutMin * MIN,
```

For the timing family (`minutes: 6`, one item) that is `fixedMs` 8,000 and `perItemMs` 352,000 (6 min in all).

The scheduler then learns. When a job ends `done`, it updates a **history** keyed by `family|variant|arch` with the
measured time per item, as an exponential average (scheduler.ts lines 662–667), and estimates jobs from the history
when it has one (lines 442–449):

```ts
const per = Math.max(0, (end.ms ?? ran) - j.fixedMs) / j.items.length;
this.history.set(key, seen ? { perItemMs: seen.perItemMs * 0.7 + per * 0.3, n: seen.n + 1 }
                          : { perItemMs: per, n: 1 });
```

The **forecast** (`Scheduler.forecast`, line 1245; `docs/scheduler.md` lines 127–136) runs the scheduler forward on a
copy of its state, ending each running job at its estimate (or, past it, a tenth of the estimate later). `explain` and
`status` print its result ("expected to end in about 10 min (measured times)").

### 3.7 What `status`, `explain` and `hosts` print

- `npm run gate -- status ID` renders a request with `render()` (`src/render.ts` lines 15–49). Its second line counts
  items: `${run} items run`, then `${pending} still owed` (line 26). A pending item is one without an outcome, whether
  its job is queued or running.
- `npm run gate -- explain ID` says why each job is not running, or, for a running one, `running on uu for 16.0 min,
  about 0 s left` (scheduler.ts line 1226), then the forecast.
- `npm run gate -- hosts` lists each host's capacity, load and running jobs.

All three are read-only; `docs/cli.md` lines 297–420 documents them.

## 4. The timing path, end to end

This chapter follows one timed run from the developer's command to the numbers on their laptop.

```text
laptop (worktree)                    uu: gated (server)                 uu: job j1455 (CPUs 0,16)
-----------------                    ------------------                 -------------------------
tools/bench/uu.sh LABEL ARGS
  -> gate timing --label L -- ARGS
     plan the `timing` event,
     fill the family's argv,
     upload the worktree  ---------> trees/<tree>/
     submit the request  ----------> queue: rank 0, needs `timing`
                                     start when uu is quiet  ---------> bash -c TIMED …
                                                                         1. bench.ts build ARGS
                                                                            (one core: 0,16)
                                                                         2. timed.sh RES bench.ts run
                                                                            --no-build ARGS
                                                                            (CPU 15: rebuild programs,
                                                                             then the rounds)
                                                                         -> results.jsonl: 1 line
     wait for the verdict  <-------- verdict when the job ends
     rsync the results  <----------- ~/ctk-uu/results/LABEL.{json,md,csv,state.txt}
```

### 4.1 The command: `tools/bench/uu.sh` and `gate timing`

`tools/bench/uu.sh LABEL [bench options…]` checks the label and runs
`node tools/gate/bin/gate.ts timing --label "$label" --out "$out" -- "$@"` (`tools/bench/uu.sh` line 18). The gate's
`timing` command (`docs/cli.md` lines 282–295; `src/cli.ts` lines 352–357) plans the `timing` event, takes the first
timing family, and fills its argv: `{label}` becomes the label, `{commit}` the worktree's HEAD (with `+` when it has
changes), and the element `{args}` the arguments after `--`:

```ts
const argv = timing!.timing!.argv.flatMap(x => (x === '{args}' ? extra
  : [x.replaceAll('{label}', label).replaceAll('{commit}', commit)]));
requests = requests.map(r => ({ ...r, task: `timing/${label}`,
  demands: r.demands.map(dm => (dm.family === timing!.name
    ? { ...dm, params: { argv: JSON.stringify(argv), label, commit } } : dm)) }));
```

The argv travels as the demand's `params.argv`; it is part of what makes two jobs "the same work". The client uploads
the worktree to `~/ctk-uu/gated/trees/<tree>/` (`src/deploy.ts` `upload`, lines 183–201), submits, and waits. When the
request ends, and only when the client waited for it (not with `--detach`), it copies the family's result files from uu
with rsync (`cli.ts` lines 391–397).

### 4.2 `g.timing`: the timing family

A `.gate.d/` script declares the timing family with `g.timing(def)`. Its fields (`docs/config-api.md` §7 lines 484–502;
type `Timing extends FamilyDecl`, `tools/gate/types.ts` lines 166–203):

| field | meaning | this repository's value (`.gate.d/50-campaigns.ts` lines 36–49) |
|---|---|---|
| `name` | family name | `bench/timed` |
| `what` | one line | `a timed tools/bench run on the reserved CPU of a host with timing` |
| `arch` | architectures | `['x64', 'arm64']` (only uu has `timing`, so x64 in practice) |
| `jobs` | gate cores a job keeps busy; 0 = none of the gate's | `0` |
| `minutes` | expected wall time of all items | `6` |
| `timeout` | minutes until the job is stopped | `20` |
| `items` | its items | `['timed']` (one item) |
| `workspaces`, `inputs` | what it reads | `tools/bench`; `tools/uu/timed.sh`, `tools/uu/calib.c`; tools node, cc, clang, gcc, make |
| `needs` | data and exclusive resources | `['timing']` |
| `argv` | the command; `{label}`, `{commit}`, and an `{args}` element | `['bash', '-c', TIMED, 'timed', '{label}', '{commit}', '{args}']` |
| `results` | where results are on the server's host and where the client copies them | `{ dir: 'ctk-uu/results', files: ['{label}.json', '{label}.md', '{label}.csv', '{label}.state.txt'], to: 'tools/bench/out/results' }` |

There is exactly one timing family; a second makes the `timing` event fail to plan (user guide §10.5). A task that needs
a different timed command replaces it in a later script: `g.timing.replace('bench/timed', t => ({ ...t, argv: … }))`.

### 4.3 The TIMED script

The family's command is a bash script (`.gate.d/50-campaigns.ts` lines 10–15):

```bash
set -euo pipefail
label=$1 commit=$2; shift 2
res=$HOME/ctk-uu/results/$label
n="node --conditions=ctk-source --stack-size=4000"
$n tools/bench/bench.ts build "$@"
CTK_COMMIT=$commit CTK_GATED_TIMING=1 bash tools/uu/timed.sh "$res" $n tools/bench/bench.ts run --no-build \
  --label "$label" --out "$res.json" "$@"
```

Two steps in one job: a build, then a timed run. Both run inside the job's `taskset -c 0,16`; `timed.sh` then moves
its own command to CPU 15.

### 4.4 `tools/uu/timed.sh`

`timed.sh OUT_STEM CMD…` (79 lines) runs one command on the reserved group:

1. **Lock** (lines 140–144): `flock` on `~/ctk-uu/.timing.lock`, so two timed runs never overlap even outside the gate.
2. **Re-pin** (lines 153–161, 173): every process of the user that does not have `CTK_UU_TIMING` in its environment
   is moved to CPUs 0–11,16–27, before the run and every 5 s during it.
3. **Wait for idle** (lines 162–169): until the reserved CPUs are under 3 % busy over 2 s, at most 2 minutes.
4. **Clock** (lines 170–174): `calib.c`, a chain of dependent adds, measures CPU 15's effective clock in MHz.
5. **Run** (lines 176–181): prints `before: load …; cpu 15 at N MHz; <time>` into `OUT_STEM.state.txt`, then runs the
   command with `CTK_UU_TIMING=1 … taskset -c 15 CMD`.
6. **Record** (lines 182–187): `after: load …; <time>; <seconds> s; exit <rc>`, the other reserved CPUs' busy
   percentages, and the clock after.

### 4.5 `tools/bench/bench.ts`: the benchmark runner

`bench.ts` (448 lines; `tools/bench/README.md`) times *workloads × builds × engines* in *rounds*.

**Subcommands** (header lines 3–9): `build` builds what a run of the selection needs and stops; `run` builds (unless
`--no-build`), runs and writes `FILE.json/.md/.csv`; `check` runs each build once and compares results (the gated
benchmark-checksum suite); `report` renders results files, combining several.

**Workloads** (README "Workloads"):

- **Kernels**: 13 C programs from `apps/wasm/bench` (fib, sieve, matmul, nbody, mandelbrot, fannkuch, sha256,
  chacha20, crc32, quicksort, xorshift64, jacobi2d, binary_trees), each exporting `bench_run(n)` and returning a
  checksum. A kernel's round is a fresh driver process (`bench-native`) that makes 1 untimed and 9 timed calls; the
  round's sample is the median of the 9 (`kernels.ts` `runHost`, lines 152–162).
- **Programs**: 27 real programs from `apps/c/realworld` whose manifest has a `workload` (CoreMark, 19 Embench
  programs, zlib, chibicc, two MicroPython workloads, xz, zstd, Doom). A program's round is one run in a fresh
  directory, judged by the workload's check; the sample is its wall time (`programs.ts` `runProgram`, lines 126–139).

**Builds** (README "Builds"): `clang` (clang -O2, native: the baseline), `ours` (clang to wasm32, then this
repository's backend), `ctkc` (this repository's C compiler to mid, then the backend), and more. `--extra NAME=DIR` adds
a kernel build from prebuilt objects `DIR/<k>.so`, e.g. another tree's compiler (header line 16; `kernels.ts` `soPath`,
lines 85–93). `--extra` works for kernels only.

**How the build works.** `buildAll` (lines 272–280) calls `buildKernels` (`kernels.ts` lines 108–140) and
`buildPrograms` (`programs.ts` lines 74–123). Both loop sequentially, one compile at a time. `--jobs` exists only for
the P4 cycle model's worker processes (header line 21, lines 226–254). And `buildAll` builds programs **always**:

```ts
/** build what the selection needs (kernels only with o.build;
 *  programs always: their run commands come from it) */
export async function buildAll(o: Options): Promise<Built> {
  …
  const tools = !o.kernels.length ? {} : o.build ? buildKernels(o.work, own, o.kernels, log) : kernelTools();
  const progs = o.programs ? await buildPrograms(o.work, pb, o.programs, log, o.offline) : [];
```

`--no-build` skips kernel builds only. A program's launch command is produced by building it, so `run --no-build`
rebuilds every program.

**Rounds** (lines 314–358). A round runs every cell once: kernel by kernel, each build in turn; then program by
program, each build in turn. The rounds are the outer loop, so a slow drift of the machine touches every build alike.

**Statistics** (`stats.ts`). A cell's samples are its rounds. It reports the median, minimum, maximum and spread
`(max − min) / median`, and is flagged noisy (`~`) when the spread exceeds 10 % (`NOISY = 0.1`, line 143). Ratios are
of medians against the baseline (default `clang`), with geometric means.

**Results** (`results.ts`, schema `ctk-bench/1`, README "Results"): `label`, `started`, `finished`, `commit`,
`machine`, `tools`, `config`, `timing`, `rounds[]` (each round's start, seconds, clock and interference) and `cells[]`
(one per workload × build × engine: samples, median, min, max, spread, noisy, checksum, expected, ok, error). `report`
combines several files cell by cell (`combine`, lines 121–155), appending samples.

**Exit code** (lines 420–425): `run` exits 1 when any cell is not ok, whether its result was wrong or its build failed.

### 4.6 What the gate does with the result

The coarse job's single record line comes from the command's exit status: r1379's second job wrote
`{"schema":"ctk-records/2","item":"timed","key":"suite","outcome":"fail","ms":2189924,"error":"exited 1"}`
(`~/ctk-uu/gated/jobs/0cfb9f-j1420/results.jsonl`). One failed item fails the request.

The job also records its neighbours: when a timed job starts and ends, the scheduler stores the cores and jobs beside it
and the host's load (scheduler.ts line 981; `remote.ts` lines 416–419), and the client prints them under the verdict.

---

# Part II — What happened on 2026-12-08

## 5. The question

CTK-032 lands WebAssembly exception handling from branch `ctk-032/eh` (worktree `compiler-toolkit-wt/eh-land`). Its
landing diary, "Findings to act on" 1 (`ttmp/2026/12/07/CTK-032--*/log/01-diary-landing-implementation-a.md` lines
74–77 on `ctk-032/eh`), says:

> *Cost on every program.* The poll after a call is a C call (`ctkw_exn_pending`) on x86-64 and AArch64, after every
> `call_indirect` and every call that can reach an import, in every module, EH or not. The benchmarks' checksums pass,
> but A measured no timing. To measure (tools/bench, uu reserved CPU) and probably make the poll a load.

So the developer sent two timed runs with the same arguments, `--workloads kernels,programs --builds clang,ours,ctkc
--rounds 5`: one of main 9f3b7f5 from a detached worktree `compiler-toolkit-wt/eh-main-9f3b7f5` (label
`eh-base-9f3b7f5`), and one of the branch at 9fb10f8 (label `eh-final-9fb10f8`). A third, of implementation A's original
tree (`eh-a-f2ed7f0`), was sent and later cancelled.

The most sensitive kernel is `kernel/fib`: recursive calls, nothing else. A per-call cost shows there first.

## 6. The timeline

### 6.1 Sources

- `~/ctk-uu/gated/server.log` lines 261–271 (submissions, the stop lines, the cancel).
- The job directories `~/ctk-uu/gated/jobs/0cfb9f-j{1380,1420,1455,1456}/`: `job.json`, `status.json` (start),
  `end.json`, `stop`, `log`, `results.jsonl`.
- `~/ctk-uu/results/eh-base-9f3b7f5.{json,state.txt}` and `eh-final-9fb10f8.{json,state.txt}`.
- The scheduler's state `~/ctk-uu/gated/state/scheduler.json`, read with `scripts/01-timeline-from-snapshot.py`
  (queue, start and end times of every job of r1379, r1381, r1407, r1421, r1454).
- `npm run gate -- status r1454`, `explain r1454`, `hosts` (read-only), run during r1454, and `status r1454` after
  it ended.
- `scripts/03-timeline-diagram.py` draws §6.2 from the times in §6.3 and §6.4.

Inside a timed job, the phase boundaries come from the log: the job's start line (`#gate in … on CPUs 0,16; whole;
<time>`), timed.sh's `before:` line (the build has ended), the results file's `started` (the in-run program rebuild has
ended, `bench.ts` line 284) and its rounds' `started` and `seconds`.

### 6.2 The diagram

```text
UTC          19:00     19:20     19:40     20:00     20:20     20:40     21:00     21:20
             |         |         |         |         |         |         |         |
r1379 j1380    BBBRRRMMMMX
      j1420              BBBRRRMMMMMMMMMMMMF
r1381 j1382    ...............C
r1407 other            ooooo
      j1413            ....................T
r1421 (pr)                                  pppppppp
r1454 j1455                                         BBBRRRMMMMX
      j1456                                                   BBBRRRMMMMMMMMMMMMF

B  build on one core (CPUs 0,16), holding timing   R  programs rebuilt on CPU 15
M  measuring on CPU 15                             X  stopped by the 20-min timeout, all lost
F  ended, exit 1 (FAIL)                            .  queued
C  cancelled                                       o  r1407's other jobs (done by 19:31:41)
T  r1407's torture job (1.9 min)                   p  r1421, a pr request
```

(One character ≈ 2 minutes; drawn by `scripts/03-timeline-diagram.py` from the times in §6.3 and §6.4. The R/M split of
j1380 and j1455 is estimated from j1420's and j1456's measured durations: their logs have no timestamps between
timed.sh's `before:` line and the stop.)

### 6.3 Each timed job, phase by phase

| job | started | `bench.ts build` (1 core) | program rebuild on CPU 15 | rounds | ended | how |
|---|---|---|---|---|---|---|
| j1380 (r1379, attempt 1, 20 min) | 19:05:12 | to 19:11:25 (6.2 min) | ≈6 min (est.) | round 1, then part of round 2 (log line 348 `== round 2 of 5`, 22 cells of 120) | 19:25:12 | stopped: `timed out after 20.0 min` (server.log line 267) |
| j1420 (r1379, attempt 2, 40 min) | 19:25:12 | to 19:31:13 (6.0 min) | 19:31:13 to 19:37:07 (5.9 min) | 5 rounds, 293.6–296.0 s each, 19:37:07 to 20:01:42 (24.6 min) | 20:01:42 | exit 1 after 2,189.9 s (`end.json`); timed.sh `1829 s; exit 1` |
| j1455 (r1454, attempt 1, 20 min) | 20:18:12 | to 20:24:35 (6.4 min) | ≈6 min (est.) | round 1, then part of round 2 (log line 348, 25 cells) | 20:38:12 | stopped: `timed out after 20.0 min` (server.log line 271) |
| j1456 (r1454, attempt 2, 40 min) | 20:38:12 | to 20:44:08 (5.9 min) | 20:44:08 to 20:50:12 (6.1 min) | 5 rounds, 296.7–297.7 s each, 20:50:12 to 21:14:58 (24.8 min) | 21:14:58 | exit 1 after 2,206.3 s (`end.json`); timed.sh `1850 s; exit 1`; one failed cell (§6.4) |

Why both first attempts stopped in round 2: the build and the rebuild take about 12 min of the 20, and one round takes
about 4.9 min, so a 20-minute job reaches round 2 and never round 5.

The two attempts of r1454 printed the same failure at the same place: log line 334, `micropython/micropython ours:
trap: wasm trap: unreachable`, inside round 1 (line 227) and before `== round 2 of 5` (line 348). In j1456, round 1 ran
from 20:50:12 to 20:55:09 (the results' round `started` times), so the line was printed in that window; j1455 had
printed it before its stop at 20:38:12.

### 6.4 The requests

| request | what | submitted | ended | took | verdict |
|---|---|---|---|---|---|
| r1379 | timing of main 9f3b7f5 (`eh-base-9f3b7f5`) | 19:05:12 | 20:01:42 | 56.5 min | `FAIL`: one cell, `micropython/micropython ours host (malformed section id)` |
| r1381 | timing of A's tree f2ed7f0+ (`eh-a-f2ed7f0`) | 19:05:16 | 19:35:26 | 30.2 min queued | cancelled by its requester; last blocked `timing on uu is held by j1420` |
| r1407 | checkpoint of `ctk-032/eh` 9fb10f8 | 19:21:59 | 20:03:39 | 41.7 min | PASS by its suites (CTK-032 diary §5); the scheduler's item view says `fail` because it counts allowed failures |
| r1421 | pr of `ctk-032/eh` | 20:03:55 | 20:18:03 | 14.1 min | its memory-heavy jobs ran freely: no timed job was running |
| r1454 | timing of `ctk-032/eh` 9fb10f8 (`eh-final-9fb10f8`) | 20:18:12 | 21:14:58 | 56.8 min | `FAIL`: one cell, `micropython/micropython ours host (trap: wasm trap: unreachable)` |

The `FAIL` of r1379 is expected: clang's MicroPython WebAssembly uses exception-handling instructions, which main's
decoder (without EH) cannot read ("malformed section id"). It says nothing about speed.

The `FAIL` of r1454 is of another kind. Its cell `micropython/micropython ours` was built and then trapped when run (the
error of the program run, `bench.ts` line 346), while the same workload built with `ctkc` ran in every round (median
4,051.2 ms; clang's 1,977.8 ms), and `micropython-nothrow` ran with all three builds (`eh-final-9fb10f8.json`). Whether
this is a defect of the branch is CTK-032's question, not this ticket's; the CTK-032 landing diary at a55621e was
written before r1454 ended and does not mention it. For this ticket it matters twice: the two requests print the same
`FAIL` line although one is an expected gap and the other may be a bug (F10), and the trap was in the job's log
more than 36.7 min before the request reported it (F7).

The scheduler's own log lines for r1454 (from its saved state):

```text
20:18:12 submit: r1454 eh-land timing timing/eh-final-9fb10f8 on 416725587ea7676e:
         0 items from evidence, 0 shared, 1 jobs
20:38:12 timeout: j1455 bench/timed @x64 timed out on uu after 20.0 min;
         j1456 runs it once more with 40.0 min
21:14:58 done: r1454 eh-land timing timing/eh-final-9fb10f8: fail after 56.8 min
```

What `explain` said along the way:

- for r1407's torture job, as the CTK-032 developer read it at the time (an ended request cannot be explained again):
  `rank 0: memory-heavy: it waits while j1420 times on uu`, the message of scheduler.ts line 920;
- for r1379 (the same developer): `about 0 s left … some of its jobs have run past their estimates`;
- for r1454, read during this investigation: at 20:34 (16 min into j1455) `running on uu for 16.0 min, about 0 s
  left` and `expected to end in about 1 min (measured times; some of its jobs have run past their estimates)`; at
  20:38:49 (37 s into j1456) `running on uu for 37 s, about 11.2 min left` and `expected to end in about 10 min
  (measured times)`;
- `status r1454` throughout: `ACTIVE … 0 items run, 1 still owed`; after the end: `FAIL after 56.8 min … 1 items run …
  bench/timed @x64: fail: timed`.

## 7. Where the time went

Every number below is computed from the sources in §6.1. "Core-minutes" multiply cores by minutes.

| quantity | value | how |
|---|---|---|
| time the `timing` resource was held, r1379 | 56.5 min | 19:05:12 to 20:01:42 |
| time the `timing` resource was held, r1454 | 56.8 min | 20:18:12 to 21:14:58 |
| lost to timeouts | 40.0 min | j1380 and j1455, 20.0 min each, nothing kept |
| single-core build inside timed jobs, CPU 15 idle meanwhile | 6.2 + 6.0 + 6.4 + 5.9 = 24.5 min | the four jobs' build phases |
| programs rebuilt on the reserved CPU | 5.9 min (j1420) and 6.1 min (j1456), measured; about the same in every attempt | the results' `started` minus timed.sh's `before:` |
| measuring, per completed attempt | 24.6 min of 36.5 (67 %); 24.8 min of 36.8 (67 %) | j1420: rounds from 19:37:07 to 20:01:42; j1456: from 20:50:12 to 21:14:58 |
| share of each round spent timing `clang` | 90 of 295 s (31 %) | `scripts/02-cell-costs.py` on `eh-base-9f3b7f5.json` |
| uu's 12 gate cores used by other jobs while timed jobs ran | j1380 64.5 of 240.1 core-min (27 %); j1420 14.9 of 438.1 (3 %); j1455 0.0 of 240.0 (0 %); j1456 0.0 of 441.3 (0 %) | `scripts/01-timeline-from-snapshot.py` |
| gate core-minutes idle while timed jobs ran | 175.6 + 423.1 + 240.0 + 441.3 = 1,280.0 (21.3 core-hours) | 12 × duration minus the above, summed |
| r1407's verdict delayed by the memory-heavy rule | 32.0 min | its other jobs had ended by 19:31:41; torture started 20:01:42; the verdict came at 20:03:39 |
| r1407's torture job queued | 39.7 min, for a 1.9-min job | 19:21:59 to 20:01:42 |
| r1381 queued behind r1379, then cancelled | 30.2 min | 19:05:16 to 19:35:26 |
| forecast error at j1456's start | about 11.2 min left predicted, 36.2 min actual | `explain r1454` at 20:38:49 vs j1456's end at 21:14:58 |
| time from the first submission to having both numbers | 2 h 10 min (129.8 min) | 19:05:12 to 21:14:58 |
| a failing cell already in the log, request still `ACTIVE` | more than 36.7 min | j1455 printed the trap before 20:38:12; `FAIL` at 21:14:58 |

uu's load average stayed low throughout: 1.55 at 19:11:25, 2.39 at 19:31:13, 1.10 at 20:01:42, 1.51 at 20:24:35
(timed.sh's `before:`/`after:` lines), and `1.12 1.39 2.32 of 32 CPUs` in `hosts` at 20:34; 1.14 at 20:44:08 and 1.04
at 21:14:58 (j1456's `before:` and `after:`).

---

# Part III — Analysis

Each finding: what was observed, its cause in the code, and its consequence. The design part refers to them as F1–F11.

## 8. Findings

### 8.1 F1: The build runs inside the timed job, on one core, while holding `timing`

- **Observed.** Every attempt spent 6.0–6.4 min in `bench.ts build` on CPUs 0,16 (§6.3), while the scheduler counted
  the job as 0 cores and the other 11 gate cores were nearly idle (§7).
- **Cause.** The family's command is one script that builds, then measures (`.gate.d/50-campaigns.ts` lines 10–15).
  The job holds `timing` from its start (scheduler.ts line 985, `h.held[n]`), so the build holds it too. The job gets
  one core: the family says `jobs: 0` (line 40) and the driver takes `max(1, …)` (`remote.ts` line 408). The build
  itself is sequential: `buildKernels` and `buildPrograms` compile one thing at a time (`kernels.ts` lines 108–140,
  `programs.ts` lines 85–120), and `bench.ts` has `--jobs` only for the P4 model (header line 21).
- **Consequences.** About 6 min per attempt of the reserved CPU doing nothing. Every rule tied to `timing` (no second
  timed run, no memory-heavy job on uu) applies during a phase in which nothing is timed: r1407's torture job waited
  through j1420's whole build (19:25:12–19:31:13). The one core the build uses is not in the scheduler's accounts.

### 8.2 F2: The programs are built a second time, on the reserved CPU

- **Observed.** In j1420, timed.sh's `before:` line is at 19:31:13; the results' `started` is 19:37:07. In between, the
  log repeats every `build: <program> <build>: ok` line of the build step (log lines 128–226).
- **Cause.** `bench.ts run --no-build` still calls `buildPrograms`: "programs always: their run commands come from it"
  (`bench.ts` lines 272–279). A program's launch command is a closure made while building it (`programs.ts` lines
  102–118: `P.launch.set(b, …)`), so nothing records it for a later `run`. The uu.sh header says it outright: "Program
  workloads build inside the timed command (their run commands come from the build)" (`tools/bench/uu.sh` line 10).
- **Consequence.** 5.9 min of the reserved CPU per attempt spent compiling, inside timed.sh, after a build that already
  produced the same files.

### 8.3 F3: The timed job is one coarse item, so a timeout loses everything

- **Observed.** j1380 and j1455 were stopped in round 2 of 5 (§6.3). Their `end.json` say `"stopped":true` and their
  job directories have no `results.jsonl`. The retries started over with the build.
- **Cause.** `items: ['timed']` (`50-campaigns.ts` line 43) and an argv without `runner: 'items'` make the job coarse
  (`remote.ts` line 414). A coarse job writes its single line only when the command exits (`job.ts` lines 280–295).
  `bench.ts run` writes its results only at the end (`write`, lines 381–389, called at line 419 after `runAll`). The
  retry continues "the items without an outcome", which is the whole run (scheduler.ts lines 725–729).
- **Consequence.** 40.0 min of the timing resource produced nothing. The measured round of each stopped attempt exists
  only as text in its log.

### 8.4 F4: The timeout and the estimate are per family, not per request

- **Observed.** Both requests ran with a 20-minute first timeout, though their arguments needed about 36.5 min. The
  forecast said "about 0 s left" for a job with 20 min to go, and "about 11.2 min left" for one with about 36.
- **Cause.** `timeout: 20` and `minutes: 6` are constants of the family (`50-campaigns.ts` lines 41–42), whatever
  `--workloads`, `--builds` and `--rounds` say. The catalogue turns them into `fixedMs` 8 s and `perItemMs` 352 s
  (catalogue.ts lines 243–260). The history is keyed by `family|variant|arch` (scheduler.ts lines 443, 663): the
  scheduler's state has `bench/timed||x64: {perItemMs: 700359.1, n: 2}`, learned from j1245 (`--workloads fib --builds
  clang,ours,ours-checked --rounds 3`, 1.2 min, a CTK-032 developer's earlier run) and j1420 (36.5 min). Stopped jobs
  do not update the history (only `end.kind === 'done'`, line 662). So at r1379's submission the estimate was
  8 s + about 65 s; after j1420, 8 s + 700 s ≈ 11.8 min, for any arguments.
- **Consequence.** A run of these arguments always needs a retry, and every forecast that includes a timed run (the
  timed run's own, and those of requests waiting behind it) is wrong by tens of minutes.

### 8.5 F5: `clang` is timed in every run, though it cannot change between the two trees

- **Observed.** `clang` costs 90 s of each 295-s round (§7).
- **Cause.** The developer asked for `--builds clang,ours,ctkc`; and the baseline is always measured, first, whatever
  `--builds` says (`kernelBuilds`, `programBuilds`: `bench.ts` lines 142–150), because ratios are against it.
- **Consequence.** For a before/after question, a third of the measurement re-times a build both trees share. Its
  useful role, a control for drift between the two runs, is better served by comparing the two trees directly (F6).

### 8.6 F6: "Before" and "after" are two runs an hour apart, not a paired comparison

- **Observed.** r1379 measured from 19:37 to 20:01, r1454 from 20:50 to 21:14 (§6.3). The comparison is made
  afterwards, by reading two tables.
- **Cause.** A timed run measures one tree. `--extra NAME=DIR` can add another tree's prebuilt kernel objects
  (`bench.ts` header line 16, `kernels.ts` `soPath` lines 85–93), but not programs, and the gate has no way to send two
  trees in one timing request.
- **Consequence.** Whatever the machine does between the runs lands in the comparison. CTK-029's calibration measured
  that drift on the same clang kernels with nothing else changing: `alone` then `alone2`, eight minutes apart, moved
  `fib` from 687.3 to 679.9 ms (−1.1 %) and `sieve` from 267.8 to 275.0 ms (+2.7 %)
  (`~/ctk-uu/results/ctk029-calib/{alone,alone2}.json`). A per-call poll may cost a few percent on fib, which is that
  size. Two runs need many rounds to separate an effect of that size from drift; an interleaved comparison cancels the
  drift round by round.

### 8.7 F7: Nothing answers before the end

- **Observed.** r1379's numbers existed only after 56.5 min; the question "what does EH cost on fib?" was answerable
  from fib's cells after the first minutes of measuring. r1454's failing cell trapped in round 1 of both attempts
  (§6.3); the request said `ACTIVE … 0 items run` until 21:14:58 and then `FAIL`, more than 36.7 min after the trap was
  in the job's log.
- **Cause.** `runAll` collects everything and returns once (lines 282–379); the job is one item (F3); and the rounds
  are the outer loop (line 315), so fib's fifth round comes 20 min after its first.
- **Consequence.** No early answer, no early stop when the answer is already clear, and nothing on the dashboard or in
  `wait` while a run measures.

### 8.8 F8: The memory-heavy rule is unsupported by its own calibration, and the calibration is narrow

- **Observed.** r1407's torture job waited 39.7 min for a 1.9-min run (§6.4).
- **Cause.** scheduler.ts lines 917–923 (§3.4). The rule's origin is CTK-029 phase 5. Its calibration,
  `ttmp/2026/12/07/CTK-029--*/scripts/02-quiet-calibration.sh`, timed four clang kernels (matmul, jacobi2d, sieve,
  fib; 5 rounds each) on CPU 15 under four conditions: `alone`; `cap` (spec/native with 4 jobs on CPUs 0–3,16–19);
  `full` (spec/native with 8 jobs on CPUs 4–11,20–27 and gcc-torture natively with 4 jobs on CPUs 0–3,16–19); and
  `alone2`. The medians (`~/ctk-uu/results/ctk029-calib/*.json`):

  | kernel (ms) | alone | cap | full | alone2 |
  |---|---|---|---|---|
  | matmul | 471.3 | 471.2 | 470.3 | 471.6 |
  | jacobi2d | 502.9 | 502.1 | 502.5 | 503.2 |
  | sieve | 267.8 | 270.9 | 265.5 | 275.0 |
  | fib | 687.3 | 701.3 | 701.5 | 679.9 |

  Per-round clocks were 3791–3797 MHz in all four. The largest change beside torture (`full` against `alone`) was
  +2.1 % (fib); the largest change with nothing beside it (`alone2` against `alone`) was +2.7 % (sieve). So torture's
  effect, if any, was within the machine's own drift; with five rounds per condition, effects below about 2–3 % could
  not have been seen. The hosts file
  records the conclusion and keeps the rule anyway: "So all 12 of gated's cores may run beside a timed run;
  memory-heavy jobs still wait" (`01-hosts.ts` lines 106–108).
- **The gap.** These four kernels are small: their working sets fit in the reserved group's 16 MiB L3 (matmul three
  256×256 double arrays, 1.5 MiB; jacobi2d two 512×512, 4 MiB; sieve 8 MiB; fib none: `apps/wasm/bench/src/*.c`), so
  they hardly touch memory bandwidth, which is the resource the reserved L3 group does not isolate (§2.1). The only memory-heavy neighbour tried
  was torture; xz and MicroPython were not. Each condition lasted about 100 s (`*.state.txt`: 98–100 s).
- **Consequence.** A rule nobody has shown to be needed costs checkpoints tens of minutes, while a rule that might be
  needed for memory-bound workloads (xz, zstd, Doom, binary_trees) has not been tested for them either.

### 8.9 F9: `status` shows "0 items run, 1 still owed" for a running single-item job

- **Observed.** `status r1454` printed `ACTIVE … 0 items run, 1 still owed` 16 minutes into a running job.
- **Cause.** `render()` counts pending items without distinguishing queued from running (`render.ts` line 26); a
  timed job has one item, so the line never changes until the end. `RequestView.items` has no running count
  (`types.ts` line 359).
- **Consequence.** It reads as "nothing has started". Agents poll `explain` instead.

### 8.10 F10: An expected failure makes the measurement FAIL

- **Observed.** r1379 ended `FAIL` because `micropython/micropython ours` could not be built on main. r1454 ended
  `FAIL` because the same cell, built on the branch, trapped when run (§6.4).
- **Cause.** A build error makes the cell not ok (`judgeCell`, `bench.ts` lines 295–306), any not-ok cell makes `run`
  exit 1 (line 425), and the coarse line records `exited 1` as `fail`.
- **Consequence.** A measurement, which AGENTS.md says is "reported, not gated", produces a red verdict for something
  that is not a regression. Readers learn to ignore FAIL on timing requests, which hides a real wrong result: r1379's
  expected gap and r1454's run-time trap print the same status line, and only the cell's error tells them apart.

### 8.11 F11: Two smaller things found on the way

- **Results come back only to a waiting client.** `cli.ts` lines 391–397 rsync the results after `waitFor`; a request
  sent with `--detach` and later `wait`ed does not get them copied (the `wait` command has no such step).
- **A timed job's build core is invisible to the scheduler** (F1): with 12 cores of other work placed, the build would
  share CPUs 0,16 with a job that believes it has them alone.

---

# Part IV — The design

## 9. Goals, non-goals and principles

**Goals.**

- **G1.** One request answers "how does tree B compare with tree A?", with a ratio and an interval per cell.
- **G2.** The reserved CPU only measures. Building happens elsewhere, in parallel, without holding `timing`.
- **G3.** The first answer arrives within minutes, and the run stops when the question is answered.
- **G4.** Nothing measured is lost to a timeout, and progress is visible while the run measures.
- **G5.** Estimates and timeouts follow the request's arguments.
- **G6.** Every rule about what may run beside a timed run is backed by a measurement.

**Non-goals.** Timing stays reported, never gated (AGENTS.md). Timed runs stay on uu's reserved group: never on the
laptop, never on bling. No new hardware, no root on uu. The single-tree run stays available (the benchmark dashboard's
numbers come from it).

**Principles.** They come from the findings and decide the details below.

1. *Compare on one core, interleaved.* Two things compared must differ only in what is being compared (§11).
2. *Time only what can differ.* A build both trees share is measured at most once, if at all (F5).
3. *The unit of progress is a workload.* Items are workloads, so results stream, survive timeouts and stop early
   (F3, F7).
4. *Derive, don't declare.* Estimates and timeouts come from the arguments and from measured costs (F4).
5. *Measure the rule before keeping it.* The memory-heavy exclusion stays only if a calibration says it must (F8).

## 10. D1: Split the build from the timing

### 10.1 What changes

Today one job does both. After D1, a timing request has two demands:

```text
                       request rN (event `timing`, with --against: D2)
                                   |
        +--------------------------+--------------------------+
        |                          |                          |
demand bench/timed-build    demand bench/timed-build    demand bench/timed
  label 'build-head'          label 'build-base'          after ['build-head', 'build-base']
  tree: the request's         tree: the --against one     tree: the request's
  cores: 8, needs at:timing   cores: 8, needs at:timing   cores: 0, needs ['timing']
  items: ['build']            items: ['build']            items: one per workload (D4)
  bench.ts build --jobs 8     bench.ts build --jobs 8     timed.sh bench.ts run --no-build
    --work W/head               --work W/base               --work W/head --compare base=W/base
```

Without `--against` there is no base build and no `--compare`: one build demand, then the timed demand. `needs
at:timing` (§10.3) places a build on the host that times, without holding the resource.

The build job is an ordinary gate job: it waits for cores like any other, and while it runs nothing holds `timing`, so
other timed runs may measure and memory-heavy jobs may run. The timed job starts only after the build job has ended
well, and then measures, without building anything.

### 10.2 Ordering: `after`, which already exists

`Demand.after` (`tools/gate/src/types.ts` line 64) names labels of demands whose jobs must end first; a job is not
started until those jobs are done (`depsReady`, scheduler.ts lines 796–802); and when one of them ends badly, the
dependents are delivered `not-run` with the note "…, which it runs after, did not pass" (lines 700–711). The proposal
`corpus/torture-build` (`.gate.d/50-campaigns.ts` lines 50–61) and the scenario `build-once` use the same mechanism.
D1 needs nothing new here.

### 10.3 Placement: a new kind of need, `at:RESOURCE`

The build output must be on the host that will time it. Only hosts with the `timing` resource can time, so the build
demand needs "a host that has `timing`", without holding it. Today a need is either data (`data:…`, any number of jobs)
or an exclusive resource (held while the job runs) (`has`, scheduler.ts lines 438–440; `taken`, lines 911–915).

Add a third form: **`at:NAME` is satisfied by a host that declares the exclusive resource `NAME`, and is never held.**

```ts
// tools/gate/src/scheduler.ts
private has(h: HostState, need: string): boolean {
  if (need.startsWith('at:')) return h.spec.exclusive?.[need.slice(3)] !== undefined;
  return !!h.spec.data?.includes(need) || h.spec.exclusive?.[need] !== undefined;
}
// `taken` (lines 911–915) needs no change: h.spec.exclusive['at:timing'] is undefined, so it is never "held".
```

With two hosts that time (D7), the build would also need to land on the same host as its timed job. Then the
simplest rule is: the timed job of a request goes where its build job ran (`Job.host` of the build), which the
scheduler can enforce by adding the host to the timed job's needs when the build ends. With one timing host this is
not needed; record it as a follow-up of D7.

### 10.4 Where the build output lives

A job runs in its tree (`~/ctk-uu/gated/trees/<tree>/`), which other jobs of the same tree share. Two timing requests
on one tree with different arguments must not overwrite each other's builds. So the build writes to a work directory
of the request's label, outside every tree:

```text
~/ctk-uu/bench/<label>/head/    the request's own tree's build (bench.ts --work)
~/ctk-uu/bench/<label>/base/    the --against tree's build (D2)
~/ctk-uu/results/<label>.*      results, as today
```

The family's argv gets a placeholder `{work}` for `~/ctk-uu/bench/<label>` (resolved on the host). The timed job
deletes the work directory when it ends well (results stay); a failed or stopped request leaves it for inspection,
and the next request with the same label replaces it.

### 10.5 A parallel build: `bench.ts build --jobs N`

`buildKernels` and `buildPrograms` loop one compile at a time (§4.5). The build becomes a pool of *units*:

```text
unit kinds, in order:
  1. shared, once:  base/ (apps/wasm/bench/build.ts: the driver bench-native, clang's objects and
                    wasm modules, the self-tests); the runtime; ctk-c's WASI host; wasi-libc for `ours`;
                    each program project's fetch and generate step (they write shared directories)
  2. in parallel:   one unit per (kernel build) and per (program, build): a compile
```

Pseudocode:

```ts
// tools/bench/build.ts (new; bench.ts `build` calls it)
async function buildAll(o: Options): Promise<void> {
  await shared(o);                                   // step 1, sequential: everything units share
  const units = [
    ...kernelBuilds(o).filter(own).map(b => ({ kind: 'kernels', build: b })),        // a build's 13 kernels
    ...programs(o).flatMap(p => programBuilds(o).map(b => ({ kind: 'program', p, build: b }))),
  ];
  await pool(units, o.jobs, u => spawnWorker(['build-unit', o.work, JSON.stringify(u)]));
  writeManifests(o.work);                            // §10.6
}
```

Each unit runs in a worker process (`bench.ts build-unit …`), as the P4 model already does (`bench.ts` lines 226–254),
because ctk-c and the backend compile in-process in TypeScript: one node process uses one core. `--jobs` defaults to the
job's core count; the build demand declares 8 cores.

The build also logs each unit's time (`build: micropython/micropython ctkc: ok, 41.2 s`), which today's log lacks: it is
what §21's build estimate needs.

### 10.6 Launch manifests: `run` never builds

A program's launch command is a closure made during its build (`programs.ts` lines 102–118), which is why `run` rebuilds
(F2). `build` writes it down instead, one file per program and build:

```json
// ~/ctk-uu/bench/eh-ab/head/programs/micropython/micropython/ours.launch.json
{ "schema": "ctk-bench-launch/1", "workload": "micropython/micropython", "build": "ours",
  "cmd": "/…/trees/<tree>/apps/c/out/native/ctkwasi",
  "args": ["--dir", "{root}", "--",
           "/…/bench/eh-ab/head/programs/micropython/micropython/ours.so", "micropython", "…"],
  "error": null }
```

(The exact `cmd` and `args` are whatever `P.launch` builds today: `[host, [...hostFlags({ dir: root, env }, '--'), so,
prog.name, ...args]]`; `{root}` is the run's fresh directory.) A failed build writes `"error": "build: malformed section
id"` and no command. `run --no-build` reads the manifests (`loadPrograms(work, selection)`) and never calls
`buildPrograms`. The kernels need no manifest: their objects are at fixed paths (`soPath`).

The manifests refer to the side's own tree for ctk-c's WASI host and runtime. That is intended: the "before" side must
run with the "before" runtime (CTK-032's poll is a call into the runtime). It means the tree must stay on uu until the
timed job ends; the server's tree pruning must respect active requests (check `src/deploy.ts`/`src/remote.ts` for how
trees are removed before relying on it).

### 10.7 The family declaration after D1

```ts
// .gate.d/50-campaigns.ts (sketch)
g.timing({
  name: 'bench/timed',
  what: 'a timed tools/bench run on the reserved CPU of a host with `timing`',
  arch: ['x64'], jobs: 0, minutes: 6, timeout: 20,         // fallbacks only (D5)
  items: ['timed'],                                        // replaced by the listed items (D4)
  list: ['node', '--conditions=ctk-source', 'tools/bench/bench.ts', 'run', '--list-items', '{args}'],
  estimate: ['node', '--conditions=ctk-source', 'tools/bench/bench.ts', 'estimate', '{args}'],
  runner: 'items',
  workspaces: ['tools/bench'],
  inputs: { paths: ['tools/uu/timed.sh', 'tools/uu/calib.c'], tools: ['node', 'cc', 'clang', 'gcc', 'make'] },
  needs: ['timing'],
  build: {                                                 // planned once per tree (§10.1)
    argv: ['bash', '-c', BUILD, 'build', '{work}', '{side}', '{args}'],
    jobs: 8, minutes: 3, timeout: 20,
    memoryHeavy: 'compiles MicroPython and xz whole, as their real-world suites do (until D6 says otherwise)',
  },
  argv: ['bash', '-c', TIMED, 'timed', '{label}', '{commit}', '{work}', '{against}', '{args}'],
  results: { dir: 'ctk-uu/results', to: 'tools/bench/out/results',
             files: ['{label}.json', '{label}.md', '{label}.csv', '{label}.state.txt'] },
});
```

with the two scripts:

```bash
# BUILD: in its own tree (the request's, or the --against tree), on 8 gate cores, not holding `timing`
set -euo pipefail
work=$1 side=$2; shift 2
n="node --conditions=ctk-source --stack-size=4000"
$n tools/bench/bench.ts build --jobs 8 --work "$work/$side" "$@"

# TIMED: in the request's tree, on the reserved CPU, after the builds
set -euo pipefail
label=$1 commit=$2 work=$3 against=$4; shift 4
res=$HOME/ctk-uu/results/$label
n="node --conditions=ctk-source --stack-size=4000"
CTK_COMMIT=$commit bash tools/uu/timed.sh "$res" $n tools/bench/bench.ts run --no-build --work "$work/head" \
  ${against:+--compare base="$work/base"} --label "$label" --out "$res.json" "$@"
```

The base side is built by a job that runs *in the base tree* (`Demand.tree`, §11.6), so it uses the base tree's own
`bench.ts` and compilers, which is what "before" means, and the job code prepares that tree's node_modules as it does
for any job (`#gate node_modules ready` in every log). A `cd` into the base tree from the head side's job would skip that
preparation.

The timed job still declares `jobs: 0`, and the driver still gives it one gate core (`remote.ts` line 408). After the
split that core runs only the job's wrapper and timed.sh's re-pin loop (a `taskset` every 5 s), so the scheduler's
count of 0 is right in practice.

### 10.8 Is the build job memory-heavy?

It compiles MicroPython and xz whole, as the real-world suites that are marked memory-heavy do (§3.4). It is ordered
before its own timed job, so it never runs beside it, but it could run beside *another* request's timed job. Until the
recalibration (D6) settles the rule, declare it memory-heavy; afterwards follow D6's outcome.

## 11. D2: A paired A/B comparison in one timed run

### 11.1 The idea

Instead of timing tree A in one run and tree B an hour later, one run times both, on the same CPU, alternating:

```text
round 1:  fib: ours A, ours B, ctkc A, ctkc B   sieve: ours A, ours B, …   …
round 2:  fib: ours B, ours A, ctkc B, ctkc A   sieve: ours B, ours A, …   …
round 3:  fib: ours A, ours B, …                (odd rounds A first, even rounds B first)
```

For each workload *w*, build *b* and round *r*, the two samples `t_A(w,b,r)` and `t_B(w,b,r)` were taken seconds
apart. Their ratio

```text
q(w,b,r) = t_B(w,b,r) / t_A(w,b,r)
```

no longer contains the machine's drift between 19:37 and 20:44, nor between round 1 and round 5: whatever slowed
round 3 slowed both sides of round 3. That is what "paired" means. §12 builds the statistics on these ratios.

### 11.2 Why alternate the order

The second of two back-to-back measurements is not in the same state as the first: the page cache holds the inputs the
first one read, the branch predictors and the boost state have just been exercised, the CPU's temperature has just
risen. If A always went first, all of that would favour or penalise B in every round, and the pairing would not remove
it. Alternating AB in odd rounds and BA in even rounds makes each order equally common; with an even number of rounds
it cancels exactly, with an odd number almost. (The median of §12 is also insensitive to one odd pair.)

### 11.3 Why one core

Both sides run on CPU 15, one after the other, never at the same time. The alternatives would measure the two trees on
different hardware or with each other as a neighbour:

- **Two cores of different L3 groups** (say 15 and 11): different cores reach different clocks; uu's CPPC ranking
  says core 11 is rated 196 and core 15 is 176 (§2.1). The ratio would include the cores' difference.
- **Two cores of the reserved group at once** (say 14 and 15): CPU 14 is rated 166 against 15's 176; both share one
  16 MiB L3 and its bandwidth, so the cache-heavy kernels (matmul, jacobi2d, binary_trees) and the programs would
  compete for it; and the chip's boost clock depends on how many cores are busy, so each side would slow the other by
  an amount that depends on what the other side happens to run.
- **The SMT sibling** (15 and 31): both hardware threads share one core's execution units, L1 and L2. Each side's
  time would depend on the other's instruction mix.

One core is the only arrangement in which the two sides differ only in the tree. It costs wall time (the two sides
cannot overlap), which §12's early stopping and §10's build split win back.

### 11.4 Why not several timed lanes for one comparison

The same arguments rule out running the A and B halves, or two halves of the workload list, in parallel lanes inside
the reserved group: it would trade the reason the group is reserved (an idle L3 and neighbours that do not change)
for speed. Lanes in *different* groups (D7) are an option only for *independent* requests, whose numbers are never
divided by each other.

### 11.5 `bench.ts run --compare`

```text
bench.ts run --no-build --work W_head --compare base=W_base [selection] [stopping options]
```

- `W_head` and `W_base` are work directories written by `bench.ts build` in the head and base trees (§10.4–10.6).
- Every cell `(workload, build)` is measured on both sides. A kernel's side is its object `W_side/<build>/<k>.so`
  (clang's objects are in the work directory's `base/` subdirectory, a name older than the comparison's base side),
  run by the head tree's driver `bench-native` (the driver's contract is the
  `.so` interface `--extra` already relies on). A program's side is its launch manifest in `W_side`.
- Results keep one `Cell` per side, marked with a new field `side: 'base' | 'head'`, and add a `pairs[]` section:

```ts
// tools/bench/results.ts (additions)
export interface Cell { /* … as today … */ side?: 'base' | 'head' }
export interface Pair {
  workload: string; build: string;
  /** per round: head time / base time, the two measured back to back */
  ratios: number[];
  /** which side went first in each round: 'base' | 'head' */
  order: ('base' | 'head')[];
  median: number; lo: number; hi: number; coverage: number;
  decided: 'slower' | 'faster' | 'same' | 'undecided' | 'not-comparable';
  note?: string;           // why not comparable: one side not runnable (D8)
}
export interface Side { commit: string | null; work: string }
export interface Results {
  /* … as today … */
  comparison?: { base: Side; head: Side; band: number; pairs: Pair[] };
}
```

`report` prints a comparison table (§12.7) and a geometric mean of the per-cell medians per build.

**Decision: `--compare`, not a wider `--extra`.** `--extra NAME=DIR` adds a *build* from another directory: it
answers "how does that object compare with clang?" and joins the round as another column. Extending it to programs
would be needed for `--compare` anyway (programs need launch manifests), but a comparison needs more than another
column: pairing, the order alternation, the ratio statistics and early stopping are about two sides of the *same*
build. `--compare` reuses the launch manifests and the `.so` paths `--extra` uses; `--extra` keeps working for its own
purpose and gains programs for free once manifests exist.

### 11.6 The gate side: `gate timing --against REF`

```text
tools/bench/uu.sh LABEL --against REF [bench options…]
  -> npm run gate -- timing --label LABEL --against REF -- [bench options…]
```

The client:

1. resolves `REF` to a commit (`git rev-parse REF^{commit}`) and its tree (`treeOf(repo, REF)`, `src/inputs.ts`
   line 28);
2. materializes it: `git worktree add --detach $TMP REF` (removed afterwards), and uploads it like the request's own
   tree (`upload(d, TMP, treeA, hosts, log)`, `src/deploy.ts` lines 183–201). This is what the developer did by hand
   with `compiler-toolkit-wt/eh-main-9f3b7f5`;
3. plans the timing family with both trees: the head build demand and the timed demand in the request's tree, and a
   base build demand with `tree: treeA`;
4. fills the placeholders: `{against}` is the base tree's path on the host (`~/ctk-uu/gated/trees/<treeA>`), `{work}`
   the label's work directory, `{side}` `head` or `base` in each build demand, `{againstCommit}` the base commit for
   the results.

One scheduler change: a demand may run in another tree than its request's.

```ts
// tools/gate/src/types.ts
export interface Demand {
  /* … */
  /** the tree its jobs run in, when not the request's (the base side of a paired timing request) */
  tree?: string;
}
// tools/gate/src/scheduler.ts newJob (line 451): tree: d.tree ?? r.spec.tree
```

The demand's identity ("the same work") already includes its params, so two requests with different `--against` never
share a job.

## 12. D3: The statistics, and stopping early

This section is the one to read slowly. It explains the few statistical ideas the design relies on, then gives the
rule.

### 12.1 What one cell's rounds give us

For one cell, after *n* rounds we have *n* paired ratios `q_1 … q_n` (§11.1). A ratio of 1.03 means "head took 3 %
longer than base in that round". The ratios vary from round to round because each round is a fresh process: memory
layout, page placement, a timer interrupt landing in one side's run, a background daemon. We want a statement about
the typical ratio, and how sure we are of it.

### 12.2 Why the median

The **median** of the ratios is the middle value when they are sorted. It is used instead of the mean because a single
disturbed round (a 20 % outlier) moves the mean but not the median. Today's runner already reports medians for the same
reason (`stats.ts` lines 145–150). Ratios are summarised per cell; across cells, the per-build summary is the geometric
mean of the cell medians, as today's tables do for ratios to clang.

### 12.3 How sure: an interval from the sorted ratios

Sort the ratios: `q_(1) ≤ q_(2) ≤ … ≤ q_(n)`. If the rounds are independent and each ratio is equally likely to fall
above or below the true median, then the interval `[q_(k), q_(n−k+1)]` contains the true median with probability

```text
coverage(n, k) = 1 − 2 · Σ_{i=0}^{k−1} C(n, i) / 2^n
```

This is the sign-test interval: it assumes nothing about the shape of the noise. For each n, take the largest k whose
coverage is at least 90 % (computed exactly; this ticket's diary, Step 2):

| rounds n | k | interval | coverage |
|---|---|---|---|
| 3, 4 | – | none reaches 90 % | – |
| 5 | 1 | [min, max] | 93.8 % |
| 6 | 1 | [min, max] | 96.9 % |
| 7 | 1 | [min, max] | 98.4 % |
| 8 | 2 | [2nd, 7th] | 93.0 % |
| 9 | 2 | [2nd, 8th] | 96.1 % |
| 10 | 2 | [2nd, 9th] | 97.9 % |
| 11 | 3 | [3rd, 9th] | 93.5 % |
| 12 | 3 | [3rd, 10th] | 96.1 % |

Two consequences: **no decision before 5 rounds** (fewer rounds cannot give a 90 % interval), and from 8 rounds on,
the extreme rounds are dropped from the interval, so one bad round stops mattering.

### 12.4 Spread is not an interval

Today's `spread = (max − min) / median` and its `~` flag (`stats.ts` line 165) describe how far apart a single tree's
rounds are. With 5 rounds, `[min, max]` *is* the 93.8 % interval for the median of that tree's times; but the question
"is B slower than A?" needs an interval for the *ratio*, and two single-tree intervals cannot give one: their widths
include the drift between the runs, which the pairing removes. Keep `spread` for single-tree runs; use the ratio
interval for comparisons.

### 12.5 The decision rule for one cell

The request names a **band** δ (default 2 %): changes smaller than δ are "the same" for its purpose. After each round
from `minRounds` on, compute the interval `[lo, hi]` of the cell's ratios:

```text
decided 'slower'     if lo > 1 + δ          (head is slower by more than the band, at 90 %+)
decided 'faster'     if hi < 1 − δ
decided 'same'       if lo ≥ 1 − δ and hi ≤ 1 + δ
otherwise            undecided: measure another round, up to maxRounds
at maxRounds         report 'undecided' with the interval
```

Pseudocode, for the runner's inner loop (workloads outermost, §12.8):

```ts
// tools/bench/compare.ts (new)
const K = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4];            // k(n) of the table, n = 0 … 15

export function interval(ratios: number[]): { lo: number; hi: number; coverage: number } | null {
  const n = ratios.length, k = K[n] ?? kFor(n);
  if (!k) return null;
  const s = [...ratios].sort((a, b) => a - b);
  return { lo: s[k - 1]!, hi: s[n - k]!, coverage: coverage(n, k) };
}

export function decide(ratios: number[],
                       o: { band: number; minRounds: number; maxRounds: number }): Decision {
  const n = ratios.length;
  const iv = n >= o.minRounds ? interval(ratios) : null;
  if (iv && iv.lo > 1 + o.band) return 'slower';
  if (iv && iv.hi < 1 - o.band) return 'faster';
  if (iv && iv.lo >= 1 - o.band && iv.hi <= 1 + o.band) return 'same';
  return n >= o.maxRounds ? 'undecided' : 'more';
}

async function measureWorkload(w: string, builds: string[], o: CompareOptions): Promise<Pair[]> {
  const open = new Map(builds.map(b => [b, [] as number[]]));          // builds still measuring
  for (let r = 1; open.size; r++) {
    for (const [b, ratios] of open) {
      const first = r % 2 ? 'base' : 'head';                           // §11.2
      const t1 = await o.measure(w, b, first), t2 = await o.measure(w, b, other(first));
      const [tb, th] = first === 'base' ? [t1, t2] : [t2, t1];
      ratios.push(th / tb);
      if (decide(ratios, o) !== 'more') { emitPair(w, b, ratios); open.delete(b); }
    }
  }
}
```

This is a sketch: `kFor`, `coverage`, `other` and `emitPair` are the obvious helpers, and the command line's `--band 2`
(percent) is `band: 0.02` here. `o.measure` is `runHost` for a kernel and `runProgram` for a program, on the side's
object or manifest. Making it a parameter is also what makes this testable without a machine (§20).

### 12.6 Stopping the whole run early: fail-fast and order

Two options turn "decided per cell" into "answered early":

- **`--first LIST`** puts workloads at the front, in that order; the rest follow in the default order. For a per-call
  cost the natural order is the call-heavy kernels first: `--first fib,binary_trees,quicksort` then the
  interpreter-like programs (`micropython/micropython`, `chibicc/chibicc`). The runner cannot know what is sensitive
  to an arbitrary change, so the requester says it. (A later default could order by the previous comparison's largest
  effects.)
- **`--stop-if-slower P`** ends the run as soon as any cell is decided `slower` with `lo > 1 + P/100`. The question
  behind it is "is this change too expensive to land as it is?", and one decided cell answers it. The results then
  hold every cell decided so far, the triggering cell is named in the report, and the exit status is 0: it is an
  answer, not a failure.

With `--first fib` and `--stop-if-slower 5`, a poll that costs fib 8 % ends the run after fib's five rounds.

A caveat to print with every comparison: across 80 cells at 90 % coverage, about 8 intervals are expected to miss the
true ratio by chance. A single decided cell is a strong hint, the geometric means across cells are the headline, and
anything surprising is re-measured with `--workloads` naming it and more rounds.

### 12.7 What the reader sees

```text
## eh-ab: head 9fb10f8 against base 9f3b7f5 (band ±2 %, intervals ≥ 90 %)

| workload             | build | head/base | interval      | rounds | decided   |
|----------------------|-------|-----------|---------------|--------|-----------|
| kernel/fib           | ours  | 1.031     | 1.024 – 1.039 | 5      | slower    |
| kernel/fib           | ctkc  | 1.004     | 0.997 – 1.010 | 5      | same      |
| kernel/binary_trees  | ours  | 0.99      | 0.91 – 1.08   | 10     | undecided |
| micropython/micropython | ours | –      | –             | –      | base not runnable: malformed section id |
| geometric mean       | ours  | 1.012     |               |        |           |
```

(The numbers in this example are invented to show the format.)

### 12.8 Decision: workloads outermost

Today rounds are the outer loop, so a slow drift touches every build alike and spreads each cell's rounds over the
whole run (§4.5). With pairing, drift no longer needs spreading: both sides of a round are seconds apart. Making the
workload the outer loop (all rounds of fib, then all rounds of sieve, …) is what allows a cell to finish, to be
reported as an item (D4), and to stop early. The cost: a cell's rounds now span minutes instead of the whole run, so
its interval no longer includes the machine's slow drift. For a comparison that is the point; for a single-tree run
(no `--compare`), keep today's order, because there the drift does matter and nothing stops early.

## 13. D4: Itemized timing

### 13.1 Items are workloads

The timed demand's items become the run's workloads: `kernel/fib`, `kernel/sieve`, …, `micropython/micropython`. The
client gets them before submitting, from `bench.ts run --list-items ARGS` (a new flag, as `check --list-items` has
today; `listPrograms()` reads the manifests in the repository and downloads nothing, `programs.ts` lines 66–71). The
family's `list` field (§19) names that command.

### 13.2 The job contract

The timed job becomes a runner of the job contract (`runner: 'items'`, which makes an argv job non-coarse,
`remote.ts` line 414): `GATED_ITEMS` names the workloads to run, in order; the runner appends one record line per
workload to `GATED_RESULTS` when all of its cells are decided or at their maximum:

```json
{"schema":"ctk-records/2","item":"kernel/fib","key":"timed","outcome":"pass","ms":171000,
 "measure":{"ours":{"ratio":1.031,"lo":1.024,"hi":1.039,"rounds":5,"decided":"slower"},
            "ctkc":{"ratio":1.004,"lo":0.997,"hi":1.010,"rounds":5,"decided":"same"}}}
```

Outcomes: `pass` when the workload was measured, whatever the ratio; `fail` only for a wrong result (a checksum that
differs from the other side's, a failed check); `skip` with a note when a side is not runnable (D8). Speed never fails
an item.

### 13.3 What a timeout does now

Nothing new in the scheduler: an itemized job stopped by its timeout is continued with "the items without an outcome"
on a second attempt with twice the time (scheduler.ts lines 725–729), and the build does not run again (it is another
job, already done). The runner appends each finished workload's cells to `RES.cells.jsonl` beside the results, and
writes `RES.json/.md/.csv` from that file at its end, so the second attempt's results include the first's workloads.
`bench.ts report RES.cells.jsonl` renders a partial file at any time.

### 13.4 Streaming

The executor already streams each item line to the server as it is written (`docs/scheduler.md` line 215). Three
changes make the lines visible:

1. `ItemRecord` gains an optional `measure` (records.ts lines 15–27), which `parseItems` keeps (lines 70–100) and the
   server stores with the line.
2. `wait`'s progress line (every minute) prints the newest measured workloads: `kernel/fib: ours +3.1 % (2.4–3.9,
   slower), ctkc +0.4 % (same)`.
3. The dashboard (`docs/dashboard.md`) shows a running timed job's items with their measures.

And the results files come back on `wait` too, not only to a client that waited from the submission (F11): the
rsync of `cli.ts` lines 391–397 moves into the code path `wait` shares.

## 14. D5: Timeouts and estimates from the arguments

### 14.1 An estimate per request

`bench.ts estimate ARGS` prints what the run will cost, from the selection, the rounds and a table of per-cell costs:

```json
{ "items": ["kernel/fib", "…"], "perItemMs": 51250, "expectedMs": 2050000, "upperMs": 4100000 }
```

(The example is the comparison of §21: 40 workloads, 2,050 s at 5 rounds, twice that at 10.)

- the cost of one cell-round of workload *w* and build *b* is taken from the newest results file on the client that
  measured it on the same host and CPU (the client keeps them in `tools/bench/out/results/`), else a default per
  kind measured on 2026-12-08: about 5.8 s per kernel cell-round and 0.8 s per program cell-round (r1379: kernels
  228 s per round over 39 cells, programs 66 s over 80 measured cells; `scripts/02-cell-costs.py`);
- `expectedMs` assumes every cell stops at `minRounds` (both sides when comparing), `upperMs` that every cell runs to
  `maxRounds`.

The client puts it into the timed demand: `perItemMs = expectedMs / items`, and `timeoutMs = 1.5 × upperMs` (with the
family's `timeout` as the floor). The build demand gets its own estimate from the build's measured unit times (§10.5)
once they exist, else the family's `build.minutes`.

### 14.2 History that compares like with like

The scheduler's history is keyed by family (§3.6), so a fib-only run taught it that every timed run takes about a
minute (F4). Key it by the arguments' signature instead, for families that ask for it:

```ts
// tools/gate/src/types.ts
export interface Demand { /* … */ historyKey?: string }
// tools/gate/src/scheduler.ts
private perItem(d: Pick<Demand, 'family' | 'variant' | 'arch' | 'perItemMs' | 'historyKey'>): number {
  return this.history.get(d.historyKey ?? `${d.family}|${d.variant}|${d.arch}`)?.perItemMs ?? d.perItemMs;
}
// and in jobEnded (line 663): const key = j.historyKey ?? `${j.family}|${j.variant}|${j.arch}`;
```

The client sets `historyKey` to `bench/timed|x64|<sha of the canonical selection: workloads, builds, rounds, compare
or not>`. Two runs with the same arguments (the usual "after" of a "before") share it; a fib-only run does not
pollute it. The ticket's title speaks of history "per label"; in practice a label names one run, so a history keyed by
label would never be reused. The signature names a kind of run, which is what "per label" is after.

## 15. D6: The memory-heavy rule, recalibrated

### 15.1 What to measure

The question is whether jobs that stream through memory, running on the gate's cores, change the times measured on
CPU 15. The reserved group isolates CPU 15's core, L2 and L3 (§2.1); what it does not isolate is the memory
controllers' bandwidth and the chip's power budget. So the calibration must time workloads that depend on those, beside
neighbours that load them.

- **Timed workloads** (on CPU 15, under timed.sh): a bandwidth kernel (a STREAM-style triad over arrays far larger than
  the 16 MiB L3, say 3 × 256 MiB; a small new C file under `tools/uu/`, like `calib.c`); the memory-bound programs of
  the benchmark set (`xz/xzbench`, `zstd/zbench`, `doom/doom`, `micropython/micropython`) and `kernel/binary_trees`
  (allocation-heavy); and `kernel/fib` and `kernel/matmul` as controls that should not move.
- **Neighbours** (on the gate's cores): none; `corpus/torture/native` with 4 jobs; the xz real-world suite;
  the MicroPython real-world suite; all three at once; and a worst case, the bandwidth kernel on 8 gate cores.
- **Design**: alternate `alone` blocks with neighbour blocks (`alone, torture, alone, xz, alone, mpy, alone, all,
  alone, hog, alone`), each block 5 rounds of every timed workload; compare each block with the mean of the two
  `alone` blocks around it. The alternation measures the drift continuously instead of once at the end (CTK-029 had
  one `alone2`).
- **Also record** each neighbour's peak resident memory (`VmHWM` in `/proc/PID/status`, sampled), and the clock of
  CPU 15 per round (already recorded).

### 15.2 How to run it as a `timing` request

The calibration needs the timing resource *and* control over the gate's cores. A ticket-linked `.gate.d` script
replaces the timing family for the calibrating worktree only (`g.timing.replace`, user guide §10.5; linked with `npm
run gate -- link ttmp/…/CTK-036--…/gate`):

```ts
// ttmp/2026/12/08/CTK-036--…/gate/55-calibration.ts (sketch)
export default (g: GateConfig) =>
  g.timing.replace('bench/timed', t => ({
    ...t, jobs: 12, minutes: 40, timeout: 90,
    argv: ['bash', 'ttmp/2026/12/08/CTK-036--…/scripts/03-memory-calibration.sh', '{label}'],
  }));
```

With `jobs: 12` the timed job holds every gate core of uu as well as `timing`, so the scheduler places nothing beside
it; the script starts the neighbours itself, pinned to the job's own CPUs (`taskset` within `0-11,16-27`), and times
through `tools/uu/timed.sh` as CTK-029's script did. `npm run gate -- timing --label ctk036-calib` submits it. It
holds all of uu for about 36 min: a round of the eight timed workloads, clang builds, costs about 33 s (r1379's cell
costs: fib 6.8 s, matmul 4.7 s, binary_trees 7.4 s, xz 0.8 s, zstd 0.6 s, Doom 0.9 s, MicroPython 2.0 s, and about
10 s for the bandwidth kernel), so a block is 5 × 33 s plus about 30 s for the neighbours to start, and there are 11
blocks. It is sent when the user agrees to a quiet half hour.

### 15.3 The decision

- If, for every timed workload, every neighbour block's ratio to its `alone` blocks is within the `alone`-to-`alone`
  variation (plus 1 %), **drop the exclusion**: memory-heavy jobs run beside timed runs. Keep the `memoryHeavy` field
  for reporting (the timed job's neighbours list names them).
- Otherwise **allow at most N** memory-heavy jobs beside a timed run, N being the largest count that stayed within
  that band (1 if torture alone is harmless, 0 if not):

```ts
// tools/gate/src/types.ts, HostSpec
/** while a job holds `timing` here, at most this many memory-heavy jobs run beside it (default 0) */
memoryHeavyBesideTiming?: number;

// tools/gate/src/scheduler.ts, tryStart (lines 917–923)
if (j.memoryHeavy) {
  const heavy = h.running.filter(x => this.jobs.get(x)!.memoryHeavy).length;
  if (heavy >= (h.spec.memoryHeavyBesideTiming ?? 0)) {
    why ||= `memory-heavy: … (${heavy} beside it, at most …)`; …
  }
}
// and the timed job's own wait (lines 931–941) and the preemption order (lines 1066–1084) count above N only
```

`.gate.d/01-hosts.ts` then sets uu's value from the calibration, with a comment naming the results, as lines 106–108
do today.

### 15.4 Why not per-job memory budgets

A memory budget (a cgroup `memory.max`, or an RSS limit) caps how much memory a job may *hold*. The rule protects the
timed CPU from neighbours that *move* memory fast. A job limited to 2 GiB can saturate the memory controllers as well as
one with 20 GiB, so a budget would not answer the timing question. Capacity itself is a separate question: uu has 62
GiB, and `free -g` showed 56 GiB available on 2026-12-08 with the gate idle. This investigation did not look for
out-of-memory failures in the gate's history. The calibration's peak-RSS samples (§15.1) will say how much headroom
the memory-heavy suites leave; until then, "budgets are not needed" is a judgement about what the rule is for, not a
measured fact about capacity.

## 16. D7: A second timed lane (an option, with its cost)

**When it would help.** Independent timing requests queue behind each other: r1381 waited 30.2 min behind r1379 and
was cancelled. A second lane would let two independent requests measure at once. It is never for the two sides of one
comparison (§11.3).

**What it costs.** Another L3 group reserved: group 2 (cores 8–11, CPUs 8–11 and 24–27), timing on CPU 11. The gate's
share of uu drops from 12 cores to 8, a third of its capacity.

**What it needs.**

- `tools/uu/timed.sh`: the CPU is already a parameter (`TIMING_CPU`, line 137); the lock becomes per lane
  (`~/ctk-uu/.timing.<cpu>.lock`, line 140), `reserved` per lane (line 138), and `repin` moves processes off both groups
  (line 158).
- `~/ctk-uu/env` and `.gate.d/01-hosts.ts`: the gate's cores become `0-7,16-23`; uu's `exclusive.timing` becomes 2,
  and the driver hands each timed job its lane's CPU in the environment, as it hands out gate cores.
- Results record the CPU already (`timing.cpu`); `report` and `--compare` refuse to put cells measured on different
  CPUs into one ratio.
- **A calibration first**: time the §15.1 workloads on CPU 15 with lane 2 idle and with lane 2 measuring the same
  workloads. Shared bandwidth and the shared power budget may make two lanes perturb each other.

**Recommendation.** Not now. After D1–D5 a comparison holds the timing resource for about half an hour instead of about
two hours, so queues shrink. Revisit if `explain` keeps showing `timing on uu is held by …` for long.

## 17. D8: An "expected not runnable" cell

A cell that cannot be built or run on one side for a known reason is not a wrong result. Today it is (F10).

- **Cell kinds.** A cell is `measured`, `wrong` (a run that traps or exits non-zero, a checksum differing from the
  other builds' or the other side's, a failed check: a correctness bug) or `not-runnable` (its build failed, with the
  error). `ok` stays as today for
  single-tree runs; the exit status changes: `run` exits 1 only for `wrong` cells.
- **In a comparison**, a pair with a not-runnable side gets no ratio: `decided: 'not-comparable'`, `note: 'base not
  runnable: malformed section id'`. That is exactly r1379's MicroPython cell, which a comparison against main would show
  as "new on head" rather than as a failure.
- **r1454's cell is the other kind.** `micropython/micropython ours` built on the branch and trapped when run
  (`wasm trap: unreachable`) while `ctkc` ran the same workload. Under this rule it is `wrong`: the run still exits 1,
  and with D4 its workload item fails in round 1, within about 5 min of the measurement's start, instead of at the end.
- **Declared expectations** (optional): `--allow-unbuilt micropython/micropython:ours` turns a not-runnable cell into an
  expected one in single-tree runs, so the report separates expected gaps from surprises. A not-runnable cell that is
  not expected is printed at the top of the report, still without failing the run: a build that stops working is a
  correctness regression, and the gated suites (`bench` checksums, the real-world suites) are where it fails.
- **Item outcome** (D4): `skip` with the note for a workload whose cells are all not runnable; `pass` otherwise.

## 18. D9: A status line that says what is running

`RequestView.items` (types.ts line 359) gains `running`: the pending items whose job is running (computed in
`Scheduler.view`). `render()` (render.ts lines 22–29) prints it, with the running job's age and estimate when there is
one job:

```text
ACTIVE  timing timing/eh-final-9fb10f8 on 416725587ea7676e (r1454)
  0 items run, 1 running (bench/timed on uu for 16.0 min, estimated 11.8 min: past its estimate)
```

and, with itemized timing, `12 items run, 1 running, 27 still owed`. The same count feeds `wait`'s progress line and
`status --head`'s running line (`0 of 3 items have an outcome; about 1 min more`, `docs/cli.md` §status --head).

## 19. API reference

### 19.1 Configuration: `g.timing` (tools/gate/types.ts, docs/config-api.md §7)

```ts
export interface Timing extends FamilyDecl {
  /** the timed command. Placeholders: {label}, {commit}, an {args} element (today);
   * new: {work} (the label's work directory on the host), {against} (the base tree's
   * path on the host, '' without --against), {againstCommit}; in build.argv also {side} */
  argv: string[];
  results?: { dir: string; files: string[]; to: string };
  /** new: the build, run before the timed command as an ordinary job of `jobs` gate cores on the timing host
   * (needs `at:timing`), not holding `timing`; with --against, once in each tree */
  build?: { argv: string[]; jobs: number; minutes: number; timeout: number; memoryHeavy?: string };
  /** new: prints the timed command's items for the arguments, one per line
   * ({args} replaced); absent: `items` */
  list?: string[];
  /** new: prints {"perItemMs","expectedMs","upperMs"} for the arguments; absent: `minutes` and `timeout` */
  estimate?: string[];
  /** new: 'items': the command follows the job contract (GATED_ITEMS, GATED_RESULTS);
   * default 'whole' (today) */
  runner?: 'items' | 'whole';
}
```

Checks to add (config.ts, with messages in the style of config-api.md §7): `build.jobs ≥ 1`; `list` and `estimate`
lists of strings containing `{args}`; `runner` one of the two words; `{against}` used in `argv` only if `build` is
declared (a comparison needs a base build).

### 19.2 Scheduler types (tools/gate/src/types.ts)

```ts
export interface Demand {
  /* … today's fields … */
  /** new: the tree its jobs run in, when not the request's (the base side of a comparison) */
  tree?: string;
  /** new: the history entry its estimate reads and its end updates (default family|variant|arch) */
  historyKey?: string;
}
export interface HostSpec {
  /* … */
  /** new: memory-heavy jobs allowed beside a timed job (default 0: today's rule) */
  memoryHeavyBesideTiming?: number;
}
export interface RequestView {
  items: { total: number; cached: number; shared: number; run: number; pending: number; deferred: number;
           /** new: pending items whose job is running */ running: number };
  /* … */
}
// needs: a new form `at:NAME`: placed on a host that declares the exclusive resource NAME; never held
```

### 19.3 Records (tools/gate/records.ts)

```ts
export interface ItemRecord {
  /* … item, key, outcome, ms, passed, failed, skipped, error … */
  /** new: a timed item's measurements, by build; shown by wait and the dashboard, never judged */
  measure?: Record<string, {
    ratio?: number; lo?: number; hi?: number; median?: number; rounds: number;
    decided?: 'slower' | 'faster' | 'same' | 'undecided' | 'not-comparable'; note?: string;
  }>;
}
```

### 19.4 Command line

| command | new or changed |
|---|---|
| `tools/bench/uu.sh LABEL [--against REF] [bench options…]` | `--against` passed to `gate timing` |
| `npm run gate -- timing --label L [--against REF] [--out DIR] [--arch A] -- ARGS…` | `--against`: upload REF's tree, plan the base build, fill `{against}` |
| `npm run gate -- wait ID` | prints timed items' measures; fetches a timing request's results |
| `npm run gate -- status ID` | `N running` |
| `bench.ts build [--jobs N] [--work DIR] [selection]` | parallel; writes launch manifests; logs each unit's time |
| `bench.ts run --no-build` | reads manifests; builds nothing |
| `bench.ts run … --compare NAME=DIR` | paired, interleaved comparison against another work directory |
| `bench.ts run … --min-rounds N --max-rounds M --band P` | early stopping per cell (defaults 5, 10, 2) |
| `bench.ts run … --first LIST --stop-if-slower P` | order and fail-fast |
| `bench.ts run … --allow-unbuilt CELL,…` | expected not-runnable cells |
| `bench.ts run --list-items [selection]` | the workloads, one per line |
| `bench.ts estimate [selection] [stopping options]` | the request's estimate as JSON |
| `bench.ts report FILE.cells.jsonl…` | renders partial or combined results |

With `--compare`, `--rounds R` means `--min-rounds R --max-rounds R` (a fixed number of rounds, no early stop), so
today's arguments keep their meaning.

### 19.5 The request a developer sends after CTK-036

```sh
tools/bench/uu.sh eh-cost --against 9f3b7f5 \
  --workloads kernels,programs --builds ours,ctkc \
  --first fib,binary_trees,quicksort,micropython/micropython --stop-if-slower 5
```

## 20. Testing, mostly without uu

Timed runs are never run on the laptop (AGENTS.md), and uu is shared, so almost everything is tested with fakes; only
the final validation is a real timing request.

**tools/bench** (`tools/bench/test/bench.test.ts`, `npm test` in `tools/bench`):

- `interval` and `coverage` against the table of §12.3; `decide` for each outcome, including "no decision before 5
  rounds" and "undecided at max".
- The order alternation: with an injected `measure` that records calls, round 1 is base-first and round 2 head-first
  for every cell.
- Early stopping end to end: `runCompare(o, { measure })` with a fake `measure` returning `1.00 ± noise` for one cell
  and `1.05 ± noise` for another (seeded): the first decides `same`, the second `slower`, at the expected rounds; with
  `--stop-if-slower 3` the run stops after the second cell.
- Launch manifests: `build` then `run --no-build` on a stub program project: `run` calls no compiler (inject the
  compile functions and assert they are not called).
- `estimate`: from a small results file, the JSON of §14.1.
- Not-runnable cells: a fake build error on one side gives `not-comparable` and exit 0; a fake wrong checksum gives
  exit 1.

**tools/gate core** (`tools/gate/test/*.test.ts`, the hand-cranked `Driver` of `test/sched-helpers.ts`):

- `at:timing`: a build demand lands on the host with `timing` while a timed job of another request holds it, and holds
  nothing (`capacity.test.ts` style).
- `after`: the timed demand waits for the build; a failed build makes it `not-run` (existing behaviour, a new case for
  the timing family).
- An itemized timed job stopped by its timeout keeps its finished items; the retry runs the rest with twice the time
  (the existing timeout test with a `needs: ['timing']` demand).
- `historyKey`: two demands of one family with different keys get different estimates.
- `memoryHeavyBesideTiming`: with N = 1, one memory-heavy job starts beside a timed job, the second waits, `explain`
  says why.
- `RequestView.items.running`, and `render()`'s line.
- `Demand.tree`: the job's `tree` is the demand's.

**The simulator** (`tools/gate/sim/scenarios/timing.ts`): a scenario `timing-split`: a developer's timing request with
a build demand and a checkpoint with a memory-heavy job, submitted together. Expect: while the build job runs, nothing
holds `timing`, so the memory-heavy job starts (or, with `memoryHeavyBesideTiming` = N, it may run beside the
measurement too); the timed job starts when the build ends; its neighbours are recorded. Run the same script with
today's single job (build inside the timed job) and check that the memory-heavy job now waits at most for the
measurement, not for build and measurement (the `quiet-timing` scenario, lines 19–53, is the model).

**Real processes without timing** (`tools/gate/test/local.test.ts` style, a server on this machine): a toy timing
family whose runner follows the job contract and writes `measure` lines; `wait` prints them; the results are fetched.

**On uu, once** (phase 6): the calibration request (§15.2) and a real comparison (§22).

---

# Part V — Gain and plan

## 21. The expected gain, worked out

**Today, for the question "what does the EH change cost?"** (from §6–7):

- the timing resource held: 56.5 min (r1379) + 56.8 min (r1454) = 113.3 min;
- the answer: only after both runs, 2 h 10 min after the first submission, then a manual comparison of two tables
  whose difference includes an hour of drift;
- around it: a checkpoint delayed 32.0 min, a timing request of another tree queued 30.2 min and cancelled, and
  1,280 gate core-minutes (21.3 core-hours) idle while timed jobs ran;
- a failing cell (r1454's trap) reported more than 36.7 min after it was in the job's log.

**With CTK-036, the same question** (`--against 9f3b7f5 --workloads kernels,programs --builds ours,ctkc`, band 2 %,
5 to 10 rounds):

| phase | estimate | derivation |
|---|---|---|
| build, both trees, 8 cores, not holding `timing` | about 3 min | today one tree's sequential build takes 6.0–6.4 min (§6.3), so two trees are at most about 12.8 min of single-core work; 8 workers make that ≥ 1.6 min, bounded below by the longest single compile, which today's log does not time; 3 min is a budget to be replaced by phase 1's measured unit times |
| quiet wait in timed.sh | seconds (at most 2 min) | `timed.sh` lines 162–169 |
| program rebuild on CPU 15 | 0 | D1's manifests (§10.6) |
| measurement at 5 rounds, both sides, ours and ctkc | about 34 min | per round, ours costs 98 s and ctkc 107 s on one side (`scripts/02-cell-costs.py` on r1379), so both sides cost 2 × 205 s = 410 s per round; × 5 rounds = 2,050 s |
| undecided cells continuing to 10 rounds | about 5 min | if the 17 of 119 cells whose spread exceeded 5 % in r1379 stay undecided and cost an average cell's time: 17/119 × 34 min |
| **timing resource held** | **about 34–40 min** | instead of 113.3 min |
| **first answer: fib, both builds** | **about 6–7 min after submission** | build 3 min, then fib's 5 paired rounds for ours and ctkc: 5 × 2 × (8.1 + 8.7) s = 168 s; fib's cell costs from r1379 |
| with `--first fib --stop-if-slower 5` and a slow poll | the run ends there | §12.6 |

**Around it.** The build holds no `timing`, so a memory-heavy job of another request waits at most for the measurement,
not the build; and if D6 drops or relaxes the exclusion, r1407's torture job would have started at 19:21:59 and the
checkpoint's verdict would have come at about 19:31:41 (its slowest other job, zstd, ended then) instead of 20:03:39.
The timeout comes from the arguments, so this shape of request no longer times out; if one does, the finished
workloads are kept. And the clang column is gone from the comparison (31 % of every round today); a ratio to clang,
when wanted, comes from a single-tree run that is reused for as long as clang and the machine do not change.

These are estimates from today's measured costs; phase 6 measures the real numbers.

## 22. Implementation plan

The work is one ticket and one pull request, built in phases that each end tested. Two rules of the project apply
throughout:

- **Design first.** A change to this design discovered while implementing is written into this document (principles,
  interfaces, alternatives) before the code, and the document stays truthful.
- **The gate's own code.** Phases 3–5 change `tools/gate` outside `docs/` and `test/`, which is "gate code"
  (`src/code.ts` lines 1–20). `pr` refuses a branch that changes gate code while the server runs other code
  (`docs/cli.md`, "The server's gate code"): the server must be redeployed from this branch (`server down`, `server up`),
  which is the user's or the coordinator's call, never the implementer's alone. Ask before phase 6.

Test every phase through the gate: `npm run gate -- test --base <the commit the branch started from>` while working,
`npm run gate -- checkpoint --base …` at each phase's end (AGENTS.md, "Gates"). Keep a diary in the ticket's `log/`.

### Phase 1 — tools/bench: the build split and launch manifests (D1 in the bench)

- `bench.ts build --jobs N` with a worker pool (§10.5); per-unit times in the log.
- Launch manifests (§10.6); `run --no-build` reads them and builds nothing.
- `--work` respected by every path (kernels, programs, runtime, WASI host references).
- **Tests:** §20's launch-manifest and pool tests; `bench.ts check` passes unchanged (the gated benchmark checksums).
- **Done when:** `bench.ts build` then `bench.ts check --no-build` on the laptop (`check` makes one call per cell and
  times nothing, so it is allowed there) prints no `build:` line after the build; `npm test` in tools/bench passes; the
  gate's `bench` suite passes.

### Phase 2 — tools/bench: comparison, statistics, early stopping, cell kinds (D2, D3, D8 in the bench)

- `--compare NAME=DIR`; workload-outer order with AB/BA alternation; `pairs[]` in the results; the comparison table.
- `compare.ts`: `interval`, `coverage`, `decide`; `--min-rounds`, `--max-rounds`, `--band`, `--first`,
  `--stop-if-slower`; `--rounds R` as a fixed count.
- `RES.cells.jsonl` written per finished workload; `report` reads it.
- Cell kinds and the exit status (D8); `--allow-unbuilt`.
- `run --list-items`, `estimate` (D5's bench side).
- **Tests:** §20's tools/bench list, all with an injected `measure`.
- **Done when:** the unit tests pass in both check modes where they apply; README's "Rounds and statistics" and
  "Results" describe the comparison.

### Phase 3 — the gate: itemized timing and streaming (D4, D9, F11)

- `runner: 'items'` for timing families; items from `list`; `ItemRecord.measure` through parse, storage, `wait`, the
  dashboard; results fetched on `wait`.
- `RequestView.items.running` and `render()`.
- **Tests:** Driver tests (timeout keeps finished timed items; running count); a real-process test with a toy runner;
  the docs' examples (`docs/cli.md` `status`, `timing`) updated.

### Phase 4 — the gate: the split and `--against` (D1, D2 in the gate)

- `g.timing`'s `build`; the planner emits build demands (`at:timing`, label, `after`); `at:` needs in the scheduler.
- `Demand.tree`; `gate timing --against REF` (temporary worktree, upload, placeholders `{work}`, `{side}`, `{against}`,
  `{againstCommit}`).
- `.gate.d/50-campaigns.ts`: the new family (§10.7) with the BUILD and TIMED scripts.
- **Tests:** plan tests for the timing event with and without `--against`; cli tests with a fake deployment; the
  simulator scenario `timing-split`; `config-api.md` §7's fields table and checks.

### Phase 5 — the gate: estimates and timeouts from the arguments (D5)

- The client calls the family's `estimate` command, fills `perItemMs`, `timeoutMs`, `historyKey`.
- Scheduler: `historyKey` in `perItem` and in the history update.
- **Tests:** Driver test for `historyKey`; a client test that a timing demand's timeout follows the estimate.

### Phase 6 — on uu: deploy, calibrate, validate (D6, and the real numbers)

1. With the user's agreement, redeploy the server from the branch.
2. The calibration request (§15.2), its script in the ticket's `scripts/`, its results in the diary; decide N and set
   `memoryHeavyBesideTiming` in `.gate.d/01-hosts.ts` with a comment naming the results (D6).
3. A real comparison: `tools/bench/uu.sh ctk036-eh --against 9f3b7f5 --workloads kernels,programs --builds ours,ctkc
   --first fib,binary_trees,quicksort` on the EH branch (or on main once EH has landed). Record the wall time from
   submission to the first item and to the end, the build time, the timing resource's hold time, and compare the
   numbers with r1379's and r1454's single-tree results (the two must agree within their intervals).
4. Record everything in the diary; send the benchmark numbers wherever the team keeps them.

### Phase 7 — documentation

`tools/bench/README.md` (build, manifests, comparison, statistics, estimate); `tools/uu/README.md` ("Timed runs":
the build no longer inside; D6's outcome); the gate's `docs/config-api.md` §7, `docs/cli.md` (`timing --against`,
`status`), `docs/scheduler.md` ("What runs beside a timed run"), the user guide §7.5 and §10.5; `AGENTS.md`'s line on
timed runs (`tools/bench/uu.sh LABEL --against BASE …` as the way to measure a change).

## 23. Risks and open decisions

| item | kind | what to decide or watch |
|---|---|---|
| default band | open decision | 2 % is proposed. A per-call poll may cost 1–3 % on fib; a 1 % band needs more rounds. The user picks; the flag makes it per request |
| clang in comparisons | open decision | dropped by default (F5). If the dashboard needs ratios to clang from every comparison, add `--baseline-rounds 1` |
| the build job's `memoryHeavy` | depends on D6 | declared until the calibration says otherwise |
| multiple comparisons | risk | ~8 of 80 intervals at 90 % miss by chance; the report prints the caveat and the geometric means (§12.6) |
| tree lifetime on uu | to check | both trees must stay until the timed job ends (§10.6) |
| gate-code redeploy | process | phases 3–5 need the server redeployed by the user or the coordinator |
| fake-based tests | risk | the statistics are tested with fakes; only phase 6 shows the real noise. Keep the defaults adjustable |
| the base tree's node_modules | to check | the base build job runs in the base tree, whose lockfile may differ; the job code prepares node_modules by lockfile (`~/ctk-uu/gate-cache/`), which should cover it |

## 24. References

### Code (main 9f3b7f5 unless noted)

| file | what it is for here |
|---|---|
| `.gate.d/01-hosts.ts` lines 96–110 | uu: cores, `timing`, `quietCores` and the calibration comment |
| `.gate.d/30-suites-c.ts` line 55 | torture is memory-heavy |
| `.gate.d/36-suites-realworld.ts` lines 44–47, 87 | xz and MicroPython are memory-heavy |
| `.gate.d/50-campaigns.ts` lines 8–15, 34–49 | the TIMED script and the timing family |
| `.gate.d/90-events.ts` lines 86–95 | the `timing` event |
| `tools/bench/uu.sh` | the timing request's client |
| `tools/bench/bench.ts` lines 3–21, 142–150, 226–254, 272–280, 282–379, 381–389, 416–425 | options, baseline builds, P4 workers, build, rounds, write, exit code |
| `tools/bench/programs.ts` lines 74–123, 126–139 | program builds and runs |
| `tools/bench/kernels.ts` lines 77–93, 108–140, 152–162 | `--extra`, kernel builds, the driver |
| `tools/bench/stats.ts` | median, spread, noisy |
| `tools/bench/results.ts` lines 10–35, 121–155 | the results schema, `combine` |
| `tools/uu/timed.sh` | the timed command's protocol |
| `tools/gate/src/scheduler.ts` lines 22, 106, 438–449, 451–480, 662–667, 700–711, 714–733, 796–802, 847–850, 911–941, 981–985, 1066–1084, 1226, 1245 | resources, estimates, history, after, timeouts, quiet rules, explain, forecast |
| `tools/gate/src/catalogue.ts` lines 243–260 | a demand's estimate from `minutes` |
| `tools/gate/src/remote.ts` lines 398–420 | a job's CPUs, coarse or not |
| `tools/gate/src/render.ts` lines 15–49 | the status line |
| `tools/gate/src/cli.ts` lines 352–357, 391–397 | the timing argv, the results fetch |
| `tools/gate/src/types.ts` lines 22–81, 334–367 | HostSpec, Demand, RequestView |
| `tools/gate/src/deploy.ts` lines 183–201 | tree upload |
| `tools/gate/src/inputs.ts` line 28 | `treeOf` |
| `tools/gate/src/code.ts` | what counts as gate code |
| `tools/gate/types.ts` lines 166–203 | FamilyDecl, Timing |
| `tools/gate/records.ts` lines 9–27, 70–100 | item lines |
| `tools/gate/job.ts` lines 228–233, 258–262, 280–295 | the job contract, taskset, the coarse line |
| `tools/gate/lock.ts` lines 39–68 | `Cores.take` |
| `tools/gate/test/sched-helpers.ts`, `test/capacity.test.ts`, `test/scheduler.test.ts` lines 287–301 | how to test the scheduler |
| `tools/gate/sim/scenarios/timing.ts` | the quiet-timing scenario |
| `ttmp/2026/12/07/CTK-029--*/scripts/02-quiet-calibration.sh` | the calibration behind the memory-heavy rule |
| `ttmp/2026/12/07/CTK-032--*/log/01-diary-landing-implementation-a.md` (branch `ctk-032/eh`) lines 74–77, §5 | the EH poll finding; the gate requests |

### Documentation

`AGENTS.md` ("Gates"); `tools/gate/docs/user-guide.md` §1, §3.1, §7, §10.5; `tools/gate/docs/scheduler.md` lines
25–26, 71–136; `tools/gate/docs/config-api.md` §3, §5, §7; `tools/gate/docs/cli.md` lines 282–420;
`tools/bench/README.md`; `tools/uu/README.md`.

### Evidence on uu (read-only, 2026-12-08)

`~/ctk-uu/gated/server.log` lines 261–271 and later; `~/ctk-uu/gated/jobs/0cfb9f-j{1380,1420,1455,1456}/`;
`~/ctk-uu/gated/state/scheduler.json`; `~/ctk-uu/results/eh-base-9f3b7f5.*`, `eh-final-9fb10f8.*`;
`~/ctk-uu/results/ctk029-calib/*`; `/sys/devices/system/cpu/*` (topology, CPPC). This ticket's scripts:
`scripts/01-timeline-from-snapshot.py`, `scripts/02-cell-costs.py`.

## 25. Glossary

| term | meaning |
|---|---|
| **A/B, base, head** | the two trees of a comparison: base (A, `--against`) and head (B, the request's tree) |
| **band (δ)** | the size of change a comparison treats as "the same" |
| **build (bench)** | a way of compiling a workload: `clang`, `ours`, `ctkc`, … |
| **cell** | one workload × build (× engine, × side) in a results file |
| **coarse job** | a job whose items are not reported one by one: one line when the command exits |
| **core (gate)** | one of uu's 12 gate cores, a CPU and its SMT sibling (`'0,16'`) |
| **CPPC** | ACPI Collaborative Processor Performance Control; here, the per-core performance ranking Linux exposes |
| **demand** | one family, architecture and set of items a request asks for |
| **drift** | slow changes of the machine's speed over minutes (temperature, boost, background work) |
| **estimate / forecast** | a job's expected time; the scheduler run forward to predict when a request ends |
| **evidence** | a pass recorded against the fingerprint of a check's inputs (never from a timed run) |
| **family** | a kind of check (`bench/timed`, `corpus/torture`, …) |
| **interval (sign-test)** | `[q_(k), q_(n−k+1)]` of sorted ratios, covering the median with the probability of §12.3 |
| **item** | the smallest unit a job reports on; for itemized timing, a workload |
| **job** | a demand's work placed on a host |
| **L3 group** | four cores sharing one 16 MiB L3 on the 3950X |
| **launch manifest** | the file recording how to run one built program (§10.6) |
| **memoryHeavy** | a suite flag: not admitted beside a timed run (today) |
| **paired ratio** | head time / base time of one cell in one round, measured back to back |
| **quietCores** | the cap on other work beside a timed run (12 on uu) |
| **rank** | queue priority by event (timing 0 … campaign 6), raised by waiting |
| **record line** | one `ctk-records/2` JSON line per finished item |
| **request** | what a client submits: requester, task, event, tree, demands |
| **reserved CPU / group** | CPU 15 and its L3 group (cores 12–15), kept for timed runs |
| **round** | one pass over every cell |
| **spread** | `(max − min) / median` of a cell's rounds; `~` above 10 % |
| **timing (resource)** | the exclusive resource a timed job holds on uu |
| **workload** | a kernel (`kernel/fib`) or a program (`micropython/micropython`) |
