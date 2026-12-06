---
Title: 'Diary: rv32'
Ticket: CTK-014
Status: active
Topics:
    - compilers
    - performance
    - llvm
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/backend/rv32/nativ.ts
      Note: Native induction values; constant-start rule that keeps quicksort's base adds
    - Path: repo://ttmp/2026/12/06/CTK-014--our-gaps-with-upstream-llvm-what-each-optimization-is-worth-on-our-benchmarks-and-what-to-improve/scripts/30-rv32-gap3.ts
      Note: Builds and runs (a) clang riscv32, (b) clang wasm32 + our RV32 backend, (c) ctk-c + our RV32 backend on the P4 cycle model; per-pc profiles
    - Path: repo://ttmp/2026/12/06/CTK-014--our-gaps-with-upstream-llvm-what-each-optimization-is-worth-on-our-benchmarks-and-what-to-improve/scripts/31-rv32-gap3-table.py
      Note: Tables of rv32-gap3.md from the JSON
    - Path: repo://ttmp/2026/12/06/CTK-014--our-gaps-with-upstream-llvm-what-each-optimization-is-worth-on-our-benchmarks-and-what-to-improve/various/rv32-gap3.json
      Note: Per kernel and engine cycles, instret, events, checksums
    - Path: repo://ttmp/2026/12/06/CTK-014--our-gaps-with-upstream-llvm-what-each-optimization-is-worth-on-our-benchmarks-and-what-to-improve/various/rv32-gap3.md
      Note: Gap 3 report
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T16:14:50.085227067-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: rv32

The diary of the CTK-014 subagent for gap 3 (role: rv32): our RV32 backend's code against clang -O2's own riscv32
code, on packages/rv32's P4 cycle model. Worktree `compiler-toolkit-wt/gaps`, branch `ctk-014/gaps`, shared with the
CTK-014 lead; my files are `scripts/30-39`, `various/rv32-*` and this diary. Steps are in chronological order.

## Step 1: The assignment, and how (b) and (c) run on the model today

