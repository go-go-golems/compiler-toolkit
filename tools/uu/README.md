# tools/uu: the throughput and timing machine

`uu` ([Tailscale MagicDNS](../gate/README.md#hosts), LAN name `uu.local`, an AMD Ryzen 9 3950X: 16 cores, 32 threads, 62 GiB, Ubuntu 22.04) runs this repository's gates, corpora,
fuzzing campaigns and timed benchmark runs. It is shared by several agents at once, so it has a protocol: everything
runs in user space under `~/ctk-uu/`, throughput work stays off the CPUs reserved for timing, and timed runs take one
lock. These scripts are that protocol, with [`tools/gate`](../gate)'s gated, the scheduler every test request and timed
run goes through (its server runs here, under `~/ctk-uu/gated/`), and [`tools/bench`](../bench)'s `uu.sh` (timed benchmark
runs, submitted to gated).

| Script | Where | What it does |
|---|---|---|
| `setup.sh` | laptop | installs a pinned node release into `~/ctk-uu/opt` (sha256 checked) and writes `~/ctk-uu/env` |
| `timed.sh OUT CMD…` | uu | one timed command: the lock, the reserved CPU, the clock and interference recorded |
| `calib.c` | uu | the clock probe `timed.sh` and `tools/bench` use |

```sh
tools/uu/setup.sh                                  # once, and after changing it
npm run gate -- test                               # a test request of this worktree, through gated (tools/gate)
npm run gate -- hosts                              # what uu and bling are doing
npm run gate -- dashboard                          # the same as a page: gated's dashboard, 127.0.0.1:8731 on uu, forwarded (tools/gate/docs/dashboard.md)
tools/bench/uu.sh LABEL [bench options…]           # a timed benchmark run (tools/bench): a `timing` request
```

## The machine and `~/ctk-uu`

No sudo and nothing system-wide. clang-18, lld-18, gcc 11, cmake, ninja, csmith and cvise are system packages the
owner installed; node is `setup.sh`'s, in `~/ctk-uu/opt`. Well-known tools may be built from source under
`~/ctk-uu/` (the user, 2026-12-06), and only pinned, sha256-checked downloads are used.

| Path | What it is |
|---|---|
| `~/ctk-uu/env` | sourced by every command (the gate's and `tools/bench/uu.sh`'s): `PATH` with `~/ctk-uu/bin`, `CTK_THIRD_PARTY`, `CLANG=clang-18`, `RUST_LLD`, the CPU pinning below, `CTK_NO_TIMING_WAIT=1`. It must stay safe to source under `set -e` |
| `~/ctk-uu/gated/` | gated: its code and `deploy.json` (`app/`: the configuration's server and hosts, written by `server up`), socket, log and state, the trees clients uploaded (`trees/`), each job's directory (`jobs/`); `tools/gate/src/deploy.ts` says what is where |
| `~/ctk-uu/NAME/` | a copy of a worktree for a timed run by the old `tools/bench/uu.sh NAME LABEL` (before gated); no longer made |
| `~/ctk-uu/gate-<run>/`, `gate-locks/` | the old in-process driver's runs and slots (removed in CTK-029 phase 7); nothing writes them now, and they may be deleted |
| `~/ctk-uu/gate-cache/`, `gate-agents/` | node_modules by lockfile (a job's tree copies it), the running jobs' agents (reap.ts); the old driver's result cache in `gate-cache/results/` is no longer read |
| `~/ctk-uu/_third_party/` | `$CTK_THIRD_PARTY`: corpora, downloaded archives and their extractions, native builds of the pinned real-world releases, the spec test data |
| `~/ctk-uu/results/` | timed runs' results and state files: a request's items in `LABEL/`, their merge `LABEL.json`, `.md`, `.csv`, `.state.txt` (CTK-043) |
| `~/ctk-uu/timing/` | a timing request's build, `LABEL-TREE/work`, which its items run from (CTK-043); the next build removes those older than two days |
| `~/ctk-uu/tools/` | built helpers (`calib`) |
| `~/ctk-uu/.timing.lock`, `~/ctk-uu/.timing.11.lock`, `~/ctk-uu/.timing.7.lock` | the timing locks: CPU 15's (the first timing CPU's, the only lock before CTK-042), CPU 11's and CPU 7's (CTK-043) |
| `~/ctk-uu/scripts/` | CTK-011's ticket scripts 16-19, which these replace; other agents' branches may still use them, so nothing here writes there |

## Sharing the machine

- **The timing groups.** The 3950X has four L3 groups of four cores, each sharing a 16 MB L3. Three of them hold a
  timing slot (CTK-042, CTK-043), a timed item measuring in each at once: cores 12-15 (CPUs 12-15 and their SMT
  siblings 28-31) for CPU 15 and cores 8-11 (CPUs 8-11 and 24-27) for CPU 11, **firm** (an item takes them whenever it
  is first in the queue), and cores 4-7 (CPUs 4-7 and 20-23) for CPU 7, **elastic** (an item takes it only while no
  other job waits on uu and its 4 cores fit beside the gate's work with 2 cores kept for tests; it is not refilled once
  work waits). A group is a timed item's only while it measures there; the rest of the time it is the gate's. A fourth
  group (CPU 3) would never open: beside three held groups the gate keeps 4 cores, fewer than a hold and the 2 kept.
  The env file sets `CTK_UU_TIMING_CPUS="15 11 7"` and pins every shell that sources it to CPUs 0-7 and 16-23,
  outside the firm groups; a timed item on CPU 7 moves such work off its group, as it moves gate work. A command that
  sets `CTK_UU_TIMING` is not pinned. The gate's executor starts each job on the gate's CPUs less the groups whose
  slot measures then. After a change of the timing CPUs, run `tools/uu/setup.sh` to rewrite the env file.
- **Budgets.** Work started by hand keeps to about 6-8 parallel jobs per agent: other agents share those 16 CPUs. The
  gate has all 16 cores, less 4 for each group a timed item measures in, counted by what each job was measured to use
  (CTK-040). Two of them are kept for agents' `test` work; while no test waits they are lent to the first checkpoint in
  the queue (CTK-044). Work started by hand on the gate's CPUs lengthens their run queues, which the gate reads as CPU
  pressure (the run-queue wait on its CPUs, CTK-044): above 20 % it stops counting jobs by their measured use.
- **No broad kills.** Never `pkill -f` a broad pattern on uu: it hits other agents' runs. Stop your own processes by
  PID, and never wait with a `pgrep -f` loop whose pattern matches its own command line.
- **The laptop** runs no timing at all, and at most `-j4`.

## Timed runs

A timed run in gated (CTK-043) is a `timing` request (`tools/bench/uu.sh LABEL …`): the client lists its items
(`tools/bench/timing.sh items`: each kernel, each program project, each JS workload), the build runs once as a gate
job into `~/ctk-uu/timing/LABEL-TREE/work`, and each item is then a job on a timing slot that runs
`timed.sh ~/ctk-uu/results/LABEL/ITEM … run --no-build --workloads ITEM` from that build and merges every item measured
so far into `~/ctk-uu/results/LABEL.json` (`.md`, `.csv`, `.state.txt`). A request with many items spreads over the
open slots; two requests share them. Each item's workload runs all its builds and rounds on one CPU, so its ratios to
the baseline compare like with like; two workloads of one request may run on different CPUs, which the results say
(each cell's `cpu`, each round's `cpu`).

`timed.sh OUT_STEM CMD…` runs one command on a timing CPU (`CTK_UU_TIMING_CPUS`, `15 11 7`; `15` when unset):

1. It takes the lock of `CTK_UU_TIMING_CPU`, the slot gated gave the item (CTK-043), waiting if a run outside gated
   holds it; without that variable (by hand, or a tree from before CTK-043) the first timing CPU whose lock is free
   (flock, without waiting), and with none free it waits for CPU 15's. CPU 15's lock is `~/ctk-uu/.timing.lock`, the
   lock every timed run took before CTK-042 (CTK-011's `19-uu-timed.sh` takes it too); CPU 11's and 7's
   `~/ctk-uu/.timing.11.lock` and `.timing.7.lock`. gated's timing slots are the queue; while an item measures, the rest
   of uu keeps to the cores the holds leave (16 less 4 for each group in use; `quietCores` in `.gate.d/01-hosts.ts` is
   16, so the holds are the cap: CTK-029's `scripts/02-quiet-calibration.sh` measured no effect of 4 or 12 cores of
   gate work on the reserved CPU) and no memory-heavy job (a suite's
   `memoryHeavy`, in `.gate.d/`) starts. The locks also guard against a timed run started outside gated, and gated's
   executor reads them to know a run measures.
2. It re-pins every process of this user that is not a timed one to the CPUs outside the groups whose timing lock is
   held at that moment (its own included; it reads the groups from sysfs and the locks from `/proc/locks`), before the
   run and every 5 s during it. Gate work that started on the group while it was the gate's moves off it and runs on,
   more slowly, on the rest; so do jobs started without the env file.
3. It waits until its CPU's group (the CPUs sharing its L3, the timing CPUs left out) is idle (under 3 % busy over
   2 s), at most 2 minutes. The other timing groups may be timing other items meanwhile.
4. It runs CMD pinned to its CPU: that CPU's sibling and the group's other three cores stay idle, so the command has a
   core, its L2 and a 16 MB L3 to itself. Memory bandwidth and the chip's power budget stay shared, with the gate's work
   and with a run in the other group. The two CPUs may boost to slightly different clocks; the state file records which
   CPU a run used and its clock.
5. `OUT_STEM.state.txt` records the CPU, the load before and after, how busy the group's other CPUs were during the
   run (interference), and the timed CPU's effective clock before and after, measured by `calib.c` (a chain of
   dependent adds): `acpi-cpufreq` reports only P-states, and the 3950X boosts per core with the chip's load and
   temperature (about 3.8 GHz under load; the governor needs root to change). When two runs differ, look at the CPU
   and the clock first.

The command sees `CTK_UU_TIMING=1`, `CTK_UU_CPU`, `CTK_UU_RESERVED` (its group's CPUs) and `CTK_UU_CALIB`, so a benchmark
runner can record the clock and the interference of each round itself; `tools/bench` does.

Trees from before CTK-043 carry the old timing family (one job per request, its build inside it) and the old
`timed.sh`, which ignores `CTK_UU_TIMING_CPU` and takes the first free lock of `15 11 7`: it may measure on another
slot than the one gated counts for it. The locks still keep two runs off one CPU, and its re-pinning keeps other work
off the group it measures on; only gated's count of held cores may name the other group until it ends. Trees from
before CTK-042 know only CPU 15 and its lock.

## Gates

The gates run through [`tools/gate`](../gate) (`npm run gate -- EVENT`, submitted to gated): its README says what
runs where and how a request runs; the repository's [`.gate.d/`](../../.gate.d) holds the suites and their counts. The corpora (c-testsuite,
`gcc.c-torture/execute`) and the real-world projects' archives are read from `$CTK_THIRD_PARTY`,
`~/ctk-uu/_third_party`.

## History

These scripts were CTK-011's `scripts/16-uu-setup.sh`, `17-uu.sh`, `18-uu-gates.sh`, `19-uu-timed.sh` and
`19-uu-calib.c`, with CTK-006's `27-pr5-review-gates-uu.sh` (the gates plus the corpora) folded into `gates.sh`
(CTK-016). What changed: no Go (the spec data is a pinned download, `npm run spec:fetch`), paths relative to the
repository, the copy runs its own tools instead of a shared `~/ctk-uu/scripts/`, and the gates check counts.
CTK-017 replaced `gates.sh`, `gates.expected` and `sync.sh` with `tools/gate` (the same suites and counts, proven
equal on the same tree, with uu and bling in one run) and gave `tools/bench/uu.sh` its own copy step.
