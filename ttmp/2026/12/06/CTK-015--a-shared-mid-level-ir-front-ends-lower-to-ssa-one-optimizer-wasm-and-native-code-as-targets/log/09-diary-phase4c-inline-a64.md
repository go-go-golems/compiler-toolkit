---
Title: 'Diary: phase 4c inline and AArch64'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T13:06:47.264156663-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 4c inline and AArch64

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-07 - Entry Title

<!-- Log entry content -->

## 2026-12-07 - Entry Title

<!-- Previous log entry -->

## Step 1: The brief, the reading, and two baseline runs (uu and bling) of cd43b1d

The coordinator gave me items 4 and 3 of the phase 4c design (AArch64 timing first, then honouring `always_inline`),
in the worktree `compiler-toolkit-wt/p4c-inline-a64`, branch `ctk-015-4c/inline-a64` from main cd43b1d. Two other
agents work on the vectorizer and on RV32 rematerialization at the same time. I copied the 4c design doc from the
workbench worktree into this ticket's `design-doc/`, created this diary (docmgr named it `09-diary-phase-4c-inline-and-
aarch64.md`; renamed to the brief's `09-diary-phase4c-inline-a64.md`), and started two timed runs of the unchanged tree:
the kernels and the real-world programs on uu (the "before" for always_inline), and the kernels on bling (item 4).

### Prompt Context
**User prompt (verbatim):** "can you write up 4c with this too, in case it's not there yet? - vectorization, which is
the rest of the gap on sieve, matmul and jacobi2d; - the spills after promotion; - AArch64 timing." Then: "ok, schedule
all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code review
comments."
**Assistant interpretation:** the coordinator's brief for this agent, abridged: "Your part is **items 4 and 3 of the
design: AArch64 timing first, then honouring `always_inline`**. … Time the 13 kernels for ctk-c and clang→wasm32→ours
against clang native `-O2`, with the same rounds/median protocol as uu's p4b-k5. … Investigate briefly any kernel whose
AArch64 ratio is far from its x86-64 ratio … Fix it only if it's small and clearly in the AArch64 emitter. …
`always_inline`: ctk-c records `__attribute__((always_inline))` like `noinline` … as `meta.alwaysInline` … mid's inliner
inlines an always_inline callee regardless of its size. It refuses recursion through always_inline, and has a
total-growth limit that logs when hit. … Measure zstd: callgrind … against 1,999,726,344 before … timing on uu … against
6.66× clang before. Re-time the 13 kernels and the real-world programs on uu. … Don't push, open a PR or merge."
**Inferred user intent:** a measured AArch64 baseline for phase 4c, and zstd's 6.66× gap closed by honouring the
attribute zstd relies on.
**Commit (code):** N/A

### What I did
- Read AGENTS.md ("Gates", "How much to run"), the 4c design, phase 4b's diary and `various/mid4b-timing/p4b-k5.md`
  (config: 3 rounds, 9 calls after 1 warm-up, builds clang, ours, ctkc, ours-base, ctkc-base), CTK-023's Step 7,
  tools/bench's README and `uu.sh`, CTK-012's bling scripts (01, 04: the timing protocol) and the bling memory.
- `npm install` in the worktree (exit 0).
- uu, detached: `scripts/16-uu-bench-detached.sh start . p4c-ia-base p4c-ia-b0 --workloads kernels,programs --builds
  clang,ours,ctkc --rounds 3 --work /home/manuel/ctk-uu/results/p4c-ia-b0-work` (pid 2353035). Its objects stay in that
  work directory for later `--extra` comparisons.
- New script `scripts/24-bling-bench-detached.sh`: the AArch64 twin of script 16. It copies the worktree to
  `~/ctk-arm64/NAME`, builds on the A725 cores 0-3, then times under CTK-012's protocol (`~/ctk-arm64/.timing.lock`,
  waits for a 1-minute load below 1.5 and a free GPU lock, `taskset -c 7` on an X925, state before and after).
- bling, detached: `scripts/24-bling-bench-detached.sh start . p4c-a64 p4c-a64-k1 --builds clang,ours,ctkc --rounds 3`
  (pid 239111).

### Why
- The same rounds and medians as p4b-k5, so the AArch64 table compares with x86-64's directly; a fresh uu run of the
  base so that always_inline's effect is measured against the same day's machine.

### What worked
- Both runs started; `tools/bench` on an AArch64 host times our AArch64 backend with no change.

### What didn't work
- N/A

### What I learned
- tools/bench's `host` engine has no bling wrapper (uu.sh and timed.sh are uu's); CTK-012's protocol lived in
  ticket scripts for the old runner. Script 24 carries it over to tools/bench.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `scripts/24-bling-bench-detached.sh`.

### Technical details
- Results come back with `24-bling-bench-detached.sh fetch LABEL DIR` / `16-uu-bench-detached.sh fetch LABEL DIR`.

## Step 2: AArch64 kernels on bling — 1.072 (ours) and 1.149 (ctk-c); matmul is the outlier, and it is the `lsl` of an element index in the vector loop

Run p4c-a64-k1 (commit cd43b1d, 3 rounds, X925 cpu 7 at 3.9 GHz, governor performance, load 0.25 before; no cell
noisy, every result correct): clang→wasm32→ours 1.072× clang native -O2, ctk-c 1.149×. The x86-64 numbers of p4b-k5
were 1.114 and 1.120. Every kernel is within a few percent of its x86-64 ratio or better, except ctk-c's matmul: 2.63
on AArch64 against 1.54 on x86-64 (575 ms against clang's 219; ours 305). Five short experiments on bling narrowed it
to the vector loop's address arithmetic.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** time the kernels on AArch64 and look into a kernel whose ratio is far from x86-64's.
**Inferred user intent:** know whether phase 4b's gains hold on the second native target.
**Commit (code):** N/A

### What I did
- Fetched p4c-a64-k1 into `various/mid4c-timing/`.
- Read ctk-c's AArch64 `matmul.s` on bling: the j loop is vectorized (`ldr q`, `fmul v.2d`, `fadd v.2d`, unrolled 8×),
  behind a runtime bounds test (`cmp x16, x27`, x27 the memory size from `__ctkw_ctx+8`).
- Experiments, each `bench.ts run --no-build --workloads matmul` under the same lock, load test and `taskset -c 7`, in
  a copy `~/ctk-arm64/p4c-a64x` (results `various/mid4c-timing/p4c-a64-x{1..5}.md`), the original object as `--extra`:
  - x1, the arrays `aligned(16)` (B was at 0x80408, 8 mod 16): 574 ms against 575. Not alignment.
  - x2, the arrays `aligned(4096)` (C − B ≡ 0 mod 4096, no 4K aliasing between the row of C stored and the row of B
    loaded): 578 against 575. Not aliasing.
  - x3, the assembler edited to always take the vector path (`b` for the guard's `cbnz`) and to never take it (`nop`):
    576 and 1178. The vector path is what runs.
  - x4, the two loads of each iteration in ours' order (B first): 574. Not the order.
  - x5, the vector loop's induction kept in bytes (`add w10, w10, #16`, compare with 2048) instead of an element index
    shifted every iteration (`lsl w10, w2, #3`, then two adds): **337 ms** against 575 (ours: 305).

