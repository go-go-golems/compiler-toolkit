---
Title: 'Diary: vault report for phase 4b'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:17:13.028929332-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for phase 4b

The diary of the report agent (role: vault report) for the go-go-parc project report on CTK-015 phase 4b, PR #18
(`ctk-015/p4b-backend`, worktree `compiler-toolkit-wt/p4b`). Steps are in chronological order.

## Step 1: The brief, the merge into the docs branch, and the sources read

The coordinator asked for the vault report that the user's standing instruction requires when a pull request is
opened: one textbook-style deep dive on PR #18 (CTK-015 phase 4b, the backend and optimizer), with 3 to 5 figures
made by a script in this ticket's `scripts/` (number 24, the next free one), the vault committed and pushed, and this
diary and the script committed on `ctk-docs/coordinator`. Every number is to be checked against the records rather
than the PR body. I first merged `origin/main` and `ctk-015/p4b-backend` into the docs branch so that the records are
there, then read the diary, the records and the code.

### Prompt Context
**User prompt (verbatim):** the user's standing instruction, as the coordinator quoted it: on 2026-12-05, "write a
detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing
style (no analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)"; on 2026-12-06, "we
should keep doing vault reports as we open PRs (basically, on signfiicant milestones)". The coordinator's brief, in
its parts that set scope: "Write the go-go-parc vault report for **PR #18** in the compiler-toolkit monorepo" …
"Sources (verify every number from the records, not from the PR body)" … "Figures: in `_assets/`, 3–5 of them, made
by a script in the CTK-015 ticket's `scripts/` (next free number after 23), with Python run as `python3 -I`." …
"Then commit and push the vault, staging only the report and its `_assets/` files." … "Don't commit to
`ctk-015/p4b-backend` or push compiler-toolkit."
**Assistant interpretation:** Read log/08 (Steps 1-6), `various/mid4b-timing/`, `various/mid4b-trace/`, scripts
21-23, `tasks.md`, the PR body and the PR head's full gate log; read the code the report quotes; write the report in
`Projects/2026/12/07/` with figures in its `_assets/`; commit and push the vault; commit this diary and script 24 on
the docs branch only.
**Inferred user intent:** A durable account, at the milestone, of what phase 4b changed, what it measured on uu and
on the PicoCalc, and what it left, continuing "One IR Under C" (PR #16) and "A Real C Library and Doom" (PR #17).
**Commit (code):** N/A (reading)

### What I did
- `git fetch origin; git merge --no-edit origin/main; git merge --no-edit ctk-015/p4b-backend` in
  `compiler-toolkit-wt/docs`: both clean (d425cab, 74f8ba6).
- Loaded the skills `pr-deep-dive-report`, `textbook-authoring`, `obsidian-vault-writing`, `diary`, `dataviz`.
- Read `log/08-diary-phase4b-backend.md` in full; `tasks.md`; the records `various/mid4b-timing/p4b-k0.md`,
  `p4b-k1.md`, `p4b-k3.md`, `p4b-k4.md`, `p4b-k5.md` (and `.csv`), `p4b-p1.md`, `p4b-p2.md`,
  `p4b-board-doom.txt`, `p4b-cs{1,2,3}-summary.json`, `gate-full-28efdc4.md`; phase 4a's programs
  `various/mid4-timing/mid4-p5.md`; `various/mid4b-trace/doom-render-passes.md` (R_DrawColumn and R_RenderSegLoop,
  both phases); scripts 21, 22, 23.
- In the p4b worktree: `tools/gate/out/pr18-body.md`, `tools/gate/out/pr18-full.log` (the summary), `gh pr view 18`
  (OPEN, head cb3e97d), `tools/gate/suites.ts` (the minimums), and `git show` of every code commit's message.
- Code read for excerpts: `apps/wasm/src/backend/common/layout.ts` (loopTops), `x64/select.ts` (REDO, the cmov
  arm), `x64/shrink.ts` (header), `rv32/emit.ts` (constRef and the label rule), `packages/mid/src/opt/alias.ts`
  (globalEscapes, GlobalEscapes, effectSets, mayAlias), `promote.ts` and `idiom.ts` (headers), `pipeline.ts`.
- The agent's scratch files in `/tmp/p4b/` (not in git): `gcc/r_draw.s` (riscv32-esp-elf-gcc -O2's R_DrawColumn)
  and `dc-new.s` (ctk-c's, at the "+ Steps 2-3" state, 214 instructions); doomgeneric's `r_draw.c` from
  `compiler-toolkit-wt/_third_party/doom-e257a09-freedoom-0.13.0/`.

### Why
- The report's numbers must come from the records; the PR body is a summary written from them.

### What worked
- The board record gives fps; ms/frame = 1000/fps: base 66.599998 → 15.02, no promotion 78.683548 → 12.71, phase
  4b 80.171967 → 12.47, gcc 104.529144 → 9.57; × gcc 1.57, 1.33, 1.30.
- Csmith on 28efdc4 (p4b-cs3): 420 generated, 76 discarded (58 slow, 14 sanitizer, 4 ILP32), 344 agreed, 0 differed.
  On 72b826c (cs1 + cs2): 260 + 79 = 339 agreed.
- The PR head's gate: `gate full: PASS: 38 jobs on uu, bling, 90 records, 434189 passed, 9316 skipped; 7 min 09 s;
  tree b71a3d141718 (HEAD cb3e97d)`; minimums in suites.ts on the head: packages/mid 54, apps/c 199, apps/wasm
  260/262.

### What didn't work
- `docmgr doc add` named this file `09-diary-vault-report-for-phase-4b.md`; renamed to the brief's
  `09-diary-vault-report-phase4b.md` (untracked, `mv`).

### What I learned
- Disagreements between the PR body and the records:
  - "binary_trees through our backend: 0.82 → 0.67 (cmov)": 0.82 → 0.67 is ctk-c's (k0 0.82, k5 0.67; same-run base
    in k5 0.81). Through our backend (`ours`) binary_trees went 1.00 → 0.80 in k5, and 1.01 → 0.67 between ours-base
    and ours-v2 (cmov) in k1. ctk-c's 0.81-0.84 → 0.67 is not from cmov: ctkc-v2 in k1 is 0.81 and ctkc-v4 0.82, so
    the drop came after 9727981 (Step 3's commits or later).
  - "Doom's RV32 image: 604,044 → 591,756 bytes": 591,756 is in 3b54c20's commit message only, measured after the
    t6-label change from 594,464 (the promotion state); no record in `various/`.
  - "21 real-world programs … 1.526 → 1.423" under "before (main 0e7a9fa)": 1.526 is phase 4a's run mid4-p5 on
    e3ab251, not a same-run base; p4b-p2 had no base column.
  - The diary (Step 4) says R_DrawColumn's natBase loop copy has 11 instructions with one check; `/tmp/p4b/dc-new.s`
    shows 13 between the loop label and its branch back, of which the check (`bgeu`) and its address (`add t6, s11,
    a1`) are two. gcc's loop is 13 too.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- The PR body's other numbers agree with the records: kernels 1.160 → 1.120 and ours 1.130 → 1.114 (k5), sieve 1.51
  → 1.26, jacobi2d 1.45 → 1.37, quicksort 1.07 → 1.03 (k5), huffbench 1.49 (mid4-p5) → 1.24 (p4b-p2), the lea
  experiment's 1.61 against 1.38 (k4), R_RenderSegLoop 1657 → 1322 (log/08 Step 4), Csmith 344/0 of 420.

## Step 2: Figures (script 24), the report, and the vault commit

I wrote script 24 to make five figures from the records, wrote the report in `Projects/2026/12/07/` with them in its
`_assets/`, reviewed it once against the records (removing claims the records do not support), then committed and
pushed the vault with only the report and the five PNGs staged.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** the figures, the report, the vault commit and push.
**Inferred user intent:** see Step 1.
**Commit (code):** vault e8df38d — "PROJECT REPORT: compiler-toolkit PR #18 - CTK-015 phase 4b, backend and optimizer
(kernels 1.120, programs 1.423, Doom on the P4 1.30x gcc)" (pushed to go-go-golems/go-go-parc main)

### What I did
- `scripts/24-vault-report-p4b-figures.py` (palette, helpers and record readers from script 20): kernels (p4b-k5.csv,
  ctkc and ours against their same-run bases), programs (mid4-p5.csv against p4b-p2.csv), the per-commit and lea
  figure (p4b-k1.csv, p4b-k4.csv), Doom on the board (p4b-board-doom.txt, ms = 1000/fps), RV32 functions against gcc
  (log/08 Step 4's table as constants). Run as
  `python3 -I scripts/24-vault-report-p4b-figures.py various <vault>/Projects/2026/12/07/_assets` from /tmp.
- Palette check: `node …/dataviz/scripts/validate_palette.js "#257de0,#f47230,#00b894" --mode light`: all checks
  pass, contrast WARN for slots 2 and 3 (values labelled directly; the report carries the tables).
- To show `R_DrawColumn` after the t6 label change, ran script 22 on the p4b worktree (HEAD cb3e97d) over the Step 4
  mid file: `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/22-rv32-asm.ts . /tmp/p4b/doom-new2/doom.mid
  R_DrawColumn` → `# R_DrawColumn (f466): 196 instructions, 0 spill slots, frame 16`, `# code 591756 bytes`. Host
  only, compile only.
- The report: "Backend and optimizer: aligned loops, cmp and cmov, a whole-program alias rule, scalar promotion,
  kernels at 1.120 and Doom at 1.30 times gcc" (file name 205 bytes), 15 sections plus open questions, next steps,
  key points, inconsistencies and project files; short GPL excerpts only (cmap_to_fb abridged, R_DrawColumn's
  loop, gcc's 13-instruction loop).
- `git add` of the report and `_assets/ctk-p4b-*.png` only (the vault also had untracked `Research/2026/11/26/.mpl/`
  and `check.png`, not mine, left alone); commit, `git push`: `f7967aa..e8df38d  main -> main`.

### Why
- The board and kernel figures carry the PR's headline numbers; the per-commit figure shows what a single
  before/after hides; the RV32 figure is the gcc comparison.

### What worked
- All five figures rendered; checked each by eye.

### What didn't work
- First render: the kernels figure's legend covered binary_trees in the right panel (moved above the panels); the
  lea panel's gray "earlier trees" were indistinguishable (rewritten as three small bar charts with tree labels); the
  Doom figure's value labels were clipped at the right (x limit 17 → 21); aha-mont64's value label overlapped the
  axis label (x limit 0.4 → 0.25). The board figure first said "main's compiler" for e952f1d, which was PR #17's
  branch head: relabelled "before this PR".

### What I learned
- The 591,756 bytes of the PR body are reproducible (script 22 on the head over the Step 4 mid file), though that mid
  file predates memory.fill; see Step 1's list for the other disagreements.
- In the final run, fib is 1.21 against the base's 1.20: shrink-wrapping changed fib's shape, not its time.

### What was tricky to build
- Keeping attributions to what a record isolates: the programs have no same-run base and no per-commit run, so the
  report attributes only huffbench (the diary does, to the select rule).

### What warrants a second pair of eyes
- The report's statement that `s9` points at the runtime's words rests on the listing (`140(s9)` shadow stack
  pointer, `20(s9)` compared with `sp`), not on a source comment.

### What should be done in the future
- N/A

### Code review instructions
- Vault: `git -C go-go-parc show e8df38d --stat`; figures: rerun script 24 as above and compare.

### Technical details
- Report path: `/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12/07/PROJECT REPORT - compiler-toolkit
  - Backend and Optimizer - Aligned Loops, cmp and cmov, a Whole-Program Alias Rule, Scalar Promotion, Kernels at
  1.120 and Doom at 1.30 Times gcc - A Technical Deep Dive.md`.
