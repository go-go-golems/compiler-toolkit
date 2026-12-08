---
Title: 'Diary: vault report'
Ticket: CTK-013
Status: complete
Topics:
    - compiler
    - webassembly
    - simd
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T20:00:02.501117937-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: vault report

The diary of the agent that writes the go-go-parc vault report on compiler-toolkit's SIMD work: CTK-009 (Wasm SIMD
in the front end, x86-64, RV32 and the P4's PIE; NEON on AArch64 came with CTK-012) and CTK-013 (signed ranges, exact
address folding, the loop vectorizer; PR #10 and its review fix). Steps are in chronological order. The agent writes
only the report, its figures and this diary; the coordinator commits.

## Step 1: The brief, and the sources read

I was asked for a textbook-style vault report on the SIMD work, led by performance and coverage. Before writing I read
every source the brief names and checked the numbers I intend to use against the result files where a local command
could do it.

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief) "Write a project report for the user's Obsidian vault
(go-go-parc) about **compiler-toolkit's SIMD work**: - **CTK-009:** the Wasm 128-bit SIMD proposal in the front end,
and on the RV32 (ESP32-P4 PIE), x86-64 and AArch64 paths. - **CTK-013:** signed ranges, exact address folding and a
loop vectorizer. Merged as PR #10, including its review fix: two recurrences on one back-edge value must enter with
the same value."
**Assistant interpretation:** One report in `Projects/2026/12/06/` of the vault, in the style of the earlier
compiler-toolkit reports, with figures in `_assets/`, every number from a diary, a results file or a command.
**Inferred user intent:** A durable account of what SIMD and the vectorizer bought (speed per machine, programs and
suites that now pass), and what failed and why.
**Commit (code):** N/A (the coordinator commits)

### What I did
- Skills loaded: textbook-authoring, pr-deep-dive-report, obsidian-vault-writing, dataviz.
- CTK-009 (`ttmp/2026/12/06/CTK-009--…`): index, tasks, changelog, README; the five diaries `log/01-diary.md`
  (coordinator, Steps 1–6), `02-diary-front-end.md` (S1), `03-diary-rv32.md` (S3), `04-diary-x86-64.md` (S2),
  `05-diary-pie.md` (S4); `reference/01-simd-in-the-ir.md`, `reference/02-pie-on-the-esp32-p4-semantics-and-costs-measured.md`.
- CTK-013: index, tasks, changelog, README; `log/01-diary.md` (coordinator, Steps 1–3), `log/02-diary-ranges-and-vectorizer.md`
  (Steps 1–13); `reference/01-signed-ranges-and-loop-vectorization-in-apps-wasm.md`; `various/timing/uu-median*.md`.
- CTK-012 (for the AArch64 NEON path, which the brief counts as part of the SIMD work): tasks, `log/01-diary.md`,
  `log/02-diary-aarch64-backend.md` Steps 4–7, `reference/01-the-aarch64-backend.md` ("SIMD mapping", "Measurements").
- GitHub: `gh pr view 9/10 --comments` failed (below); read through `--json` and `gh api …/pulls/N/comments` instead.
  PR #9 (CTK-009, merged 2026-12-06T22:11:53Z, merge 78550ea) and its review comment 4818130223 (PIE store across a
  cache line, fixed in 4891004); PR #10 (CTK-013, merged 2026-12-06T23:05:12Z, merge 5e861f4) and review comment
  4819226368 (the recurrence bug).
- Earlier reports read for style and links: "Wasm Phase 6" (whole), "A C Compiler on the Toolkit, Part 2" (frontmatter,
  §§1–5 opening, closing sections).

### Why
- The diaries are the narrative; the result files are where the numbers can be checked.

### What worked
- Recomputed CTK-009's x86-64 table from the committed runs:
  `node ttmp/2026/12/06/CTK-009--*/scripts/51-combine-simd.ts apps/wasm/bench/results/2026-12-06-simd{,-2,-3}.json`
  printed the diary's geomeans (ours 1.149, ours+simd 1.077, ours-checked+simd 1.139, native-novec 1.136, ctkc 1.283;
  ours+simd / ours 0.937).
- Recomputed CTK-012's AArch64 table: `node ttmp/2026/12/06/CTK-012--*/scripts/06-combine-runs.ts …/s6-run1.json …/s6-run2.json`
  printed the diary's Step 6 table (ours 1.15, ours+simd 1.15, matmul 2.18 → 1.09, chacha20 1.04 → 3.03).

### What didn't work
- `gh pr view 10 --repo go-go-golems/compiler-toolkit --comments` (and the same for 9) failed with
  `GraphQL: Projects (classic) is being deprecated in favor of the new Projects experience, … (repository.pullRequest.projectCards)`.
  `gh pr view N --json title,body,comments,reviews,…` and `gh api repos/go-go-golems/compiler-toolkit/pulls/N/comments` work.

