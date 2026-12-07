---
Title: 'Diary: vault report for phases 2, 3 and 4a'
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
Summary: "The report agent's diary: a go-go-parc project report on CTK-015 phases 2 (the structurizer), 3 (C to mid) and 4a (the optimizer on mid), for the pull request of branch ctk-015/p4a-passes."
LastUpdated: 2026-12-07T04:58:38.738076804-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for phases 2, 3 and 4a

The diary of the report agent (role: vault report) for the go-go-parc project report on CTK-015 phases 2, 3 and 4a,
written when the pull request of `ctk-015/p4a-passes` is opened. Steps are in chronological order.

## Step 1: The brief, and the sources read

The coordinator asked for the vault report that the user's standing instruction requires when a pull request is
opened: one textbook-style deep dive on CTK-015 phases 2, 3 and 4a (branch `ctk-015/p4a-passes`, worktree
`compiler-toolkit-wt/mid-p4a`, against main 6ebc821), with 3 to 5 figures made by a script in this ticket's
`scripts/` (number 20), committed and pushed in the vault, and this diary and the script committed on
`ctk-docs/coordinator`. Every number is to be checked against the records, not taken from the brief.

### Prompt Context
**User prompt (verbatim):** the user's standing instruction, as the coordinator quoted it: on 2026-12-05, "write a
detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing
style (no analogies, see skill). Commit and push the obsidian vault when done (go-go-parc vault)"; on 2026-12-06, "we
should keep doing vault reports as we open PRs (basically, on signfiicant milestones)". The coordinator's brief, in its
parts that set scope: "Write the go-go-parc vault report for the pull request that is being opened now for **CTK-015
phases 2, 3 and 4a** in the compiler-toolkit monorepo." … "Sources (read them; verify every number from the records,
not from this brief)" … "Figures: 3–5, made by a script in the ticket's `scripts/` (the next free number is 20), with
Python run as `python3 -I`." … "Then commit and push the vault, staging only the report and its `_assets/` files." …
"Don't commit to `ctk-015/p4a-passes` or push compiler-toolkit."
**Assistant interpretation:** Read the design, the three implementation diaries and the records under `various/` on
the PR branch; read the code the report quotes; write the report in `Projects/2026/12/07/` with figures in its
`_assets/`; commit and push the vault; commit this diary and the figure script on the docs branch only.
**Inferred user intent:** A durable account, at the milestone, of what phases 2, 3 and 4a built, what they measured,
and what failed on the way, continuing the previous report ("Where the Time Goes").
**Commit (code):** N/A (reading)

### What I did
- Loaded the skills `pr-deep-dive-report`, `textbook-authoring`, `obsidian-vault-writing`, `diary` and `dataviz`.
- Read the previous report (`Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Where the Time Goes - …`) in
  full where it concerns mid (sections 1–2, 9–11) and its headings elsewhere.
- Read, on `ctk-015/p4a-passes` (f82cfaf): `log/03-diary-phase2-structurizer.md` (Steps 1–9),
  `log/04-diary-phase3-c-to-mid.md` (Steps 1–14), `log/06-diary-phase4a-passes.md` (Steps 1–8), the design doc's
  headings, `tasks.md`, `changelog.md`, and the coordinator's diary (CTK-016 `log/02-diary-coordinator.md`, Step 5:
  native only by default and the QuickJS finding).
