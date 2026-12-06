---
Title: 'Diary: gaps'
Ticket: CTK-014
Status: active
Topics:
    - compilers
    - performance
    - llvm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T15:57:04.983861131-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: gaps

The diary of the CTK-014 analysis agent (role: gaps). Worktree `compiler-toolkit-wt/gaps`, branch `ctk-014/gaps`
(made from `ctk-011/realworld` at a3094b4; ticket commit 5151f91). Steps are in chronological order.

## Step 1: The assignment, the ticket, and what the dashboard already says

The coordinator handed me CTK-014: go over all our compiler work and benchmarks, find where we lose time against
upstream LLVM, and rank the optimizations that would close the gap. I read the ticket (index.md, tasks.md), the
repo's AGENTS.md, CTK-011's uu scripts (17-uu.sh, 19-uu-timed.sh, 16-uu-setup.sh, 30-uu-simd-runs.sh,
31-combine-runs.ts) and the dashboard artifact's data files (read-only; I do not publish to it).

### Prompt Context
**User prompt (verbatim):** "then a new ticket to inspect our gaps with upstream llvm and whch optimizations would
help or could be improved" and "so, one docmgr ticket for making a general purpose tool, new repo, implementation,
push. then, a new ticket for going over all our work and benchmarks, and figuring out what to improve"
**Assistant interpretation:** Measure three gaps apart (ctk-c vs clang on the same Wasm backend; our Wasm backend vs
clang native; our RV32 vs clang rv32 on the cycle model), find what each LLVM -O2 pass is worth on our workloads
(knockouts), look at what the valuable passes did in the hot functions (trace-repl), compare with what ctk-c and our
backends do, and rank the improvements with evidence, gain, cost and risk.
**Inferred user intent:** A prioritized, evidence-backed roadmap for the compilers' performance work, plus data for
the benchmark dashboard.
**Commit (code):** N/A

