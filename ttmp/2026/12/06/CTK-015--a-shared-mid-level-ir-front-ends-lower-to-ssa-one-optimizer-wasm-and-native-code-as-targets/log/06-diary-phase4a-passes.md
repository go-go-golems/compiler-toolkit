---
Title: 'Diary: phase 4a, the passes on mid'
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
Summary: ""
LastUpdated: 2026-12-06T23:52:07.402180664-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 4a, the passes on mid

## Step 1: The brief, the code to rebuild, and the gate switch-over (merge of origin/main 6ebc821)

The coordinator gave me phase 4a of CTK-015 in the worktree `compiler-toolkit-wt/mid-p4a`, branch
`ctk-015/p4a-passes`, made from phase 3's head 37eb0e8: rebuild on mid the optimizations ctk-c lost when phase 3
deleted its tree passes, until ctk-c is at least as fast as on main again (kernels' geometric mean relative to clang
at or below main's 1.174, today 1.613; the real-world workloads' at or below 1.912, today 2.051). Phases 2, 3 and 4a
go to main as one PR. Before I touched a pass, the coordinator reported that PR #15 (`tools/gate`) had merged and asked
for the gate switch-over first. docmgr named this diary `05-diary-phase-4a-the-passes-on-mid.md` (it was untracked,
so `git mv` refused: `fatal: not under version control`); renamed with `mv` to the brief's `06-diary-phase4a-passes.md`.

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief, abridged where marked) "You are implementing **phase 4a of
CTK-015** in the compiler-toolkit monorepo: rebuild, on the shared SSA IR `mid`, the optimizations that ctk-c lost
when phase 3 deleted its tree passes, so that **ctk-c is at least as fast as on main again**. The user decided to hold
phases 2+3 back from main until this is done ("hold for 4a"). Phases 2, 3 and 4a go to main as one PR. … ## The target
… **ctk-c's 13 kernels:** a geometric mean relative to clang at or below **main's 1.174**. Today it is **1.613**. …
**The real-world workloads:** a geometric mean at or below **main's 1.912**. Today it is **2.051**. … **Per
benchmark:** any kernel or workload more than 10 % slower than on main must be explained with its cause, and fixed
unless the cause lies outside 4a's scope. … ## Scope - **The passes live in `packages/mid/src/opt/`.** … mid already
has an inliner (`inline.ts`). Find out why ctk-c's x86-64 path doesn't inline `rotl`, and fix that first … **To
rebuild,** per §7.1: tail-call elimination (TRE) …; rotate recognition …; LICM; CSE (GVN on SSA, dominator-scoped);
strength reduction / induction-variable simplification; whatever else §7.1 maps from the deleted `opt.ts` … **Out of
scope:** SROA; jump threading …; backend register-allocation work … **The end-results rule** (user, 2026-12-06): "we
care about end results, not correctness or performance at each step. …" … ## Gates … **Csmith:** a batch of at least
300 programs … 0 differences against gcc. … **Unit tests for each pass,** in both modes … ## Report when done …"

Then, while I read: "PR #15 (`tools/gate`) has merged; main is now 6ebc821. Do the gate switch now, at the start,
before your branch diverges further. … 1. **Merge origin/main** … 2. **Port into `tools/gate/suites.ts`:** phase 2's
rt-* spec engines …; the `-rt` bench builds …; realworld `--roundtrip`; phase 3's torture known-UB counting …;
c-testsuite's raised counts as minimums (217/218/218); the ladder's expectations with the new flags … Port anything it
ran that `tools/gate` lacks, e.g. the a64 `--roundtrip` spec run. 3. **Prove it:** run `npm run gate -- full --with
realworld` on the merged tree before you change any pass … 4. **Commit, and record in your diary** …"
**Assistant interpretation:** first make the branch gate with `tools/gate` (merge, ports, a full run as the baseline
for later regressions), then build the passes on mid and run them in ctk-c's pipeline.
**Inferred user intent:** one PR (phases 2, 3, 4a) that is gated by the new gate and leaves ctk-c no slower than main.
**Commit (code):** b8fa23f — "Merge origin/main (6ebc821, PR #15: tools/gate) into ctk-015/p4a-passes; phases 2 and
3's gate additions ported"

