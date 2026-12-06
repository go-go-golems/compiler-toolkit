---
Title: Diary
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
Summary: ""
LastUpdated: 2026-12-05T20:25:03.287762252-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-006, a WebAssembly compiler on the toolkit (`apps/wasm`), x86-64 first. Steps are in chronological
order. Helper agents keep their own diaries in this folder (`02-…`, `03-…`).

## Step 1: The request, the environment, and the design

The user asked how to build a Wasm compiler competitive with wazero, first for RV32, then said to start with an x86-64
backend and to optimize the speed of the result before compile time. x86-64 makes the comparison direct: wazero's
optimizing compiler targets amd64, so the same `.wasm` files can run on wazero and on ours, on this machine. This step
surveyed what is installed, found every baseline and the spec tests available offline, and wrote the design.

### Prompt Context
**User prompts (verbatim), in order:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"

**Assistant interpretation:** Build `apps/wasm` in the compiler-toolkit monorepo: a Wasm front end and optimizer on
the toolkit, an x86-64 backend first, measured against wazero on the same modules; RV32 after.
**Inferred user intent:** A compiler whose output is as fast as a production Wasm compiler's, proving the toolkit on a
standard input language, before targeting the P4.
**Commit (code):** see the commit of this step.

### What I did
- Answered the first prompt with a plan (RV32 needs i64 legalization, software f64 on the P4's F-only FPU, explicit
  bounds checks; wazero only targets 64-bit hosts, so "competitive" there means ratios to native and to WAMR/wasm3).
- Surveyed the machine:
  - `go version go1.25.5 linux/amd64`; `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0` present; its
    `internal/engine` has `interpreter` and `wazevo`.
  - `clang 18.1.3` lists the `wasm32` target; `clang --target=wasm32 … -o fib.wasm fib.c` failed:
    `clang: error: unable to execute command: Executable "wasm-ld-18" doesn't exist!`. `lld-18` and `wabt` are not
    installed (apt candidates exist).
  - rustup's linker works instead: `clang --target=wasm32 -O2 -nostdlib -c -o fib.o fib.c` then
    `~/.rustup/toolchains/1.90.0-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld -flavor
    wasm --no-entry --export-all -o fib.wasm fib.o` → a 508-byte module starting `00 61 73 6d 01 00 00 00`.
  - A Go harness on wazero (`NewRuntimeConfigCompiler`, compile, instantiate, then time `fib(35)`), built with
    `GOFLAGS=-mod=mod GOPROXY=off`: `9227465 33.013898ms`. Its first run failed with `package probe: C source files not
    allowed when not using cgo or SWIG: fib.c` (the C file was in the same directory); a separate directory fixed it.
  - The spec suite, converted by wazero's maintainers, is in the module cache:
    `internal/integration_test/spectest/v1/testdata` (3,103 files) and `v2/testdata` (148 `.json` scripts).
    `integration_test/libsodium/testdata` is empty (fetched separately upstream); `bench/testdata` has one `case.wasm`.
  - CPU: `11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz`, 8 threads, `avx2`, `avx512f`. Also present: `perf`, `nasm`,
    `as`, `tinygo`, `rustc` with `wasm32-unknown-unknown`. Not present: `wasmtime`, `wasmer`, `hyperfine`, `zig`.
- Created branch `ctk-006/wasm` from `origin/main` (`77ed3c7`), this ticket, the design doc
  (`design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`) and this diary.

### Why
- x86-64 first: the comparison with wazero is direct, the host has guard-page memory (no bounds checks), and i64/f64
  are native, so the first measurements are about the code generator, not about legalization.
- GNU assembler output first: compile time is not a goal yet, and an assembler does not change the code's speed.

### What worked
- Every baseline and the spec suite are available without installing anything.

### What didn't work
- See the two failures above (`wasm-ld-18` missing; C file in the Go package directory).

### What I learned
- wazero v1.9.0's compiler mode is the optimizing compiler (`wazevo`); there is no older compiler to confuse it with.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether wazero uses explicit bounds checks on amd64 decides how much of a speed difference is the memory design
  rather than the code generator (design section 7).

