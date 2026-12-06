---
Title: 'Diary: review fixes'
Ticket: CTK-005
Status: active
Topics:
    - compiler
    - typescript
    - rv32
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:51:05.633195127-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review fixes

The review findings on PR #4 (go-go-golems/compiler-toolkit), addressed by a subagent of the main agent, and the trial
merge of the three PRs (#2, #3, #4) that closes that work. Steps are in chronological order.

## Step 1: Reproduce both miscompilations

The Codex review of PR #4 has two P1 findings, both possible miscompilations in `apps/typed/src/passes/basic.ts`.
Finding 4814423382 (line 486, `lvn`) says that when local value numbering puts a repeated subtree into a temporary,
the cached ancestor tree keeps its key but now reads the temporary. The cache is invalidated by "does the cached tree
read the local being set", so a later write to an original operand no longer forgets it. Finding 4814423386 (line
578, `bce`) says a bounds check is removed when the target block of the proving branch arm dominates the check. That
does not prove execution came through that arm: the other arm can flow into the same block.

Both reproduce on the unchanged branch (`409d6c2`), with the CLI and with two new tests in
`apps/typed/test/passes.test.ts` that fail.

### Prompt Context
**User prompt (verbatim):** "Ok In a separate subagent, address code review issues: https://github.com/go-go-golems/compiler-toolkit/pull/2 https://github.com/go-go-golems/compiler-toolkit/pull/3 https://github.com/go-go-golems/compiler-toolkit/pull/4"
and "make sure the subagents keep diaries as well."
**Assistant interpretation:** For each Codex finding on the three PRs, reproduce it, fix it with a test that fails
before the fix, run each app's gates, commit and push to the PR branch, and answer the review thread; keep one diary
per ticket. This diary is the one for PR #4 (CTK-005, branch `ctk-005/typed`), and it also records the trial merge.
**Inferred user intent:** The three PRs become mergeable without known correctness gaps, with evidence for each fix.
**Commit (code):** N/A (reproduction only)

### What I did
- Read the findings: `gh api repos/go-go-golems/compiler-toolkit/pulls/4/comments`.
- The reviewer's programs as files in the scratchpad (`lvn.typed`, `bce.typed`), through the CLI in `apps/typed`:
  ```
  node --conditions=ctk-source src/cli.ts .../lvn.typed -p r0 --run f 1 2      evaluator: 14  image: 14
  node --conditions=ctk-source src/cli.ts .../lvn.typed -p O2 --run f 1 2      evaluator: 12  image: 12
  node --conditions=ctk-source src/cli.ts .../lvn.typed -p speed --run f 1 2   evaluator: 14  image: 14
  node --conditions=ctk-source src/cli.ts .../bce.typed -p r0 --run f '[7]' 3
  evaluator: trap (checked address out of range)  (7 statements)
  image:     trap (ebreak)  (9 instructions)
  node --conditions=ctk-source src/cli.ts .../bce.typed -p O2 --run f '[7]' 3      evaluator: 1  image: 1
  ```
  `speed` and `checks` also give 1. In the O2 IR the branch is `br %10, b7(), b6()` and `b6` jumps to `b7`, which holds
  the read; the read became the unchecked `add %13, (shl %12, 1)`.
- A probe script (`/tmp/claude-1000/s/143966256292/scratchpad/typed/probe.ts`, not committed) over pipelines:
  ```
  lvn [] 14 / ["lvn"] 12 / "O2" 12 / "speed" 14 / "loops" 12
  bce [] trap / ["bce"] trap / ["cfg","bce"] 1 / "O2" 1 / "speed" 1 / "checks" 1
  safe O2|speed|checks g and s: check removed
  ```
  where `g` reads `a.charCodeAt(i)` inside `if (i < a.length)` and `s` is `while (i < a.length) { t = t +
  a.charCodeAt(i); i = i + 1; }`: the checks a fix must still remove.
- Two tests in `apps/typed/test/passes.test.ts`, failing on `409d6c2`:
  ```
  node --conditions=ctk-source --test --test-name-pattern 'lvn: a cached|bce: the edge' test/passes.test.ts
  ✖ lvn: a cached tree is forgotten when a local its first occurrence read is set, also after it was rewritten
    AssertionError [ERR_ASSERTION]: lvn
      actual: 12,
      expected: 14,
  ✖ bce: the edge that proved i < len must dominate the check, not only the block it leads to
    AssertionError [ERR_ASSERTION]: cfg,bce: f(a of length 1, 3)
      actual: false,
      expected: 'checked address out of range',
  ```

### Why
- Both are real miscompilations: O2 changes a result, and three pipelines remove a check that r0 needs, which turns a
  trap into an out-of-bounds read.