The CTK-014 lead handed me gap 3. For the 13 kernels of `apps/wasm/bench/src/*.c` at the P4 model sizes (the board's
n over 8, as CTK-008's model table), measure P4 cycle-model cycles of (a) clang-18 -O2 `--target=riscv32
-march=rv32imafc` native code, (b) clang -O2 → wasm32 → our RV32 backend, and (c) ctk-c → wasm32 → our RV32 backend,
with the same memory placement and the same f64 helper costs on both sides, and the checksums of (a) equal to (b)'s.
Before writing anything I read how (b) and (c) are run today.

### Prompt Context
**User prompt (verbatim):** "then a new ticket to inspect our gaps with upstream llvm and whch optimizations would
help or could be improved"; the coordinator's brief for this part: "RV32 for the P4: our RV32 backend against clang
-O2 `--target=riscv32 -march=rv32imafc`, counted on the P4 cycle model (packages/rv32/src/cycles/model.ts). Do this
one last, and only if the comparison is practical; first check how clang's riscv32 output could run on our
emulator."
**Assistant interpretation:** Make clang's native riscv32 code run on the same Machine + CycleModel(P4_V1) as our
backend's images, with the same placement classes and f64 helper costs, and report per benchmark the cycles of
(a), (b), (c), the ratios, and for losses of (b) over 10 % the event classes and instruction counts.
**Inferred user intent:** Know how far our RV32 code generator is from LLVM's own riscv32 backend, and why, so that
CTK-014's ranked list of improvements covers the RV32 backend too.
**Commit (code):** N/A (the lead commits my files)

### What I did
- Read CTK-007 `scripts/81-model-bench.ts` (the model runner), CTK-008 `scripts/20-bench-images.ts` (ctk-c and clang
  images) and `25-model-table.py`, CTK-008 diary 04 Step 6 (the command lines: `81-model-bench.ts --img-dir DIR/clang
  --div 8 --jobs 3 --rom-f64 …/rom-f64-cycles.json`), `apps/wasm/bench/p4.ts`, `apps/wasm/bench/build.ts`,
  `apps/wasm/src/backend/rv32/{emu,rom-f64,helpers-lib}.ts`, `packages/rv32/src/cycles/{model,memsys,p4-v1}.ts`.
- Checked the tools: `clang --version` is Ubuntu clang 18.1.3 and `clang --print-targets` lists riscv32. There is no
  `ld.lld`, `ld.lld-18` or `wasm-ld` on the laptop; rust-lld (rustup 1.90.0) is there, and is what `p4.ts wasm-build`
  links the wasm modules with (`findRustLld`). `rust-lld -flavor gnu` is an ld.lld.
- A first compile of matmul for riscv32 (`clang --target=riscv32 -march=rv32imafc -mabi=ilp32f -O2 -nostdlib
  -fno-math-errno -Wall -Wextra -Werror -DN=96 -c`) works; its undefined symbols are `__floatunsidf`, `__muldf3`,
  `__adddf3`, all in the helper library.

### Why
- The comparison is only about code quality if both sides run on the same model with the same placement and the same
  costs for everything that is not compiled code (the f64 helpers).

### What worked
- How (b)/(c) run today (81-model-bench.ts): `EmuRuntime({ checks: false, layout: BOARD_LAYOUT })` with
  `BOARD_LAYOUT = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] }`; so code in PSRAM
  at 0x4b000000, the linear memory (all C data, and clang's shadow stack) in PSRAM at 0x48000000, the native stack in
  SRAM (0x4ff40000 + 256 KiB, sp = 0x4ff7fff0 at entry), contexts and global cells in SRAM (0x4ff00000), the helper
  library (libgcc, newlib libm from riscv32-esp-elf-gcc 14.2, ilp32f) at 0x40800000 (flash). `CycleModel(rt.m,
  P4_V1)`, and `stubF64Helpers(cm, rom-f64-cycles.json)` replaces 13 f64 helpers (add, sub, mul, div, sqrt, the
  comparisons, floatsidf, floatunsidf) by host hooks at the board's measured cost. One warm-up call at n = 1 (when
  n > 1), then the measured call at n; counters are differences of `cm.counters()`.
- The images of (b) come from `apps/wasm/p4/build/wasm/NAME.wasm` (`p4.ts wasm-build`: `clang --target=wasm32 -O2
  -nostdlib -Wall -Wextra -Werror -D… -c`, then `rust-lld -flavor wasm --no-entry --export=bench_run`), not built in
  this worktree; wasm-build also needs wamrc, so I build the modules myself with the same flags.

### What didn't work
- N/A

### What I learned
- The model's flash costs (`i.flash`, `d.flash`) are 0 in P4_V1, so helper code that is not stubbed (e.g.
  `__fixdfsi`) costs only its instructions and data accesses, the same on both sides.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- P4_V1: L1 I 16 KiB 4-way, L1 D 64 KiB 2-way, L2 256 KiB 8-way, 64-byte lines; load-use 1, mul-use 1; br.mis 3.657,
  br.nobtb 2, jalr 3.453, ret.miss 4.14; d.l2 8.2, d.psram 154.4, i.l2 12.2, i.psram 164.2; hazards are charged by
  their real stall (the `hz.*` cost entries are not used).

## Step 2: Clang's riscv32 code on the model: script 30, and a first run on fib

Making (a) run turned out simple. Clang compiles each benchmark to a relocatable object; rust-lld, used as ld.lld
(`-flavor gnu`), links it with a five-line linker script (`.text` at 0x4b000000, `.rodata`/`.data`/`.bss` at
0x48000400, which is where wasm-ld puts a clang module's data in the linear memory) and `--defsym` for every symbol
of the helper library, so clang's calls to `__muldf3` & co. land on the same addresses that our images call and
that `stubF64Helpers` hooks. The script loads the ELF's PT_LOAD segments into a packages/rv32 `Machine` with the
helper library and the SRAM stack of the board map, and calls `bench_run` with `CycleModel.call(entry, [n], { sp })`.
The first benchmark, fib, gives equal checksums for all three engines, and our backend beats clang native.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the (a) path and a runner that treats (a), (b), (c) alike.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (the lead commits)

### What I did
- Wrote `scripts/30-rv32-gap3.ts`: builds the three engines' code per benchmark into `--build DIR` (objects, ELF,
  modules, images, and for b/c the code bytes and symbols for listings), runs each (benchmark, engine) in a worker
  process (as CTK-007's script 81 does) and writes one JSON with cycles, instret, the model's events and cycles per
  class, cache/predictor counters, and the Machine's instruction mix. `--prof NAME --engine E` prints a per-pc cycle
  profile of the measured call as listings of the hottest functions.
- Native flags: `--target=riscv32 -march=rv32imafc -mabi=ilp32f -O2 -nostdlib -fno-math-errno -Wall -Wextra
  -Werror` plus the P4 `-D` sizes. `-mabi=ilp32f` because the helper library and our backend use ilp32f (clang's
  default for rv32imafc is ilp32; for doubles the two are the same, both pass them in integer register pairs).
  `-fno-math-errno` as the x86-64 native build (`nativeCflags`), so `__builtin_sqrt` is a plain `sqrt` call, as the
  wasm `f64.sqrt` that our backend turns into a call of the library's `sqrt`.
- `node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --out …/t-fib.json --only fib --build …/build`.
- `--prof fib --engine a` and `--engine b`.

### Why
- Loading the ELF myself avoids a linker step that turns it into an image of ours; the Machine maps regions, so the
  PT_LOAD segments go where the linker put them.

### What worked
- fib, n = 6: (a) 58.38 Mcycles, 53.96 Minstret; (b) 37.07 Mcycles, 34.55 Minstret; (c) 40.35 Mcycles, 31.15
  Minstret; all checksums 0x9204c5d6.
- My clang wasm modules (built in the script with `wasmCflags`/`wasmLdflags`) are byte-identical to the c worktree's
  `apps/wasm/p4/build/wasm/*.wasm` (`p4.ts wasm-build`, manifest: clang 18.1.3, rust-lld LLD 20.1.5), all 13 (`cmp`).
- The native objects need only stubbed helpers: jacobi2d `__adddf3 __divdf3 __floatunsidf __muldf3`, mandelbrot
  `__adddf3 __floatunsidf __gtdf2 __muldf3 __subdf3`, matmul `__adddf3 __floatunsidf __muldf3`, nbody `__adddf3
  __divdf3 __muldf3 __subdf3 sqrt`; the other nine none (`llvm-nm-18 -u`). So no runtime piece is missing.

### What didn't work
- N/A

### What I learned
- Why (b) wins fib: our backend inlines `fib` into itself three levels deep (the listing of `f1` shows four nested
  loops of the accumulator form), so it makes about a quarter of the calls; clang's native fib is one level (the
  accumulator loop that LLVM's tail-recursion elimination makes of `fib(k-1) + fib(k-2)`) with a full prologue and
  epilogue (4 saves, 4 restores) on every call, leaves included. Clang does not inline a recursive function into
  itself at -O2.

### What was tricky to build
- Nothing yet; the one thing to watch is that `.text` is mapped `rx` and data `rw`, so a stray data access to code
  would fault rather than pass.

### What warrants a second pair of eyes
- The stack: (a)'s whole frame (spills and local arrays) is in SRAM, while clang's wasm keeps local arrays in its
  shadow stack in the linear memory (PSRAM). Engine `a-psram` (stack 64 KiB above .bss, as wasm-ld places the shadow
  stack) measures that difference.

### What should be done in the future
- N/A

### Code review instructions
- `scripts/30-rv32-gap3.ts`: `build`, `setupNative` (ELF load, map, stubs), `setupOurs` (as script 81), `runOne`.

### Technical details
- Host time per worker: fib (a) 10 s, (b)/(c) 25 s (EmuRuntime's runs are slower per instruction on the host).

## Step 3: The first full run: our backend is ahead of clang's generic riscv32 code on 12 of 13

All 13 benchmarks ran for (a), (b), (c) and the stack check `a-psram`; every checksum agrees (the script compares
each engine's with (b)'s and exits 0). The surprise is the direction: (b) takes 0.918 of (a)'s cycles (geomean), (c)
0.981. Only quicksort loses by more than 10 % (b/a 1.321). The stack's placement does not matter (a-psram/a = 1.0000
everywhere except binary_trees, 1.0002). The profiles say why (a) is weak: clang's generic riscv32 target neither
unrolls loops at run time nor schedules for an in-order core, while clang's wasm32 target does unroll (so module (b)
arrives unrolled) and our backend schedules for the P4's load-use delay; and in fannkuch clang's riscv32 backend
calls memcpy for a 36-byte copy, which is bench.h's byte loop.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Run the comparison, then explain the result before reporting it.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (the lead commits)

### What I did
- `node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --out ../various/rv32-gap3-raw.json --engines
  a,b,c,a-psram --jobs 3 --build …/scratchpad/build` (exit 0), then `31-rv32-gap3-table.py` on it. (That file was
  a first run; I moved it to the scratchpad, the final JSON comes from the run of Step 4.)
- Profiles (`--prof NAME --engine E`): crc32, quicksort, fannkuch for (a) and (b).
- `clang -S -emit-llvm` of fannkuch for both targets, `llvm-objdump-18 -d` of the ELFs for calls to `mem*`, a small
  decoder script (scratchpad) counting calls in the wasm modules.

### What worked
- Cycles, n/8 (Mcycles): fib a 58.38 b 37.07 c 40.35; sieve 1327.52 / 1356.17 / 1424.39; matmul 168.67 / 168.04 /
  174.40; nbody 38.10 / 38.30 / 38.40; mandelbrot 93.64 / 93.96 / 95.70; fannkuch 151.86 / 99.64 / 147.51; sha256
  44.77 / 39.58 / 40.79; chacha20 47.68 / 44.20 / 45.42; crc32 44.16 / 38.39 / 40.71; quicksort 38.16 / 50.40 /
  54.43; xorshift64 47.51 / 43.75 / 45.01; jacobi2d 55.00 / 56.63 / 56.93; binary_trees 615.16 / 533.02 / 556.89.
- quicksort, the one loser, by event group (b − a = 12.23 Mcycles): instructions +9.51 (78 %), load-use interlocks
  +2.24 (18 %), mispredictions +0.43 (4 %); conditional branches 11.68 M against 6.41 M. The listing: clang's
  `do i++; while (v[i] < pivot)` is 4 instructions (`lw a3,0(a2); addi a1,1; addi a2,4; bltu a3,a0`), ours is 6
  (`addi a0,1; addi a1,4; bgeu a1,s10 →trap; add a5,s11,a1; lw a4,0(a5); bltu a4,a3`): the bounds check and the
  add of the memory base, and the branch right after the load stalls a cycle. Same for the `j` loop and the
  insertion sort.
- crc32: module (b) arrives unrolled by two (clang's wasm32 TTI asks for partial and runtime unrolling), and our
  scheduler puts loads ahead of their uses; clang's riscv32 loop (`lbu a1,0(a3); xor a1,a2; …`) stalls on every byte.

### What didn't work
- `llvm-objdump-18 -d fannkuch.wasm | grep -c loop` hung past the 120 s tool timeout (moved to the background, I
  stopped it); I counted calls with the toolkit's wasm decoder instead.
- A first try of the variant flags in zsh: `clang $F -mtune=sifive-7-series …` failed with `error: unknown target
  triple 'riscv32 -march=rv32imafc -mabi=ilp32f -O2 -nostdlib -fno-math-errno -Wall -Wextra -Werror'` (zsh does not
  split `$F`); rerun under `bash -c`.

### What I learned
- fannkuch (a): 45.1 % of its cycles (68.41 of 151.86 M) are in `memcpy`, bench.h's byte loop. Both targets turn
  `for (i…) perm[i] = perm1[i]` into `llvm.memcpy(…, 36)`; the wasm32 backend expands it inline (the module has one
  function and no calls), the riscv32 backend calls `memcpy` because 9 word stores exceed its limit of 8
  (`MaxStoresPerMemcpy`). The other mem* calls of (a) (matmul and sha256 `memset`, nbody `memcpy`, sieve `memset`)
  have a counterpart in (b): those modules keep bench.h's function and call it.
- Clang's generic riscv32 tuning has no scheduling model and no runtime unrolling (RISCVTTIImpl falls back to the
  basic unrolling preferences unless the tune CPU sets `TuneNoDefaultUnroll`, as sifive-7-series does); the wasm32
  TTI sets Partial, Runtime, UpperBound and PartialThreshold = 30.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether (a) as briefed (generic tuning) is the right reference. I keep it as the primary column and add variants
  that isolate the two clang-side causes (Step 4).

### What should be done in the future
- N/A

### Code review instructions
- `30-rv32-gap3.ts --prof quicksort --engine a` and `--engine b` show the two loops side by side.

### Technical details
- quicksort profile (a): `bltu a3,a0` of the i loop 2.34 cycles per execution; (b): `bltu a4,a3` 3.31 (the
  load-use stall plus the same mispredictions).

## Step 4: Variants of (a) that isolate clang's side, and where (b) still loses

To tell our backend's merit from clang's target choices, script 30 got four more native engines, same sources and
placement, other clang flags: `a-unroll` (the wasm32 TTI's unrolling preferences by hand: `-mllvm -unroll-runtime
-mllvm -unroll-allow-partial -mllvm -unroll-partial-threshold=30`), `a-tune` (`-mtune=sifive-7-series`: an in-order
scheduling model, and RISC-V's own policy of partial and runtime unrolling of small call-free loops), `a-nobuiltin`
(`-fno-builtin`: no loop becomes a call of bench.h's byte-wise mem*), and `a-best` (`a-tune` plus `-fno-builtin`).
Against the fastest native engine per benchmark (a run without `a-best`), (b) takes 0.987 of the cycles (geomean);
only quicksort loses by more than 10 % (1.351); our wins on fib and binary_trees stand (recursive inlining).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make sure the ratios measure our backend, not clang's generic riscv32 tuning or a
harness artifact; then break down the losses.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (the lead commits)

### What I did
- Added the variants to `NATIVE` in script 30 and a variants table, a table of the f64 kernels (helper calls, hook
  share, ratios outside the hooks) and `--ref` to script 31.
- Runs: `30-rv32-gap3.ts --out ../various/rv32-gap3.json --engines a,b,c,a-psram,a-unroll,a-tune --jobs 3` (stopped
  by me at 27 of 78 workers to add `a-nobuiltin`), then the same with `a-nobuiltin` (91 rows, exit 0, checksums
  agree), then again with `a-best` (the final file; Step 5).
- Profiles: binary_trees (a) and (b), jacobi2d (a) and (b), quicksort (a-tune), sieve (a-tune) and (b).
- Read `apps/wasm/src/backend/rv32/nativ.ts` (native induction values) to see why quicksort's scan loops keep the
  base add.

### What worked
- Cycles of the variants (Mcycles; a / a-unroll / a-tune / a-nobuiltin): fib 58.38 / 82.76 / 58.38 / 58.38; sieve
  1327.52 / 1311.72 / 1299.06 / 1327.52; matmul 168.67 / 167.26 / 166.23 / 168.48; fannkuch 151.86 / 126.64 / 112.77 /
  96.76; sha256 44.77 / 44.74 / 39.14 / 44.78; crc32 44.16 / 38.13 / 36.61 / 44.16; quicksort 38.16 / 37.30 / 39.99 /
  38.16; xorshift64 47.51 / 46.25 / 44.07 / 47.51; binary_trees 615.16 / 614.81 / 655.55 / 615.16. b over the fastest
  per benchmark: fib 0.635, sieve 1.044, matmul 1.011, nbody 1.006, mandelbrot 1.009, fannkuch 1.030, sha256 1.011,
  chacha20 0.938, crc32 1.049, quicksort 1.351, xorshift64 0.993, jacobi2d 1.043, binary_trees 0.867; geomean 0.987.
- f64 kernels: the helper calls are the same count for (a) and (b) (matmul 1833985, nbody 320320, mandelbrot
  1130865, jacobi2d 594672; (c) nbody 320358), and the hooks are 85-89 % of (a)'s cycles. Outside the hooks b/a is
  matmul 0.975, nbody 1.049, mandelbrot 1.022, jacobi2d 1.248.
- binary_trees: (a)'s `bottom_up` is called 14.99 M times with a full frame each time and reloads and stores
  `arena_top` through `lui` + `lw`/`sw` per node; (b)'s `f1` is called 5.45 M times (our backend inlined it into
  itself), `check` likewise.

### What didn't work
- `a-unroll` makes fib worse (82.76 against 58.38): `-unroll-runtime` given by hand also unrolls loops with calls,
  which the wasm32 TTI excludes. It is a by-hand approximation of that TTI, no more.
- The first profile of binary_trees ran past the 120 s tool limit and finished in the background (exit 0).

### What I learned
- quicksort's scan loops keep `add a5,s11,a1` per access because `nativ.ts` only converts an induction value whose
  start is a constant when the loop has a bounds check (line 87: `if (x0.kind !== 'li' || …) return;`, the no-wrap
  argument of its header); quicksort's start is `i*4 + 1024`.
- sieve is PSRAM-bound in every engine (each `sb zero` in the marking loop costs about 60 cycles); the 4 % of b over
  a-tune is the loop's instructions (6 per store in (b), with the check and the base add, against a-tune's unrolled
  loop).

### What was tricky to build
- Keeping one JSON per complete run: a stopped run leaves no file, so every change of the engine list is a full
  rerun (about 15-20 minutes with 3 workers; binary_trees is 1-3 minutes per engine).

### What warrants a second pair of eyes
- The fastest-per-benchmark reference is optimistic (it picks the best of four flag sets per kernel); `a-best` is
  the single-configuration reference.

### What should be done in the future
- See Step 5's recommendations.

### Code review instructions
- `31-rv32-gap3-table.py various/rv32-gap3.json`; `--ref a-best` for the breakdown against the tuned clang.

### Technical details
- The far calls to the helpers (`auipc`+`jalr`, code at 0x4b000000, helpers at 0x40800000) cost 5.14 cycles per
  `jalr` in both engines (the model's `jalr` class, 3.45, plus retire and fetch).

## Step 5: The final run with `a-best`, the report, and the hand-off

The last full run adds `a-best` (`-mtune=sifive-7-series -fno-builtin`), one clang configuration that is tuned for an
in-order core and calls no byte-wise mem*. Against it (b) takes 0.986 of the cycles (geomean), and two kernels lose by
more than 10 %: quicksort 1.260 and fannkuch 1.152 (a-best unrolls fannkuch's flip loop by four and has no checks).
The rows of the engines the previous run also had are identical, value for value, so the model runs are
deterministic. I wrote `various/rv32-gap3.md` from script 31's tables, the profiles and the notes of Steps 2-4.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Finish the measurement, write the JSON and the report, hand the results to the lead.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (the lead commits `scripts/30-rv32-gap3.ts`, `scripts/31-rv32-gap3-table.py`,
`various/rv32-gap3.{json,md}` and this diary)

### What I did
- `node --conditions=ctk-source --stack-size=4000 30-rv32-gap3.ts --out ../various/rv32-gap3.json --engines
  a,b,c,a-psram,a-unroll,a-tune,a-nobuiltin,a-best --jobs 3 --build …/scratchpad/build`: 104 rows, exit 0,
  `checksums_agree: true`.
- Compared its rows with the previous run's (all engines but `a-best`): identical cycles, instret and checksums.
- `31-rv32-gap3-table.py ../various/rv32-gap3.json` (exit 0), and `--ref a-best --only-breakdown`.
- Profiles: fannkuch (a-best) and (b); per-instruction counts of quicksort (b) summed with awk (checks and base
  adds); the event mix of chacha20 and xorshift64 from the JSON.
- Cleaned the checksum gate in script 30 (it compared against (b) through a leftover variable) and re-ran fib and
  xorshift64 for a, b, c, a-best into the scratchpad: the same numbers as the JSON (exit 0).
- `docmgr doc relate` of my files to this diary.

### Why
- One reference that is a single clang configuration (a-best) is fairer than the per-kernel minimum over variants.

### What worked
- b/a-best per kernel: fib 0.635, sieve 1.045, matmul 1.011, nbody 1.005, mandelbrot 1.009, fannkuch 1.152, sha256
  1.011, chacha20 0.938, crc32 1.049, quicksort 1.260, xorshift64 0.993, jacobi2d 1.043, binary_trees 0.813;
  geomean 0.986. c/fastest geomean 1.063.
- quicksort (b): 5,291,885 executed bounds checks and 5,278,084 base adds (`add x, s11, y`) of 40,980,729
  instructions.
- fannkuch against a-best: +9.59 Mcycles of instructions (73 % of the gap), +3.49 mispredictions (26 %); branches
  20.03 M against 13.55 M, jumps 2.78 M against 0.54 M.

### What didn't work
- N/A

### What I learned
- Our flip loop in fannkuch is half native: `nativ.ts` carried the `i` side (constant start) as a native address,
  the `j` side (start `k*4 + 1120`) stays an offset with its base add, the same rule that keeps quicksort's.
- xorshift64 (a) stalls 2.50 M cycles on multiply results; (b) none (our scheduler); a-tune halves it.

### What was tricky to build
- Telling our backend's merit from clang's target choices: (b)'s module is unrolled by clang's wasm32 TTI, which the
  generic riscv32 target does not do, and clang's riscv32 backend calls the harness's byte memcpy where the wasm32
  backend expands the copy inline. Without the variants the headline (0.918) would credit our backend with both.

### What warrants a second pair of eyes
- The guard-region recommendation assumes a hardware fault could replace explicit checks on the P4 (PMP); I did not
  check its feasibility.
- `MaxStoresPerMemcpy` = 8 as the reason for fannkuch's memcpy call is LLVM's default as I remember it; the call
  itself is measured (`jal memcpy` in the ELF, 45.1 % of (a)'s cycles in the profile).

### What should be done in the future
- `nativ.ts` with a variable start checked once on the entry edge (quicksort −7 %, fannkuch some); `sched.ts`
  moving ALU instructions across trap-only checks into load shadows (quicksort up to −4 %); unrolling of small
  call-free loops in the backend or ctk-c (crc32, fannkuch, sieve; more for (c)).
- chacha20's win (fewer instructions, less than half the stores) is not analyzed.

### Code review instructions
- Start with `various/rv32-gap3.md` ("The answer", then the variants table); check the JSON's `meta`; rerun one
  kernel: `30-rv32-gap3.ts --out /tmp/x.json --only quicksort --engines a,b,c,a-best`.

### Technical details
- Final engine list and flags are in the JSON's `meta.native_variants`; clang 18.1.3, rust-lld LLD 20.1.5; the build
  directory used was the session scratchpad (the script's default is `$TMPDIR/ctk014-rv32`).
