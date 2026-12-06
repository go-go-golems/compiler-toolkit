---
Title: 'Diary: phase 6 report'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The vault report on phase 6 of CTK-006 (CTK-007's R5: fewer RV32 instructions on the ESP32-P4, 1.07 to 0.993 times native): sources read, listings from the R4 and R5 images, the note committed to the go-go-parc vault"
LastUpdated: 2026-12-06T06:40:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 6 report

The diary of the agent that wrote the Obsidian vault report on phase 6 of CTK-006: CTK-007's sub-phase R5, which
reduced the instruction count of the RV32 backend's code on the ESP32-P4. It reads the worktrees
`compiler-toolkit-wt/rv32-r5` (branch `ctk-007/rv32-r5`, head `d987a95`) and `compiler-toolkit-wt/rv32-r4` without
changing them, and keeps this diary in the worktree `compiler-toolkit-wt/wasm` (branch `ctk-006/wasm`). It changes no
compiler code. Steps are in chronological order.

## Step 1: The brief and the sources

I read the brief, the two writing skills, the phase 5 report in full, and R5's sources: its diary, the task list, the
results file, the coordinator's verification, and the diffs of R5's ten code commits. Nothing was changed in this step
except this diary, created with `docmgr doc add --ticket CTK-006 --doc-type log --title "Diary: phase 6 report"`.

### Prompt Context
**User prompt (verbatim), as relayed by the coordinator:** "After each phase, write a detailed project report for the
obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
Commit and push the bsidian vault when done (go-go-parc vault)."
The user's goal for the project, verbatim: "I want to build a competitive with wazero WASM to riscv32 compiler, using
our toolkit. How?"
**Assistant interpretation:** Write the phase 6 report (CTK-007 R5, 1.07 to 0.993 times native on the board) as a
continuation of the phase 5 report: each R5 change from the problem in R4's code to a before/after listing and its
effect on the model and the board; what was tried and rejected, with measurements; the method; the results with the
coordinator's reproduction and what parity with gcc -O2 does and does not mean; what remains; the arc of phases 4-6.
Commit only the note to the vault and push; commit this diary and any script without pushing. Run no builds,
benchmarks or spec suites, and never touch the serial port.
**Inferred user intent:** A durable, readable account of how the RV32 backend reached parity with gcc -O2 on the
board, and of what that parity does and does not establish.
**Commit (code):** N/A (no compiler code changed)

### What I did
- Read `~/.claude/skills/obsidian-vault-writing/SKILL.md` and `~/.claude/skills/textbook-authoring/SKILL.md`.
- Read the phase 5 report in full (go-go-parc `Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm Phase 5 - …`).
- Read, in `rv32-r5` (read only): `log/08-diary-rv32-instruction-count.md` (Steps 1-17), `tasks.md`,
  `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r5.md`, and the sources `wrapsplit.ts`, `nataddr.ts`,
  `natbase.ts`, `nativ.ts`, `sink.ts`, with `git diff 076053c d987a95` of `emit.ts`, `compile.ts`, `ir.ts`,
  `module.ts`, `sched.ts`.
- Read the coordinator's CTK-007 diary in this worktree, Steps 5 (with its correction) and 6.

### Why
- The report continues the phase 5 report; its sections are referred to rather than repeated.

### What worked
- N/A (reading).

### What didn't work
- N/A

### What I learned
- The results file's closing paragraph lists six of R5's changes; it leaves out native addresses across blocks
  (2667c75), copies of induction values on exit edges (cbfd166) and native induction values (3e6783a), which the
  measured compiler (3e6783a) contains.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- N/A

## Step 2: Listings from the R4 and R5 images; the model's steps; the board's instructions

I disassembled the 13 images of R4 and of R5, ran CTK-007's script 84 for R5's three board sessions, and wrote two
scripts that read only JSON: script 20 divides each of R5's saved model runs by the one before it, and script 21
compares the board's retired instructions and IPC of native, R4 and R5. One command failed because zsh does not split
a parameter into words.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Gather real RV32 code and numbers for every before/after claim in the report.
**Inferred user intent:** As Step 1.
**Commit (code):** N/A

### What I did
- `cat ~/.cache/ctk-timing.active`: absent ("No such file or directory"); `uptime` load average 1.52.
- `nice -n 19 python3 -I scripts/12-rv32-image-disasm.py IMG riscv32-esp-elf-objdump OUTDIR` (esp-14.2.0_20241119)
  for `rv32-r4/apps/wasm/p4/build/ours/*.img` (built 03:17 by the coordinator's R4 verification at 076053c) and
  `rv32-r5/apps/wasm/p4/build/ours/*.img` (built 05:37 by the coordinator's R5 verification at d987a95, compiler code
  as at 3e6783a); all 26 CRCs "ok". A second objdump pass without `-M no-aliases` on the `.code.bin` files gave the
  expanded forms of compressed instructions. Output in the session's scratchpad, not committed.
- `python3 -I scripts/84-board-vs-model.py` (CTK-007, reads JSON) for sessions s1/s2/s3 against model runs
  `04-inline3`, `07-sink-copies`, `09-nativ`, with R4's session 3 and `r5-model/00-r4.json` as the base.
- `scripts/20-r5-model-steps.py` (new): per-step geomeans, changed benchmarks, and code bytes per step.
- `scripts/21-r5-instret-ipc.py` (new): instructions / native and IPC for native, R4 (s3) and R5 (s3).

### Why
- Listings from the images the board ran (rebuilt by the coordinator from the same commits; its board runs
  reproduced the tables) make every before/after claim checkable.

### What worked
- Model against board, R5 / R4 geomean: s1 0.957 / 0.955, s2 0.934 / 0.932, s3 0.929 / 0.927.
- Board instructions / native (geomean): R4 1.108, R5 1.007; R5 / R4 0.909, which equals the model's 0.910.
- Code bytes, R4 -> R5: binary_trees 2,228 -> 4,640, fib 192 -> 272, nbody 6,628 -> 7,596; matmul, jacobi2d,
  sha256, crc32, chacha20, quicksort shrank; total 54,408 -> 53,960 (0.99).
- Listings: bottom_up(0) R4 27 instructions, R5 11 (13 after wrapsplit alone, per diary 08); check(leaf) 20 -> 6;
  fannkuch's flip iteration 16 -> 12 (9 + 3 in the back edge's block); crc32's check-free copy 23 -> 19 per two
  bytes; quicksort's insertion-sort iteration 11 -> 9, swap 4 -> 3, scans 6 -> 6; sieve's memset 26 -> 13 per 8 bytes.

### What didn't work
- `run() …; for s in "s1-ce56f02 04-inline3" …; do set -- $s; …` passed the pair as one word:
  `FileNotFoundError: [Errno 2] No such file or directory: 'various/r5-board/s1-ce56f02 04-inline3-ours-runs.json'`
  (zsh does not split unquoted parameters). Rerun with a shell function taking two arguments.
- An inline `python3 -I -c` with a long path inside the string failed with `SyntaxError: '(' was never closed`;
  replaced by script 21.

### What I learned
- Diary 08 Step 6's "binary_trees 3100 -> 4640 bytes, fib 228 -> 264" compares two levels of inlining
  (`04b-inline2-part.json`: 3100, 228) with three; against R4's one level the sizes are 2,228 and 192.
- R5's model runs carry no record of `--rom-f64`; `00-r4.json` reproduces R4's `11-x0.json`, which was made with
  libgcc's helpers, so R5's runs used libgcc's helpers too (inference).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `python3 -I scripts/20-r5-model-steps.py …/compiler-toolkit-wt/rv32-r5 --sizes`;
  `python3 -I scripts/21-r5-instret-ipc.py …/compiler-toolkit-wt/rv32-r5`.

### Technical details
- Geomean of R5 / native without fib: 1.014; without fib and binary_trees: 0.985 (from the R5 results JSON).

## Step 3: The note written, checked against its sources, committed and pushed to the vault

I wrote the report into the go-go-parc vault (17,671 words with code, 1,215 lines), then checked every claim I had
written from memory against the R5 diary, the phase 3, 4 and 5 reports, the model JSON and the images, and corrected
the seven places listed under What didn't work. The vault commit `1ef53fb` contains only the note and was pushed on the first try.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Write the note, commit only it to the vault, push.
**Inferred user intent:** As Step 1.
**Commit (code):** N/A (vault commit `1ef53fb`, "Project report: compiler-toolkit Wasm phase 6 (CTK-007 R5, 0.993
times native on the ESP32-P4)")

### What I did
- Wrote `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm Phase 6 - Fewer RV32 Instructions -
  Frameless Base Cases, Native Addresses, Implied Checks, Deeper Inlining and 0.993 Times Native - A Technical Deep
  Dive.md` (file name 198 bytes). Sections: 1 where phase 6 sits; 2 terms; 3 method; 4 wrapsplit; 5 native
  addresses; 6 implied checks; 7 three levels of inlining; 8 sinking; 9 native induction values; 10 rejected; 11 model
  against board; 12 results; 13 what remains; 14 phases 4 to 6; inconsistencies; open questions; next steps; key
  points; project files.
- Checks against the sources (read-only greps and two JSON reads with `python3 -I`): quotes in diary 08 (lines 375,
  557, 680, 752, 726, 888-889, 896), the test count (168 before R5, 169 after Step 3, 177 at the end: nine tests), the
  line counts of the five new passes (`wc -l`), `MAX_CALLER = 4000`, the phase 4/5 section numbers, phase 3 §13's
  "about ±15 % per row", the model's binary_trees classes (`03-sharecheck`, `04-inline3`, `09-nativ`), quicksort's
  model change at Step 3 (cycles 1.0001, +7,347 instructions; image 2,732 -> 2,716 bytes), and `cmp` of R4's and R5's
  xorshift64 code (identical).
- `git pull --rebase` ("Already up to date"), `git add` of the note only (the untracked `Research/2026/11/26/` files
  left alone), commit, `git push`: `f1ab369..1ef53fb  main -> main`.

### Why
- Several numbers and section references had been written from the summary of earlier reading; each needed its source.

### What worked
- The push succeeded on the first try.

### What didn't work
- Corrections made before committing (my errors, not the sources'): "R0's reference notes" the hardware-loop erratum
  (it is in ESP-IDF's `soc_caps.h`, read by R5); "code size is not a constraint" for Zcmp (not in the sources; replaced
  by the diary's "4 bytes against 40 and 20"); f64 accesses cited to phase 4 §4.4 only (§4.1 defines `pair.load`); the
  x86-64 noise uncited (phase 3, §13); the diary's span "03:21 to 05:10" (its timestamps run 03:22:59 to 05:09:44);
  mandelbrot's "two splits" (one split, then sinking: 768 -> 748 -> 740 bytes); the "model's instruction counts are
  exact" (phase 4 §10.6: 0.998 of the board's, the board retiring about 0.2 % more).

### What I learned
- Up to board session 1, quicksort's code changed only by wrapsplit's split in `bench_run`'s entry (a frameless `n = 0`
  path, 16 bytes smaller), which the model rates 1.0001, yet the board measured 0.970; the report labels code placement
  as an unexamined inference.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The report's reading of the model's counters `d.psram` and `s.psram` as PSRAM loads and stores is from their names.

### What should be done in the future
- N/A

### Code review instructions
- Read the note's sections 6.2-6.3 (exactness of implied checks) and 9.3 (native induction values) against
  `rv32-r5/apps/wasm/src/backend/rv32/emit.ts` and `nativ.ts`.

### Technical details
- Inconsistencies reported in the note: the results file's closing paragraph omits 2667c75, cbfd166 and 3e6783a;
  diary 08 Step 6's sizes compare two and three levels of inlining; diary 08 Step 1's R4 instruction ratios are R4's
  session 2; the coordinator places R5's ranking in Step 17 (it is Step 16).
