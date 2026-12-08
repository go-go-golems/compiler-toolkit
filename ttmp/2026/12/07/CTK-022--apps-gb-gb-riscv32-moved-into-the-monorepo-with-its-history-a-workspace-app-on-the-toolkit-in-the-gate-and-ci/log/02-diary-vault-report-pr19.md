---
Title: 'Diary: vault report for PR 19'
Ticket: CTK-022
Status: active
Topics:
    - gb
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T10:32:32.084284789-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 19

The diary of the report agent (role: vault report) for the go-go-parc project report on PR #19 of compiler-toolkit
(branch `ctk-022/gb-app`, worktree `compiler-toolkit-wt/gb-app`): CTK-021 (`packages/backend`) and CTK-022 (gb-riscv32
as `apps/gb`). Steps are in chronological order.

## Step 1: The brief, the merge into the docs branch, and the sources read

The coordinator asked for the vault report that the user's standing instruction requires when a pull request is
opened: one textbook-style deep dive on PR #19, with 2 to 4 figures made by a script in CTK-021's or CTK-022's
`scripts/`, the vault committed and pushed, and this diary and the script committed on `ctk-docs/coordinator`. Every
number is to be checked against the records rather than the PR body. I merged `origin/main` and `ctk-022/gb-app` into
the docs branch first, so that both tickets and the moved GBRV-012 and GBRV-013 tickets are there, then read the
sources.

The PR has no speed change, so the report is about structure and coverage: the package boundary, the output-identity
check, the history import, the ROM arrangement, golden as a diagnostic, and the board check. One number in the PR body
is not supported by any record (the size of the moved backend; Technical details).

### Prompt Context
**User prompt (verbatim):** the user's standing instruction, as the coordinator quoted it: on 2026-12-05, "write a
detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing
style (no analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)"; on 2026-12-06, "we
should keep doing vault reports as we open PRs (basically, on signfiicant milestones)". The coordinator's brief, in its
parts that set scope: "Write the go-go-parc vault report for **PR #19** in the compiler-toolkit monorepo" ... "Sources
(verify every number from the records, not from the PR body)" ... "Figures: in `_assets/`, 2-4 of them" ... "Then
commit and push the vault, staging only the report and its `_assets/` files." ... "Don't commit to `ctk-022/gb-app` or
push compiler-toolkit."
**Assistant interpretation:** Read the PR body, both tickets' design docs and diaries, the moved GBRV tickets, the
full-gate log and the code at the PR head; write the report with figures from a ticket script; commit the vault and
push it; commit the diary and script on the docs branch only.
**Inferred user intent:** A durable explanation of why the repository is laid out as it is after PR #19, and an
independent check of the PR body's numbers.
**Commit (code):** N/A (this step: merges and reading)

### What I did
- In `compiler-toolkit-wt/docs` (branch `ctk-docs/coordinator`, at df1074f): `git fetch origin`,
  `git merge --no-edit origin/main` (ac4f968), `git merge --no-edit ctk-022/gb-app` (1bd6571). Both clean.
- `docmgr doc add --ticket CTK-022 --doc-type log --title "Diary: vault report for PR 19"`; docmgr named it
  `02-diary-vault-report-for-pr-19.md`, renamed to `02-diary-vault-report-pr19.md` as the brief asks.
- Read: `tools/gate/out/pr19-body.md`, `pr19-full.md`, `pr19-full.log` (gb-app worktree); CTK-021's design doc,
  diary (Steps 1-3), `scripts/01-output-hashes.ts`, `various/gate-full-c80d52f.md`; CTK-022's design doc, tasks and
  diary (Steps 1-7); GBRV-013's `log/01-diary.md` (Steps 1-3) and the port diary's step list, failures, Steps 4 and 8;
  GBRV-012's plan and diary Step 11 (the first board validation).
