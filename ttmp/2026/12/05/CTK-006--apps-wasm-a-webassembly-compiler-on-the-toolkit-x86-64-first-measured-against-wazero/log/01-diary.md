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

## Step 4: Phase 2 verified; the phase 2 vault report; the CTK-007 branches merged

The backend agent reported phase 2 done (its diary, `log/03-diary-x86-64-backend.md`, Steps 1–9). I reran its gates
myself, timed five benchmarks independently under the timing marker, wrote the phase 2 vault report, and merged
the three finished CTK-007 branches (legalization, `packages/rv32`, the plan) onto `ctk-006/wasm`, so that phase 3
and the RV32 backend start from one tree.

### Prompt Context
**User prompt (verbatim):** the standing rule, see Step 2 ("After each phase, write a detailed project report …").
**Assistant interpretation:** Verify phase 2's claims, then the textbook-style vault report, committed and pushed.
**Inferred user intent:** An independent record of each phase, with numbers that hold.
**Commit (code):** 5c44d89, 310fe86, 42556fa (merges); vault 1bdb4ab

### What I did
- Gates at `7494f64`, worktree clean, no timing session active:
  - root `npm test`: toolkit 32/32 twice, apps/wasm 73/73 twice;
  - `npm run spec:native`: v1 18830 passed / 0 failed / 430 skipped, v2 27343 / 0 / 602 (51.7 s); `-- --checked`
    the same counts;
  - the toolkit changed (`b.branch`, 11f48e3), so the QuickJS check: `npm run test:quickjs` first failed with
    `set QJS to the host QuickJS runner (gb-riscv32: build/qjs/qjs-run, see GBRV-004 scripts/10-qjs-runner.c)`; with
    `QJS_STACK=57344 QJS=…/2026-12-04--gb-riscv32/.claude/worktrees/agent-a1293fe412b26d593/build/qjs/qjs-run` (the
    runner CTK-002 used): blocks 4, examples 13, more 10, types 5 passed, 0 failed, checks off and on.
- Spot check: `npm run bench:build`, then under `~/.cache/ctk-timing.active` `node bench/run.ts --no-build --only
  fib,matmul,chacha20,jacobi2d,binary_trees --engines native,native-novec,wazero-compiler --extra ours=… --extra
  ours-checked=… --no-write`, 22:34:25–22:39:42 (load average 6.54 at the start, mostly from the rebuild; 2.98 at the
  end). Ours vs native: fib 1.04, matmul 1.98, chacha20 1.33, jacobi2d 2.90, binary_trees 0.81 (table: 1.22, 2.02,
  1.30, 3.02, 0.80). Four within 5 %; fib differs by 15 % in both builds.
- From the f-4 JSON: against native-novec the geometric means are ours 1.105, ours-checked 1.340, wazero 1.939.
  `diff -q bench/out/ours/fib.s bench/out/ours-checked/fib.s` is silent: identical code measured 653 and 608 ms.
- Vault: `Projects/2026/12/05/PROJECT REPORT - compiler-toolkit - Wasm Phase 2 - An x86-64 Backend on the Toolkit -
  Register Allocation over Block Parameters, a Guard-Region Runtime, and 1.25 Times Native - A Technical Deep
  Dive.md`, committed alone (1bdb4ab) and pushed.
