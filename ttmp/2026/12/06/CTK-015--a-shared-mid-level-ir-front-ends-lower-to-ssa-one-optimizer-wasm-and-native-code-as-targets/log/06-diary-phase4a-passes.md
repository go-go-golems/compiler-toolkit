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

## Step 2: The first passes on mid (simplify, inline, tre, gvn, licm), run by ctk-c; main's program timing

ctk-c's pipeline gained `optimizeMid` (packages/mid/src/opt/pipeline.ts), run by `compileProgram` after lowering,
so every target and the Wasm output start from optimized mid. The first five passes are the ones §7.1 maps from the
deleted tree passes, plus the inliner every target now gets (it was RV32's only). chacha20's `block` now has
`i32.rotl` where it had 32 calls to `rotl`, `load32_le`/`store32_le` are single unaligned accesses, fib is one call
per level, and jacobi2d's row addresses leave its inner loop.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** rebuild fold/peep, inline, tre, cse and licm on mid, in packages/mid/src/opt/, and run
them in ctk-c's pipeline.
**Inferred user intent:** ctk-c as fast as on main, with the optimizer shared by every front end.
**Commit (code):** ccfc3e7 — "CTK-015 phase 4a: an optimizer on mid (simplify, inline, tre, gvn, licm) that ctk-c runs
on every program"

### What I did
- `opt/util.ts`: constants, value copying, incoming edges, `removeUnreachable`, `removeRedundantParams` (trivial
  parameters, and dead ones by a liveness mark through edges), `simplifyCfg` (forwarding blocks, straightening),
  `dce` with `OptOptions.memoryUB` (an unused load may go only where an access out of bounds is undefined: C).
- `opt/simplify.ts`: a sweep-to-fixpoint rewriter rather than `tk.rules`: the toolkit's rule driver tries every rule
  on every value each round and stops at 10,000 firings per function (`rewriteGreedy`), too few for SQLite's
  functions. Rules: eval-based folding (POISON and traps left alone), identities, constants right (in place with
  `swapArgs`), reassociation, powers of two (signed `div_s`/`rem_s` too), inverted comparisons, rotates (`or` with any
  count, `xor` only with constant counts: `x << 0 ^ x >> 0` is 0, `rotl(x, 0)` is x), `ptr.add(p, c) {inbounds}`
  (or a static address plus c) into access offsets, little-endian word loads and stores, narrow-store masks, branch
  folding.
- `opt/inline.ts`: callees first over `tk.std.scc` of the call graph, copies from the callees' current bodies, an
  `after` hook (simplify, then TRE) before a function's size is measured for its callers; `trap` terminators copied;
  options object (RV32's prepare.ts passes `{ selfLevels: 3 }`; its tests adapted). Inlined blocks are numbered (a
  repeated name gets primes, and `addBlock` scans every block per prime).
- `opt/tre.ts`: self tail calls (and `X + f(args)` with an accumulator) to jumps; functions without a frame.
- `opt/gvn.ts`: dominator-scoped value numbering; loads by memory generation, store-to-load forwarding,
  `global.get` by its own generation; constants and other operand-less values merged within a block only; the
  survivor keeps the facts both had.
- `opt/alias.ts`, `opt/licm.ts`: roots (static objects, slots, parameters, `noalias`), escaping slots; preheaders;
  hoisting of pure values (operand-less ones copied) and of loads that run whenever the loop is left.
- `packages/mid/test/opt.test.ts`: one test per pass (happens / does not where wrong / same outcomes on the
  interpreter), and 150 random functions (arithmetic with rotates, divisions, selects and `nsw` adds, a diamond, a
  counted loop that loads and stores a static array, an inlined callee) through `optimizeMid`, a UBError before
  allowing anything after. Checked that a deliberately broken pass fails it: rotates made `rotr` → 2 tests fail;
  GVN's loads keyed without their generation → at first 0 failed, so the GVN test now stores to the address it
  loads and the random functions store between two loads of a cell; then 2 fail.
- Two apps/c tests that inspect the lowering's output compile at `-O0` (`CompileOptions.optimize: false`; the CLI's
  `-O0`, which it used to accept and ignore): `provenance` (x * 7 folds) and `only calls that may unwind test the
  flag` (thrower and leaf are inlined into middle).
- main's real-world timing for the per-program comparison (phase 3 timed only this branch): main 6ebc821 in a detached
  worktree `compiler-toolkit-wt/mid-p4a-main`, run detached on uu with the new script 16
  (`16-uu-bench-detached.sh start ../mid-p4a-main mid4-main mid4-main-programs --workloads programs --builds
  clang,ctkc --rounds 2`): geometric mean **1.922** (clock 3791–3795 MHz, interference ≤ 0.2 %);
  `various/mid4-baselines/mid4-main-programs.md`.

### Why
- Script 16: tools/bench/uu.sh keeps ssh attached for the whole run; the brief asks for detached long jobs.

### What worked
- apps/c 173/173 (`--test-concurrency=4`, TAP), packages/mid 25/25 + 9/9; `bench.ts check --builds clang,ctkc`
  locally: `check: 26 of 26 cells equal clang's results`.

