---
Title: 'Diary: coordinator'
Ticket: CTK-016
Status: active
Topics:
    - cleanup
    - benchmarks
    - infrastructure
    - webassembly
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T19:15:18.245635203-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: coordinator

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

## Step 1: PR #13 and its review: a gate that could pass on nothing, and combined results of different sizes

The cleanup agent's work (its diary is `01-diary-cleanup.md`) became PR #13 after these merges into the branch:
- my docs branch: the tightened AGENTS.md and the CTK-011 diary Step 12;
- main with PR #12, plus the CTK-012 diary Step 3.

`tools/uu/gates.sh` passed on that tree. The user asked me to merge #13 too. Before that, the automated review raised two
findings, both real, and I fixed them first. The P1 finding means the gate tool itself could report success while
measuring nothing.

### Prompt Context
**User prompt (verbatim):** "merge it too" (after "https://github.com/go-go-golems/compiler-toolkit/pull/12 <- address code review comment, then merge and continue")
**Assistant interpretation:** Merge PR #13 as well. Its review findings are fixed first, as for #12, since the P1 one
concerns the gates.
**Inferred user intent:** Land the cleanup so the shared IR work (CTK-015) builds on main.
**Commit (code):** the commit after this entry, "tools: PR #13 review fixes (…)"

### What I did
- **Gates on b66d229** (`tools/uu/sync.sh cleanup2 bash tools/uu/gates.sh`):
  - test 1243/0;
  - spec v1 18,830 and v2 52,811 on five engines;
  - c-testsuite 216/217/217; torture 1,455 ×3;
  - bench check 130/130;
  - "all gates passed".
- **Review 4819627844 (P1, `tools/uu/gates.sh:98`).** The script ignored a spec runner's exit status. Its final check
  then skipped any expected key without a result line (`|| continue`). So five spec runners that died without a
  summary gave "all gates passed". Fixed in two places:
  - each runner's `wait` status is checked, and a non-zero exit fails the gate;
  - every expected key of a stage that ran must have a result, or it fails with "KEY: no result". Keys of stages that
    were not requested are still skipped.
- **Review 4819627849 (P2, `tools/bench/results.ts:128`).** `combine` merged cells by workload, build and engine
  alone. Runs with another `n` (P4-model runs with another `--div`) were averaged into one median, and checksums that
  differed were dropped silently. It now throws when `n` or `unit` differ, or when both files have a checksum or
  expected value and they differ.
- **Tests:**
  - `tools/bench/test/bench.test.ts`: other `n` throws; another checksum throws; a missing checksum still combines.
  - gates.sh, checked with a stub `node` (it exits 1 and prints nothing) on PATH, running the spec stage:
    - the old script printed "all gates passed";
    - the new one fails each engine (`FAILED: spec interp (exit 1; …)` and so on), reports each of the 10 spec keys
      as "no result", and exits 1.

### Why
- A gate that passes when nothing ran is worse than no gate. The fix makes "no result" a failure for every stage that
  was asked for.

### What worked
- The checks above. `npx tsc --noEmit` in tools/bench is clean.

