---
Title: 'Diary: vault report for PR 21'
Ticket: CTK-026
Status: active
Topics:
    - workbench
    - ctk-c
    - browser
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T12:46:07.682431022-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 21

The vault report for compiler-toolkit PR #21 (CTK-026, the ctk compiler workbench), written by a report agent for the
coordinator. Sources: the PR body (`tools/gate/out/pr21-body.md` in the workbench worktree), this ticket (design,
diary `log/01-diary-workbench.md`, `various/feasibility-1.log`, tasks), the code on `ctk-026/workbench` at 99e6a05,
the hooks commit 579bcaa, CTK-027's design and the root README. Worked in the docs worktree
`compiler-toolkit-wt/docs` (branch `ctk-docs/coordinator`); the page was built and photographed from the workbench
worktree without changing it.

## Step 1: Merges, sources read, the page built, screenshots and figures

The docs branch was brought up to date and the records were read in full before any number went into the report. The
page was then built from the PR head and driven in headless Chromium to make three screenshots, and two charts were
drawn from the built HTML and the phase-1 log. The build reproduced the PR body's sizes to the KiB.

### Prompt Context
**User prompt (verbatim):** On 2026-12-05: "write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)". On 2026-12-06: "we should keep doing vault reports as we open PRs (basically, on
signfiicant milestones)".
**Assistant interpretation:** The coordinator relays the standing instruction for PR #21: a textbook-style deep-dive
report in go-go-parc's `Projects/2026/12/07/`, 3-5 figures in `_assets/`, figure scripts in CTK-026's `scripts/`,
every number checked against the records, then commit and push the vault (report and assets only).
**Inferred user intent:** A durable, readable account of the workbench milestone, with the numbers verified, next to
the PR #16-#19 reports.
**Commit (code):** N/A (scripts and diary committed in Step 2)

### What I did
- `git merge --no-edit origin/main` (already up to date) and `git merge --no-edit ctk-026/workbench` (merge commit
  33858d0) in the docs worktree; `docmgr doc add --ticket CTK-026 --doc-type log --title "Diary: vault report for PR 21"`.
- Read the PR body, the design doc, diary Steps 1-4, `various/feasibility-1.log`, tasks and changelog; the code:
  `packages/workbench/src/{adapter,worker,project,blob,diff}.ts`, `src/build/index.ts`, `src/page/{app,views}.ts`
  (parts), `apps/workbench/src/{ctk,libc,native,page,worker}.ts`, `build/{build,bundle,libc-pack,smoke,cdp}.ts`,
  `test/trace.test.ts`; `git show 579bcaa` (mid's pipeline and apps/c's hook); CTK-027's design; the README's goal.
- Counted IRWB's `site-src` files (`wc -l`, read-only) against design §2's table: they agree (dock.js 680,
  views.js 1,533, dsl.js + candela.js 2,213, agent.js + agent.css 581, the three CSS files 940, `src/workbench` 4,739).
- `npm run build -w apps/workbench -- --full` in the workbench worktree (dist/ is ignored): `workbench.html, 6015 KiB
  (worker 406 KiB→177 KiB, native 282 KiB→120 KiB, runner 15 KiB→7 KiB, libc 3536 KiB→1040 KiB, files-sqlite 11818
  KiB→3956 KiB, files-doom 1803 KiB→558 KiB, page 87 KiB→87 KiB) in 986 ms`; `workbench-full.html, 19630 KiB
  (freedoom1.wad 28120 KiB→13615 KiB)`.
- `scripts/05-vault-report-pr21-screenshots.ts` (node, the workbench's own `build/cdp.ts`, workbench-full.html from
  `file://`, 1680×980): loops.c's `sum_squares` IR diff at mid/inline in the "compiler" layout; fib.c's `gcd`, the
  remainder `%8` selected and its lineage; Doom compiled and running beside `R_DrawColumn`'s x86-64 IR. Numbers on
  stdout.
- `scripts/06-vault-report-pr21-figures.py` (`python3 -I`): the page's parts, measured by decoding and gunzipping each
  blob in the built HTML; phase 1's stage groups from the log. Palette checked with the dataviz skill's validator
  (slots 1-4, light: all checks pass, contrast WARN for slots 2-4, so the segments carry labels).

### Why
The report must state numbers that the records support; rebuilding the page and measuring it gives an independent
check of the size table, and the screenshots show what the page does.

