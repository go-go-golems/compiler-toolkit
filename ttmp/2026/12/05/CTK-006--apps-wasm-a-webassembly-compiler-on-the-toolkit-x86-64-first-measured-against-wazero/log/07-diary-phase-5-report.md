---
Title: 'Diary: phase 5 report'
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
Summary: "The vault report on phase 5 of CTK-006 (CTK-007's R4: faster RV32 code on the ESP32-P4, 1.25 to 1.07 times native): sources read, listings from the R3 and R4 images, gcc's fib object read against a claim in the coordinator's diary, the note committed to the go-go-parc vault"
LastUpdated: 2026-12-06T03:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 5 report

The diary of the agent that wrote the Obsidian vault report on phase 5 of CTK-006: CTK-007's sub-phase R4, which made
the RV32 backend's code faster on the ESP32-P4. It read the worktree `compiler-toolkit-wt/rv32-r4` (branch
`ctk-007/rv32-r4`, head `076053c`) and `compiler-toolkit-wt/rv32-board` (R3's images and gcc's objects) without
changing them, and keeps this diary in the worktree `compiler-toolkit-wt/wasm` (branch `ctk-006/wasm`). It changed no
compiler code. Steps are in chronological order.

## Step 1: Sources read; listings from the R3 and R4 images; gcc's fib object against the coordinator's diary

I read the sources the brief names, disassembled the 13 code images of R3 and of R4 with script 12, and read gcc's
native objects where the report makes a claim about them. One claim in the brief, taken from the coordinator's CTK-007
diary (Step 5), is contradicted by the object the board ran: gcc -O2 did inline fib's recursion into itself. The report
says what the object shows and lists the discrepancy.

### Prompt Context
**User prompt (verbatim), as relayed by the coordinator:** "After each phase, write a detailed project report for the
obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
Commit and push the bsidian vault when done (go-go-parc vault)."
The user's goal for the project, verbatim: "I want to build a competitive with wazero WASM to riscv32 compiler, using
our toolkit. How?"
**Assistant interpretation:** Write the phase 5 report (CTK-007 R4, 1.25 to 1.07 times native on the board) as a
continuation of the phase 4 report: each R4 change from the problem in R3's code to a before/after listing and its
effect on the model and the board; the recalibrated cycle model; the method; the results with the coordinator's
reproduction; what remains. Commit only the note to the vault and push; commit this diary and any script without
pushing. Run no builds, benchmarks or spec suites, and never touch the serial port.
**Inferred user intent:** A durable, readable account of how the RV32 backend went from 1.25 to 1.07 times native, and
of what limits it now.
**Commit (code):** N/A (no compiler code changed)

### What I did
- Read the skills obsidian-vault-writing and textbook-authoring; the phase 4 report (in full) and the phase 3 report
  (structure; sections 4, 5, 6, 11, 15).
- Read R4's diary `CTK-007/log/07-diary-rv32-quality.md` (Steps 1-12), `tasks.md`, the coordinator's CTK-007 diary
  Step 5 (in this worktree), the results `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours{,-r4}.md`, and the diffs of
  17c7381, 5549b85, 437cb38, 9127789, 968d28e, d6e5397, 9223b7d, 38fcf00, 366bce6 (`git -C …/rv32-r4 show`). No commit in
  `b7e566e..076053c` touches `packages/rv32`.
