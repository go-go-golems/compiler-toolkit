---
Title: 'Diary: phase 3 report'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The vault report on phase 3 of CTK-006 (the optimizer): sources read, listings regenerated, the note written and committed to the go-go-parc vault"
LastUpdated: 2026-12-06T01:04:39.459609433-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 3 report

The diary of the agent that wrote the Obsidian vault report on phase 3 of CTK-006, the optimizer. It worked in the
worktree `compiler-toolkit-wt/wasm` (branch `ctk-006/wasm`, PR #5) and changed no code. Steps are in chronological
order. The coordinator's diary is `01-diary.md`; phase 3's own diary is `04-diary-phase-3-optimizer.md`.

## Step 1: Sources read, listings regenerated

I read the two skills (obsidian-vault-writing, textbook-authoring), the phase 2 vault report in full (8,650 words, the
model), phase 3's diary (Steps 1–12), the coordinator's Steps 5–7, and the phase 3 code and tests. Then I rebuilt the
benchmarks' assembler to read the hot loops before and after phase 3. The worktree's `bench/out/ours*/*.s` were still
phase 2's, so they served as the "before" side; nothing was timed.

### Prompt Context
**User prompt (verbatim), as relayed by the coordinator:** "After each phase, write a detailed project report for the
obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
Commit and push the bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** Write the phase 3 report in the phase 2 report's form (about 8,600 words, the same
frontmatter), explain every phase 3 optimization from first principles with real listings, report the measurements
with their noise, rank what remains, commit only the note to the vault and push it; keep this diary and commit only
it on `ctk-006/wasm`, without pushing.
**Inferred user intent:** A durable, readable account of how the compiler got from 1.25× to 1.11× native, and of why
each change is exact.
**Commit (code):** N/A (no code changed)

### What I did
- Read: `04-diary-phase-3-optimizer.md` (all), `01-diary.md` Steps 5–7, `src/opt/{checks,ranges,unroll,clone,index}.ts`,
  `src/backend/{compile,legalize}.ts`, `src/backend/x64/{select,fold,module,emit,ir}.ts` (the parts phase 3 changed),
  `src/backend/common/{slots,layout}.ts`, `test/{fold,checks,unroll}.test.ts` (headers and cases), the results
  `2026-12-05-f-4.md`, `2026-12-05-f-5.md`, `2026-12-06-f.md`, and `git show --stat` of 566774e, 831c58a, d3d0798,
  58d5795, 633c5f6, 278b121, fa698a0 (plus the `ir.ts` diff of 566774e for the two new ops).
- Found that this worktree's `apps/wasm/bench/out/ours{,-checked}/*.s` were dated 2026-12-05 22:34:24–25, the
  coordinator's phase 2 spot-check rebuild; `ours/jacobi2d.s` has phase 2's `lea r9d, [r10 + 2102280]`. Copied both
  directories (the `.s` files) to my scratch directory as the phase 2 baseline.
- Waited for the timing marker and the timing processes (none at 01:01:48, load 4.62), then
  `npm run bench:build -w apps/wasm` (01:01:53–01:01:54, every module built; `bench/out/` is ignored by git), and
  copied the new `.s` files as the phase 3 side.
- `node --conditions=ctk-source ttmp/.../scripts/07-hot-loops.ts --min 8 <p2>/ours <p3>/ours` for the counts; then
  read the loops directly: jacobi2d's stencil (both builds), matmul's summation and i-k-j loops, chacha20's double
  round and back edge, sha256's rounds, sieve's marking loop (both builds).

### Why
- The report needs listings of the same loops before and after; the diary has counts but few full listings.

### What worked
- The regenerated loops match the diary's counts: jacobi2d's stencil 20 instructions per two points (10 per point),
  matmul's summation loop 6 per copy plus `cmp`/`jne` once per 8 copies (6.25), sha256's rounds 154 per four rounds,
  chacha20's frame 208 bytes (240 before) with the back-edge block before the header.

### What didn't work
- `07-hot-loops.ts` pairs the loops of two builds by position, so unrolled loops are paired with the wrong partner in
  its side-by-side output. Not a bug for its purpose; I read the loops in the listings instead.

### What I learned
- In the checked build's versioned jacobi2d, the preheader evaluates `mem.inbounds` twice: once into `r8`
  (`setbe r8b; movzx r8d, r8b`, never read) and once as the fused branch `brinb` (`lea; cmp; jbe`). The x64 op
  `inbounds` has `effect: true` (`x64/ir.ts`), so dead-code elimination keeps it after the branch fusion. Four
  instructions per loop entry, not per iteration; recorded in the report as an observation.