### What didn't work
- My first division test program had undefined behaviour itself (`s = s * 3 + f(i)` in int): `UBError: call: operand 0
  is poison` at -O2, `UBError: ret: operand 0 is poison` at -O0. Rewritten with unsigned.
- TRE moved the function's `param` values into the new entry block: `TypeError: Cannot read properties of null
  (reading '_values') at Value.moveTo` — `param` values belong to no block; they are only re-pointed now.

### What I learned
- In main's numbers per program (mid4-main-programs.md) phase 3's mid path was already ahead on nsichneu (1.93 vs
  4.84), zlib, qrduino and aha-mont64, and behind on matmult-int (5.74 vs 2.91), nettle-sha256 (2.24 vs 1.36), ud,
  minver, st, coremark.

### What was tricky to build
- Removing block parameters while iterating edges (indices shift); dead parameters that only feed each other.

### What warrants a second pair of eyes
- `dce` removes unused loads only with `memoryUB`; ctk-c passes it, a Wasm front end must not.
- simplify's word store merges four byte stores into one at the last store's place: a word straddling the end of
  memory now writes no byte before trapping (main's combine-stores made the same trade; C makes the access UB).

### What should be done in the future
- N/A

### Code review instructions
- `git show ccfc3e7 -- packages/mid/src/opt`; tests `packages/mid/test/opt.test.ts`.

### Technical details
- `node --conditions=ctk-source apps/c/src/cli.ts -nostdlib --mid apps/wasm/bench/src/chacha20.c` prints the
  optimized mid; `-O0` the lowering's.

## Step 3: Gates native only by default; the merge's full gate stopped after 33 minutes

The coordinator relayed a decision of the user's: gates run native only by default, and the interpreter and the
RV32 emulator only when someone asks for them. The user's words: "skip the rv32 emulator and interpreter unless
explicitly requested", then "native only by default". The full gate on the merge (Step 1) was still running, mostly
the interpreter and emulator legs of the real-world ladder; I stopped its driver as asked. The coordinator changes
tools/gate and the harness defaults on a branch of its own off 35a7b02; I merge it when it arrives and run the
baseline again (`npm run gate -- full --with realworld,realworld-rt`), and until then leave tools/gate/suites.ts,
select.ts, types.ts, apps/c/realworld/manifest.ts and apps/c/corpus/*.ts alone.

### Prompt Context
**User prompt (verbatim):** (relayed by the coordinator) "skip the rv32 emulator and interpreter unless explicitly
requested", then "native only by default".
**Assistant interpretation:** stop the running full gate (its laptop driver, pid 288152, only); keep the Csmith batch
and the timed run; no interp/rv32emu legs in my own checks from now on unless asked; native x86-64 on uu and AArch64
on bling remain.
**Inferred user intent:** gates that take minutes, spent on the targets that matter.
**Commit (code):** N/A

### What I did
- `kill -TERM 288152` (the `node tools/gate/gate.ts full --with realworld,realworld-rt` driver, 33 min old; its
  ssh child 288170 ended with it; no process of the run's directory left on uu).
- Its verdict line: `gate full: FAIL: 44 jobs on uu, bling, 33 records, 215790 passed, 4626 skipped, 36 failing
  verdicts; 33 min 08 s; tree 9c92d39866d8 (HEAD b8fa23f + changes)`. The failing verdicts are the stop: 3 suites
  `killed by SIGTERM, and no records` (realworld/quickjs, realworld-rt/quickjs, realworld-rt/sqlite) and 33 `not run:
  the driver is gone`. Passed before the stop: bling spec/native, spec/native-checked, spec/rt-native (v1 18830, v2
  52811 each), bench (13 builds × 13), test/apps/wasm (262 + 262); uu realworld/sqlite (interp 3, native 4, rv32emu
  4, ref 5), realworld/lua and realworld-rt/lua (33, 8, 33, ref 5, 30 known failures). Output in
  `various/mid4-baselines/gate-b8fa23f-stopped.out`.
- Note on that run: its tree was "HEAD b8fa23f + changes", i.e. the merge plus my first uncommitted pass files of the
  time (the gate copies the worktree as it is), so it was not a clean baseline of the merge either.
- Scripts 16 and 18: the ssh that starts a detached job stayed open (the kernel timing's start returned after
  minutes; the Csmith start was cut by my `timeout 300`: exit 124, the job alive, pid 3723175). Both now cut that ssh
  after 30 s and read the pid with a second one.

### Why
- The user's decision; the stop was the coordinator's instruction.

### What worked
- The Csmith batch (mid4-cs1, seeds 40000–40299 in two parts of 4 jobs, on 35a7b02) and the timed run mid4-k1 kept
  running.

### What didn't work
- N/A

### What I learned
- With two slots on uu the gate ran the real-world ladders first; in 33 minutes most of uu's suites had not started.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Merge the coordinator's branch, rerun the baseline gate (native only).

### Code review instructions
- N/A

### Technical details
- Run record: `tools/gate/out/runs/mid-p4a-20261207-045624-3dc8.json` (local, ignored).
