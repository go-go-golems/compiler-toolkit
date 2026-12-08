---
Title: 'Diary: vault report'
Ticket: CTK-012
Status: complete
Topics:
    - compiler
    - webassembly
    - aarch64
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The vault-report agent's diary: a project report on CTK-012 (the AArch64 backend, PR #12) for the go-go-parc vault."
LastUpdated: 2026-12-06T20:02:51.004869522-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report

## Step 1: Sources read, numbers recomputed, listings compiled locally

The coordinator asked for a textbook-style project report on CTK-012 in the go-go-parc vault. I read the ticket, both
diaries, the reference document, the scripts, the result files, PR #12 with its review, the a64 sources at the PR head,
and the Phase 2 and Phase 4 reports for style. Every table in the report is recomputed from the result files, and the
assembler listings are compiled here from the trees that were timed.

### Prompt Context
**User prompt (verbatim):** "Write a project report for the user's Obsidian vault (go-go-parc) about **CTK-012:
compiler-toolkit's AArch64 backend for its Wasm compiler**, run and measured on an NVIDIA GB10 (bling: Cortex-X925 and
A725 cores). It was merged as PR #12, including its review fix: v128 arguments at any slot offset in array entries, via
`slotLoad` with scaled, unscaled or materialized offsets." (the coordinator's brief; it continues with sources, style,
file names and rules)
**Assistant interpretation:** A vault report in the style of the Wasm phase reports, leading with speed against clang
on the GB10 and with coverage; numbers only from diaries, result files or commands I run; no commits, no remote
machines.
**Inferred user intent:** A durable account of the third backend next to the x86-64 and RV32 ones.
**Commit (code):** N/A (the coordinator commits)

### What I did
- Read: `index.md`, `tasks.md`, `changelog.md`, `reference/01-the-aarch64-backend.md`, `log/01-diary.md`,
  `log/02-diary-aarch64-backend.md`, `scripts/01`–`07`, `various/results/*`; `gh pr view 12 --json …` and the review
  comment 4819491259 through `gh api`; CTK-016 diary Steps 5 and 8 and CTK-015 diary 02 Step 3 (the AArch64 gates
  after the merge).
- `node scripts/06-combine-runs.ts` on `a1-run1`+`base-run1` and `s6-run1`+`s6-run2`: both tables identical to the
  diary's Steps 5 and 6.
- A scratch script over the same JSON: geometric means to three decimals (final: ours 1.150, ours-checked 1.167,
  ours+simd 1.146, native-novec 1.203, wazero 2.102; ours / native-novec 0.956; ours / wazero 0.547; first runs:
  ours 1.266, ours / native-novec 1.053) and run-to-run agreement (final runs: median |r1/r2 − 1| 0.02 %, 90th
  percentile 0.40 %, worst 7.10 % on jacobi2d ours-checked+simd).
- Listings: `git archive` of 93acc38 and 7240ab4 into the scratchpad (node_modules linked from the arm64 worktree),
  then `compileWasm(…, { target: 'a64' })` on the arm64 worktree's own `bench/out/*.wasm`. 7240ab4's jacobi2d loop is
  the diary's quoted loop exactly (`add w13, w2, w4; ldr d2, [x5, x13]; …; str d2, [x8, x13]`).

### What worked
- The recomputed tables match the diary; the compiled listing matches the diary's quotation.

### What didn't work
- N/A

### What I learned
- The merged tree (ae3a728) runs CTK-013's loop vectorizer for `target: 'a64'` too (`compile.ts` applies
  `vectorizeLoops` before selection for both targets). Counting NEON lines with the vectorizer on and off: jacobi2d 18
  vs 0, matmul 17 vs 0, sha256 11 vs 0, chacha20 1 vs 0, the other nine 0 vs 0. The PR text says the vectorizer "runs
  on x86-64 only"; the timed code (7240ab4) predates the merge, so the numbers are unaffected, but the merged AArch64
  code for those four benchmarks has not been timed.
- Before 7240ab4, jacobi2d's two sweeps cost 24 and 28 instructions per point (the diary's 26 is their mean); after,
  12 in both. x86-64's loop at 7240ab4 has 9.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The reference document lists the v class as 30 registers; `abi.ts` gives 31 (v0-v7, v16-v30, v8-v15) in functions
  without v128 values and 30 with them.

### What should be done in the future
- N/A

### Code review instructions
- N/A (no code)

### Technical details
- Scratch scripts: `listings/compile.ts`, `listings/vec-count.ts`, `stats.ts` in this session's scratchpad.

## Step 2: Figures, the report, and a verification pass against the code

I drew three figures from the result files, wrote the report, then reread it against the sources and the compiled
listings and corrected what did not hold. Nothing is committed; the coordinator commits the vault and this diary.

### Evidence and commits
- Report: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm on AArch64 - A Third Backend on an
  NVIDIA GB10 - Both Spec Suites, NEON for 236 SIMD Instructions, Hoisted Displacements and 1.15 Times Clang Against
  wazero's 2.10 - A Technical Deep Dive.md` (13,686 words with frontmatter; 9 wikilinks, all resolve).
- Figures in `_assets/`: `ctk-a64-ratios-vs-clang.png`, `ctk-a64-before-after-addressing.png`,
  `ctk-a64-geomeans.png`, drawn by a scratch `figures.py` from `s6-run1/2` and `a1-run1`+`base-run1` (smallest median
  per cell). Palette #257de0/#f47230/#00b894 passes `validate_palette.js`; its contrast WARN is met by the report's
  full tables and by distinct marker shapes.
- Extra checks run locally: 0f5bacb and 93acc38 give identical a64 text for the 13 scalar modules (both builds), as do
  7240ab4 and 7209250, and ae3a728 with `vectorize: false`; `hoistConstants` is not in 7240ab4's `compile.ts`;
  `native/bench.ts` vectorizes unless `--no-vectorize`; x86-64 `min`/`max`/`trunc_sat_s`/`swizzle`/`q15mulr` rules are
  8/9/8/3/4 instructions in `x64/simd.ts`.
- Commit: N/A.

### Noteworthy decisions or failures
- Title says "Wasm on AArch64", not "Phase 7": CTK-012 has its own phases A1–A5; phases 0–6 belong to CTK-006/007.
- Corrections after the reread (first draft was wrong): checked-build cost on x86-64 phase 2 is 22 % (1.52 vs 1.25),
  not 52 %; five outliers, not three; x86-64 SIMD column rewritten from `x64/simd.ts`; the main-merges were the
  coordinator's (`rerere`); array-entry limit is 511 stack words; the pipeline diagram no longer shows
  `hoistConstants` at 7240ab4; "first target faster than scalar native" dropped (RV32 got there in phase 6);
  `cbnz` loop compared with phase 2's three-instruction `lea/test/jne`; kbases in x5–x9 (five, store included);
  `ea` existed in A1, `kbase`/`eab` are new in 7240ab4; fib's speed no longer explained without evidence.
- `gh pr view 12 --comments` fails ("Projects (classic) is being deprecated"); `--json` and `gh api` work.
- The same-day SIMD/vectorizer report also covers CTK-012's NEON table; it is linked from `related` and section 9.

### Remaining requirements and next action
- Unverified here (from diaries only, bling not used): spec/npm-test counts on the GB10, corpus 3,370, `tools/bench
  check` 130/130, spill counts (chacha20 2→18→2, fannkuch 0→4→0), sha256 round 28→23, clang's 12 instructions per
  jacobi2d point, binary_trees' half-memory explanation.
- Next: the coordinator commits the report, figures and this diary.