### What I did
- Read the ticket and the coordinator's brief; created this diary (`docmgr doc add --ticket CTK-014 --doc-type log
  --title "Diary: gaps"`).
- Read the dashboard (artifact 17c01e0e…): it is a store-based dashboard with eight datasets, each a fixed CSV. The
  ones that matter here: `x64_simd` (laptop i7-1165G7, ms: native, ours, ours_simd, ctkc), `a64_bench` (GB10,
  ms), `p4_c` (board cycles: native gcc -O2, clang's Wasm on our RV32, ctk-c's Wasm on our RV32), `c3_passes`
  (cycle model, ctk-c over clang after each C3 optimization).

### What worked
- `db_list` on `datasets` and `read_asset` on the CSVs read the dashboard's data.

### What didn't work
- `read_artifact` does not serve a type-based artifact's content ("This artifact is made from a type, so this tool
  shows none of its content"); the store had to be read instead.

### What I learned
- The dashboard's x86-64 numbers are from the laptop (before timing moved to uu); the kernel-suite ratios I need
  must be re-measured on uu. Laptop, ms, ctk-c vs clang's Wasm on our backend: matmul 1488.0 vs 923.6, jacobi2d
  1565.0 vs 1056.9, fannkuch 540.7 vs 424.8, fib 698.7 vs 591.8; ctk-c is level or ahead on sha256, chacha20,
  crc32, mandelbrot, binary_trees.
- On the P4 board (Mcycles), clang's Wasm through our RV32 against native gcc -O2: binary_trees 705.9 vs 365.4,
  fannkuch 489.6 vs 392.3, quicksort 450.4 vs 360.0, chacha20 441.8 vs 357.3; ctk-c is worse than clang on
  fannkuch (674.9) and quicksort (482.7).

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Dashboard dataset ids: a64_bench, c3_passes, conformance, findings, p4_c, p4_wasm, x64_simd, x64_wasm.

## Step 2: Instruments — valgrind on uu, a knockout compiler, and a check that it reproduces clang -O2

Before any number, I needed a deterministic instruction counter and a way to run LLVM's -O2 pipeline with passes
removed. uu has no `perf`, and `kernel.perf_event_paranoid` is 4 on uu and on the laptop (no unprivileged hardware
counters), so I built valgrind 3.22.0 from its release tarball into `~/ctk-uu/opt` and count with callgrind. The
knockout compiler is a clang wrapper; with the unedited pipeline it reproduces clang -O2's objects byte for byte on
wasm32.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Method items 2 and 3: hot functions and knockouts need counters and an editable pipeline.
**Inferred user intent:** Numbers that do not depend on uu's load, so that many knockouts can run in parallel.
**Commit (code):** a32532a — "CTK-014: knockout harness (ko-cc wrapper, O2 pipeline editor, kernel driver, counting
driver), valgrind on uu; diary Step 1"

### What I did
- `ssh uu 'which perf …; cat /proc/sys/kernel/perf_event_paranoid'` → `bash: line 1: perf: command not found`, `4`.
  No valgrind or qemu on uu either. The laptop has perf and valgrind 3.22.0, but paranoid is 4 there too, and the
  laptop is for builds and tests only.
- `scripts/01-uu-valgrind.sh`: valgrind 3.22.0 from sourceware, sha256 c811db5a… checked against Ubuntu noble's
  source package (`valgrind_3.22.0-0ubuntu3.dsc`, an independent record of the same tarball), built in user space
  into `~/ctk-uu/opt/valgrind-3.22.0`, linked from `~/ctk-uu/bin`. Output: `valgrind-3.22.0`.
- `scripts/12-o2-pipeline.txt`: `opt-18 -passes='default<O2>' -print-pipeline-passes` on uu (LLVM 18.1.8).
- `scripts/11-ko-pipeline.py`: parses that text into a tree (it round-trips exactly), removes every occurrence of
  the named passes and every adaptor left empty; 42 knockouts (single passes and families such as `cse-all` =
  early-cse + gvn, `jt-cvp`, `unroll-all`, `loop-all`, `vectorize`).
- `scripts/10-ko-cc.py`: stands in for clang. Per C source: `clang ARGS -c -emit-llvm -Xclang -disable-llvm-passes`,
  `opt-18 -passes=PIPELINE`, `clang -c -Xclang -disable-llvm-passes post.bc` (the back end with the same options),
  then links like clang. `KO_SKIP_SRC` leaves some sources to plain clang (ctk-c's libc in the reference build).
- `scripts/13-ko-kernels.py` + `14-wasm-so.ts` + `15-count-driver.c`: every kernel per knockout, wasm32 through
  apps/wasm's x86-64 backend ("ours") and native, each counted once under callgrind at n/10.

### What worked
- `base` (the unedited pipeline through 10-ko-cc.py) against plain `clang-18 -O2`: `llvm-objdump -d` identical for
  fib, sieve, xorshift64, quicksort on wasm32, and for fib, sieve, xorshift64 natively.
- First counts (Ir in one bench_run call, n/10): fib ours 751.0M, native 806.1M, ctk-c 677.2M; sieve 440.3M, 325.7M,
  455.4M; xorshift64 330.0M, 310.0M, 360.0M; quicksort 155.0M, 155.1M, 149.0M. Checksums all equal clang's.

### What didn't work
- First counting run: every "ours" count was 0. Our compiled `.so` declares the module's functions as NOTYPE labels
  of size 0 (`readelf -s`: `__ctkw_f0 … NOTYPE LOCAL`), and `bench_run` is `FUNC` of size 0, so
  `--toggle-collect=bench_run` never matched an instruction. Fix: 15-count-driver.c calls bench_run inside its own
  `ctk014_region` (noinline, no tail call) and callgrind toggles on that.
- `10-ko-cc.py` on the native build: `clang-18: error: -Wl,-z,defs: 'linker' input unused
  [-Werror,-Wunused-command-line-argument]` (the bench builds with -Werror and links in the same command). Fix:
  `-Wno-unused-command-line-argument` on the front-end and back-end steps.
- quicksort native is not identical: `base` unrolls the checksum loop in bench_run by 4 where clang -O2 unrolls by 2
  (`llvm-objdump` diff: strides 0x400c against 0x2006); 155.05M against 163.22M Ir, all of it in that loop. So opt's
  default<O2> is not exactly clang's on x86-64 for this loop; wasm32 is identical. Knockouts are compared with
  `base`, never with plain clang, so they are consistent with each other.

### What I learned
- Our backend gives no profiler a function symbol. For per-function profiles of our code I wrote
  `scripts/21-prof-so.py`: it renames `__ctkw_fN` in the `.s` that compileToSo leaves beside the `.so` to the C name
  from the module's name section, adds `.type`/`.size`, and relinks (same instructions, symbols only).

### What was tricky to build
- Keeping the wrapper transparent: preprocessor and dependency options must reach the front end only, linker options
  must not break -Werror builds, and `-S`/`-E`/`-emit-llvm` invocations must pass straight to clang.

### What warrants a second pair of eyes
- The quicksort-native difference between opt's default<O2> and clang -O2 (an unroll factor). It does not affect the
  wasm32 numbers, which are the ones gap 1 is about.

### What should be done in the future
- The backend could emit `.type`/`.size` for every function: free for performance, and every profiler would work.

### Code review instructions
- `scripts/11-ko-pipeline.py count` and `write DIR`; `scripts/10-ko-cc.py` with `KO_PIPELINE_FILE=DIR/base.txt`
  against plain clang, compared with `llvm-objdump -d`.

### Technical details
- uu: Ryzen 9 3950X, Ubuntu 22.04, clang/opt 18.1.8 (`/usr/bin/opt-18`, `llc-18`, `wasm-ld-18`).
- Counting size: n/10 of the timing n (`max(1, round(n/10))`); one call; Ir inside `ctk014_region`.

## Step 3: The kernel knockout matrix — what each -O2 pass is worth on our Wasm backend, and what ctk-c's goto scheme costs

The full matrix ran on uu: 13 kernels × 42 knockouts + base + plain clang, each built for wasm32 (then our x86-64
backend) and natively, each counted once under callgrind; plus ctk-c and ctk-c with every function in its
basic-block (goto) scheme. 1,170 counted runs, every checksum equal to clang's. The passes that matter on our backend
are few and loop-shaped: inlining, loop rotation, partial/runtime unrolling, tail-call elimination, indvars, jump
threading. ctk-c's goto scheme by itself costs 1.9× in instructions on code that has no goto.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Method item 3 (knockouts), first on the kernel suite, deterministic counts first.
**Inferred user intent:** Know which LLVM optimizations our compilers would gain most from.
**Commit (code):** N/A (scripts committed in a32532a; data in `various/ko-kernels-*`, committed with Step 4)

### What I did
- `17-uu.sh … gaps … 13-ko-kernels.py build ~/ctk-uu/ko-k && … count … && … report …` (JOBS=8, in the background
  on uu: 585 builds, 1,157 callgrind runs).
- Added `ctkc-gotoall` (14-wasm-so.ts `ctkc … --goto-all`, ctk-c's `gotoAll` option) and rebuilt `ctkc` with the
  merged ctk-c (apps/wasm did not change in the merge of ctk-011/realworld: `git diff --stat a3094b4 8e11816 --
  apps/wasm` is empty).
- Fetched `various/ko-kernels-counts.md` (the tables), `ko-kernels-counts.json` (every count and checksum),
  `ko-kernels.json` (ratios).
- Looked at jacobi2d's inner loop in both modules (`ctk-c -nostdlib … --wat`; `llvm-objdump -d` of clang's wasm32
  object).

### What worked
- Instructions relative to the full pipeline, wasm32 through our backend (geomean over 13 kernels; worst kernels):
  inline 1.167 (chacha20 2.36, sha256 2.05, nbody 1.32), loop-rotate 1.139 (jacobi2d 1.80, sieve 1.34, matmul 1.32),
  unroll-all 1.107 (fannkuch 1.36, mandelbrot 1.34, matmul 1.30, sieve 1.28), tailcallelim 1.042 (fib 1.49,
  binary_trees 1.15), instcombine 1.032 (jacobi2d 1.50), indvars 1.030 (matmul 1.33, sha256 1.18, crc32 1.13),
  jump-threading 1.021 (mandelbrot 1.29), loop-idiom (fannkuch 1.16); the family loop-all 1.217. Single passes with
  overlapping work show nothing alone: gvn 0.999, early-cse 1.000, cse-all 1.007, sroa 0.996 (mem2reg remains).
- Natively the vectorizers lead (vectorize 1.116: matmul 2.00, jacobi2d 1.66, sieve 1.17, nbody 1.17), then the same
  inline/unroll/tailcallelim; reassociate knocked out *lowers* native counts (0.953: chacha20 0.552).
- ctk-c: 1.129× clang's instructions on the kernels (matmul 1.63, jacobi2d 1.80, fannkuch 1.36, crc32 1.36; ahead on
  nbody 0.80, fib 0.90). ctk-c with `gotoAll`: 2.131× (sha256 3.85, chacha20 3.72, matmul 3.68, sieve 2.50,
  fannkuch 2.44, jacobi2d 2.40): the basic-block scheme alone multiplies the instructions by 1.89 (2.131/1.129) on
  code without goto, because every loop becomes a backward jump through the dispatch br_table and ctk-c's loop passes
  (LICM, SR) see no loop.

### What didn't work
- N/A

### What I learned
- jacobi2d, ctk-c against clang (wasm, inner loop of the stencil): ctk-c recomputes `i << 12` (invariant) and
  `j << 3` each iteration, keeps `j` for the exit test (`j + 1 < 511`), and loads five values; clang's loop has one
  base add, compares a byte offset with `!=` (indvars' LFTR), and carries one of the five loads from the previous
  iteration. ctk-c's sr.ts declines loops whose condition reads the index ("apps/wasm's check passes bound such an
  index", true only for the checked build), so the default (guard-region) build pays for the checked build's sake.
- The merged ctk-c is 11% worse than before the merge on fannkuch (1.225 → 1.361) and 3% on jacobi2d (1.749 →
  1.799); the merge brought the fix for "constants folded into a load's offset when the address wraps" (sqlite-lua
  Step 5), a likely cause. To be confirmed.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Instruction counts are not time: memory-bound kernels (sieve, matmul, jacobi2d) move less in time than in Ir. The
  knockouts that matter get timed on the reserved core later.

### What should be done in the future
- See the ranked list in the design doc.

### Code review instructions
- `various/ko-kernels-counts.md`; rerun with `13-ko-kernels.py build|count|report WORK [--variants …] [--only …]`.

### Technical details
- Counting at n/10, one call, Ir inside `ctk014_region`; ratios are knockout / base for the same engine.

## Step 4: Real-world builds, the coordinator's code-size question, and trace-repl's capture

The coordinator integrated the QuickJS and sqlite-lua branches into ctk-011/realworld (8e11816) while I worked, and
I merged it into my branch (ad83a51) to measure the current ctk-c. The real-world builds (CoreMark, Lua, SQLite,
QuickJS, zlib in four builds each) and their profiles run on uu through a new script, 20-rw.sh. trace-repl now has a
`capture` command, which replaces the old capture scripts for this ticket.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, relayed mid-task: "A data point for CTK-014, the gaps
ticket: ctk-c's SQLite produces a single RV32 function, f962 (probably sqlite3VdbeExec), of more than 1.1 MB of
code. […] the size itself is a code-size gap worth measuring against clang (riscv32 -O2, and wasm32 → our backend).
It's probably the goto/state-machine compilation of big dispatch functions again, the same suspect as QuickJS's
1.74×. […] You may merge ctk-011/realworld into your branch once I tell you they've passed."
**Assistant interpretation:** Add a per-function code-size comparison of the big dispatch functions (ctk-c vs clang,
wasm32 → our backends, and clang's native riscv32/x86-64). Merging waits for the gates' result.
**Inferred user intent:** Know whether the code-size blow-up is ctk-c's scheme, and how big the gap is.
**Commit (code):** ad83a51 — "Merge branch 'ctk-011/realworld' into ctk-014/gaps"

### What I did
- Merged ctk-011/realworld (8e11816) into ctk-014/gaps (ad83a51) **before** the coordinator's message that the gates
  are still running; my brief said to pull it "when it lands", and I took the merge commit as landed. Nothing is
  pushed. If the gates fail, I rebase onto the fixed branch.
- `scripts/20-rw.sh` (build / check / prof / time): the harness's ctk-c and reference builds of
  coremark-2k-performance (ITERATIONS from CM_ITER, default 20000, through a copy of the manifests), lua-nothrow,
  speedtest1, qjs and zlib's roundtrip; `.so` and profiling `.prof.so` (21-prof-so.py) of each; gcc and clang-18
  native builds of the same sources; small (callgrind) and large (timed) command lines.
- `scripts/24-code-size.ts`: per-function wasm body bytes and RV32 instruction counts, repeating compileRv32Image's
  pipeline up to emission so that a function too large to assemble is still measured.
- `scripts/25-captures.sh`: `trace-repl capture SRC -f FUNC -t wasm32 --print changed` of luaV_execute,
  sqlite3VdbeExec, JS_CallInternal, CoreMark's and zlib's hot functions, with the reference build's headers and
  defines. trace-repl built from go-go-golems/trace-repl at 4fea228 (`go build ./cmd/trace-repl`), copied to
  `~/ctk-uu/bin/trace-repl`.

### What worked
- A first capture on the laptop (jacobi2d, wasm32 and x86_64) and `trace-repl passes --by-pass` give per-pass
  instruction/block/call deltas for bench_run.

### What didn't work
- `trace-repl capture … -o cap-j` (a relative path): `error: unable to open output file
  'cap-j/work/wasm32-o2/input-0.ll': 'No such file or directory'`. An absolute `-o` works.
- The first background start of 20-rw.sh died silently after the Lua `.so` files (empty log, no process). I
  restarted it with `setsid nohup … < /dev/null`; it has run since.
- `14-wasm-so.ts native` first failed with `/usr/bin/ld: cannot find -lctkwasm`: compileNative does not build the
  runtime; buildWasiHost does, so it now runs first.
- 25-captures.sh's Lua capture: `#define LUA_USER_H nothrow.h … 1 error generated`: `--cflags` is split like a
  shell, so `\"nothrow.h\"` lost its quotes. luaV_execute does not need nothrow.h (it changes ldo.c only); dropped.

