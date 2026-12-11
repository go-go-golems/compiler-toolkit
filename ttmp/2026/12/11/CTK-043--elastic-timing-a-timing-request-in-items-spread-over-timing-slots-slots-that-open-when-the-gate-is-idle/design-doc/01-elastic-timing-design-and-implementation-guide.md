---
Title: 'Elastic timing: design and implementation guide'
Ticket: CTK-043
Status: active
Topics:
    - gate
    - scheduler
    - timing
    - benchmarks
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A timing request becomes a build job on the gate's cores and one measure item per workload; the items spread over timing slots. Slots are uu's timing CPUs 15 and 11 (firm, as today) and 7 (elastic: open only when the gate needs nothing). Calibration C1 rejected a second slot in a group (sieve 12-17 % slower beside a loop in its L3 group)."
LastUpdated: 2026-12-11T14:10:00-05:00
WhatFor: "Why and how timed benchmark runs became elastic in gated"
WhenToUse: "Changing the timing family, gated's timing slots, tools/uu/timed.sh, or reading a split timing result"
---

# Elastic timing: design and implementation guide

## 1. The request

The user, 2026-12-11, looking at uu while three build agents ran: "currently how are the cores allocated on uu, because
quite a few are idle." Then: "can't the timing also be elastic, if we hahve so much idle? we can still grow to multiple
CPUs ...". The coordinator answered with the picture below and three options (a timing CPU in every L3 group; several
timed processes in one group after a calibration; a timing request split into items spread over free slots), and the
user said "yes" to a ticket.

The machine: uu is a Ryzen 9 3950X, 16 cores and 32 hardware threads in four L3 groups of four cores (CPUs 0-3, 4-7,
8-11, 12-15 with their SMT siblings 16-31). Today (CTK-042) a timed run holds the whole L3 group of its timing CPU
(`timing: { cpus: [15, 11], holds: 4 }`) and measures on one hardware thread of it.

## 2. The evidence

All numbers are from gated's job database (`npm run gate -- db`, CTK-037) and from the timed jobs' directories and
results on uu, 2026-12-10 00:00 to 2026-12-11 17:00 UTC. The queries are in the diary.

**Timed requests queue.** Timed jobs on uu per day:

| day (UTC) | timed jobs | mean wait | longest wait | mean run | run hours |
|---|---:|---:|---:|---:|---:|
| 12-08 | 11 | 1.0 min | 7.1 min | 13.3 min | 2.4 |
| 12-09 | 11 | 2.0 min | 22.3 min | 10.4 min | 1.9 |
| 12-10 | 20 | 6.4 min | 53.1 min | 28.9 min | 9.6 |
| 12-11 | 40 | 17.8 min | 47.5 min | 9.0 min | 5.7 |

The agents already split their own work: on 12-11 track A and track C sent each run as three to five requests (`-k`
kernels, `-p1`, `-p2`, `-p3` program groups, `-ct` compile time), by hand, and those requests queued behind each other
on two timing CPUs.

**A third of a timed job is its build, and the build holds the slot.** Of the 33 timed jobs since 12-10 whose log
shows when `timed.sh` began to measure (compile-time runs left out, they build nothing), 221 of 604 minutes (37 %)
went to building the benchmarks before the measurement. During that time the timing CPU is idle and its L3 group is
held: `js017a-after-k` built for 587 s and measured for 365 s; `ctk-js-017c-uu-final-p1` 596 s and 265 s;
`js016-before` 2,280 s and 3,071 s.

