---
Title: 'Diary: vault report for PR 24'
Ticket: CTK-028
Status: active
Topics:
    - workbench
    - performance
    - profiling
    - doom
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T14:35:06.48526451-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 24

The vault report for PR #24 (CTK-028: Doom on a worker, the perf overlay, `-fprofile`, C-named native symbols, the
Profile view, `workbench-core.html`), written by a report agent in the perf worktree on `ctk-028/perf-profiling`.

## Step 1: The brief, the sources, and a check of every number against the records

The coordinator asked for a textbook-style deep dive of PR #24 in the go-go-parc vault, with figures made by a script in
this ticket, a screenshot of the workbench, and a list of every number in the records that disagrees with the PR body.
This step read the PR body (`gh pr view 24`, read-only), diary Steps 1–8, the design doc, the raw records in `various/`,
and the code the report explains, and compared the PR's numbers with the records line by line.

### Prompt Context
**User prompt (verbatim):** "write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)" (2026-12-05), and "we should keep doing vault reports as we open PRs (basically, on signfiicant milestones)" (2026-12-06), relayed by the coordinator with the brief for PR #24.
**Assistant interpretation:** Write `PROJECT REPORT - compiler-toolkit - <title> - A Technical Deep Dive.md` in
`Projects/2026/12/07/`, with 3–5 figures from a numbered script here; commit and push the vault (the report and its
assets only); keep this diary; commit it with the script on the PR branch and push.
**Inferred user intent:** A durable explanation of why Doom felt slow and of what runtime profiling ctk now has, with
numbers that can be trusted.
**Commit (code):** N/A

### What I did
- Read `log/01-diary-perf-and-profiling.md`, `design-doc/01-…`, every file in `various/`, `scripts/01-04`;
  `packages/mid/src/instrument/{profile,read}.ts`, `packages/backend/src/x64/module.ts` (`nameSymbols`),
  `apps/workbench/src/{doom-worker,runners}.ts`, the Profile view in `packages/workbench/src/page/views.ts`,
  `apps/c/docs/internals.md`, `apps/c/realworld/doom/doomgeneric_ctk.c`, doomgeneric's `D_DoomLoop`.
- `git pull` (up to date at 15c24a5); `npm run build -w apps/workbench -- --full` (workbench-full.html 19,632 KiB) and
  `build/build.ts --core` (workbench-core.html, "1502 KiB (the examples only)", 1,538,271 bytes).

### Why
- The brief: verify every number from the records, not from the PR body.

### What worked
- Most of the PR body matches the records exactly: 35 fps, ≥ 1170 ms (1170.7, the longest `doom_tick` of the 20 s title
  loop), 38.4/43.8 ms after, 85.7 → 1.7 ms/s, the standalone realtics, uu's 922/871/1039 ms, the Wasm sizes, the
  block and call counts, the gate line, Csmith's 129/0 and 89/0, 1502 KiB.

### What didn't work
- N/A