### What I learned
- **trace-repl gap (for the user):** `trace-repl passes` (and `compare`) do not attribute loop passes' prints to
  their function. LLVM prints only the loop for LICM, LoopRotate, IndVarSimplify, LoopIdiomRecognize, LoopDeletion
  and LoopFullUnroll (`IR Dump After LoopRotatePass on for.cond`), and those rows are missing from
  `passes --by-pass --all` for bench_run, although the capture's index has them (`LICMPass on for.cond1`,
  `LoopRotatePass on for.cond1`, …). On jacobi2d, loop-rotate is worth 1.80× in our backend's instructions, and
  the tool shows nothing for it. Wanted: loop-scoped prints attributed to the enclosing function (the loop header's
  block names are in the function), or a capture mode with `-print-module-scope` for small inputs.

### What was tricky to build
- 20-rw.sh's knockout mode: the harness's reference build takes clang from `$CLANG`, so `CLANG=10-ko-cc.py` puts
  the reference through a knockout pipeline; `KO_SKIP_SRC=apps/c/libc` keeps ctk-c's C library at -O2, as glibc is
  at -O2 in the native builds.

### What warrants a second pair of eyes
- The merge before the gates' result (above).

### What should be done in the future
- N/A

### Code review instructions
- `scripts/20-rw.sh`, `21-prof-so.py`, `24-code-size.ts`, `25-captures.sh`.

### Technical details
- Workload sizes: small (callgrind) fib 30, spectral 200, tables 100000, strings 50000, speedtest1 --size 10,
  QuickJS examples.qjs.js; large (timed) fib 35, spectral 600, tables 400000, strings 200000, speedtest1 --size 50,
  QuickJS all four bundles, as CTK-011's 55-native-perf.sh and 62-quickjs-timing.sh.

