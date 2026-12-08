---
Title: 'Diary: vault report for PR 33'
Ticket: CTK-034
Status: active
Topics: []
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The subagent that wrote the go-go-parc vault report for PR #33 (CTK-034, the gate's user guide), with CTK-031's round 2 as its motivation."
LastUpdated: 2026-12-08T11:50:55.019194007-05:00
WhatFor: "Where the vault report's numbers came from, and its commits."
WhenToUse: "Checking a claim in the PR #33 vault report against its source."
---

# Diary: vault report for PR 33

The diary of the subagent that wrote the project report for PR #33 in the go-go-parc vault. It changes no code. Steps
are chronological (oldest first, as in `log/01` and `log/02`).

## Step 1: The request, and the sources read

The coordinator asked for a textbook-style deep-dive report on PR #33 in the vault, with round 2 of CTK-031's
experiment as its motivation, then a commit and push of the vault. Before writing I read the PR, CTK-034's design doc,
both diaries, the toy script and the two task scripts, the new guide whole, the old guide's headings and history
references, the diffs of the other docs and AGENTS.md, round 2's judge findings and the round-1/round-2 comparison, and
the previous report for its style.

### Prompt Context
**User prompt (verbatim):** "After each phase, write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)." and "we should keep doing vault reports as we open PRs (basically, on signfiicant
milestones)" (the user's standing request, relayed by the coordinator with a brief for PR #33).
**Assistant interpretation:** One report on PR #33: why a rewrite (round 2's evidence, the user's three requests, the
old guide's shape), the guide's design, a walk through its chapters (chapters 8 and 10 in most depth), how the
examples were made real, the doc/code disagreements, what is left, the PR gate; every number from a source; then the
vault commit and push, guarded by a check that only my commit is unpushed.
**Inferred user intent:** A durable explanation of why the guide was rewritten and how it is built, readable without
the tickets.
**Commit (code):** N/A (documents only; see the last step).

### What I did
- `gh pr view 33 -R go-go-golems/compiler-toolkit --json …` (the plain `gh pr view 33` failed: `GraphQL: Projects
  (classic) is being deprecated … (repository.pullRequest.projectCards)`): open, 17 files, +2,911 −703; the body is
  the source for r1299.
- In `compiler-toolkit-wt/user-guide` (`ctk-034/user-guide`, HEAD fea6d0b): design-doc/01, `log/01-diary-user-guide.md`
  (Steps 1-7), `log/02-diary-coordinator.md`, `scripts/01-toy-repository.sh`, `gate/45-task.ts`,
  `gate/95-task-checkpoint.ts`; `tools/gate/docs/user-guide.md` (all 2,050 lines); `git show
  origin/main:tools/gate/docs/user-guide.md` (1,017 lines: headings, opening, §4.1-§4.1.1, and a grep for ticket, run
  and PR references); `git diff origin/main...ctk-034/user-guide -- AGENTS.md tools/gate/README.md tools/gate/docs/`.
- In `compiler-toolkit-wt/eh-experiment`, with `git show ctk-031/experiment:<path>`: `results/round-2/judge/findings.md`
  and `results/round-2/comparison-r1-r2.md`.
