---
Title: 'Diary: vault report, the gaps and phase 1'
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
Summary: "The report agent's diary: a go-go-parc project report on CTK-014 (the three gaps with LLVM), CTK-015 phase 1 (packages/mid, PR #14) and CTK-016 (the cleanup, PR #13)."
LastUpdated: 2026-12-06T19:59:59.393456994-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report, the gaps and phase 1

The diary of the report agent (role: vault report) for the coordinator's request of a go-go-parc project report on
CTK-014, CTK-015 phase 1 and CTK-016. Steps are in chronological order.

## Step 1: The brief, and the sources read

The coordinator asked for one textbook-style report in the vault, theme "where the time goes, and the one IR built to
win it back", covering CTK-014's three gaps and their cause, CTK-015 phase 1 (`packages/mid`, PR #14) and CTK-016's
cleanup (PR #13) with its two review fixes. Phases 2 and 3 are being built now and are to be described as the plan
only. Every number must come from a diary, a results file or a command I ran. No commits; only the report, its
`_assets/` and this diary.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, in its parts that set scope: "Write a project report for the
user's Obsidian vault (go-go-parc) about three pieces of compiler-toolkit work: CTK-014 … CTK-015 phase 1 … CTK-016 …
The report's theme: where the time goes, and the one IR built to win it back." … "Truthfulness: every number must come
from a diary, a results file or a command you ran." … "Don't commit in the vault or the repository."
**Assistant interpretation:** Read CTK-014 on `ctk-014/gaps`, CTK-015 and CTK-016 on main (docs worktree), PRs #13 and
#14, `packages/mid/src`, and the two named earlier reports; write one report with figures; keep this diary.
**Inferred user intent:** A durable account of where ctk-c and the backends lose time against LLVM and what the shared
IR is meant to recover, ranked by expected gain, in the vault's existing series.
**Commit (code):** N/A (no commits by this agent)

### What I did
- Loaded the skills `textbook-authoring`, `pr-deep-dive-report`, `obsidian-vault-writing`, later `dataviz`.
- Read in full the vault reports "Wasm Phase 3 - The Optimizer" and "A C Compiler on the Toolkit, Part 2" (style,
  frontmatter, link form).
- CTK-014 (`git show ctk-014/gaps:…`, ticket `ttmp/2026/12/06/CTK-014--…`): the design doc, `log/01-diary-gaps.md`
  (Steps 1–9), `log/02-diary-rv32.md` (Steps 1–5), `various/inventory.{md,json}`, `rv32-gap3.md`, `rw/rw-ko.md`,
  `size/size-table.md`, `kernels/ctk014-kernels.md`, tasks, index.
- CTK-015 (docs worktree at a24033d): the design doc (§1–§7 and §10 in full, the rest skimmed), index.md, tasks,
  changelog, `log/01-diary-mid-level-ir-design.md`, `log/02-diary-phase1-packages-mid.md`.
- CTK-016: index, tasks, `log/01-diary-cleanup.md`, `log/02-diary-coordinator.md`; `tools/uu/README.md` and
  `tools/bench/README.md` from origin/main (618c13f); the review-fix commit b7f501e.
- `packages/mid/src/{runtime,ssa,index,ir}.ts` and `test/ssa.test.ts` from origin/main; `git show a3b80b4 --stat -M`
  and the translate.ts part of e81da55.
- PRs: `gh pr view 13|14 --json …` and `gh api repos/go-go-golems/compiler-toolkit/pulls/13/comments`.

### What worked
- Recomputed the headline geomeans from CTK-014's JSON (`various/rw/ctk014-rw-base.json`, `ctk014-rw-ic.json`) with a
  short python3 script: gap 1 = 1.521, gap 2 = 1.127, gap 1 with inlineCopy = 1.388 (each run's ctk-c over the same
  run's clang-Wasm reference), as the design doc states.

### What didn't work
- `gh pr view 13 --repo go-go-golems/compiler-toolkit --comments` → `GraphQL: Projects (classic) is being deprecated
  in favor of the new Projects experience …`. Used `gh pr view N --json title,state,…,comments,reviews` and
  `gh api …/pulls/13/comments` instead.
- My first recomputation of the inlineCopy geomean divided the inlineCopy run's ctk-c by the *base* run's reference
  and gave 1.374; the design doc's 1.388 divides by the reference timed in the same run. 1.388 reproduces that way.

### What I learned
- docmgr gave this diary number 03, not the brief's 05; I kept docmgr's number, as the brief says, and the brief's
  slug.
- PR #13's two findings came from the automated reviewer (chatgpt-codex-connector), P1 on `tools/uu/gates.sh` and P2
  on `tools/bench/results.ts:128`; PR #14's review found nothing.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
N/A

## Step 2: Five figures

Five static PNGs for the report, drawn with matplotlib from numbers copied out of CTK-014's results files (each value
in the script names its source), with the dataviz skill's reference palette, validated first.

### Evidence and commits
- `node …/dataviz/scripts/validate_palette.js "#257de0,#f47230,#00b894" --mode light` → "ALL CHECKS PASS", with a
  contrast WARN for orange (2.88) and aqua (2.54): values are labelled directly and the report carries the tables.
- Script `make_figs.py` in this session's scratchpad (not committed: the brief limits what I write); output copied to
  `go-go-parc/Projects/2026/12/06/_assets/`: `ctk-gaps-three-gaps.png`, `ctk-gaps-gap1-per-program.png`,
  `ctk-gaps-dispatch-liveness.png`, `ctk-gaps-sqlite-size.png`, `ctk-gaps-knockouts.png`.

### Noteworthy decisions or failures
- `findfont: Font family 'Inter' not found.` (matplotlib does not list the installed Inter); used Noto Sans, then
  `UserWarning: Glyph 8594 (\N{RIGHTWARDS ARROW}) missing from font(s) Noto Sans.` → a fallback list `["Noto Sans",
  "DejaVu Sans"]`.
- Looked at every PNG and fixed: clipped row labels, an annotation on the parity line, two dumbbell rows whose dots
  covered each other (CoreMark 1.554 → 1.552, speedtest1 1.286 → 1.291: nudged apart and labelled "a → b"), bars
  over the 24 px cap, a value label colliding with its row label.
- The sqlite3VdbeExec spill/reload counts come from two runs of CTK-014's `41-size-breakdown.ts`: the design doc's
  2,503/9,201 and 806/4,410; `size-table.md`'s spill+reload sum 11,708 (2,503 + 9,201 = 11,704), and the
  `--tag-locals` run's luaV_execute reloads 4,406. The figure uses the design doc's.

### Remaining requirements and next action
The report itself.

## Step 3: The report, and every number checked against the sources

Wrote the report in the vault: 13 numbered sections, then open questions, next steps, key points, the
inconsistencies found in the sources, and project files. It leads with the three gaps and a table of what each planned
change is expected to buy back (CTK-014's ranking mapped onto CTK-015 §7.2), then gives the evidence. Phases 2 and 3
are described as the design's plan only, without results.

### Evidence and commits
- Report: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Where the Time Goes - Three Gaps With
  LLVM at 1.52, 1.13 and 0.918, 73 Live Values Against Clang's 4, and One Shared SSA IR to Win Them Back - A
  Technical Deep Dive.md`, 16,562 words with frontmatter (about 14,400 outside code blocks); 5 Mermaid diagrams, 5
  figures, 8 code excerpts from the repository.
- Number check: a corpus of the sources was put in the scratchpad (CTK-014's ticket files from `ctk-014/gaps`;
  CTK-015's and CTK-016's docs; `tools/uu`, `tools/bench`, `packages/mid` and `spec/data.ts` from origin/main; the
  C Part 2 report; `gh pr view 13|14 --json …`). Then a script listed every number token of the report that is
  absent from the corpus: 3 of 526, a link title (2.96), a section number (12.5) and a sum I computed (11,704).
  Claims with context (the WAMR modules, rerere, the bling segfault, 241 tests, the wazero decision, the §10.1 quote,
  "plausible, untested", bench.h's LLVM remark) were checked one by one in context; all 21 commit hashes cited
  resolve (`git cat-file -t`), and all wikilinks resolve to existing notes.
- No commits (the coordinator commits the vault and this diary).

### Noteworthy decisions or failures
- Corrected while checking: the P4 model's calibration (Wasm phase 5, not "phase 4"); the determinism claim (rows
  identical "for every engine the two runs shared", as the diary says); the gcc segfault (sieve and matmul on bling,
  sieve alone on uu, CTK-016 Step 8); the LLVM/GCC remark attributed to bench.h's comment.
- Images use `![alt](_assets/…)` like the other 12/06 reports, not `![[…]]`. A wikilink alias inside a table cell is
  escaped (`\|`). Semicolons removed from Mermaid labels.
- The reports of the parallel agents (C Part 3, SIMD and the vectorizer, AArch64) existed in 12/06 by the end, so they
  are linked; Part 3 was still being written when I first checked.
- Kept in the report's "Inconsistencies" section rather than resolved: the two spill/reload runs (11,704 vs 11,708;
  4,410 vs 4,406), §10.1's "phase 2 supersedes" inlineCopy (the code goes in phase 3), three vs five runners, gap 2 on
  the kernels 1.210 vs 1.164, clang riscv32's sqlite3VdbeExec 38,998 vs 39,006 bytes, 1,157 vs 1,170 knockout runs.

### Remaining requirements and next action
Hand back to the coordinator. Not verified by me: inventory geomeans other than gap 1, gap 2 and inlineCopy's (taken
from `inventory.md` and the design doc, not recomputed). The figure script exists only in the scratchpad.
