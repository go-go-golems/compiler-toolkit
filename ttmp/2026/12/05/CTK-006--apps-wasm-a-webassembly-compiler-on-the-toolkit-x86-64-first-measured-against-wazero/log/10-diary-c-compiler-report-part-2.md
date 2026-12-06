---
Title: 'Diary: C compiler report part 2'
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
Summary: "The vault report on ctk-c's phase C3 (CTK-008: the RV32 path on the emulator and the ESP32-P4, and seven changes that took ctk-c's modules from 1.178 to 1.027 of clang -O2's board cycles): sources read, listings made from scratch copies, the note committed to the go-go-parc vault"
LastUpdated: 2026-12-06T07:40:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: C compiler report part 2

The diary of the agent that wrote the second Obsidian vault report on ctk-c, the C compiler of ticket CTK-008, covering
its phase C3. As for the first report (diary 08), CTK-008's workspace exists only on branch `ctk-008/c`, so this diary
lives under CTK-006 in the worktree `compiler-toolkit-wt/wasm`. No compiler code changed. Steps are in chronological
order.

## Step 1: Sources read; before/after listings from scratch copies at four commits

I read the sources the brief names in the read-only worktree `compiler-toolkit-wt/c-report` (a detached checkout of
`ctk-008/c` at 376ac3e), without changing it and without opening `compiler-toolkit-wt/c`. To show each C3 pass on real
ctk-c output, I made scratch copies of the compiler with `git archive` (script 23, which extends script 17 with
packages/rv32, now needed because the CLI imports the RV32 engine) and compiled seven small C files of my own with one
pass off and with every pass on (script 24), plus fib's RV32 code before and after the last TRE change (script 25).

### Prompt Context
**User prompt (verbatim), as relayed by the coordinator:** the C compiler request, "oince all  of this is done,
implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal", and the standing
rule for this project's phases, "After each phase, write a detailed project report for the obsidian vault as a deep
dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the
bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** Write the vault report on C3: the RV32 path (rv32emu, the firmware's WASI functions,
the corpus results and the two backend crashes), why the cycle model and the board are the instruments, each pass
from first principles with a before/after listing and its row in the model table, the SR variant that cost sha256 12 %,
the board table and the gates, and what remains. Commit and push only the note; keep this diary and the scripts in
CTK-006, commit them, do not push. Nothing heavy, no serial port.
**Inferred user intent:** A durable account of how the C compiler reached the board and closed most of its gap to
clang there, with every number traceable.
**Commit (code):** N/A (no compiler code changed)

### What I did
- Read the skills obsidian-vault-writing and textbook-authoring, the C1/C2 report (frontmatter, structure, sections
  2.2, 3.5-3.7, 7, 8, 10, 11 and the closing sections), and in the phase 5 report the R4 board table (section 12.1) and
  section 4 (`rv32/hoist.ts`).
- Read in `c-report`: C3's diary (Steps 1-23), the coordinator's diary (only Steps 1-3 exist; C3 is mentioned as the
  plan), `tasks.md` (C3), `apps/c/README.md` ("Passes", "On RV32, against clang (C3)", "Known gaps"), scripts 20-26
  (headers), `apps/c/src/{opt,cse,licm,tre,sr,rv32emu}.ts`, codegen.ts's static data placement, wasi.ts's
  `bindBytes`, the firmware's WASI section in `apps/wasm/p4/firmware/main/wasmrt.c` and `apps/wasm/p4/host/wasi.ts`;
  `git log --first-parent 088134c..376ac3e` (13 commits).
- Recomputed the model geomeans from `various/c3-model/*.json` (1.1807, 1.1384, 1.1225, 1.0996, 1.0759, 1.0631, 1.0522,
  1.0428, 1.0365, 1.0292; every checksum equal to clang's) and the board table from `various/c3-board/*.json`, taking
  each benchmark's latest session: geomean 1.0273; over native (R3's `2026-12-06-picocalc-p4.json`) clang 1.0891 and
  ctk-c 1.1188 (scratch `c3r/geo.py`).