### What I learned
- Disagreements between the records and the PR body (also in the report's last section):
  - "apps/c 205/205": the gate record has `test/apps/c checks-off 217 (1 skipped)`; 205 is from before main was merged.
  - "Doom used about 1.2 ms of each 28.6 ms frame: 0.6 ms of Wasm, 0.3 ms converting, 0.07 ms putImageData": the parts
    add to about 1.0 ms. `play-before-e1m1-10s.txt`: doom_tick 33.2 ms/s at 35 frames/s is 0.95 ms a frame, and
    draw_frame (0.283 ms a call, which includes putImageData) runs inside doom_tick.
  - Native cost of `calls`, "+3%": the four uninstrumented runs in `native-profile-doom.txt` took 5465, 5449, 5392 and
    5710 ms (a 5.9% spread on the loaded laptop); calls' 5637 lies inside it.
  - r_draw.c:144 at 8.0% and r_draw.c:634 at 6.4% are not in any committed record (`native-profile-doom.txt` prints
    only the top three blocks); Step 2 below re-measures them.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- `gh pr view 24 --repo go-go-golems/compiler-toolkit` fails on the classic-projects GraphQL deprecation; `--json
  title,state,body,…` works.

## Step 2: The in-page timedemo's split is wrong: the first melt runs inside doom_start

The browser column of the cost table (design doc §4.4) uses the in-page timedemo's loop time, which the design doc says
"includes a ~1.1 s melt in real time". Its split did not add up: the "none" row gives Doom 0.019 ms a frame, 136 ms for
the whole demo, while the same demo executes `R_DrawColumn`'s loop 317,864,166 times. I re-ran the timedemo and timed it
from the page; the 1.12 s of waiting happens before the loop the worker times, not inside it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A number in the cost table looked impossible; find out which one is wrong before writing
about it.
**Inferred user intent:** numbers that can be trusted.
**Commit (code):** N/A (measurements; the scripts are committed with this diary)

### What I did
- `node --conditions=ctk-source scripts/01-doom-perf.ts timedemo demo1` (laptop, headless Chromium):
  `timedemo: 7156 frames in 1271 ms, 5631.1 frames/s; ms/frame: Doom 0.015, convert 0.005, wait 0.157` and
  `timed 7117 gametics in 84 realtics`. 84 realtics are 2.40 s by the same clock (the worker's `ticks_ms`), more than
  the 1271 ms the worker measured for the whole loop.
- A throwaway probe (`/tmp/ctk028-vr/wall.ts`, not kept) clicked Run and polled `doom.frames`/`doom.exited` from the
  page: first frame 304 ms after the click, exit at 2825 ms; the worker reported 1386 ms of loop and 88 realtics
  (2.51 s). 2825 − 304 − 1386 = 1135 ms, the size of the wait (0.157 × 7156 = 1123 ms).
- Kept as `scripts/07-vault-report-pr24-timedemo-wall.ts` and run again (`various/vr24-timedemo-wall.txt`): `first frame
  to exit: 2480 ms; worker's loop: 1343 ms; realtics: 87 (2486 ms); outside the loop: 1137 ms`. Doom's own clock and
  the page's wall clock agree to 6 ms; the worker's loop misses 1.14 s.
- Read `doomgeneric_ctk.c`: `doom_start` calls `doomgeneric_Create`, and doomgeneric's `D_DoomLoop` ends with one
  `doomgeneric_Tick()`, so the first tic, and its `D_Display` melt, run inside `doom_start`. `doom-worker.ts` adds
  every `sleep_ms` to `S.waitMs`, but times only the `doom_frame` loop after `doom_start` (`t0 = now()` after it).

### Why
- The report explains why time mode costs 20× in a browser; the denominator of that 20× had to be right.

### What worked
- The explanation accounts for every run on record: Step 3's in-page runs (2568 ms of loop and 129 realtics = 3686 ms;
  4173/186 = 5314; 6110/253 = 7229: each about 1.12 s apart) and the standalone page's (1974 ms of frames and 110
  realtics = 3143 ms) differ by the melt.

### What didn't work
- N/A