### Why
- matmul is the only kernel whose AArch64 ratio is far from x86-64's; the brief asks for a brief look and a fix only if
  small and in the AArch64 emitter.

### What worked
- Hand-edited assembler, linked with the runtime as `compileToSo` links (`cc -shared … -lctkwasm`), and timed as an
  `--extra` build: a quick way to test a code-generation hypothesis on bling without perf.

### What didn't work
- perf is not allowed on bling (`perf_event_paranoid` 4) and there is no valgrind there, so the investigation is by
  experiment, not by profile.

### What I learned
- ctk-c's matmul loop indexes by element (`j << 3`); clang's wasm32 module arrives with a byte offset that steps by 16.
  On x86-64 the scale folds into the addressing mode (`[base + j*8]`), so the shape costs nothing there. On AArch64
  a `q` load can only scale its index by 16, so the emitter computes `lsl` plus two adds per iteration, and on the
  X925 that costs 1.7× the whole kernel.
- So this is not an AArch64 emitter fix: it is the induction variable's form in the vectorized loop (strength
  reduction to a byte offset, or the vectorizer stepping a byte index), which is design item 1.4 ("ctk-c's loop shapes:
  … index with `i << 3` instead of bytes") and the vectorizer agent's file. I left it alone and report it.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The x5 edit is by hand; its checksum matched (every cell's result equals clang's).

### What should be done in the future
- The vectorized loop (and sr generally) should step a byte offset, not shift an element index each iteration; on
  AArch64 that is worth 575 → ~337 ms on matmul alone.

### Code review instructions
- `various/mid4c-timing/p4c-a64-k1.md`; the experiments `p4c-a64-x1..x5.md`.

### Technical details
- The guard of the vector path: `movz x16, #0xc10; movk x16, #0x10, lsl #16; add x16, x16, x6; cmp x16, x27; cset
  w9, ls` (end of C's row within memory) and the same for B's row; `cbnz w8, .L__ctkw_f1_29` enters the vector loop.