### What worked
- The reviewer's programs reproduce exactly. `speed` hides the LVN bug for this program (14) because earlier passes
  change its shape. The `loops` pipeline (which also runs `lvn`) shows it.

### What didn't work
- `--run f [7] 3` unquoted: zsh `(eval):1: no matches found: [7]`; quoted as `'[7]'`.
- `pgrep -fa '[b]ench/run.ts|[b]ench-native|[b]ench-wazero'` before the corpus baseline matched another agent's
  shell, whose command line contains that text in a grep (it was running `npm run golden` in another repository).
  `ps -eo pid,etime,comm,args` filtered to `node`/bench commands showed no timing run.

### What I learned
- The toolkit's `Block.preds` lists each predecessor block once, reachable or not; a `br` whose two targets are the
  same block is one predecessor.

### What was tricky to build
- N/A (reproduction only).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- See the fix steps.

### Code review instructions
- `apps/typed/src/passes/basic.ts` `lvn`, `bce`.

### Technical details
- LVN, step by step for the reviewer's program: `x = (c+b)+(c+b)` caches the outer sum K1 and the first `c+b`; the
  second `c+b` matches. Both become `get vn`, and `set vn = c+b` goes before the statement. The cached K1 tree is now
  `vn + vn`. `c = c + 1` forgets only the entries whose tree reads `c`, so K1 survives. `return (c+b)+(c+b)+x` then
  matches K1 and reuses the old sum.

## Step 2: lvn remembers what a cached tree read; bce needs the proving edge to dominate

Two small fixes in `apps/typed/src/passes/basic.ts`, committed separately. `lvn` now stores each cache entry with
the locals its tree read when it was cached, and a `set` forgets the entries whose recorded reads include that local.
A tree rewritten later (a repeat inside it became `get vn`) still has the value its key describes, so its validity
still depends on those original locals. `bce` now requires the proving *edge* to dominate the check
(`edgeDominates`). The edge's target must dominate the check, the branch's other arm must not go to the same block,
and every other predecessor of the target must be dominated by it (a loop back edge), so execution first enters the
target through that edge.

Both tests pass and every gate passes. The corpus is unchanged in size and speed: O2 and speed give the same image
bytes and the same instructions run as before, so the corpus lost no eliminated check and no value-numbered tree.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix both P1s with the failing tests from Step 1; run the Typed gates, including the
corpus with speed numbers before and after.
**Inferred user intent:** No miscompilation in O2/speed, at no cost to the optimizations that are correct.
**Commit (code):** 1efaa03 — "apps/typed: lvn forgets a cached tree when a local it read is set, also after the tree
was rewritten"; 64a85a0 — "apps/typed: bce needs the edge that proved i < len to dominate the check"

### What I did
- `lvn`: `seen: Map<string, { tree, reads }>`, with `reads = readsOf(v)` when the tree is first seen; invalidation
  uses `e.reads`.
- `bce`: `edgeDominates(d, t, k, b)`. It is false when the target is the entry block, when the target does not
  dominate `b`, or when another target of `t` is the same block. Otherwise every predecessor `p` of the target must
  satisfy `p === d || !S.idom.has(p)` (unreachable) `|| S.dominates(target, p)`. `proven` calls it in place of
  `S.dominates(arm, b)`. The doc comments and the header line for `bce` now say "edge".
- `apps/typed/README.md`: the two sentences on `bce` ("the dominating branch compared ...", "under a dominating
  `i < buf.length`") now describe the edge.
- Split into two commits: built the lvn-only state of `basic.ts` (HEAD plus the four lvn hunks) and of the test file
  (without the bce test), ran tsc and `test/passes.test.ts` on it (7/7), committed, then restored the validated full
  state and committed the rest.

### Why
- lvn: the reviewer's first remedy (track each key's original dependencies). It is simpler than finding and
  invalidating the ancestors of a rewritten subtree, and it is exact: a pure tree's value depends only on the locals
  its key names.
- bce: edge dominance, as the reviewer asks. Requiring a single predecessor would also be sound, but it would refuse a
  proving edge into a loop header, whose other predecessors are its back edges. The back-edge allowance is safe
  because the SSA names must match. If the index or the buffer changes in the loop, the target gets a phi and the name
  at the check differs.

### What worked
- `node --conditions=ctk-source --test --test-name-pattern 'lvn: a cached|bce: the edge' test/passes.test.ts`: 2/2.
- Probe after both fixes: `lvn` 14 under `[]`, `lvn`, O2, speed and `loops`. The reviewer's `bce` program traps under
  every pipeline. The safe `g` (guarded read) and `s` (`while (i < a.length)`) still lose their checks under O2,
  speed and checks.
- `cd apps/typed && npm test`: `ℹ tests 35 / ℹ pass 35 / ℹ fail 0` (6.5 s).
- `node ttmp/2026/12/05/CTK-005--*/scripts/11-readme-blocks.mjs apps/typed --check --quick`: `every block is current`,
  exit 0.