- Scripts (CTK-006 `scripts/`): `23-ctk-c-scratch-c3.sh` (scratch copy with packages/rv32), `24-ctk-c-pass-listing.ts`
  (compile with PassOptions, print wat or wir), `25-ctk-c-rv32-listing.ts` (ctk-c, then compileRv32Image, then
  packages/rv32's disassembler). Copies at 376ac3e, 84320e9 (TRE without peeling), 8de96e5 (peeling, arguments not
  yet first) and 7986fbb (data in declaration order), 3 MB each, in the scratchpad.
- Listings: `flip` (CSE), `diff` (reassoc), `mm` (LICM), `sched` (load CSE), `partition` (SR), `alloc` (layout), `fib`
  (TRE at three commits, and its RV32 code at 8de96e5 and 376ac3e).

### Why
- The CLI has no flag for PassOptions, so a pass's before/after needs compileProgram called directly (script 24).
- Peeling, the argument order and the data layout have no PassOptions switch; the commits before each give the
  "before".

### What worked
- Every listing on the first run, once the functions were exported (the first fib compiled to an empty module, since
  nothing reached `fib`; fixed with `visibility("default")`).

### What didn't work
- `sed -n "$((n-5)),$((n+45))p" codegen.ts` with n holding two line numbers: "sed: invalid option -- '3'". Re-ran
  with fixed line numbers.

### What I learned
- The coordinator relayed mid-task that C3's clang→ours chacha20 is 441.8 Mcycles against R4's 362.7 (nbody 360.3
  against 357.4), the other 11 identical. Checked: the phase 5 report's R4 table has 362.7 and 357.4; with R4's two
  values, clang→ours over native would be 1.0720 instead of 1.0891. `git diff --stat 076053c 376ac3e -- apps/wasm/src
  packages/rv32/src` shows only `regalloc.ts` (8f0b862) and two export files. The coordinator's inference: 8f0b862
  costs chacha20 on RV32; a separate agent is checking it. The report says so wherever those figures appear.
- The backend does hoist large constants out of call-free loops (`apps/wasm/src/rv32/hoist.ts`, R4's 437cb38, an
  ancestor of 376ac3e), although C3's diary Step 10 says it has "no constant hoisting". My inference: what it does not
  hoist is a large load/store offset, which licm.ts turns back into an address term.
- In `mm`, LICM hoists C's row base and B's address but leaves `i * 768` of `A[i][k]` in the inner loop: one op with
  an immediate-sized constant is not "worth a register" by licm.ts's rule.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `scripts/23-ctk-c-scratch-c3.sh REPO 376ac3e DEST --passes '{"cse":false}' /abs/f.c wat`.

### Technical details
- N/A

## Step 2: The note written, checked and pushed to the vault

I wrote the note (about 15,900 words, 1,040 lines), reread it against the listings and the sources, and committed only
the note to the go-go-parc vault, which accepted the push on the first try.

### Evidence and commits
- Note: `Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - A C Compiler on the Toolkit, Part 2 - C on RV32 and
  the ESP32-P4, Passes Written for the Backend, and 1.027 Times Clang's Cycles - A Technical Deep Dive.md` (191 bytes
  of name, `printf %s "$name" | wc -c`).
- Vault: `git pull --rebase` "Already up to date."; `git add` of the note only (the untracked `Research/2026/11/26/`
  files left alone); commit 2d3cee3; `git push`: "1ef53fb..2d3cee3  main -> main".
- Sections: 1 where C3 starts, 2 C programs on RV32, 3 measuring a producer with the engine fixed, 4 what the backend
  does with a module, 5 the changes one at a time (5.1-5.10), 6 on the board (with the coordinator's caveat as a
  callout), 7 the gates, 8 what remains; inconsistencies, open questions, next steps, key points, project files.

### Noteworthy decisions or failures
- The reread found and fixed: the summary's count of changes (three related changes, not two), the LICM paragraph's
  account of which expression left which loop, and the pipeline-order reasons, now split into `sr.ts`'s stated reason
  and my reading for the rest.
- Inconsistencies recorded in the note: the backend's constant hoisting (diary Step 10 against `rv32/hoist.ts`),
  clang's board figures against R4's (chacha20, nbody), SR's restriction as the README states it against `sr.ts`, the
  model table's "CSE" column (the round-based CSE, measured at Step 13), and the coordinator's diary ending before C3.

### Remaining requirements and next action
- Commit this diary and scripts 23-25 in the wasm worktree with `git commit --only`; do not push.