- Code at the PR head (5399e8d): `packages/backend/src/{index.ts,wasm/index.ts,rv32/legal/ir.ts}`,
  `packages/backend/package.json`, `apps/wasm/src/compile.ts`, `apps/wasm/src/rv32/engine.ts`,
  `apps/gb/tools/{roms.ts,inputs.ts}`, `apps/gb/firmware/main/app_main.c` (how `compiled_share` is computed),
  `.github/workflows/test.yml`.
- Earlier vault reports: the three of 2026-12-07 (PR #16, #17, #18), the two GBRV reports of 2026-12-04 and the
  TypeScript toolkit report of 2026-12-05 (which first mentions gb-riscv32 in the monorepo plan).

### Why
- The board check, the output-identity check and the history map exist only in the diaries; the PR body summarizes
  them. Reading the diaries is the only way to check the summary.

### What worked
- Most of the PR body's numbers match the records exactly (Technical details).

### What didn't work
- N/A (no failures in this step).

### What I learned
- `compiled_share` (the board's "percentage of cycles compiled") is `block_cycles / (block_cycles + interp_cycles)`
  in `apps/gb/firmware/main/app_main.c`: the fraction of emulated SM83 cycles that ran in compiled blocks, not a
  fraction of wall time.
- The full gate's passed count fell by 20 from the CTK-022 branch's last run (434,216) to the PR head's (434,196)
  although nothing was removed: 10 tests moved from apps/wasm to packages/backend, and packages/backend runs on uu only
  while apps/wasm runs on uu and bling, so bling lost 10 tests in each of two checks modes.
- `typecheck/apps/gb`, which the PR body lists under "The gate", is a quick-tier suite; it is not among the 43 jobs of
  the full run (38 on uu, 5 on bling).
- GitHub CI on the PR (`gh pr checks 19`): `gb-firmware` and `test` were both `pending` when read.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The "about 11,000 lines" in the PR body (Technical details).

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- Checked against the records, equal: 4,074 modules and 24,444 hash lines (CTK-021 Step 2); 1,728 regions
  (265 + 521 + 942); 1,462,272 SM83 vectors; 43 jobs, 97 records, 434,196 passed, 9,316 skipped, 7 min 10 s, tree
  64b245c00f30 (pr19-full.log); CTK-021's 39 jobs and CTK-022's 42; packages/backend 10, apps/wasm 257 with minimum
  250/252, apps/gb 11, apps/c 199, packages/mid 55; SML 0 of 30 hashes differ at 0.9543, Metroid II 0.9713;
  `git log --oneline -- apps/gb | wc -l` = 40 (11 + 27 + 2).
- Not supported: "about 11,000 lines" for what moved. `packages/backend/src` at the PR head is 65 `.ts` files and
  15,080 lines (12,215 without blank and comment lines); `apps/wasm/src/backend` alone at 8bd378d was 48 files and
  12,426 lines, before the legalization (`src/rv32/legal`, 2,300 lines now) and `encode.ts` joined it. No ticket file
  contains "11,000".
- Passed counts of the four full gates: c80d52f 434,171 (39 jobs); 05a9d09 434,208 (42); 0ea0b71 434,216 (42);
  ce2e1ee 434,196 (43).

## Step 2: Three figures from git and the gate records, the report, the vault pushed

I wrote `scripts/01-vault-report-pr19-figures.py`, which reads everything from git and two full-gate run records:
the workspace dependency graph at 8bd378d and 5399e8d, the PR's commits as lanes, and the per-suite change in passed
results between PR #18's full gate (cb3e97d) and PR #19's (ce2e1ee). Then I wrote the report (about 7,900 words) and
committed and pushed the vault with the report and its three figures only.

The history figure took three renders. The first placed side-branch commits at their longest-path column, so CTK-021's
two commits and PR #18's merge sat at the far left with long blue lines across the figure, and the merge labels
overlapped. The second labelled c3b6aad as merging "main" because it took the first parent outside the commit's lane.
Both are fixed: side branches are placed as late as possible, and a merge is labelled and coloured by its second
parent.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Figures by a ticket script (`python3 -I`), the report in the vault's 2026/12/07 folder,
the vault committed and pushed with only the report and `_assets/` files.
**Inferred user intent:** see Step 1.
**Commit (code):** vault 7e6b161 — "PROJECT REPORT: compiler-toolkit PR #19 - packages/backend (CTK-021) and
gb-riscv32 as apps/gb (CTK-022): 4,074 modules and 1,728 regions unchanged, 38 commits imported with their history"

### What I did
- `node scripts/validate_palette.js "#257de0,#f47230,#00b894" --mode light` (the dataviz skill): `ALL CHECKS PASS`,
  contrast WARN for slots 2 and 3, so every bar carries its value and the report carries tables. The figures use
  slots 1-2.
- `python3 -I 01-vault-report-pr19-figures.py <docs worktree> <p4b>/tools/gate/out/runs/p4b-20261207-140804-eb9c.json
  <gb-app>/tools/gate/out/runs/gb-app-20261207-152238-6607.json <vault>/Projects/2026/12/07/_assets`. It prints the
  edges it found and the per-suite deltas; looked at each PNG.
- The report: `Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - The Backends in One Package, the Game Boy
  Compiler as an App - 38 Commits Imported, 4,074 Modules and 1,728 Regions Unchanged - A Technical Deep Dive.md`
  (188 bytes of file name). Linked: PR #16, #17, #18 reports, both GBRV reports, the TypeScript toolkit report, the
  gate report ("One Gate for Three Machines").
- Checked while writing: `gb_frame_hash` (`runtime/gb_core.c`) is FNV-1a of the 160 x 144 shades; packages/rv32
  exports the emulator `Machine`, packages/backend's `./rv32` the Wasm-sandbox `EmuRuntime`; apps/c still imports
  ctk-wasm for `instantiate`/`hostFunc` (host.ts, wasi.ts), the front end (midfile.ts) and `ctk-wasm/native`.
- `git add` of the report and `_assets/ctk-pr19-{gate,packages,history}.png` only; `git commit`; `git push`:
  `e8df38d..7e6b161  main -> main`. The vault's untracked `Research/2026/11/26/.mpl/` and `check.png` were left alone.

### Why
- The gate figure reconciles two totals that differ by +7 and explains every suite that changed; it is the one place
  where the PR's test bookkeeping can be checked at a glance.
- PR #18's full gate (cb3e97d) is the comparison point because no full gate ran on 8bd378d; the only difference in
  between, 9b89800, shows up as packages/mid's +2 and is labelled.

### What worked
- Every suite delta is explained: apps/wasm -20 on uu and -20 on bling, packages/backend +20 (uu only), apps/gb +22,
  the three gb make suites +1 each, packages/mid +2.

### What didn't work
- The history figure's first two renders (above). The first run also printed "52 commits" in the title, because
  `rev-list 8bd378d..5399e8d` includes 0985c71, PR #18's merge on main; the title now counts commits not on main
  (51, as GitHub shows).

### What I learned
- The full gate's passed total is a sum over hosts, so moving tests from a workspace that runs on two hosts to one that
  runs on one lowers it without removing a test.

### What was tricky to build
- Lane placement: longest-path columns suit the main lines but put side branches far from their merges; placing
  side branches as late as possible (child's column minus one) keeps each merge line short.

### What warrants a second pair of eyes
- The report's "Inconsistencies in the sources" section, above all the "about 11,000 lines".

### What should be done in the future
- N/A

### Code review instructions
- Rerun the script with the paths above into a scratch directory and compare its printed edges and deltas with
  sections 1 and 3.6 of the report.

### Technical details
- Script inputs are arguments; it writes only into OUT_DIR. Revisions are constants in the script (8bd378d, 5399e8d,
  506e996, b0459f0, ce2e1ee) with comments saying what each is.
