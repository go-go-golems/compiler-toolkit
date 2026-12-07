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

## Step 4: TRE's peeled iteration, selects, offsets; the native-only gate merged; QuickJS miscompiled by GVN (alloca)

Three things in this step. First, more of what main had: TRE peels its first iteration (fib's base case without the
accumulator, as main's tree pass did), a branch whose edges meet becomes a `select` (quicksort's median of three ran as
branches on random data), static addresses go into access offsets (sieve's `[r15 + rax + 1024]`) and a constant is
split off an index (`ptr.add(p, x + c)` as `(p + x) + c`, shared by sha256's and jacobi2d's neighbouring accesses).
While testing them apps/c's passes.c showed a TRE bug of ccfc3e7. Second, the coordinator's native-only gate branch
merged. Third, the coordinator found QuickJS natively at 3/8 on 35a7b02; I bisected it to GVN in one function,
js_call_c_function, and to the stack pointer: fixed, 8/8.

### Prompt Context
**User prompt (verbatim):** see Step 1; the coordinator's message: "The native-only branch is ready to merge:
`ctk-017/native-default`, commit 512c33e, made on your 35a7b02. … Merge it into `ctk-015/p4a-passes`, then run `npm run
gate -- full` as your baseline. … **A finding for you.** … QuickJS native: 3/8, on both `realworld/quickjs/native` and
`realworld-rt/quickjs/native` … So this is most likely a miscompile by your optimizer … **Bisect by pass:** turn passes
off one at a time. Then add a reduced test for the pass that's wrong. Csmith didn't catch it, so the reduced case is
worth keeping as a test. Note the merge, the finding and the fix in your diary."
**Assistant interpretation:** merge 512c33e; find the pass and the function that break QuickJS, fix, keep a test.
**Inferred user intent:** the optimizer must not cost correctness on the real-world ladder.
**Commit (code):** 360f008 — "CTK-015 phase 4a: TRE peels its first iteration and fixes a parameter term; selects; static
addresses and split constants in offsets"; 5022921 — the merge; the GVN fix in the commit after this entry.

### What I did
- Kernel timing of ccfc3e7 (`various/mid4-timing/mid4-k1.md`, uu CPU 15, 3 rounds, clock 3791–3793 MHz): geometric
  mean vs clang ctkc **1.279** (phase 3: 1.613), main's ctk-c 1.209 in the same run, ours 1.163. Still behind main:
  fib 1.41/1.21, sieve 2.28/1.55, sha256 1.22/1.13, quicksort 1.10/0.98; at par or ahead on the rest (chacha20
  1.30/1.33, jacobi2d 1.52/1.51, matmul 1.50/1.49).
- Compared the x86-64 code with main's (`scripts/17-ctkc-asm.ts FILE NAME` prints one function; main's `.s` from
  `~/ctk-uu/mid3-main-bench/ctkc`):
  - fib: same loop, but main's tree TRE ran the first iteration before the loop. tre.ts now peels when the function has
    at most PEEL_MAX = 48 values (a copy of every block but the entry; its returns return their value, its sites jump
    into the loop).
  - sieve: main's `mov BYTE PTR [r15 + rax + 1024]` against our `lea ecx, [rax + 1024]` and `[r15 + rcx]`. legalizeMid
    now gives an access at `ptr.add(global.addr, x) {inbounds}` the address x and the object's address in its offset
    (inbounds keeps x in 0..size, so x + addr does not wrap).
  - sha256: `w[i - 15]` etc. computed `rdi + (4i - 60)` per access, main `(rdi + 4i) - 60` once for four. simplify
    splits a constant off an index; the outer sum is `nuw` (so the offset fold takes c) when the original was
    `inbounds` and 0 < c ≤ OptOptions.lowestObject, which ctk-c sets to DATA_BASE (1024: no object below it, the
    stack and heap are above the data). Now the schedule loop is main's instruction for instruction; jacobi2d's
    stencil folds its ±8 into the accesses (`[r15 + r12 - 8]`).
  - quicksort: main's median of three is `cmov`, ours was six branches. simplify's `selects`: `br c, J(a…), J(b…)` (an
    edge may pass through a block of ≤ 3 pure values, which move before the branch) becomes `jump J(select…)`; not
    for a branch with a hint. Main also walks pointers in the partition loops (its sr.ts); not done yet.