## Step 5: One goto, and a struct copy — a microbenchmark that splits the interpreter gap

To test the coordinator's suspect (the goto scheme) apart from everything else, I wrote a small register-bytecode
interpreter in the shape of Lua's and QuickJS's loops, in two variants that differ only by one never-taken forward
goto. The goto costs ctk-c 8.6%; ctk-c is 3.4× clang's instructions *without* it. The reason is a struct copy:
`ins i = *pc++` becomes a `memory.copy` into the frame, which our backend lowers to a runtime call, once per bytecode.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Method items 4 and 5: what the valuable LLVM passes do where ctk-c loses.
**Inferred user intent:** Find the causes, not only the sizes, of ctk-c's gap.
**Commit (code):** N/A (committed with the next data commit)

### What I did
- `scripts/26-vm.inc` (the interpreter: 12 opcodes, a dense switch in `for (;;)`, registers in `uint32_t r[8]`,
  `ins i = *pc++` with `ins` a 4-byte struct), `26-vm-nogoto.c`, `26-vm-goto.c` (`default: goto bad;`), and
  `26-goto-micro.sh` (clang wasm32 and ctk-c, both through our x86-64 backend, and clang native; callgrind, N=10).
- `17-uu.sh … gaps-m bash … 26-goto-micro.sh ~/ctk-uu/goto-micro 10`.

### What worked
- Ir in one bench_run(10), all checksums 3094672421:
  | build | no goto | one goto |
  |---|---:|---:|
  | clang native | 127,006,650 | 127,006,650 |
  | clang wasm32 → ours | 138,007,148 | 138,007,148 |
  | ctk-c → ours | 466,024,308 | 506,026,398 |

### What didn't work
- N/A

### What I learned
- ctk-c (`--wat`): `ins i = *pc++` is `memory.copy` of 4 bytes into the frame (frame + 32), then each field is an
  `i32.load8_u` from the frame. apps/wasm's x86-64 selector lowers `memory.copy` to a runtime call
  (`select.ts:400`: `rtcall(b, 'ctkw_memory_copy', …)`). clang's SROA turns the copy into four `i32.load8_u` from
  `pc` with no copy and no frame traffic. So ctk-c has no scalar replacement of aggregates, and a small constant-size
  copy costs a call.
- In this shape the goto scheme costs 8.6%; the 1.9× of `gotoAll` on the kernels (Step 3) comes from loops (inner
  loops become dispatch loops), which this interpreter does not have inside its switch.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The microbenchmark is my own code, built to look like the real interpreters; the profiles of Lua, SQLite and
  QuickJS (20-rw.sh prof) are the evidence that counts.

### What should be done in the future
- Check how often real workloads hit `ctkw_memory_copy` (it shows in the ctk-c profiles as a runtime function).

### Code review instructions
- `scripts/26-vm.inc`; `ctk-c -nostdlib 26-vm-nogoto.c --wat` (function `$run`).

### Technical details
- N/A

## Step 6: Where ctk-c's real-world programs lose — profiles, the basic-block functions, and a copy-inlining prototype

Callgrind profiles of eight workloads in four builds (gcc, clang, the reference = clang wasm32 on our backend, ctk-c
on our backend), compared function by function. ctk-c executes 1.28–2.10× the reference's instructions. Most of the
excess sits in four places: functions in ctk-c's basic-block scheme (luaV_execute, luaD_precall, inflate,
inflate_fast, sqlite3VdbeExec, JS_CallInternal), `memory.copy` runtime calls, functions clang inlines and ctk-c does
not, and loop code. A prototype that inlines small constant-size copies passes ctk-c's test suite.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): "ctk-011/realworld at 8e11816 (SQLite/Lua + QuickJS
merged) passed the full gates on uu […] You can merge it into ctk-014/gaps now." and "clang-18 `--target=riscv32
-march=rv32imafc -O2` makes sqlite3VdbeExec 38,998 bytes; all of sqlite3.c's .text is 835,930 bytes. Ours (ctk-c →
wasm32 → our RV32 backend) is a single function of more than 1.1 MB, and the whole SQLite image is 3,931,200 bytes.
That's about 30× on the function. Please decompose it as part of CTK-014: ctk-c's Wasm size of the function against
clang's wasm32 for it, then each through our RV32 backend."
**Assistant interpretation:** Method items 2, 5 and 6; the size decomposition runs as 27-code-size.sh.
**Inferred user intent:** Find what to fix first in ctk-c, with evidence from the real programs.
**Commit (code):** see Step 7 (one commit for the scripts, the data and the prototype)