- Script 06 (`--passes lvn,bce --pipelines O2`, its default skip of candela and chess-search) on the old and the new
  `basic.ts`, with identical output both times. `lvn` changes 9 projects and `bce` 11; `O2  5077 IR values, 15076 image
  bytes`. The README's prose ("`lvn` changes two more projects and `bce` one more" than the workbench) still holds.
- `npm run test:corpus` (no benchmark running; checked with `ps` filtered to node/bench commands), before (409d6c2
  sources) and after:
  ```
  before and after, identical:
  r0: 51 projects, 18575 cases agree, 105 inconclusive, of 18680; 232968 image bytes, 11055555 instructions run
  O2: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 199340 image bytes, 10497692 instructions run
  speed: 51 projects, 18576 cases agree, 104 inconclusive, of 18680; 350704 image bytes, 7988972 instructions run
  ```
  51 `ok` lines both times; exit 0 both times; the after run took `wall 130.17 s`.
- Root `npm test`: toolkit `ℹ tests 32 / ℹ pass 32 / ℹ fail 0` twice; app `35 / 35 / 0`. The toolkit was not touched.

### What didn't work
- My first wait on the corpus run used `until grep -q "exit=" <task output>`, which matched the earlier line `bench
  check exit=1` and ended at once. Re-armed on `^exit=`.

### What I learned
- The corpus has no program of either shape: neither the stale-cache pattern nor a proving arm joined by the other arm
  occurs. That is why the numbers are identical, and why the corpus never caught either bug.

### What was tricky to build
- Making the edge rule both sound and no more conservative than needed (the loop back edges). The argument is in the
  doc comment of `edgeDominates`. Every predecessor of the target other than `d` is inside its dominance region, so
  any entry into the region from outside passes the edge (and so re-tests the condition). A redefinition of the index
  or buffer inside the region puts a phi at the target, which changes the SSA name that `nameOf` compares.

### What warrants a second pair of eyes
- `nameOf` follows copies through `set` definitions only; a phi name stops it. That is what makes the back-edge case
  safe, so a change to `nameOf` that looks through phis would break it.

### What should be done in the future
- N/A

### Code review instructions
- `apps/typed/src/passes/basic.ts`: `lvn` (`seen`), `bce` (`edgeDominates`, `proven`); the two tests at the end of
  `apps/typed/test/passes.test.ts`.
- `cd apps/typed && npm test && npm run test:corpus`; `node ttmp/2026/12/05/CTK-005--*/scripts/11-readme-blocks.mjs
  apps/typed --check --quick`.

### Technical details
- The reviewer's bce program after O2 (before the fix): `b4: ... br %10, b7(), b6()`, `b6: set x = 1; jump b7()`,
  `b7: ... add %13, (shl %12, 1) ... load16u +4`. Here `b7` dominates itself but has the predecessors `b4` and `b6`,
  and `b6` is not dominated by `b7`, so the edge `b4 → b7` does not dominate the read.

## Step 3: Push and replies

The branch was pushed as a plain fast-forward, and both review threads were answered.

### Evidence and commits
- `git push`: `409d6c2..ab4f442  ctk-005/typed -> ctk-005/typed` (1efaa03 lvn, 64a85a0 bce, ab4f442 this diary's
  Steps 1-2).
- Reply to 4814423382 (lvn): https://github.com/go-go-golems/compiler-toolkit/pull/4#discussion_r4814790313
- Reply to 4814423386 (bce): https://github.com/go-go-golems/compiler-toolkit/pull/4#discussion_r4814790386

### Noteworthy decisions or failures
- None in this step.

### Remaining requirements and next action
- The trial merge (Step 4).

## Step 4: Trial merge of #2 → #3 → #4 on origin/main

The three updated branches merge in the intended order onto `origin/main` (`77ed3c7`), with the recorded rerere
resolutions and no new conflict, and the merged tree passes `npm ci` and the root `npm test`. The scratch worktree
was not pushed.

One failure of mine: the benchmark check before `npm ci` / `npm test` found another agent's timing run, but my
command did not stop on it, so the root tests ran while that run was timing.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Check that the PRs, as updated, still merge in the order #2 → #3 → #4 with the known
resolutions, and that the result passes the tests.
**Inferred user intent:** The fixes do not make the planned merges harder.
**Commit (code):** N/A (scratch merges only, not pushed)

### What I did
- `git fetch origin`. Heads: `origin/main 77ed3c7`, `ctk-004/tensor 1c33d7d`, `ctk-003/query a08cb1c`,
  `ctk-005/typed ab4f442`. All three fork from `3bf3246`, which main contains.
