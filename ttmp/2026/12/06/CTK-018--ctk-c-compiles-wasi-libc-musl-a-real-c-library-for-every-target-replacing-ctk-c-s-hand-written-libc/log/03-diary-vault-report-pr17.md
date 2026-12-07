---
Title: 'Diary: vault report for PR #17'
Ticket: CTK-018
Status: active
Topics:
    - c-compiler
    - libc
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The vault-report agent's diary: the go-go-parc report for PR #17 (CTK-018 wasi-libc + CTK-019 Doom), its figure script (scripts/14), the numbers checked against the records."
LastUpdated: 2026-12-07T06:45:08.136189645-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR #17

Chronological, oldest first. Docs worktree `compiler-toolkit-wt/docs`, branch `ctk-docs/coordinator`. The report itself
goes into the go-go-parc vault, not this repository.

## Step 1: The brief, the docs branch, and the sources read

The coordinator asked for the vault report of PR #17 (CTK-018 and CTK-019 as one PR). Before anything else the docs
branch needed the two tickets' folders: it had neither origin/main (PR #16's merge) nor `ctk-018/libc-doom`. Both
merged cleanly. Then I read every source the brief names, from the docs tree and the PR's worktree, and checked the PR
body's numbers against the records while reading.

### Prompt Context
**User prompt (verbatim):** the standing instruction, as the coordinator relayed it: on 2026-12-05, "write a detailed
project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no
analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)"; on 2026-12-06, "we should keep
doing vault reports as we open PRs (basically, on signfiicant milestones)".
**Assistant interpretation:** (the coordinator's brief) a textbook-style deep dive of PR #17 in
`go-go-parc/Projects/2026/12/07/`, coverage and performance first, 3-5 figures from a numbered script of this ticket,
every number from the records; commit and push the vault (the report and its `_assets/` only); diary and script
committed here; no commit to `ctk-018/libc-doom`, no push of compiler-toolkit.
**Inferred user intent:** a durable, readable record of the milestone "a real C library, and Doom on three hosts",
continuing the series of reports.
**Commit (code):** N/A (docs only; this step's commit is listed in Step 3).

### What I did
- `git merge --no-edit origin/main` (a7fb970), then `git merge --no-edit ctk-018/libc-doom` (87444c7), both without
  conflicts; the CTK-018 and CTK-019 folders exist now.
- `docmgr doc add --ticket CTK-018 --doc-type log --title "Diary: vault report for PR #17"` created
  `log/03-diary-vault-report-for-pr-17.md`; I renamed it to the brief's `03-diary-vault-report-pr17.md` (untracked
  then, so a plain `mv`; `git mv` refused: "not under version control").
- Read: the PR body (`tools/gate/out/pr17-body.md` in the libc-doom worktree; `gh pr view 17` for its state: open,
  head e952f1d, +15,838 / -7,761 in 244 files); CTK-018's design doc and both diaries; CTK-019's design doc and diary;
  the records in both `various/`; `apps/c/src/archive.ts`, `libc/library.ts`, `libc/overlay/include/tgmath.h`,
  `src/link.ts`'s rules; doomgeneric's `i_video.c` (`cmap_to_fb`, `I_FinishUpdate`) and `i_video.h` (`struct color`)
  in the pinned extraction under `_third_party/doom-e257a09-freedoom-0.13.0/`; main's `tools/gate/suites.ts`
  (0e7a9fa) for the "before" counts; the previous report ("One IR Under C") for format and continuity.

### Why
- The brief says to verify every number from the records rather than the PR body; reading the records first also
  gave the figures their inputs.

### What worked
- Every headline number of the PR body has a record behind it: 53.90 fps and 16.17 game ms (`13-p4-wasi-libc.log`),
  16.86 fps (CTK-019 Step 8), Doom 1052.2 / 876.6 / 839.7 ms and the -2.14 % geometric mean
  (`13-timing-main-vs-branch.md`), the full gate's line (integration Step 7), Csmith 336/0, npm pack's 1423 files.

### What didn't work
- N/A.

### What I learned
- The "before" column of the PR's gate table is main's gate minimums (`at(174)`, `native: 218`, `native: 1455` in
  main's suites.ts), not counts measured on main.
- Two counts in the PR body disagree with the records (Step 2 lists them with the rest).

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `git log --oneline -3` on `ctk-docs/coordinator` shows the two merges.

### Technical details
- Merge bases: origin/main 0e7a9fa; `ctk-018/libc-doom` e952f1d.

## Step 2: The numbers that disagree, and the figure script (scripts/14)

Checking the PR body against the records found four disagreements. The figure script reads the records directly
(two sets of numbers that exist only in diaries are constants with citations), and makes four figures. The first
renders had overlapping labels and one wrong ratio, fixed before the report used them.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** figures from a numbered ticket script, Python run as `python3 -I`.
**Inferred user intent:** figures that can be regenerated from the records.
**Commit (code):** N/A (committed with Step 3).

### What I did
- **Disagreements found:**
  - **The symbol count.** The PR body says the release's `defined-symbols.txt` has 1398 symbols, as CTK-018's diary
    Step 1 does. The file (`_third_party/wasi-libc-wasi-sdk-34/expected/wasm32-wasip1/defined-symbols.txt`) has 1399
    names: `wc -l` prints 1398 because the last line has no newline (`grep -c .` gives 1399; `od -c` of the tail ends
    in `y n f` without `\n`). Diary Step 5 has it right: 1389 defined + 10 long-double-only = 1399.
  - **The WAD's size.** The PR body (and CTK-019 Step 7) says 28.6 MB. `freedoom2.wad` is 28,787,748 bytes
    (`ls -l` of the extraction, and the `recv` line's `"bytes":28787748`): 28.8 MB, 27.5 MiB. CTK-019 Step 1 and its
    design doc say 28.8 MB.
  - **ctk-c's game time on the board.** The brief's "15.2-16.2 ms" mixes the old library's panel-off run (15.20) with
    wasi-libc's async run (16.17). On the PR head (wasi-libc) the range is 15.02 (panel off) to 16.17 (async); on
    the old library 15.20 to 16.35.
  - **The old library's size.** CTK-018's design doc §1 says "about 5,400 lines"; the deletion (80d832a) removed 58
    files and 6569 lines (diary Step 7, design doc §6).
- `scripts/14-vault-report-pr17-figures.py CTK018_VARIOUS CTK019_VARIOUS OUT_DIR`: the board's frame time per
  configuration (stacked game / draw_frame ms, fps labelled), ctk-c against gcc and clang (native timedemo; board game
  ms), L1's member-check rounds with the build-time cost, and the 21 programs' change against main.
- Run: `python3 -I CTK-018--*/scripts/14-vault-report-pr17-figures.py CTK-018--*/various CTK-019--*/various
  /tmp/pr17-figs` from `ttmp/2026/12/06/` → four PNGs, `geomean ctkc change -2.14 % over 21` (equal to the record's
  line).
- Palette: `node scripts/validate_palette.js "#257de0,#f47230,#00b894" --mode light` (dataviz skill): all checks
  pass, contrast WARN for slots 2 and 3, so every bar has a direct value label.

### Why
- Figures computed from the records cannot drift from them; the constants are the two places where no record file
  exists (board session 1 had no log file; L1's rounds are only in the diary).

### What worked
- The parser of the board's lines handles both logs (session 2's lines carry a time and a key, the wasi-libc
  session's do not).

### What didn't work
- First render: the L1 panel's labels collided with each other and the legend; the build-time and programs legends
  sat on bars. Moved the counts inside/above the bars and the legends to free corners.
- First render's "ctk-c before phase 4a" bar said 1.92× clang: I had divided CTK-019's 1686 ms by the branch run's
  clang (876.6). The record's own clang in that run is 889 ms, so 1.90×, as `doom-timedemo-1.md` says. Each ratio now
  uses the clang of its own run.

### What I learned
- cubic's improvement is -48.8 % against main 0e7a9fa but -68 % in CTK-018 Step 11 against b6ffacb: main's cubic
  had already dropped from 159 to 98.2 ms with PR #16's later optimizer commits. Not a disagreement, two baselines.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Board session 1's draw ms (18.28) divides by 2688 frames, the session 2 lines by 2703; the script follows each
  record.

### What should be done in the future
- N/A.

### Code review instructions
- Rerun the script as above and compare the PNGs with the vault's `_assets/ctk-doom-*` and `ctk-libc-*`.

### Technical details
- matplotlib 3.10.8, fonts Noto Sans / DejaVu Sans, 200 dpi.

## Step 3: The report, written, checked and pushed to the vault

The report is in the vault at `Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - A Real C Library and Doom -
wasi-libc Built by ctk-c, 120 of 120 libc-tests, Eight Freedoom Demos Equal to gcc Frame by Frame and 53.9 fps on the
PicoCalc - A Technical Deep Dive.md` (217 bytes of file name), with the four figures in `_assets/`. The vault commit
f7967aa is pushed; it stages only the report and its four PNGs.

### Evidence and commits
- Vault: f7967aa — "PROJECT REPORT: compiler-toolkit PR #17 - wasi-libc built by ctk-c and Doom on three hosts
  (CTK-018, CTK-019)", `git push`: `00c61bc..f7967aa  main -> main`. The vault's other untracked files
  (`Research/2026/11/26/.mpl/`, `check.png`) were left alone.
- `cmp` of each `_assets/ctk-{doom,libc}-*.png` against the script's output in /tmp/pr17-figs: identical.
- Every wikilink in the report resolves to a note in `Projects/2026/12/06/` or `12/07/` (checked with a loop over
  the `[[…]]` targets: six, all present).
- Structure: results first (coverage, then performance, then what the numbers do not say), concepts in dependency
  order, CTK-018 (sections 3-6), CTK-019 (7-11), the integration, the npm decision, a failure table, open questions,
  next steps, key points, inconsistencies, project files. GPL code is limited to a short excerpt of `cmap_to_fb`; no
  game art.

### Noteworthy decisions or failures
- The aliasing explanation of `cmap_to_fb` (a `uint32_t` store may modify `s_Fb`'s `uint32_t` fields and the `int`
  `fb_scaling`) is my reading of the C source; the diary attributes the 26 ms to the missing optimizer. The report
  says both, and that the XRGB path was never measured on the board with the optimizer.
- A fifth disagreement found while writing: CTK-019 Step 11 says the panel at 60 MHz "shows about 47" frames a
  second; its record (2526 of 2703 pushed at 53.40 fps) gives about 50, and the play counter read 51-53. Listed in
  the report's inconsistencies with the four of Step 2.

### Remaining requirements and next action
- Commit this diary and scripts/14 on `ctk-docs/coordinator` (not pushed; compiler-toolkit is not pushed by this
  agent), then report to the coordinator.