### What I did
- The merge: ad83a51 already merged 8e11816, the commit the gates passed on; nothing to redo.
- `20-rw.sh check` (outputs equal gcc's) and `prof` (callgrind of the small commands) on `~/ctk-uu/rw-base`;
  `22-prof-compare.py` → `various/rw-prof-compare.{md,json}`.
- `28-cfg-funcs.ts`: the functions ctk-c puts in its basic-block scheme (sema's `needsCfg`), per source file.
- The prototype: `CodegenOptions.inlineCopy` / `CompileOptions.inlineCopy` (env `CTK_C_INLINE_COPY` for
  experiments; default 0 = off): a copy of constant size ≤ N bytes (struct and union assignment, struct arguments
  and results, `memcpy`/`memmove` with a constant size) becomes loads of 8/4/2/1 bytes into locals, then the stores
  (overlap-safe), alignment hints from the type. apps/c/src/codegen.ts `copy()`/`inlineCopy()`, index.ts.
- `trace-repl passes --by-pass` on the captures (29-pass-summary.py) → `various/pass-summary.{md,json}`.

### What worked
- ctk-c / reference, whole-run instructions: CoreMark 1.42, lua-fib 1.90, lua-spectral 2.10, lua-tables 1.46,
  lua-strings 1.28, speedtest1 1.33, QuickJS (examples bundle) 1.51, zlib 1.55.
- The hottest functions, ctk-c / reference: luaV_execute 1.63–1.89 (57–76% of the excess on fib/spectral),
  luaD_precall 1.36, sqlite3VdbeExec 1.24, JS_CallInternal 1.31, zlib's inflate 2.15 and inflate_fast 2.64,
  longest_match 1.37, crc32_z 1.59, compress_block 1.50, core_state_transition 1.32, jsonTranslateTextToBlob 1.87,
  sqlite3_str_vappendf 1.69.
- In the basic-block scheme (28-cfg-funcs.ts): lvm.c luaV_execute; ldo.c luaD_rawrunprotected, luaD_pretailcall,
  luaD_precall; lgc.c correctgraylist; lstrlib.c match, str_format; zlib inflate, inflate_fast; none in deflate.c,
  trees.c or CoreMark.
- `memory.copy`: on lua-fib, ctkw_memory_copy 97.0M + glibc memcpy 70.0M + a PLT stub 10.8M = 178M Ir, 11.7% of
  ctk-c's run and 25% of its excess over the reference; lua-tables ctkw_memory_copy 107M (reference 14M); zlib 417M
  (reference 42M).
- Inlining: the reference inlines CoreMark's crcu8, core_list_find, core_list_reverse, matrix_* (they have no
  reference rows), QuickJS's JS_FreeValue/JS_DupValue (reference 0.15M, ctk-c 5.6M and 4.4M), Lua's prepCallInfo
  and index2value.
- Library calls: speedtest1's strchr is 99.6M in ctk-c, 5.8M in the reference: clang's InstCombine simplifies
  `strchr` on a constant string at the call site.
- inlineCopy=32: the interpreter microbenchmark goes from 466.0M to 170.0M Ir (no goto) and from 506.0M to 210.0M
  (one goto); clang is 138.0M. ctk-c's test suite with it forced on: `CTK_C_INLINE_COPY=32 node --conditions=ctk-source
  --stack-size=4000 --test --test-concurrency=4 test/*.test.ts` → `ℹ pass 241 ℹ fail 0 ℹ skipped 3` (the three
  wazero tests, not built here).

### What didn't work
- `20-rw.sh check` first stopped with exit 139: CoreMark's native build segfaulted. The port's header is wasm32's
  (`typedef ee_u32 ee_ptr_int; /* wasm32: pointers are 32 bits */`), so align_mem truncates x86-64 pointers. The
  native builds now use `scripts/20-coremark-native/core_portme.h`, the same header with `unsigned long`; the CRCs
  (crclist 0xe714, crcmatrix 0x1fd7, crcstate 0x8e3a, crcfinal 0x382f) agree across gcc, clang and the reference.
- zlib's first line differs between native and wasm: `zlib 1.3.1, compile flags a9` against `95` (zlibCompileFlags
  encodes type sizes); filtered. The check also aborted at the first difference (`diff | head` under `set -e`);
  fixed.
- The lua-strings clang profile came out empty once (no `.cg`); rerun by hand it gives 698,979,754 Ir.
- 22-prof-compare.py first parsed callgrind_annotate's annotated-source lines (the runtime has debug info) as
  functions; it now reads only the list under the `file:function` header.

### What I learned
- **trace-repl, a second effect of the loop-pass gap:** the change a loop pass makes is credited to the next
  function-level pass that prints. crcu8's "GVNPass +47 instructions, −2 blocks" is loop-unroll-full's full unroll of
  its 8-iteration loop (GVN does not unroll). So `passes --by-pass` numbers are wrong for the pass after a loop pass.
- In ctk-c, every struct/union assignment and every memcpy/memmove call, whatever the size, is `memory.copy`
  (codegen.ts `copy()`, `case 'memcpy'`), and apps/wasm lowers it to a call into the runtime, which bounds-checks and
  calls glibc's memmove.

### What was tricky to build
- The prototype's evaluation order: `memory.copy(dst, src, n)` evaluates dst then src; the inlined form sets two
  locals in that order before any load, and loads everything before storing anything (memmove semantics).

### What warrants a second pair of eyes
- `inlineCopy` uses i64 loads for 8-byte chunks; the RV32 backend legalizes i64, which costs more there than two
  i32 loads. A target-aware chunk size (or the backend inlining small constant copies itself) would be better.

### What should be done in the future
- See the ranked list (design doc).

### Code review instructions
- `apps/c/src/codegen.ts` `copy`/`inlineCopy`, `case 'memcpy'`; `apps/c/src/index.ts` `inlineCopy`;
  `scripts/22-prof-compare.py`, `28-cfg-funcs.ts`, `29-pass-summary.py`.

### Technical details
- Profiles: `~/ctk-uu/rw-base/prof/<workload>.<build>.{cg,txt}` on uu.

## Step 7: The size of sqlite3VdbeExec on RV32, decomposed — spills come from the goto dispatch

The coordinator corrected the data point: with spill-slot coalescing (949378e) ctk-c's sqlite3VdbeExec is 200 KB on
RV32, not 1.1 MB, against clang riscv32's 39 KB. They asked to decompose the 5× (ctk-c's Wasm against clang's, then
each through our RV32 backend), keeping spills and the goto dispatch apart. Measured with a new breakdown script that
classifies every emitted RV32 line: the backend accounts for 3.4× (half of it bounds-check code), ctk-c for 1.55× on
top, and 59% of ctk-c's extra bytes are spill traffic. The spills are caused by the goto dispatch. ctk-c's
basic-block dispatch merges the liveness of every block it enters. 102 values are live at sqlite3VdbeExec's dispatch
head and 98 around its opcode loop; clang's Wasm has 10 and 8. luaV_execute has 73 and 69 against 4.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): "Correction to the size data point […]
sqlite3VdbeExec — Ours: 1,136,684 bytes before RV32 spill-slot coalescing (949378e, 3,446 slots → 508, frame
2,080) […] After coalescing: 200,184 bytes. clang riscv32 -O2: 39,006 bytes. So the gap is now 5.1×, not 29× […] The
1.1 MB was most likely spill accesses beyond 12-bit sp offsets (li+add+load); not measured instruction by
instruction. Please decompose what remains of the 5× (ctk-c's Wasm vs clang's wasm32, then our backend), and keep
spills and the goto dispatch apart."
**Assistant interpretation:** Per function: wasm bytes of both producers, our RV32 bytes of both by class (spills
near and far, bounds checks, dispatch, the rest), clang rv32; measure the pre-coalescing state; find what causes the
spills.
**Inferred user intent:** Know which fix shrinks the function: the backend, ctk-c's dispatch, or the spill code.
**Commit (code):** see Step 9

### What I did
- `27-code-size.sh` (whole modules: wasm, our RV32 per function, our x86-64 and clang/gcc x86-64 symbol sizes, clang
  riscv32 objects) → `various/size/code-size.{md,json}`.
- `41-size-breakdown.ts`: compileRv32Image's pipeline up to emission for named functions; each RV32 line in one class
  (frame-near: sp-relative access; frame-far: `li t5; add t5,t5,sp` + access; check: fast bounds tests; cold: the
  out-of-line code; dispatch/switch/transitions; moves, constants, branches, jumps, calls, memory, compute), bytes
  from the assembler's own encoding (`form`), branches sharing what is left of `assemble().size`. MIR: blocks, block
  parameters (phis), spill and reload values, slots before and after coalescing, the blocks with the most parameters
  and what feeds them. Options `--no-coalesce`, `--prepare JSON` (prepareRv32's options), `--tag-locals` (each
  declared local starts as a tag constant instead of 0, so parameters fed by a local's initial value name it).
- `44-size-table.py` → `various/size/size-table.md`; `42-ctkc-pass-size.ts`: one C file through ctk-c with each of
  its passes off (and inlineCopy), then 41 on the function.

### What worked
| function | wasm ctk-c / clang | RV32 ctk-c | RV32 clang-wasm | clang rv32 | ctk-c / ref | ref / clang |
|---|---:|---:|---:|---:|---:|---:|
| sqlite3VdbeExec | 34,394 / 49,135 | 205,028 | 132,524 | 39,006 | 1.55 | 3.40 |
| luaV_execute | 15,525 / 20,866 | 82,348 | 45,196 | 18,392 | 1.82 | 2.46 |
| JS_CallInternal | 24,241 / 44,752 | 66,648 | 113,216 | 33,250 | 0.59 | 3.40 |

- sqlite3VdbeExec, ctk-c's extra 72,504 bytes over the reference: frame traffic +42,930 (near +31,650, far +11,280:
  the frame is 2,080 bytes, so the top slots need `li; add`), bounds-check code +18,270 (cold +13,124, check +5,146),
  the rest +11,304. The dispatch's own code is small: jump tables 1,992 bytes against 1,084, the switch sequence 30.
- The reference's 132,524 bytes against clang's 39,006: 63,198 (48%) are bounds checks (check 14,340, cold 48,858),
  8,880 frame traffic; without the checks it is 69,326, 1.78× clang. JS_CallInternal's reference: 51% checks.
- Before coalescing (`--no-coalesce`): 3,446 slots, frame 13,824 bytes, frame-far 802,704 + frame-near 183,680 bytes
  of frame traffic; the function does not assemble alone (`jal` out of range), as the coordinator saw. So the 1.1 MB
  was 87% spill traffic, 81% the far kind (li+add+access).
- Spills and the dispatch, sqlite3VdbeExec: MIR block parameters 3,838 (ctk-c) against 586; the dispatch block (a
  39-way switch, 92 predecessors) has 102 parameters, the opcode loop's head (156 predecessors) 98; the reference's
  opcode switch has 10, its loop head 8 (274 predecessors). Spill/reload values after coalescing 2,503/9,201 against
  110/3,852.
- luaV_execute: 1,336 parameters against 470; the dispatch block (9-way switch) 73, the opcode loop head 69 (78
  predecessors) against the reference's 4. Spill/reload 806/4,410 against 116/261; frame-near bytes 19,804 against
  1,022.
- The causes ruled out for luaV_execute (42-ctkc-pass-size.ts on lvm.c alone; spill/reload): all passes 806/4,410;
  without reassoc 806/4,407, TRE 806/4,410, LICM 803/4,324, SR 806/4,410, CSE 804/4,410, load CSE 806/4,410, LICM
  and CSE 801/4,324; -O0 1,619/2,241; inlineCopy 752/4,284; the backend's inliner off (`--prepare
  '{"inline":false}'`) 806/4,410. None of ctk-c's passes, the copies, or the backend's inlining makes the spills.
- The mechanism is the one codegen.ts itself names: "A br_table over every block would make every block a successor of
  the loop's head for the engines, which then see every local that some block reads before writing it as live around
  the whole loop". The dispatch now enters only the blocks that need it, but each of those still makes every value
  live into it live at the head, and so at every jump back to the head: from anywhere in the opcode loop
  (`goto startfunc`/`goto ret` in Lua, `goto jump_to_p2`/`goto abort_due_to_error` and others in SQLite).
- trace-repl (TRACE-001, f51aa55) on the coordinator's captures: `compare --left x86_64-o2 --right wasm32-o2 -f
  sqlite3VdbeExec` shows LoopVectorize (+165 instructions), LoopLoadElimination and SLPVectorizer changing the
  function only on x86-64 (confirms the trace-repl agent's observation). JS_CallInternal ends at 9,873 instructions on
  wasm32 against 6,478 on x86-64, but it starts at 10,356 against 13,607: on wasm32 QuickJS NaN-boxes JSValue (a
  uint64), on x86-64 it is a 16-byte struct, so the two are different programs before any pass runs.

### What didn't work
- `42-ctkc-pass-size.ts` first produced 56-byte modules: ctk-c drops what no export reaches. `-DLUAI_FUNC=…` did not
  help (luaconf.h redefines it); the script now appends an exported function that takes the named functions'
  addresses.
- Counting "redundant" parameters (Braun et al.'s phi SCCs with one outside value) found none in either build; the
  parameters are real merges, not an SSA-construction artifact.

### What I learned
- ctk-c's Wasm is smaller than clang's for all three dispatch functions (clang inlines more), and on x86-64 ctk-c's
  sqlite3VdbeExec is smaller than the reference's (63,952 against 84,816 bytes). The RV32 blow-up is spills plus
  bounds-check code, both of which the x86-64 backend mostly does without (guard pages, 16 registers with memory
  operands).
- RV32 averages 4.2 bytes per emitted line on these functions: pseudo-instructions (li of large constants, lla, call)
  and few compressible forms.

### What was tricky to build
- Classifying after emission: cold code starts at the first label of the out-of-line kinds (`mn`, `mc`, `ce`,
  `mcopy`, `.pro`, `trap`), which never occur in hot code; branch sizes depend on relaxation, so branches get the
  remainder of the assembled size.

### What warrants a second pair of eyes
- The far-frame class assumes every `add t5,t5,sp` is a slot address (emit.ts spRef is its only producer).

### What should be done in the future
- ctk-c: lower backward gotos whose target dominates them as `loop`s (a stackifier), keeping the dispatch for
  irreducible flow and setjmp landings only (recommendation 2 of the design doc).

### Code review instructions
- `scripts/41-size-breakdown.ts`, `42-ctkc-pass-size.ts`, `44-size-table.py`; data in `various/size/`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12000 41-size-breakdown.ts
  ~/ctk-uu/rw-base/rw/sqlite/speedtest1/ctkc.wasm --names sqlite3VdbeExec --tag-locals --json …` (uu, ≈5 min).

## Step 8: Embench, the copy prototype on real programs, wall times, gap 3 in, and gap 2's clearest case

The harness agent's timings (relayed by the coordinator) put Embench wikisort at 6.17× gcc where clang's Wasm is
0.64×. Under callgrind, wikisort is 66% `memory.copy`; the inlineCopy prototype takes it from 7.0× to 2.2× the
reference's instructions. On the real programs it takes Lua down 5–12% and zlib 5.5%, and every output still equals
gcc's. Wall times on uu put gap 1 at 1.26–1.93× and gap 2 at 0.92–1.31×. The gap-3 agent reported, and I committed
its work.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): "More inventory data for CTK-014: the harness agent's
timings of rungs 1–4 […] Two ctk-c outliers worth a look: Embench wikisort: 6.17×, where clang-wasm is 0.64×. Embench
cubic: 5.62×, partly libm and long double. Two Embench references don't link […] `__multi3` (aha-mont64) and
`__extenddftf2` (cubic)." Then: "Hash correction: the harness timings are at ctk-011/harness 43e9fe5, not 5bb7f1d."
Then: "trace-repl (TRACE-001) is done and installed […] Captures already made on uu […] Its agent's early
observations, unchecked: Only x86-64 runs LoopVectorize, SLPVectorizer and LoopLoadElimination on sqlite3VdbeExec.
JS_CallInternal ends at 9,873 instructions on wasm32 against 6,478 on x86-64."
**Assistant interpretation:** Add the harness timings to the inventory, explain wikisort, check the trace-repl
observations, and gate the prototype on real programs.
**Inferred user intent:** The inventory complete, and the outliers explained by measurement.
**Commit (code):** 98e38f5 — "CTK-014 gap 3: our RV32 backend against clang -O2 riscv32 on the P4 cycle model";
9865754 — "CTK-014: size decomposition of the dispatch functions on RV32, Embench, real-world timing and inventory;
design doc draft"