- Merges onto `ctk-006/wasm`:
  - `ctk-007/rv32-legalize` (5c44d89): conflicts in `apps/wasm/package.json`, `src/spec/main.ts`, `src/spec/runner.ts`,
    both sides kept (`spec:native`, `spec:rv32`, `bench:build`; `RunOptions.legalize` and `RunOptions.compile`; the
    engine's compile runs first, then the requested legalizations); `mem.check` added to `LEGAL_OPS` in
    `src/rv32/legalize.ts`. `npm test` 117/117 twice; `npm run spec:rv32`, `npm run spec -- --legalize bounds` and
    `npm run spec:rv32 -- --legalize bounds`: v1 18830, v2 27343 passed, 0 failed each. rerere recorded the
    resolutions.
  - `ctk-007/rv32-plan` (310fe86): no conflicts.
  - `ctk-007/rv32-pkg` (42556fa): no conflicts; after `npm ci`, root `npm test` (rv32 27/27, toolkit 32/32 twice,
    apps/wasm 117/117 twice) and `packages/rv32` `npm run test:dist` 27/27.

### Why
- The legalization branch needs phase 2's `mem.check`; phase 3 and R2 should not start on diverged trees.

### What worked
- Every number the backend agent reported for the spec suite and the tests reproduced exactly.

### What didn't work
- My first resolution script for `runner.ts` failed its own assertion (`AssertionError: ('src/spec/runner.ts',
  '<<<<<<< HEAD\n    const c = compile(…')`): the pattern I wrote covered only part of the HEAD side of the third
  conflict. Rewrote it with the whole block.
- My verification of `packages/rv32` earlier (22:18:31–22:18:50) overlapped the backend agent's timing; see the
  phase 2 report's section 12. The marker file fixed the protocol.

### What I learned
- The QuickJS runner lives only in old agent worktrees of the lab; `npm run test:quickjs` cannot run without it.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `spec:rv32 -- --legalize bounds` applies the bounds pass to the legalized module's facade; I did not check that it
  inserts any checks there. R2 should run the bounds legalization before the RV32 legalization in one pipeline.

### What should be done in the future
- Build the QuickJS runner into a stable path (or the toolkit's scripts) so the check does not depend on an old
  worktree.
- Phase 3 or R2, as the user decides.

### Code review instructions
- `git show 5c44d89 -- apps/wasm/src/spec apps/wasm/package.json apps/wasm/src/rv32/legalize.ts`.

### Technical details
- Branch heads merged: rv32-legalize 82e704a, rv32-plan a7dc539, rv32-pkg 59d897b.

## Step 5: The pull request for the wasm compiler; main merged in; phase 3 and R2 started

After PRs #2–#4 were merged, the user asked for a pull request for the wasm compiler. I merged main into
`ctk-006/wasm` instead of rebasing, because three branches are being worked on from it: `ctk-006/phase3`,
`ctk-007/rv32-backend`, and the older `ctk-007/rv32-p4`. I also added the new workspaces to the root README, validated
everything, pushed, and opened the PR. Before that, at the user's choice, phase 3 and R2 were started in parallel from
d477c00.

### Prompt Context
**User prompt (verbatim):** "PR wasm compiler x86-64"
**Assistant interpretation:** Open a pull request into main for the `ctk-006/wasm` branch: phases 0–2 of the wasm compiler, with the finished CTK-007 parts it already contains.
**Inferred user intent:** Get the x86-64 compiler into main so later work starts from main.
**Commit (code):** 505c4d3 — "Merge origin/main (PRs #2-#4 …) into ctk-006/wasm"; bee477e — "README: list apps/tensor, apps/typed, apps/wasm and packages/rv32"

### What I did
- Earlier, asked "both in parallel?", the user answered "Both in parallel (Recommended)". I created the diaries
  (d477c00) and two worktrees from d477c00, and briefed two agents: phase 3 (`ctk-006/phase3`, diary `04-`) and R2
  (`ctk-007/rv32-backend`, CTK-007 diary `05-`).
- `git merge --no-ff --no-commit origin/main`: `CONFLICT (content): Merge conflict in package-lock.json`, nothing else.
  Took main's lock and ran `npm install --package-lock-only`. The lock now holds six workspaces: apps/query,
  apps/tensor, apps/typed, apps/wasm, packages/rv32 and packages/toolkit. The toolkit merged without conflicts:
  `b.branch` from this branch; the matched value in `when`/`to`, as-patterns and `b.origin` from main.
- Validation, each heavy step after the timing-marker wait:
  - `npm ci`, then root `npm test`: rv32 27/27; toolkit 36/36 in both modes; query 36/36 and 4/4; tensor 31/31;
    typed 35/35; wasm 117/117 in both modes.
  - `npm run spec`: v1 18830 passed, 0 failed, 430 skipped, 0 refused with another message; v2 27343, 0, 602,
    1 refused.
  - `npm run spec:native`: v1 18830 / 0 / 430, 1 refused (`elem:353`); v2 27343 / 0 / 602, 2 refused (`bulk:221`,
    `select:324`). Same as phase 2 (backend diary Step 8).
  - `npm run spec:rv32`: the interpreter's counts.
  - `npm run spec:native -- --checked` (23:30:54–23:31:17, after the phase 3 table's marker was gone, load 2.03):
    v1 18830 / 0 / 430, 1 refused; v2 27343 / 0 / 602, 2 refused.
- Root README: added rows for apps/tensor, apps/typed, apps/wasm and packages/rv32.

### Why
- Merging rather than rebasing keeps the hashes the three branches started from.

### What worked
- All validation reproduced the counts recorded at phase 2.

### What didn't work
- My first validation loop ran `npm run $s` with `s="spec:native -- --checked"`. zsh does not split an unquoted
  parameter into words, so npm was asked for a script with that whole name. The grep filtered out the error, and the
  run printed no counts. Reran it as a literal command.
- My `npm run spec:rv32` (23:16:19–23:16:28) overlapped the start of the phase 3 agent's full table (marker set at
  23:16:23). My wait check passed 4 s before the marker appeared. I told the agent which of its first measurements
  might be affected.
- In the Tix README row, I first wrote "fusion, tiling and scheduling as rewrite rules" without checking. Tix's README
  says the kernel variants are tilings chosen by a launch rule at run time, so I rewrote the row before committing.

### What I learned
- The wait check cannot exclude a session that starts after it passes. A heavy run of a few seconds can still overlap
  the first benchmark of a table.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The PR contains packages/rv32 and the RV32 legalization as well as the x86-64 compiler. The two branches made from
  this one depend on them, and they are finished and tested. The PR body says so.

### What should be done in the future
- Merge `ctk-007/rv32-p4` (the P4 bring-up) after review, in a later PR. Its reference doc is numbered 01, like the
  legalization's; renumber it on merge.

### Code review instructions
- `git show 505c4d3 --stat`; `git diff origin/main...ctk-006/wasm --stat`.

### Technical details
- N/A

## Step 6: PR #5 opened; its CI needed the spec suite

PR #5 (https://github.com/go-go-golems/compiler-toolkit/pull/5) was opened from `ctk-006/wasm` at 8a2b54c. Its first
CI run failed, and one workflow step fixed it (e0413be). After that, both jobs pass and GitHub reports `MERGEABLE CLEAN`.

### Evidence and commits
- Run 47608644736: `test (24)` failed in "Tests of every workspace", `test (22)` cancelled. Every test that reads a
  spec script failed with `Error: ENOENT: no such file or directory, open
  '/home/runner/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest/v1/testdata/address.json'`.
  `src/spec/runner.ts` finds the suite through `go env GOMODCACHE`. Go is on the runner, but the module had never
  been downloaded.
- Fix e0413be: a step `go mod download github.com/tetratelabs/wazero` in `apps/wasm/bench/wazero`, checked against
  that module's `go.sum`. Tried locally first with `GOMODCACHE` set to an empty directory: 3,103 v1 and 6,052 v2
  files, 85 MB.
- Run 47608886630: `test (22) success`, `test (24) success`.

### Noteworthy decisions or failures
- My first wait for CI exited at once: `gh pr checks` printed "no checks reported" before the run existed, and my
  loop took that as finished. `gh run watch <id> --exit-status` is the reliable wait.

### Remaining requirements and next action
- The user reviews and merges PR #5. The CTK-008 C compiler is branched from e0413be.

## Step 7: Phase 3 verified and merged into PR #5's branch

The phase 3 agent finished (diary `04-diary-phase-3-optimizer.md`, Steps 1–12): ours went from 1.25× to 1.11× native
and the checked build from 1.52× to 1.17×; against wazero's compiler, ours is now 0.53×. I reran its gates and
timed five benchmarks myself, then merged `ctk-006/phase3` into `ctk-006/wasm`, so PR #5 now holds phases 0–3.

### Prompt Context
**User prompt (verbatim):** see Step 5 ("PR wasm compiler x86-64"); overnight, see CTK-008's diary Step 1.
**Assistant interpretation:** Verify phase 3; since PR #5 is the x86-64 compiler, its optimizer belongs in it.
**Inferred user intent:** One reviewable PR with the x86-64 compiler as it stands.
**Commit (code):** 341cf43 — "Merge ctk-006/phase3: the optimizer …"; 34d6479 (tasks)

### What I did
- On `ctk-006/phase3` at 4aef791, clean (40 files; outside `opt/`, `x64/`, `common/` and the ticket: `compile.ts`,
  `legalize.ts`, `ir.ts`, `runtime.ts`, `spec/{main,native,runner}.ts`, tests, results):
  - root `npm test`: rv32 27/27, toolkit 32/32 twice, wasm 138/138 twice;
  - `npm run spec:native` and `-- --checked`: v1 18830 / 0 / 430, 1 refused; v2 27343 / 0 / 602, 2 refused;
    `npm run spec`: v1 0 refused, v2 1 refused;
  - after `npm run bench:build`, `06-quick-checksums.sh` from the repository root: all 13 benchmarks `ok` in both
    builds.
- Spot check under `~/.cache/ctk-timing.active` (00:52:47–00:55:59, load 2.88 at the start and 2.39 at the end; a
  process named `MainThread` was at 100 % at the start): `run.ts --no-build --only
  matmul,jacobi2d,sha256,nbody,chacha20 --engines native,native-novec --extra ours=… --extra ours-checked=…
  --no-write`. Ratios to native, mine (agent's table):

  | | ours | ours-checked |
  |---|---:|---:|
  | matmul | 1.76 (1.60) | 1.62 (1.63) |
  | nbody | 1.18 (1.17) | 1.23 (1.36) |
  | sha256 | 1.14 (1.15) | 1.15 (1.20) |
  | chacha20 | 1.34 (1.36) | 1.38 (1.42) |
  | jacobi2d | 2.03 (1.93) | 1.96 (1.88) |
  | geometric mean | 1.45 (1.41) | 1.44 (1.48) |

  Rows agree within 10 %, and the geometric means within 3 %.
- Merge into `ctk-006/wasm` without conflicts. Afterwards: `npm ci`; root `npm test` (toolkit 36/36 twice, query,
  tensor, typed, wasm 138/138 twice, rv32 27/27); `spec:native`, `-- --checked` and `spec:rv32` with the same counts.
- `tasks.md`: phases 0 and 3 ticked. Phase 0 had been done since Step 3 but its box was never ticked.

### Why
- PR #5 is "the wasm compiler x86-64"; the optimizer is part of it, and one PR is simpler to merge than a stack.

### What worked
- Every gate reproduced.

### What didn't work
- `bash …/06-quick-checksums.sh` run from `apps/wasm`: `line 11: apps/wasm/bench/out/bench-native: No such file or
  directory`. The script expects the repository root, as its header says; I reran it from there.

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The correctness of check elimination and address folding rests on the range analysis. `checks.test.ts` and
  `fold.test.ts` include addresses that wrap modulo 2^32, and the spec suite passes in both builds.

### What should be done in the future
- Phase 3's remaining items, as ranked in diary 04, Step 12: chacha20's spill choice and live-range splitting, branch
  refinement in ranges, versioning against variable bounds, LICM, BMI as an option.
- The phase 3 vault report.

### Code review instructions
- `git diff 99a87c6..341cf43 --stat`.

### Technical details
- N/A

## Step 8: CI after the phase 3 merge: ETXTBSY in parallel native tests

PR #5's CI failed on node 22 after the phase 3 merge (run 47615649448; node 24 passed). It was a race in building the
native test host, not a compiler failure. Fixed in cf87bdb; run 47615875507 passes on both versions, and GitHub
reports `MERGEABLE CLEAN`.

### Evidence and commits
- `not ok 18 - layout: same outcomes natively, both builds`: `layout:1 module: no reply: spawnSync
  …/apps/wasm/out/native/ctkw-host ETXTBSY` (and five more). node's test runner runs test files in parallel
  processes. Each calls `buildHost`, which compiled `ctkw-host` and `libctkwasm.so` in place when missing, so on a
  fresh checkout one process could execute the host while another was still writing it. Phase 3 added native test
  files, which made the race likely.
- Fix: `native/build.ts` `ccTo`: `cc -o NAME.PID.tmp`, then `renameSync` to NAME.
- Reproduction, with `rm -rf out/native` before each `node --conditions=ctk-source --test test/*.test.ts`:
  without the fix 2, 2 and 1 failures in three runs; with it 138/138 three times and no `.tmp` file left.

### Noteworthy decisions or failures
- `gh pr edit 5 --title … --body-file …` failed with `GraphQL: Projects (classic) is being deprecated …
  (repository.pullRequest.projectCards)`, leaving the old title. `gh api -X PATCH repos/…/pulls/5 -f title=… -F
  body=@file` worked.

### Remaining requirements and next action
- The other branches made from `ctk-006/wasm` (`ctk-007/rv32-board`, `ctk-008/c`) get the fix when they are merged.

## Step 9: The x86-64 table rerun on a quiet machine; two runs combined: ours 1.13× native, 1.02× native without vectorization, 0.52× wazero

The R3 agent recorded a slip: it ran work on the machine while phase 3's final table (2026-12-06-f) was being
timed. So I reran the whole table under the timing marker at the same compiler (the only `src/` change since
4aef791 is the ETXTBSY fix in `native/build.ts`, which does not change generated code). Each run has rows perturbed
by other load, in different places. Combining the two by the smallest median per cell gives ours 1.13× native and
ours-checked 1.18×. Relative to native without vectorization (1.02×) and to wazero (0.52×), all three
estimates agree.

### Prompt Context
**User prompt (verbatim):** see Step 1 (and the overnight request in Step 7).
**Assistant interpretation:** Make sure the numbers PR #5 cites survive a clean rerun.
**Inferred user intent:** Trustworthy results in the PR.
**Commit (code):** this step's commit (results f-2, scripts/12-combine-runs.ts)

### What I did
- Waited for the marker and benchmark processes, then `npm run -s bench:build -w apps/wasm` at 7194d73.
- Took the marker myself, with a trap that removes it, and waited for load < 2.5: it was 0.35 at the start.
- Ran `node apps/wasm/bench/run.ts --no-build --engines native,native-novec,wazero-compiler --extra
  ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked` from 01:34:42 to 01:43:35.
  The output is `apps/wasm/bench/results/2026-12-06-f-2.{json,md}`; load was 1.50 at the end, because other agents
  were doing light work.
- Wrote `scripts/12-combine-runs.ts`. For each cell it takes the smallest median across runs; a slower median
  means interference, never faster code. Then it takes the geometric means of the ratios to native.

### Why
- Single rows move by ±15 % on this laptop (powersave governor, turbo), and interference only makes a median
  larger.

### What worked
- Geometric means, relative to native clang -O2:

  | run | native-novec | wazero | ours | ours-checked |
  |---|---:|---:|---:|---:|
  | 2026-12-06-f (phase 3, PR #5) | 1.09 | 2.12 | 1.11 | 1.17 |
  | 2026-12-06-f-2 (this rerun) | 1.16 | 2.28 | 1.18 | 1.19 |
  | smallest median per cell of both | 1.11 | 2.18 | **1.13** | **1.18** |

- In every row, ours / native-novec = 1.02 and ours / wazero = 0.52–0.53.

> **Note (coordinator, Step 10):** f-2 was not on a quiet machine. The phase 4 report agent ran `find /` from about 01:38:25 to 01:40:35, overlapping f-2's fannkuch, sha256, chacha20 and crc32 rows (its diary, `log/06-diary-phase-4-report.md`). A third run (Step 10) leaves the combined numbers unchanged.

### What didn't work
- Each run has perturbed rows:
  - **f-2, fannkuch:** native-novec, wazero and ours ran about 1.65× slower than in f (825/1407/723 ms against
    506/790/422), while native and ours-checked did not, so there was a burst of other load.
  - **f, crc32:** native took 636 ms against 496–578 in other runs, which pushed every crc32 ratio down to about
    0.8.

### What I learned
- One run on this machine is not enough to quote a geometric mean to two digits. The ratios to native-novec and to
  wazero are more stable than the ratio to native, because native's rows (crc32, fannkuch) move the most.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The per-cell minimum is biased slightly low, because it is a minimum of two medians. It is the right estimator
  for interference, not for variance.

### What should be done in the future
- For the PR and the reports, quote the combined numbers with both runs linked. Future final tables: two runs per
  table, combined by the script.

### Code review instructions
- `node ttmp/2026/12/05/CTK-006--*/scripts/12-combine-runs.ts apps/wasm/bench/results/2026-12-06-f.json
  apps/wasm/bench/results/2026-12-06-f-2.json` from the repository root.

### Technical details
- N/A

## Step 10: A third run of the x86-64 table; three runs combined give the same numbers as two

After Step 9, the phase 4 report agent told me it had run `find / -name 'fib-aot.o' …` from about 01:38:25 to 01:40:35,
while f-2 was being timed. That probably caused f-2's slow fannkuch row. So I ran the whole table a third time
(2026-12-06-f-3), logging the load every 30 s. Three runs combined by the smallest median per cell give exactly the
geometric means of two: ours 1.13× native, ours-checked 1.18×, native without vectorization 1.11×, wazero 2.18×.

### Evidence and commits
- `node apps/wasm/bench/run.ts --no-build --engines native,native-novec,wazero-compiler --extra
  ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked`, under the marker,
  02:11:44–02:20:51.
- **Load:** 1.25–2.25 during the run, with short bursts from other agents' node processes (02:15–02:17). f-3 alone has
  disturbed rows too: mandelbrot ours 1.36, sha256 ours 1.58.
- **f-3 alone:** ours 1.20, ours-checked 1.22, native-novec 1.17, wazero 2.28. The ratios are again 1.02× native-novec
  and 0.52× wazero.
- **Combined, 3 runs per cell** (`scripts/12-combine-runs.ts f f-2 f-3`): ours **1.13**, ours-checked **1.18**,
  native-novec 1.11, wazero 2.18; ours/native-novec 1.02, ours/wazero 0.52, checked/ours 1.04.
- An attributed note on Step 9's "quiet machine".

### Noteworthy decisions or failures
- On this machine, with other agents working, a single table is unreliable to about ±7 % on the geometric mean. The
  per-cell minimum over runs converges: a third run changed no combined geometric mean.

### Remaining requirements and next action
- PR #5's body cites three runs.

## Step 11: The allocator fixes for ctk-c's modules, verified and merged into PR #5

The fixer (diary `10-diary-backend-crash-fixes.md`, Steps 5–7) made every module the C compiler produced compile. That is 3,370
modules: GCC torture and c-testsuite, each before and after the C3 optimizations, plus ctk-c's library tests. They compile on x86-64
(both builds) and on RV32. I reran its gates independently on its branches, then merged `ctk-006/fix-backend-crashes` into this
branch.

### Evidence and commits
- **Fixer's commits:** 52d451e (spilling skips a parameter that relief removed), 6a0689a (every round starts with `pruneParams`),
  0db9835 (diary, `scripts/26-compile-wasm-batch.ts`).
- **The x86-64 and shared backend:** identical on the x86-64 and RV32 fix branches (`git diff --stat` of
  `apps/wasm/src/backend/common` and `backend/x64` is empty), so the corpus run on the RV32 branch covers both.
- **My run on `ctk-007/fix-backend-crashes` (0e42422):**
  - script 26 over all five corpus directories: 3370 files; x64, x64-checked and rv32 3370 ok, 0 throw each;
  - `npm test`: 191/191 in both modes;
  - spec v1 18830 and v2 27343 passed, 0 failed, on the interpreter, native, native `--checked`, rv32 and rv32-emu;
  - quick checksums 13/13.
- **On `ctk-006/fix-backend-crashes` (0db9835):** `npm test`, 147/147 in both modes.
- **On the scratch branch `ctk-008/c-backend-fixes` (ed453bf):**
  - apps/c `npm test`: 126/126 in both modes, 0 skipped;
  - c-testsuite: native 217 and rv32emu 217, with 3 compile errors each (00207, 00213, 00219);
  - torture: 1460 compiled, 1455 pass natively (4 aborts and 1 trap, as before).

### Noteworthy decisions or failures
- **nbody's RV32 image is 4 bytes larger:** a register choice in a cold block lost one `addi` its compressed form. On the P4 model its
  cycles, instret and checksum are unchanged, so I accepted it instead of limiting the pruning to rounds that would fail.
- **52d451e has no test of its own:** with 6a0689a in place, scanf no longer reaches the relief path.

### Remaining requirements and next action
- Push this branch, update PR #5's description, and watch CI.
- Fast-forward `ctk-007/rv32` (PR #6) and `ctk-008/c` (PR #7) to the fixer's branches.
