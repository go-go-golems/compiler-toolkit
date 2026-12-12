---
Title: Integration diary
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The integration of CTK-JS-018 on main (16787a1, PR #75, with CTK-044): the full integrate verdict, the timing (uu and bling, before c028429 and after 16787a1), the ticket's bookkeeping and the vault report."
LastUpdated: 2026-12-11T21:20:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Integration diary

The integration agent's diary for CTK-JS-018 (with CTK-044). Worktree `compiler-toolkit-wt/js-018i`, branch
`ctk-js-018/integration-report` from main. The before worktree is `compiler-toolkit-wt/js-018i-base` (detached at
c028429). Entries oldest first.

## Step 0 — the request

The user, 2026-12-11, as the coordinator's brief quotes it: "you can merge all the stuff that would otherwise be
retested anyway in the next merge". The coordinator built `ctk-js-018/integrate` and merged it as PR #75: main is
16787a1; the main before was c028429 (with #68, mid's HOT_CALL removed). Parts, in merge order: #71
`ctk-044/gate-throughput` (gate only: `--arch`, kept cores lent to a checkpoint, elastic growth, CPU pressure on the
gate's CPUs), #74 `ctk-js-018/track-1` (R1 map checks and constant-offset fields, R2 `maps.ts`, R2c hoisting, R3
map-dispatched calls, profile `made`/holders, map cells), #73 `ctk-js-018/track-2` (R4 `closure_is` and the write
barrier inline, R5 `retype.ts`). One conflict: `speculateWhole`'s pass order (R1, R2, then R5).

The brief's steps: (0) wait for CTK-044's redeploy of the gate (`hosts` prints "CPU wait N % on the gate's CPUs");
(1) `npm run gate -- integrate --base c028429 --parts …`, native only, x86-64 and AArch64, `--detach` then `wait`; known
failures torture 126, c-testsuite 1, micropython `extmod_vfs_posix_*` 18; real regressions fixed on
`ctk-js-018/integration-fixes`; (2) timing in the elastic format, before c028429 and after 16787a1, uu and bling: the
JS kernels and real programs (ours, ours-pgo, ours-wasm, ours-pgo-wasm against node), React's native compile; C
skipped; focus on sched, props, nbody, closures against the design's estimates, and acorn-parse's profiled regression
from CTK-JS-017 (2.4x on both hosts), splay and crypto profiled Wasm; no bisects; (3) tasks.md, changelog.md,
index.md, one docs PR, merged by me; (4) a comment on PR #75; (5) a vault report on CTK-JS-018 as a whole.

The coordinator later relayed Track 1's final report (its docs PR #76 merged): laptop instructions per unit, ours-pgo,
before → final: sched 1619 → 428, props 865 → 381, nbody 15120 → 8630 (node 150 / 84 / 1064); Track 1's uu timing
(r4055 → r4081) ours-pgo sched 0.27, nbody 0.56, props 0.89, geomean 0.902 (pgo), 0.909 (pgo-wasm). Open: props'
bench size overflows the int32 accumulator once and the rest of `run` goes generic; props keeps one check per
iteration (the virtual Point's addition_guard blocks R2c); unexplained rises on uu, collatz 1.31, fib 1.11, numstr
1.07, strsearch 1.08 (same instruction count); and the Actions `test` run on main after #75 to be reported.

## Step 1 — the gate deploy; the integrate request

`npm run gate -- hosts` at the start already printed the new format: "uu (x64): up, executor connected; may use 16 of
16 cores, … CPU wait 0 % on the gate's CPUs (host PSI 0 %)", and the same for bling. So CTK-044's code was deployed
before my first request; no wait.

The parts' heads as merged into main (the merge commits' second parents): `ctk-044/gate-throughput` 1d168b1f575b
(origin has ef6ff35 since, docs only: design §4.2 and the diary), `ctk-js-018/track-1` 85cf4a52bd9f,
`ctk-js-018/track-2` f7ffe63683a2.

    npm run -s gate -- plan integrate --base c028429 --parts 1d168b1f575b,85cf4a52bd9f,f7ffe63683a2

"plan integrate on tree 5d00551ea97a against c028429: as pr; …", "changed: apps/js, tools/gate; documents of apps/js,
tools/gate; outside the workspaces tools/uu/README.md", "request 1: integrate worktree: 81 demands, 81 items, about 481
core-minutes; expected about 25 min on idle hosts (configured times); recommended work within 30.0 min", "left out for
their engine (--engines interp,rv32emu): 57 suites". Required: test/apps/js (x64, arm64), test/tools/bench-js,
test/tools/gate, three type-checks, ladder/js, bench-js, stress/js-gc and bench-js-programs on both architectures,
check/ticket-references; the rest (other packages, the real-world C programs) recommended within the 30-minute budget.

The first submission (`… integrate … --detach`, started 19:31:20) printed nothing for minutes. The server's log on uu
(`~/ctk-uu/gated/server.log`) showed why: "00:32:14 SIGTERM: saving state and stopping", "00:32:25 deployment from
config 701d623eac9c096c: the server on uu, hosts uu, bling" (CTK-044's redeploy, a minute after my client connected),
and no integrate request after it. Its output, read after I killed it, ended "bling: copied 3926 files of tree
5d00551ea97a554c in 52.1 s", "uu: copied 3926 files … in 55.1 s", "Terminated": the uploads had finished and the
client was waiting on a server connection that the restart had dropped. Submitted again:

    npm run -s gate -- integrate --base c028429 --parts 1d168b1f575b,85cf4a52bd9f,f7ffe63683a2 --detach

"uu: tree a572bb685d05ae78 is there", "bling: copied 3931 files of tree a572bb685d05ae78 in 53.7 s", "submitted r4168:
integrate ctk-js-018/integration-report: 7188 items, expected about 35 min (measured times)", "csmith: not needed, the
change does not reach it (apps/c)". The tree is main ff1540c (16787a1 plus #76's ticket documents) with this diary's
uncommitted ticket files: apps/, packages/ and tools/ are 16787a1's. The gate that runs it is the redeployed one
(gate code 45541a11bc1f, CTK-044's).

The Actions run on main for #75 (`gh run list --branch main`): run 48906161253, `gb-firmware` success, `test` in
progress at 19:35; #76's run 48906370338 also in progress.

## Step 2 — the timing requests

c028429 already has CTK-043's elastic timing (`git merge-base --is-ancestor 7238e1e c028429`), and `git diff --stat
c028429 16787a1 -- tools/bench tools/bench-js .gate.d packages` is empty: before and after differ only in apps/js and
tools/gate, so both sides time with the same harness and the same build options. The before worktree:
`git worktree add --detach ../js-018i-base c028429`, `npm install`.

uu (`tools/bench-js/uu.sh`, builds `node,ours,ours-pgo,ours-wasm,ours-pgo-wasm`; results in
`sources/integration/timing/` and `sources/integration/compile-time/`):

| label | request | tree | options |
|---|---|---|---|
| js018i-before-k | r4132 | c028429 | `--rounds 5 --workloads kernels` (17 items) |
| js018i-after-k | r4150 | ff1540c+ | the same |
| js018i-before-p | r4248 | c028429 | `--rounds 3 --workloads programs` (11 items) |
| js018i-after-p | r4260 | ff1540c+ | the same |
| js018i-ct-before | r4272 | c028429 | `compile-time --rungs react --ics both --workloads programs` |
| js018i-ct-after | r4280 | ff1540c+ | the same |

bling has no timing slots in the gate, so its runs go through CTK-JS-017's detached script, copied as
`scripts/i-01-bling-bench-detached.sh` (worktree copied to `~/ctk-arm64/NAME`, build on cores 0-3, timed on CPU 7
under `~/ctk-arm64/.timing.lock` once the load is below 1.5), driven one after another by `scripts/i-04-bling-driver.sh`:
before-k, after-k, before-p, after-p, `--rounds 3`, the same five builds. Comparison: `scripts/i-02-integration-compare.py`
(CTK-JS-017's 12), compile-time counts `scripts/i-03-compile-time-counts.py` (CTK-JS-017's 14).

## Step 3 — uu kernels, before → after

"PASS timing timing/js018i-after-k (r4150) on tree a572bb685d05ae78 after 16:42: 17 items, 17 run"; r4132 (before) ran
first, its items spread over CPUs 15, 11 and the elastic 7. Each workload's builds and rounds are in one item on one
CPU, but before and after of a workload may be on different CPUs (before: collatz 15, fib 15, props 15, sched 7, nbody
11; after: collatz 11, fib 15, props 11, sched 15, nbody 15).

    python3 -I scripts/i-02-integration-compare.py node ours,ours-pgo,ours-wasm,ours-pgo-wasm \
      sources/integration/timing/js018i-before-k.json sources/integration/timing/js018i-after-k.json

→ `sources/integration/timing/uu-kernels.md`. Geometric means of after ÷ before over 16 kernels: **ours 0.997, ours-pgo
0.875, ours-wasm 1.022, ours-pgo-wasm 0.919**; node itself 1.017. Ratio to node: ours-pgo 1.20 → 1.03, ours-pgo-wasm
1.68 → 1.52.

| kernel | ours-pgo | ours-pgo-wasm | ours-pgo ÷ node |
|---|---:|---:|---:|
| sched | 4130 → 789 (0.19) | 4079 → 1302 (0.32) | 14.23 → 2.68 |
| nbody | 3123 → 1748 (0.56) | 2057 → 1879 (0.91) | 9.52 → 5.32 |
| props | 5032 → 3739 (0.74) | 6917 → 6309 (0.91) | 16.15 → 11.90 |
| closures | 127 → 125 (0.99) | 269 → 240 (0.89, noisy) | 1.81 → 1.70 |
| arrays | 878 → 803 (0.91) | 786 → 711 (0.90) | |
| strbuild | 424 → 395 (0.93) | 617 → 547 (0.89) | |
| collatz | 212 → 270 (1.27) | 259 → 259 (1.00) | 0.78 → 0.98 |
| fib | 182 → 196 (1.08) | 320 → 332 (1.04) | |
| strsearch | 469 → 514 (1.10) | 368 → 378 (1.03) | |
| numstr | 886 → 930 (1.05) | 1126 → 1216 (1.08) | |
| trycatch | 41.5 → 44.4 (1.07) | 91.5 → 97.8 (1.07) | |

props gains more here (0.74) than in Track 1's own run (0.89): Track 2's R5 is in this tree. Unprofiled builds: props
`ours` 0.91, fib `ours` 178 → 196 (1.10, CPU 15 both times), the rest within ±5 %.

Track 1's unexplained rises repeat in the elastic format: collatz ours-pgo 1.27 (Track 1: 1.31), fib 1.08 (1.11),
strsearch 1.10 (1.08), numstr 1.05 (1.07). Counted on the laptop (callgrind, `bench.ts build --workloads fib,collatz
--builds ours,ours-pgo --work $SCRATCH/wb-<worktree>` in both worktrees, then `valgrind --tool=callgrind
…/native/ctkc-wasi X.so program`; `sources/integration/timing/laptop-fib-collatz-ir.txt`):

| build | c028429 Ir | 16787a1 Ir |
|---|---:|---:|
| fib ours | 1,970,634,476 | 1,970,634,035 |
| fib ours-pgo | 1,970,625,694 | 1,970,627,836 |
| collatz ours-pgo | 1,306,297,684 | 1,297,301,145 |
| collatz ours | 2,581,471,249 | 2,581,470,711 |

fib executes the same instructions on both trees, collatz's profiled build 0.7 % fewer. The fib listings differ in
43,048 lines of 93,265, all of one kind: every image address moves by 8 to 40 bytes (`cmp eax, 164960` →
`164968`, `mov ebp, 144169` → `144209`) and the runtime's functions are renumbered by one (`call __ctkw_f195` →
`__ctkw_f196`): this ticket adds runtime functions and image words (map cells, FillMapCell). So the code that runs is
the same, at other addresses. The rises are placement and alignment on uu's Zen 2, not executed work; that is shown for
fib and collatz, assumed for strsearch and numstr.

## Step 4 — React's native compile and the programs' compile counts

"PASS … timing/js018i-ct-after (r4280) … after 8.9 min: 2 items"; ct-before r4272 from the base worktree. Both at load
10–17 on uu (CPU 11 and 15; other CPUs of the timing group at most 1.7 %). `python3 -I scripts/i-03-compile-time-counts.py
… js018i-ct-before.md … js018i-ct-after.md` → `sources/integration/compile-time/ct-compare.md`.

rung/react, inline caches on: optimized mid values 415,433 → 426,849 (1.03), machine values 392,884 → 396,844 (1.01),
`.so` 2,985,048 → 3,017,896 (1.01); compileMid 31,251 → 26,919 ms (0.86), allocate 17,352 → 16,958 ms (0.98); allocate's
slope over the 37 functions of at least 1000 values 1.54 → 1.58. Caches off: values and `.so` 1.00, compileMid 0.90. The
counts match Track 2's laptop numbers (426,647 mid values, 3,017,792 bytes; the 200-value difference is Track 1's part),
so code size grows by 1–3 %, from R4's always-inline write barrier, and compile time does not measurably move at this
load. The programs with caches on: values 1.00–1.03, `.so` 1.00–1.01; compileMid moves 0.85–1.30 and allocate
0.81–1.56 (react-ssr 16,723 → 26,160 ms, acorn-parse 13,097 → 16,462 ms) in single runs at load 10–17: their counts
barely move, so the times are the load's, to be confirmed by a quiet rerun if they matter.

## Step 5 — instruction counts on the integrated tree

The coordinator relayed Track 2's final report: on Track 2 alone, props 865 → 716 (R4+R5) and sched 1619 → 1536 (R4);
the integrated tree runs R5 after R2, which Track 2 expected to gain more on props; its uu timings did not follow its
counts (props 5038 → 6016 ms with the same instructions in the generic region), and a `perf stat` of props on uu would
settle placement if the integrated timing showed the same. It does not: integrated props ours-pgo is 5032 → 3739 ms
(0.74) on uu (step 3), so no perf stat was sent.

Counts on the integrated tree (laptop, callgrind; Track 2's `scripts/t2-01-counts.sh $SCRATCH/counts-integrated props
sched nbody closures`, ours-pgo, per unit: the difference over the difference of sizes;
`sources/integration/laptop-counts-integrated.txt`):

    props: N 1000000 / 3000000; ours-pgo Ir 222705258 / 666709164 -> 222.0 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
    sched: N 1000000 / 3000000; ours-pgo Ir 363846253 / 1089626869 -> 362.9 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
    nbody: N 20000 / 60000; ours-pgo Ir 168493268 / 512479424 -> 8599.7 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00
    closures: N 200000 / 600000; ours-pgo Ir 138710751 / 418952089 -> 700.6 per unit; calls per unit: IsClosureOf 0.00, WriteBarrier 0.00

| kernel, unit | before (874cfa6/c028429) | Track 2 alone | Track 1 alone | integrated | design estimate | node |
|---|---:|---:|---:|---:|---:|---:|
| sched, step | 1,619 | 1,536 | 428 | **362.9** | 450–650 | 150.3 |
| props, iteration | 865 | 716 | 381 | **222.0** | 450–600 | 84.1 |
| nbody, advance | 15,120 | 15,255 | 8,630 | **8,599.7** | 10,000–11,000 | 1,063.5 |
| closures, unit | 712.6 | 711.6 | — | **700.6** | 752.6 (unchanged) | 148.1 |

R5 after R2 is worth more than R5 alone, as Track 2 expected: props 381 (Track 1) → 222 (−159; R5 alone gave −98 and R4
−51), sched 428 → 363 (−65, R4's inline barrier). props is now 2.6 times node's count, sched 2.4, nbody 8.1.

## Step 6 — uu real programs, before → after

"PASS timing timing/js018i-after-p (r4260) on tree 21e38485847358ce after 33:29: 11 items" and r4248 (before, from
the base worktree); every program built on both trees. `i-02-integration-compare.py … js018i-before-p.json
js018i-after-p.json` → `sources/integration/timing/uu-programs.md`. After ÷ before, geometric mean over 10 programs:
**ours 0.979, ours-pgo 0.780, ours-wasm 0.994, ours-pgo-wasm 0.880**; node itself 1.019. Ratio to node, ours-pgo 6.29
→ 4.81.

| program | ours-pgo | ours-pgo-wasm | unprofiled ours / ours-wasm |
|---|---:|---:|---:|
| richards | 1162 → 365 (0.31) | 1283 → 670 (0.52) | 0.95 / 0.99 |
| deltablue | 2339 → 1172 (0.50) | 3469 → 2109 (0.61) | 1.01 / 1.00 |
| acorn-parse | 4683 → 3103 (0.66) | 11324 → 8501 (0.75) | 1.00 / 0.93 |
| semver-many | 12843 → 9393 (0.73) | 18298 → 10489 (0.57) | 0.96 / 1.13 (noisy) |
| crypto | 559 → 447 (0.80) | 2270 → 2157 (0.95) | 1.01 / 1.00 |
| splay | 1068 → 1032 (0.97) | 1838 → 1791 (0.97) | 0.95 / 0.94 |
| react-ssr | 0.98 | 1.01 | 0.96 / 0.92 |
| picomatch-many | 1.03 | 1.03 | 0.97 / 1.00 |
| cookie-many | 1.02 | 1.02 | 0.99 / 1.00 |
| **navier-stokes** | **378 → 518 (1.37)** | **790 → 1637 (2.07)** | 1.00 / 1.04 |

Both navier-stokes items ran on CPU 15. The same after-run against CTK-JS-017's after-p (r4003, tree 874cfa6, whose
compiler is c028429's): navier-stokes 380 → 518 (1.36) and 820 → 1637 (2.00), so the regression repeats against an
independent before.

acorn-parse's profiled regression from CTK-JS-017 (Track C, #66: 2142 → 5093 ms native, 4611 → 11453 ms Wasm on uu):
this ticket takes the profiled native build 4683 → 3103 ms (0.66) and the profiled Wasm 11324 → 8501 (0.75). Against
CTK-JS-017's numbers before Track C (80a7cd2, r4008: 2142 and 4611 ms), acorn-parse's profiled builds are still 1.45×
and 1.84× slower (across runs, so approximate). splay's profiled Wasm (CTK-JS-017: 1226 → 2171) is 1838 → 1791 (0.97):
unchanged. crypto's profiled Wasm (CTK-JS-017: 1395 → 2436) is 2270 → 2157 (0.95), native 0.80.

## Step 7 — bling kernels

bling's before-k (19:40–19:42, load 1.32 → 2.01) and after-k (waited for the load my verdict's arm64 jobs caused; timed
20:15–20:17, load 1.24 → 1.10), CPU 7 at 3.9 GHz, governor performance. → `sources/integration/timing/bling-kernels.md`.
After ÷ before over 16 kernels: **ours 1.000, ours-pgo 0.844, ours-wasm 1.004, ours-pgo-wasm 0.913**; node 0.999.
sched ours-pgo 1577 → 329 (0.21), pgo-wasm 0.37; nbody 0.57 and 0.81; props 0.73 and 0.92; arrays 0.91/0.84; strbuild
0.90/0.94; closures 0.97/0.99. The uu rises do not appear on bling: fib 1.00, collatz ours-pgo 0.95, strsearch 1.01;
numstr ours-pgo 1.03 and pgo-wasm 1.04 is the only one left. That fits placement on uu's Zen 2 rather than code that
does more.

## Step 8 — navier-stokes: the profiled builds allocate again

What is known, without a bisection:

1. **Executed work grows 22 %.** Laptop, `bench.ts build --workloads navier-stokes --builds ours-pgo --work
   $SCRATCH/ns-<worktree>` in both worktrees (the `.so` files are 1,076,480 and 1,101,296 bytes, the same as uu's
   builds), then `valgrind --tool=callgrind …/native/ctkc-wasi X.pgo.so program`: **6,651,487,733 → 8,109,836,874**
   instructions (`sources/integration/timing/laptop-navier-stokes-ir.txt`).
2. **Where.** Function names from Track 2's `t2-02-build-native.ts` (copied into each worktree's apps/js for the run, then
   removed; same `.so` sizes), callgrind by function:

   | function | c028429 | 16787a1 |
   |---|---:|---:|
   | `lin_solve#direct` | 4,195,679,631 | 4,038,577,094 |
   | `project#direct` | 587,914,040 | **1,437,598,968** |
   | `advect#direct` | 643,704,244 | 640,720,564 |
   | `addFields#direct` | 215,439,151 | **425,919,383** |
   | libc `memset` | (not in the top) | **317,395,510** (452 calls, from the runtime) |

   `project` and `addFields` are loops over plain arrays of doubles: `x[i] += dt*s[i]`,
   `u[++currentPos] -= wScale * (p[++nextPos] - p[++prevPos])`.
3. **Allocation.** The Wasm builds report the module's collection count (`detail.gc` in the JSON;
   `sources/integration/timing/gc-counts.md`): navier-stokes ours-pgo-wasm **1 → 74 collections**, and **nbody
   ours-pgo-wasm 0 → 858**. Every other workload's count is unchanged. The new `memset` calls in the native build fit
   the same picture (the collector clearing space). So the profiled code of these two allocates per element or per
   field store where c028429's did not (CTK-JS-015's in-place boxes had made nbody allocation-free, and CTK-JS-017's
   V8 comparison counted 0 bytes per `advance`). nbody still gains (0.56 native, 0.91 Wasm) because R1–R5 remove more
   than the allocation costs; navier-stokes, with no named-property work to remove, only loses.