### What I did
- `43-embench.sh`: the harness builds all 19 programs as ctk-c, ctk-c with `CTK_C_INLINE_COPY=32`, and the
  reference; each module goes to x86-64 with named symbols and runs once under callgrind; then 22-prof-compare twice.
- `20-rw.sh check` and `prof` on `~/ctk-uu/rw-ic` (built with `CTK_C_INLINE_COPY=32`); `20-rw.sh time` on rw-base.
- `02-inventory.py`: the inventory from the existing runs, plus the harness's JSON (43e9fe5, diary Step 9 of
  rw-harness) and the gap-3 rows → `various/inventory.{md,json}`.
- `40-rw-ko.sh`: real-world knockouts (13), three at a time, in their own worktree copy `gaps-ko`.
- Disassembled zlib's longest_match in our x86-64 output and in clang's native binary.
- Committed the gap-3 agent's scripts 30–31, `various/rv32-gap3.*` and its diary `02-diary-rv32.md` (98e38f5).

### What worked
- Embench, ctk-c / reference instructions: wikisort 7.023 (2.240 with inlineCopy), matmult-int 1.593,
  sglib-combined 1.556, slre 1.495, qrduino 1.360, statemate 1.359, minver 1.292, nsichneu 1.257, nbody 1.247, st
  1.208, edn 1.169, nettle-sha256 1.105, picojpeg 1.101, crc32 1.061, huffbench 1.051, ud 0.911, nettle-aes 0.901.
  Every run of every build exits 0 (Embench's verify). wikisort: ctkw_memory_copy 2,470,680 + glibc memcpy 1,796,547
  of 7,438,269; with inlineCopy InsertionSort (not inlined; clang inlines it) is half of what is left.
- `20-rw.sh check ~/ctk-uu/rw-ic` → `check-exit 0`, 32 outputs equal gcc's. ctk-c's instructions with inlineCopy:
  lua-fib −11.5%, lua-spectral −8.6%, lua-strings −5.3%, lua-tables −12.1%, zlib −5.5%, QuickJS −0.6%, speedtest1
  −0.3%, CoreMark 0.
- Wall time (uu CPU 15, 3794 MHz, 3 runs, `various/rw/ctk014-rw-base.json`), ctk-c / clang Wasm: CoreMark 1.554,
  lua-fib 1.684, lua-spectral 1.934, lua-tables 1.459, lua-strings 1.383, speedtest1 1.286, QuickJS 1.730, zlib 1.264;
  clang Wasm / clang native: 1.042, 1.241, 1.164, 0.924, 1.040, 1.242, 1.308, 1.107. The largest spread is lua-fib's
  11.9%; the others are ≤ 7.1%.
- Real-world knockouts so far (instructions / full pipeline; clang's Wasm on ours): inline 1.088 (QuickJS 1.297,
  CoreMark 1.110, lua-tables 1.103); sroa 0.998; natively inline 1.113, sroa 1.010.
- longest_match's byte compare: clang `movzbl 0x3(%rdx,%r12,1),%r11d; cmp -0x7(%r9,%r12,1),%r11b; jne`; ours `lea
  0x3(%r12),%r9d; movzbl (%r15,%r9,1),%r13d; lea 0x3(%rbx),%r14d; movzbl (%r15,%r14,1),%r14d; cmp; jne`. Also `and
  $0xff` after `movzbl` and invariants reloaded from the stack each iteration.
- Gap 3 (the agent's report): (b) 0.918 and (c) 0.981 of clang riscv32's cycles; quicksort 1.32 the one loss.
- 28-cfg-funcs.ts on whole programs: QuickJS has 323 of 1,627 functions in the basic-block scheme (JS_CallInternal
  among them), SQLite 112 of 2,482 (sqlite3VdbeExec, sqlite3_str_vappendf, sqlite3BtreeIndexMoveto,
  balance_nonroot).

### What didn't work
- `43-embench.sh`'s first run counted about 184,000 instructions for every program: ctk-c's WASI host wants an argv0
  after the module (`usage: …/ctkc-wasi [--dir DIR] [--env NAME=VALUE]... MODULE.so ARGV0 [ARG...]`, exit 2). Fixed.
- The real-world knockouts first failed at QuickJS's clang build: `qjsc.c:482:14: error: expected expression` —
  QuickJS's Makefile puts `$(CC)` into `-DCONFIG_CC="…"`, and the wrapper was two words (`python3 -I …/10-ko-cc.py`).
  The wrapper is now a one-word executable (`#!/usr/bin/env -S python3 -I`). I stopped that run by its process group
  (`kill -- -1145066`) and restarted it.
- A shell check `pgrep -f "20-rw.sh build …/rw-ic"` matched its own ssh command line and said "still-building";
  `ps … | grep "[2]0-rw.sh build"` showed only the knockout builds.
- The kernel timing's first repetition waited two minutes for reserved CPUs (unattended-upgrades at 99% on cpu 14)
  and then ran anyway, as 19-uu-timed.sh does; cpu 15 itself was free (state file).

### What I learned
- The SROA knockout leaves `mem2reg` in the pipeline, so it measures aggregate splitting alone, which these programs
  hardly use (0.998). ctk-c already keeps scalar locals in Wasm locals; SROA is not a priority for it.
- The trace-repl observations hold: LoopVectorize (+165), LoopLoadElimination and SLPVectorizer change sqlite3VdbeExec
  only on x86_64-o2. JS_CallInternal's 9,873 against 6,478 compares different programs (NaN-boxing on 32-bit
  targets: the first prints are 10,356 and 13,607).