### What I learned
- The browser loop times (1299, 1331, 1484, 26,227 ms) do *not* include the melt, so the +2%, +14% and 20× in the PR
  body are ratios of Doom's work and stand. What is wrong is the split's "Doom" and "wait" columns in
  `page-profile-cost.txt` (and the design doc's parenthesis): the wait is not part of the loop, and Doom's own time is
  (loop − convert), about 0.18 ms a frame for "none", not 0.019.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The fix belongs in `doom-worker.ts`: count `waitMs` only inside `loop()`, or time `doom_start` too. Not changed here
  (report agent; code is the coordinator's).

### What should be done in the future
- Fix the split as above; reword design doc §4.4's "(it includes a ~1.1 s melt in real time)".

### Code review instructions
- `apps/workbench/src/doom-worker.ts` lines 123–128 (sleep_ms) and 192–212 (doom_start, the timedemo loop).

### Technical details
- Raw: `various/vr24-timedemo-none.txt`, `various/vr24-timedemo-wall.txt`, `various/vr24-timedemo-blocks.txt` (the
  block-profiled timedemo: r_draw.c:139 24.5%, :144 8.0%, :634 6.4%, which confirms the PR body's two unrecorded shares).

## Step 3: Screenshots, figures, the report, and the vault commit

The report is written and pushed to the vault: `Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - Doom Off the
Page Thread and a Profiler in the Compiler - Melts That Froze the Page 1.17 s, -fprofile on Every Engine, C Names for
callgrind and gdb - A Technical Deep Dive.md` (211 bytes of file name), with four figures in `_assets/`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the screenshot, the figures, the report; commit and push the vault staging only the
report and its assets.
**Inferred user intent:** see Step 1.
**Commit (code):** vault 7af19b0 — "PROJECT REPORT: compiler-toolkit PR #24 - CTK-028: Doom off the page thread …"

### What I did
- `scripts/05-vault-report-pr24-screenshots.ts` (from CTK-026's report script on ctk-docs/coordinator): Doom compiled
  with profile `blocks` (6122 ms, 648 functions, 726,335 bytes of Wasm), 20 s of the title loop, Snapshot, the Profile
  view's lines and functions tabs. Output `various/vr24-screenshots.json`: `doom, a snapshot after 21.1 s, blocks`,
  316 functions, R_DrawColumn 2,302,747 calls, r_draw.c:139 15.92% of work; the overlay 35.0 tics/s, maxLoop 1169.6 ms;
  no console errors.
- `scripts/06-vault-report-pr24-figures.py` (`python3 -I`, matplotlib 3.10.8): frame-gap, profile-cost, hot-spots,
  every number copied from a named file in `various/`.
- `scripts/01-doom-perf.ts timedemo demo1 --profile blocks` again (`various/vr24-timedemo-blocks.txt`), which gives the
  PR body's line shares (24.5, 8.0, 6.4%).
- `npm run gate -- full --dry-run` (selection only, nothing ran): 53 suites, so the ten the affected run left out are
  packages/toolkit, packages/rv32, apps/query, apps/tensor, apps/typed, apps/gb, tools/gate and the three gb image checks.
- Vault: `git pull --rebase`, `git add` of the report and the four `ctk-pr24-*.png` only, commit, push.

### Why
- Figures from the records, not from the PR body; the screenshot shows the overlay, the Profile view and the counter
  code in the Wasm output at once.

### What worked
- The rebuilt page and the records agree (726,335 bytes for the blocks build, 1502 KiB for workbench-core).
- Arithmetic used in the report: the 25 most-called functions make 60,964,990 calls, so a clock read costs at most
  24,928 ms / (2 × 60,964,990) ≈ 204 ns in the browser and ≈ 28 ns natively.

### What didn't work
- First renders of the figures: empty `barh` calls gave legends without colours (replaced by `Patch` handles), and a
  label overlapped the native baseline band; fixed before copying.
- The lines tab of the Profile view renders tall rows in the 1680×980 screenshot; the report uses the functions tab.

### What I learned
- `D_Display`'s 1,088 ms of native self time is about one melt: time inside a host import (`I_Sleep`) is the caller's
  self time. Stated in the report as the likely reading, not as measured.
- `nameSymbols` does not put `opts.initSymbol` in `taken`; a C function named like the init symbol would be defined
  twice in one assembly file. Reported as a residual risk.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The report's section 5.3 (the timedemo split) and its "Inconsistencies in the sources".

### What should be done in the future
- See Step 2 (the split's fix) and the report's next steps.

### Code review instructions
- `python3 -I scripts/06-vault-report-pr24-figures.py OUT`; `node --conditions=ctk-source
  scripts/05-vault-report-pr24-screenshots.ts <worktree> OUT 20` after `npm run build -w apps/workbench -- --full`.

### Technical details
- The vault's other untracked files (`Research/2026/11/26/.mpl/`, `check.png`) were left alone.
