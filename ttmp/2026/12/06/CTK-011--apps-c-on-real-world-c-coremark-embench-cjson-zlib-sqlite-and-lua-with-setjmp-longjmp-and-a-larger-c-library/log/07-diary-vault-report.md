---
Title: 'Diary: vault report'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The vault report on CTK-011 (PR #11): ctk-c on real-world C, written for the go-go-parc vault as part 3 of the C compiler series."
LastUpdated: 2026-12-06T20:00:15.310976392-05:00
WhatFor: "What the report agent read, measured and wrote, and where its numbers come from."
WhenToUse: "To check a number in the vault report, or to write the next one."
---

# Diary: vault report

The diary of the agent that writes CTK-011's project report for the Obsidian vault (go-go-parc). Entries are in
chronological order. This agent writes only the report, its figures and this file; the coordinator commits.

## Step 1: The brief, and the sources read

The coordinator asked for a textbook-style project report on CTK-011, merged as PR #11, as the third part of the
vault's "A C Compiler on the Toolkit" series. This step is the reading; nothing was written to the vault yet.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, which begins "Write a project report for the user's Obsidian
vault (go-go-parc) about **CTK-011: compiler-toolkit's C compiler (ctk-c) on real-world C**." It names the sources,
the skills (textbook-authoring, pr-deep-dive-report, obsidian-vault-writing, dataviz), the file name pattern, the
user's priority ("progress in performance and coverage"), and the rule that every number comes from a diary, a
results file or a command the agent ran.
**Assistant interpretation:** A sequel to the two C-compiler reports: lead with the ladder (which projects pass on
which engines, and how fast against gcc, clang and clang→wasm32), then explain setjmp/longjmp, the larger C library,
the fuzzing, and the review fixes, with real code and real numbers.
**Inferred user intent:** A durable record of how far ctk-c got on real programs and what it costs, in the vault.
**Commit (code):** N/A (the coordinator commits)

### What I did
- Read, in the docs worktree (ctk-docs/coordinator at 618c13f): `index.md`, `README.md`, `tasks.md`, the design doc
  `01-plan-…`, `reference/01-setjmp-and-longjmp-in-ctk-c.md`, and all six diaries (01 coordinator, 02 harness,
  03 setjmp, 04 fuzz, 05 sqlite-and-lua, 06 quickjs) in full; skimmed `scripts/` (01, 40, 41).
- PR #11: `gh pr view 11 --repo go-go-golems/compiler-toolkit --comments` failed (below); read it with `gh api`
  (`pulls/11`, `pulls/11/comments`, `issues/11/comments`, `pulls/11/reviews`).
- Code at the PR's head fef66eb (merge 5a721c7): `apps/c/src/codegen.ts` (unwindAnalysis, sjSplit, longjmp,
  cfgBody, switchTable, padLoop), `opt.ts` (`foldable`, `LOWEST_OBJECT`), `memdir.ts`, `libc/include/setjmp.h`,
  `libc/src/setjmp.c`, `include/stdatomic.h`, `native/wasi-host.c` (`open_beneath`), `realworld/fetch.ts`, the seven
  manifests, `realworld/quickjs/quickjs-wasm32.c`, `realworld/lua/nothrow.h`, `packages/rv32/src/asm.ts`; the review
  fix commit 316f0b6; `git diff --stat 5e861f4 fef66eb`.
- The harness agent's first `report.md` (`rw-harness/apps/c/out/realworld/report.md`, commit b0465be, laptop): the
  only results file with lines and module sizes for CoreMark, Embench, cJSON and zlib.
- The two earlier vault reports, "A C Compiler on the Toolkit" parts 1 and 2, in full, for style and links.

### What didn't work
- `gh pr view 11 --repo go-go-golems/compiler-toolkit --comments`: `GraphQL: Projects (classic) is being deprecated in
  favor of the new Projects experience … (repository.pullRequest.projectCards)`. The REST API (`gh api`) works.
- `git show $R:apps/c/…` in zsh with `R=fef66eb`: `fatal: ambiguous argument '…/fef66ebpps/c/libc/include/setjmp.h'`
  — zsh read `:a` as a history modifier. Quoted revisions (`"fef66eb:apps/…"`) from then on.

### What I learned
- main has moved since the PR: CTK-016 removed `realworld/time.ts` and wazero; the report quotes the code as merged
  (fef66eb) and says so.

## Step 2: The figures, and the numbers recomputed for them

Three PNG figures for the vault's `_assets/`, made with matplotlib from the diaries' numbers. Before drawing, the
timings JSON of diary 02 Step 9 was extracted from the diary and its ratios recomputed; they reproduce the diary's
(Embench geomeans 0.88 clang, 1.02 clang→wasm32 over 17, 1.71 ctk-c over 19; CoreMark 1.227/1.288/2.005; zbench
1.014/1.272/1.413).

