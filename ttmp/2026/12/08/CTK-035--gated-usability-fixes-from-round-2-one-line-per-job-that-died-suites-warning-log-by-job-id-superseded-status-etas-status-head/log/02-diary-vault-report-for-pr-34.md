---
Title: 'Diary: vault report for PR 34'
Ticket: CTK-035
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The subagent that wrote the go-go-parc vault report for PR #34 (CTK-035, gated usability fixes), with CTK-031's round 2 as its evidence."
LastUpdated: 2026-12-08T13:09:21.218665072-05:00
WhatFor: "Where the vault report's numbers and file:line references came from, and its commits."
WhenToUse: "Checking a claim in the PR #34 vault report against its source."
---

# Diary: vault report for PR 34

The diary of the subagent that wrote the project report for PR #34 in the go-go-parc vault. It changes no code. Steps
are chronological (oldest first, as in `log/01`).

## Step 1: The request, and the sources read

The coordinator asked for a textbook-style deep-dive report on PR #34 in the vault, then a commit and push of the
vault, guarded by a check that no other unpushed commit is there. Before writing I read the PR, CTK-035's design doc
and implementation diary, the two capture scripts, the code and tests the PR changes, round 2's evidence in CTK-031,
and the reports on PRs #31 and #33 for style.

### Prompt Context
**User prompt (verbatim):** "After each phase, write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)." and "we should keep doing vault reports as we open PRs (basically, on signfiicant
milestones)" (the user's standing request, relayed by the coordinator with a brief for PR #34).
**Assistant interpretation:** One report on PR #34: round 2's findings split into gate-side items and those the user
guide (#33) took; each item's problem, cause at `file:line`, design and alternatives, change, failing-without test and
real output; most depth on items 5 (estimates), 6 (`status --head`) and 8 (the late stop); item 7's flaky test; the
protocol additions; the docs; the PR gate r1312; what is left. Every number from a source. Then the vault commit and
push, and this diary committed alone on `ctk-035/gate-usability`.
**Inferred user intent:** A durable explanation of what the gate now does differently and why, readable without the
ticket.
**Commit (code):** N/A (documents only; see the last step).

### What I did
- `gh pr view 34 -R go-go-golems/compiler-toolkit` failed (below); `--json title,state,body,…` worked: open, head
  c34a397, 23 commits, 39 files, +3,771 −270. The body is the only source for r1312 (its submission line and verdict).
  `gh pr checks 34`: `gb-firmware` and `test` pending; one Codex review summary "Running"; no review comments.
- In `compiler-toolkit-wt/gate-usability` (HEAD c34a397 = `origin/ctk-035/gate-usability`):
  - `design-doc/01-six-usability-fixes-design.md` (all 643 lines: §2-§7, the As-built notes §6.5a and §7.3a, §7b, §7c);
  - `log/01-diary-implementation.md` (Steps 1-13, all 920 lines);
  - `scripts/01-guide-plan-examples.sh`, `scripts/02-guide-server-examples.sh`.
- The code, at HEAD and at main's 0f28126 (`git show 0f28126:tools/gate/…`), to check each cause's line:
  `src/scheduler.ts:751` (the old note), `src/cli.ts:105` and `:442` (FAIL for every ended request), `src/cli.ts:476`
  (old `LEDGER_ORDER`), `src/verdict.ts:84-85` (the design cites 81-82; the `coarse`/`raw` lines are 84-85 at
  0f28126), `src/plan.ts:172`, `src/remote.ts:649`, `src/scheduler.ts:1164` and `:1179`, `src/render.ts:20`,
  `src/hostd.ts:235-249` and `:251-253`, `job.ts:163` and `:168-172`.
- The fixes at HEAD: `prepare.ts:18-44`, `job.ts:263,297`, `job.ts:169-179,193-194`, `src/scheduler.ts:756-760`,
  `:1190-1196` (`requestsOf`), `:1238-1357` (`forecast`, `fork`, `runTo`), `:442-449`, `:662-666`, `:1403-1413`
  (snapshot: the history survives a restart); `src/render.ts:55-77`; `src/plan.ts:122-127,199-205`;
  `src/server.ts:135-163,203-207`; `src/client.ts:76-87`; `src/cli.ts:136-149,471-638,662-697,746,751,773`;
  `src/hostd.ts:236-262,291-297`; `src/dash.ts` (4b02534); `src/verdict.ts:98-110`.
- Tests: `test/remote.test.ts:140-174` (preemption, before and after), `:535-565` (the late stop),
  `test/sched-helpers.ts:66-70` (`until`), `test/scheduler.test.ts:547-597` (forecasts).
- `tools/gate/docs/user-guide.md` §1.3, §4.4, §7.3, §8.6, §8.7, §8.9, ch. 13 at HEAD; `docs/scheduler.md`'s diff.
- `inputs.ts:81` (`HARNESS_FILES`: `job.ts` and `prepare.ts` are in it), `config.ts:424-446` (`localHash`),
  `src/inputs.ts:5-11`, `.gate.d/02-data.ts:58` (`g.inert(['ttmp/'])`), `.gate.d/10-suites-packages.ts:108-114`
  (`check/ticket-references`), `docs/config-api.md:160,290` (still name CTK-029).
- In `compiler-toolkit-wt/eh-experiment`, with `git show ctk-031/experiment:<path>`: `results/round-2/judge/findings.md`,
  `results/round-2/comparison-r1-r2.md`, `log/04-diary-coordinator-round-2.md`.
- The reports on PR #31 and PR #33 in `go-go-parc/Projects/2026/12/08/`, for frontmatter, structure and links.

### Why
- The brief asks for causes and fixes at `file:line`; the design's line numbers are of 0f28126, so I checked each one
  there rather than quoting it.

### What worked
- Main's `tools/gate` code at origin/main equals 0f28126's (PR #33 changed only docs), so the design's cause lines can
  be checked at 0f28126 directly. All but one matched.

### What didn't work
- `gh pr view 34 -R go-go-golems/compiler-toolkit` printed `GraphQL: Projects (classic) is being deprecated in favor
  of the new Projects experience, … (repository.pullRequest.projectCards)` and nothing else; the `--json` form worked.
- `grep -rn "r1312" --include=*.md compiler-toolkit-wt/*/ttmp compiler-toolkit/ttmp` under zsh: `(eval):1: no matches
  found: --include=*.md` (the glob was expanded by the shell). Rerun without it: no file outside the PR body names
  r1312.

### What I learned
- The design cites `src/verdict.ts:81-82` for the `suite 0 (1 failed)` summing; at 0f28126 those lines are 84-85
  (`const coarse …`, `const raw …`). The report cites 84-85.
- The scheduler's `history` is part of its snapshot (`src/scheduler.ts:1403-1413`), so a server restarted from the
  branch kept its measured times; that is why r1312's submission line says `(measured times)`.
- `localHash` (`config.ts:424,446`) hashes the contents of a worktree's `.local` files and enters every fingerprint
  (`src/inputs.ts:59`). A `.local` link usually points into the ticket's `gate/` folder under `ttmp/`, which is inert;
  `status --head` decides inert-only by path (`src/cli.ts:555-564`). Edge case recorded in the report's "what is
  left"; not tested.

### What was tricky to build
- N/A at this step.

### What warrants a second pair of eyes
- The `.local` edge case above is my reading of the code, not something the sources or a test establish.

### What should be done in the future
- N/A

### Code review instructions
- N/A (no code).

### Technical details
- The forecast test's bound is 1 s (`test/scheduler.test.ts:595`); the design §6.7 had said 200 ms. The measured 98.2
  ms is from the diary's Step 6.

## Step 2: The report, its second reading, and the vault commit

I wrote the report in the order the brief gives, reread it whole as its only reader would, corrected the claims that
went beyond the sources, and committed and pushed the vault after checking that no other commit was unpushed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Write, check, commit and push the report; then this diary on the branch.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A. Vault: 765911a — "Project report: compiler-toolkit PR #34 (CTK-035, gated usability)".

### What I did
- Wrote `go-go-parc/Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated's Usability Fixes From Round 2 - A
  Scheduler That Forecasts Itself, status --head, and a Stop That Cannot Be Lost - A Technical Deep Dive.md` (182
  bytes of name, 709 lines): 14 sections; the most depth on item 5 (§7), item 6 (§8) and item 8 (§10).
- Checked the #33 guide's coverage of findings 7, 10 and 11 on origin/main (`awk` over `git show
  origin/main:tools/gate/docs/user-guide.md`): §10.3 holds the `g.fetch` contract and "Listing comes before fetching",
  §8.6 the `hosts` sentence.
- Checked `test/sched-helpers.ts`'s `Driver`: `tick` never ends a job (only `end` does), so in the forecast test both
  jobs are still running 100 s later; the report's row says so.
- The three wikilinks resolve to files under `Projects/` (a Python check; the zsh loop failed, below).
- Vault: `git fetch`, `git log origin/main..HEAD` empty before the commit; `git add` of the report only (the vault's
  untracked `Research/2026/11/26/.mpl/` and `check.png` are not mine and were left); commit; `git fetch` again;
  `git log origin/main..HEAD` showed only 765911a; `git push origin main` → `9174ec8..765911a  main -> main`.

### Why
- The brief's guard: no push if any other commit is unpushed in the vault.

### What worked
- Every number in the report is from the PR body, the design doc, the implementation diary, round 2's files or the
  earlier reports; line references were checked at HEAD or at 0f28126.

### What didn't work
- A zsh loop over the report's wikilinks: `(eval):1: bad pattern: [[` (the `${l#[[}` expansion); redone in Python.

### What I learned
- The second reading corrected claims that went beyond the sources, among them: why the PR body says "seven"
  (now only stated: it says seven and lists eight); the #33 column for the superseded `FAIL` (none, not ch. 7); who
  found item 4's five causes (the brief named `status`, `wait`, `ledger`; a probe found `explain`); which of them share
  the `pending` root (two, `explain` and `ledger`); the sentence that the flaky test's code "did what it should" (it
  did not: item 8); and that CI's runner "had been slow to start a job agent" (only the reproduction shows that).

### What was tricky to build
- The accuracy of r1312's forecast: `about 25 min` stands for 22.5 to 27.5 min, so against 21:08 the report gives a
  range (1.4 to 6.4 min, 6 % to 30 %) rather than one number, and does not explain the difference, which no source
  does.

### What warrants a second pair of eyes
- §14's two edge cases (a `.local` script under `ttmp/` edited after a checkpoint; the old `job.ts` window that the
  executor's `poll` can land in) are the report's reading of the code, labelled as such.

### What should be done in the future
- When PR #34 merges, update the report's `status` and §13 (CI was pending, a Codex review running, no review comments).

### Code review instructions
- N/A (no code).

### Technical details
- Vault commit 765911a on `go-go-golems/go-go-parc` main.