### What was tricky to build
- Three ctk-c / reference comparisons (base, inlineCopy, Embench) reuse 22-prof-compare.py by laying out a WORK/prof
  directory per comparison with the reference's profile copied in.

### What warrants a second pair of eyes
- The harness's wikisort time ratio (9.7×) is larger than the instruction ratio (7.0×): the runtime's copies are
  calls with bounds checks, which callgrind counts but does not weigh.

### What should be done in the future
- Turn inlineCopy on by default (with 4-byte pieces on RV32, or a backend-side inline `memory.copy`), after the full
  gates (spec, c-testsuite, torture) on uu.

### Code review instructions
- `scripts/43-embench.sh`, `02-inventory.py`, `20-rw.sh`; `various/embench/`, `various/rw/`, `various/inventory.md`.

### Technical details
- `bash SCRIPTS/43-embench.sh ~/ctk-uu/embench` (uu, `JOBS=6`); `bash SCRIPTS/20-rw.sh check ~/ctk-uu/rw-ic`.

## Step 9: The timed knockouts, the last gates for the copy prototype, and the ranked list

The last runs finished: the kernel knockouts timed on the reserved core, all 13 real-world knockouts counted,
inlineCopy's wall time, and the c-testsuite and torture gates with inlineCopy forced on. Two results changed the
ranked list. Jump threading with CVP is the second most valuable LLVM pass on the interpreters (1.046× overall,
lua-fib 1.162), and loop passes hardly matter on the real programs (1.009×). The copy prototype passes every gate and
takes gap 1 on the eight real programs from 1.52× to 1.39× in wall time.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Method items 3 (time the knockouts that matter) and 6–7 (ranked list, design doc).
**Inferred user intent:** A ranked, evidenced list of what to build next, with one cheap fix already proven.
**Commit (code):** 91a09be — "apps/c test: the inlineCopy test's baseline turns the prototype off explicitly
(CTK_C_INLINE_COPY in the environment turned it on)"; this step's data and doc in the next commit

