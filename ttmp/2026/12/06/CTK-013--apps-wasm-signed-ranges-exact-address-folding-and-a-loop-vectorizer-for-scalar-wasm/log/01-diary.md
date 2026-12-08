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

## Step 2: PR #10 review: two recurrences on one value with different starts

The automated review on PR #10 found a wrong-code bug in the vectorizer. Two header parameters whose back edges pass the
same value x were normalized into one recurrence pack, and the vector loop started that pack from only one parameter's
entering value. The reviewer's example: from p = 1, q = 2, the loop x = A[i]; B[i] = p + q + x; p = x; q = x. I
reproduced it as a test, then made the vectorizer refuse such loops unless the parameters also enter with the same
value. The benchmark census is unchanged.

### Prompt Context
**User prompt (verbatim):** "address code review comments https://github.com/go-go-golems/compiler-toolkit/pull/10"
**Assistant interpretation:** Fix what the review on PR #10 found, with a test, and push the fix to the PR branch.
**Inferred user intent:** Merge #10 without a known wrong-code bug.
**Commit (code):** see the commit after this entry: "apps/wasm vectorize: refuse two recurrences on one value with different starts (PR #10 review)"

### What I did
- Read the one review comment (chatgpt-codex-connector, P1, on `apps/wasm/src/opt/vectorize.ts:530`).
- Added two functions to `apps/wasm/test/vectorize.test.ts`, with calls and expected verdicts:
  - `recur2` is the reviewer's case, 15 iterations, from p = 1 and q = 2;
  - `recur2s` is the same loop from p = q = 1 (`local.tee`, so both parameters enter with one value).
- Before the fix, the test failed in two ways:
  - `recur2` was "vectorized — 2 lanes, … 1 carried";
  - the differential check failed with `vectorize:54 assert_return: sum(8192) = [8868864], expected [8901632]`.
- The fix, in `plan()` after the recurrences are collected: for parameters with the same back-edge value, compare their
  arguments on every entering edge. If any differ, refuse with "two carried values from one value, with different
  starts".
- Documented the rule in the file's header comment and in the reference doc's §6.2.

### Why
- Refusing is the reviewer's second option and the smallest correct change. The first option, a recurrence identity per
  parameter, needs one carried v128 per parameter and touches the pack memo, the carried initialization and the
  remainder hand-off. No benchmark loop has this shape: the census does not change.
- Equal starts keep the merge: then p and q are the same value in every iteration, and `recur2s` checks it still
  vectorizes.

### What worked
- `node --conditions=ctk-source --test test/vectorize.test.ts` in apps/wasm, with `TK_CHECKS` off and on: pass 4, fail 0.
  This includes the differential check on the interpreter after `vectorize` and after `vectorize,unroll,bounds,checks`,
  and natively in both builds.
- `npx tsc --noEmit` in apps/wasm: clean.
- Census (`scripts/07-vectorize-census.ts`) on the benchmark modules:
  - scalar: 81 loops; 5 vectorized, 55 skipped, 21 refused. The same as before.
  - SIMD: 1 vectorized, as before.

### What didn't work
- My first census command passed a zsh scalar holding the file list, which zsh does not split:
  `ENOENT … path: 'apps/wasm/bench/out/binary_trees.wasm\n' + …`. Passing `$(ls …)` directly worked.

### What I learned
- The lane normalization (`p` at lane c → `x` at c - 1) erases which parameter a lane came from. Anything keyed on packs
  (the memo, `recParam`) can therefore only hold one parameter per x.

### What was tricky to build
- N/A (a legality check).

### What warrants a second pair of eyes
- With several entering edges (before `ensurePreheader`), the check compares the argument values edge by edge. Two
  parameters that enter equal but through different V objects are refused, which is conservative.

### What should be done in the future
- One recurrence per parameter, if a real loop ever needs it.

### Code review instructions
- `apps/wasm/src/opt/vectorize.ts`, in `plan()` after the `rec` loop.
- `apps/wasm/test/vectorize.test.ts`: `recur2` and `recur2s`.
- Run `cd apps/wasm && node --conditions=ctk-source --test test/vectorize.test.ts`.

### Technical details
- The review comment's id is 4819226368. The full gates on uu ran after the push; their result is in the next step.

## Step 3: Full gates on the review fix

The fix a46bb6e passed the full gates on uu (`27-pr5-review-gates-uu.sh vecfix`, run from the vec worktree), and
GitHub's CI on PR #10 is green again.

### Evidence and commits
- `npm test`: every workspace in both modes, 0 failures (11 runs).
- Spec suites: v1 18,830 and v2 52,811 passed, 0 failed, on interp, native, native `--checked`, rv32 and rv32-emu.
- c-testsuite: 216 / 217 / 217 (interp / native / rv32emu).
- GCC torture: 1,455 on interp, native and rv32emu.
- CI: test (22) and test (24) pass.

### Noteworthy decisions or failures
None.

### Remaining requirements and next action
The user merges PR #10. I have not replied to the review thread (that needs the user's yes).