- matmul's i-k-j loop now has `movaps xmm1, xmm0; mulsd xmm1, [m]` for each multiply: with the load folded into
  `mulsd`, the loop-invariant operand is the tied one and must be copied. The instruction count of the multiply is
  the same as phase 2's `movsd xmm0, [m]; mulsd xmm0, xmm2`; the gain in that loop is the folded add and addresses.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A (no code)

### Technical details
- Baseline and phase 3 listings: scratch directories `p2/ours*`, `p3/ours*` (not kept in the repository).

## Step 2: The report written, checked against the sources, committed to the vault

I wrote the note, reran the ticket's `08-check-counts.ts` for the static check counts, printed jacobi2d's IR after
`checkOpt` for a real IR listing of a versioned loop, and checked several claims against the code and the listings
before committing. The vault commit is `291e1e5`, pushed to `go-go-golems/go-go-parc` main.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Finish the note, commit only it to the vault, push; record the commit here.
**Inferred user intent:** See Step 1.
**Commit (code):** N/A (vault commit `291e1e5` — "Project report: compiler-toolkit Wasm phase 3, the optimizer (CTK-006)")

### What I did
- `node --conditions=ctk-source ttmp/.../scripts/08-check-counts.ts apps/wasm/bench/out/*.wasm` (static counts of
  `mem.check`, `mem.checks`, `mem.inbounds` before and after `checkOpt`, no unrolling), and the same with `--print`
  on `jacobi2d.wasm` for the IR of loop8/loop9/loop9.v.
- `cmp` of the phase 2 and phase 3 `.s` files: fib and xorshift64 are byte-identical in both builds, which the report
  uses as a noise reference (fib 653 → 581 ms on identical code).
- Counted the `r14` pinning per checked benchmark (`mov r14, QWORD PTR [rip + __ctkw_ctx + 8]`): every benchmark
  with checks pins it in at least one function except chacha20.
- Read `bench/src/jacobi2d.c` to describe the stencil correctly (a 5-point average; the carried value is the point
  itself, loaded as the previous point's right neighbour). My first draft called it the left neighbour; corrected
  before the commit.
- First draft was 12,858 words (`wc -w`; the phase 2 report is 8,650 by the same count); rewrote it tighter to
  11,306. The brief's list of required topics is longer than phase 2's, and the listings add about 1,150 words.
- Vault: `git status` (two untracked files under `Research/2026/11/26/` that are not mine, left alone), `git add` of
  the note only, commit, `git push`: `e132da7..291e1e5  main -> main`.

### Why
- The static counts in the phase 3 diary's Step 2 have ambiguous entries ("sieve 17 → 14 + 1"); the script's labels
  remove the ambiguity.

### What worked
- The push went through on the first try.

### What didn't work
- N/A

### What I learned
- Inconsistencies in the sources, recorded in the report:
  - Phase 3 diary Step 3 attributes binary_trees' checked regression (1.31 against 1.04 in table f-5) to "its
    versioned loops", but `08-check-counts.ts` gives binary_trees 0 `mem.inbounds`, and the final checked
    `binary_trees.s` has no `setbe` (every versioned preheader keeps one, see Step 1): no binary_trees loop is
    versioned.
  - Phase 3 diary Step 10 says the checked sha256 rounds have "two spill accesses per 4 rounds" at 40.5 instructions
    per round against 38.5 plain; the regenerated checked listing has 8 stack accesses per 4 rounds (2 per round),
    which matches the +2 instructions per round.
  - crc32's 0.80× native in the final table comes from a slow native run (636 ms against 495 ms in f-4 and 500 ms for
    native-novec); against native-novec ours is 1.01.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- My inferences in the report's section 15 (RV32): the 32-bit formulation of the merged check's fast test, and that a
  32-bit `membase + x + k` makes the constant fold exact without a range proof if RV32 forms addresses that way.

### What should be done in the future
- The dead `inbounds` in versioned preheaders (four instructions per loop entry) could be removed by letting DCE
  drop an `inbounds` whose use was fused into `brinb`.

### Code review instructions
- Read the note: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm Phase 3 - The Optimizer -
  … - A Technical Deep Dive.md`.

### Technical details
- Note sections: 1 Where phase 3 sits; 2 One loop through phase 3; 3 Making the passes checkable; 4 Bounds checks
  (4.1–4.6); 5 The range analysis (5.1–5.3); 6 Folding address arithmetic; 7 Folding loads into arithmetic; 8 One
  spill slot for a loop parameter and its argument; 9 Back-edge copies before the loop header; 10 Stored constants
  as immediates; 11 Unrolling counted loops (11.1–11.3); 12 Validation; 13 The results; 14 What remains; 15 What
  carries over to the RV32 backend; 16 The toolkit after phase 3; open questions, next steps, key points, files.
