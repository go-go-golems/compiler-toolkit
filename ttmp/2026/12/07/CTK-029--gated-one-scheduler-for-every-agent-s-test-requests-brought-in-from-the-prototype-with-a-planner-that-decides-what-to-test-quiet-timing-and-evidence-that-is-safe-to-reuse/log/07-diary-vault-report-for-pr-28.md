---
Title: 'Diary: vault report for PR #28'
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
LastUpdated: 2026-12-07T21:56:05.512356301-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR #28

The project report for PR #28 (CTK-029, gated) in the user's Obsidian vault (go-go-parc). Worktree
`compiler-toolkit-wt/gated-a`, branch `ctk-029/gated`. This diary is the report-writing subagent's own.

## Step 1: Reading the PR, the designs, the six diaries and the code

I read what the report has to rest on before writing any of it: PR #28's description, design-doc/01 (phases 1-6 with
their "As built" notes) and 02 (phase 7), tasks.md, the six diaries `log/01` to `log/06`, the gate's README, the
event table `.gate.d/90-events.ts`, `.gate.d/20-suites-wasm.ts` and `50-campaigns.ts`, and the parts of
`tools/gate/src/scheduler.ts`, `src/policy.ts`, `inputs.ts` and `load.ts` the report quotes. Every number in the report
is taken from one of these; none is recomputed.

### Prompt Context
**User prompt (verbatim):** "After each phase, write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)." and "we should keep doing vault reports as we open PRs (basically, on
signfiicant milestones)" (relayed by the coordinator, with a brief for PR #28).
**Assistant interpretation:** a textbook-style deep dive on PR #28 at
`go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - <title> - A Technical Deep Dive.md`, numbers
verified against the diaries and the PR; commit and push the vault (the report only); this diary committed on
`ctk-029/gated` and pushed.
**Inferred user intent:** a durable explanation of why gated exists, how it decides, and what it measured, readable
without the ticket.
**Commit (code):** N/A (documentation only).

### What I did
- `gh pr view 28 -R go-go-golems/compiler-toolkit --json …`: open, 56 commits, 158 files, +19,635 −2,765.
- Read the files listed above.
- Read the previous report (PR #27, phase 4c) for the series' frontmatter and style.

### Why
- The brief: verify every number against the diaries or the PR; invent nothing.

### What worked
- Every measurement the brief names is in a diary with its command: the phase 4c replay (log/01 Step 3), selection
  before and after (log/04 Steps 4-5), the agreement (log/03 Step 5), r62 (log/05 Step 5), r129 and r184 (log/06
  Steps 7-8), the same plans (log/06 Step 4).

### What didn't work
- N/A

### What I learned
- r184 re-ran 2,905 items not because evidence failed but because c-testsuite, torture and gb's image check read
  unpinned data (fingerprints ending in `?`, keyed by tree) and known failures are never evidence (log/06 Step 8).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: The report written, committed and pushed in the vault

The report is at `go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated - A Planner and One
Scheduler - 681 Against 1,103 Core-Minutes on the Phase 4c Day, a PR Gate With 3,052 of 5,957 Items Already Proven - A
Technical Deep Dive.md`, text-only (tables, one Mermaid diagram, code excerpts from `.gate.d/` and `tools/gate`), linked
to the phase 4c report as the previous one. Vault commit 2f00c94, pushed.

### Evidence and commits
- Vault: 2f00c94 — "Project report: compiler-toolkit PR #28, CTK-029 (gated)" (the report only, 538 lines);
  `git push` → `4576eb5..2f00c94  main -> main`.

### Noteworthy decisions or failures
- The first Write failed: `ENAMETOOLONG: name too long, open '…/PROJECT REPORT - compiler-toolkit - gated - A Planner,
  One Scheduler and Evidence Safe to Reuse - 681 Against 1,103 Core-Minutes on the Phase 4c Day, a PR Gate in 5 Minutes
  38 With 3,052 of 5,957 Items Already Proven - A Technical Deep Dive.md.tmp.523804.81c00849d9c6'`: the file name plus
  the writer's temporary suffix passed 255 bytes. The title was shortened to 203 bytes.
- The push also published d20ab8d ("docs: publish installable design policy and verbatim IRWB prompt assets", the
  user's own commit from three hours earlier), which was on the vault's local main but not yet on origin: `git push`
  pushes the branch, so it went with mine. Reported to the coordinator.
- No figures: the tables carry the numbers, so no `_assets/` and no ticket script.
- Hostnames: only uu and bling; bling's key restriction is described without the key's path or uu's address.

### Remaining requirements and next action
- This diary committed on `ctk-029/gated` and pushed.
