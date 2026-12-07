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
