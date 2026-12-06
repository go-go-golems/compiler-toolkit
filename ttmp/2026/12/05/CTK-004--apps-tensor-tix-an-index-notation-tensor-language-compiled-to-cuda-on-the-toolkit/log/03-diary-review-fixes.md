---
Title: 'Diary: review fixes'
Ticket: CTK-004
Status: active
Topics:
    - compiler
    - typescript
    - tensor
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:31:15.255966856-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review fixes

The review findings on PR #2 (go-go-golems/compiler-toolkit), addressed by a subagent of the main agent. Steps are in
chronological order.

## Step 1: Reproduce the symbolic out-of-bounds read (finding 4814342132)

The Codex review of PR #2 has one finding, P2 on `apps/tensor/src/parser.ts:80`, "Reject symbolic index bounds that
are not proven safe". `checkBounds` computes, for each read, the lowest index and the excess of the highest index over
the axis (`excess = highest - extent`), and refuses the read only when one of them is a constant on the wrong side of
the axis. A bound that still contains a shape symbol is accepted without proof. This was a known gap, inherited from the
workbench and documented in the README ("The bounds check decides only when the distance ... is a constant"); the user
now asks for it to be closed.

I reproduced all three shapes of the gap with the CLI on the unchanged branch (`acfaae3`) and wrote a test that fails
on it.

### Prompt Context
**User prompt (verbatim):** "Ok In a separate subagent, address code review issues: https://github.com/go-go-golems/compiler-toolkit/pull/2 https://github.com/go-go-golems/compiler-toolkit/pull/3 https://github.com/go-go-golems/compiler-toolkit/pull/4"
and "make sure the subagents keep diaries as well."
**Assistant interpretation:** For each Codex finding on the three PRs, reproduce it, fix it with a test that fails
before the fix, run each app's gates, commit and push to the PR branch, and answer the review thread; keep one diary
per ticket. This diary is the one for PR #2 (CTK-004, branch `ctk-004/tensor`).
**Inferred user intent:** The three PRs become mergeable without known correctness gaps, with evidence for each fix.
**Commit (code):** N/A (reproduction only)

### What I did
- Read the finding: `gh api repos/go-go-golems/compiler-toolkit/pulls/2/comments` (comment id 4814342132, on
  `acfaae3`).
- Ran the reader's example and two variants through the CLI, in `apps/tensor`:
  ```
  echo 'fn f(x:f32[N]):f32[N]{y[i]=x[i]+x[2*i];return y;}' | node --conditions=ctk-source bin/tix.ts - --eval 'x=[1,2,3]'
  y: f32[3] = [2, 5, NaN]
  echo 'fn f(x:f32[N]):f32[N]{y[i]=x[i]+x[2*i];return y;}' | node --conditions=ctk-source bin/tix.ts - | grep -n 2LL
  90:  float v0 = __fadd_rn(t0[(i0)], t0[(2LL * i0)]);
  echo 'fn f(x:f32[N]):f32[N]{y[i]=x[i]+x[-i];return y;}' | node --conditions=ctk-source bin/tix.ts - --eval 'x=[1,2,3]'
  y: f32[3] = [2, NaN, NaN]
  printf 'fn f(x:f32[N],z:f32[M]):f32[M]{y[i]:f32[M]=x[i+0];return y;}' | node --conditions=ctk-source bin/tix.ts - --eval 'x=[1,2]' --eval 'z=[0,0,0,0]'
  y: f32[4] = [1, 2, NaN, NaN]
  ```
  All exit 0. The NaNs are the evaluator reading past the end of a `Float32Array`; the CUDA kernel reads
  `t0[(2LL * i0)]` with no guard, which is past the end of the device buffer.