- Read the records: `various/mid4-timing/mid4-k{1,2,3,4,6}.md`, `mid4-p{1,5}.md`, `mid4-k6.csv`;
  `various/mid3-final-timing/mid3-final-{kernels,programs}.md`; `various/mid4-baselines/mid4-main-programs.md`,
  `gate-3e6de43.md`, `quickjs-gvn-bisect.log`; `various/mid4-csmith/summary-*.json` (ten batches);
  `various/mid4-experiments/sieve-layout.md` and `sieve-ctkc-reordered.s`; `tools/gate/out/pr-body.md` (the PR body
  draft) and `tools/gate/out/pr16-full.log` (the PR head's full gate, running when I read it).
- Read the code the report quotes: `packages/mid/src/opt/{pipeline,gvn,inline,dead,sr,simplify}.ts` (headers and the
  relevant functions), `packages/mid/src/facts.ts`, `apps/wasm/src/backend/wasm/{pipeline,structure}.ts`,
  `apps/c/src/lower.ts` (header, `goto`, `decl`), and `git show 4fc1303` (the GVN fix and its test).
- `gh pr list --repo go-go-golems/compiler-toolkit --head ctk-015/p4a-passes`: no output (no PR yet at 04:57 EST).
- `git diff --shortstat 6ebc821..HEAD`: 252 files, +34,012 / −6,436; without `ttmp/`: 141 files, +9,768 / −6,358.
- Validated the figure palette (the reference palette's slots 1–3, as the previous report's script):
  `node scripts/validate_palette.js "#257de0,#f47230,#00b894" --mode light` → "ALL CHECKS PASS", with "[WARN]
  Contrast vs surface below 3:1 — relief required (visible labels or table view)" for the orange and the green: the
  figures label their values directly and the report carries the tables.
- `docmgr doc add --ticket CTK-015 --doc-type log --title "Diary: vault report for phases 2, 3 and 4a"` in the docs
  worktree created `log/06-diary-vault-report-for-phases-2-3-and-4a.md` (the docs branch does not have the PR branch's
  logs 03, 04 and 06, so docmgr took 06); renamed with `mv` to the brief's `07-diary-vault-report-phases-2-3-4a.md`.

### Why
- The diaries hold the failures and the reasons; the records hold the numbers. The brief's numbers are checked against
  the records before they enter the report.

### What worked
- Every timing record has a `.md` with medians and ratios and a `.csv` (the k-runs), so the figure script reads the
  records directly instead of carrying copied numbers.

### What didn't work
- N/A so far.

### What I learned
- The real-world timing set is 21 workloads: CoreMark, 19 Embench programs and zlib's zbench. Lua, SQLite and QuickJS
  are on the correctness ladder, not in the timed set. "clang" in both timed sets is clang -O2 native
  (`tools/bench/README.md`, "Builds").
- main's kernel figure (1.181) comes from the same run as the branch's (mid4-k6, column `ctkc-main`); main's program
  figure (1.922) comes from a separate run two hours earlier (mid4-main-programs, 05:09 UTC, against p5 at 07:24 UTC).

### What was tricky to build
N/A (reading).

### What warrants a second pair of eyes
- The numbers that disagree between the brief and the records (table below).

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Checks of the brief's headline numbers against the records:

| brief | record | verdict |
|---|---|---|
| kernels 1.613 → 1.181, main 1.181 same run | mid3-final-kernels.md 1.613; mid4-k6.md ctkc 1.181, ctkc-main 1.181 | agrees |
| programs 2.051 → 1.526, main 1.922 | mid3-final-programs.md 2.051; mid4-p5.md 1.526; mid4-main-programs.md 1.922 | agrees; phase 3's diary Step 13 and phase 4a's brief give main as 1.912, a figure no record in `various/` carries |
| wikisort, nsichneu, cubic | p5 / main: 3.98 / 12.01, 1.86 / 4.84, 2.76 / 5.51 | agrees |
| sieve 1.45× from code position alone | sieve-layout.md: "mine" 590 ms, "reord" 412, main 411 (ratios to clang 2.197, 1.536, 1.529) | the record gives 1.43× (590 / 412); 1.45 is the diary's and dead.ts's rounding |
| luaV_execute 81,900 → 28,444 (clang 41,812) | phase 3 diary Steps 7 and 12 | agrees; 28,444 was measured locally after 843edd1, 33,580 on uu at db09b12 |
| sqlite3VdbeExec 200,228 → 76,480 (clang 129,780) | phase 3 diary Steps 7 and 12 | agrees |
| Csmith 0 differences, 343 agreed on the final tree | summary-44000-44199.json 176, summary-44200-44399.json 167 | agrees; all ten phase 4a batches: 1,596 agreed of 1,900 generated, 0 differed |

## Step 2: The figure script, five figures, and the PR's number and gate

Script 20 (`scripts/20-vault-report-mid-figures.py`) makes the report's five figures from the records on the PR branch:
the geometric means through the pull request, the kernels and the programs per workload (phase 3, main, this PR), the
two interpreter loops on RV32, and the sieve layout experiment. Its printed recomputation of every geometric mean from
the CSVs matches the `.md` records. While it ran, the coordinator reported the pull request: #16, head f82cfaf, and
the full gate on its head passed.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, while I worked: "The PR is open:
https://github.com/go-go-golems/compiler-toolkit/pull/16, head f82cfaf. Its full gate (native only) passed on the PR's
head: `gate full: PASS: 35 jobs on uu, bling, 85 records, 433869 passed, 9314 skipped; 5 min 16 s; tree 2799bb298250
(HEAD f82cfaf)`. … Use \"PR #16\" in the report."
**Assistant interpretation:** Figures from the records, by a script run as `python3 -I`; the report names PR #16 and
quotes the gate's verdict line from the log.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (committed in Step 4)

### What I did
- `python3 -I ttmp/…/scripts/20-vault-report-mid-figures.py <mid-p4a>/ttmp/…/various <vault>/Projects/2026/12/07/_assets`
  (from the docs worktree; the records are read from the PR worktree by absolute path). Output:
  `kernels geomean ctkc ['1.613', '1.279', '1.198', '1.185', '1.192', '1.181']`,
  `kernels geomean ctkc-main ['1.174', '1.209', '1.182', '1.188', '1.174', '1.181']`,
  `kernels geomean ours ['1.126', '1.163', '1.139', '1.147', '1.133', '1.131']`,
  `programs geomean ctkc ['2.051', '1.728', '1.526'] main 1.922`,
  `sieve ms {'clang': 268.0, 'main': 411.0, 'mine': 590.0, 'reord': 412.0} mine/reord 1.432 mine/main 1.436`,
  `programs behind main: [('ud', '1.050'), ('matmult-int', '1.012')]`,
  `kernels behind main: [('quicksort', '1.085'), ('fib', '1.055'), ('matmul', '1.004'), ('nbody', '1.002'), ('crc32', '1.000')]`.
- Looked at every PNG and fixed three things (below).
- `tail -3 <mid-p4a>/tools/gate/out/pr16-full.log`: `gate full: PASS: 35 jobs on uu, bling, 85 records, 433869 passed,
  9314 skipped; 5 min 16 s; tree 2799bb298250 (HEAD f82cfaf)`, the coordinator's line exactly.
- `gh pr view 16 --repo go-go-golems/compiler-toolkit --json …`: OPEN, head `ctk-015/p4a-passes` at f82cfaf6, title
  "CTK-015 phases 2+3+4a: C to the shared SSA IR, the structurizer, one optimizer; ctk-c at main's speed on kernels,
  20% faster on programs".

### Why
- Reading the CSVs instead of copying numbers keeps the figures tied to the records. The RV32 sizes exist only in phase
  3's diary (script 15's output was not copied into `various/`), so they are constants with their citation in the
  script.