**One workload measures in seconds to minutes.** Per workload (the sum of its cells' samples over the rounds) in the
results of the same period: medians of 7 to 80 s per run, the longest single workloads `coremark` at 447 s,
`js/picomatch-many` at 458 s, `micropython` at 374 s, `js/props` at 214 s with six builds and five rounds. So a request
cut into workloads has items of at most about 7.5 minutes.

**uu's other cores were mostly idle while timed requests waited.** In the 1,916 ten-second samples of uu since 12-10
during which at least one timed job was queued (5.3 hours): on average 2.9 timed jobs queued and 1.97 running, so 8
cores held for timing; the gate's running jobs were charged 4.8 cores and kept 4.5 cores busy (hardware threads / 2)
of the 8 left to it. The spare capacity (16 − 4 × timed runs − charged) was at least 4 cores in 463 samples (24 %) and
at least 8 in 271 (14 %). Inside the two held groups, 6 of 8 cores were idle all the time.

**The quiet rule already costs the gate.** Jobs whose last wait was the quiet rule beside a timed run (memory-heavy,
or the host keeping to its cap): 24 jobs and 99 min on 12-08, 16 and 20 min on 12-09, 18 and 307 min on 12-10, 7 and
183 min on 12-11. More timing must not mean more of this; §7 comes back to it.

What follows from the evidence:
1. Moving the build off the timing slot frees about a third of the slots' time with no other change.
2. A request cut into workloads can use several slots, and its items are short enough that a slot can be given back
   by not refilling it.
3. More slots inside the held groups cost the gate nothing, if the measurements allow it (calibration C1).
4. More groups for timing are worth having only some of the time (14-24 % of the waiting time had 4 or more spare
   cores), so they must open and close with the gate's load, never displace it.

## 3. The design

### 3.1 In one paragraph

A timing request is no longer one job. It is a **build** demand (one gate job on the gate's cores, charged like any
other job, building the selection once into a directory of the request on the host) and a **measure** demand whose
items are the selection's workloads, one job per item, each `after` the build. A measure job holds one **timing
slot** while it runs: one timing CPU whose L3 group gated keeps idle. uu has a timing CPU in three of its four L3
groups; the groups of CPUs 15 and 11 are **firm** (a measure job takes a free slot there whenever it is first in the
queue, and the gate gives way, as today), the group of CPU 7 is **elastic** (a measure job takes it only while no gate
job waits on uu and the group's cores are spare beside the gate's work and the share kept for tests). An elastic slot closes by not being refilled:
its item ends within minutes, and the next item goes to a firm slot or waits. A request with many items spreads over
every open slot; two requests share the slots by gated's fair queueing. Each item's results are written beside the
others' and merged into the request's one results file after each item.

### 3.2 A timing request

The timing family (`g.timing`, `.gate.d/50-campaigns.ts`) declares three commands instead of one:

```ts
g.timing({
  name: 'bench/timed',
  …
  list:  ['bash', 'tools/bench/timing.sh', 'items', '{args}'],        // run by the client in the worktree: one item per line
  build: { argv: ['bash', 'tools/bench/timing.sh', 'build', '{label}-{tree}', '{args}'], jobs: 1, minutes: 8, timeout: 60 },
  argv:  ['bash', 'tools/bench/timing.sh', 'measure', '{label}', '{commit}', '{label}-{tree}', '{item}', '{args}'],
  minutes: 2,            // a measure item's estimate
  timeout: 30,           // a measure item's timeout
  needs: ['timing'],
  results: { dir: 'ctk-uu/results', files: ['{label}.json', '{label}.md', '{label}.csv', '{label}.state.txt'], to: 'tools/bench/out/results' },
});
```

- `list` is run by the client before it submits (`npm run gate -- timing --label L -- ARGS`), in the worktree, with the
  request's arguments: its lines are the measure demand's items. Without `list`, the request has one item, `timed`.
- `build` becomes a demand of its own, family `bench/timed:build`, one item `build`, a gate job of `jobs` cores with no
  timing need. Without `build`, there is no build demand.
- `argv` is the measure command, run once per item with `{item}` replaced by it on the host (job.ts). The demand has
  `maxItems: 1`, so each item is a job of its own, and `after: ['build']`.
- `{label}`, `{commit}`, `{tree}` (the request's tree hash, 16 hex digits) and `{args}` are replaced by the client, as
  `{label}`, `{commit}` and `{args}` are today.

The repository's `tools/bench/timing.sh` (new; it replaces the inline `TIMED` script of `50-campaigns.ts`):

| phase | what it does |
|---|---|
| `items ARGS` | the selection's items: `node tools/bench/bench.ts items ARGS`, or `tools/bench-js/bench.ts items ARGS` with `bench-js` first; `compile-time` is one item |
| `build DIR ARGS` | `bench.ts build ARGS --work ~/ctk-uu/timing/DIR/work` (or bench-js's); prunes request directories older than two days |
| `measure LABEL COMMIT DIR ITEM ARGS` | `timed.sh ~/ctk-uu/results/LABEL/ITEM node … run --no-build --workloads ITEM --work ~/ctk-uu/timing/DIR/work --out ~/ctk-uu/results/LABEL/ITEM.json ARGS`, then the merge (§3.5) |

The items:
- tools/bench: each kernel (`kernel/fib`), and each program **project** (`coremark`, `embench`, `zlib`, `micropython`,
  …): a project's programs share its sources and generated files, so one job per project never builds or runs two of
  them at once.
- tools/bench-js: each workload (`js/fib`, `js/richards`); `js/startup` comes with every item, as it comes with every
  selection today (the startup time is what each build's run time is taken less).
- `bench-js compile-time …`: one item, `compile-time`; its build phase does nothing.

### 3.3 Slots in the scheduler

The host configuration names the timing CPUs by L3 group, which groups are firm, and the cores a group holds:

```ts
timing: { groups: [[15], [11], [7]], firm: 2, holds: 4 },
```

- **A slot** is a timing CPU. A running measure job holds exactly one (`Job.slot`, the CPU), chosen by the scheduler:
  the first free slot in the configuration's order that is open.
- **A group is held** while any of its slots is: it takes `holds` cores from the host's capacity
  (`cap = min(cores, limit) − holds × groups held`). A slot in a group already held costs no cores.
- **A firm group** (the first `firm` groups) is taken whenever a measure job is first in the queue, as a timed job takes
  its group today: the host quiets for it (preemptible work above the cap is stopped, memory-heavy work waits).
- **An elastic group** (the others) is taken only when all hold:
  1. no queued, ready job of the host's architecture that is not a timed job (the rule CTK-041 uses before it grows a
     job);
  2. the host is not paused and no memory-heavy job runs on it (a firm slot would quiet it; an elastic one never does);
  3. its hold fits beside the gate's work and the share kept for tests (`headroom.share`, `floor(cores × 0.17)`, 2 of
     uu's 16): `max(charged, given) + holds × (groups held + 1) + keep ≤ min(cap, quietCores)`.
  It is never taken by quieting or preempting gate work, and nothing is stopped to give it back: when gate work arrives,
  the elastic slots are not refilled.
- **Fairness among timing requests** is gated's: each measure job is a job of rank 0; among equal ranks start-time fair
  queueing over requests, the request with less work left first. A measure job's `cores` is 0 (its slot is not a gate
  core), so its work is counted as one slot's (`max(1, cores)`): otherwise every timed request has no work and the tie
  is broken by request id, and the older request takes every slot. Two requests of 30 items each alternate on the slots.

So uu has 2 slots that behave as today and a third while the gate is idle. **Why not a fourth group (CPU 3).** With the
three groups held the gate keeps 4 cores; a fourth hold (4) and the share kept for tests (2) never fit in them, so the
group could never open. It is left out rather than configured and always closed. C1 rejected two slots per group
(§4), so each group has one slot.

`timing` stays an exclusive need (`needs: ['timing']`): a host has it when it has `timing` groups. The scheduler's
`exclusive.timing` units and `timingHolds` (CTK-042) are replaced by `HostSpec.timing: { groups, firm, holds }`.

### 3.4 The executor and timed.sh

- The executor starts a measure job with `CTK_UU_TIMING_CPU=<its slot>` beside `CTK_UU_TIMING_CPUS` (every timing CPU,
  in the configuration's order: the lock files' names).
- `timed.sh` takes the lock of `CTK_UU_TIMING_CPU` (waiting for it, which gated never makes it do); without it, as
  before, the first free lock. The lock files are CTK-042's: the first timing CPU's (15) is `~/ctk-uu/.timing.lock`,
  another's `~/ctk-uu/.timing.CPU.lock`.
- The idle check covers the run's group less the group's timing CPUs and their siblings (with one slot per group:
  as today). The re-pin and the executor's choice of CPUs for new jobs are unchanged: every group whose lock is held is
  kept free of other work.

### 3.5 tools/bench, tools/bench-js and the results

- `bench.ts items [selection]`, `bench-js/bench.ts items [selection]`: the items of §3.2, one per line.
- `bench.ts run --no-build` no longer rebuilds program workloads: their outputs from `build` are taken as they are
  (today a program is always rebuilt inside the timed command, on the timing CPU).
- **The merge.** Each item writes `~/ctk-uu/results/LABEL/ITEM.json` and `ITEM.state.txt`. After each item the measure
  command merges every item file present into `~/ctk-uu/results/LABEL.json` (and `.md`, `.csv`, and bench-js's
  `.js.csv`), and the state files into `LABEL.state.txt`, under a lock: the last item's merge holds every item. The
  merge is `combine(parts, { parts: true })` in `tools/bench/results.ts`: the parts measure different workloads with
  the same rounds, so their cells are put together (a cell in several parts, `js/startup`, has its samples together),
  `config.rounds` stays the parts' rounds, `rounds` lists every part's rounds with its CPU, and each cell records the
  CPU it ran on (`cpu`; null for a cell measured on several). `combine` without `parts` stays what it is: several runs
  of the same selection, rounds added.
- **The comparison within a workload is on one CPU.** A workload's builds and rounds all run in one item, on one slot,
  in today's order (build after build, round after round), so its ratios to the baseline compare like with like. Two
  workloads of one request may run on different CPUs: their absolute times carry the CPU-to-CPU difference that
  calibration C2 measures.

### 3.6 What a user sees

- `npm run gate -- timing --label L -- ARGS` prints the items it found and submits one request; `status` shows
  `bench/timed:build` and `bench/timed` with N items; the results come back as before.
- `hosts`: `may use 8 of 16 cores (timing holds 8: slots 15, 11)`, and each measure job with `timing slot 15`.
- `explain`: a measure item waits for `timing on uu: every open slot is in use (15: j1, 11: j2); 7 is elastic and
  closed: j9 test/apps/c waits`.

## 4. The calibration

The threshold is uu's own drift, ≤ 2.7 % (CTK-029 phase 5: the same clang kernels on the reserved CPU, alone, beside
gate work, and alone again).

**C1, slots sharing a group (option 2).** Run as a gated `timing` request (`scripts/01-calib-in-group.sh`, linked by
`gate/55-calib-in-group.ts`): inside the one group gated holds for it, a probe set of 8 C kernels of tools/bench (clang
-O2) and 6 JS workloads of tools/bench-js (node and ours) is timed on the timing CPU alone, beside the same workloads in
a loop on one other core of the group, beside them on all three other cores, and alone again (5 rounds each). Every SMT
sibling stays idle. **Acceptance:** two slots per group if every cell's median beside one loop is within 2.7 % of its
median alone; four if the same holds beside three loops. Otherwise one slot per group, as today.

**C2, slots in different groups (options 1 and 3).** After the deployment: one request of repeated identical items
(the same probe set, `rep-1 … rep-6`, `scripts/04-calib-across-slots.sh`) spread over the three slots at once.
It measures what a split request changes: the CPU-to-CPU difference and the effect of three measuring groups at once.
**Acceptance:** for each cell, the median on each slot within 2.7 % of its median over all slots, and the ratio to the
baseline build within 2.7 % between slots. If a slot fails, it is left out of the configuration.

**C2's result (r3872, 2026-12-11 13:57-14:04 local, all three slots at once, two repetitions per slot): the three
slots stay.** Every C cell's median on each slot is within 1.6 % of its median over all slots, and every JS cell whose
own spread is under 2.7 % within 1.1 %. js/splay is 3.1 % (node) and 4.7 % (ours) off on CPU 7, but its two
repetitions on one CPU differ by up to 9 %: the cell's noise, which decides nothing under the rule C1 used. The
demonstration (r3849) agrees: its clang kernels on CPUs 7, 11 and 15 are within 2.2 % of the same kernels in r3700, a
single-job run on CPU 11 earlier the same day.

C2 also showed something this design does not address: the JS cells of C1's "alone" condition (CPU 15, its group idle,
the gate running about 10 cores of other work elsewhere) are 2 to 39 % slower than the same cells in C2 (the gate
otherwise idle), while the C kernels agree within 2.4 %. JS timings depend on load outside the L3 group; that needs a
calibration of its own (the diary, step 10).