- `grep -rn 'user-guide.md §' tools/gate --include=*.ts` (the code's pointers into the guide), `tools/gate/inputs.ts`
  (`HARNESS_FILES`), `docs/config-api.md:160,290`.
- In `compiler-toolkit-wt/gate-usability` (`ctk-035/gate-usability`): `git log` and the headings of CTK-035's design
  doc, for what "CTK-035's output changes" are.
- The previous report (`Projects/2026/12/08/PROJECT REPORT - compiler-toolkit - gated After the EH Experiment - …md`)
  for frontmatter and style.

### Why
- The PR body is the only source for r1299; the author's diary ends at r1297 and the coordinator's diary does not
  name r1299.

### What worked
- The round-2 judge's findings 1, 2, 3, 4, 5, 7, 8, 10 and 11 map one to one onto the nine topics the coordinator
  relayed to the author (log/01 Step 4); finding 6 (`log` with a job id) is CTK-035's item 3, finding 9 is covered by
  the guide's §8.3.

### What didn't work
- `gh pr view 33 -R go-go-golems/compiler-toolkit` exited with the GraphQL deprecation error above; `--json` fields
  worked.

### What I learned
- The round-2 judge says the old guide already stated the two rules agents broke most (user-guide.md §4.1.1 and §7.3
  on main), and that three of four agents read little or none of the gate's docs. The report states this as the
  limit of what a better guide can do on its own.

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

I wrote the report (606 lines): the vocabulary; why a rewrite (round 2's evidence, the user's three requests quoted,
the old guide's shape); the guide's design (reader, principles, the model-first order, the section numbers the code
fixes, guide vs reference); a walk through the chapters with chapters 8 and 10 in most depth; how the examples were
made real; the doc/code disagreements and the `timing` rule; the PR gate; what is left. Then I reread it against the
sources and corrected what did not match.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Textbook style, no analogies, every number from a source; the file name under 200 bytes.
**Inferred user intent:** As Step 1.
**Commit (code):** N/A (the vault commit is in Step 3).

### What I did
- File name: 185 bytes (`printf '%s' NAME | wc -c`).
- Corrections on rereading:
  - r1195's failure: I had written "on the same type error" as r1138's; the judge rates that only medium confidence
    (H never read r1138), so the report now quotes H's friction log for r1195's cause.
  - "The four costliest problems were all about practice": the judge's top five include finding 3 (CLI output), so
    "four of the five highest-ranked".
  - "All four of G's `test`s … to name its own new suites": only r1213 and r1217 are said to demand only G's suites.
  - "the log of r1138 would have named the type error in seconds" is the judge's estimate ("would mostly have
    given"); attributed.
  - The abridged `45-task.ts` excerpt had an `as Suite` cast that the real script does not have; removed.
  - "the author learned `--base main` from the campaign error": wrong, the toy used `--base main` before that; reworded.
  - The recapture of the task plans: its main reason was matching each command to its output (log/01 Step 5), not
    only the non-file `opt.ts`.
  - r1299: the coordinator's diary does not say who sent it; the report does not name a sender.
  - CTK-035: item 4 (superseded status) changes no output the guide quotes (`grep -n superseded` finds only prose);
    the report names items 1, 2, 5 and 6 instead.
  - "the merged wording" of AGENTS.md: the PR is open; "the PR's wording", and no claim about what it excludes.
- Mermaid: the dotted edge written as `-.->|text|` (no mermaid CLI here; not rendered locally).

### Why
- Each correction is a number or a word that a source contradicts or does not support.

### What worked
- Every quoted output and message in the report is copied from the guide, a diary, the judge's findings or the code.

### What didn't work
- N/A (no command failed).

### What I learned
- The 2,744 items r1299 ran are not broken down in any source; the report lists the guide's rules for what runs again
  instead of guessing a breakdown.
- The ssh counts in the comparison's detector (17, 15, 4, 2) differ from the round-1 report's (16, 15, 4, 1); the
  report attributes its numbers to the detector.

### What was tricky to build
- Keeping the report's account of round 2 to what the judge states with high confidence, and labelling the rest.

### What warrants a second pair of eyes
- The mermaid diagrams were not rendered.
- §7's statement that `AGENTS.md` reaches only the suites that declare it is the guide's §4.2 rule applied, not a
  plan I ran.

### What should be done in the future
- N/A.

### Code review instructions
- Read the report's §2.1 against `results/round-2/judge/findings.md`, and §7 against the PR body.

### Technical details
- N/A.

## Step 3: The vault commit and push; this diary

### Evidence and commits
- Vault: `git fetch origin`, `git log --oneline origin/main..HEAD` empty before the commit; after it, only mine.
  - 1dc4b6d — "Project report: compiler-toolkit PR #33 (CTK-034, the gate's user guide)"; pushed
    (`20d29f7..1dc4b6d`).
- This diary: committed alone on `ctk-034/user-guide` and pushed.

### Noteworthy decisions or failures
- This commit touches only `ttmp/`, an inert path: it changes the PR head's tree hash after r1299 but no suite's
  fingerprint, as the report's §7 says.

### Remaining requirements and next action
- None for this report. If the PR changes before it merges (CTK-035's output changes), a dated follow-up note rather
  than an edit.