### What didn't work
- My first stub check printed `exit` with no number, because `${PIPESTATUS[0]}` sat inside a subshell after a pipe.
  Rerunning with the output redirected to a file gave `exit 1`.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `stage_of` maps the keys of `gates.expected` to stages (test, spec/*, c-testsuite/*, torture/*). A new kind of key
  with no mapping counts as always requested, so a missing result for it fails. That is the safe default.

### What should be done in the future
- N/A.

### Code review instructions
- `tools/uu/gates.sh`: the spec stage's wait loop and the final check loop. `tools/bench/results.ts`: `combine`.

### Technical details
- The stub run: `PATH=$S/bin:$PATH HOME=$S CTK_THIRD_PARTY=$S bash tools/uu/gates.sh spec`, with `$S/bin/node` being
  `exit 1`.

## Step 2: #13 and #14 merged; phases 2 and 3 and CTK-017 started; the user's priorities recorded

PR #13 (this cleanup) is merged. CTK-015's phase 1 (`packages/mid`) became PR #14, which the user merged. Three agents
now work in parallel, each in its own worktree:
- CTK-015 phase 2 (the mid ops, then the structurizer);
- CTK-015 phase 3 (C → mid, replacing `codegen.ts` and the tree passes);
- CTK-017, a TypeScript gate runner (`tools/gate`) to replace `tools/uu/gates.sh` and the per-ticket suite scripts.

The user also set how progress is judged: performance and coverage, with fewer PRs.

### Prompt Context
**User prompt (verbatim):** "Mergedd #14. We don't necessarily need to make so many PRs, I overall care about
progress on performance and coverage (i.e., being able to build increasingly complex codebases). Create a new ticket to
make a coherent typescript tool like you suggest, then." and "yeah and then - or run one agent on it in parallel,
switching over only after those PRs merge."
**Assistant interpretation:**
- Open a ticket for the gate runner I had proposed: structured records, hosts as data, hermetic runs, concurrency, a
  tree-hash cache.
- Build it with one agent now, and switch the gates over only after CTK-015's phases 2 and 3 merge.
- Batch work into fewer PRs.
**Inferred user intent:** Spend effort on faster code and bigger programs, not on PR overhead or fragile gate scripts.
**Commit (code):** bb011aa — "CTK-017: ticket and design for tools/gate, …" (on ctk-017/gate)

### Evidence and commits
- **#14:** opened from ctk-015/mid c4bf28f, with the gates the phase 1 agent recorded (uu `mid1` all passed; bling
  suite passed). The user merged it at 618c13f.
- **Phase 2:** branch ctk-015/p2-structurizer, worktree `compiler-toolkit-wt/mid-p2`, gate name `mid2`. Its first
  commits are titled `mid 2a:`; phase 3 merges them.
- **Phase 3:** branch ctk-015/p3-c-to-mid, worktree `compiler-toolkit-wt/mid-p3`, gate name `mid3`. It deletes
  `codegen.ts` and the tree passes, with no `--mid` flag.
- **CTK-017:** ticket and design doc on ctk-017/gate (bb011aa), worktree `compiler-toolkit-wt/gate`, copy names
  `gate-*`. It leaves `tools/uu/gates.sh`, `gates.expected` and `sync.sh` alone until phases 2 and 3 merge.
- **Vault reports** are owed for the work since CTK-008 C3. Four report agents write them:
  - SIMD and the vectorizer (CTK-009, CTK-013, #10);
  - real-world C (CTK-011, #11);
  - AArch64 (CTK-012, #12);
  - the gaps and phase 1 (CTK-014, CTK-015, CTK-016, #13, #14).

  Their diaries go into each ticket's `log/` on this branch.

### Noteworthy decisions or failures
- **The gate runner's design** (CTK-017's design doc) rests on the evidence of 2026-12-06:
  - the false green fixed in Step 1;
  - four layers of drifting ticket scripts;
  - copies that weren't hermetic.

  It also says what a gate cannot fix: the automated reviewer found 7 real bugs in PRs whose gates had all passed.
  Those need better tests, not a better runner.
- **Left out of CTK-017:** a fluent DSL, runtime file tracing, campaigns and bisect.
- **TypeScript, not Go:** the runners are TypeScript, and CTK-016 removed Go.

### Remaining requirements and next action
- Watch the three agents. Merge phase 2 into phase 3 when the coordinator is asked to.
- One PR for phases 2 and 3 together (the user's "fewer PRs").
- After they merge, CTK-017 switches over.
- Run `tools/uu/setup.sh` on uu once no branch needs the old env.

## Step 3: PR #15 (tools/gate) opened; its review finding fixed: `--suites` could select nothing and pass

The gate agent finished the switch-over. On the user's go-ahead I pushed `ctk-017/gate` at 9a2c5cb and opened PR #15.
CI passed on Node 22 and 24. The automated review raised one P2 finding, and it was real: in the quick tier, a workspace's
type-check was dropped as redundant because its test suite was selected, and only then did `--suites` filter the test
suite out. `--suites typecheck/apps/typed` on an apps/typed change therefore ran nothing and passed. That is a false
green, the failure the gate exists to prevent. I fixed it myself (the gate agent was idle; a small change).

### Prompt Context
**User prompt (verbatim):** "ok, let me know ewhen the PR is open (1.)" and "do 2. as well"
**Assistant interpretation:**
- Open the gate's PR from its proven state.
- Fold the coordinator's docs branch into it.
- Address the review as for earlier PRs.
**Inferred user intent:** Land the gate before phases 2 and 3, so they can use it.
**Commit (code):** the commit after this entry, "tools/gate: --suites applies before redundant type-checks are dropped; …"

### Evidence and commits
- **The fix:**
  - `select()` applies `--suites` before computing which workspaces' tests make their type-checks redundant;
  - a `--suites` pattern that names no suite at all is refused ("no such suite") instead of becoming an empty run that passes;
  - gate.ts turns such usage errors into one line on stderr with exit status 2. Before, it printed an uncaught stack.
- **Checks:**
  - **the reviewer's example:** `node tools/gate/gate.ts quick --changed apps/typed/src/index.ts --suites typecheck/apps/typed --dry-run` now lists `laptop typecheck/apps/typed`. The real run: "gate quick: PASS: 1 jobs on laptop, 1 records, 1 passed", exit 0;
  - **a mistyped suite:** `--suites typecheck/apps/typd` gives "gate: --suites typecheck/apps/typd: no such suite", exit 2;
  - **an unknown host:** `--hosts mars` gives "gate: unknown host mars (laptop, uu, bling)", exit 2;
  - **tests:** `tools/gate` `npm test` 32 passed, 0 failed (select.test.ts gained the review's case and the typo case);
  - **type-check:** `tsc -p tools/gate --noEmit` reports no errors.

### Noteworthy decisions or failures
**A check I first misread.** My first check of the typo case printed "exit 0". That was `tail`'s status in a pipe, not
node's. Run without the pipe, it was 1, with a stack trace, which led to the one-line message.

### Remaining requirements and next action
- PR #15 waits for the user's merge.
- After it merges, phase 3 merges main, switches to `npm run gate`, and ports phase 2's round-trip suites into
  `tools/gate/suites.ts`.
- A vault report for PR #15 is being written.
