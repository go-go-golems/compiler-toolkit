---
Title: 'Diary: vault report, tools/gate'
Ticket: CTK-017
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The report agent's diary: a go-go-parc project report on CTK-017, tools/gate (PR #15, ctk-017/gate at 9a2c5cb)."
LastUpdated: 2026-12-06T23:55:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report, tools/gate

The diary of the report agent (role: vault report) for the coordinator's request of a go-go-parc project report on
CTK-017, `tools/gate`. This ticket folder did not exist on `ctk-docs/coordinator`; I created it with `mkdir -p`, with
the same folder name as on `ctk-017/gate`, as the brief says. Steps are in chronological order.

## Step 1: The brief, and the sources read

The coordinator asked for one textbook-style report in the vault on `tools/gate` (PR #15, branch `ctk-017/gate`, head
9a2c5cb), framed by the user's priority, progress in performance and coverage: wall times old against new, parity in
26 counts, the fault list, and the real-world ladder as data (28 records, 335 passes), with the limits stated (the
7-minute target unproven, a run dies with its driver, quick is quick only for small changes, the selection
heuristics). The declared-inputs follow-up is to be described as a plan, not as results.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, in its parts that set scope: "Write a project report for the
user's Obsidian vault (go-go-parc) about **CTK-017: `tools/gate`**, compiler-toolkit's new TypeScript gate runner." …
"**Truthfulness:** every number must come from the diary, the PR body, a run record or a command you ran. Where sources
disagree, list it in an "Inconsistencies in the sources" section." … "**Don't commit or push**, in the vault or the
repository." … "**Other machines:** don't run anything on uu, bling or the board."
**Assistant interpretation:** Read the CTK-017 ticket (design doc, tasks, diary Steps 1–11, PR body), `tools/gate`,
the runners' record changes, the deleted `gates.sh`, the run records under `tools/gate/out/runs/`, the follow-up branch
and PR #15; write one report with figures; keep this diary and the figure script here.
**Inferred user intent:** A durable account of why the gate was rebuilt, what it guarantees, how fast and how
trustworthy it is, and what it still cannot do, in the vault's compiler-toolkit series.
**Commit (code):** N/A (no commits by this agent)

### What I did
- Loaded the skills `textbook-authoring`, `pr-deep-dive-report`, `obsidian-vault-writing`.
- CTK-017 on `ctk-017/gate` (worktree `compiler-toolkit-wt/gate`, clean at 9a2c5cb): design doc, tasks.md, diary
  Steps 1–11 in full, `various/pr-body.md`, scripts 01–04.
- `tools/gate/*.ts` and its README; the tests' names and `faults.test.ts`'s setup; the record changes in
  `apps/wasm/src/spec/{main,data}.ts`, `apps/c/corpus/*` (`git diff -M`), `tools/bench/bench.ts`,
  `apps/c/realworld/{realworld,report}.ts`; `git show origin/main:tools/uu/{gates.sh,gates.expected,sync.sh}` and the
  false-green fix `git diff b7f501e^ b7f501e -- tools/uu/gates.sh`.