The C1 run is placed between other agents' timed runs (it is a timing request like theirs, in its own group), and the
diary names the runs beside it.

**C1's result (r3772, 2026-12-11 12:08-12:22 local, CPU 15, loops on cores 12, 13, 14): rejected.** Medians against
alone (5 rounds; the drift column is alone again at the end):

| cell | alone ms (spread) | pair | quad | alone again |
|---|---:|---:|---:|---:|
| kernel/sieve clang | 266.2 (5.1 %) | 1.118 | 1.165 | 0.973 |
| kernel/fib clang | 688.8 (1.2 %) | 1.018 | 0.999 | 0.998 |
| kernel/matmul clang | 469.3 (5.0 %) | 1.005 | 1.007 | 1.003 |
| kernel/nbody, sha256, quicksort clang | 825, 489, 557 | ≤ 1.003 | ≤ 1.003 | ≤ 1.002 |
| js/closures ours | 251.8 (3.1 %) | 0.996 | 1.038 | 0.997 |
| js/arrays ours | 2499.8 (23.6 %) | 0.999 | 1.045 | 1.002 |
| js/richards node | 187.7 (3.1 %) | 0.996 | 1.035 | 0.986 |
| js/splay node | 658.4 (15.1 %) | 0.877 | 1.000 | 0.912 |