### What worked
- Every geometric mean recomputed from the per-workload ratios equals the record's.

### What didn't work
- First render: in the kernel panel the label "main's ctk-c, same run" lay across the gray line of clang's Wasm; in
  the dot plots main's orange dot vanished under this PR's blue one wherever they coincide (mandelbrot, crc32, coremark,
  minver, matmult-int); the sieve figure called the slow variant "this branch at 1f2ac98", a commit the experiment's
  record does not name (its header says `commit exp`). Fixed: end-of-line labels for the three kernel series, main as a
  ring around its value, and "this branch before e3ab251".

### What I learned
- Per workload, only two programs (ud 1.050, matmult-int 1.012) and four kernels (quicksort 1.085, fib 1.055, matmul
  1.004, nbody 1.002) are behind main at all, all within the 10 % the brief allowed.

### What was tricky to build
- Coincident points in a three-series dot plot: a ring for one series is the only encoding that shows both values at
  the same place without a fourth hue.

### What warrants a second pair of eyes
- The geometric-means figure puts main's program figure (1.922, a separate run) as a dashed reference line and says
  so; the kernel panel's main is from the same runs.

### What should be done in the future
- Script 15's RV32 measurements could be copied into `various/` so a later figure reads them as records.

### Code review instructions
- `python3 -I scripts/20-vault-report-mid-figures.py VARIOUS OUT`; the printed lines are the check.

