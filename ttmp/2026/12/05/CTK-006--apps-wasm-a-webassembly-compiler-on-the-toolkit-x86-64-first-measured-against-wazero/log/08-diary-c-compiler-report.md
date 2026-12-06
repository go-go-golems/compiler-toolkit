---
Title: 'Diary: C compiler report'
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
Summary: "The vault report on ctk-c's phases C1 and C2 (CTK-008: a C11 compiler to wasm32 on the toolkit, its C library, WASI on three engines, conformance): sources read, the running example compiled from a scratch copy, the note committed to the go-go-parc vault"
LastUpdated: 2026-12-06T04:40:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: C compiler report

The diary of the agent that wrote the Obsidian vault report on phases C1 and C2 of ctk-c, the C compiler of ticket
CTK-008. The report belongs to CTK-008, but that ticket's workspace exists only on branch `ctk-008/c`, whose worktree
(`compiler-toolkit-wt/c`) another agent is changing. This diary therefore lives under CTK-006 in the worktree
`compiler-toolkit-wt/wasm` (branch `ctk-006/wasm`), where the earlier report diaries (05–07) are. ctk-c's modules
run on CTK-006's WebAssembly compiler, which is the connection. No compiler code changed. Steps are in chronological
order.

## Step 1: Sources read; the running example compiled from a scratch copy

I read the sources the brief names in the read-only worktree `compiler-toolkit-wt/c-report` (a detached checkout of
`ctk-008/c` at 088134c), without changing it and without opening the worktree `compiler-toolkit-wt/c`. That worktree
has no `node_modules`, so `npm run ctk-c` cannot resolve the toolkit there; rather than run `npm ci` in a worktree I
must not modify, script 17 exports the three packages at 088134c with `git archive` into the scratchpad and links them
as npm's workspaces would. With it I compiled four small C files of my own through every stage the CLI prints.

### Prompt Context
**User prompt (verbatim), as relayed by the coordinator:** the C compiler request, "oince all  of this is done,
implement a C compiler to the best of your abilitiesm as a separate branch.ticket/etc... stretch goal", and the standing
rule for this project's phases, "After each phase, write a detailed project report for the obsidian vault as a deep
dive technical analysis blog post using a textbook writing style (no analogies, see skill). Commit and push the
bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** Write one vault report covering ctk-c's phases C1 and C2: how a C compiler targets
WebAssembly from first principles and what this one does (ABI, pipeline with one function through every stage,
structured control flow and goto, the C library, linking, WASI and the three engines, testing and conformance, the
wrong-code bugs, benchmark counts without timings, what remains). Commit only the note to the vault and push; keep
this diary and any script in CTK-006 and commit them without pushing. Nothing heavy, no serial port.
**Inferred user intent:** A durable, readable account of the C compiler built overnight, with every claim traceable
to the ticket's sources.
**Commit (code):** N/A (no compiler code changed)

### What I did
- Read the skills obsidian-vault-writing and textbook-authoring; the Wasm phase 3 and phase 5 reports (frontmatter,
  structure, closing sections).
- Read in `c-report`: the design doc (with "Phase C2"), the coordinator's diary Steps 1–3, C1's diary Steps 1–6, C2's
  diary Steps 1–10, `tasks.md`, `various/libc-stress.c`, the script headers (01, 13, 15), `apps/c/README.md`, and in
  `apps/c`: `src/codegen.ts` (layout, frames, calls, varargs, loops, switch, the basic-block scheme), `wir.ts`,
  `opt.ts`, `emit.ts`, `link.ts`, `wasi.ts`, `native.ts`, `native/wasi-host.c`, `tools/wazero-run/main.go`,
  `libc/src/{crt1.c,__libc.h,malloc.c,printf.c,strtod.c,math.c,stdio.c,stdlib.c}`, `libc/include/setjmp.h`; the
  commit 8f0b862 (the register allocator fix) with `git show`.
- `scripts/17-ctk-c-scratch.sh REPO COMMIT DEST [ctk-c args]`: `git archive 088134c package.json apps/c
  apps/wasm/package.json apps/wasm/src packages/toolkit | tar -x` into
  `/tmp/claude-1000/s/143966256292/scratchpad/ctk`, relative links `node_modules/@go-go-golems/{compiler-toolkit,
  ctk-wasm}`, then `node --conditions=ctk-source --stack-size=4000 src/cli.ts …`. First call 1.37 s wall.
- Compiled, each once, with `-nostdlib`: `sumsq.c` (a macro, a `short` array, a `for` loop) with `--tokens`, `-E`,
  `--ast`, `--typed`, `--wir -O0`, `--wir`, `--trace`, `--wat` and `-o` (178 bytes, dumped with `xxd`); `abi.c` (an
  address-taken local, a struct result, a variadic call, two imports); `jump.c` (a `goto` into a `while` body);
  `sw.c` (a dense `switch` with fallthrough). Sources and outputs in
  `/tmp/claude-1000/s/143966256292/scratchpad/creport/`.