### What worked
- The rebuilt page's sizes equal the PR body's and design §6's exactly. The parts add up to the file: 6,159,281
  bytes; SQLite 65.8 %, the C library 17.3 %, Doom 9.3 %, all compiler code (worker, native, runner) 5.0 %, the page
  script 1.4 %, the stylesheet (66 KiB, not listed in the PR body's table) 1.1 %.
- Screenshot run 2 facts: loops compiled in 889 ms (22 functions), fib in 564 ms (34), Doom in 6,955 ms (648
  functions, 66,541 lines, 82 units); Doom ran 215 frames, no console errors, renderer peak 725 MiB. `sum_squares`
  has 11 steps; inline is step 1 and changes it (23 → 28 lines, the diff +7 −2); `dead` removes it (inlined into
  `main`). gcd's `%8 = i32.rem_u %11, %12` traces to `/fib.c:7:69`; its history is `["created by build"]`, its row in
  mid has an empty `how`: no pass is named, as CTK-027 measured.

### What didn't work
- The first screenshot run: `Error: Cannot find module '…/CTK-026--*/scripts/05-vault-report-pr21-screenshots.ts'`
  (zsh does not expand a glob in `D=…*`; fixed with `D=$(echo …)`).
- The second run wrote all three shots and the JSON, then node did not exit (the same open-handle symptom diary
  Step 3 describes for the smoke test's first version); I killed it after it had written everything. The script now
  ends with `process.exit(0)`.
- In that run the lineage shot showed `gcd` at step 18 `x64/select` (the target was still x86-64 from shot 1), so the
  IR on screen was not the mid IR whose `%8` the lineage described. The script now sets the target to Wasm and the
  step to the last mid step that changed `gcd` (step 4, mid/simplify).
- The figure script's first self-check failed (`AssertionError: the parts do not add up to the file`): the markup
  share was computed from whole tags while the parts counted contents. Now the rest is the file minus the parts.

### What I learned
- The page's compile times vary run to run on the laptop: Doom 4.9 s (phase 1), 4.0 s and 6.0 s (smoke test),
  5.1 s and 7.0 s (my two runs). The report gives them as ranges with their source.

### What was tricky to build
- The IR view's step list mixes the compile's steps with the current target's backend steps; a screenshot of a mid
  value has to pin both the target and the step.

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
- `python3 -I scripts/06-vault-report-pr21-figures.py <workbench>/apps/workbench/dist/workbench.html various/feasibility-1.log OUT`
- `node scripts/05-vault-report-pr21-screenshots.ts <workbench worktree> OUT` (after the `--full` build).

### Technical details
- Inconsistencies found so far (for the report): the design (§4) says a small program traces every function, but the
  examples name theirs (only freestanding traces `*`; the test overrides to `*`); the diary's gate list says
  `test/apps/c: 199/199` and `test/tools/gate: 31` while the hooks commit says `apps/c 200/200` and Step 3 says
  tools/gate 32/32; design §9 says the trace test compares "Wasm bytes and the x86-64 assembly", the test also
  compares AArch64 and the RV32 image (as the PR body says).

## Step 2: The report written, checked, committed and pushed to the vault

The report went into go-go-parc as `Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - The Compiler Workbench -
SQLite and Doom Compiled in the Browser, Every Pass Traced, One 6 MB Page With No Backend - A Technical Deep Dive.md`
(177-byte file name, 420 lines), with the five figures in `_assets/ctk-pr21-*.png`. It was committed alone (the
report and its five assets; four untracked `ctk-pr22-*` assets of another agent were left alone) and pushed.

### Evidence and commits
- Vault: c5db01d "PROJECT REPORT: compiler-toolkit PR #21 - CTK-026, the compiler workbench: …", pushed
  (`7e6b161..c5db01d  main -> main`).
- Wikilinks checked: all seven targets exist (PR #16-#19 reports, the TypeScript toolkit report, two IRWB reports).
- Second-pass corrections before the commit: IRWB's kept/dropped split recomputed from the table (4,259 of 12,280
  lines had a successor, not the 3,700 of the first draft); the IRWB report count (24, by `ls`, not 21); SQLite's
  phase-1 time given as 8.6 s with 8.4 s in the worker, as the log has both; the edited-overlay size example uses
  `sqlite3.c` (9,582,521 bytes).

### Noteworthy decisions or failures
- Number checks against the PR body found no wrong headline number. The disagreements, listed in the report's
  "Inconsistencies" section: the PR body's Lineage description ("back through the passes") promises pass names the
  provenance does not have; its size table labels the unpacked page script as base64-of-gzip and omits the 66 KiB
  stylesheet; the page's About table shows the page script at 3/4 of its size (`build.ts` applies the base64-to-bytes
  factor to it); design §4, §6 and §9 differ from the code on traced functions, Doom's file count (82 units, 196
  files) and what the identity test compares; apps/c and tools/gate test counts differ by one between the commit,
  the diary and the gate list.

### Remaining requirements and next action
- Commit this diary and scripts 05 and 06 on `ctk-docs/coordinator` (not pushed); report to the coordinator.