- Checked `~/.cache/ctk-timing.active` (absent at 03:22:55; load average 1.55), then disassembled the images with
  `nice -n 19 python3 -I scripts/12-rv32-image-disasm.py IMG riscv32-esp-elf-objdump OUTDIR` (esp-14.2.0_20241119),
  R3's from `rv32-board/apps/wasm/p4/build/ours/` (built 01:31) and R4's from `rv32-r4/apps/wasm/p4/build/ours/` (built
  03:17:59 by the coordinator's `p4.ts ours-build` at 076053c, the code of 366bce6). All 26 CRCs "ok". Output in the
  session's scratchpad, not committed.
- Disassembled gcc's `bench_fib.o` and `bench_xorshift64.o` in `rv32-board/apps/wasm/p4/firmware/build/esp-idf/main/`.
  Checked that this build is the native firmware the table measured: `sha256sum build/p4wasm.elf` starts
  `aca8a15fdc30`, the results file's native `elf_sha256` is `aca8a15fd…`; `main/CMakeLists.txt:72` compiles the
  benchmark objects with `-O2`.
- Ran CTK-007's `scripts/84-board-vs-model.py` (reads JSON only) for the three board sessions against the model runs
  `08-sched`, `10-wrap`, `11-x0`, and read `various/r4-model/calibration-s1.json`, `rom-f64-cycles.json`,
  `various/r4-board/f64-board.json`.
- Wrote `scripts/14-r4-instret-ipc.py`: instructions retired and IPC of native, R3 and R4 (board session 3) from the
  results JSON.

### Why
- Listings from the images the board ran (R4's were rebuilt by the coordinator from the same commit and reproduced the
  table) make every before/after claim checkable.

### What worked
- R4's code per step of the loop, from the listings: xorshift64 35 instructions per step (R3 39, gcc 36), with both
  halves of the multiplier in registers before the loop and no multiply's result used by the next instruction; crc32's
  check-free loop copy 23 instructions per two bytes (R3 36, gcc 20), unrolled by 8; sieve's marking loop 6 (R3 7, gcc
  4); fib's base case 5 instructions without a frame.
- Script 14: R4 retires 1.108 times native's instructions (geomean) and takes 1.072 times its cycles; R3 1.306.
- Code size of the images (code sections): R3 23,524 bytes in all, R4 54,408; crc32 7.1x, matmul 6.8x, jacobi2d 5.5x.

### What didn't work
- The coordinator's CTK-007 diary, Step 5, "What warrants a second pair of eyes": "fib runs at 0.84× native because R4
  inlines one level of direct recursion, which gcc -O2 did not do for this source". gcc's `fib` in `bench_fib.o` (the
  object linked into the measured ELF) is 287 instructions with a single call to itself, inside a nest of loops; it
  holds 94 `c.mv`, and stores and reloads 14 caller-saved registers around the remaining call. gcc inlined the
  recursion into itself several levels deep, as R4's diary (Step 9) and `inline.ts`'s header say. The report states
  this and lists the discrepancy.