### What should be done in the future
- Phase 0 (benchmarks and baselines) and phase 1 (front end, IR, spec tests on the interpreter), in parallel.

### Code review instructions
- Read the design doc first.

### Technical details
- Probe files: the session scratch directory `wasmprobe/` (not kept).

## Step 2: Phase 1 verified; the phase 1 vault report

The front-end agent reported phase 1 finished (commits `7e9d8ef`, `6cafcc1`, `3941a30`, `369ee17`; its diary is
`log/02-diary-front-end.md`). I checked its results myself, then wrote the phase 1 report for the go-go-parc vault, as
the user asked after the phases had started. Phase 0 was still running its second benchmark pass at this point.

### Prompt Context
**User prompt (verbatim):** "After each phase,  write a detailed project report for the obsidian vault as a deep dive
technical analysis blog post using a textbook writing style (no analogies, see skill).      \n Commit and push the
bsidian vault when done (go-go-parc vault)."
**Assistant interpretation:** One textbook-style report per phase, in the vault, committed and pushed, after the
phase's results are verified.
**Inferred user intent:** A durable, readable record of each phase's design and evidence.
**Commit (code):** this step's commit (the ticket script and this entry).

### What I did
- `cd apps/wasm && npm run -s spec`: `v1: 18830 passed, 0 failed, 430 skipped …, 0 refused with another message`;
  `v2: 27343 passed, 0 failed, 602 skipped …, 1 refused with another message`; 57 `simd_*` scripts out of scope;
  6.35 s wall (`npm run -s spec  6.37s user 1.19s system 119% cpu 6.352 total`).
- `npm test` in `apps/wasm`: `ℹ tests 58 / ℹ pass 58 / ℹ fail 0`, twice (plain and `TK_CHECKS=1`).
- `git diff --stat 2773102..HEAD -- packages`: empty (no toolkit change).
- For the report: compiled `sum.c` (a pointer loop) with `clang --target=wasm32 -O1 -fno-unroll-loops -fno-vectorize`
  and rust-lld; printed its instructions with the new ticket script `scripts/04-print-instructions.ts` and its IR with
  `npm run wasm -- ir sum.wasm sum`; counted the IR's ops (194, of which 186 have an `eval`); verified the i64→f32
  double-rounding example (`2^60 + 2^36 + 1`: `fround(Number(v))` = 2^60, `f32.convert_i64_s` = 2^60 + 2^37).
- Timed the interpreter: `fib(25)` 465.2 ms, `fib(20)` 60.1 ms (`npm run wasm -- run fib.wasm fib N`).
- Wrote and pushed the report (see Evidence below).

### Why
- The report cites numbers I reproduced, not only the agent's.

### What worked
- Every number in the agent's report reproduced.

### What didn't work
- My first draft of the report had five wrong statements, found by checking before committing:
  - it computed calls per `fib` call from the naive recursion (242,785 calls for `fib(25)`). The IR shows clang turned
    the second recursive call into a loop, so `fib(25)` makes 121,393 calls and `fib(35)` 14,930,352 (checked with a JS
    model of the loop). The ratio to wazero (about 1,700) was unaffected.
  - It said `verifySSA` checks edge arguments against parameters; `packages/toolkit/src/std/passes.ts` checks
    terminators, use lists and dominance only.
  - It described `Math.round(-0.5)` as a difference from `nearest` (both give −0); the real difference is ties
    (`Math.round(2.5)` = 3, nearest = 2).
  - It said `Math.min` must be guarded for NaN (it returns NaN already); the code guards anyway.
  - It invented a flag byte (`0x81`) for the limits-flag message; replaced by what the diary records.

### What I learned
- clang `-O2` for wasm32 turns doubly recursive `fib` into one recursive call inside a loop; call-count arithmetic on
  `fib` benchmarks must use the compiled form.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Phase 0's report when its run finishes; then phase 2 on the merged branches.

### Code review instructions
- `node --conditions=ctk-source ttmp/…/scripts/04-print-instructions.ts <module.wasm> <function index>`.

