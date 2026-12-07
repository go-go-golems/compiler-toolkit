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

## Step 3: always_inline reaches mid's inliner — and zstd never spelled it for ctk-c, because ctk-c does not define `__GNUC__`

ctk-c parsed `__attribute__((always_inline))` and dropped it; `__has_attribute(always_inline)` (and
`__always_inline__`) already answered 1. Now sema records it, the lowering sets `meta.alwaysInline`, and mid's
inliner copies such a callee whatever its size, refusing recursion and capping a caller's growth, reporting both as ctk-c
warnings. Then the surprise: zstd's `FORCE_INLINE_ATTR` is `__attribute__((always_inline))` only `#if
defined(__GNUC__) || defined(__IAR_SYSTEMS_ICC__)`, and ctk-c defines neither, so `ZSTD_RowFindBestMatch` reached ctk-c
as plain `static inline` and the change alone does nothing for zstd. A one-line port patch gives zstd the attribute;
with it, callgrind counts 5.6 % fewer instructions. The big lever turned out to be `__GNUC__` itself (2.3×).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** honour always_inline in ctk-c and mid; test it; measure zstd.
**Inferred user intent:** close zstd's 6.66× gap where it comes from.
**Commit (code):** fbc69d4 — "always_inline reaches mid's inliner (meta.alwaysInline); zstd's FORCE_INLINE_ATTR under
ctk-c"

### What I did
- ctk-c: `FnAttrs.alwaysInline` (tast.ts), set by `symAttrs` for `always_inline` in any spelling and on any declaration
  (sema.ts), `fnv.meta.alwaysInline` (lower.ts), as afdb82f did for noinline.
- mid (`opt/inline.ts`): a non-self call of an always_inline callee skips the size limit (`maxCallee`) and the
  caller's normal growth limit (`maxCaller`, 4000 values); instead the caller may grow to `MAX_ALWAYS_CALLER` (40000)
  values by such copies. A recursive callee (in a cycle of the call graph) is never copied. Either refusal goes to
  `InlineOptions.log` once per callee and reason; `InlineStats` counts `always` and `alwaysRefused`.
- The report path: mid's sources have no `console` (`npm test` in packages/mid failed its `check`: `src/opt/inline.ts
  (190,43): error TS2584: Cannot find name 'console'`), so `OptOptions.log` carries it from optimizeMid to the inliner,
  and ctk-c's `compileProgram` adds each message to its `warnings` (the CLI prints them).
- Tests, each checked to fail without the change (inline.ts or the lowering line put back):
  - packages/mid `opt.test.ts`: "an always_inline callee is copied whatever its size; a recursive one is not, and is
    reported once" (without: `actual: [ 1, 2, 2 ], expected: [ 2, 2 ]`); "copies of always_inline callees stop where the
    caller would grow past maxAlwaysCaller, reported" (without: `actual: 3, expected: 1`).
  - apps/c `compile.test.ts`: "always_inline reaches the optimizer: a callee too large to inline otherwise is copied
    into its callers" (two spellings, one on a declaration; without the lowering line: `actual: [ 'forced', 'plain',
    'forced' ]`), and "always_inline on a recursive function: its calls stay calls, with a warning".
  - apps/wasm `rv32-legalize.test.ts`: two `deepEqual`s of `InlineStats` get the new fields.
- zstd: `ctk-c -E` of `lib/compress/zstd_lazy.c` shows `static inline size_t ZSTD_RowFindBestMatch(` with no
  attribute. `MEM_STATIC` is `static __inline` under every compiler (a hint, not always_inline: clang inlines
  `ZSTD_count` by its cost model).
- The port patch `apps/c/realworld/zstd/ctkc-force-inline.patch`: `#if defined(__GNUC__) ||
  defined(__IAR_SYSTEMS_ICC__) || defined(__ctk_c__)` for FORCE_INLINE_ATTR only, with a note in the manifest. The
  extraction becomes `zstd-1.6.0-patched-711ef05399f9`.
- callgrind, `zbench 1024 1`, laptop, every run printing the same `crc32 546d622d; level 1 207292 fb09c12c; level 3
  200514 d262f877; level 9 183618 20a95be8`:

  | build | instructions | vs base |
  |---|--:|--:|
  | ctk-c, cd43b1d (base) | 1,999,725,978 | 1.000 |
  | ctk-c, always_inline honoured, patch | 1,888,644,439 | 0.944 |
  | ctk-c, `-D__GNUC__=4` (experiment), always_inline not honoured | 858,910,638 | 0.430 |
  | ctk-c, `-D__GNUC__=4` (experiment), always_inline honoured | 746,434,282 | 0.373 |
  | clang → wasm32 → ours | 606,592,888 | 0.303 |
  | clang -O2 native | 424,748,908 | 0.212 |

  The `__GNUC__` builds were made with the define added to the manifest for the build only (then restored), with
  `--baseline ctkc` so that no shared native build was touched.
- Script 25 (`25-callgrind-names.py`) names callgrind's addresses: nm's `__ctkw_f<i>`, the .mid's `names.$map` (or
  a .wasm's name section for `ours`). Top of the profiles: base `ZSTD_RowFindBestMatch` 662.7M, `ZSTD_count` 153.4M,
  `ZSTD_hashPtrSalted` 97.5M, `ZSTD_row_getMatchMask` 73.8M; with always_inline `ZSTD_RowFindBestMatch_noDict_5_4`
  810.3M (the three helpers' cost moved into it; `ZSTD_count` still a call, 153.4M); with `__GNUC__` as well 305.3M
  and `ZSTD_count` 14.7M; ours 263.3M (count inlined).

### Why
- The brief: always_inline as `noinline` was done, tested, and measured on zstd.
- The patch rather than a define: a define of FORCE_INLINE_ATTR is overwritten by compiler.h's own `#define`, and
  defining `__GNUC__` for zstd alone would also reach gcc's and clang's builds (and glibc's headers in them).

### What worked
- The attribute path end to end; the growth limit never hit in zstd (the only report is a recursion, below).

### What didn't work
- always_inline alone does not move zstd (0 % without the patch, 5.6 % with it): the design's premise ("mid's inliner
  never sees always_inline") was right, but the larger cause of the gap is elsewhere.

### What I learned
- CTK-023's "606,593,439 in clang's" was the clang → wasm32 → ours build (606,592,888 here), not clang native (425M).
- zstd is written for `__GNUC__`: without it, `ZSTD_memcpy` is a call of `memcpy` instead of `__builtin_memcpy`
  (every `MEM_read32/64`), the bit scans are software fallbacks instead of `__builtin_ctzll`, `LIKELY`/`PREFETCH` are
  empty, and FORCE_INLINE_ATTR is empty. Defining `__GNUC__` takes zstd from 2.00G to 0.86G instructions, more than
  anything in the inliner could. Whether ctk-c should define `__GNUC__` (clang does, as 4.2.1) is a corpus-wide
  question: CTK-018 already flagged it for musl's headers ("Not defining `__GNUC__` while musl's headers expect it: a
  corpus-wide question beyond this ticket").
- zstd's `FSE_readNCount_body` is always_inline and indirectly recursive (it calls `FSE_readNCount` for a header
  shorter than 8 bytes): ctk-c now warns `inline: always_inline function FSE_readNCount_body not inlined: it is
  recursive`. clang inlines it into its two wrappers and keeps the cycle through a call; ours keeps all calls.

### What was tricky to build
- Keeping a warning out of a library that has no console: the message travels as data (OptOptions.log → ctk-c's
  warnings), the inliner's default is to drop it.

### What warrants a second pair of eyes
- MAX_ALWAYS_CALLER = 40000 values is a guess (10× the normal caller limit). zstd's .so grew from 364,872 to 959,728
  bytes with the patch.
- Refusing every call of an always_inline function in a call-graph cycle is stricter than clang, which inlines
  across a cycle except into itself.

### What should be done in the future
- Decide whether ctk-c defines `__GNUC__` (and `__GNUC_MINOR__`, `__GNUC_PATCHLEVEL__`), with the full gate and the
  ladder: for zstd it is worth 2.3×, and SQLite's `SQLITE_INLINE`, musl's headers and others branch on it too.

### Code review instructions
- `packages/mid/src/opt/inline.ts` (the loop over call sites in `inlineCalls`), `opt/util.ts` (`OptOptions.log`),
  `opt/pipeline.ts`, `apps/c/src/index.ts` (warnings), `sema/sema.ts`, `lower/lower.ts`; the tests named above;
  `apps/c/realworld/zstd/ctkc-force-inline.patch`.
- `node --conditions=ctk-source --test --test-name-pattern=always_inline test/opt.test.ts` in packages/mid, and the
  same pattern on `test/compile.test.ts` in apps/c.

### Technical details
- callgrind: `valgrind --tool=callgrind --callgrind-out-file=OUT apps/c/out/native/ctkc-wasi --dir D
  WORK/programs/zstd/zbench/ctkc.so zbench 1024 1`; names: `python3 -I scripts/25-callgrind-names.py OUT SO MID`.
- Builds: `node --conditions=ctk-source --stack-size=4000 tools/bench/bench.ts build --workloads zstd/zbench --builds
  ctkc --work /tmp/p4c-ia/<variant>`.