- passes.c (apps/c programs test): `tri(1000) = 1000000`, expected 500500. TRE's term X of `X + f(args)` was the
  function's parameter itself: replacing the parameters' uses by the header's parameters does not update the JS
  reference the site held, so every iteration added the first n. Fixed; opt.test.ts's TRE test now has tri, and fails
  without the fix (checked by removing it).
- Merged `ctk-017/native-default` (512c33e) as 5022921 (no conflicts).
- QuickJS: reproduced on the laptop with `node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all
  quickjs --engines native --offline --no-reference --jobs 4 --work …` in apps/c (25 s): `3/8 (4 trap, 1 engine
  error)`, hello `wasm trap: out of bounds memory access`, test_bigint's digits of pi wrong. By pass: without gvn and
  licm 8/8; without licm 3/8; without gvn 8/8. By function: script 19 bisects over the module's functions with GVN on a
  prefix (`various/mid4-baselines/quickjs-gvn-bisect.log`): `first failing prefix: 0-653 (function index 652)`,
  `only 652: … 3/8`, function 652 = js_call_c_function (280 values, 12 slots, its alloca at quickjs.c:17620).
- The cause: ctk-c's lowering reads the stack pointer (`global.get 0`) at the entry (to restore it after alloca) and
  again for alloca, after the frame's slots. GVN numbered `global.get` by a generation that only `global.set` and calls
  advanced; `stack.slot` moves the stack pointer (mid's interpreter allocates below it, legalizeMid's frame does the
  same), so GVN merged the two reads, and alloca's block landed on the frame's slots. Fix: `stack.slot`,
  `frame.enter` and `frame.leave` start a new generation of global reads. Test: opt.test.ts "gvn: reads of the stack
  pointer are not merged across the frame and its slots" (before the fix: `actual: [ 0 ], expected: [ 16 ]`).
  QuickJS natively after the fix: `| QuickJS | 2026-06-04 | 1 | 8/8 |`.
- The bisection's hooks are now options: OptOptions.skip and OptOptions.functions, which ctk-c takes from
  CTK_OPT_SKIP and CTK_OPT_FUNCS (script 19 uses them).
- Csmith on 35a7b02 (mid4-cs1, seeds 40000–40299, interp+native, RV32 every 10th): `csmith: 150 generated, 25 discarded,
  125 agreed, 0 differed, 0 UBError, 0 crashed, 0 refused, 0 timed out` and `150 generated, 21 discarded, 129 agreed, 0
  differed, …` (`various/mid4-csmith/`). Csmith programs use no alloca, which is why they did not catch it.

### Why
- The selects and the offsets restore what main's tree passes and its Wasm form gave the backends; each change was
  checked against main's instructions for the kernel.

### What worked
- packages/mid 35/35 (opt.test.ts 10), apps/c 173/173.

### What didn't work
- The first bisection ran from the session scratchpad, which went away mid-run; it was stopped and rerun from the
  ticket's script 19 with work in apps/c/out.

### What I learned
- In mid the frame's ops change a global (the stack pointer) without saying so in their effect: any pass that reasons
  about global reads must treat stack.slot, frame.enter and frame.leave as writes of it.

### What was tricky to build
- `selects` must not move a block's values when the block has other predecessors or parameters; and the join must not
  be the branch's own block.

### What warrants a second pair of eyes
- `lowestObject` encodes ctk-c's memory layout (nothing below DATA_BASE); a front end whose objects can sit lower must
  not pass it.
- if-conversion turns unpredictable branches into cmov, but a predictable one now always computes both sides (at most
  3 pure values a side).

### What should be done in the future
- Strength reduction of quicksort's partition addresses (main's sr.ts), then timing again.

### Code review instructions
- `git show 360f008`, the GVN fix commit; `packages/mid/test/opt.test.ts`.

