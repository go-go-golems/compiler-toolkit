# MicroPython 1.29.0: timing (CTK-024)

uu's reserved CPU (tools/uu/timed.sh, CPU 15 at 3793-3795 MHz, other reserved CPUs at most 0.5 % busy), commit
08e6c30. Workload: `apps/c/realworld/micropython/bench/perfbench.py`, 16 of the release's `tests/perf_bench`
benchmarks in one process at N = M = 1000, each result checked against gcc's.

## Four builds (tools/bench/uu.sh ctk024-bench ctk024-micropython-1 --workloads micropython --rounds 5)

Medians of 5 rounds, ms, and the ratio to clang -O2 (`ctk024-micropython-1.{json,md,csv,state.txt}`):

| program | clang -O2 | gcc -O2 | clang→wasm32→ours | ctk-c |
|---|---:|---:|---:|---:|
| micropython (as tested: GC on, nlr by setjmp, -fgc-roots; 3 repetitions) | 1980 | 1835 (0.93) | – | 3927 (1.98) |
| micropython-nothrow (setjmp returns once, no automatic collection; 1 repetition) | 727 | 693 (0.95) | 935 (1.29) | 1031 (1.42) |

clang→wasm32 cannot run `micropython`: clang compiles setjmp to Wasm exception handling, which ctk-backend does not
decode ("malformed section id"). The native builds are 64-bit (heap 2 MiB for `micropython`), the wasm32 builds 32-bit
(heap 1 MiB); `micropython-nothrow` has a 256 MiB heap everywhere.

## What -fgc-roots costs (scripts/21-uu-gcroots-cost.sh ctk024-bench ctk024-gcroots-cost-2 7)

ctk-c's micropython-nothrow (it never collects, so both builds are correct), 7 rounds alternating, wall ms of one
process (`ctk024-gcroots-cost-2.{txt,state.txt}`); the outputs are identical:

| build | median | min | max |
|---|---:|---:|---:|
| -fgc-roots=gc_collect | 1102 | 1088 | 1110 |
| without | 967 | 955 | 976 |

The stores (live values and the clearing of unused words) cost **+14 %** on this workload. tools/bench measured the
same build at 1031 ms; the two measure differently (tools/bench times its child process; scripts/21 takes `date`
around the host process in a shell loop), so compare within one table, not across them.