The largest deviations: pair 12.3 %, quad 16.5 %, alone again 8.8 %. The alone-again column is the drift; cells whose
drift alone exceeds 2.7 % (splay, startup, strbuild node, binary_trees, whose spread is 13-26 %) say nothing either
way. Among the cells that are stable alone, sieve, the kernel that streams through a large array, is 11.8 % slower
beside one loop in its group and 16.5 % beside three, and three JS cells are 3.5-4.5 % slower beside three: the shared
L3 is not the timed process's. The clock stayed 3775-3795 MHz throughout, so it is the cache, not the boost. One slot
per group.

## 5. Alternatives

- **One elastic job per request with a grant of slots** (CTK-041's model: the job's workers are its slots). One build
  in the job's own directory and no shared directory, but the slot would still sit idle during the build, the
  scheduler would need a progress feed (how many items are left) to give slots back, and fairness among timing
  requests would be a second mechanism beside fair queueing. Rejected: more scheduler, less throughput.
- **Each item builds its own workload.** No build demand and no shared directory; but every slot would idle through
  its item's build (37 % of today's slot time) and shared parts (the WASI host, the reference libc) would be built
  once per item. Rejected.
- **Elastic slots taken back by preemption.** The gate would get the cores at once, but a measurement would be thrown
  away; an item ends within minutes anyway (§2). Rejected.
