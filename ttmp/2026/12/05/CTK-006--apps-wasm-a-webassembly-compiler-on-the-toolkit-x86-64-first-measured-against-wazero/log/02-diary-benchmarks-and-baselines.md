---
Title: 'Diary: benchmarks and baselines'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/bench/README.md
      Note: The suite's documentation, methodology, plug-in contract and first table
    - Path: repo://apps/wasm/bench/build.ts
      Note: Builds wasm and native objects, checks modules, runs self-tests
    - Path: repo://apps/wasm/bench/driver/native.c
      Note: The native driver and the shared-object contract
    - Path: repo://apps/wasm/bench/results/2026-12-05-f-2.json
      Note: The second baseline, matching the current sources
    - Path: repo://apps/wasm/bench/results/2026-12-05-f.json
      Note: The first baseline
    - Path: repo://apps/wasm/bench/run.ts
      Note: 'The one command: runs every engine, checks checksums, writes results'
    - Path: repo://apps/wasm/bench/src/bench.h
      Note: Shared freestanding header of the benchmarks
    - Path: repo://apps/wasm/bench/wazero/main.go
      Note: The wazero harness (compiler and interpreter)
    - Path: repo://ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/reference/01-how-wazero-s-amd64-code-differs-from-native.md
      Note: The answer to design section 7
ExternalSources: []
Summary: 'Phase 0 of CTK-006: the benchmark suite (freestanding C), the build script, the native driver, the wazero harness, the first baseline results, and the reading of wazero''s amd64 backend.'
LastUpdated: 2026-12-05T20:27:49.083932494-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: benchmarks and baselines

The diary of the helper agent that builds phase 0 of CTK-006 (sections 1, 2 and 5 of the design): the benchmarks in
`apps/wasm/bench/`, the native and wazero harnesses, the first results, and the answer to section 7's open question
about wazero's bounds checks. Steps are in chronological order. It works on branch `ctk-006/wasm-bench` in the worktree
`compiler-toolkit-wt/wasm-bench`; the main agent (phase 1) works on `ctk-006/wasm` at the same time.

## Step 1: The assignment and the environment

The main agent handed me phase 0: the benchmark C sources, a build script, a native driver, a wazero harness, one
command that runs everything and writes a results file, a README, and a reading of wazero's amd64 backend to answer
the bounds-check question. This step read the design, created this diary, and checked the tools on the machine.

### Prompt Context
**User prompts (verbatim), as relayed by the main agent:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"

**Assistant interpretation:** Build the measurement side of the project before the compiler exists: a set of
freestanding C benchmarks compiled to wasm and to native shared objects, harnesses that time them natively and under
wazero (compiler and interpreter), one command producing a committed baseline table, and a reference doc on what
wazero's amd64 code pays for that native code does not.
**Inferred user intent:** "Competitive with wazero" and "the speed of the result" need a number to beat. Phase 0 makes
that number reproducible, so every later phase can say how far it is from wazero and from native.
**Commit (code):** see later steps.

### What I did
- Read the design doc (`design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`), the main diary's
  Step 1, `AGENTS.md`, and the diary skill's investigation format.
- Created this diary: `docmgr doc add --ticket CTK-006 --doc-type log --title "Diary: benchmarks and baselines"` →
  `log/02-diary-benchmarks-and-baselines.md`.
- Checked the tools:
  - `clang --version` → `Ubuntu clang version 18.1.3 (1ubuntu1)`.
  - rust-lld exists in three toolchains: `1.90.0`, `nightly` and `stable`
    (`~/.rustup/toolchains/*/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld`).
  - `go version go1.25.5 linux/amd64`; `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0` present.
  - `node --version` → `v24.18.0`.
  - CPU `11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz`, 4 cores / 8 threads, max 4700 MHz; kernel
    `6.8.0-151-generic`.
  - `/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor` → `powersave`;
    `/sys/devices/system/cpu/intel_pstate/no_turbo` → `0` (turbo enabled). Not changed.

### Why
- The governor and turbo state decide how noisy the timings are; `powersave` with intel_pstate (HWP) still ramps to
  turbo under load, but the first run of a benchmark may see a lower clock, which is one more reason for a warm-up.

### What worked
- Everything the task needs is installed; nothing to download.

### What didn't work
- N/A