### Technical details
- Figures: `ctk-mid-geomeans.png`, `ctk-mid-kernels.png`, `ctk-mid-programs.png`, `ctk-mid-rv32-functions.png`,
  `ctk-mid-sieve-layout.png` in `go-go-parc/Projects/2026/12/07/_assets/`.

## Step 3: The report, its checks, and the vault commit

The report is in the vault at `Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - One IR Under C - Gotos as
Edges, a Wasm Structurizer, One Optimizer, Kernels at Main's 1.181, Programs at 1.526 Against 1.922 and luaV_execute a
Third the Size - A Technical Deep Dive.md` (627 lines, five figures), committed as **1f2ed81** and pushed to
go-go-parc's main. It puts the results first (kernels, programs, RV32 code, coverage and gates, and the limits of the
numbers), then the pipeline and its concepts, phase 2 (ops and facts; the structurizer), phase 3 (the lowering; what
the facts found), phase 4a (the optimizer; the sieve layout), the failures, and the native-only gate.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Write the report, check it against the records, commit only the report and its
`_assets/`, push.
**Inferred user intent:** see Step 1.
**Commit (code):** go-go-parc 1f2ed81 — "Projects: compiler-toolkit report on CTK-015 phases 2, 3 and 4a (PR #16): one
IR under C, kernels at main's 1.181, programs at 1.526 against 1.922"

### What I did
- Wrote the report in the textbook style of the earlier compiler-toolkit reports (frontmatter with `related`,
  summary callout, numbered sections, real code from `ir.ts`, `structure.ts`, `lower.ts`, `pipeline.ts`,
  `simplify.ts`, `dead.ts`, `gvn.ts`, `inline.ts`, the QuickJS bisection log as recorded).
- Reread it against the records and the code and corrected four statements: the RV32 table's "parameters at the
  busiest loop head" mixed two definitions (now "largest", from script 15's heads: main 73 / 102, mid 2 / 9, clang
  4 / 8); "every phase 4a commit from 1f2ac98 on passed the full native gate" was false (e3ab251 failed on a type
  error; now the passing commits are named); "without a single changed expectation" overstated the diary (now: tests
  that read the tree IR were rewritten, no expected program output changed); "After phase 3, … 33,580 bytes" now says
  "At db09b12, before the fix".
- Added inline links to the C part 3 report (setjmp) and the gate report (`tools/gate`) besides the frontmatter.
- Checked every wikilink resolves to a note under `Projects/` and every `_assets/` embed exists (all ok).
- `git add Projects/2026/12/07/` (the report and five PNGs only; `Research/2026/11/26/.mpl/` and `check.png`, untracked
  before I started, left alone), `git commit`, `git push origin HEAD` → `816ca8e..1f2ed81  HEAD -> main`.

### Why
- Results first, as the brief and the user's measure of progress (performance and coverage) ask.

### What worked
- The push; `git status -sb` → `## main...origin/main`.

### What didn't work
- The first `Write` of the report failed: `ENAMETOOLONG: name too long, open '…/PROJECT REPORT - compiler-toolkit - One
  IR Under C - Gotos as Edges, a Structurizer Back to Wasm, One Optimizer, Kernels at Main's 1.181, Programs at 1.526
  Against 1.922 and luaV_execute in a Third of Its Bytes - A Technical Deep Dive.md.tmp.523804.23b17f6f7690'`. The name
  was about 233 bytes and the tool's temporary suffix pushed it past 255. Shortened the title to a 222-byte file name.

