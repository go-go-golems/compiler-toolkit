---
Title: 'Diary: vault report for PR 25'
Ticket: CTK-027
Status: active
Topics:
    - toolkit
    - passes
    - instrumentation
    - provenance
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/instrument.ts
      Note: the code the report explains
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T15:25:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 25

## Step 1: The PR #25 vault report — sources read, numbers reproduced, figures, report written and pushed

I wrote the go-go-parc vault report for PR #25 (CTK-027, pass instrumentation) as a textbook-style deep dive, built
its four figures from fresh runs on copies of the base and head trees, and committed and pushed the vault (5e36e16,
report and four assets only). The instrument worktree was in the middle of a merge of main (PR #24) by another agent
the whole time (MERGE_HEAD 9ebe938, conflicts in apps/c/src/cli.ts and apps/c/src/index.ts), so I did not touch it:
every build and probe ran on `git archive` copies of 0f36cec and 02b1e7d in /tmp/ctk027-rpt/{base,head}, and this
diary and the scripts were written there first and added once the merge was done (ae1a30e, then 58d9950, pushed by
the coordinator at about 15:21; I waited for the branch to equal its upstream before adding anything).

### Prompt Context
**User prompt (verbatim):** "write a detailed project report for the obsidian vault as a deep dive technical analysis
blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian vault when done
(go-go-parc vault)" (2026-12-05) and "we should keep doing vault reports as we open PRs (basically, on signfiicant
milestones)" (2026-12-06); the goal in the user's words: "a powerful compiler toolkit that can support many not just
traditional compiler setups (different languages frontends and binary backends), but make it easy to iterate on
different optimizations or different IRs or different new compiler architectures"; the question that started CTK-027:
"how does the observe work? could we do like a middleware pattern? or would that just be muddying the waters".
(Relayed by the coordinating agent, with the brief for PR #25.)
**Assistant interpretation:** A vault report for PR #25 that explains the middleware question in depth, compares with
LLVM's and MLIR's pass instrumentation, covers provenance before and after, the trace's crediting, bisection, cost,
identical output and the deleted options, with 3–4 figures; every number checked against the records, not the PR body;
then commit and push the vault (report and assets only), and this diary and the scripts on the branch.
**Inferred user intent:** A durable explanation of why instrumentation is shaped as it is and how it serves the
toolkit's goal, and an independent check of the PR's claims.
**Commit (code):** N/A (no code change). Vault: 5e36e16 — "PROJECT REPORT: compiler-toolkit PR #25 - CTK-027, pass instrumentation: …"

### What I did
- Read the skills (pr-deep-dive-report, textbook-authoring, obsidian-vault-writing, dataviz), the PR body
  (`gh pr view 25 --repo go-go-golems/compiler-toolkit --json body,…`), the design doc, diary Steps 1–4, tasks.md,
  scripts 01/04/05, `instrument.ts`, guide §13–14, and the diffs of pass.ts, lower.ts, ir.ts, stages.ts,
  mid's pipeline.ts, apps/c's index.ts and cli.ts, the backends and apps/workbench/src/ctk.ts (0f36cec..02b1e7d).
- `git archive` of 0f36cec and 02b1e7d into /tmp/ctk027-rpt/{base,head}; `npm ci` in both (exit 0).
- Reproduced `scripts/01` on both trees: base `20 created by build, 15 created by user, 6 user: …`; head
  `20 created by lower, 14 created by inline, 4 simplify: …, 2 inline: …, 1 created by simplify` (same as the diary).
- `scripts/04 loops main` on both trees, and counted the history entries of the 121 lines.
- `npm run build -w apps/workbench -- --full` in both copies, then `scripts/07` (new): the Lineage view of `%105`
  in `main` of the `loops` example, before and after, through `apps/workbench/build/cdp.ts` from file://.
- `scripts/08` (new): every step event of the small compile (Figure 1) and the `time()` table;
  `scripts/09` (new, `python3 -I`): Figures 1 and 2; `scripts/10` (new): how `fuel(n)` counts nested steps.
- Wrote the report and copied the figures to `Projects/2026/12/07/_assets/ctk-instr-*.png`; committed with only those
  five files staged and pushed (`## main...origin/main` after the push).

### Why
- Copies instead of the worktree: the worktree had an unfinished merge (`You have unmerged paths`) that is another
  agent's; building or probing there would have run conflicted sources, and committing would have concluded their merge.

### What worked
- The provenance histograms, the Wasm hashes in /tmp/ctk027-laptop-*.txt, the Doom trace overhead (6223/5851 = +6.4%,
  6121/5595 = +9.4%), the gate line in /tmp/ctk027-gate.log and the 50% laptop variation (16227 vs 10718 ms) all match
  the PR body.
- Screenshots: base `created by user / user: moved to exit9.r316 / user: attr func set`; head `created by inline /
  simplify: moved to exit9.r316 / dead: attr func set`; no console errors on either page.

### What didn't work
- First build and `scripts/04` in the copies failed: `Error: no wasi-libc-… in /tmp/ctk027-rpt/_third_party: run
  \`npm run libc:fetch -w apps/c\` (or set CTK_WASI_LIBC_DIR)` — the C library is found beside the repository.
  `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party` fixed both.
- A `find /`-style search for the dataviz skill ran past the 120 s timeout; I stopped it (the skill loads by name).
- A `grep -l` over /tmp/ctk027* matched the 57 MB mid JSON files and flooded the output; the number was in
  /tmp/ctk027-laptop-time.txt.

### What I learned
- The old workbench Lineage was not "only created by build": `main` had 71 `created by build`, 49 `created by user`,
  69 `user: moved …` at 0f36cec.
- `fuel(n)` with nested steps: `n=1: used=2 last=inline`, and n=2 and n=3 run the same steps (scripts/10).
- The Wasm output's trace now starts with `wasm/input*`: the emitter's clone of mid is a new function to the trace.

### What was tricky to build
- Getting the IR view to show the value: the page opened at the last step (`wasm/split-edges`, the clone's IR);
  `scripts/07` sets `S.step` to the last `mid` step before selecting the value.

### What warrants a second pair of eyes
- `fuel`'s counting with nested steps (report §11): `used` can exceed `n`, plateaus, and `last` names the enclosing
  module pass rather than the nested step that used the last unit.
- The observation-only contract is not checked at run time for user-written instruments (report §17).

### What should be done in the future
- See the report's open questions: a checks-mode revision assertion around hooks; `fuel` semantics for nested steps;
  the uu timing (`scripts/05`).

### Code review instructions
- Read the report in the vault; reproduce Figure 2 with `scripts/01` on 0f36cec and on the branch, the screenshots
  with `scripts/07 <tree> <png>` after a `--full` build, and the fuel table with `scripts/10`.

### Technical details
- Disagreements with the PR body or between records: the Lineage "before" state (above); the design doc's 16/5/2
  baseline vs the diary's 20/15/6; the speedtest1 identity was measured 2591d78→head, not 0f36cec→head; the PR #21
  report's "a pass that changes nothing is reported too" did not hold for `tre`.

### Evidence and commits
- Vault: 5e36e16 (report and four assets), 874a4eb (the merge note in Next steps).
- Scripts in this ticket: `scripts/07-vault-report-pr25-lineage-screenshots.ts`, `08-vault-report-pr25-step-events.ts`,
  `09-vault-report-pr25-figures.py`, `10-vault-report-pr25-fuel-nesting.ts`. Outputs: /tmp/ctk027-rpt/{prov,lineage,shot}-*.