### What I learned
- The repository's `.gitignore` has `node_modules/`, `*.tgz`, `.DS_Store`, `dist/`; build outputs of the bench will
  need their own entry.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The diary file number `02` may collide with a diary the phase-1 agent creates on its own branch; the file names
  differ by slug, so git will not conflict, but a renumbering may be wanted at merge time.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: Thirteen freestanding benchmarks, self-tests, a native driver and the wazero harness

This step wrote the benchmark sources (`apps/wasm/bench/src/*.c` with a shared `bench.h`), the native driver
(`driver/native.c`), and the wazero harness (`wazero/`), and built them by hand into the scratchpad to see whether the
compiler flags hold up before scripting them. Every benchmark exports one `bench_run(n)`, where `n` is a linear work
count (repetitions, steps or calls), so that time is proportional to `n` and the interpreter can run a smaller `n`.
Nine benchmarks carry known-answer self-tests behind `#ifdef BENCH_SELFTEST`; all pass.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 1, 3 and 4 of the assignment: the benchmark set, the native driver, the wazero
harness.
**Inferred user intent:** Inputs that exercise what decides a Wasm compiler's speed, each verifiably the algorithm it
is named after, and harnesses whose numbers can be compared.
**Commit (code):** not yet; see Step 4.

### What I did
- `src/bench.h`: fixed-width typedefs without libc; `memcpy`, `memmove`, `memset` (hidden on the native build);
  `bench_sqrt` (`__builtin_sqrt`); `fold_f64` (a double's bits to 32); `mix32`; `xorshift32`; `EXPECT` for self-tests.
- Thirteen sources: `fib`, `sieve` (8 MiB flags), `matmul` (256×256 f64, i-k-j), `nbody`, `mandelbrot` (256×256,
  64 iterations), `fannkuch` (size 10), `sha256` (16 KiB), `chacha20` (16 KiB), `crc32` (16 KiB, table), `quicksort`
  (256 Ki u32), `xorshift64` (returns u64), `jacobi2d` (512×512 f64), `binary_trees` (bump arena, D = 16).
- `driver/native.c`: `bench-native LIB.so N [--runs R] [--warmup W] [--result i32|i64] …` and `--selftest`; calls
  an optional `bench_init` first (for phase 2's runtime); fails if the checksum changes between calls.
- `wazero/main.go`, `go.mod` (module `…/apps/wasm/bench/wazero`, `go 1.22.0`, wazero v1.9.0), `go.sum` from
  `GOFLAGS=-mod=mod GOPROXY=off go mod tidy`; built with `go build` the same way: `BUILD-OK`.
- Trial builds with `-Wall -Wextra` (no warnings):
  - wasm: `clang --target=wasm32 -O2 -nostdlib -c` + `rust-lld -flavor wasm --no-entry --export=bench_run`;
  - native: `clang -O2 -fPIC -shared -nostdlib -fno-math-errno -Wl,-z,defs`.
- Self-tests: `bench-native X.selftest.so --selftest` → `{"failures":0}` for fib, sieve (π(100) = 25,
  π(10⁶) = 78498), matmul, nbody (energy −0.169075164, then −0.169087605 after 1000 steps), fannkuch (7 → 228/16,
  10 → 73196/38), sha256 (`abc`, empty, the 56-byte two-block vector), chacha20 (RFC 8439 §2.3.2), crc32
  (0xCBF43926), quicksort (random, duplicates, sorted, reversed), binary_trees.
- `ttmp/.../scripts/01-calibrate-n.sh`: native median at a probe n, scaled to 0.5 s.

### Why
- `-nostdlib -Wl,-z,defs` on the native build: the shared object has no libc, like the wasm module, and any call
  the compiler invents (memcpy, memmove, `__stack_chk_fail`) fails the link instead of binding to glibc's vectorized
  routines. Hidden visibility makes the object's own calls bind to its own copies.
- `-fno-math-errno` on the native build: it is wasm32's default in clang, and without it x86-64 `sqrt` becomes
  `sqrtsd` plus a branch to libm's `sqrt` for negative inputs. Wasm's `f64.sqrt` sets no errno, so this keeps the two
  semantically equal.
- Everything but `bench_run` is `static`, so native calls are direct (no PLT), as they are inside a wasm module.
- `n` linear in work, and arguments that depend on the running checksum (fib), so no call is loop-invariant and
  hoisted.

### What worked
- `objdump -T fib.so` shows one dynamic symbol, `bench_run`; no `endbr64` in the native code (Ubuntu's clang does not
  enable `-fcf-protection` by default); `-z defs` passes, so no stack-protector references either.
- All self-tests pass (see above).

### What didn't work
- The fannkuch self-test build failed to link:
  `clang -O2 -fPIC -shared -nostdlib -fno-math-errno -DBENCH_SELFTEST -Wall -Wextra -Wl,-z,defs -o …/fannkuch.selftest.so src/fannkuch.c`
  → `fannkuch.c:(.text+0x40e): undefined reference to 'memmove'`. With a variable size (the self-test calls
  fannkuch(7) and fannkuch(10)), clang turns the rotation `perm1[i] = perm1[i + 1]` into `memmove`. Fixed by adding a
  hidden `memmove` to `bench.h`; its loops compile to loops (`objdump` shows only internal jumps, no self-call).

### What I learned
- The wasm object files of benchmarks with large static arrays are as big as the arrays (8 MB for sieve), but the
  linked modules are small (995 bytes for sieve): the linker does not write zero-initialized data.
- `llvm-objdump` 18 is installed and disassembles wasm; `wasm-objdump` (wabt) is not.

### What was tricky to build
- Making the native build run the same code as the wasm build: hidden `mem*` definitions, no libc, `static` helpers,
  and checking the result with `objdump -T` and `-z defs` rather than assuming it.

### What warrants a second pair of eyes
- binary_trees: a node is two pointers, 8 bytes on wasm32 and 16 on x86-64, so native touches twice the memory. That
  is a property of wasm32 (ILP32), not of the compiler; the README says so.
- Ubuntu's `powersave` governor: the calibration probes are short, so they may run below full clock.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/bench/src/bench.h`, then any benchmark; `driver/native.c`; `wazero/main.go`.

### Technical details
- Calibration (`01-calibrate-n.sh …/t1 0.5`), native, per unit of n:

| benchmark | probe n | median | per unit | n for 0.5 s |
|---|---|---|---|---|
| fib | 20 | 10.40 ms | 520 µs | 961 |
| sieve | 2 | 30.93 ms | 15.5 ms | 32 |
| matmul | 5 | 17.74 ms | 3.55 ms | 140 |
| nbody | 200000 | 8.71 ms | 43.6 ns | 11478325 |
| mandelbrot | 10 | 52.50 ms | 5.25 ms | 95 |
| fannkuch | 1 | 174.13 ms | 174 ms | 2 |
| sha256 | 500 | 33.50 ms | 67.0 µs | 7462 |
| chacha20 | 2000 | 44.76 ms | 22.4 µs | 22340 |
| crc32 | 1000 | 28.90 ms | 28.9 µs | 17299 |
| quicksort | 2 | 28.97 ms | 14.5 ms | 34 |
| xorshift64 | 50000000 | 130.99 ms | 2.6 ns | 190850452 |
| jacobi2d | 50 | 11.07 ms | 221 µs | 2257 |
| binary_trees | 1 | 46.92 ms | 46.9 ms | 10 |

## Step 3: The build script, the runner, and the interpreter's n

This step turned the hand builds into `build.ts` and `run.ts`, ran every benchmark once under native, wazero's
compiler and wazero's interpreter at a small `n` to compare checksums (all agree), and sized `n_interp`. The
interpreter costs 44–454× native, so fannkuch moved from size 10 to size 9 to give the interpreter a unit of work
that takes seconds rather than fifteen.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 2 and 5: a TypeScript build script and one command that runs everything, checks
checksums and writes a results file with a Markdown table.
**Inferred user intent:** A baseline anyone can reproduce with one command, and that phase 2 can extend with our
compiler's column.
**Commit (code):** not yet; see Step 4.

### What I did
- `benchmarks.ts`: name, `n`, `nInterp`, result type, what it exercises.
- `build.ts`: finds `rust-lld` (`$RUST_LLD`, else `stable`, else the first toolchain), builds `.wasm`, `.so`,
  `.novec.so`, `.selftest.so`, `bench-native`, `bench-wazero` into `out/`; checks each module's import count (0) and
  exports (`bench_run` function, `memory`) by parsing its sections; runs the self-tests. `-Wall -Wextra -Werror`.
- `run.ts`: options `--runs --warmup --interp-runs --only --engines --extra NAME=DIR --out --no-write --no-build
  --render`; runs engines one at a time per benchmark; for the interpreter also runs native at `n_interp` (the
  reference for its checksum and ratio); records machine (CPU, kernel, cpufreq driver, governor, EPP, no_turbo,
  load average at start and end) and tool versions; writes `results/<date>-<host>.json` and `.md`, never overwriting.
- `tsconfig.json` for the bench scripts; `node_modules/.bin/tsc -p apps/wasm/bench` passes.
- `.gitignore`: `apps/wasm/bench/out/`.
- `ttmp/.../scripts/02-probe-engines.sh`: one call per engine at a small n.
- fannkuch: `BENCH_SIZE 9` (arrays stay size 10 for the size-10 self-test); a third known answer, size 9 → 8629/30,
  which my implementation printed (`fannkuch(9): checksum 8629, max flips 30`) and which matches the published value.

### Why
- The interpreter's ratio is taken against native at the same `n_interp` rather than by scaling, so it does not
  depend on work being exactly linear in `n`.
- Recorded file paths are relative to `apps/wasm/bench` (or use `~`), so the committed results do not carry the
  worktree's absolute path.

### What worked
- `node apps/wasm/bench/build.ts`: 13 benchmarks in about 4 s, all self-tests pass.
- `02-probe-engines.sh apps/wasm/bench/out`: all 13 checksums agree across the three engines (table below).
- `node apps/wasm/bench/run.ts --only fib,xorshift64 --runs 3 --no-write`: the full pipeline; fib wazero/native 2.07,
  xorshift64 1.00.
- `npm query .workspace` still lists only `packages/toolkit`: an `apps/wasm/` without `package.json` does not disturb
  the workspaces.

### What didn't work
- The first rendering titled the report with the UTC date (`2026-12-06`) while the file used the local date
  (`2026-12-05`); fixed by storing a local `date` field and using it for both.

### What I learned
- The interpreter is 44× (quicksort) to 454× (matmul) slower than native; wazero's compiler 0.99× (xorshift64) to
  12.5× (jacobi2d) at these small n.
- `typescript@7.0.2` is the installed `tsc`.

### What was tricky to build
- Keeping the interpreter useful without making the run long: one unit of fannkuch(10) took 15.2 s in the
  interpreter. Size 9 makes it about 1.5 s with the same character.

### What warrants a second pair of eyes
- `run.ts` compares checksums as decimal strings; the drivers print them that way so that 64-bit values survive JSON.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/bench/build.ts` (`build`, `wasmShape`), `run.ts` (`runSuite`, `renderMarkdown`).
- `node apps/wasm/bench/run.ts --only fib --runs 3 --no-write`.

### Technical details
- `02-probe-engines.sh`, one call each (times in ms; ratio to native):

| benchmark | n | native | wazero-c | wazero-i | checksum |
|---|---|---|---|---|---|
| fib | 40 | 22.38 | 44.19 (1.97) | 2751.60 (123.0) | 2709969314 |
| sieve | 2 | 33.22 | 67.63 (2.04) | 3252.85 (97.9) | 1532014183 |
| matmul | 6 | 22.26 | 134.58 (6.05) | 10113.28 (454.4) | 3361193936 |
| nbody | 400000 | 18.71 | 50.04 (2.67) | 3305.96 (176.7) | 2967242468 |
| mandelbrot | 4 | 22.21 | 26.43 (1.19) | 1248.74 (56.2) | 4254045162 |
| fannkuch (size 10) | 1 | 185.35 | 282.72 (1.53) | 15181.53 (81.9) | 64530572 |
| sha256 | 300 | 32.46 | 53.17 (1.64) | 3841.21 (118.4) | 2881941134 |
| chacha20 | 800 | 21.57 | 39.22 (1.82) | 4052.68 (187.8) | 913179231 |
| crc32 | 600 | 23.04 | 30.02 (1.30) | 1143.65 (49.6) | 3607615912 |
| quicksort | 2 | 34.60 | 52.85 (1.53) | 1534.64 (44.4) | 2920237758 |
| xorshift64 | 8000000 | 21.65 | 21.52 (0.99) | 1355.89 (62.6) | 8037926843420202869 |
| jacobi2d | 80 | 20.38 | 255.48 (12.54) | 9005.97 (441.9) | 49362138 |
| binary_trees | 1 | 55.79 | 84.63 (1.52) | 4353.39 (78.0) | 1452034711 |

## Step 4: The first baseline

This step ran the whole suite once with the defaults (9 timed calls after 1 warm-up; 3 for the interpreter) and
committed the result as the baseline. Every checksum agrees across the four engines. wazero's compiler takes 2.16×
native's time as a geometric mean (about 1.96× native-novec's); the interpreter about 111×. The gap is widest where
inner loops go through linear memory: jacobi2d (10.6×) and matmul (5.9×).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 5's "commit the first real results file, so later phases have a baseline", and
item 6's first table in the README.
**Inferred user intent:** A fixed number for "competitive with wazero".
**Commit (code):** recorded in Step 5.

### What I did
- `node apps/wasm/bench/run.ts > …/scratchpad/run1.md 2> …/scratchpad/run1.log`, in the background, with nothing
  else heavy of mine running; the load average was 1.96 at start and 1.61 at end (Firefox and other sessions).
  Started 2026-12-06T01:44:16Z, finished 01:51:40Z: 7.4 minutes. Exit 0.
- Wrote `apps/wasm/bench/results/2026-12-05-f.json` and `.md`; pasted the tables into the README with a summary.
- Measured the spread of the 9 timed calls per engine, (max − min) / median, from the JSON.

### Why
- One committed results file is the reference that phases 2 and 3 compare against; the JSON keeps every time, so
  later analyses need not rerun it.

### What worked
- All checksums agree (`Every engine's checksum agrees with native's: yes`).
- Results (ratio to native; geometric means in the last row):

| benchmark | novec | wazero | interp |
|---|---|---|---|
| fib | 1.05 | 2.33 | 139 |
| sieve | 1.04 | 1.98 | 96 |
| matmul | 1.65 | 5.93 | 374 |
| nbody | 1.07 | 2.75 | 167 |
| mandelbrot | 0.98 | 1.18 | 55 |
| fannkuch | 1.13 | 1.65 | 75 |
| sha256 | 0.97 | 2.13 | 140 |
| chacha20 | 1.00 | 1.90 | 191 |
| crc32 | 0.97 | 1.39 | 55 |
| quicksort | 0.96 | 1.54 | 44 |
| xorshift64 | 0.98 | 0.99 | 57 |
| jacobi2d | 1.89 | 10.56 | 380 |
| binary_trees | 1.01 | 1.64 | 82 |
| geometric mean | 1.10 | 2.16 | 111 |

- wazero compile times are 0.6–1.4 ms per module (small modules, one or a few functions).

### What didn't work
- No failures. The noise is larger than I expected: the spread of the 9 calls is 2.6–28 % for native, 4–40 % for
  native-novec, 3.7–24.5 % for wazero's compiler (for example sieve native-novec 39.6 %, mandelbrot native-novec
  35.0 %, quicksort native-novec 33.0 %). The outliers are one-sided (slow calls), so medians hold, but native and
  native-novec differ by up to ±4 % on benchmarks that do not vectorize (mandelbrot 0.98, quicksort 0.96): that is the
  noise floor of this run.

### What I learned
- Vectorization matters natively only for matmul (1.65) and jacobi2d (1.89); the rest are within noise of 1.
- wazero is at native speed on xorshift64, whose loop lives in registers, and near it on mandelbrot and crc32.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The governor is `powersave` (EPP `balance_performance`, turbo on), and the machine was shared. A rerun on a quiet
  machine would tighten the spread; the ratios should not move much, since all engines ran under the same conditions
  benchmark by benchmark.

### What should be done in the future
- Rerun on a quiet machine before quoting a ratio below 5 % of difference.

### Code review instructions
- `apps/wasm/bench/results/2026-12-05-f.md`; `node apps/wasm/bench/run.ts --render apps/wasm/bench/results/2026-12-05-f.json`.

### Technical details
- Times (median ms): native / novec / wazero: fib 554/583/1292, sieve 642/669/1269, matmul 631/1038/3741,
  nbody 612/656/1686, mandelbrot 570/556/675, fannkuch 499/565/823, sha256 598/578/1272, chacha20 562/561/1067,
  crc32 535/519/745, quicksort 564/539/867, xorshift64 489/479/485, jacobi2d 616/1164/6500,
  binary_trees 535/542/877.

## Step 5: How wazero's amd64 code differs from native (design section 7)

This step answered the design's open question from wazero v1.9.0's source in the module cache and from the machine
code it generates, and wrote the answer as a reference document. wazero emits an **explicit bounds check for every
memory access**. There is no guard region: wazero installs no signal handler, and linear memory is a Go `[]byte`. A
check is skipped only for a repeated access through the same SSA base value in straight-line code. On top of the
checks, it reloads the memory base and length at every loop header, passes and spills two context pointers, checks
the stack in every prologue, and has no LICM, GVN or constant folding. The baseline commit is `ff227e2`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Item 7: read `internal/engine/wazevo`, decide bounds checks versus guard region, list
what else the generated code pays for, confirm with a disassembly without changing the module cache, and write a
reference doc with file paths and functions.
**Inferred user intent:** Know how much of the expected advantage over wazero is the memory design and how much must
come from the code generator.
**Commit (code):** ff227e2 — "CTK-006 phase 0: Wasm benchmark suite, native and wazero harnesses, first baseline";
this step's commit is recorded in Step 6.

### What I did
- Read, in `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0/internal/engine/wazevo/`:
  - the frontend: `frontend/lower.go` (`memOpSetup`, `getMemoryBaseValue`, `getMemoryLenValue`, `reloadAfterCall`,
    `getWasmGlobalValue`, `ensureTermination`) and `frontend/frontend.go` (known safe bounds);
  - the SSA layer: `ssa/builder.go` (`FindValueInLinearPath`) and `ssa/pass.go` (`RunPasses`);
  - the amd64 backend: `backend/isa/amd64/` (`lowerExitIfTrueWithCode`, `lowerExitWithCode`, `lowerCall`,
    `LowerConditionalBranch`, `setupPrologue`, `insertStackBoundsCheck`, `abi.go`, `lower_mem.go`), plus
    `backend/compiler.go` (`MatchInstr*`) and `backend/regalloc/regalloc.go`;
  - the runtime side: `module_engine.go` (`putLocalMemory`) and `config.go` (`WithCloseOnContextDone`).
- Found that the build tag `perfmap` turns on wazero's own perf map (`wazevoapi/perfmap_enabled.go`) with per-block
  addresses (amd64 `Encode`). Wrote `scripts/03-wazero-disasm/` (a Go probe that compiles a module, reads
  `/tmp/perf-<pid>.map`, copies each function's bytes out of its own memory) and `scripts/03-wazero-disasm.sh`
  (builds it offline with `-tags perfmap`, runs it, disassembles with `objdump -b binary`, and adds clang's wasm and
  native code). No change to wazero's source or the module cache.
- Disassembled fib, jacobi2d and matmul; counted jacobi2d's hot-path instructions from the listing (114 instructions
  in the loop blocks, 45 in the five exit stubs, about 67 executed per point, 7 taken branches).
- Wrote `reference/01-how-wazero-s-amd64-code-differs-from-native.md` (via `docmgr doc add`), related files with
  `docmgr doc relate`.

### Why
- The perf-map route gives exact function and block boundaries without patching wazero; the alternatives were
  editing a copy of the module (`wazevoapi.PrintMachineCodeHexPerFunction` is a `const`) or scanning
  `/proc/self/maps` for anonymous executable mappings without boundaries.

### What worked
- Source and code agree. Per stencil point in jacobi2d, wazero executes about 67 instructions with 7 taken branches;
  native-novec executes 10 with 1. That is 5.55 ns against 0.99 ns per point in the baseline.
- matmul: two checks per element (the store to `C[i][j]` reuses the load's check through the known-safe-bound
  cache); its initialization's `% 17` becomes a `div` with a zero check, and the divisor goes through a stack slot.
- fib: prologue with frame pointer, stack check (taken `ja`), `push %rdx`, contexts spilled to `0x4(%rsp)` and
  `0xc(%rsp)`; the loop is 17 instructions per iteration against native's 6.

### What didn't work
- `ttmp/.../scripts/03-wazero-disasm.sh jacobi2d …/disasm` →
  `panic: open /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/wasm-bench/ttmp/apps/wasm/bench/out/jacobi2d.wasm: no such file or directory`.
  The repo root was computed with five `..` instead of six. Fixed with `git -C "$here" rev-parse --show-toplevel`.
- `llvm-objdump -d out/jacobi2d.wasm` decodes the real `bench_run`, then prints a second `bench_run` whose locals are
  hundreds of `invalid_type` (246 KB of output). On `out/quicksort.wasm` it ran for more than two minutes at about
  70 % CPU and was stopped (the Bash call timed out at 120 s and moved to the background; `TaskStop`). I listed
  function names with a small reader of the `name` section instead (scratchpad `wasm-names.mjs`).
- Cleaning up that process with `pkill -f "llvm-objdump -d out/quicksort.wasm"` killed my own shell, whose command
  line contained the pattern: `Exit code 144`. Nothing else was affected; the next command showed no `llvm-objdump`
  left running.
- `perf record` is not possible: `/proc/sys/kernel/perf_event_paranoid` is `4`. Instruction counts are static.
- Not confirmed: why wazero does not fuse the loop compare with its branch (`setne; movzbq; test; jne`). Its
  `MatchInstrOneOf` refuses the `icmp`, but seeing why needs the SSA printer, a source change.

### What I learned
- wazevo's SSA optimizer is minimal by design (dead blocks, redundant phis, nops, DCE, layout). It relies on the
  producer having optimized the Wasm. The gap to native is therefore in the backend and the memory model, not in
  missing high-level optimizations of the C code, which clang has done.
- clang 18's wasm puts each address in an `i32.add` and uses `offset=0`, because the offset immediate is unsigned
  and non-wrapping. Our compiler sees the same input.
- Every module carried `memcpy`, `memmove` and `memset` even when unused: `bench.h` had marked them `used`, which
  the wasm linker honours. That is harmless for call times; Step 6 removes it.

### What was tricky to build
- Telling the producer's choices from wazero's. The wasm listing shows what clang gave wazero (address adds, the
  value carried in a local); everything beyond that in the x86 listing is wazero's (checks, reloads, spills,
  rematerialized constants).

### What warrants a second pair of eyes
- The reference doc's instruction attribution for jacobi2d (25 check, 2 reload, 2 constant, 5 zero-extend, 4 spill
  reloads, out of about 67) is counted by hand from one listing.

### What should be done in the future
- Phase 2: an option to emit explicit bounds checks in our x86-64 backend, so that the suite can time ours with and
  without them (`--extra ours=… --extra ours-checked=…`) and split the gain into memory design and code generation.

### Code review instructions
- `reference/01-how-wazero-s-amd64-code-differs-from-native.md`.
- Reproduce: `node apps/wasm/bench/build.ts`, then
  `ttmp/.../scripts/03-wazero-disasm.sh jacobi2d /tmp/x` and read `/tmp/x/jacobi2d/3_*_bench_run.wazero.s`.

### Technical details
- The perf map's names are `[i/N]function:::::Lk` per block. The probe groups them by function and takes the lowest
  address and the highest end.

## Step 6: Smaller modules, a second baseline, and fib's noise

This step removed the `used` attribute from `bench.h`'s `memcpy`/`memmove`/`memset`, so the modules carry them only
where clang calls them. It then ran the whole suite again: that is the baseline for the current sources, and a
reproducibility check of the first. The two runs agree (wazero 2.16× then 2.21× native; 1.955× then 1.966×
native-novec), except fib under wazero (2.33×, then 2.86×). A small experiment showed that fib's noise comes in
phases within a process and is not Go's asynchronous preemption.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep the committed baseline consistent with the sources, and say how reproducible it is.
**Inferred user intent:** A baseline later phases can trust.
**Commit (code):** d5c8c45 — "CTK-006: how wazero's amd64 code differs from native (design section 7)" (Step 5);
this step's commit follows this entry.

### What I did
- `bench.h`: `__attribute__((visibility("hidden"), used))` → `__attribute__((visibility("hidden")))` on the three
  functions, and a comment saying why.
- `node apps/wasm/bench/build.ts`: all self-tests pass. A reader of the `name` section (scratchpad
  `wasm-names.mjs`) shows the modules shrank by 600–800 bytes (fib 1142 → 357 bytes). matmul and sieve keep `memset`
  and nbody keeps `memcpy`; the others keep none.
- Checked the README's claim about clang's wasm features from the `target_features` section: `+mutable-globals`,
  `+sign-ext`, nothing else.
- `node apps/wasm/bench/run.ts` again (load average 1.61 → 1.49; 7.4 minutes; exit 0) →
  `results/2026-12-05-f-2.json` and `.md`.
- Compared the runs per benchmark. Wrote `scripts/04-fib-wazero-variance.sh`: 15 calls of fib under wazero, with
  the default runtime and with `GODEBUG=asyncpreemptoff=1`.
- README: "Baseline results" now shows the second run, compares the two, and explains fib; the reference doc notes
  the second run.

### Why
- The first baseline's modules carried unused functions. The hot code is the same, but phase 1's front end and phase
  2's backend will read these modules, and smaller is easier to debug.

### What worked
- Every checksum is identical across the two runs.
- Geometric means, run 1 → run 2:
  - native-novec / native: 1.103 → 1.126;
  - wazero / native: 2.156 → 2.214;
  - wazero / native-novec: 1.955 → 1.966;
  - interpreter / native: 111.0 → 106.5.
- wazero's compile time for fib dropped from 0.9 ms to 0.2 ms with the dead functions gone.

### What didn't work
- fib under wazero is not reproducible to 5 %. Times of the 9 calls:
  - run 1: `1149 1144 1148 1153 1293 1426 1427 1461 1292`;
  - run 2: `1244 1301 1764 1740 1551 1358 1371 1934 1786`;
  - native in the same runs: 550–565 and 538–554.
- First hypothesis: the stack moves between calls and the 8-byte spills at `0x4(%rsp)` and `0xc(%rsp)` sometimes
  split cache lines. Refuted by reading: `callEngine.init` (`call_engine.go`, line 112) allocates a 10 KiB stack
  once, and calls reuse it.
- Second hypothesis: Go's asynchronous preemption signals. `04-fib-wazero-variance.sh` (load average 0.85):
  - default: `median 1122 ms; calls: 1115 1125 1113 1146 1127 1118 1103 1122 1116 1148 1122 1120 1137 1146 1209`;
  - `asyncpreemptoff`: `median 1142 ms; calls: 1130 1137 1131 1139 1147 1142 1128 1134 1136 1333 1515 1403 1322 1362 1423`.

  Not preemption: the slow phase appears with preemption off and is absent in a default run. It looks like
  interference from other load on the machine, to which wazero's call-heavy code is more sensitive than native's.
  Calm, fib under wazero is about 2.0–2.05× native.

### What I learned
- The suite reproduces at the level of geometric means (±3 %) on a shared machine; single ratios below about 5 %
  apart are noise, and fib under wazero is noisier still.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Which run is "the baseline": the README shows run 2 (current sources); the reference doc quotes run 1's times and
  says that run 2 agrees.

### What should be done in the future
- Rerun the suite on a quiet machine (no other agents) before phase 3's comparisons, and consider more timed calls
  for fib.

### Code review instructions
- `git diff d5c8c45 -- apps/wasm/bench/src/bench.h apps/wasm/bench/README.md`.
- `node apps/wasm/bench/run.ts --render apps/wasm/bench/results/2026-12-05-f-2.json`.

### Technical details
- Per-benchmark ratios, run 1 → run 2 (wazero / native): fib 2.33 → 2.86, sieve 1.98 → 1.95, matmul 5.93 → 6.07,
  nbody 2.75 → 2.91, mandelbrot 1.18 → 1.22, fannkuch 1.65 → 1.66, sha256 2.13 → 2.10, chacha20 1.90 → 1.97,
  crc32 1.39 → 1.37, quicksort 1.54 → 1.50, xorshift64 0.99 → 1.00, jacobi2d 10.56 → 10.91,
  binary_trees 1.64 → 1.65.

## Step 7: The plug-in contract, checked end to end

This step checked the path phase 2 will use, in the scratchpad: a stand-in `fib.so`, which includes `src/fib.c` and
adds a `bench_init`, plus a copy of `out/xorshift64.so`, timed as an extra engine:
`node apps/wasm/bench/run.ts --only fib,xorshift64,crc32 --runs 3 --engines native,wazero-compiler --extra ours=<dir> --no-build --no-write`.
The `ours` column appears in all three tables with ratios to native and to wazero, the missing `crc32.so` is skipped
(`(no …/ours/crc32.so)`), and checksums are compared. Run directly, the driver called `bench_init` and reported it:
`"init_ns":1153`. Commit 6568baf is Step 6's.

### Evidence and commits
- Commits: ff227e2 (suite and first baseline), d5c8c45 (reference doc and disassembly probe), 6568baf (smaller
  modules, second baseline, fib noise). This step adds no code.
- `tsc -p apps/wasm/bench` passes; `git ls-files apps/wasm/bench` lists no `.wasm`, `.so`, `.o` or `out/` file.

### Noteworthy decisions or failures
- A transient: in that 3-call run, `ours` xorshift64, a byte-identical copy of the native object (`cmp` says
  identical), measured 798 ms against native's 494 ms. Rerun alone right after, it took 455–488 ms per call (two runs
  of 5). With 3 calls, one slow phase on the shared machine can move a median; the default of 9 is there for that.

### Remaining requirements and next action
- Phase 0 is done on this branch. For the main agent: phase 2 produces `<DIR>/<name>.so` per the README's contract
  and runs `run.ts --extra ours=<DIR>`. Rerun the baseline on a quiet machine before phase 3's comparisons.
