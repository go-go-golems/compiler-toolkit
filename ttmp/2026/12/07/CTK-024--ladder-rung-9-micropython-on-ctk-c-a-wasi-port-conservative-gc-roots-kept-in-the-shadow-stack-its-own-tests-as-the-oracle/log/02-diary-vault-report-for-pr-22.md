---
Title: 'Diary: vault report for PR 22'
Ticket: CTK-024
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T12:50:45.020989699-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report for PR 22

This diary records the writing of the go-go-parc vault report for compiler-toolkit PR #22
(`ctk-023-024/ladder`): real-world ladder rungs 7 (chibicc), 9 (MicroPython, with `-fgc-roots`) and 10
(zstd, xz/liblzma). Entries are in chronological order.

## Step 1: Docs branch brought up to date with main and the PR branch

Before reading the records I merged `origin/main` and `ctk-023-024/ladder` into the docs worktree branch
`ctk-docs/coordinator`, so the report, its figure script and this diary sit next to the CTK-023 and CTK-024
tickets they cite. `origin/main` was already contained; the ladder merge conflicted in one import line.

### Prompt Context
**User prompt (verbatim):** On 2026-12-05: "write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the obsidian
vault when done (go-go-parc vault)". On 2026-12-06: "we should keep doing vault reports as we open PRs (basically,
on signfiicant milestones)".
**Assistant interpretation:** Write the vault report for PR #22 (CTK-023 and CTK-024), with 3-5 figures made by a
ticket script, commit and push the vault; keep this diary and commit it on the docs branch.
**Inferred user intent:** A durable, textbook-style record of each significant milestone, numbers checked against
the records.
**Commit (code):** 5d13af7 — "Merge branch 'ctk-023-024/ladder' into ctk-docs/coordinator"

### What I did
- `git fetch origin`; `git pull --no-edit origin ctk-docs/coordinator` (the branch has no remote:
  `fatal: couldn't find remote ref ctk-docs/coordinator`); `git merge --no-edit origin/main` ("Already up to date.");
  `git merge --no-edit ctk-023-024/ladder`.
- Resolved the conflict in `apps/c/src/index.ts` by keeping both sides: the docs branch's (CTK-027) type imports
  `Fn, ModuleOf` and `MidIR`, plus the ladder branch's `keepGcRoots` in the `@go-go-golems/ctk-mid` import.
- `docmgr doc add --ticket CTK-024 --doc-type log --title "Diary: vault report for PR 22"`.

### Why
- The instructions ask for the merge first, so the docs branch carries the tickets being reported on.

### What worked
- The rest of the merge (including `tools/gate/suites.ts`) merged automatically.

### What didn't work
- `git merge --no-edit ctk-023-024/ladder` -> `Automatic merge failed; fix conflicts and then commit the result.`
  (`apps/c/src/index.ts`, import block only).

### What I learned
- The docs branch carries CTK-027 code (`seen(...)` pass instrumentation in `compileProgram`), so code merges into
  it are not purely ticket merges.

### What was tricky to build
- N/A beyond the import resolution.

### What warrants a second pair of eyes
- The resolved `apps/c/src/index.ts` was not typechecked: the docs worktree has no `node_modules`. The resolution
  only unions two import lists; the body (`seen('dead', ...)` and the `opts.gcRoots` block) merged cleanly.

### What should be done in the future
- N/A

### Code review instructions
- `git show 5d13af7 -- apps/c/src/index.ts`

### Technical details
- Another agent's uncommitted files (PR #21 vault report, CTK-026) are present untracked in this worktree; I leave
  them alone and stage only my own paths.

## Step 2: The records read, the PR body's numbers checked, five figures made

I read both diaries in full (CTK-023 Steps 1-11, CTK-024 Steps 1-9), both design docs, CTK-024's `various/`
(`01-oracle-run-tests.md`, `02-timing.md`, the bench CSV and `ctk024-gcroots-cost-2.txt`), CTK-023's timing record and
native-oracle TSVs, the two gate logs, `apps/c/docs/{testing,internals}.md`, and the code the report quotes
(`packages/mid/src/opt/gcroots.ts`, commit 5f9895c's `relieve` change, `apps/c/test/gcroots.test.ts` with `list.c` and
`inlined-frame.c`, `apps/c/test/resumable/resumable.c` and its generator, `ilp32.patch`, `gccollect.c`, the harness
diff). Then I checked every number of the PR body against those records and wrote the figure script.

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Verify the numbers from the records, not the PR body; make 3-5 figures by a ticket script.
**Inferred user intent:** A report whose numbers can be traced to the evidence.
**Commit (code):** N/A (docs only; see Evidence below)

### What I did
- Counted the MicroPython manifest's runs with `python3 -I`: `micropython 198`, `micropython-gcstress 191`,
  `micropython-nothrow 2` = 391, so native 387 = 391 minus the 4 wasi-libc working-directory failures (2 per tested
  program), and the stress program's "189/191" in the PR body = 191 - 2.