### What I learned
- File names in this folder's pattern are near the 255-byte limit; a tool that writes through a temporary file needs
  about 25 bytes more.

### What was tricky to build
- Keeping the report's claims to what the records say where the diaries round or summarize (the sieve factor, main's
  program figure, the RV32 measurement's machine).

### What warrants a second pair of eyes
- The "Inconsistencies in the sources" section of the report: sieve 1.45× (diary, dead.ts, PR body) against 1.43× in
  the record; main's programs 1.912 (diaries) against 1.922 (record); "5,663 lines" deleted (PR body) against 5,268
  deleted outright plus 395 moved.

### What should be done in the future
- N/A

### Code review instructions
- Read the report's sections 1 and 9 first; compare section 1's tables with `various/mid4-timing/mid4-k6.md`,
  `mid4-p5.md`, `various/mid4-baselines/mid4-main-programs.md` and `various/mid3-final-timing/`.

### Technical details
- Vault: `/home/manuel/code/wesen/go-go-golems/go-go-parc`, commit 1f2ed81 on main.

## Step 4: The diary and script committed on the docs branch

This diary and script 20 are committed on `ctk-docs/coordinator` in the docs worktree, which rides along with a later
pull request. Nothing was committed to `ctk-015/p4a-passes`, and compiler-toolkit was not pushed.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("Commit both there, with `Co-Authored-By: Claude Opus 5.5
<noreply@anthropic.com>`. Don't commit to `ctk-015/p4a-passes` or push compiler-toolkit.")
**Assistant interpretation:** One commit on the docs branch with the two files.
**Inferred user intent:** The report's provenance (diary, figure script) kept in the repository.

### Evidence and commits
- The commit that adds this entry, on `ctk-docs/coordinator`: `log/07-diary-vault-report-phases-2-3-4a.md` and
  `scripts/20-vault-report-mid-figures.py`.

### Noteworthy decisions or failures
- The script reads the records from the PR branch's worktree by path, because the docs branch does not carry
  `various/mid3-final-timing/` or `various/mid4-*`; it will run from the docs branch alone once PR #16 merges and the
  docs branch merges main.

### Remaining requirements and next action
- None; report back to the coordinator.

## Step 5: The PR branch moved on (3a300aa); the report gains the review's findings

A last check of the PR worktree (`git status`, `git log -1`) showed it clean but at a new head, 3a300aa ("PR #16
review: GVN keys SIMD loads by shape and signedness; a negative shift count is masked; the compiler reads no
environment"), committed by another agent after the gate run the report quotes. Its third finding made one sentence of
the report stale (ctk-c reading `CTK_OPT_SKIP` and `CTK_OPT_FUNCS` inside the compiler), so the report got a short
section 9.6 on the three findings and the corrected sentence, committed in the vault as **8ffc2f8** and pushed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep the report accurate about the PR as it stands, while saying which head the gate ran
on.
**Inferred user intent:** see Step 1.
**Commit (code):** go-go-parc 8ffc2f8 — "Projects: CTK-015 phases 2-4a report: the PR #16 review's findings (3a300aa)
after the gated head"

### Evidence and commits
- `git show --stat 3a300aa` in the PR worktree: gvn.ts keys a load by every attribute that changes what it reads (a
  signed and an unsigned i16x8 `v128.load_extend` of one address were one value); simplify.ts masks a shift count with
  `k & (bits - 1)` instead of BigInt `%` (negative for a negative k); apps/c's `compileProgram` no longer reads
  `process.env`, the bisection settings are `CompileOptions` (`optimizeSkip`, `optimizeFunctions`) filled by
  `optimizerBisection(env)` in the node entry points; minimums packages/mid 41 → 43, apps/c 173 → 174.
- Vault: `816ca8e..1f2ed81` (Step 3), then `1f2ed81..8ffc2f8`.

### Noteworthy decisions or failures
- The report still quotes the gate on f82cfaf and says 3a300aa postdates it; I did not see a gate run on 3a300aa.

### Remaining requirements and next action
- None; report back to the coordinator.