- `git worktree add --detach /tmp/claude-1000/s/143966256292/scratchpad/trial origin/main`.
- `git merge --no-ff --no-edit origin/ctk-004/tensor`: clean (`ac28e73`).
- `git merge --no-ff --no-edit origin/ctk-003/query`: conflicts in `package-lock.json`,
  `packages/toolkit/docs/guide.md`, `packages/toolkit/test/more.test.ts`, each followed by
  `Resolved '...' using previous resolution.` (rerere). Checks: no conflict markers in the three files; the guide's
  RuleSet table has `match(pattern)` (query) and `when(...)`, `to(...)` (tensor); `git diff origin/ctk-004/tensor` and
  `git diff origin/ctk-003/query` on `more.test.ts` remove no line of either side (both tests kept).
  `npm install --package-lock-only --ignore-scripts` left the lock byte-identical to rerere's resolution (`cmp`).
  Committed (`4cc31ef`).
- `git merge --no-ff --no-edit origin/ctk-005/typed`: only `package-lock.json` conflicts, resolved by rerere; no markers;
  the regenerated lock is again byte-identical. Committed (`456f585`).
- `npm ci`: `added 8 packages, and audited 13 packages`, exit 0. Root `npm test`, exit 0:
  ```
  toolkit  ℹ tests 36 / ℹ pass 36 / ℹ fail 0   (twice: checks off, on)
  query    ℹ tests 36 / ℹ pass 36 / ℹ fail 0   and the checks run 4 / 4 / 0
  tensor   ℹ tests 31 / ℹ pass 31 / ℹ fail 0
  typed    ℹ tests 35 / ℹ pass 35 / ℹ fail 0
  ```

### Why
- The fixes touch only `apps/<app>` and each ticket's folder, so they could not add a conflict. The run confirms that
  the recorded resolutions still apply and that the merged tree builds and tests.

### What worked
- See above: three merges, three known conflicts resolved by rerere, a lock regeneration that changes nothing, and
  every suite green.

### What didn't work
- The benchmark check at the head of the `npm ci` / `npm test` command printed a running timing process and
  `bench check exit=0`, but the command went on (I had not made it conditional):
  ```
  370944  00:02 bench-native .../compiler-toolkit-wt/wasm/apps/wasm/bench/out/bench-native .../sieve.so 32 --runs 9 --warmup 1 --result i32 --name sieve --engine native
  ```
  Right after: `362016  Sat Dec  5 22:02:36 2026  node apps/wasm/bench/run.ts --no-build --engines
  native,native-novec,wazero-compiler --extra ours=... --extra ours-checked=... --no-write` was still running at
  22:04:14. My `npm ci` and root `npm test` ran inside that run's window and ended at 22:04:08 (the output file's
  time). The two `npm install --package-lock-only` calls (about 1 s each) were probably in it too. Timings that
  run took between about 22:03 and 22:04:08 may be perturbed and should be repeated. The removal of the scratch
  worktree also fell inside that run (see Step 5).

### What I learned
- A check that only prints is not a gate; it has to stop the command (`if ...; then exit; fi`).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether the other agent's benchmark numbers from 22:02:36 onwards were used; they overlap my test run.

### What should be done in the future
- Gate heavy commands on the benchmark check instead of printing it.

### Code review instructions
- N/A (no code).

### Technical details
- `rerere.enabled=1` in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit`; the scratch merges used its rr-cache.

## Step 5: Scratch worktree removed; the work is complete

The scratch worktree was removed with `git worktree remove` (exit 0; it no longer appears in `git worktree list`).
I meant to remove it only after the other agent's timing run ended, but my wait loop (`until ! ps -eo args | grep -E
'^node apps/wasm/bench/run.ts|bench-native|bench-wazero' | grep -v grep >/dev/null; do sleep 5; done`) returned at
22:04:46 while the run was still going. Right after, `ps` showed `362016 02:26 node apps/wasm/bench/run.ts ...` and
`378615 00:26 .../bench-wazero ... -name matmul`. I did not establish why the loop ended. The removal (a source
checkout and 8 packages) ran at about 22:05, inside that run. After that I ran only git commits and pushes of
diaries.

### Evidence and commits
- `git worktree remove /tmp/claude-1000/s/143966256292/scratchpad/trial`: `remove exit=0`.
- After the trial merge, `ctk-004/tensor` and `ctk-003/query` got one more diary-only commit each (`418aac4`,
  `99b55a6`): a pointer step to Step 4. They touch only their tickets' `log/` files, so the trial merge's result
  stands for them.

### Noteworthy decisions or failures
- Two overlaps with another agent's benchmark run (Step 4: `npm ci` and the root tests; here: the worktree removal).
  Its numbers from 22:02:36 to about 22:05 should be rerun.

### Remaining requirements and next action
- None. The three PRs have their fixes, tests, replies and diaries; the order #2 → #3 → #4 merges and tests green.