### What I did
- Read the design doc (§4, §7.1, §7.2, §10), phase 3's diary (Steps 12-14), phase 2's notes, the timing in
  `various/mid3-final-timing/`, AGENTS.md, tools/bench and tools/uu's READMEs, and the code: packages/mid (ir.ts,
  facts.ts, legalize.ts, ssa.ts, opt/inline.ts, unroll.ts, retdup.ts), apps/c's pipeline (index.ts, lower.ts) and the
  backend's (apps/wasm/src/backend/compile.ts, rv32/prepare.ts), and main's deleted tree passes (`git show
  c4bf28f:apps/c/src/{opt,tre,inline}.ts`).
- Why x86-64 does not inline `rotl`: mid's `inlineCalls` runs only in the RV32 pipeline (`apps/wasm/src/rv32/prepare.ts`);
  ctk-c's pipeline (`apps/c/src/index.ts`: `lower` and nothing after it) and the x86-64/AArch64 pipeline
  (`compileMid`: legalize, hoist, vectorize, unroll, select) run no inliner and no fold, CSE, LICM or simplification at
  all. ctk-c's mid is the lowering's output as is (chacha20's `block` calls `rotl` 32 times; `i32.lt_s 0, 10` guards
  its loop unfolded; jacobi2d rematerializes `global.addr A` and `i << 12` for each of its five loads).
- `git fetch`; `git merge --no-commit --no-ff origin/main`. Conflicts: the three corpus runners (moved by #15 from
  CTK-008's `scripts/11-13` to `apps/c/corpus/`), `apps/c/realworld/realworld.ts` (imports), `tools/uu/README.md`, and
  modify/delete on `tools/uu/gates.sh` and `gates.expected`.
  - The corpus runners: phase 3's versions (`git show HEAD:…/scripts/1[123]-*.ts`) with #15's changes applied by hand
    (header names, `../src/…` and package imports, the third-party and repository roots, `--json`). gcc-torture's
    record `passed` is phase 3's counted figure; an engine with listed tests also writes `<engine>/known-ub`
    (passed: listed tests that raised UBError; failed: stale entries), so a stale entry fails the gate even when
    another test starts passing.
  - apps/c now type-checks `corpus/` (#15's tsconfig): phase 3's v8 engine used the `WebAssembly` global, which
    es2022 has no types for (`corpus/corpus.ts(97,32): error TS2304: Cannot find name 'WebAssembly'.`); typed locally
    as programs.test.ts does.
  - apps/c/README.md named `KNOWN_UB in CTK-008's 13-gcc-torture.ts`; now `corpus/gcc-torture.ts`.
- tools/gate/suites.ts: `spec/rt-interp`, `spec/rt-native` (x64 and arm64: the a64 `--roundtrip` run of
  `09-a64-suite-copy.sh`), `spec/rt-rv32-emu`; bench builds + `ours-rt`, `ours-rt+simd`, `ctkc-rt` (13 × 13);
  `realworld-rt/<project>` (opt-in `--with realworld-rt`, the ladder with `--roundtrip`, the same counts); torture
  1455 ×3 plus `interp/known-ub` 7; c-testsuite 217/218/218. The gate's own tests list the arm64 suites; they gain
  `spec/rt-native` (`tools/gate`: `ℹ tests 32 ℹ pass 32 ℹ fail 0` after; 2 failed before the change).
- Local check of the merged torture runner: `gcc-torture.ts --engines interp,native … arith-rand loop-3b 920922-1
  20000113-1 pr67037` → `counted interp: 5 stale 0 (1 pass + 4 listed undefined behaviour)`, records `interp` 5/1,
  `interp/known-ub` 4/0, `native` 5/1.
- Started `npm run gate -- full --with realworld,realworld-rt` on b8fa23f (uu: 39 suites, bling: 5).

### Why
- The coordinator's order: the gate switch before the passes, so that later failures are mine to see.

### What worked
- The corpus conflicts were mechanical once main's changes were taken as a patch onto phase 3's files.

### What didn't work
- `git mv` of the docmgr file (untracked) failed, above.

### What I learned
- The C path has no optimizer on mid at all: every pass of phase 4a is new work, and the cheapest large win is to run
  an inliner and a simplifier in ctk-c's own pipeline, where they serve every target and the Wasm output.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `realworld-rt/*` reuses the ladder's expectations; phase 2 measured the round trip only natively (and Lua on the
  interpreter). The gate run says whether the counts hold on all three engines.

### What should be done in the future
- N/A

### Code review instructions
- `git show b8fa23f -- tools/gate apps/c/corpus/gcc-torture.ts apps/c/corpus/corpus.ts`.

### Technical details
- Gate: `npm run gate -- full --with realworld,realworld-rt --md …/merge-full.md`.