Which item does it (R1's `store_field`/element paths, R2's forwarding of loaded doubles, or R5's retyping) is not
established; the design's `store_field` makes "a new box when the field holds a Smi and v is another number", which
is one candidate for nbody. A follow-up: count the allocations per `advance` with CTK-JS-017's `v8c-09-alloc-count.ts`
on both trees and find the allocating op in `project`'s tjs.

## Step 9 — GitHub Actions on main after #75

`gh run view 48906161253` (the push of #75's merge, 16787a1): "completed success", jobs `gb-firmware` success and
`test` success. So Track 1's `test` run on 85cf4a5, which was not seen before the merge (Track 1 diary step 13), is
covered by main's run on the merged tree.

## Step 10 — bling real programs

The driver ended "21:03:06 all done": before-p "== done 20:40:12 exit 0" (timed at load 1.49 → 1.09), after-p "== done
21:02:05 exit 0" (0.95 → 1.15), CPU 7 at 3.9 GHz. → `sources/integration/timing/bling-programs.md`. After ÷ before,
geometric mean over 10 programs: **ours 1.005, ours-pgo 0.727, ours-wasm 0.995, ours-pgo-wasm 0.886**; node 1.002.

| program | ours-pgo | ours-pgo-wasm |
|---|---:|---:|
| richards | 525 → 129 (0.25) | 0.52 |
| deltablue | 1133 → 470 (0.41) | 0.59 |
| acorn-parse | 2091 → 1384 (0.66) | 5915 → 4439 (0.75) |
| semver-many | 0.66 | 0.61 |
| crypto | 0.79 | 1.00 |
| splay | 0.98 | 1.02 |
| **navier-stokes** | **190 → 223 (1.18)** | **434 → 852 (1.97)** |

The same picture as uu: richards and deltablue gain most, acorn-parse 0.66/0.75 on both hosts, navier-stokes's
profiled builds regress on both (the Wasm build by 2× on both: the allocation is in what both backends are given).
Against CTK-JS-017's bling numbers before Track C (80a7cd2: acorn-parse ours-pgo 903 ms, ours-pgo-wasm 2408 ms;
CTK-JS-017 diary step 16), acorn-parse is still 1.53× and 1.84× slower (different runs).

## Step 11 — the verdict: r4168, every required item passes; the header FAIL is the budget's deferrals

`npm run gate -- wait r4168` (`sources/integration/r4168-verdict.txt`):

    FAIL  integrate ctk-js-018/integration-report (r4168) on tree a572bb685d05ae78 after 88:48: 7188 items, 2168 run, 0 shared, 30 already proven, 4990 deferred (budget)
    ledger: 940 required items: 940 passed, 0 known failures (suites that allow them); 6248 recommended or diagnostic

Required, all pass on x86-64 and AArch64: test/apps/js (checks-on 551 with 14 skipped, checks-off 680, on both),
test/tools/bench-js 6, test/tools/gate 279, the three type-checks, ladder/js (interp, mid, wasm, native 7 each, both),
bench-js (17 per build, both), stress/js-gc (126, both), bench-js-programs (11 per build, both),
check/ticket-references. Recommended that ran and passed: test/apps/c (223), test/apps/wasm on arm64 (290), spec/native,
spec/native-checked and spec/rt-native on arm64 (v1 18,830, v2 52,811, eh 205), bench (13 per build, both),
realworld/xz.

No item failed. The 56 `FAIL` lines below the header are all "0 of N items; N deferred [recommended]": the recommended
work beyond the event's 30-minute budget (the other packages' tests and type-checks, spec/native-checked and
spec/rt-native on x64, the C corpora, libc-test, the real-world C programs plain and with the runtime, gb), which the
plan listed as "the others, as far as the budget goes". The budget ran out because the timing requests held uu's
timing groups and memory while the verdict ran (step 2), and test/apps/js on x86-64 took two attempts at
`guarded-wrong.test.ts` under TK_CHECKS (the first stopped at the allowance after 1,377 s; on bling the same file
passed in 1,042 s, 17 tests). This change reaches only apps/js and tools/gate, so by AGENTS.md's rule the real-world C
suites are not needed for it; none of the deferred suites is reached by the change. The known failures (torture 126,
c-testsuite 1, micropython 18) did not come up because those suites were deferred. No fix PR.