### What I learned
- On main (618c13f) the vectorizer, the range analysis and `simd.ts` live in `packages/mid/src/` (CTK-015 moved them);
  the backends' SIMD tables are still in `apps/wasm/src/backend/{x64,a64}/simd.ts` and `apps/wasm/src/rv32/v128.ts`.
- `compile.ts` on main runs `vectorizeLoops` for both native targets, x86-64 and AArch64; CTK-013's timing is
  x86-64 only.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- PR #10's body says "base → V1 → V2: 1.218 → 1.218 → 1.150"; the uu table it was written from gives base 1.221,
  V1 1.218, V2 1.150. The report uses the table.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- Main at 618c13f; the docs worktree `compiler-toolkit-wt/docs` (branch ctk-docs/coordinator) is at the same commit.

## Step 2: Four figures, the report, and a check of every number against its source

I drew four figures from the recomputed tables, wrote the report (15,863 words with `wc -w`, 21 sections, 4 figures,
2 Mermaid diagrams), and then checked every number and excerpt in it that my notes had not already traced to a file.
That pass found eleven statements the sources do not support; each is corrected or removed below. Nothing is
committed: the coordinator commits the vault and this diary.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Write the report, lead with performance and coverage, and keep every number traceable.
**Inferred user intent:** A report that can be trusted line by line.
**Commit (code):** N/A (the coordinator commits)

### What I did
- Figures: a matplotlib script in the scratchpad (`/tmp/claude-1000/s/143966256292/scratchpad/ctk-simd-figs/figs.py`,
  run as `python3 figs.py <vault>/Projects/2026/12/06/_assets`), using the dataviz skill's reference palette.
  `validate_palette.js` passed, with a contrast WARN on orange and aqua; the figures carry value labels and the report
  has the same numbers in tables. Output: `_assets/ctk-simd-geomeans.png` (three panels, one per machine),
  `ctk-simd-per-benchmark.png` (scalar → `-msimd128` per benchmark, x86-64 and AArch64), `ctk-simd-vectorizer-uu.png`
  (V2/V1 per benchmark, clang's scalar modules and ctk-c's), `ctk-simd-pie-estimate.png` (P4 split / A / U).
- Report: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm SIMD and a Loop Vectorizer - 236
  Instructions on Three Backends, 52,811 Spec Assertions, PIE Measured and Declined, and 1.150 Times Native - A
  Technical Deep Dive.md`.
- Verification pass: grepped every number and quoted phrase across the three tickets' diaries, references, tasks and
  scripts; compared the ten TypeScript excerpts line by line with `git show origin/main:<file>` (all lines found); compared
  the jacobi2d IR and assembler listings with CTK-013's reference §6.5 (identical) and the matmul listing with the S2
  diary's Step 5; read the AArch64 `i64x2.mul` and `i8x16.bitmask` rules and the x86-64 `shufflePlan` on main; checked
  the Phase 3 report's quoted sentence and section numbers in the vault.
- Recomputed CTK-013's uu tables:
  `node ttmp/2026/12/06/CTK-013--*/scripts/10-compare.ts --exclude binary_trees apps/wasm/bench/results/2026-12-06-ctk013-uu-{1,2,3}.json`
  (exit 0). Geometric means and per-benchmark rows equal the committed `uu-median-without-binary_trees.md` and every
  uu number in the report (base 1.221, V1 1.218, V2 1.150, native-novec 1.169, ctk-c 1.317 → 1.198; V2/V1 0.943,
  matmul 0.706, jacobi2d 0.751; jacobi2d checked+SIMD 1.77 → 1.31).
- Linked the AArch64 report another agent wrote into the vault during this session ("Wasm on AArch64 - A Third Backend
  on an NVIDIA GB10 …"), from §5 and the frontmatter; checked that all seven wikilinks resolve to one file each.

### Why
- The brief requires every number to come from a diary, a results file or a command. A first draft written from notes
  can drift from the sources, and the cheapest way to find drift is to search for each claim.

### What worked
- Most numbers traced on the first search: the S2 test-command counts (24121, 5905, 8641, 385, 3277), the RV32 sweep
  (about 28000 calls), the 135 probed variants (CTK-009 `tasks.md`), the S1 survey (24273 / 54 / 472), the JCC
  details (0x1678, 0x167e–0x167f, 97 bytes, 4 of 12), the hoist scope ("in the 13 SIMD modules that is jacobi2d's
  `%81` only", diary line 254), and the estimate's scaling ("scaled from the op mix's n to S3's", `44-pie-estimate.ts`).

### What didn't work
- Writing the report under the first title failed:
  `ENAMETOOLONG: name too long, open '…/PROJECT REPORT - compiler-toolkit - Wasm SIMD and a Loop Vectorizer - 236 Instructions on Three Backends, 52,811 Spec Assertions Passing, the P4's PIE Measured and Declined, and Scalar Wasm Vectorized to 1.150 Times Native - A Technical Deep Dive.md.tmp.16303.042cc09d0cc0'`.
  The Write tool's temporary suffix pushes such a name past 255 bytes. I shortened the title to a 206-byte filename; the
  Phase 4 report's name is 229 bytes, for comparison. No partial file was left (`ls … | grep -c SIMD` printed 0).
