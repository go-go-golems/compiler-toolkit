---
Title: 'Diary: integration and the PR gate'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T19:44:39.770850399-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: integration and the PR gate

CTK-029's last step: merge phases 4-5 (`ctk-029/server`, through 837afba) and phase 6 (`ctk-029/inputs`, through
03db924) into `ctk-029/gated` (phases 1-3, 2a09639), wire them together (enforced runs through gated's executor, the
hosts' toolchains to the planner, the server on `REUSE` with evidence that lasts seven days), and run the PR's one gate.
Worktree `compiler-toolkit-wt/gated-a`. All of CTK-029 is one PR; the coordinator opens it.

## Step 1: Reading, and the two merges

The two phases were built in parallel from the same base; I read both phases' reports (relayed by the coordinator),
the design doc with its "As built" notes, and merged. Phases 4-5 merged without a conflict; phase 6 conflicted in six
files, all resolved on the merits. The merged tree's own tests pass and both workspaces type-check.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket + design doc for the new gated.", "ok, do CTK-029", "we just need
one PR for all of CTK-029 once it's all done", and "are we overtesting in the subagents?" (after which the phase 6
agent's enforced run of every suite was stopped, so that the PR's one gate is the enforcement check).
**Assistant interpretation:** merge both branches; wire the reuse switch (enforced runs through the executor,
toolchains to the planner, the server on `REUSE`, evidence persisted for seven days), settle whose `suites.ts` judges
verdicts, fix the 30 s grace waste if small; leave reuse off, with the reason, if anything makes it unsafe; run one
`pr` gate through the new client with enforcement on (fallback: `npm run gate -- --local full --enforce`); fix
"read outside its inputs" failures by declaring, rerunning only the failing suites; compare counts with main's; clean
up on uu and bling. No Csmith, no timing: CTK-029 changes no compiler code.
**Inferred user intent:** one PR for CTK-029 whose gate is the first check of every suite in enforced form, run once,
through the scheduler the PR brings in.
**Commit (code):** 058b918 — "Merge CTK-029 phases 4-5 …"; 6339127 — "Merge CTK-029 phase 6 …"

### What I did
- Read design §1-§10 with the phases' "As built" notes, both branches' diffs, `tools/gate/job.ts` (phase 4's one
  agent per job) and phase 6's `agent.ts` changes.
- `git merge --no-ff ctk-029/server`: no conflict (058b918).
- `git merge --no-ff ctk-029/inputs`: `CONFLICT (content)` in `tools/gate/suites.ts`, `tools/gated/README.md`,
  `tools/gated/sim/scenarios/index.ts`, `tools/gated/src/scheduler.ts`, `tasks.md`, `changelog.md`.
  - `scheduler.ts`: both import lists (`Neighbours` from phase 5, `Proof` from phase 6) and `TIMING`; `keyOf` keeps
    phase 4's `params` suffix and phase 6's rule (keyed by `tree:` under `keyBy: 'tree'` or when the fingerprint ends
    in `?`).
  - `suites.ts`: tools/gated's minimum. Phases 4-5 made it 91 (93 in a checkout), phase 6 87 (89). Merged, measured:
    `cd tools/gated && node --test --test-concurrency=4 test/*.test.ts` → `tests 98, pass 98, fail 0`; so 96 in a
    gate's copy or an enforced run (the two git-history tests skip). tools/gate: `tests 43, pass 43` (phase 6's 42
    minimum: 42 in an enforced run).
  - `scenarios/index.ts`: phase 5's `quietTiming`, `combinedPr` and phase 6's group: `node sim/run.ts` → `128 of 128
    expectations hold`, 28 scenarios (README said 26).
  - README "What is left", tasks, changelog: both sides.
- `npx tsc -p tsconfig.json` in tools/gate and tools/gated: no output (clean).
- Both phase diaries were `log/03-…`: phase 6's is `log/04-diary-declared-inputs-enforced.md` now; its scripts were
  also numbered 02 and 03 beside phase 5's `02-quiet-calibration.sh`, so they are `03-sim-test-files.ts` and
  `04-selection-before-after.ts`, references updated (`tools/gated/sim/model.ts`, the design doc, the diary, with a note
  at the diary's top).

### Why
- One branch, so that the switch can be wired across both phases' code.

### What worked
- `agent.ts` merged by itself: phase 4 moved `checkNodeModules`/`provision` to `prepare.ts`, phase 6 changed `runOne`.

### What didn't work
- N/A

### What I learned
- **gated's jobs don't go through `runOne`.** Phase 4 runs one agent per job through `tools/gate/job.ts` (`node
  tools/gate/agent.ts --job DIR`); `runOne`'s enforced block serves only the old driver. "Make the executor send
  `plan.enforce: true`" therefore means: enforcement in `job.ts`, and an `enforce` field in the job file.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `keyOf`: a demand with `params` (Csmith's seeds) keyed by inputs carries its params suffix as before.

### What should be done in the future
- N/A

### Code review instructions
- `git show 6339127 --cc -- tools/gated/src/scheduler.ts tools/gate/suites.ts`.

### Technical details
- N/A

## Step 2: origin/main (PR #27) merged in

The coordinator relayed that PR #27 (phase 4c) had merged into main (eb32b09) and asked for `origin/main` in the
branch before the gate, keeping main's `tools/gate/suites.ts` minimums for apps/c. The merge was clean, and #27 does
not touch `suites.ts` at all, so there was nothing to keep.

### Prompt Context
**User prompt (verbatim):** see Step 1. Relayed by the coordinator: "PR #27 (phase 4c) just merged into main (eb32b09).
Before you run the PR's one gate, merge `origin/main` into `ctk-029/gated` (after `git fetch`), so the gate runs on the
tree the PR will merge. #27 changed `tools/gate/suites.ts` minimums for apps/c. Keep main's values for those, together
with CTK-029's own changes."
**Assistant interpretation:** merge main now, so that the gate's tree is the PR's.
**Inferred user intent:** the gate verifies what will actually land.
**Commit (code):** d4a14de — "Merge origin/main (PR #27, phase 4c, eb32b09) into the CTK-029 branch"

### What I did
- `git fetch -q origin && git merge --no-ff --no-commit origin/main`: no conflict; 134 files.
- `git diff 6e334e71 origin/main -- tools/gate/suites.ts`: empty; `git log --oneline -3 origin/main --
  tools/gate/suites.ts` → `14af02f PR #25 review: …` as its last change. #27's new tests (apps/c `compile.test.ts`,
  apps/wasm `remat`, `statbase`, `rv32-mulh`) raise counts above the `at()` minimums, which are minimums.
- `npm ci` (exit 0) for #27's tree.

### Why
- See the prompt.

### What worked
- A clean merge.

### What didn't work
- N/A

### What I learned
- #27 changed no gate minimum; the coordinator's expectation that it had was checked rather than assumed.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- #27 adds `apps/c/realworld/zstd/ctkc-force-inline.patch` and changes zstd's manifest: the real-world suites'
  declared inputs include `apps/c/realworld/*/**/*.patch` (GATE_READS), and the enforced gate will say if not enough.

### What should be done in the future
- N/A

### Code review instructions
- `git show d4a14de --stat`.

### Technical details
- N/A
