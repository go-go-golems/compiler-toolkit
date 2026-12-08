---
Title: 'Diary: vault report for PRs 29 and 30'
Ticket: CTK-030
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
LastUpdated: 2026-12-07T23:57:34.299440209-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PRs 29 and 30

The vault-report agent's diary: one project report in the go-go-parc vault covering PR #29 (CTK-030, gated's
dashboard) and PR #30 (the CTK-029 follow-up). This agent writes the report and this diary; it changes no code and does
not push this branch.

## Step 1: Reading the PRs, their reviews, the diaries and the code

This step gathers what the report may claim. Both PRs' bodies, every review comment and reply on #28, #29 and #30, the
CTK-030 ticket (design, diary, tasks, docs, screenshots), CTK-029's log/07 Steps 3-4 and log/08, the coordinator's
gate-friction log on `ctk-031/experiment`, and the dashboard's code. Three numbers were not in any committed file (r283's
result, and r216's and r228's full status lines) and were read from the gate server with read-only `status` queries.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, quoting the user's standing request: "After each phase, write a
detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing
style (no analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)." and "we should keep
doing vault reports as we open PRs (basically, on signfiicant milestones)". The brief: "Write ONE project report in the
user's Obsidian vault (go-go-parc) covering two compiler-toolkit PRs, then commit and push the vault. PR #29 (CTK-030):
gated's dashboard. PR #30: the CTK-029 follow-up, with #28's review fixes and six problems found by documenting the
gate."
**Assistant interpretation:** one textbook-style report for both PRs, numbers verified against diaries and PRs; vault
committed and pushed unless someone else's commits are unpushed there; this diary committed on `ctk-030/dashboard`, not
pushed.
**Inferred user intent:** a durable record of each significant milestone in the vault.
**Commit (code):** N/A (no code)

### What I did
- `gh pr view 29|30 -R go-go-golems/compiler-toolkit` failed: `GraphQL: Projects (classic) is being deprecated …
  (repository.pullRequest.projectCards)`; used `--json number,title,state,url,body,comments,reviews,…` instead.
- `gh api repos/go-go-golems/compiler-toolkit/pulls/{28,29,30}/comments`: #28's three codex comments and replies
  (e9157d1, 0bbe17d, d7849af), #29's three (23df1b8, 6e40895, 0c098f0), #30's one (b1ed7b3).
- Read CTK-030's design-doc/01, log/01 (Steps 1-9), tasks.md, `tools/gate/docs/dashboard.md`, `src/dash.ts` (the
  HTTP side, `stateAt`, `oldest`, `judgedOf`), `dash/page.js` (`h()`), `dash/model.js` (`placeLanes`); `git show` of
  23df1b8, 0c098f0, 6e40895 and b1ed7b3.
- Read CTK-029's log/07 Steps 3-4 (the documentation pass and its findings) and log/08 Steps 1-7.
- `git show ctk-031/experiment:ttmp/2026/12/07/CTK-031--*/various/gate-friction-coordinator.md`.
- `npm run -s gate -- status r283`: `PASS after 20.6 min  pr ctk-029/review on cfec9db2e95295f7 (r283)`, `5957 items
  run`. `status r216`: `PASS after 4.0 min  pr ctk-030/dashboard on 853acf3ecda5aa3c (r216)`, `2745 items run, 3212
  already proven; about 68.9 min of job time not spent`. `status r228`: `PASS after 20.6 min  pr ctk-029/review on
  beeaeb04cfb583c4 (r228)`, `5957 items run`.
- Converted the five `various/*.webp` screenshots to PNG with PIL (`python3 -I`, a script in /tmp) and looked at them.

### Why
- The brief: every number verified, nothing invented.

### What worked
- Every number the brief named was found in a PR body, a diary or the server's status.

### What didn't work
- `npm run gate -- status --json r283` printed every retained request rather than one (the option is not one that
  `status ID` takes); the plain `status r283` gave the line needed.
- `npm run gate -- explain r283` printed `r283 is done: fail` (the scheduler's per-item verdict: known failures),
  while `status` judges it PASS by the suites' expectations. The report uses `status`'s line, as the PR bodies do.

### What I learned
- r283 is recorded nowhere in the repository: not in log/08, not in PR #30's body (which still quotes r228). The
  report takes it from the server, and does not say which commit of `ctk-029/review` it gated, because nothing records
  that.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether r283 covered b1ed7b3 (the review fix); the server knows only its tree hash, cfec9db2e95295f7.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: The report written, committed and pushed in the vault

The report is one note for both PRs, in the vault's `Projects/2026/12/08/` beside the PR #28 report it links as the
previous one, with two screenshots from `various/` converted to PNG in `_assets/`. The vault had no unpushed commits of
anyone else (`git log origin/main..HEAD` empty after a fetch), so the commit was pushed.

### Evidence and commits
- Report: `go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated's Dashboard and the CTK-029
  Follow-up - Seven Review Findings and Six Found by Running the Docs - A Technical Deep Dive.md` (file name 164
  bytes); `_assets/ctk030-dashboard-overview-light.png` (from `01-overview-light.webp`) and
  `_assets/ctk030-dashboard-request-sheet-light.png` (from `03-requests-sheet-light.webp`).
- Vault commit 4ee3fae — "Project report: compiler-toolkit PRs #29 and #30 (gated's dashboard; CTK-029 follow-up)",
  pushed to origin/main. Only the report and the two PNGs were staged; the vault's untracked `Research/2026/11/26/`
  files were left alone.
- Frontmatter `status: pr-open` (#29 is open; the coordinator updates it after the merge); the body says #30 is merged
  as 6802d13.

### Noteworthy decisions or failures
- The first draft said `Remote` emits "in a dozen places"; `grep -n "emit(" src/remote.ts` counts eleven calls, and
  the report says eleven.
- r283's commit is not claimed (Step 1); the report says the server knows only its tree hash.
- CTK-031's experiment is not described; only the coordinator's friction entries about r228 and two `status` frictions
  are used.

### Remaining requirements and next action
- None for this agent. This diary is committed on `ctk-030/dashboard` and not pushed (the coordinator is gating it).