- **Several slots per group without a calibration.** The shared L3 and the boost budget of a busier CCX could move the
  numbers; C1 decides.
- **The CPU picked by timed.sh** (CTK-042: the first free lock). The scheduler now has to know which group a job holds
  (firm or elastic, a hold or none), so it picks; the lock stays the guard against runs outside gated.

## 6. Compatibility breaks

1. `timing: { cpus, holds }` in a host's configuration becomes `timing: { groups, firm, holds }`.
2. `HostSpec.exclusive.timing` and `HostSpec.timingHolds` are gone: `HostSpec.timing` replaces them.
3. A timing request is two demands and N jobs, not one job: `status`, the dashboard and the job database show
   `bench/timed:build` and one `bench/timed` job per item. The job database's history of `bench/timed` jobs (one per
   request) is not comparable with the new ones (one per item).
4. The timing family's inline `TIMED` script is gone; `tools/bench/timing.sh` replaces it, and the family declares
   `list`, `build` and `argv` with `{item}` and `{tree}`.
5. `~/ctk-uu/results/LABEL/` holds the items' files; `LABEL.json` is their merge, with `cpu` on each cell and every
   part's rounds.
6. `bench.ts run --no-build` reuses program builds.
7. Trees from before this change keep the old timing family and timed.sh. Their requests still run (one job, one item,
   the build inside it); their timed.sh ignores `CTK_UU_TIMING_CPU` and takes the first free lock of the three,
   which may not be the slot gated gave it. The locks still keep two runs off one CPU and the re-pin still keeps gate
   work off the group it measures on; only gated's count of held cores may name the wrong group until the run ends.

