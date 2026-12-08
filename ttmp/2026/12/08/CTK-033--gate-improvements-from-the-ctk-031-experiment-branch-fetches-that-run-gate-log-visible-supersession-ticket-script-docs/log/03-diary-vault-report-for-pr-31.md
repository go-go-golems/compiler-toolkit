---
Title: 'Diary: vault report for PR 31'
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The subagent that wrote the go-go-parc vault report for PR #31 (CTK-033, with CTK-031 as its motivation)."
LastUpdated: 2026-12-08T09:41:28.397408907-05:00
WhatFor: "Where the vault report's numbers came from, and its commits."
WhenToUse: "Checking a claim in the PR #31 vault report against its source."
---

# Diary: vault report for PR 31

The diary of the subagent that wrote the project report for PR #31 in the go-go-parc vault. It changes no code. Steps
are chronological (oldest first, as in `log/01` and `log/02`).

## Step 1: The request, and the sources read

The coordinator asked for a textbook-style deep-dive report on PR #31 in the vault, with CTK-031 as its motivation, and
a commit and push of the vault. Before writing I read the PR, CTK-033's design doc, both of its diaries and its tasks,
the CTK-031 experiment's design, results, judge findings, coordinator friction log and config key, its round-2 design,
the source of the changes the report goes deepest on, and the previous report for its style.

### Prompt Context
**User prompt (verbatim):** "After each phase, write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)." and "we should keep doing vault reports as we open PRs (basically, on signfiicant
milestones)" (the user's standing request, relayed by the coordinator with a brief for PR #31).
**Assistant interpretation:** One report on PR #31: the experiment as motivation, the ranking method, each improvement
(B1, B4, C1, C2 in most depth), D0, the cancel guard, the two PR gates, what is left, and round 2; every number from a
source; then the vault commit and push, guarded by a check that only my commit is unpushed.
**Inferred user intent:** A durable explanation of why the gate changed and how, readable without the tickets.
**Commit (code):** N/A (documents only; see the last step).

### What I did
- `gh pr view 31 -R go-go-golems/compiler-toolkit` (body, JSON: 41 commits, 60 files, +4,714 −241, open).
- In `compiler-toolkit-wt/gate-improve` (`ctk-033/gate-improve`, HEAD ed66345): design-doc/01 (all 1,160 lines),
  `log/01-diary-improvement-plan.md`, `log/02-diary-implementation.md` (Steps 1-19), `tasks.md`; the diffs of b017981
  (B1), 7fa47bf (B2), 4a74236 (B4), and the current `src/code.ts`, `src/remote.ts` (`logOf`, `supersession`),
  `src/hostd.ts` (`tail`), `src/scheduler.ts` (the supersede loop), `src/server.ts` (`cancel`), `load.ts`
  (`importHint`), `config.ts` (`join`), `inputs.ts` (`HARNESS_FILES`, `ROOTS`), config-api §11's example.
- In `compiler-toolkit-wt/eh-experiment`, with `git show ctk-031/experiment:<path>`: design-doc/01, design-doc/02
  (results), `results/judge/findings.md`, `results/eh-config-key.json`, `various/gate-friction-coordinator.md`; and
  design-doc/03 (round 2) at 20bcee7, which the coordinator committed while I was reading (it was staged, not committed,
  at my first `git status`).
- The previous report, `Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated's Dashboard and the CTK-029
  Follow-up - …md`, for frontmatter and style.

### Why
- The PR body is the only source for r1011 and r1066; the diaries mention r1011 only as running (log/02 Step 19).
  Everything else is cross-checked against the design doc, the diaries or the code.

### What worked
- `git diff --stat 499d41f..ed66345`: between r1011's commit and the final tree only `src/{cli,client,here,server}.ts`,
  tests, docs and ticket files changed; none is in `HARNESS_FILES` or `ROOTS` (`tools/gate/inputs.ts:39`, `:81`). That
  explains r1066's reuse of r1011's evidence.

### What didn't work
- N/A.