- `scripts/18-naive-float-digits.py`: digits of a double by repeated multiplication by 10 against its exact
  expansion. Output: 0.1 naive `0.100000000000000000000000000000`, exact `0.100000000000000005551115123125`; over
  100,000 random doubles in [0, 1) the naive 17 significant digits are wrong for 64,268 (64.3 %).

### Why
- The brief asks for real `--wat` output of one small function through every stage, and for the ABI shown, not
  described; four tiny compiles were enough and are well under "single small compiles".

### What worked
- The scratch copy ran the CLI unchanged; every stage printed.

### What didn't work
- N/A

### What I learned
- The design doc's switch rule ("range ≤ 3 × count and ≤ 4096") is not quite the code's: `switch_` in `codegen.ts`
  also needs at least 4 cases and an `i32` controlling value, and allows `range ≤ 3 × values + 4`.
- The design doc says static data is placed "in definition order"; the code (and the README) place strings first,
  then initialized globals, then zero-initialized ones.
- A void function with a frame gets its epilogue twice: before the `return` emission inserts, and again at the end
  of the body, where it is unreachable (`abi.c`: `local.get 3 global.set 0 return local.get 3 global.set 0`).
- `SQUARE(a[i])` loads `a[i]` twice in the final module: there is no common-subexpression pass (README known gap 8).

### What was tricky to build
- Running a TypeScript workspace package from a worktree without `node_modules` and without changing it: node strips
  types only outside `node_modules`, so the links must be relative links resolved to real paths (no
  `--preserve-symlinks`).

### What warrants a second pair of eyes
- The report's reading of why `long double` is `double` is mine: the sources record the choice and its ABI cost, not
  the reason.

### What should be done in the future
- N/A

### Code review instructions
- `scripts/17-ctk-c-scratch.sh …/compiler-toolkit-wt/c-report 088134c $SCRATCH/ctk $PWD/f.c -nostdlib --wat`.
- `python3 -I scripts/18-naive-float-digits.py 100000`.

### Technical details
- The README's x86-64 instruction table was measured at d32383a, before phase 3 was merged into `ctk-008/c`; the
  coordinator's Step 2 gives three counts after the merge (sha256 696/1021, chacha20 719/552, jacobi2d 414/321).

## Step 2: The report written, checked against the code, committed and pushed to the vault

I wrote the report: 18,905 words by `wc -w`, eleven numbered sections followed by the inconsistencies, open questions,
next steps, key points and project files. I then reread it against the sources and corrected what the code
contradicted, before committing only the note to go-go-parc and pushing it.

### Evidence and commits
- Note: `go-go-parc/Projects/2026/12/06/PROJECT REPORT - compiler-toolkit - A C Compiler on the Toolkit - C11 to
  WebAssembly, a C Library in C, WASI on Three Engines and 1,455 GCC Torture Tests Passing - A Technical Deep
  Dive.md` (file name 188 bytes). Sections: 1 What WebAssembly gives a C compiler; 2 The ABI; 3 The pipeline; 4
  Structured control flow without goto; 5 The C library; 6 Linking several files; 7 WASI and the three engines; 8
  Testing; 9 Wrong code found and fixed; 10 The benchmarks; 11 What remains.
- Vault: `git pull --rebase` ("Already up to date"), `git add` of the note only (the untracked
  `Research/2026/11/26/` files left alone), commit f1ab369, `git push`: `087e1e5..f1ab369  main -> main`.
- Checks on the second read, at 088134c: `git log b579168..088134c -- packages/toolkit` is empty (no toolkit change
  in C1 or C2); `fclose` in `libc/src/stdio.c` closes a standard stream instead of freeing it; `parse.ts` refuses
  `_Atomic(` (line 376) but accepts `_Atomic` as a qualifier (line 512); `__PTRDIFF_TYPE__` is `long int`
  (`pp.ts:123`).

### Noteworthy decisions or failures
- Corrected in my own draft before the commit: section 8.6 had called the remaining refused attributes
  "`mode`-less" although `mode` is implemented (`withMode` in `sema.ts`: QI/HI/SI/DI/byte/word/pointer on integer and
  enum types); the comparison with glibc's worst-case ulps had named the wrong functions (ctk-c is lower for seven:
  expm1, log, log2, log10, cbrt, sinh, tanh; equal for cosh; glibc lower for fifteen); the per-allocation overhead of
  malloc; a typo ("phases 3's").
- Two more source inconsistencies, added to the note's list: the README lists `mode` among the refused attributes
  (implemented in C2 Step 8), and lists `_Atomic` as refused although only the `_Atomic(T)` specifier is.

- The first commit attempt staged nothing: I held the four paths in one shell variable, `git add -- $P`, and zsh
  does not split unquoted variables, so git got one path: `fatal: pathspec '…/08-diary-c-compiler-report.md …/scripts/
  17-ctk-c-scratch.sh …' did not match any files`. Committed again with the paths written out.

### Remaining requirements and next action
- Commit this diary and scripts 17–19 in this worktree (`git commit --only`), no push; hand the report back.