## 7. Risks

- **Memory-heavy gate work waits longer.** The quiet rule holds while any timing lock is held; with timing elastic
  and itemized, the host measures more of the time. Elastic slots open only when no gate job waits, so they never make
  a memory-heavy job wait that was not already waiting; firm slots behave as today.
- **The build on the gate's cores.** A build job is a rank-0 gate job (the `timing` event's rank), charged by its
  measured use. JS builds use up to 12 GB (`--max-old-space-size=12288`); the memory plan admits them.
- **A shared directory per request.** A request's build and its items share `~/ctk-uu/timing/LABEL-TREE`; a second
  request with the same label and tree (supersession) rebuilds into it while the first one's jobs are stopped. The
  build prunes directories older than two days.
- **CPU-to-CPU differences** in a split request's absolute times: C2 measures them; the state file and each cell's
  `cpu` say where each workload ran.

## 8. Questions and recommendations

1. **bling.** Its timed AArch64 runs use only CPU 7, an X925, under `~/ctk-arm64/.timing.lock`, run by hand; gated has
   no timing on bling. The X925 cores (CPUs 5-9, 15-19) are reserved by the user for other work and timing
   (2026-12-09). Recommendation: no change here. Elastic slots on the X925 cores would take cores the user kept out of
   the gate, which is the user's decision; the item split and the build off the slot carry over the day bling gets
   gated timing.
2. **Elastic groups.** Recommendation: yes, CPU 7's group: it never takes cores the gate is waiting for. CPU 3's group
   could never open (§3.3) and is left out.
3. **Two slots per group.** Recommendation: adopt only what C1 accepts. C1 rejected it (§4).
4. **Items per program project, not per program.** Recommendation: yes (§3.2); embench's twenty programs then are one
   item of about two minutes.

## 9. Tests

Focused on the change, in tools/gate's suite:
- the configuration: `timing: { groups, firm, holds }` loads, and the old forms are refused with a message;
- the scheduler (`test/timing.test.ts`): slots by order; a group's hold once for its slots; firm groups quiet the host
  as before; an elastic group opens only when no gate job waits and its hold fits, and is not refilled once one waits;
  items of one request spread over the open slots; two requests share them; a measure job waits for its build;
- the planner and client: a timing request with `list` and `build` has two demands, the items listed, `{item}` and
  `{tree}` replaced;
- the executor: `CTK_UU_TIMING_CPU` in a measure job's environment;
- tools/bench: `combine(…, { parts: true })`; `items`.

## 10. The plan

1. The design (this document), committed. C1 submitted.
2. The scheduler's slots, the host configuration, the executor's slot variable; their tests.
3. The planner and client: `list`, `build`, `{item}`, `{tree}`; job.ts's `{item}`.
4. tools/bench and bench-js: `items`, `--no-build` for programs, the parts merge; `tools/bench/timing.sh`;
   `.gate.d/50-campaigns.ts` and `01-hosts.ts`.
5. tools/uu/timed.sh and README, the gate's docs (scheduler.md, config-api.md, user-guide.md).
6. The narrowed checkpoint; the deployment when the gate is quiet; C2; an elastic request against today's wall time.