- The 14 run records in `tools/gate/out/runs/` with two scratch scripts (one line per run; per job: start time from
  the log's `#gate in …; <ISO time>` header, wall time, CPUs, records).
- The follow-up: `git show --stat ctk-017/declared-inputs` (c7d6541, WIP), `refs.ts` and `roots.ts` there.
- The coordinator's CTK-016 diary (Step 2) in the docs worktree.
- PR #15: `gh api repos/go-go-golems/compiler-toolkit/pulls/15` and its comments and reviews.
- "Where the Time Goes" in full; the other reports' frontmatter.

### What worked
- Every wall time the diary gives for a gate run matches its run record: 742.2 s (12 min 22 s), 610.0 s
  (10 min 10 s), 824.2 s (13 min 44 s), 880.3 s (14 min 40 s), 2113.0 s (35 min 13 s), 345.0 s (5 min 45 s).
- The ladder record sums to 335 passes in 28 records; the merged-tree run has 26 jobs and 57 records.

### What didn't work
- `gh pr view 15 --repo go-go-golems/compiler-toolkit --comments` → `GraphQL: Projects (classic) is being deprecated
  in favor of the new Projects experience, …`. Used `gh api …/pulls/15`, `…/pulls/15/comments`, `…/issues/15/comments`
  and `…/pulls/15/reviews`.
- My first one-line run summary, a `python3 -c '…'` with escaped quotes inside an f-string → `SyntaxError: unexpected
  character after line continuation character`. Wrote the script to a file instead.

### What I learned
- PR #15 already has one automated review finding (P2, `tools/gate/select.ts:190`): in quick mode, `--suites
  typecheck/apps/typed` with a change in apps/typed selects nothing and passes. Reproduced with a dry run (below).

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
- Dry runs on the laptop (they write no run record; `git status` stayed clean):
  `node tools/gate/gate.ts quick --changed apps/typed/src/index.ts --suites typecheck/apps/typed --dry-run` →
  "gate quick: tree 6497f9ef6f9e (HEAD 9a2c5cb); nothing to run"; the same without `--suites` → `laptop
  test/apps/typed (2 cores, ~0.3 min)`; `full --dry-run` → "uu: 22 suites, bling: 4 suites".
- The scheduler's own estimate, `simulate()` from `schedule.ts` on the full tier's declared widths and minutes (a
  scratch `.mjs`): uu 97.2 declared core-minutes, a lower bound of 8.10 min on 12 cores, a simulated makespan of
  8.40 min; bling 9.6 core-minutes, 2.40 and 2.60 min.
- Measured core-minutes (each job's wall time × its declared width) against the host's wall time, on uu: 141.9 → 11.82
  min bound, 12.37 min wall (f545); 116.7 → 9.73, 10.16 (68dd); 154.2 → 12.85, 13.74 (be73); 169.0 → 14.08, 14.67
  (df98).

## Step 2: Four figures, from the run records

Four static PNGs, drawn with matplotlib by `scripts/05-vault-report-figures.py` (this folder) from the run records and
job logs under the gate worktree's `tools/gate/out/runs/`, with the suites' widths and the scheduler's estimate read
from the code through node. Only the old scripts' two wall times (792 s, 227 s) are copied from the gate diary.

### Evidence and commits
- `node …/dataviz/scripts/validate_palette.js "#257de0,#f47230,#00b894,#f2a600" --mode light` → "ALL CHECKS PASS",
  contrast WARN for slots 2–4: every value is labelled directly, and the report carries the tables.
- `python3 scripts/05-vault-report-figures.py ~/…/compiler-toolkit-wt/gate <scratchpad>/figs`, then copied to
  `go-go-parc/Projects/2026/12/06/_assets/`: `ctk-gate-wall-times.png`, `ctk-gate-merged-run.png`,
  `ctk-gate-bound-vs-wall.png`, `ctk-gate-realworld-ladder.png`. It prints the estimate: uu 97.2 width-minutes,
  simulated makespan 8.4 min; bling 9.6 and 2.6.
- No commits.

### Noteworthy decisions or failures
- zsh: `git show $c:tools/gate/suites.ts` in a loop → `fatal: ambiguous argument 'f019689ools/gate/suites.ts'`
  (`$c:t` is zsh's tail modifier). `"${c}:tools/…"` fixed it. The declared widths at f019689, 5fa7ae3 and ad60a61 equal
  HEAD's, apart from the ladder's split, so HEAD's widths serve for the older runs' work sums.
- Looked at every PNG and fixed: the two reference-line labels drawn over each other, the old row's label clipped at
  the right edge, the Gantt's legend over its subtitle, the bling panel's label over uu's tick labels, and spikes in
  the cores-held strip (a job's successor starts within a second of its end; the strip now samples every 3 s), and the
  bound labels crossed by the 7-minute line.
- c-testsuite's declared minutes (2.5, 0.8, 1.4) were measured with 4 jobs per engine (`suites.ts` comment, script
  01), while the suites run 2 wide with `--jobs 2`; c-testsuite/rv32emu was the last job of the merged-tree run
  (214.3 s against 1.4 min declared). A reading of the code and the record, for the report's open questions.

### Remaining requirements and next action
The report itself.

## Step 3: The report, checked against its sources; PR #15 moved during the writing

The report is written: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - One Gate for Three
Machines - Missing Results Fail, 26 of 26 Counts Equal, 14 Faults Caught, the Real-World Ladder as 28 Records and Full
Checks in 10 to 15 Minutes - A Technical Deep Dive.md` (filename 227 bytes; 13,151 words with frontmatter and code,
10,888 outside code blocks). Results first (wall times, parity, faults, the ladder), then the mechanics, the
selection heuristics and the declared-inputs plan (as a plan), lost hosts, the switch-over, failures, open questions
and an "Inconsistencies in the sources" section of eight items.

### Evidence and commits
- **Number check.** A scratch script listed every number in the report (289) and searched for each in a corpus of
  the sources (diary, design doc, PR body, tasks, run-record summaries, README, code, my command outputs). 11 were
  absent, all mine: two differences in the bound table (0.43, 0.59), 13.4 min (the strip's first drop below 12 at
  801.2 s), the figure's three ladder job minutes, the 1,019 s sum, and the run ids and tree prefixes of my dry runs.
- **PR #15 moved.** `gh api repos/go-go-golems/compiler-toolkit/pulls/15` at the end gave
  `{"additions":6764,"changed_files":76,"commits":28,"deletions":244}`, head 3b70029, where my first call gave 6,708
  and 27; the review comment's `line` became null. 3b70029 is the coordinator's fix of the P2 finding (CTK-016
  coordinator diary Step 3). At 3b70029 on the laptop: `node tools/gate/gate.ts quick --changed
  apps/typed/src/index.ts --suites typecheck/apps/typed --dry-run` → `laptop typecheck/apps/typed (1 cores, ~0.2
  min)`; `quick --suites no-such-suite --dry-run` → "gate: --suites no-such-suite: no such suite", exit 2. Section
  7.4, the summary, the next steps, an open question and the inconsistencies were updated; the report still describes
  9a2c5cb, as the brief asks, and says so.
- **Diagrams.** The four Mermaid blocks render with the cached mermaid-cli (`mmdc -p pp.json` with
  `{"args":["--no-sandbox"]}`) after I replaced `;` in labels, which sequence diagrams treat as a separator.
- Wikilinks: all five resolve to notes in `Projects/2026/12/06/`. The four `_assets` PNGs are byte-identical to the
  final renders.
- No commits, in the vault or either worktree.

### Noteworthy decisions or failures
- `mmdc` first failed: `Failed to launch the browser process! … No usable sandbox!`. The input is my own diagram
  text, so `--no-sandbox` through a puppeteer config was acceptable. A `find / -name mmdc` I started to locate it
  ran past 120 s and was stopped; the npx cache had it.
- A second reading against the sources corrected six of my sentences: the reviewer found the old false green on
  PR #13 by reading the code (the coordinator's stub-`node` check showed it), not by reproducing it; the fault demo's
  second line is the runner that dies, the third the one that exits 0 with no records; the spec runner (not every
  runner) writes its file only at the end; EASY backfilling came while rewriting a test whose expectation was wrong;
  the whole-tree cache key is the design's, confirmed by the README false green (diary: "as designed"); "every
  quoting bug" became the one ssh line of `sync.sh`, quoted exactly.
- Untracked `Research/2026/11/26/.mpl/` and `check.png` in the vault date from 26 November and are not mine.

### Remaining requirements and next action
The hand-off to the coordinator, who commits and pushes the vault.
