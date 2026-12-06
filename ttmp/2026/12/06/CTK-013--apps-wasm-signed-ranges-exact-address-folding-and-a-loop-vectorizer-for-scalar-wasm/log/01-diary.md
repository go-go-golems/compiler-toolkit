---
Title: Diary
Ticket: CTK-013
Status: active
Topics:
    - compiler
    - webassembly
    - simd
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T11:17:51.733186478-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

# Diary (coordinator)

## Step 1: Why jacobi2d is slow, and the ticket for signed ranges and a vectorizer

The user asked why jacobi2d is so much slower than the other benchmarks on x86-64, then whether our backend could
vectorize, then what the range analysis I proposed entails. I read the machine code to answer. This ticket holds the
work that came out of it: signed ranges with exact address folding first, then a loop vectorizer for scalar Wasm.

### Prompt Context
**User prompts (verbatim):** "why is jacobi2d so much slower than the rest?"; "could our wasm backend do the
vectorization?"; "what does the range analysis  entail?"; "start and we'll figure out the merge, it can't be that bad, right?"
**Assistant interpretation:** Start an agent on the range extension (then the vectorizer) on its own branch, and
keep the merge with the AArch64 branch (CTK-012) simple.
**Inferred user intent:** Close the gap to native on vectorizable loops, for clang's scalar modules and for ctk-c's
output, which has no SIMD.
**Commit (code):** N/A

### What I did
- Compared the inner loops (CTK-009's runs, `apps/wasm/bench/out/`):
  - **native clang -O2:** 24 instructions per 4 points, two SSE2 vectors per iteration, loads folded into `addpd`,
    neighbours by `shufpd`;
  - **ours on the `-msimd128` module:** 23 instructions per 2 points. Six of them are 32-bit `lea`s for addresses. The
    constant 0.2 is reloaded each iteration of the first sweep, and there is one register copy;
  - **clang's Wasm IR (`npm run wasm -- ir bench/out/jacobi2d.simd.wasm bench_run`):** every neighbour address is
    `i32.add(row + counter, K)` with the counter running from −4080 to 0 in steps of 16, one vector per iteration.
- Read `opt/ranges.ts` and `x64/select.ts` (`memOperand`). The fold needs the unsigned range of `row + counter`, and
  that sum wraps as unsigned, so the range is unknown and nothing folds.

### What worked
- The numbers line up. jacobi2d's gap is mostly vectorization: native without vectorization takes 2.07×, ours on the
  scalar module 2.10×. On the SIMD module the rest of the gap is per-point instruction count (11.5 against 6).

### What didn't work
N/A

### What I learned
- The same range failure costs the checked build. jacobi2d with SIMD takes 2.03× checked against 1.70× unchecked,
  since `opt/checks.ts` cannot find the loop's largest address.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- Merge with `ctk-012/arm64`. The rule for the agent: `Ranges.of()` and the existing exports keep their meaning;
  everything new is added beside them.

### What should be done in the future
- After the merge, AArch64 can use the signed ranges directly, with `[xN, wM, sxtw]` addressing.

### Code review instructions
N/A

### Technical details
- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/vec`, branch `ctk-013/vec` from `ctk-009/simd` at 6e2c1e7.
