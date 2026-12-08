# tools/uu: the throughput and timing machine

`uu.local` (an AMD Ryzen 9 3950X: 16 cores, 32 threads, 62 GiB, Ubuntu 22.04) runs this repository's gates, corpora,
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
| `~/ctk-uu/results/` | timed runs' results and state files, by convention |
| `~/ctk-uu/tools/` | built helpers (`calib`) |
| `~/ctk-uu/.timing.lock` | the timing lock |
| `~/ctk-uu/scripts/` | CTK-011's ticket scripts 16-19, which these replace; other agents' branches may still use them, so nothing here writes there |

## Sharing the machine

- **The reserved L3 group.** The 3950X has four L3 groups of four cores. The last one, cores 12-15 (CPUs 12-15 and
  their SMT siblings 28-31), is reserved for timed runs. The env file pins every shell that sources it, and so
  everything the gate and `tools/bench/uu.sh` start, to CPUs 0-11 and 16-27; a command that sets `CTK_UU_TIMING` is
  not pinned.
- **Budgets.** Throughput work keeps to about 8-12 parallel jobs per agent: other agents share the 24 CPUs. The gate
  keeps to 12 cores' worth of jobs, each job on whole cores of its own, and to two runs at once (a third waits).
- **No broad kills.** Never `pkill -f` a broad pattern on uu: it hits other agents' runs. Stop your own processes by
  PID, and never wait with a `pgrep -f` loop whose pattern matches its own command line.
- **The laptop** runs no timing at all, and at most `-j4`.

## Timed runs

`timed.sh OUT_STEM CMD…` runs one command on the reserved group:

1. It takes the lock `~/ctk-uu/.timing.lock` (flock) for the whole run, so timed runs never overlap. CTK-011's
   `19-uu-timed.sh` takes the same lock. Timed runs go through gated (`tools/bench/uu.sh` submits a `timing`
   request), whose `timing` resource is the queue and the lock's real holder; while a timed run holds it, the rest of
   uu keeps to `quietCores` (`.gate.d/01-hosts.ts`; 12, gated's whole share of uu: CTK-029's
   `scripts/02-quiet-calibration.sh` measured no effect of 4 or 12 cores of gate work on the reserved CPU) and no
   memory-heavy job (a suite's `memoryHeavy`, in `.gate.d/`) starts. The flock stays as the guard against a timed run started
   outside gated, and timed.sh says when one holds it.
2. It re-pins every process of this user that is not a timed one to the throughput CPUs, before the run and every 5 s
   during it: jobs started without the env file move away too.
3. It waits until the reserved CPUs are idle (under 3 % busy over 2 s), at most 2 minutes.
4. It runs CMD pinned to CPU 15 (`TIMING_CPU`): that CPU's sibling and the group's other three cores stay idle, so the
   command has a core, its L2 and a 16 MB L3 to itself. Memory bandwidth and the chip's power budget stay shared.
5. `OUT_STEM.state.txt` records the load before and after, how busy the other reserved CPUs were during the run
   (interference), and the timed CPU's effective clock before and after, measured by `calib.c` (a chain of dependent
   adds): `acpi-cpufreq` reports only P-states, and the 3950X boosts per core with the chip's load and temperature
   (about 3.8 GHz under load; the governor needs root to change). When two runs differ, look at the clock first.

The command sees `CTK_UU_TIMING=1`, `CTK_UU_CPU`, `CTK_UU_RESERVED` and `CTK_UU_CALIB`, so a benchmark runner can
record the clock and the interference of each round itself; `tools/bench` does.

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