### What I did
- `16-ko-time.sh ~/ctk-uu/ko-k ~/ctk-uu/results/ctk014-kernels 3 5`: 16 engines × 13 kernels, 3 repetitions of the
  driver's median of 5, each repetition under 19-uu-timed.sh → `various/kernels/`.
- `40-rw-ko.sh` → `various/rw/rw-ko.{md,json}` (13 knockouts × 8 workloads, both the Wasm reference and native clang).
- `20-rw.sh time ~/ctk-uu/rw-ic` → `various/rw/ctk014-rw-ic.json`.
- c-testsuite and GCC torture with `CTK_C_INLINE_COPY=32` on uu (CTK-008's scripts 12 and 13, as CTK-011's
  60-uu-corpus-gates.sh runs them) → `~/ctk-uu/gates/ctk014-ic/`.
- ctk-c's tests with `CTK_C_INLINE_COPY=32 TK_CHECKS=1` on the laptop.
- The design doc: knockout timings, jump threading, inlineCopy's wall times, the final ranking; `02-inventory.py`
  rerun with the new kernel timing.

### What worked
- Kernel timing: `checksum mismatches: []`. On 11 kernels (sieve and binary_trees left out: spreads up to 0.968 and
  0.381), time / full pipeline on our backend: inline 1.224, all loop passes 1.089, unroll 1.068, loop-rotate 1.057,
  tailcallelim 1.054, instcombine 1.013, indvars 1.012, jump threading 0.995. ctk-c / clang's Wasm 1.075, with
  inlineCopy 1.074. Native: novec 1.151, ours 1.201.
- Real-world knockouts (clang's Wasm on ours, instructions): inline 1.088, jt-cvp 1.046 (lua-fib 1.162, lua-spectral
  1.093, QuickJS 1.083), instcombine 1.017, unroll-all 1.011, loop-all 1.009, cse-all 1.002, tailcallelim and sccp
  1.000, loop-rotate and sroa 0.998, licm 0.994, simplifycfg 0.974.
- inlineCopy wall time, ctk-c / clang's Wasm: lua-fib 1.684 → 1.386, lua-spectral 1.934 → 1.425, lua-tables 1.459 →
  1.261, lua-strings 1.383 → 1.352, zlib 1.264 → 1.207, QuickJS 1.730 → 1.692, speedtest1 1.286 → 1.291, CoreMark
  1.554 → 1.552; geomean 1.521 → 1.388. The two timed runs did not overlap (the timing lock): rw-ic 17:07:06–17:09:16,
  the kernels' repetitions 16:52–17:06:57 and from 17:09:21.
- Gates with inlineCopy: c-testsuite interp 216, native 217, rv32emu 217; torture interp 1455, native 1455 (the
  baseline's numbers: `interp: 216 pass {"pass":216,"timeout":1,"compile error":3}`, `native: 1455 pass …`).

### What didn't work
- ctk-c's tests with `CTK_C_INLINE_COPY=32 TK_CHECKS=1`: `ℹ tests 245 ℹ pass 241 ℹ fail 1 ℹ skipped 3`; the failure
  was my own new test (`✖ inlineCopy (CTK-014 prototype): …`): its baseline compile read the environment and inlined
  too, so "without inlineCopy the copies are memory.copy" failed. The baseline now passes `inlineCopy: 0`; the test
  passes with the variable unset and set to 32 (91a09be).
- Two of my wait commands moved to the background after 180 s (the tool's limit) and fired duplicate notifications;
  harmless.

### What I learned
- Natively, knocking unrolling out makes the kernels faster (0.847 of the time on 11 kernels): LLVM's unrolling pays
  for our backend (the Wasm arrives unrolled) more than for clang's own x86-64 code.
- Without SimplifyCFG, both builds execute 2.6% fewer instructions. Its if-conversion trades branches for executed
  instructions; instruction counts do not show what that is worth in time.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The ranking weighs real programs over kernels. Loops rank 6th because the real programs barely use them (1.009);
  on the kernels alone they would rank 3rd.

### What should be done in the future
- The follow-ups in tasks.md, in the design doc's order.

### Code review instructions
- `design-doc/01-our-gaps-with-upstream-llvm-decomposition-evidence-and-ranked-recommendations.md`;
  `various/kernels/`, `various/rw/rw-ko.md`, `various/rw/ctk014-rw-ic.json`, `various/inventory.md`.

### Technical details
- Kernel timing summary as printed: `various/kernels/ctk014-kernels.md`.