### Technical details
- `CTK_OPT_SKIP=licm CTK_OPT_FUNCS=652-653 node … realworld/realworld.ts all quickjs --engines native --offline
  --no-reference` reproduces the bug on a tree without the GVN fix.

## Step 5: The native-only baseline gate; an inliner order bug on RV32; strength reduction

The baseline gate the coordinator asked for (`npm run gate -- full`, native only, no `--with`) ran on 4fc1303 in
5 min 16 s. Every spec, corpus, real-world (both ladders) and bench suite passed on uu and bling, QuickJS natively
8/8 with its reference 8/8; it failed on two things: apps/c's test count (173, expected at least main's 248) and one
apps/wasm test on both hosts, the spec suite's endianness module through RV32 legalization, an inliner bug of ccfc3e7.
Both fixed in 1f2ac98, together with strength reduction (sr.ts), which closes quicksort's last gap to main.

### Prompt Context
**User prompt (verbatim):** see Step 1 and Step 4 (the coordinator's "run `npm run gate -- full` as your baseline").
**Assistant interpretation:** baseline the merged tree with the native-only gate; fix what fails; go on with the passes.
**Inferred user intent:** a green gate on the branch, and the optimizer at least as fast as main.
**Commit (code):** 1f2ac98 — "CTK-015 phase 4a: strength reduction on mid (sr.ts); the inliner copies in reverse
postorder; selects up to 4 values a side"

### What I did
- Gate on 4fc1303: `gate full: FAIL: 35 jobs on uu, bling, 83 records, 433333 passed, 9312 skipped, 8 failing verdicts;
  5 min 16 s; tree 3b31746c55f1 (HEAD 4fc1303)` (`various/mid4-baselines/gate-4fc1303.{out,md}`). Passed: spec/native,
  spec/native-checked, spec/rt-native (v1 18830, v2 52811) on both hosts; corpus/c-testsuite/native 218 (2 known
  failures), corpus/torture/native 1455 (189 known failures, 57 skipped); bench 13 builds × 13 on both hosts;
  realworld and realworld-rt native for cJSON 22, CoreMark 5, Embench 19 (ref 17, 2 known), Lua 8 (ref 5, 30 known),
  QuickJS 8 (ref 8), SQLite 4 (ref 5), zlib 7.
- The failures: `test/apps/c/checks-off on uu: 173 passed, expected at least 248` (×2: phase 3 removed rules.test.ts,
  75 tests of the tree passes' rewrite rules; the expectation is now 173, and packages/mid's 38 with opt.test.ts), and
  `✖ spec through rv32 legalization: v1 endianness` with `endianness:1 module: endianness.0.wasm: %3 (i32.add) belongs to
  another function, i32_store_little` on uu and bling. Reproduced locally; it fails on 35a7b02 and 360f008 too (checked
  by checking out their packages/mid/src), so the rewrite of inline.ts in ccfc3e7. Cause: inlineCalls makes every
  copy of a function's calls before wiring any, each placed after its call's block, so the second call's copy ends up
  before the first's continuation, which defines the second call's argument; the copy is valid SSA, but copying that
  function again in block order took the argument before its definition (main copied from the translator's original
  bodies). Fix: a snapshot is the reachable blocks in reverse postorder, and an inlined function is laid out so. Test:
  opt.test.ts "inline: a callee that had two calls inlined is copied whole" (fails with the old order).
- sr.ts (strength reduction, see its header): addresses `X + (i << k)` of an induction variable walked as a pointer the
  loop header carries, only where the loop reads i nowhere else (main's rule: a counted loop keeps its index for the
  bounds-check ranges, the vectorizer and the unroller). quicksort's scans: `lea ecx, [rcx + 4]; mov esi, DWORD PTR
  [r15 + rcx]` as on main. Test: opt.test.ts "sr: a scan … walks a pointer; a loop that also compares i keeps its
  index" (fails when the back edge's step is not shifted).
- if-conversion up to 4 pure values a side: quicksort's whole median of three is branch-free (main: 5 cmov; ours
  setb/test/cmovne, the shared comparisons kept in registers). Test: "simplify: a diamond of a few pure values becomes
  selects; a branch with a hint stays".
- Locally on 1f2ac98: packages/mid 38/38, apps/c 173/173, apps/wasm 262/262, tools/gate 32/32; QuickJS 8/8, SQLite
  4/4, Lua 8/8 natively (`realworld.ts all quickjs sqlite lua --engines native --offline --no-reference`).
- The gate on 1f2ac98: `gate full: PASS: 35 jobs on uu, bling, 85 records, 433863 passed, 9314 skipped; 5 min 23 s;
  tree ce06539948ee (HEAD 1f2ac98)` (`various/mid4-baselines/gate-1f2ac98.{out,md}`).
- Started on uu: kernel timing of 4fc1303 (mid4-k2), real-world timing of 1f2ac98 (mid4-p1), and Csmith on 1f2ac98
  natively (mid4-cs2: seeds 41000–41399, two parts of 4 jobs; script 18 now runs native only unless ENGINES or
  RV32_EVERY say otherwise).

### Why
- Counts: a minimum is a floor against losing tests by accident; these were removed on purpose with the code they
  tested.

### What worked
- The native-only gate: 5 minutes for everything but the interpreter and the emulator.

### What didn't work
- N/A beyond the two failures above.

### What I learned
- Copying code by walking `fn.blocks` assumes the layout is a dominance order; after inlining it is not. Every copy
  (inline, TRE's peel) now walks reverse postorder.

### What was tricky to build
- sr's use check: an index may feed only the addresses, the back edge at its own position, and edges that leave the
  loop; a terminator's own operands (a branch condition) count as reads.

### What warrants a second pair of eyes
- sr runs on every loop that qualifies, so a pointer per (X, k) costs a register through the loop (at most 4 per loop).

### What should be done in the future
- Time it; the real-world programs next.

### Code review instructions
- `git show 1f2ac98`; `packages/mid/src/opt/sr.ts`; `packages/mid/test/opt.test.ts`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 --test --test-name-pattern=endianness test/rv32-spec.test.ts` in
  apps/wasm reproduces the inliner bug on a tree before 1f2ac98.

## Step 6: Real-world timing; aha-mont64 and statemate behind main; GVN by alias; sieve's gap is code layout

The first real-world timing of the branch (1f2ac98, mid4-p1) gave a geometric mean of 1.728 against clang (main 1.922,
phase 3 2.051), but two programs ran more than 10 % slower than on main: aha-mont64 (1.23 against main's 0.73) and
statemate (2.02 against 1.58). Both came from this phase's passes, and both are fixed in b78acc7. The kernel timing of
4fc1303 (mid4-k2) gave 1.198 against main's 1.182 in the same run, and the remaining gap was sieve (2.23 against 1.52).
An experiment on uu showed that gap is code layout in the x86-64 emitter, not code.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("Any benchmark >10% slower than main must be explained with cause and fixed
unless out of 4a scope.")
**Assistant interpretation:** find why each slower program is slower; fix what is in 4a's scope; prove the rest.
**Inferred user intent:** at least main's speed on every workload, or a cause for each one that is not.
**Commit (code):** daa8e7d — "legalizeMid folds a static object's address into the offset of accesses through a chain
of inbounds sums"; b78acc7 — "GVN forwards loads past writes that cannot touch them; narrow store forwarding;
loop-carried selects stay branches; static accesses on a shared zero"

### What I did
- mid4-p1 (`various/mid4-timing/mid4-p1.md`, 2 rounds, clock 3789–3794 MHz): ctkc/clang per program, main's from
  mid4-main-programs in brackets: coremark 1.44 (1.62), aha-mont64 1.23 (0.73), crc32 1.00 (1.03), cubic 4.52 (5.51),
  edn 1.50 (1.70), huffbench 1.24 (1.87), matmult-int 2.97 (2.91), minver 1.40 (1.32), nbody 1.48 (1.39), nettle-aes
  1.48 (1.58), nettle-sha256 1.11 (1.36), nsichneu 1.60 (4.84), picojpeg 2.18 (2.64), qrduino 1.50 (1.85), sglib 1.54
  (1.87), slre 1.33 (1.65), st 1.81 (1.85), statemate 2.02 (1.58), ud 1.18 (1.10), wikisort 11.68 (12.01), zbench
  1.19 (1.34); geometric mean **1.728**.
- aha-mont64: modul64's `if ((x | t) >= z) { x -= z; y++; }` had become two cmovs on a setcc (the selects of Step 4):
  a chain of dependences through the loop instead of a branch the processor predicts. simplify no longer if-converts
  where the selected value goes back round a loop (a join passing it on a back edge); modul64 is a branch again.
- statemate: FH_DU spilled (164 stack accesses in the program's .s) and loaded every global's address into a register
  per access (`mov eax, 1360` then `[r15 + rax]`). legalizeMid now gives an access at a static object's address
  address 0 (one per block) and the address in its offset (`[r15 + rax + 1360]`, main's and clang's form). GVN now
  keys loads by address alone and checks the writes since against alias.ts, so a load survives stores to other
  objects; narrow stores forward their value (statemate stores a flag byte and tests it at once: the test folds).
  Stack accesses in statemate's .s: 164 → 41.
- ud (1.18 against 1.10): ludcmp's `a[k][i]` costs imul + lea + lea + load; legalizeMid now folds a static object's
  address through a chain of inbounds sums (daa8e7d): imul + lea + load with `[r15 + r13 + 4324]`.
- sieve: our .s and main's differ only in layout (mix32, unused after inlining, comes first in ours). Experiment on uu
  (`various/mid4-experiments/`): main's sieve.so, ours, and ours with the sieve function moved first, assembled and
  linked the way tools/bench does, timed together (timed.sh, CPU 15, 3 rounds): **411, 590, 412 ms** (clang 268).
  The 1.45× is the x86-64 emitter's code layout (it aligns functions, not loop headers); a finding for 4b, out of
  4a's scope.
- Tests: opt.test.ts "gvn: a load is forwarded past stores to other objects, not past one that may touch it; narrow
  stores extend" (fails when mayAlias always answers no, as do the LICM and random tests); packages/mid 39, apps/c
  173, apps/wasm 262; real-world natively on the laptop: CoreMark 5/5, cJSON 22/22, zlib 7/7, SQLite 4/4, Lua 8/8,
  QuickJS 8/8, Embench 19/19.
- Csmith on 1f2ac98 (mid4-cs2, native): `csmith: 200 generated, 33 discarded, 167 agreed, 0 differed, 0 UBError, 0
  crashed, 0 refused, 0 timed out` and `200 generated, 31 discarded, 169 agreed, 0 differed, …`.
- Started on uu: kernel timing (mid4-k3) and real-world timing (mid4-p2) of b78acc7, and the gate.

### Why
- A select is right for an unpredictable branch whose result the loop does not carry (quicksort's pivot), wrong for a
  carried one; without profiles, the loop structure is the signal LLVM uses too.

### What worked
- The layout experiment: one variant of the assembler text settled the question in one timed run.

### What didn't work
- N/A

### What I learned
- Main's sieve and ours run the same instructions; 45 % of time came from where the emitter put them.

### What was tricky to build
- GVN's scoped tables: a store must overwrite the entry for its address, and the parent's entry must come back when
  the walk leaves the child; an undo log per frame does both.

### What warrants a second pair of eyes
- `carried` uses block order as reverse postorder (simplifyCfg lays blocks out so); a join whose back edge is not
  recognized still gets selects, which is only a cost.

### What should be done in the future
- Phase 4b: align loop headers in the x86-64 emitter (sieve), and a register allocator that coalesces a loop
  parameter with its next value (quicksort's `mov r14, rbp` on the back edge).

### Code review instructions
- `git show daa8e7d b78acc7`; `packages/mid/src/opt/gvn.ts`.

### Technical details
- The experiment: `ssh uu 'cat ~/ctk-uu/results/exp-sieve/run.md'`; the variant is `various/mid4-experiments/
  sieve-ctkc-reordered.s`.

## Step 7: Kernels at main's geomean; copy expansion; matmul's duplicated address; gates and Csmith of b78acc7/7fae091

The kernel timing of b78acc7 (mid4-k3) put ctk-c at main's geometric mean for the first time: **1.185 against
main's 1.188** in the same run (ours 1.147). Two kernels stayed more than 10 % behind main: sieve (2.30 against 1.61,
the emitter's layout, Step 6) and matmul (1.64 against 1.48). matmul's cause was mine: daa8e7d's chain fold built
`row + col` anew for every access, so `C[i][j] += …` computed C[i][j]'s address twice. 8f9239e shares the sum per
block; matmul's loops are now main's instruction for instruction. 7fae091 adds CTK-014's copy expansion on mid.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** close the remaining >10 % gaps; copy expansion is in the brief as "beyond target".
**Inferred user intent:** ctk-c at least as fast as main, everywhere it can be.
**Commit (code):** 7fae091 — "small constant-size copies as loads and stores (CTK-014's inlineCopy, on mid)";
8f9239e — "legalizeMid shares a folded address sum per block"

### What I did
- mid4-k3 (b78acc7, 3 rounds, 3793–3794 MHz), ctkc / ctkc-main against clang: fib 1.28/1.21, sieve 2.30/1.61,
  matmul 1.64/1.48, nbody 1.20/1.20, mandelbrot 1.06/1.06, fannkuch 1.04/1.09, sha256 1.13/1.13, chacha20 1.30/1.33,
  crc32 1.00/1.00, quicksort 1.04/0.99, xorshift64 1.00/1.00, jacobi2d 1.37/1.57, binary_trees 0.68/1.01; geometric
  means **1.185 / 1.188** (ours 1.147).
- matmul: our inner loop had 10 instructions per element against main's 9: `lea esi, [rdi + rsi]` for the store
  after `lea r10d, [rdi + rsi]` for the load of the same C[i][j]. legalize.ts now keys the sum by block and indices.
  Our unrolled loop after the change: `mov rsi, rdx; shl esi, 3; lea r9d, [rdi + rsi]; lea esi, [r8 + rsi]; movaps;
  mulsd …[r15 + rsi + 525320]; addsd …[r15 + r9 + 1049616]; movsd [r15 + r9 + 1049616]; lea edx, [rdx + 1]` (main's
  has the object's address in the register instead of the displacement).
- Copy expansion (simplify.ts `copy`): `memory.copy` of a constant n ≤ 32 bytes as loads of 8/4/2/1 bytes, then the
  stores; only with OptOptions.memoryUB. Test: overlapping and disjoint ranges against the interpreter, and the copy
  kept without memoryUB; it fails when each store follows its load.
- Gates: b78acc7 `gate full: PASS: 35 jobs on uu, bling, 85 records, 433865 passed, 9314 skipped; 6 min 18 s; tree
  f9a72405384b (HEAD b78acc7)`; 7fae091 `gate full: PASS: 35 jobs on uu, bling, 85 records, 433867 passed, 9314
  skipped; 8 min 45 s; tree c4428bb99cb0 (HEAD 7fae091)` (records in various/mid4-baselines/).
- Csmith on 7fae091 (mid4-cs3, native, seeds 42000–42399): `csmith: 200 generated, 39 discarded, 161 agreed, 0
  differed, 0 UBError, 0 crashed, 0 refused, 0 timed out` and `200 generated, 31 discarded, 169 agreed, 0 differed, …`.
- Local on 8f9239e: packages/mid 40, apps/wasm 262, apps/c 173; natively CoreMark 5/5, Embench 19/19, cJSON 22/22,
  zlib 7/7, SQLite 4/4, Lua 8/8, QuickJS 8/8.
- Stopped two timing runs on uu that newer commits superseded, by process group (`kill -TERM -- -PGID` on the
  setsid'd job and its parent): mid4-p2 (b78acc7) and mid4-p3 (7fae091, still waiting for the CPU). Started on
  8f9239e: mid4-k5 (kernels), mid4-p4 (programs), mid4-cs4 (Csmith, seeds 43000–43399) and the gate.

### Why
- One address for a load and its store is what GVN would have given if legalizeMid's sums ran before it; sharing them
  in legalizeMid is the local form of the same thing.

### What worked
- Comparing the two .s files loop by loop: the extra lea was the only difference.

### What didn't work
- N/A

### What I learned
- A legalization that creates values after the optimizer has run must do its own value numbering.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The copy expansion trusts memoryUB: a copy that would trap in Wasm may write part of its destination first.

### What should be done in the future
- N/A

### Code review instructions
- `git show 7fae091 8f9239e`.

### Technical details
- `node --conditions=ctk-source --stack-size=4000 scripts/17-ctkc-asm.ts apps/wasm/bench/src/matmul.c matmul`
  against `~/ctk-uu/mid3-main-bench/ctkc/matmul.s` on uu.

## Step 8: Functions nothing reaches are removed (sieve back at main's speed); final timing, gate and Csmith

The kernel timing of 7fae091 (mid4-k4) still had sieve at 2.15 against main's 1.45 and ctk-c's geometric mean at
1.192 against main's 1.174: sieve alone, 1.03 of the 1.015 ratio. Step 6's experiment had shown the cause, the
kernel's address; what put it there was `mix32`, a static function every call of which had been inlined, still
emitted first. main's tree inliner ran before lowering chose the functions to emit, so it never emitted such
functions. e3ab251 removes the functions nothing reaches after the optimizer (opt/dead.ts). On the final tree
(e3ab251, test fix 3e6de43): kernels **1.181 against main's 1.181** in the same run, programs **1.526** (main 1.922),
no benchmark more than 10 % behind main; gate PASS; Csmith 343 agreed, 0 differed.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** close the last >10 % gap (sieve) if it is ours to close; final measurements.
**Inferred user intent:** ctk-c on mid at least as fast as main, proven with the agreed gates.
**Commit (code):** e3ab251 — "functions nothing reaches after inlining are removed"; 3e6de43 — "apps/c's volatile test
type-checks"

### What I did
- opt/dead.ts `removeDeadFunctions(module, ir)` (roots: exported functions, `ref.func` in segments and constant
  expressions, start; live: what a live function calls or takes the address of; the rest removed and everything
  renumbered: function section, exports, segments, names, start, meta.fnNames/funcTypes, each function's
  meta.index, calls, func.addr). ctk-c runs it after optimizeMid. Test in opt.test.ts; it fails when calls are not
  renumbered.
- Four apps/c lowering tests looked up a function the optimizer now inlines and removes (`TypeError: module has no
  function 'f'`); they inspect the lowering (`optimize: false`), and the volatile test also checks main after inlining
  (2 volatile loads, 2 volatile stores).
- The first gate on e3ab251 failed: `[4 s] uu FAIL test/apps/c (2 s): … the runner wrote no records`, its log:
  `test/compile.test.ts(331,53): error TS2345: Argument of type 'string' is not assignable to parameter of type
  'OpNames<…>'` (I had run the tests, not tsc). Fixed in 3e6de43; record kept as gate-e3ab251-fail.out.
- Stopped the timing runs of 8f9239e (mid4-k5 in its first round, mid4-p4 waiting) by process group: e3ab251 moves
  every program's code.
- Final kernels (mid4-k6, e3ab251, 3 rounds, 3792–3793 MHz), ctkc / ctkc-main / ours against clang: fib 1.24/1.17/1.14,
  sieve 1.57/1.58/1.50, matmul 1.46/1.45/1.34, nbody 1.20/1.20/1.30, mandelbrot 1.06/1.06/0.99, fannkuch
  1.04/1.09/0.98, sha256 1.13/1.13/1.17, chacha20 1.30/1.33/1.27, crc32 1.00/1.00/1.00, quicksort 1.07/0.98/0.97,
  xorshift64 1.00/1.00/0.96, jacobi2d 1.48/1.57/1.34, binary_trees 0.99/1.00/0.92; geometric means **1.181 / 1.181 /
  1.131**.
- Final programs (mid4-p5, e3ab251, 2 rounds, 3791–3793 MHz), ctkc against clang (main's mid4-main-programs): coremark
  1.59 (1.62), aha-mont64 0.60 (0.73), crc32 1.00 (1.03), cubic 2.76 (5.51), edn 1.49 (1.70), huffbench 1.49 (1.87),
  matmult-int 2.94 (2.91), minver 1.30 (1.32), nbody 1.33 (1.39), nettle-aes 1.48 (1.58), nettle-sha256 1.17 (1.36),
  nsichneu 1.86 (4.84), picojpeg 2.11 (2.64), qrduino 1.50 (1.85), sglib 1.53 (1.87), slre 1.26 (1.65), st 1.77
  (1.85), statemate 1.30 (1.58), ud 1.15 (1.10), wikisort 3.98 (12.01), zbench 1.16 (1.34); geometric mean **1.526**
  (main 1.922, phase 3 2.051).
- Gate on 3e6de43: `gate full: PASS: 35 jobs on uu, bling, 85 records, 433869 passed, 9314 skipped; 8 min 17 s; tree
  898ed9c877b8 (HEAD 3e6de43 + changes)` (the changes: untracked records in this ticket). Gate on 8f9239e: `PASS: 35
  jobs …, 433867 passed, 9314 skipped; 6 min 42 s`.
- Csmith (native, two parts of 200): 8f9239e (mid4-cs4, seeds 43000–43399) 166 + 167 agreed, 0 differed; e3ab251
  (mid4-cs5, seeds 44000–44399): `csmith: 200 generated, 24 discarded, 176 agreed, 0 differed, 0 UBError, 0 crashed,
  0 refused, 0 timed out` and `200 generated, 33 discarded, 167 agreed, 0 differed, …`.
- Local on e3ab251: packages/mid 41, apps/c 173, apps/wasm 262; natively CoreMark 5/5, Embench 19/19, cJSON 22/22,
  zlib 7/7, SQLite 4/4, Lua 8/8, QuickJS 8/8.

### Why
- Restoring what main did (not emitting what inlining made dead) is in 4a's brief; loop alignment in the emitter, the
  general fix for layout luck, is the backend's.

### What worked
- sieve 2.15 → 1.57 with no change to its code.

### What didn't work
- My first e3ab251 gate, as above.

### What I learned
- Two of this phase's slowdowns (sieve; matmul's extra lea) were not in the passes' code but around them: where
  functions land and what legalization adds after the optimizer.

### What was tricky to build
- Renumbering: function indices live in five places outside the IR's calls (module description, meta, per-function
  meta.index the x86-64 backend matches on, func.addr's attrs, names).

### What warrants a second pair of eyes
- A program that reaches a function only through something other than calls, func.addr, exports, segments and start
  would lose it; ctk-c has no other way.
- huffbench went from 1.24 (1f2ac98) to 1.49 (e3ab251), still ahead of main's 1.87; the likeliest cause is Step 6's
  rule that keeps loop-carried selects as branches. Not chased.

### What should be done in the future
- Phase 4b: loop-header alignment in the x86-64 emitter; quicksort (1.07 against 0.98): `(j - 1) + 1` folds to the
  loop's previous j, so both are live at the exit and the back edge copies (LCSSA-aware reassociation or LSR), and
  main walked the partition's pointers across the outer loop; fib (1.24 against 1.17): prologue on the leaf path.

### Code review instructions
- `git show e3ab251 3e6de43`; `packages/mid/src/opt/dead.ts`; `packages/mid/test/opt.test.ts` ("dead functions").

### Technical details
- Records: various/mid4-timing/mid4-k4.*, mid4-k6.*, mid4-p5.*; various/mid4-baselines/gate-8f9239e.*,
  gate-e3ab251-fail.out, gate-3e6de43.*; various/mid4-csmith/summary-43*.json, summary-44*.json and logs.