## Step 12 — the PR #75 comment, the vault report, the docs PR

- PR #75 comment (verdict, counts, kernels on both hosts, programs on both hosts, React's compile):
  https://github.com/go-go-golems/compiler-toolkit/pull/75#issuecomment-7642092624 (copy:
  `sources/integration/pr75-comment.md`).
- Vault: `Projects/2026/12/11/PROJECT REPORT - CTK-JS-018 Integrated - Property Access as TurboFan Does It, Merged,
  Verified and Measured - A Technical Deep Dive.md`, linking the V8 comparison, CTK-JS-017's integrated report and the
  two track reports. go-go-parc: `git pull --rebase`, only that file staged, commit db898a4. Not pushed:
  `git log origin/main..HEAD` listed another agent's commit too (7847212, "CTK-045 report: interpreter specialization in
  mid", committed seconds before mine), so the push is left to that agent or the coordinator.
- tasks.md, changelog.md and index.md updated; this branch changes only `ttmp/` against main. The docs PR is opened
  and merged without waiting for CI, as the brief allows.

Left behind: the worktree `compiler-toolkit-wt/js-018i-base` (c028429), bling's copies `~/ctk-arm64/js018i-a` and
`js018i-b`, laptop builds in the scratchpad (`wb-*`, `ns-*`, `nsn-*`, `counts-integrated`).