### What I learned
- The model's agreement with the board in the geometric mean (0.890 against 0.887, 0.857 against 0.856) is partly
  cancellation: per benchmark the model's ratios differ from the board's by up to +9.8 % (matmul: the model runs for
  these comparisons still emulated libgcc's f64 helpers) and -4.3 % (quicksort).
- matmul's board gain (0.896 of R3) is mostly cycles per instruction: instructions fell from 1.02 to 0.99 of native,
  IPC rose from 0.81 to 0.88. No source attributes it.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The claim about gcc's fib: the reader can check it with `riscv32-esp-elf-objdump -d -r --section=.text.fib
  bench_fib.o` (one `R_RISCV_CALL_PLT fib`).

### What should be done in the future
- N/A

### Code review instructions
- `scripts/14-r4-instret-ipc.py /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/rv32-r4`.

### Technical details
- N/A

## Step 2: The note checked against the sources, written, committed and pushed to the vault

I wrote the note and checked each number and listing in the draft against the files before committing. The checks
corrected four claims of my first draft, listed below. The note is in the go-go-parc vault at
`Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - Wasm Phase 5 - Faster RV32 Code - Check Passes on 32 Bits,
Hoisted Constants, a List Scheduler, Inlined Recursion, a Recalibrated Model and 1.07 Times Native - A Technical Deep
Dive.md` (220 bytes), vault commit `087e1e5`, pushed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Write, verify and publish the note; record the vault commit here.
**Inferred user intent:** see Step 1.
**Commit (code):** N/A (vault: 087e1e5 — "Projects: compiler-toolkit Wasm phase 5 report (CTK-007 R4: faster RV32 code,
1.25 to 1.07 times native)")

### What I did
- Reran `scripts/14-r4-instret-ipc.py` and `scripts/16-r4-model-steps.py` against `rv32-r4`, and CTK-007's
  `scripts/84-board-vs-model.py` for the three sessions (s1/08-sched, s2/10-wrap, s3/11-x0). Read
  `various/r4-board/f64-board.json`, `f64-model.json`, `various/r4-model/rom-f64-cycles.json`, `calibration-s1.json`,
  and the run headers of the model JSON files (the `--rom-f64` hooks are opt-in; the step runs at n/8 do not use them).
- Checked every listing in the note against the disassembled R3 and R4 images and the intermediate images
  `out/img-07-loadk`, `img-08-sched`, `img-10-wrap` (addresses and instructions); counted loops with script 15
  (xorshift64 R3 78 instructions and 4 mul-use pairs, R4 70 and 0; crc32's checked loop 233 instructions).
- Matched the fannkuch images of sessions 1-3 to the board runs by `code_bytes` (1300, 1304, 1300) and read the flip
  loop's start in each (0x420001a4, 0x420001a2, 0x420001a0).
- Read `emit.ts` (memcheck), `sched.ts`, `hoist.ts`, `inline.ts`, `retdup.ts` and `test/checks.test.ts` (`neg`) in
  `rv32-r4` (read only), and R4's diary Steps 1-3, 6, 8-10 and 12 again, and the phase 3 report's section 15.
- Vault: `git pull --rebase` ("Already up to date."), staged only the note, committed `087e1e5`, `git push`:
  `597b25c..087e1e5  main -> main`. The untracked `Research/2026/11/26/.mpl/` and `check.png` were left alone.
- `wc -w` of the note: 15,773 (including frontmatter, tables and listings).

### Why
- The draft had been written from my session summary; every number in it had to come from a file.

### What worked
- The results, model-step, calibration, microbenchmark and code-size tables all match the files.

### What didn't work
- `Write` of the note under the planned 236-byte name failed:
  `ENAMETOOLONG: name too long, open '…/PROJECT REPORT - … - A Technical Deep Dive.md.tmp.16303.1164b2ee4bd3'`. The tool
  writes through a temporary file whose suffix takes the name past 255 bytes. I shortened the name to 220 bytes
  ("Phase 3's Check Passes" → "Check Passes", "a Recalibrated Cycle Model" → "a Recalibrated Model").
- A zsh loop `for s in "s1-968d28e 08-sched" …; do set -- $s` did not split words (zsh), giving
  `FileNotFoundError: … 'various/r4-board/s1-968d28e 08-sched-ours-runs.json'`; rerun with `${p%%:*}`/`${p##*:}`.
- Claims in my first draft that the files did not support, corrected before the commit: the spread of the five
  timed calls (I had 0.08 %; it is up to 0.114 %, chacha20 in sessions 1 and 3); a gate timing of "6 to 28 seconds"
  per engine (no source; replaced by the merge's 01:44-01:47); that the `neg` test fails without the change (not
  recorded; the note now says what it asserts); that the model "understated every f64 gain" (mandelbrot went the
  other way; now three of four).

### What I learned
- The coordinator's "the same cycle count to 0.05 % across sessions" holds for identical images; across R4's
  sessions fannkuch moved by ~1 % with a two-byte shift of its loop, which the model does not show.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The fannkuch alignment observation (section 11 of the note) is an inference from three runs.

### What should be done in the future
- N/A

### Code review instructions
- `python3 -I scripts/15-listing-range-stats.py LISTING FIRST LAST` on a script-12 listing;
  `python3 -I scripts/16-r4-model-steps.py …/rv32-r4`.

### Technical details
- N/A