- Checked the timing ratios against the CSVs (`ratio_to_clang`: chibicc 0.9162, xz 2.2818, zstd 6.661, micropython
  1.9835, nothrow 1.4186) and the gc-roots cost against the 7 alternating rounds (sorted medians 1102 and 967; 1102/967
  = 1.1396).
- Wrote `scripts/30-vault-report-pr22-figures.py OUTDIR` (CTK-024): it reads the two bench CSVs, the run-tests.py
  classification and the cost log, and draws `ctk-pr22-{timing,micropython-tests,gcroots-frame,gcroots-cost,zstd-callgrind}.png`.
  The callgrind counts are quoted from CTK-023's diary Step 7, the only place they exist.
- Palette: `node scripts/validate_palette.js "#257de0,#f47230,#00b894,#f2a600" --mode light` (dataviz skill):
  `ALL CHECKS PASS`, contrast WARN for slots 2-4, so every bar carries a direct value label.

### Why
- The instruction is to take numbers from the records; the figures read the records themselves where they are data.

### What worked
- Every coverage and timing number of the PR body matches the records, with the exceptions below.

### What didn't work
- First run of the script: `ValueError: not enough values to unpack (expected 5, got 4)` (my regex over the oracle
  table captured four columns); fixed. Two rendering rounds fixed a legend over a footnote, class colours that reused the
  pass/fail hues, and a slot-area drawing whose order contradicted "i64s first".

### What I learned
- The PR body's gate sentence says "all suites passed except one verdict", while the log's summary is `2 failing
  verdicts`: one suite (`test/apps/c`), failing in both checks modes (`checks-off` and `checks-on`, each `211 passed,
  expected at least 212, 1 skipped`).
- Which clang build the zstd callgrind comparison used is not stated in CTK-023's diary ("606,593,439 in clang's");
  the figure labels it "clang".
- `apps/c/docs/testing.md` says the harness runs "the 197" tests and "190" under the stress; with the hello run each,
  that is the manifest's 198 and 191. CTK-024's diary Step 4 (192 tests, 377/381) predates the port features of Step 5.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The slot-area figure is a schematic of the design doc §3.3-3.4, not a dump of a real frame.

### What should be done in the future
- N/A

### Code review instructions
- `python3 -I scripts/30-vault-report-pr22-figures.py /tmp/out` from CTK-024's directory.

### Technical details
- Output: `go-go-parc/Projects/2026/12/07/_assets/ctk-pr22-*.png`.

## Step 3: The report written, committed and pushed to the vault

The report is `go-go-parc/Projects/2026/12/07/PROJECT REPORT - compiler-toolkit - Three Rungs of the Ladder -
chibicc, MicroPython, zstd and xz Against Their Oracles, GC Roots for Stack-Scanning Collectors and zstd at 6.66 Times
clang - A Technical Deep Dive.md` (219 bytes of file name, about 10,600 words, 5 figures). Vault commit 0308a6b,
pushed (`main...origin/main` in sync afterwards).

### Prompt Context
**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Write, commit and push the report; stage only it and its `_assets/`.
**Inferred user intent:** As Step 1.

### Evidence and commits
- Vault: 0308a6b — "PROJECT REPORT: compiler-toolkit PR #22 - ladder rungs 7, 9 and 10 (CTK-023, CTK-024) …";
  staged: the report and `_assets/ctk-pr22-{timing,micropython-tests,gcroots-frame,gcroots-cost,zstd-callgrind}.png`
  only (the vault's untracked `Research/2026/11/26/.mpl/` and `check.png` left alone).
- Every wikilink resolves to an existing note (checked with `find Projects -name "<title>.md"`); every `_assets/`
  path exists.

### Noteworthy decisions or failures
- Structure: results, concepts in dependency order, oracles and failure classes, the three rungs, the GC-roots pass
  (problem, why a compiler flag, options, the pass with code, the correctness argument, the scan's contract, the two
  bugs, the stress tests, the cost), zstd's inlining gap, the allocator bug, the harness, gates and Csmith, a failure
  table, then open questions, next steps, key points and the inconsistencies of Step 2.
- On a second reading I corrected three claims of my draft: the 872-line count excludes the harness's TypeScript
  (it is in `apps/c/realworld/`'s 13,882); clang→wasm32→ours measures the Wasm model *and* the backend, with clang's
  inlining still done; and the phase 4b report covers `noinline` reaching the inliner, not its cost model.
- Binaryen's SpillPointers and Emscripten's `emscripten_scan_registers` are cited as precedent from CTK-024's design
  doc and diary; CRuby and Guile as other stack-scanning collectors are general knowledge, not from the records.

### Remaining requirements and next action
- None for this report.