- Measured how much existing material has a symbolic bound at all: a temporary `process.stderr.write` in
  `checkBounds` (reverted from a saved copy; `git status` clean afterwards), then every corpus program through
  `bin/tix.ts --print tix` (0 symbolic reads in all 7 files) and the app's tests (`TK_CHECKS=1 node --test
  test/*.test.ts`, 30/30 pass, 4 symbolic reads, all in `test/language.test.ts`):
  ```
  SYMBOLIC 1:45 lo={"constant":0,"terms":[]} excess={"constant":0,"terms":[["D",-1]]}
  SYMBOLIC 1:46 lo={"constant":0,"terms":[]} excess={"constant":0,"terms":[["D",-1]]}
  SYMBOLIC 1:47 lo={"constant":0,"terms":[]} excess={"constant":0,"terms":[["D",-1]]}
  SYMBOLIC 1:65 lo={"constant":1,"terms":[]} excess={"constant":1,"terms":[["D",-1]]}
  ```
- Added the test `a read whose bound depends on the shape symbols must be proven inside its axis` to
  `apps/tensor/test/language.test.ts`. On the unchanged parser it fails at its first case:
  ```
  node --conditions=ctk-source --test --test-name-pattern 'proven inside' test/language.test.ts
  ✖ a read whose bound depends on the shape symbols must be proven inside its axis (3.793764ms)
    AssertionError [ERR_ASSERTION]: Missing expected exception.
        at rejected (file:///.../apps/tensor/test/language.test.ts:81:12)
  ```

### Why
- The finding is real: the parser accepts reads that leave their tensor for some shape values, and both back ends
  then read memory that is not the tensor's.

### What worked
- The reproduction is exact; the corpus has no symbolic read, so the fix cannot change the corpus's IR or CUDA.

### What didn't work
- My first run of the new test, before saving the edit (the Edit tool refused because the file had not been read in
  this session), printed `ℹ tests 1 / ℹ pass 1`: with no test matching `--test-name-pattern`, node reports the file
  itself as one passing test. Not a real pass; the run after the edit fails as shown.
- `pgrep -fa 'bench/run.ts|bench-native|bench-wazero'` printed one line: its own shell, whose command line contains the
  pattern. No benchmark was running. Later checks use a bracketed pattern.

### What I learned
- An index can only name binders and constants (`affine(true)` refuses a shape symbol in an index), so a read's lowest
  value is symbolic only through a negative coefficient on a binder with a symbolic extent; it can never be proven
  non-negative.
- The 4 symbolic reads in the tests: `x[i,a,0]` and `x[i,0]` on an axis `D`, and `x[i,a,1]` on an axis `D`. Only the
  first is safe for every `D` (it runs only inside the loop over `a < D`). `x[i,0]` on `f32[1,D]` reads past the end
  when `D = 0`; `x[i,a,1]` on `f32[1,D,D]` does when `D = 1`.

### What was tricky to build
- N/A (reproduction only).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- See the fix step.

### Code review instructions
- `apps/tensor/src/parser.ts` `checkBounds`; the new test in `apps/tensor/test/language.test.ts`.

### Technical details
- `checkBounds` (before): `lo` = constant plus, for each negative coefficient `k` on binder `b`, `k*(extent(b)-1)`;
  `hi` likewise for the positive ones; `excess = hi - extent`; refuse iff `lo` is a constant `< 0` or `excess` a
  constant `>= 0`.

## Step 2: Prove symbolic bounds, refuse what cannot be proven

`checkBounds` now proves a symbolic bound instead of accepting it. The facts available when a read runs are that each
shape symbol is an input axis length (at least 0) and that every loop around the read runs (each binder's extent at
least 1); a small Fourier–Motzkin elimination in `affine.ts` refutes "bound below zero" against those facts. What it
cannot prove is refused with `Index not proven inside axis: ...`, because nothing checks a read at run time and the
CUDA kernels read without guards. The corpus has no symbolic read, so every accepted program compiles to the same IR
and CUDA as before; two test programs that really did read past their axis for some shape value were changed, and the
README paragraph that documented the gap now shows the refusal.

All gates pass. The GPU suite was not run, deliberately: the CUDA of every accepted program is unchanged, which the
byte-for-byte reference test against the workbench's units confirms.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix the finding: reject what cannot be proven safe, with a clear error; keep the
examples, README blocks and tests true, or change them deliberately.
**Inferred user intent:** Close the inherited gap rather than document it.
**Commit (code):** f2b4d7d — "apps/tensor: a read whose bound depends on the shape symbols must be proven inside its axis"

### What I did
- `apps/tensor/src/affine.ts`: `provenNonNegative(goal, facts)` (Fourier–Motzkin over the rationals; unproven on
  `Affine integer overflow` or past 4096 forms) and `signedText` (prints `2*N - 2`, `-N + 1` for messages; `text`, which
  fusion's reasons print, is unchanged).
- `apps/tensor/src/parser.ts` `checkBounds`: after the constant checks (unchanged, still `Index outside axis`), if
  `lo` or `excess` has a symbol, facts = each in-scope binder's `extent - 1` and each symbol involved; refuse unless
  `lo >= 0` and `-excess - 1 >= 0` are proven.
- `apps/tensor/test/language.test.ts`: the new test (Step 1) passes; two programs in `lexicographic reductions, explicit
  grouping and nested binder scope` changed (see What didn't work).
- `apps/tensor/README.md`: the paragraph "The bounds check decides only when ... accepted unchecked" replaced by one
  that states the rule and shows the refusal (its block now runs with `2>&1`); one sentence on a proven case.
  Regenerated with `node ttmp/2026/12/05/CTK-004--*/scripts/03-readme-outputs.ts --write`; the test-count block went
  from 30 to 31.
- `tasks.md`: task 11 ("Decide on the bounds-check gap ...") checked with `docmgr task check --ticket CTK-004 --id 11`
  and annotated.

### Why
- Refusing at compile time is the remedy the finding offers first and the one the task asks for. The alternative,
  checking the remaining constraints on the host before launching, would change the emitted CUDA, which
  `test/reference.test.ts` pins byte for byte to the workbench's output.
- Fourier–Motzkin rather than "every coefficient non-negative": the latter cannot use the loop facts, and it would
  refuse the safe `max(a) x[i,a,0]` on `f32[1,D,D]` (the index 0 on an axis `D` is inside whenever the loop over
  `a < D` runs). The systems are tiny (a few symbols, one fact per binder), so elimination is cheap.

### What worked
- The reproductions are refused, at the read's position:
  ```
  stdin:1:35: Index not proven inside axis: highest 2*N - 2, axis N      (x[2*i])
  stdin:1:35: Index not proven inside axis: lowest -N + 1                (x[-i])
  stdin:1:46: Index not proven inside axis: highest M - 1, axis N        (x[i+0], i < M)
  ```
  each with exit status 1.
- `cd apps/tensor && npm test`: `ℹ tests 31`, `ℹ pass 31`, `ℹ fail 0` (tsc check clean). This includes
  `test/reference.test.ts`: the CUDA, manifests and modules of all 7 corpus programs in every configuration are still the
  workbench's.
- Root `npm test`: toolkit `ℹ tests 33 / ℹ pass 33 / ℹ fail 0` twice (checks off, on); app `31 / 31 / 0`.
- README check: `node ttmp/2026/12/05/CTK-004--*/scripts/03-readme-outputs.ts` → `47 blocks, 0 not current (GPU
  blocks not run)`, exit 0.
- The toolkit was not touched, so its QuickJS check was not needed.

### What didn't work
- First run of the full language tests after the fix:
  ```
  ✖ lexicographic reductions, explicit grouping and nested binder scope (1.903914ms)
    Error: 1:65 Index not proven inside axis: highest 1, axis D
  ```
  The program `sum(a) x[i,a,0] + (sum(a) x[i,a,1])` on `x: f32[1,D,D]` reads `x[0,0,1]` when `D = 1`: a real
  overshoot the old check accepted. Changed the helper's type to `f32[1,D,2]` (same input `[1,2,2]`, same results).
  The same test's `max(D,D)-1+x[i,0]` on `f32[1,D]` reads past the end when `D = 0`; it is now
  `max(D,D)-1+(max(k) x[i,k])` (expected 3 → 6 on `[1,2,4]`), which keeps the point of the case: `max(D,D)` followed
  by `-` parses as the binary max.
- README check before regenerating: `exit=1`, two blocks not current (the gap example, now refused; the test count).

### What I learned
- The tests' symbolic reads were the only ones anywhere in the app's material, and two of the four were unsafe.

### What was tricky to build
- Choosing the facts. "Each binder's extent >= 1" is only true where the read runs, which is why it is a fact about
  the read and not about the shape; it is also what the old `lo`/`hi` computation already assumed when it used
  `extent - 1` as each binder's last value.

### What warrants a second pair of eyes
- The fact "every loop around the read runs" holds for the evaluator (each loop is separate) and for the kernels when
  the output shape's dimensions are not negative. Nothing checks shapes at run time: a statement shape such as `H-2`
  with `H = 1` is negative, and the host's `elements()` multiplies extents as `uint64_t`, so two negative dimensions
  give a positive thread count (read from the code, not run). That is a separate, pre-existing hole (conv2d's reads have
  constant bounds and are affected too); likewise inputs are not checked against declared non-plain dimensions such as
  `f32[N+1]`. Not changed here: closing it needs host-side checks, which change the emitted CUDA.

### What should be done in the future
- Host-side validation of input shapes against their declarations and of statement shapes (no negative extent), as a
  deliberate break from byte-equality with the workbench.

### Code review instructions
- `apps/tensor/src/affine.ts` `provenNonNegative`, `signedText`; `apps/tensor/src/parser.ts` `checkBounds`.
- `cd apps/tensor && npm test`; `node ttmp/2026/12/05/CTK-004--*/scripts/03-readme-outputs.ts`.

### Technical details
- Goal `g >= 0` is proven iff `{facts >= 0} ∪ {-1 - g >= 0}` has no rational solution: for each variable, every pair
  (positive coefficient `p`, negative `q`) becomes `(-k_q) * p + k_p * q`; after the last variable, a negative
  constant is the contradiction.
- Example: `x[i+0]` with `x: f32[2*N]`, `i < N`: `excess = -N - 1`, goal `N >= 0`, a fact. Proven.

## Step 3: Push and reply

The branch was pushed as a plain fast-forward, and the review thread was answered with what was wrong, what changed,
the commit and the test.

### Evidence and commits
- `git push`: `acfaae3..dbd16b5  ctk-004/tensor -> ctk-004/tensor` (f2b4d7d the fix, dbd16b5 this diary's Steps 1-2).
- Reply to comment 4814342132: https://github.com/go-go-golems/compiler-toolkit/pull/2#discussion_r4814708404

### Noteworthy decisions or failures
- The GPU suite was not run (Step 2): the generated CUDA of every accepted program is unchanged.

### Remaining requirements and next action
- The trial merge of #2 → #3 → #4 on `origin/main` happens after the other two PRs are fixed; its result is recorded
  in the Typed ticket's review-fixes diary (CTK-005), with a pointer here if it touches this branch.

## Step 4: Trial merge of #2 → #3 → #4

The updated branches were merged in order onto `origin/main` (`77ed3c7`) in a scratch worktree (not pushed). The
known conflicts (between #2 and #3: `packages/toolkit/test/more.test.ts`, the guide's RuleSet table and
`package-lock.json`; for #4, the lock) were resolved by the recorded rerere resolutions. Regenerating the lock with
`npm install --package-lock-only` changed nothing. `npm ci` and the root `npm test` passed: toolkit 36/36 twice,
query 36/36 and 4/4, tensor 31/31, typed 35/35. The details, and one failure of mine (the root tests ran during
another agent's benchmark run), are in CTK-005's `log/05-diary-review-fixes.md`, Step 4.

### Evidence and commits
- Scratch merge commits `ac28e73` (tensor), `4cc31ef` (query), `456f585` (typed), on top of `77ed3c7`; not pushed.

### Noteworthy decisions or failures
- See CTK-005's review-fixes diary, Step 4.

### Remaining requirements and next action
- None for this PR; it is ready for the merge in order #2 → #3 → #4.