### Evidence and commits
- Figures: `ctk-c-realworld-time-vs-gcc.png` (every timed workload, four builds, ratios to gcc -O2),
  `ctk-c-realworld-producer-gap.png` (ctk-c ÷ clang→wasm32 on the same backend), `ctk-c-realworld-embench.png` (the
  19 Embench programs). Palette: the dataviz skill's slots 1–3, validated with `validate_palette.js
  "#257de0,#f47230,#00b894" --mode light`: all checks pass, contrast WARN for orange and aqua (2.88, 2.54), so the
  report carries every plotted value in a table next to the figure.
- Numbers computed here, not in any diary (the report labels them as mine): ctk-c ÷ clang→wasm32 geomean over the 17
  Embench programs both link, 1.584; the same without wikisort (16), 1.41; ctk-c ÷ gcc over the 17 without wikisort and
  cubic, 1.48; per-workload ratios ctk-c ÷ clang→wasm32 from the medians: CoreMark 1.556, zbench 1.111, speedtest1
  1.300, Lua nothrow fib 1.741, spectral 1.988, tables 1.364, strings 1.338, QuickJS toolkit 1.738.
- C library size, counted with `git show REV:FILE | wc -l` over `apps/c/libc/{src,include}`: at 5e861f4 (main before
  the merge) 14 sources, 3,711 lines, 13 headers, 500 lines; at fef66eb 29 sources, 5,383 lines, 29 headers,
  1,186 lines.

### Noteworthy decisions or failures
- matplotlib did not find Inter (`findfont: Font family 'Inter' not found.`) although fontconfig lists it; registering
  `/usr/share/fonts/opentype/inter/Inter-*.otf` with `font_manager.fontManager.addfont` fixed it.
- The first renders clipped the longest row label and the gap chart's axis title; margins and labels adjusted, each
  render checked by eye.
- The figure script stays in this agent's scratchpad (`/tmp/claude-1000/s/143966256292/scratchpad/fig/make_figs.py`,
  with `timings.json`): the brief allows writing only the report, its assets and this diary.

### Remaining requirements and next action
- Write the report.

## Step 3: The report written, and a pass against the sources

The report is in the vault: `Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - A C Compiler on the Toolkit,
Part 3 - Seven Projects on Three Engines, setjmp by Returning, No Wrong Code in 1,003 Csmith Programs and 1.22 to 2.96
Times gcc - A Technical Deep Dive.md`, 15,425 words (`wc -w`), ten numbered sections plus inconsistencies, open
questions, next steps, key points and project files; three figures, two Mermaid diagrams. Nothing committed (the
coordinator commits).

### Evidence and commits
- Re-read for each section the diary step its numbers come from: 02 Steps 3 and 9, 03 Steps 3–4, 04 Steps 3–4, 12,
  14, 17, 19–20, 05 Steps 2, 4–7, 9, 10, 12, 06 Steps 2–3, 9–12, 01 Steps 10–12; the setjmp reference's example,
  costs and limits; the README at fef66eb; the manifests (run arguments and engines) with `python3 -I`.
- Checked every repository path in "Project files" with `git ls-tree -r --name-only fef66eb`: all present.
- Further numbers computed for the report (labelled as such in it): SQLite's 71 ms per 1,000 lines (20,548 ms /
  289,297 lines); module size ratios ctk-c / clang (0.72, 0.95, 0.78, 0.96, 0.67, 0.74, 0.65).
- Corrections made in the pass, before anyone read it: the Lua suite was not run under gcc (only the benchmark
  scripts' checksums were compared), so that claim went; "the brief kept third-party code away… the agents asked" was
  not in the sources and became the relayed decision as diary 05 Step 2 records it; clang's wasm32 range is 0.88–1.70
  (Lua `tables`), not 1.02–1.70; the `sqlite3VdbeExec` statistics are from before the dispatch fix and now say so;
  the fuzzing summary no longer credits the generators with finding PR #5's bugs (the review found them; 46
  reproduces them and found `%=`); `quickjs-wasm32.c` is three lines; the reason ctk-c's RV32 frames suffered more
  from missing coalescing is marked as consistent with, not measured.

### Noteworthy decisions or failures
- The first file name (with "SQLite and the Lua Suite Passing" in the subtitle) was 261 bytes, over ext4's 255; the
  subtitle was shortened to 220 bytes in all.
- New inconsistencies found while writing (in the report's section): README "about 3,700 lines" (5,383 at fef66eb);
  cJSON's manifest still excludes Unity's setjmp with the reason "ctk-c has no setjmp/longjmp yet"; several done
  items unchecked in tasks.md.

### Remaining requirements and next action
- Hand back to the coordinator (path, title, word count, sections, figures, unverified numbers, this diary).