### Technical details
- Vault report: `go-go-parc/Projects/2026/12/05/PROJECT REPORT - compiler-toolkit - Wasm Phase 1 - A WebAssembly
  Front End with Exact Semantics, SSA on Block Parameters and the Spec Suite on an IR Interpreter - A Technical Deep
  Dive.md`.

## Step 3: Phase 0 verified and merged; phase 2 started; the RV32 plan (CTK-007); the phase 0 report

The bench agent reported phase 0 finished (`ff227e2`, `d5c8c45`, `6568baf`, `d490214`; diary
`log/02-diary-benchmarks-and-baselines.md`). I reran part of it, merged it into `ctk-006/wasm`, started phase 2 (the
x86-64 backend) on the merged branch, wrote the RV32 plan the user asked for as its own ticket, and wrote the phase 0
vault report.

### Prompt Context
**User prompt (verbatim):** "let's plan out a riscv32 backend too, which we can then implement once we are satisfied
with our performance" (the vault-report request: see Step 2)
**Assistant interpretation:** A plan for RV32, implemented after x86-64 phase 3; and phase 0's report under the
standing rule.
**Inferred user intent:** Keep the P4 goal in view without starting it yet.
**Commit (code):** `daac4b5` (the merge); CTK-007's plan is `d52da58` on `ctk-007/rv32-plan`.

### What I did
- `node apps/wasm/bench/run.ts --only jacobi2d,xorshift64,sha256 --runs 5 --interp-runs 1 --out …/bench-verify`
  (load average 1.41): sha256 557/558/1122 ms (native/novec/wazero; committed 582/614/1222), xorshift64 472/495/460
  (471/469/471), jacobi2d 631/1135/7078 (603/1158/6583); all 12 logged checksums equal the committed ones.
- Computed the geometric means exactly from the two results files: run 1 wazero/native 2.156, wazero/novec 1.955;
  run 2 2.214 and 1.966.
- `git merge --no-ff ctk-006/wasm-bench` → `daac4b5`, no conflicts; `npm test` in `apps/wasm`: 58 pass, twice.
- Started the phase 2 agent with a brief that includes the requirements the RV32 plan puts on it (target-independent
  backend machinery, bounds checks as an executable IR op for `ours-checked`, legalizations verified on the
  interpreter, a written runtime ABI, a compiler core without node-only APIs).
- CTK-007 (branch `ctk-007/rv32-plan`, worktree `compiler-toolkit-wt/rv32-plan`): design doc, tasks, diary.
- Vault: `go-go-parc` `86b73f1`, the phase 0 report (and "fourteen" corrected to "thirteen" in the phase 1 report).

### Why
- The merge before phase 2, so the backend agent has both the IR and the plug-in contract.
- The RV32 plan in a separate ticket and worktree: its implementation is a later unit, and committing on
  `ctk-006/wasm` while the phase 2 agent commits there would risk mixing commits.

### What worked
- Phase 0 reproduced within about 7 % per benchmark on a shared machine.

### What didn't work
- `run.ts --out $S/bench-verify` (no `.json` suffix) wrote the Markdown table over the JSON, so the first checksum
  comparison failed with `SyntaxError: Unexpected token '#', "# Benchmar"... is not valid JSON`. The run log has the
  checksums; compared from it instead.
- My phase 0 report draft said 1.96 for run 2's wazero/novec mean (the inverse of the rounded 0.51); exact is 1.966.
  Corrected before the commit.
- The two helper agents both numbered their diaries `02-` and their scripts overlap in numbers (`01-`, `04-`) with
  different names. Left as they are, to keep the references in their diaries and the vault reports valid.

### What I learned
- wazero has no guard region (pure Go, no signal handler); explicit checks are part of its 2.2× gap, so `ours-checked`
  is needed to attribute ours.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Phase 2's report when its agent finishes; then phase 3.

### Code review instructions
- `apps/wasm/bench/results/2026-12-05-f-2.md`; the reference doc `reference/01-how-wazero-s-amd64-code-differs-from-native.md`.

### Technical details
- Phase 0 vault report: `Projects/2026/12/05/PROJECT REPORT - compiler-toolkit - Wasm Phase 0 - Thirteen Benchmarks,
  Four Engines and What wazero's amd64 Code Pays For - A Technical Deep Dive.md`.