### What I learned
- The PR body says "tools/gate: 186 of 186"; log/02 Step 19 records `ℹ tests 187 … ℹ pass 187` after the cancel guard
  (186 was Step 16's count). The report gives 153 → 186 → 187 with their steps.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- N/A at this step.

### What should be done in the future
- N/A.

### Code review instructions
- N/A.

### Technical details
- N/A.

## Step 2: The report, and the second reading

I wrote the report (657 lines at first): vocabulary; the experiment with the configurations named; the ranking
method and the full rank table; B1, B2, B3, B4, B5; C1 and C2 in depth and C3-C10 as a table; D0 with the user's two
quotes, the design-first commit order, `#gate/*`, `g.join` and the alternatives; the `cancel` guard; the two PR gates
and the final `--here`; what is left; round 2. Then I reread it against the sources and corrected what did not match.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Textbook style, no analogies, every number from a source; the file name under 200 bytes.
**Inferred user intent:** As Step 1.
**Commit (code):** N/A (vault commits in Step 3).

### What I did
- File name: the first candidate was exactly 200 bytes (`wc -c`); "Eighteen" became "18" (194 bytes).
- Corrections on rereading: the judge's classes are 12 gate findings and 6 agent errors (I had written 10 and 8);
  `integrate` is "a combined branch", not "a merge" (user guide §4.5); the Codex escalations are A 21 (19 for git) and
  B 27 (25 for git), not one per commit; B3's `mixed` applies to a request where only some demands carry a suite; r228
  was "before the experiment", not "the night before"; who restarted the server for r1011 is not in the sources, so the
  report does not name anyone; the round-2 detectors also miss two agents on finding 8.
- Mermaid: removed `<…>` and colons from the sequence diagram's participants and messages (no mermaid CLI installed;
  not rendered locally).

### Why
- Each correction is a number or a word that a source contradicts or does not support.

### What worked
- Every quoted error line and message in the report is copied from the design doc, a diary or the code.

### What didn't work
- N/A (no command failed).

### What I learned
- The 2,906 items that r1066 ran are not broken down in any source; the report says so instead of guessing.

### What was tricky to build
- Separating what the PR body states (r1011, r1066, the live refusal) from what follows from the code (the refusal's
  "does not name" form means a pre-CTK-033 server; r1011 ran everything because `ROOTS` and `HARNESS_FILES` changed).
  The report labels the second kind as reasoning from the code.

### What warrants a second pair of eyes
- The mermaid diagrams were not rendered.

### What should be done in the future
- N/A.

### Code review instructions
- Read the report's §8 against the PR body and `tools/gate/inputs.ts:39,81`.

### Technical details
- N/A.

## Step 3: The branch moved; the vault commits

When I came to commit this diary, `ctk-033/gate-improve` had three new commits from the implementer (9ca0840, d6fada2,
6a4c475: two fixes for review comments on PR #31, and its diary Step 20). Both fixes changed what the report said
(`--also` bypassing the every-suite policy; a named demand in `gate log` hiding passing jobs), so I updated the report
and committed that separately.

### Evidence and commits
- Vault, before each push: `git fetch origin` and `git log --oneline origin/main..HEAD` showed only my own commit.
  - 5f32337 — "Project report: compiler-toolkit PR #31 (CTK-033, gate improvements)"; pushed (`cebfc11..5f32337`).
  - 72bde23 — "Project report PR #31: the two review fixes after r1066 (9ca0840, d6fada2)"; pushed
    (`5f32337..72bde23`).
- The update: tests 189 (log/02 Step 20); §5.1 and §5.3 describe the review fixes; a new §8.4; the `--also` follow-up
  in §9 replaced by Step 20's remaining item (`--job`'s CLI rendering has no test of its own); PR stats at 6a4c475
  (44 commits, 60 files, +4,835 −246).
- This diary: committed alone on `ctk-033/gate-improve` (the worktree is shared with the implementer; nothing else
  staged).

### Noteworthy decisions or failures
- The report is now 663 lines. The title still states the result at r1066; the review fixes are in the body.

### Remaining requirements and next action
- None for this report. If the PR changes again before it merges, a dated follow-up note rather than an edit.