- My first verification grep printed MISS for every pattern: I had put the ticket globs in a variable, and zsh does
  not split or glob an unquoted variable. Rerun under `bash -c`, it found them.
- Figures 1 and 2 at first had the title over the legend. I moved the legend under the title (`bbox_to_anchor`
  (0.0, 0.982) and (0.0, 0.955)) and set `tight_layout(rect=…)` to 0.955 and 0.90. I re-rendered both and looked at
  them again.
- Statements the sources did not support, all corrected in the report:
  1. "Five agents and a coordinator" for CTK-009: there are four agent diaries (02–05). Now "Four".
  2. "24,678 [unsupported] on the native and RV32 engines": the RV32 emulator showed 1105 unsupported and 23573
     skipped. Now "on the native engines and the RV32 legalization".
  3. SWAR "the masks being constants loaded once per lowering": not in any source. Removed.
  4. PIE semantics "SAR from 0 to 63": the S4 diary says `vsl/vsr` were tested 0–35, and SAR 36–63 is open. The
     reference document says "SAR 0-63". The report now uses the diary's statement and lists the discrepancy.
  5. PR #9's review test "stores at DATA + 0x3c and loads from DATA + 0x40": I could not find these addresses. Replaced
     by the description in commit 4891004's message: the straddling store costs two line misses, and the load after it
     hits and waits.
  6. Census "reductions and searches, all run once": the reference names the loops (matmul loop16, quicksort loop7,
     jacobi2d loop18, "the checksums") but does not say they run once. Now names the loops.
  7. "The ctkc column is … before PR #7's review fixes": not supported. Removed.
  8. "The other rules of the header were each written with a test before the code": not supported. Replaced with
     what the test file shows: `recur` has one carried parameter, and `recur2` came from the review.
  9. "`versionLoops` falls back to the signed range …; a part that could make the sum fall below the base": the diary
     says `decompose` falls back, and that a part is not hoisted if it "can make the sum negative". Now worded that way.
  10. The AArch64 `i8x16.bitmask` was "5" instructions: the rule on main is `sshr`, a constant, `and`, `ext`, `zip1`,
      `addv`, `umov`. Now "6 and a constant". The `i64x2.mul` count of 7 was right; the list now names all 7.
  11. "clang's native loop does 4 points in about 24 instructions": the coordinator's diary says 24. Dropped "about".
  I also made two statements more precise: S3's spec-suite misses now name the five mutations, as the RV32 diary does,
  and the RV32 byte-identity check now refers to "the benchmarks' scalar images against the tree before S3".

### What I learned
- A report drafted from notes picked up eleven small unsupported statements in about 16,000 words. All of them sat in
  explanatory sentences. None was a number in a table: the tables had been copied from recomputed output.

### What was tricky to build
- The figures put measurements from different machines side by side. Each panel says which machine it shows, and the
  caption says the panels are not comparable, so that no one reads 1.077 (i7) against 1.150 (uu).

### What warrants a second pair of eyes
- Numbers I did not recompute and took from the documents: the PIE decision table, the op costs and the board's
  timings (CTK-009 reference 02 and the S4 diary; the board session was not rerun, as the brief forbids); the P4 model
  cycles for S3 and for CTK-013 V1 (diaries); instruction counts of loops and files (CTK-013 diary and reference,
  produced by `06-loop-sizes.ts` and the fingerprint script, not rerun); pve's two runs (`various/timing/pve-record`).
- The report's title uses uu's 1.150 (V2 on clang's scalar modules). The PR #10 body says 1.218 for the base; the
  table says 1.221. Both are listed under "Inconsistencies in the sources".

### What should be done in the future
- N/A

### Code review instructions
- Read the report's §1 tables against `apps/wasm/bench/results/2026-12-06-simd{,-2,-3}.json` (CTK-009 script
  `51-combine-simd.ts`), CTK-012's `s6-run{1,2}.json` (`06-combine-runs.ts`) and the uu command above.

### Technical details
- Files written: the report, `_assets/ctk-simd-{geomeans,per-benchmark,vectorizer-uu,pie-estimate}.png`, this diary.
  `git -C go-go-parc status --short` shows them untracked beside other agents' new reports; nothing staged or committed.
