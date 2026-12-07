# tools/uu: the throughput and timing machine

`uu.local` (an AMD Ryzen 9 3950X: 16 cores, 32 threads, 62 GiB, Ubuntu 22.04) runs this repository's gates, corpora,
fuzzing campaigns and timed benchmark runs. It is shared by several agents at once, so it has a protocol: everything
runs in user space under `~/ctk-uu/`, throughput work stays off the CPUs reserved for timing, and timed runs take one
lock. These scripts are that protocol. They run from a worktree on the laptop (`setup.sh`, `sync.sh`) or on uu inside
a synced copy of one (`gates.sh`, `timed.sh`); every path is relative to the repository or set by a variable.

| Script | Where | What it does |
|---|---|---|
| `setup.sh` | laptop | installs a pinned node release into `~/ctk-uu/opt` (sha256 checked) and writes `~/ctk-uu/env` |
| `sync.sh NAME CMD…` | laptop | copies this worktree to `~/ctk-uu/NAME` (rsync) and runs CMD there, after sourcing the env file |
| `gates.sh [STAGE…]` | uu | the correctness gates: npm test, the spec suites on five engines (and round-tripped through mid on three), c-testsuite and GCC torture on three, the benchmark checksums; counts against `gates.expected` |
| `timed.sh OUT CMD…` | uu | one timed command: the lock, the reserved CPU, the clock and interference recorded |
| `calib.c` | uu | the clock probe `timed.sh` and `tools/bench` use |

```sh
tools/uu/setup.sh                                            # once, and after changing it
SYNC_THIRD_PARTY=1 tools/uu/sync.sh NAME bash tools/uu/gates.sh   # the gates of this worktree (corpora synced too)
tools/uu/sync.sh NAME bash tools/uu/gates.sh spec            # one stage
tools/uu/sync.sh NAME bash tools/uu/timed.sh ~/ctk-uu/results/LABEL CMD…   # one timed command
```

## The machine and `~/ctk-uu`

No sudo and nothing system-wide. clang-18, lld-18, gcc 11, cmake, ninja, csmith and cvise are system packages the
owner installed; node is `setup.sh`'s, in `~/ctk-uu/opt`. Well-known tools may be built from source under
`~/ctk-uu/` (the user, 2026-12-06), and only pinned, sha256-checked downloads are used.

| Path | What it is |
|---|---|
| `~/ctk-uu/env` | sourced by every command (`sync.sh` does it): `PATH` with `~/ctk-uu/bin`, `CTK_THIRD_PARTY`, `CLANG=clang-18`, `RUST_LLD`, the CPU pinning below, `CTK_NO_TIMING_WAIT=1`. It must stay safe to source under `set -e` |
| `~/ctk-uu/NAME/` | a synced copy of a worktree (`sync.sh`); `rsync --delete` rewrites it, so keep results outside it |
| `~/ctk-uu/_third_party/` | `$CTK_THIRD_PARTY`: corpora, downloaded archives and their extractions, native builds of the pinned real-world releases, the spec test data |
| `~/ctk-uu/gates/NAME/` | `gates.sh`'s logs and `results.txt` |
| `~/ctk-uu/results/` | timed runs' results and state files, by convention |
| `~/ctk-uu/tools/` | built helpers (`calib`) |
| `~/ctk-uu/.timing.lock` | the timing lock |
| `~/ctk-uu/scripts/` | CTK-011's ticket scripts 16-19, which these replace; other agents' branches may still use them, so nothing here writes there |

## Sharing the machine

- **The reserved L3 group.** The 3950X has four L3 groups of four cores. The last one, cores 12-15 (CPUs 12-15 and
  their SMT siblings 28-31), is reserved for timed runs. The env file pins every shell that sources it, and so
  everything started through `sync.sh`, to CPUs 0-11 and 16-27; a command that sets `CTK_UU_TIMING` is not pinned.
- **Budgets.** Throughput work keeps to about 8-12 parallel jobs per agent (`sync.sh` passes `JOBS`, default 8): other
  agents share the 24 CPUs. The gates run the five spec engines at once, then the three round-trip ones, then the two
  corpora with 4 jobs each.
- **No broad kills.** Never `pkill -f` a broad pattern on uu: it hits other agents' runs. Stop your own processes by
  PID, and never wait with a `pgrep -f` loop whose pattern matches its own command line.
- **The laptop** runs no timing at all, and at most `-j4`.

## Timed runs

`timed.sh OUT_STEM CMD…` runs one command on the reserved group:

1. It takes the lock `~/ctk-uu/.timing.lock` (flock) for the whole run, so timed runs never overlap. CTK-011's
   `19-uu-timed.sh` takes the same lock.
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

`gates.sh` is the gate of a change (AGENTS.md: correctness, on every target the change touches). It runs in the synced
copy and logs into `~/ctk-uu/gates/NAME/`; `results.txt` holds one `KEY PASSED FAILED` line per suite and engine, and
`gates.expected` the counts they must reach (`spec/rv32-emu/v2 52811`, `torture/native 1455`, …). A key fails when it
passes fewer than expected or fails any (torture counts passes plus its known-UB tests that raised UBError, and fails
a stale entry: CTK-008's `13-gcc-torture.ts`, `KNOWN_UB`); `npm test` and the benchmark check must exit 0. The corpora (c-testsuite,
`gcc.c-torture/execute`) are read from `$CTK_THIRD_PARTY`: `SYNC_THIRD_PARTY=1` copies them from the laptop's
`_third_party`. The real-world campaign is a stage of its own, run only when named (`gates.sh realworld`).

## History

These scripts were CTK-011's `scripts/16-uu-setup.sh`, `17-uu.sh`, `18-uu-gates.sh`, `19-uu-timed.sh` and
`19-uu-calib.c`, with CTK-006's `27-pr5-review-gates-uu.sh` (the gates plus the corpora) folded into `gates.sh`
(CTK-016). What changed: no Go (the spec data is a pinned download, `npm run spec:fetch`), paths relative to the
repository, the copy runs its own tools instead of a shared `~/ctk-uu/scripts/`, and the gates check counts.
