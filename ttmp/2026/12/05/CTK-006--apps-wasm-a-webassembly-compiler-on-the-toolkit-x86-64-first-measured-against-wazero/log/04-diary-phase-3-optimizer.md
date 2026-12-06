---
Title: 'Diary: phase 3 optimizer'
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
Summary: "Phase 3 of CTK-006: making the generated code faster: bounds-check optimization on the IR (merge, dominance, loop versioning), address folding with ranges, load folding, LICM, spilling; measured on the full table"
LastUpdated: 2026-12-05T22:49:20.791226332-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 3 optimizer

The diary of phase 3 of CTK-006 (making `apps/wasm`'s generated code faster), kept by the phase 3 agent in the
worktree `compiler-toolkit-wt/phase3`, branch `ctk-006/phase3` (from `ctk-006/wasm` at `d477c00`). Steps are in
chronological order. The main agent's diary is `01-diary.md`; phase 2's backend diary is `03-diary-x86-64-backend.md`.

## Step 1: The task, the baseline listings, and the plan

I read the design doc, the ABI reference, the backend diary (Steps 1 and 7–9), the main diary's Step 4, the app and
bench READMEs, `AGENTS.md`, sections 3–6, 8, 10 and 11 of the phase 2 report, CTK-007's design §4.2 (the merge rule),
and the code of `src/backend/` (legalize, compile, common/, x64/) and of the toolkit's `std/` (graph, passes) and IR
mutations. I built the benchmarks (`node apps/wasm/bench/build.ts`, `npm run bench:build`), kept the phase 2 `.s`
files as the baseline, and wrote a script that counts the instructions of every innermost loop of a `.s` file.

### Prompt Context
**User prompts (verbatim), as relayed by the coordinator:**
1. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"
2. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"
3. "make sure the subagents keep diaries as well."
4. Asked whether to do phase 3 first, RV32 first or both: "Both in parallel (Recommended)".

**Assistant interpretation:** I am the phase 3 agent. Bring `ours` and `ours-checked` as close to native as possible,
measured on the full table. Required: bounds-check optimization as passes on the wasm IR around the `mem.check`
legalization (merge checks of one base with constant offsets, remove dominated checks, hoist checks out of loops with
versioning), so that the RV32 backend gets them too; `memsize` in a register in x86-64's checked build. Then, by
expected gain: loop-invariant code motion, load folding into arithmetic, folding clang's `i32.add` offsets into
addresses where a range analysis proves no wrap; spilling (shared slots for loop parameters, splitting, spill
choice). Every IR pass must keep the spec suite passing on the interpreter (through the runner's `--legalize`
mechanism); `tk.std.verifySSA` behind a `compileWasm` option, on in tests; after each change the native spec suite in
both modes, `npm test` and the benchmark checksums.
**Inferred user intent:** The speed of the result, on both targets, without giving up exactness.
**Commit (code):** N/A (reading and planning)

### What I did
- `node apps/wasm/bench/build.ts` (5 s, all self-tests ok), `npm run bench:build` (1.2 s); copied
  `bench/out/ours{,-checked}/*.s` to my scratch directory as the baseline.
- `scripts/07-hot-loops.ts`: cuts each function of a `.s` file into blocks (labels, branches), finds natural loops
  with `tk.std.loops` on that graph, and prints every innermost loop with its instruction count, linear-memory
  accesses (`[r15 …]`), stack accesses, bounds checks (`ja …trap5`), register moves and `lea`s; given two
  directories it prints them side by side. (A first version matched labels with backward branches and missed
  chacha20's double round, whose back-edge block is laid out after the loop's exit.)

### Why
- The instruction counts of the hot loops do not depend on the machine's noise; every change below records them.

### What worked
- The baseline (phase 2's code at `d477c00`), plain | checked, the loops that matter:

| benchmark | loop | plain | checked |
|---|---|---|---|
| jacobi2d | stencil (5 accesses) | 19 (mem 5, lea 7) | 34 (5 checks) |
| matmul | i-k-j inner, unrolled ×2 | 17 (mem 6, lea 5) | 35 (6 checks) |
| nbody | advance, pair loop | 69 (mem 16, moves 12) | 117 (16 checks) |
| sieve | marking / counting | 15 (mem 4) | 27 (4 checks) |
| fannkuch | flip loop | 12 (mem 4) | 24 (4 checks) |
| chacha20 | double round | 157 (stack 39, moves 18) | 157 |
| sha256 | rounds | 51 (moves 18), 32 (mem 4) | 58, 44 |
| crc32 | byte loop | 21 (mem 4, lea 5) | 33 (4 checks) |
| mandelbrot | iteration | 38 (moves 8) | 38 |
| xorshift64 | step | 33 (moves 8) | 33 |

### What didn't work
- My first loop finder (a label and a later branch back to it) reported a 225-instruction "loop" in binary_trees
  and missed chacha20's 157-instruction double round: layout puts that loop's back-edge block (a split edge with
  copies) after the function's exit blocks, so the loop is not one textual range. Replaced by natural loops.

### What I learned
- The trap-ordering and wrapping rules decide the bounds-check design (details below). A check of the wrapped sum
  `x + c` proves nothing about `x`, and a check of `x` against `memsize - max(c)` is stronger than the checks it
  replaces: when `x + c` wraps to a small address, Wasm accesses it legally, and the merged check would trap. So a
  merged check needs an exact slow path, as CTK-007's design says ("two conditions").
- In the checked build every access is still followed by the guard region on x86-64, but the interpreter's load and
  store evals check bounds themselves, so the spec suite on the interpreter cannot see a wrongly removed check. A
  "strict" mode is needed in which an access that no check covered fails differently from a trap.
- jacobi2d's stencil loop shows clang's address shape: `%65 = i32.add %91, %64` (outer-loop base plus inner
  induction variable), then five `i32.add %65, K` with K from 1032 to 2102280. crc32's loop counts a negative index
  up to 0 (`i + 17409` wraps as u32), so a fold there needs signed ranges and sign-extended registers; skipped.

### What was tricky to build
- N/A (reading).

### What warrants a second pair of eyes
- The plan's semantics below, before code depends on it.

### What should be done in the future
- See the plan.

### Code review instructions
- `node --conditions=ctk-source ttmp/.../scripts/07-hot-loops.ts DIR_A DIR_B`.

### Technical details
The plan, in the order I expect gains:

1. **Infrastructure.** `compileWasm({ verify })` runs `tk.std.verifySSA` after translation, after every IR pass and
   on the selected machine IR; the tests turn it on. A strict interpreter mode for bounds-legalized modules. IR
   passes in `src/opt/`, registered by name so that `npm run spec -- --legalize bounds,checks` runs them.
2. **Bounds checks (both targets).** Two new ops of the wasm IR, each with an `eval`:
   - `mem.checks(p) {items: [[c, end], …]}`: exactly the checks `mem.check(i32.add(p, c))` with `offset + bytes =
     end`, all at once. Fast path: `u32(p) + max(c + end) <= memsize` implies all of them (no wrap, as memsize <=
     2^32); else an out-of-line exact test of each member.
   - `mem.inbounds(p) {end}`: 1 if `u32(p) + end <= memsize`, else 0 (the test of a versioned loop).
   - **Merge** within a block: the checks of one base `p` with constant offsets `c` in [0, 2^31), between which no
     side effect or other trap can happen (stores, calls, global.set, memory and table ops, trapping arithmetic),
     become one `mem.checks` at the first one's place. Trapping earlier is not observable then.
   - **Dominance:** a check is removed when a dominating check covers it: facts are (base, c, end) per member, and
     (p, c, E) covers (p, c', e') if c <= c' and (c' - c) + e' <= E (exact, also under wrapping). Valid across
     stores and calls because memory never shrinks.
   - **Loop versioning** of innermost loops: each check's address is decomposed into a loop-invariant base and a part
     with a constant unsigned range (induction variables with a known trip count, constants, `and`, shifts); the
     preheader tests `mem.inbounds` per base and branches to a copy of the loop without those checks or to the
     original.
   - x86-64: `memsize` in r14 in functions with checks in loops (r14 removed from the allocatable set there, reloaded
     after calls).
3. **Ranges and address folding (both builds, x86-64).** An unsigned interval analysis with induction variables;
   the selector folds `i32.add(x, c)` and `i32.shl(y, 1..3)` into `[r15 + y*s + c + off]` where the range proves no
   wrap.
4. **Load folding** into `addsd`/`mulsd`/integer ALU ops with a single-use load in the same block.
5. **LICM** of pure ops; **spilling** (a shared slot for a loop parameter and its back-edge argument, better spill
   choice, splitting).

## Step 2: Bounds checks on the IR: merge, dominance, loop versioning; memsize in r14

The required change (gap 1), as passes on the wasm IR that both targets can run. Two new ops of the wasm IR, each
with an `eval`: `mem.checks(p) {items: [[c, end], …]}` (exactly the checks of `p + c` for `end` bytes, at once) and
`mem.inbounds(p) {end}` (1 if `u32(p) + end <= memsize`). Three passes in `src/opt/checks.ts`, run after the
`boundsChecks` legalization in the checked build: merge-checks, dominated-checks, version-loops, then
dominated-checks again. A range analysis (`src/opt/ranges.ts`, unsigned intervals with induction variables) and loop
copying (`src/opt/clone.ts`) serve version-loops. On x86-64 the new ops are selected and emitted, and functions with
checks in loops keep `memsize` in r14 when that does not cost more spill code than it saves. In the checked build the
fast versions of the hot loops now have no checks: jacobi2d's stencil 34 → 19 instructions and matmul's inner loop
35 → 17, the plain build's counts. The plain build's `.s` files are byte-identical to phase 2's.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Gap 1: merge checks of one base, remove dominated checks, hoist checks out of loops
with versioning, memsize in a register on x86-64; every IR pass kept executable and checked on the interpreter.
**Inferred user intent:** The checked build close to the plain one, on both targets, exactly as safe.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- **Strict interpreter mode.** `boundsChecks` sets `module.meta.boundsChecked`; `Instance.strictBounds` follows it,
  and loads and stores (`accessEa` in `ir.ts`) then throw a plain `Error` ("out-of-bounds access at A (N bytes)
  that no mem.check covered") instead of a Wasm trap when they find an access out of bounds. A check that a pass
  removed wrongly fails the spec suite instead of trapping at the access as if nothing happened.
- **Ops.** `mem.checks` items are `[c, end]` with `c < 2^31` and `c + end < 2^31` (merge-checks keeps to that);
  its eval checks each member as `mem.check` does (address `(p + c) | 0`, wrapped as `i32.add` wraps).
  `mem.inbounds` has effect `read` (it reads the memory size, which grows).
- **merge-checks:** per block, checks are grouped by base (`splitAddress` peels `i32.add`/`i32.const` chains, the
  constant modulo 2^32) until a barrier: anything that is not pure, not a check and not a read (loads, `global.get`,
  `memory.size`, `mem.inbounds`). A group of two or more becomes one `mem.checks` at the place of the first,
  with the minimal set of items.
- **dominated-checks:** a walk of the dominator tree with scoped facts per base; a check whose items are all covered
  is erased, a `mem.checks` with some covered items is trimmed.
- **version-loops:** for each innermost loop (each at most once), every check whose address decomposes into a
  loop-invariant base plus a part with a known range `[lo, hi]` is hoisted: the preheader (made when missing) tests
  `mem.inbounds(base, hi + end)` per base, and-ed, and branches to a copy of the loop without those checks or to the
  original loop. Values of the loop used after it become parameters of its single exit block (`cloneLoop`); loops
  with several exits and such values are not versioned.
- **ranges.ts:** induction variables from the latch test (`ne`, `lt_u`/`le_u` up, `gt_u`/`ge_u` down, signed tests
  while the values stay below 2^31, the count-down `gt_s -1`), trip counts, derived induction variables, transfer
  functions for i32 arithmetic, masks, shifts, small loads, comparisons; widening after 3 changes; at most 20 rounds.
- **Pipeline.** `compileWasm(bytes, { checked, opt, verify })`: `opt` (default on) runs `checkOpt` after
  `boundsChecks`; `verify` runs `tk.std.verifySSA` after translation, after each IR pass and on the selected machine
  IR. The native spec runner verifies by default (`--no-verify`, `--no-opt` turn them off); `test/native.test.ts`
  and `test/checks.test.ts` pass `verify: true`. `LEGALIZATIONS.checks` in `backend/legalize.ts` lets the
  interpreter run them: `npm run spec -- --legalize bounds,checks`.
- **x86-64.** Machine ops `memchecks`, `inbounds`, `brinb` (a branch on `mem.inbounds`, fused by the selector):
  - `memchecks`: `lea r11, [p + max(c + end)]; cmp r11, MEMSIZE; ja <slow>_cold` and a label after it; the slow
    path, after the function's blocks, tests each member exactly (`lea r11d, [p + c]` wraps as `i32.add` does,
    then `lea r11, [r11 + end]`), jumps to the trap, else back.
  - `inbounds`: `lea; cmp; setbe; movzx`; `brinb`: `lea; cmp; jbe`.
  - `emitFunction(…, { pinMemsize })` (x64 only, a new optional parameter): r14 holds `memsize`, is saved, loaded
    after the prologue and after every call (`call`, `calli`, `callr`, `rtcall`: the callee may grow memory), and
    is not allocatable (`pinnedTarget` in `module.ts`). `module.ts` pins it when the function has checks in loops
    and `pinPays(f)`: both allocations are tried on copies of the function, and the extra spill code (weighted 10
    per loop level) must be at most half the checks' weight.
- **Tests.** `test/checks.test.ts`: 11 functions (loops counting up to a bound, down, with `lt_u`, nested loops, a
  value used after a versioned loop, a masked table index, stores before an access out of bounds, checks of one
  base whose sums wrap) and 45 calls, run on the reference interpreter, on the interpreter after `bounds,checks`
  (strict, `verifySSA`), and natively in both builds through a generated spec script (`runScript` and
  `runScriptNative` take a `dir` now); plus six memory spec scripts on the interpreter with `bounds,checks`.
  `test/native.test.ts` adds `address`, `memory_copy`, `memory_fill` in the checked build.
- `scripts/08-check-counts.ts` (static counts of checks before and after `checkOpt` per benchmark);
  `scripts/07-hot-loops.ts` skips `_cold` slow paths and counts a merged check's `ja …_cold` as a check.

### Why
- Merging needs a span without barriers: a merged check traps at the first member's place, which is observable only
  if something between it and the member that fails could be seen (a store, a call, another kind of trap).
- Removing dominated checks is valid across stores and calls: memory never shrinks.
- Hoisting a check out of a loop without a copy would trap before the earlier iterations' stores; the copy keeps the
  original loop for the case the test fails, so the trap happens where it did.
- r14: a check with a register operand saves a load per check, but r14 is one of five callee-saved registers. Pinned
  unconditionally, chacha20's double round (no checks in it, but checks in other loops of the function) went from 157
  to 171 instructions (stack accesses 39 → 46) and nbody's pair loop from 117 to 137; with the cost test those
  functions keep r14 allocatable and the double round is 157 again.

### What worked
- `npm run check` clean. Interpreter, strict: `npm run spec -- --legalize bounds,checks`: v1 18830 passed, 0 failed;
  v2 27343 passed, 0 failed (also `--legalize bounds` alone, the same counts).
- `npm run spec:native`: v1 18830 passed, 0 failed, 1 refused with another message; v2 27343 passed, 0 failed, 2
  refused with another message (the known ones, as at the end of phase 2), 25.3 s. `npm run spec:native --
  --checked`: the same counts, 24.6 s. Both with `verifySSA` on every compile.
- `npm test`: 129 tests, 129 pass, in both modes (`TK_CHECKS=1`).
- `npm run bench:build`, then `scripts/06-quick-checksums.sh`: every benchmark's checksum equals native's in both
  builds.
- Mutation checks of the tests (each restored afterwards; `diff -q` against a copy): `mem.inbounds`'s eval always 1
  → the interpreter test fails with `Error: out-of-bounds access at 65536 (4 bytes) that no mem.check covered`;
  `barrier` always false (merging across stores) → the interpreter and native tests fail; `covers` loosened to
  `Math.abs(c - c0) + e <= E0 + 8` → both fail.
- Static checks per benchmark (`scripts/08-check-counts.ts`, before → after `checkOpt`): jacobi2d 20 → 6 check + 3
  checks + 4 inbounds; matmul 25 → 15 + 4 + 4; nbody 85 → 20 + 28 + 1; fannkuch 98 → 10 + 2; sha256 87 → 43 + 3 + 5;
  sieve 17 → 14 + 1; crc32 7 → 5 + 2 + 2; chacha20 29 → 6 + 3; quicksort 21 → 12 + 2; binary_trees 34 → 8 + 1.
- Hot loops of the checked build (`07-hot-loops.ts`; "checks" = check branches; versioned loops have a fast
  version and a slow one with merged checks; plain build for comparison):

| benchmark | loop | phase 2 checked | now: fast version | now: slow version | plain |
|---|---|---|---|---|---|
| jacobi2d | stencil (×2 sweeps) | 34 (5 checks) | 19 (0) | 22 (1) | 19 |
| jacobi2d | copy-back | 29 (4) | 17 (0) | 20 (1) | |
| matmul | inner, unrolled ×2 | 35 (6) | 17 (0) | 29 (4) | 17 |
| matmul | second inner | 29 (4) | 17 (0) | 20 (1) | |
| sha256 | message schedule | 44 (4) | 32 (0) | 35 (1) | 32 |
| sha256 | rounds | 58 (2) | 51 (0) | 57 (2) | 51 |
| crc32 | byte loop | 33 (4) | 24 (1) | 30 (3) | 21 |
| nbody | pair loop | 117 (16) | 81 (4) | 90 (7) | 69 |
| quicksort | partition loops | 30 (3), 43 (4) | 24 (1), 34 (1) (not versioned) | | |
| chacha20 | load / store loops | 37 (6), 43 (4) | 31 (4), 34 (1) (not versioned) | | |
| sieve | marking | 27 (4) | 21 (2) (not versioned) | | 15 |
| fannkuch | flip | 24 (4) | 18 (2) (not versioned) | | 12 |
| binary_trees | tree walks | 13–16 (1) | 10–13 (0) | | |

### What didn't work
- A scratch script outside the repository could not import the toolkit: `Error [ERR_MODULE_NOT_FOUND]: Cannot find
  package '@go-go-golems/compiler-toolkit' imported from
  /tmp/claude-1000/s/143966256292/scratchpad/t/checks.ts`. Moved it into the ticket's `scripts/08-check-counts.ts`
  with relative imports into `apps/wasm/src`.
- The first run of `test/checks.test.ts` failed at module load: `CompileError [MalformedError]: section size
  mismatch` (`binary.ts:420`, from `compile` at `checks.test.ts:131`). My `loop()` helper returned nested arrays
  (`[I.loop(), ...body, I.end]` with `I.loop()` itself an array), so the builder counted elements, not bytes. Fixed
  by flattening.
- `npm test` then failed one RV32 test: `✖ every op of wasm-rv32 is legal, or legalized by a pass` with `actual: [
  'mem.checks', 'mem.inbounds' ], expected: []` (`test/rv32-legalize.test.ts:184`). wasm-rv32 extends the wasm IR,
  so it inherits the new ops, and `LEGAL_OPS` (`src/rv32/legalize.ts`, not mine to change) does not list them. The
  RV32 pipeline does not run `checkOpt`, so they never reach it; `opt/checks.ts` exports `CHECK_OPT_OPS` and the
  test excludes them, with a comment. The RV32 merge lists them in `LEGAL_OPS` when it runs the passes (both are
  i32-only).
- The first r14 pinning (unconditional) made chacha20's double round and nbody's pair loop worse (see "Why").
- While writing the count-down case I found two holes in the range code, fixed before the first run: `i32.add x, -4`
  (a constant ≥ 2^31) gave no range, so loops counting down by adding a negative constant were never versioned;
  and `decompose` added the two parts' upper bounds without checking that the sum stays below 2^32.

### What I learned
- `Module.clone()` copies values with their attributes and side tables (`ALL_ATTRS`) but not `tk.regs`, the
  precolored registers of the machine IR: a copied machine function loses them. `pinPays` copies them by position
  (`cloneFn` in `x64/module.ts`). A toolkit need, not changed here.
- Why some loops are not versioned: sieve's marking loop steps by `i` (not a constant), fannkuch's flip loop has two
  induction variables meeting each other (the latch test compares two loop values), quicksort's partition loops
  likewise; nbody's pair loop keeps 4 and 7 checks (to be looked at: the accesses of `bodies[i]` and `bodies[j]` in
  a loop whose bound is the invariant `n`).

### What was tricky to build
- The wrapping rules. A merged check's fast test adds the largest `c + end` to the 64-bit zero-extended base, which
  implies every member only when no member's `p + c` wraps; when it does wrap, Wasm accesses a low, legal address,
  so the slow path must recompute each member's address with a 32-bit `lea r11d` exactly as `i32.add` wraps.
- Loop copying with values used after the loop: they become parameters of the exit block, and every edge into it
  (from either version) passes its own copy; uses inside the copy must not be redirected.

### What warrants a second pair of eyes
- `barrier` in `opt/checks.ts`: everything that is not pure, not a check and not a read. Anything that can trap
  differently (division, conversions, `unreachable`, calls) must be a barrier; pure ops that trap must not be marked
  pure in the IR.
- `inductionRange` in `opt/ranges.ts` for signed latch tests and the `ne` case (the step must divide the distance,
  else the loop wraps around).

### What should be done in the future
- Versioning for loops whose bound is another loop value (fannkuch, quicksort) with a test of both ends; nbody's
  remaining checks.
- Timing of this change: next step.

### Code review instructions
- Start with `src/opt/checks.ts` (the three passes and their header), then `src/opt/ranges.ts`, `src/opt/clone.ts`,
  the two ops in `src/ir.ts`, the `memchecks`/`inbounds`/`brinb` cases and the r14 pinning in `src/backend/x64/emit.ts`
  and `module.ts`.
- Validate: `npm run spec -- --legalize bounds,checks`, `npm run spec:native -- --checked`, `npm test`,
  `node --conditions=ctk-source --test test/checks.test.ts`.

### Technical details
- Interface additions, for the RV32 merge: wasm IR ops `mem.checks {items}` and `mem.inbounds {end}`;
  `module.meta.boundsChecked` and `Instance.strictBounds`; `LEGALIZATIONS.checks`; `opt/index.ts` exports
  `checkOpt`, `CHECK_OPT_OPS`, the passes, `analyzeRanges`, `splitAddress`; `compileWasm` options `opt`, `verify`;
  `RunOptions.dir`, `NativeOptions.dir/verify/opt`. No change to `common/` or to the `Target` interface.
- The interpreter's evals: `mem.checks` checks each member at `(p + c) | 0` with `ea` (offset 0, `end` bytes);
  `mem.inbounds` returns `(p >>> 0) + end <= size`.

## Step 3: The table at 566774e: checked 1.30× native (phase 2's checked code 1.44× in the same session), but noisy

The full table at 566774e, with phase 2's objects (`d477c00`, kept in my scratch directory) as two extra engines
`p2` and `p2-checked` so that the change is compared within one session. The plain build's code is byte-identical to
phase 2's, so `ours` against `p2` measures the noise of the session itself: it is large (sieve 1.86 against 1.26,
mandelbrot 1.04 against 0.61, sha256 1.68 against 1.30, for the same bytes). The checked build's gain shows on the
benchmarks whose loops were versioned (jacobi2d 2.69 against 4.42, matmul 2.42 against 4.05, nbody 1.36 against
1.94); the geometric means (checked 1.30 against 1.44) are not a decision at this noise level, so alternating runs
follow (Step 5).

### Evidence and commits
- Command, under the timing marker (`echo "$$ $(date +%T) ctk-006 phase3: full table at 566774e (bounds checks)"
  > ~/.cache/ctk-timing.active`, removed by the same command at the end): `node apps/wasm/bench/run.ts --no-build
  --engines native,native-novec,wazero-compiler --extra ours=apps/wasm/bench/out/ours --extra
  ours-checked=apps/wasm/bench/out/ours-checked --extra p2=<scratch>/base/ours --extra
  p2-checked=<scratch>/base/ours-checked`, 23:16:23–23:30:44, exit status 0, all checksums agree. Results:
  `bench/results/2026-12-05-f-5.{json,md}`.
- Load: `uptime` at the start 6.94, 4.55, 3.18, with `node … src/spec/main.ts --rv32` at 122 % CPU on `ps` (the
  coordinator's); at the end 2.13, 2.40, 2.69. Before the start (23:13:46) another agent's `node tests/golden/check.ts`
  ran at 126 %, and node test runs (no marker; they are not timing sessions) came and went during the session.
- The coordinator reported afterwards that its `npm run spec:rv32` (in `compiler-toolkit-wt/wasm`) ran
  23:16:19–23:16:28, overlapping the first seconds of this table: fib (the first benchmark) can be affected; fib's
  code is the same in all four of our builds, and its row (0.83, 0.83, 0.87, 0.83) does not depend on this change.

| geomean vs native | native-novec | wazero-compiler | ours | ours-checked | p2 | p2-checked |
|---|---:|---:|---:|---:|---:|---:|
| | 1.09 | 2.24 | 1.27 | 1.30 | 1.20 | 1.44 |

| vs native | jacobi2d | matmul | nbody | sha256 | sieve | crc32 | fannkuch | chacha20 | binary_trees |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ours-checked | 2.69 | 2.42 | 1.36 | 1.27 | 1.34 | 1.52 | 1.11 | 1.37 | 1.31 |
| p2-checked | 4.42 | 4.05 | 1.94 | 1.46 | 1.47 | 1.53 | 1.22 | 1.49 | 1.04 |

### Noteworthy decisions or failures
- The noise of identical code (up to 1.7× on single rows; `ours`/`p2` 1.06 in the geometric mean) is larger than
  most of the changes I am measuring. From here on, a change is decided by `scripts/09-ab.ts`: R rounds, each timing
  every build once per benchmark, the order of the builds reversed every other round, the median over rounds.
- binary_trees checked 1.31 against 1.04 is the one row against the change; its versioned loops are short (tree
  walks), so the preheader test and the copy may cost more than they save. To be checked in the alternating runs.

### Remaining requirements and next action
- Alternating runs (checked: p2-checked against 566774e) together with the next change (address folding).

## Step 4: Address folding where ranges prove no wrap (x86-64 selection, both builds)

Gap 2's first part. The selector folds an access's index arithmetic into its address, `[r15 + y*s + k + offset]`,
when the range analysis proves the arithmetic does not wrap: the constant add of `i32.add x, k` (a 32-bit `leai`)
and then a shift `i32.shl y, 1..3`. Bounds checks fold the same way (`memcheck`, `memchecks`, `inbounds`, `brinb`
take `disp` and `scale`). jacobi2d's stencil loop goes from 19 to 14 instructions, matmul's inner loops from 17 to 15
and 14, crc32's byte loop from 21 to 17; the checked build follows (its fast versions are the plain loops).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Gap 2: fold clang's `i32.add` offsets into the address, only where a range analysis
proves the add does not wrap; explain the wrapping issue in the diary.
**Inferred user intent:** Fewer instructions in the hot loops of both builds, without giving up exactness.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- `x64/select.ts`: the `op()` wrapper records, for each lowered value, the wasm value its case returned (`SRC`, a
  WeakMap); `rangeOf(x)` runs `analyzeRanges` on that value's wasm function once (cached per function) and returns the
  wasm value's range. `memOperand(b, p, offset)` returns `{index, scale, disp}`:
  - p is a 32-bit `leai {disp: k}` (k taken as a signed 32-bit number) whose operand x has a range with
    `lo + k >= 0` and `hi + k < 2^32`, and `k + offset` fits a displacement → index x, disp k;
  - then, if the index is a `shifti shl s` (s in 1..3) of y with `hi(y)·2^s < 2^32` and
    `lo(y)·2^s + disp >= 0`, `hi(y)·2^s + disp < 2^32` → index y, scale 2^s.
  `load` and `store` take a `scale` attribute; the emitter prints `[r15 + index*scale ± disp]`.
- Checks: `u32(p) = index*scale + disp` exactly once folded, so `memcheck` computes `lea r11, [index*scale + disp +
  end]` (`mov`/`lea` for ends of 2^31 or more), and the slow path of `memchecks` computes each member's address with
  a 32-bit `lea r11d, [index*scale + (disp + c)]` (it wraps as `i32.add` does).
- `compileWasm({ opt: false })` turns the folding off too (`SelectContext.fold`).
- `opt/ranges.ts`: when the fixpoint does not converge in 20 rounds, the analysis now gives no ranges at all
  (they could be too narrow otherwise); the selector depends on them for addresses now.
- Tests: `test/differential.ts` (the reference interpreter's outcomes of a list of calls, compared with a generated
  spec script on the interpreter after `bounds,checks` and natively in both builds, every compile verified);
  `test/checks.test.ts` uses it; `test/fold.test.ts`: an `init` that writes a distinct word everywhere, and functions
  at the edges: `(x & 0xffff) - 8` (wraps for x < 8: no fold), `(x & 0xfff0) + 8`, `((x & 1023) << 2) + 64`,
  `((x & 0x3fffffff) << 3) + 16` (the shift wraps: x = 2^29 reads address 16), an offset whose sum with k does not
  fit a displacement, merged checks with a scaled index, a store through a folded address, and loops: `i - 16` for i
  from 16 (folds with disp -16), `(i << 3) + 8`, and `i + 512` for i from 2^32 - 256 (wraps to 256..496: no fold).
  It also asserts that the three expected folds appear in the assembler.
- `scripts/10-ranges.ts`: per loop, the entering edges and the branch before them, the latch, the header
  parameters with ranges and inductions, and the ranges of the loop's addresses.

### Why
- **The wrapping issue (report section 11.2).** Wasm computes an address as `u32(p) + offset` where p is an i32:
  `i32.add x, k` wraps modulo 2^32 *before* the offset is added, and the sum `u32(p) + offset` does not wrap (it is
  up to 2^33). x86 computes `r15 + index + disp` in 64 bits. So `[r15 + x + k + offset]` addresses the same byte as
  `[r15 + u32(x + k) + offset]` only when `x + k` does not wrap: for x = 0xFFFFFFF0 and k = 32, Wasm accesses address
  16 (in bounds, a legal access), and the folded address is 2^32 + 16 above r15: in the guard region, so the access
  traps where Wasm returns a value. With a negative k (`i32.add x, -8`, x < 8) the folded address is below r15. A
  range of x with `lo + k >= 0` and `hi + k < 2^32` excludes both. The same holds for the shift: `y << 3` wraps when
  y >= 2^29. Without ranges, clang's `i32.add` offsets cannot be folded at all, which is why phase 2 emitted a `lea`
  for each of them.

### What worked
- `npm run check`; `node --test test/fold.test.ts test/checks.test.ts`: 12 pass.
- `npm run spec:native`: v1 18830 passed, 0 failed (1 refused with another message); v2 27343 passed, 0 failed (2).
  `-- --checked`: the same. `npm test`: 132/132, both modes. `npm run bench:build` and `06-quick-checksums.sh`: all
  checksums equal native's, both builds.
- Mutation: without `hi + k < 2^32` the native test fails (`ivwrap` traps natively where Wasm reads 256..496).
- Hot loops (`07-hot-loops.ts`, Step 2's build → now):

| benchmark | loop | plain before | plain now | checked fast before | checked fast now |
|---|---|---|---|---|---|
| jacobi2d | stencil (×2) | 19 (lea 7) | 14 (lea 2) | 19 | 14 |
| jacobi2d | copy-back | 17 (lea 5) | 14 (lea 2) | 17 | 14 |
| jacobi2d | first loop | 18 (lea 6) | 16 (lea 4) | 18 | 16 |
| matmul | inner, unrolled ×2 | 17 (lea 5) | 15 (lea 3) | 17 | 15 |
| matmul | second inner | 17 (lea 5) | 14 (lea 2) | 17 | 14 |
| matmul | init loop | 36 | 34 | 36 | 34 |
| crc32 | byte loop | 21 (lea 5) | 17 (lea 3) | 24 | 20 |
| sha256 | rounds | 51 | 50 | 51 | 50 |
| nbody, sieve, fannkuch, quicksort, chacha20 | hot loops | unchanged | | | |

### What didn't work
- `npm run check` failed once on an unrelated file I had started for later (spill slots):
  `src/backend/common/slots.ts(12,15): error TS2305: Module '"@go-go-golems/compiler-toolkit"' has no exported member
  'AnyFn'.` (`regalloc.ts` defines its own `AnyFn`); fixed with `Fn<any>`.
- The mutation without `lo + k >= 0` is not detected: `neg` with x = 4 folds to `[r15 - 4]`, which is unmapped here,
  and the runtime classifies any fault in our code as an out-of-bounds trap (`runtime.c`, the handler's last case) —
  the same outcome as Wasm's for the wrapped address 0xFFFFFFFC. The guard stays: memory below r15 may be mapped.

### What I learned
- nbody's pair loop is not folded (and keeps checks in the checked build): its counter is clang's down-counter,
  `next = c - 1`, continue while `next != 0`, started from the outer loop's counter (range [0, 4]). With a start of 0
  the loop would wrap around; the loop is only entered when the start is nonzero (`br gt_u(%126, %127)` before the
  preheader), but the analysis has no branch refinement, so the counter has no range and the pointer derived from
  it none either (`scripts/10-ranges.ts apps/wasm/bench/out/nbody.wasm --fn bench_run`).
- sieve's marking loop (`j += i`, a variable step) and fannkuch's flip loop (two induction variables meeting) have no
  ranges either.

### What was tricky to build
- The lowered operand is not the wasm value: `addConst` merges constant adds into one `leai` whose operand is the
  lowered value of the innermost non-constant operand. The SRC map ties each lowered value to the wasm value its case
  returned, so the range is that of exactly the operand the fold keeps.

### What warrants a second pair of eyes
- `memOperand`'s conditions, and the invariant they rely on: an i32 in a 64-bit register is zero-extended (every
  32-bit x86 operation writes zeros above; `i32.wrap_i64` emits `mov r32, r32`).

### What should be done in the future
- Branch refinement in ranges.ts (a guard's condition narrows its operand on the guarded edge): nbody, and any loop
  whose start is not a constant.

### Code review instructions
- `memOperand` and `rangeOf` in `src/backend/x64/select.ts`; `endOfAccess`, `indexed`, `plus` and the slow path in
  `emit.ts`; `test/fold.test.ts`.

### Technical details
- Interface changes: none in `common/`. The x64 machine ops `load`, `store`, `memcheck`, `memchecks`, `inbounds`,
  `brinb` have `scale` (and the checks `disp`); `SelectContext.fold`.

## Step 5: Loads folded into the arithmetic that uses them (x86-64)

Gap 2's second part. A pass on the machine IR after selection (`x64/fold.ts`) turns a load whose only use is the
next float or integer operation on it into that operation's memory operand: `movsd xmm1, [m]; addsd xmm0, xmm1`
becomes `addsd xmm0, [m]` (`fopm`: add, sub, mul, div), and likewise `add`/`sub`/`and`/`or`/`xor`/`imul r, [m]`
(`alum`), including a two-register add that selection made a `lea`. matmul's dot loop goes from 14 to 8
instructions, jacobi2d's copy-back loop from 14 to 8, nbody's pair loop from 69 to 63.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Gap 2: fold a load into the arithmetic that uses it (`addsd xmm, [mem]`).
**Inferred user intent:** Fewer instructions and registers in the hot loops.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- `x64/fold.ts` (`foldLoads`, applied in `select.run` before dce when `fold` is on): for each `fop` (add sub mul div),
  `alu` (add sub and or xor imul) or `lea` with scale 1 and no displacement (an add), an operand that is a `load` of
  the matching type (f64/f32, i32/i64 at the op's width), used only there, in the same block, with nothing between
  the two but pure ops, memory reads (`load`, `fopm`, `alum`, `gget`), bounds checks and conversions that cannot trap.
  The right operand only for sub and div; either for the others. The new op takes the other operand (tied) and the
  load's index, scale and displacement; the load and the old op are erased.
- Machine ops `fopm` and `alum` (`x64/ir.ts`, effect: they read memory), and their emission.
- `test/fold.test.ts`: a load before a store to the same address and its use after (`xor` and `add`: no fold), `x -
  [m]` (folds) and `[m] - x` (no swap), a load before a division with the load trapping for x = 0 (the trap must stay
  the out-of-bounds one), every f64 op with a load on either side, on doubles written by `finit`; the assembler must
  contain `sub r, [m]`, `add r, [m]` and `addsd`/`subsd`/`mulsd`/`divsd x, [m]`.

### Why
- One instruction and one register fewer per folded load; the loads of the hot float loops (matmul, jacobi2d,
  nbody) are almost all used once, by the next add or multiply.

### What worked
- `node --test test/fold.test.ts`: pass. Mutation: every op passable (loads moved past stores and divisions) → the
  native test fails (`AssertionError [ERR_ASSERTION]: plain build`).
- `npm run spec:native` and `-- --checked`: v1 18830 / v2 27343 passed, 0 failed (1 and 2 refused with another
  message, as before). `npm test` 132/132 in both modes. `06-quick-checksums.sh`: all equal native's.
- Hot loops (Step 4's build → now):

| benchmark | loop | plain | checked |
|---|---|---|---|
| matmul | dot (×4 unrolled) | 14 → 8 | fast 14 → 8, slow 17 → 11 |
| matmul | inner (×2) | 15 → 13 | fast 15 → 13, slow 27 → 25 |
| jacobi2d | copy-back / sum | 14 → 8 | fast 14 → 8, slow 17 → 11 |
| jacobi2d | stencil (×2) | 14 → 13 | 14 → 13, slow 17 → 16 |
| nbody | pair loop | 69 → 63 | 81 → 75, 90 → 84 |
| nbody | position update (×2) | 26 → 23 | 38 → 35 |
| chacha20 | input loops | 19 → 17, 31 → 27 | 31 → 29, 34 → 30 |
| crc32 | byte loop | 17 → 15 | 20 → 18, 26 → 24 |
| quicksort | partition | 31 → 27 | 34 → 30 |
| sha256 | schedule / rounds | 32 → 31, 50 → 48 | 32 → 31, 50 → 48 |

### What didn't work
- The first barrier mutation (every op passable) was not detected: `ldst` and `lddiv` used `i32.add`, which
  selection makes a `lea`, which the pass did not fold at all, so the mutation had nothing to move. The tests now use
  `xor`, and the pass folds `lea` adds too (`ldsta`, `ldadd`); then the mutation fails the native test.
- `mulsd` did not fold at first: `f64.convert_i32_s` between the load and the multiply is a `cvt`, an effect for
  every conversion (the truncations to integers trap). Conversions other than `i32/i64.trunc_f*` are passable now.

### What I learned
- jacobi2d's stencil gains only one instruction: its loop has a carried value (the right neighbour becomes the next
  iteration's left one), so the back edge needs `movaps xmm1, xmm0` in a split-edge block with its own `jmp`: two
  taken branches per iteration. A layout that puts that block before the header (falling into it) would save one.

### What was tricky to build
- Which ops a load may move past: an out-of-bounds load traps (by the guard region in the plain build), so moving it
  past anything that traps differently or has a side effect changes the outcome; moving it past other reads and
  checks does not.

### What warrants a second pair of eyes
- `passable` in `x64/fold.ts`, and that the moved load's index is still the same value at the user (SSA: it is).

### What should be done in the future
- Compare-with-memory (`cmp r, [m]`), and loads used by a store's value (`add [m], r`) are not folded.

### Code review instructions
- `src/backend/x64/fold.ts`, the `fopm`/`alum` cases in `emit.ts`, `test/fold.test.ts`.

### Technical details
- Interface changes: none in `common/`; new x64 machine ops `fopm`, `alum`.

## Step 6: Alternating runs of Steps 2, 4 and 5: checked 0.76× phase 2's checked code, plain 0.90×

Seven builds timed in alternation with `scripts/09-ab.ts` (3 rounds, `--runs 3`, order reversed every other round) on
the ten benchmarks whose loops access memory: phase 2's objects (`p2`, `p2c`), Step 2 (`s2c`; its plain code is
`p2`'s), Step 4 (`s4`, `s4c`) and Step 5 (`s5`, `s5c`). The machine was busy: one build's three rounds differ by
up to 2.4× (jacobi2d `s5`: 1357/1080/2610 ms), and binary_trees, whose plain code is byte-identical in `p2`, `s4`
and `s5`, has minimums 383, 399 and 485 ms. Other processes only add time, so I take each build's minimum over the
rounds (the script now prints that, and the medians' geometric mean as well).

### Evidence and commits
- Command, under the timing marker (`… A/B of steps 2,4,5 (scripts/09-ab.ts)`), 23:39:37–23:52:31:
  `node --conditions=ctk-source ttmp/.../scripts/09-ab.ts --rounds 3 --runs 3 --only
  sieve,matmul,nbody,fannkuch,sha256,chacha20,crc32,quicksort,jacobi2d,binary_trees p2=… s4=… s5=… p2c=… s2c=…
  s4c=… s5c=…` (directories of `.so` files kept in my scratch directory). Load: 3.43, 4.30, 3.82 at the start
  (`ps`: a CTK-007 `node` script at 99 %, for the whole session), 3.35, 2.89, 3.15 at the end. Exit status 0.
- Minimum over rounds, ratio to `p2` (plain phase 2):

| benchmark | p2 | s4 | s5 | p2c | s2c | s4c | s5c |
|---|---:|---:|---:|---:|---:|---:|---:|
| sieve | 1.00 | 1.03 | 1.03 | 1.23 | 1.09 | 1.23 | 1.13 |
| matmul | 1.00 | 0.95 | 0.85 | 2.09 | 1.04 | 0.94 | 0.88 |
| nbody | 1.00 | 0.93 | 0.90 | 1.48 | 1.06 | 1.02 | 1.01 |
| fannkuch | 1.00 | 1.02 | 1.07 | 1.30 | 1.16 | 1.17 | 1.08 |
| sha256 | 1.00 | 0.96 | 0.93 | 1.07 | 1.01 | 0.97 | 0.94 |
| chacha20 | 1.00 | 1.01 | 1.00 | 1.14 | 1.07 | 1.07 | 1.08 |
| crc32 | 1.00 | 0.81 | 0.80 | 1.00 | 1.00 | 0.82 | 0.88 |
| quicksort | 1.00 | 0.92 | 0.91 | 1.06 | 0.91 | 0.91 | 0.91 |
| jacobi2d | 1.00 | 0.72 | 0.71 | 1.68 | 1.01 | 0.71 | 0.73 |
| binary_trees | 1.00 | 1.04 | 1.27 | 1.13 | 1.20 | 1.37 | 1.18 |
| **geomean** | 1.000 | 0.931 | 0.935 | 1.285 | 1.051 | 1.003 | 0.974 |

- The checked build against phase 2's checked build (geometric mean of the minimums): Step 2 0.818, Step 4 0.781,
  Step 5 0.758. The plain build against phase 2's, without binary_trees (identical code, the noise of the session):
  Step 4 0.920, Step 5 0.904. By medians (`ab-1.log`): checked 1.478 → 1.111 → 1.022 → 0.988 relative to `p2`.

### Noteworthy decisions or failures
- Bounds checks: the large gains are where loops were versioned (matmul 2.09 → 1.04, jacobi2d 1.68 → 1.01, nbody
  1.48 → 1.06); the checked build of jacobi2d and matmul is now within the noise of the plain one.
- Address folding: jacobi2d 0.72, crc32 0.81, nbody 0.93 (plain and checked alike).
- Load folding: matmul 0.95 → 0.85 (its dot loop 14 → 8 instructions); elsewhere within the noise.
- binary_trees' row is noise for the plain builds (same bytes); its checked rows (1.13 → 1.18) do not show a cost of
  the versioning that is larger than that noise.

### Remaining requirements and next action
- Spilling (gap 3): spill slots shared by a loop parameter and its back-edge argument (chacha20's back edge copies
  two spilled values between slots), then the back-edge block layout.

## Step 7: Spill slots coalesced after allocation (gap 3, first part)

The allocator spills everywhere: a spilled value lives in its own slot, and a spilled block parameter too, so a loop's
back edge that passes a value spilled in the body to a spilled parameter copies slot to slot (`mov r13, [rsp+72];
mov [rsp+104], r13`). `common/slots.ts` (`coalesceSlots`) gives such a pair one slot when their contents are never
live at once, like a register coalescer, and the copy then stores what it just read and goes. chacha20's double round:
157 → 153 instructions (stack accesses 39 → 35), its frame 240 → 208 bytes; elsewhere one copy in nbody's outer loop.
Small, as expected: phase 2 had already removed the reload/store pairs of one slot.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Gap 3: one stack slot shared by a loop parameter and its back-edge argument.
**Inferred user intent:** Fewer memory accesses in loops whose state does not fit the registers (chacha20, sha256).
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- `src/backend/common/slots.ts` (new, target-independent; the caller names its spill and reload ops):
  - liveness of slots, backward over the blocks (a reload reads its slot, a spill writes it);
  - interference: a slot stored while another is live, except the source of a copy at that copy (Chaitin's rule);
  - copies through memory (`r = reload a; spill r → b` in one block, nothing storing `a` between), weighted 10 per
    loop level, merged heaviest first when the two classes do not interfere; slots renumbered;
  - a store of what was just read from the same slot is removed, with its reload when nothing else uses it.
- `x64/module.ts`: `coalesceSlots(f, alloc.slots)` after `allocate`; its slot count goes to `emitFunction` and to the
  new `FunctionStats.slots` (the count after coalescing; `alloc.slots` stays the count before).
- `x64/emit.ts`: a reload that no use reads from a register is not emitted. After coalescing, such a reload can be
  left as a back edge's argument for a spilled parameter, which lives in its slot (its register is never read:
  `edgeCopies` skips parameters without uses). `common/regalloc.ts` exports `registerReads` for that (its `dead`
  argument now defaults to `deadParam`).
- `test/slots.test.ts`: ChaCha's double round on sixteen words in a loop (the case above), plus two words that are
  swapped on every iteration and otherwise unchanged (a copy between two spilled parameters whose slots interfere).
  Asserts that the function has fewer slots after coalescing, and the outcomes of seven calls natively in both
  builds against the interpreter. `test/asm.ts` gained `i32.rotl`.

### Why
- Gap 3's first item; chacha20 and sha256 are the benchmarks whose loop state does not fit the registers.

### What worked
- Mutations, each restored afterwards (`diff -q` against the copy in my scratch directory):
  - interference ignored (`if (ra === rb) continue;`): first not detected — the double round alone has no copy
    between interfering slots. With the swapped pair: `✖ slot coalescing: same outcomes natively, both builds`.
  - no copies found (`copySource` returns -1): `✖ … the loop shares slots`.
  - every reload used only by terminators skipped (instead of those no use reads): `✖ … same outcomes natively`.
- `06-quick-checksums.sh`: all equal native's. `npm run spec:native` and `-- --checked`: v1 18830 / v2 27343 passed,
  0 failed. `npm test` 134/134 in both modes.
- Changed code (Step 5's build → now): chacha20 frame 240 → 208, `rsp` accesses in the file 97 → 91 (checked 98 →
  92), double round 157 → 153 in both builds; nbody frame 136 → 120 (plain), `rsp` accesses 48 → 46, outside the
  hot loops. Nothing else changes.

### What didn't work
- My first way of dropping the reload left as an edge argument: replace it, on edges to a dominating block, by the
  parameter itself, then erase the reload (in `slots.ts`). The chacha20 checksum broke:
  `chacha20      native 2808205119 | ours MISMATCH(2304057977 …) 6ms | ours-checked MISMATCH(2304057977 …) 7ms`.
  I did not find out why (my guess, unverified: the flat argument position I computed for `setArg` was wrong for
  some edge); the emitter-side skip is simpler and needs no rewriting of terminators, so I removed that code.

### What I learned
- The remaining back-edge traffic in chacha20's double round is register → slot (values computed in the body go to
  the slots of spilled parameters) and slot → register; only live-range splitting (keeping a parameter in a register
  through the hot part of the loop) removes those.

### What was tricky to build
- Liveness at the copy: the source slot is live up to the reload, the destination is written by the spill; the
  copy must not make them interfere, but any other slot live there must.

### What warrants a second pair of eyes
- That an unread reload has no other effect (it is a plain load from the frame; nothing traps).

### What should be done in the future
- Live-range splitting and spill choice (gap 3's other items).

### Code review instructions
- `src/backend/common/slots.ts`, the hook in `x64/module.ts`, the reload skip in `x64/emit.ts`, `test/slots.test.ts`.

### Technical details
- Interface changes in `common/`: new module `slots.ts` (`coalesceSlots`, `SlotOps`, `SlotCoalescing`);
  `regalloc.ts` exports `registerReads` (default `dead = deadParam`, same behaviour for its existing callers). No
  change to `Target`. The RV32 backend does not call `coalesceSlots`; it can, after its `allocate`, with its own op
  names.

## Step 8: Back-edge copies placed before the loop header (one taken branch per iteration)

A loop whose parameters need copies on the back edge (a carried value, sha256's rotation of a…h, jacobi2d's left
neighbour) has those copies in a block of their own, on the split edge from the latch's conditional branch to the
header. Reverse postorder put that block after the loop body, so every iteration took two branches: `jne copies`, and
the copies' `jmp header`. `layoutBlocks` (common/layout.ts) now moves such a block just before its header; it falls
into the header, and the block before the loop jumps over it once per entry. Twelve hot loops lose their `jmp`.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** "Other changes the listings justify are allowed": the listings showed the two branches.
**Inferred user intent:** Fewer instructions and taken branches in the hot loops.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- `layoutBlocks`: after the order (reverse postorder, cold blocks last), for every loop (`tk.std.loops`) with one
  latch B that is not the header, ends in an unconditional jump, has one predecessor, and that predecessor ends in a
  conditional branch: B is moved to just before the header. The emitter already drops a jump to the next block and
  inverts a conditional branch whose taken target is next, so nothing else changes.
- `test/layout.test.ts`: Fibonacci's `(a, b) = (b, a + b)` in a loop; the assembler (both builds) must have a block of
  moves that falls into the next label, with the latch branching to it; outcomes natively in both builds against the
  interpreter. Without the layout change the first test fails (`✖ layout: the back edge copies fall into the loop
  header`), with it both pass.

### Why
- A taken branch costs a fetch redirect; a loop of 12 instructions with two taken branches per iteration is limited
  by them (Tiger Lake: at most one or two taken branches per cycle).

### What worked
- Hot loops (Step 7's build → now), one instruction (the `jmp`) fewer in each: sha256 rounds 48 → 47 and schedule 31 →
  30 (checked 54 → 53, 34 → 33), jacobi2d stencil 13 → 12 (checked 16 → 15), quicksort 11 → 10, fannkuch 12 → 11,
  binary_trees 13 → 12 (×3), mandelbrot 38 → 37, nbody 63 → 62, chacha20 153 → 152.
- Gates: checksums equal native's; `npm run spec:native` and `-- --checked` v1 18830 / v2 27343 passed, 0 failed;
  `npm test` 136/136 in both modes.

### What didn't work
- N/A

### What I learned
- The RV32 backend in this branch does not call `layoutBlocks`; only x64 is affected.

### What was tricky to build
- Only the latch block of the split edge moves; a latch that is itself the body (a loop of one block whose branch
  goes straight to the header) needs nothing.

### What warrants a second pair of eyes
- Loops whose header is the function's entry are skipped (nothing may precede the entry).

### What should be done in the future
- Sha256's rotation still costs 8 register moves per round (Tiger Lake does not eliminate GPR moves); unrolling the
  64-round loop by 8 would rename them away.

### Code review instructions
- `src/backend/common/layout.ts`, `test/layout.test.ts`.

### Technical details
- Interface: `layoutBlocks(fn, cold)` keeps its signature; only the order it returns changes.

## Step 9: Timing of Steps 5 and 8 against native; stored constants as immediates

Two things. First, an alternating session with native in it, to see which benchmarks are furthest from native now.
Second, a small selection change the sieve listing asked for: its marking loop materialized the constant 0 on every
iteration (`xor r8d, r8d; mov BYTE PTR [r15 + r9], r8b`); a stored integer constant is now the store's immediate
(`mov BYTE PTR [r15 + r9], 0`).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Measure, then take the next change the listings justify.
**Inferred user intent:** Close the remaining gap to native where it is largest.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- Timing (no code change): `09-ab.ts --rounds 3 --runs 3 native=apps/wasm/bench/out s5=… s8=… s5c=… s8c=…` (all 13
  benchmarks; `native` is clang -O2's `.so`).
- `x64/select.ts`: a store whose value is an i32 constant, or an i64 constant that fits 32 bits, becomes the new
  machine op `storei` (`x64/ir.ts`) with the constant cut to the store's width (8, 16 bits; 32 bits as a signed
  value; a 64-bit store's immediate is sign-extended by the instruction, which is why only constants that fit 32
  bits qualify). Float constants are not affected (`immOf` gives integers only).
- `test/fold.test.ts`: `sti8` (0x1ff → 0xff), `sti16` (-2 → 0xfffe), `sti32`, `sti64` (-3, read back from the high
  word), `sti6432` (`i64.store32` of 0x123456789, not an immediate, and of -5); the assembler must contain the
  immediates 255, 65534, -2147483647, -3, -5 and no immediate beyond 32 bits. `test/asm.ts` gained `store8`,
  `store16`, `i64store`, `i64store32`.

### Why
- One instruction per stored constant; sieve's marking loop is its hottest loop.

### What worked
- Session under the marker (`… A/B native vs steps 5 and 8 (scripts/09-ab.ts)`), 00:02:31–00:11:00. Load 4.45,
  3.79, 3.33 just before (`ps`: nothing else busy but firefox), 2.01, 2.01, 2.55 at the end (`ps` at the end: a
  `chrome-headless-shell` at 108 %, another agent's, for an unknown part of the session). Minimum over 3 rounds,
  ratio to native:

| benchmark | s5 | s8 | s5c | s8c |
|---|---:|---:|---:|---:|
| fib | 1.05 | 1.05 | 1.05 | 1.07 |
| sieve | 1.25 | 1.42 | 1.48 | 1.59 |
| matmul | 1.68 | 1.70 | 1.73 | 1.75 |
| nbody | 1.20 | 1.21 | 1.28 | 1.27 |
| mandelbrot | 1.01 | 1.00 | 1.00 | 0.99 |
| fannkuch | 0.95 | 0.94 | 1.01 | 0.98 |
| sha256 | 1.25 | 1.26 | 1.25 | 1.22 |
| chacha20 | 1.32 | 1.37 | 1.41 | 1.42 |
| crc32 | 1.01 | 1.00 | 1.00 | 1.00 |
| quicksort | 1.02 | 1.07 | 1.13 | 1.15 |
| xorshift64 | 0.95 | 0.94 | 0.95 | 0.96 |
| jacobi2d | 1.94 | 1.99 | 2.03 | 2.05 |
| binary_trees | 0.83 | 0.77 | 0.93 | 0.85 |
| **geomean (min)** | 1.156 | 1.169 | 1.213 | 1.210 |
| geomean (med) | 1.147 | 1.140 | 1.177 | 1.188 |

- Store immediates: sieve's marking loop 6 → 5 instructions (checked 9 → 8); stored immediates now in binary_trees
  (4), fannkuch (1), sha256 (12, outside the hot loops), sieve (2). Mutation: the 16-bit cut made 8 bits → `✖ folding
  happens where it may` and `✖ … same outcomes natively, both builds`. Gates: checksums equal native's;
  `npm run spec:native` and `-- --checked` v1 18830 / v2 27343 passed, 0 failed; `npm test` 136/136 in both modes.

### What didn't work
- A second mutation (immediates for every store kind) changed nothing: `immOf` never gives a float constant, so the
  float kinds cannot reach `storei`. Not a gap in the tests, a vacuous mutation.

### What I learned
- Steps 7 and 8 do not show in time: s5 → s8 is within the noise (sieve's `.s` is byte-identical in s5 and s8 and
  its minimums are 644 and 729 ms). Single rows still vary by ±15 % between identical builds.
- What is left against native: jacobi2d (1.94) and matmul (1.68) are where clang vectorizes; clang's non-vectorized
  code is as slow as ours there (f-5: native-novec 2.04 and 1.68). Then chacha20 (1.32–1.37; clang -O2 -S of
  chacha20.c: its double round has 28 stack accesses in about 140 instructions, ours 35 in 152), sieve, sha256
  (1.25: the rotation of a…h costs 8 register moves per round, which Tiger Lake executes), nbody (1.20).

### What was tricky to build
- The widths: GAS takes a byte immediate in -128..255 and a word in -32768..65535, so cutting with a mask gives a
  valid operand; a QWORD store takes a sign-extended 32-bit immediate only.

### What warrants a second pair of eyes
- `IMM_STORE['32']` uses `k | 0`, so an i64.store32 of an i64 constant in [2^31, 2^32) is not an immediate (`immOf`
  gives null for it: it does not fit a signed 32-bit value). Correct, just conservative.

### What should be done in the future
- Float constants (`f64.const 0`) stored as integer immediates.

### Code review instructions
- `storei` in `x64/ir.ts`, `x64/select.ts` (the STORES loop), `x64/emit.ts`; `test/fold.test.ts`.

### Technical details
- New x64 machine op `storei`; no change in `common/`.

## Step 10: Counted loops of one block unrolled (opt/unroll.ts, target-independent)

sha256's round loop spends 8 of its 47 instructions on register moves: the rotation h = g, g = f, …, b = a passes
every carried value to another parameter, and Tiger Lake executes GPR moves. Unrolled by 4, the rotation becomes a
renaming the allocator coalesces: 154 instructions per 4 rounds (38.5 per round). The same pass takes the loop
counter and branch out of every other small counted loop: matmul's dot loop 8 → 6.25 instructions per iteration,
jacobi2d's stencil 12 → 10 (its carried value's move is gone), crc32's byte loop 15 → 13.25, binary_trees 12 → 8.4.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** "Other changes the listings justify are allowed": the rotation moves (Step 8, "What
should be done in the future"). Target-independent, so the RV32 backend can use it.
**Inferred user intent:** Close the gap to native on sha256 and the small hot loops.
**Commit (code):** see "Evidence" below (the commit that adds this step)

### What I did
- `src/opt/unroll.ts` (`unrollLoops`, pass `unroll-loops`; `unrollFactor`): a loop of one block whose header runs
  exactly T times per entry is unrolled by the largest k of 8, 4, 2 dividing T, if k·n ≤ 320 values (MAX_VALUES),
  n ≤ 64 (MAX_BODY) and T ≥ 16 (MIN_TRIPS). k − 1 copies with `cloneLoop` (opt/clone.ts; values used after the loop
  become parameters of the exit block, each copy passing its own); then the block jumps to copy 1, each copy to the
  next, and the last copy's branch goes back to the block or out. The exit tests of the first k − 1 blocks are dropped:
  the loop leaves after a multiple of k iterations, so they never leave.
- `src/opt/ranges.ts`:
  - `Induction.exact`: the counting parameter starts at one value and the loop is one block, so the header runs
    exactly `trips` times per entry (each of `inductionRange`'s cases is exact for a single initial value).
  - `stepOf` follows a chain: adds of constants, `i32.sub` of a constant, and parameters of blocks with one incoming
    edge (each is its edge's argument). After unrolling, the back edge passes p + s + … + s from the last copy, i.e.
    p + k·s; without this the unrolled loop had no induction variable, no ranges, no folded addresses and no
    versioning (my first build: matmul's dot loop went from 8 to 9.25 instructions per iteration, every address a
    separate `lea`). A chain of step 0 is an invariant parameter.
- Pipeline (`backend/compile.ts`): after translation, before the bounds checks, when `opt` is on; `LEGALIZATIONS.unroll`
  (`npm run spec -- --legalize unroll`); `opt/index.ts` exports it.
- `test/unroll.test.ts`: trip counts 64 (by 8, a rotation of four carried values, all used after the loop), 36 (by 4,
  `lt_u`), 50 (by 2, a down-counter with `i32.sub`), 63, 8, one that depends on the argument, a body of 77 values (none
  unrolled), and two memory loops of 128 trips whose accesses trap in the middle of the second loop for large
  arguments. Asserts the loop shapes after the pass (and verifySSA), and the outcomes on the interpreter after
  `unroll,bounds,checks` and natively in both builds. `test/differential.ts`: `scriptAgrees` takes the legalizations.
- `scripts/11-unroll-candidates.ts`: per loop of one block, its values, trip count, exactness and factor.

### Why
- The largest per-iteration cost left in sha256's rounds; and every small counted loop pays its counter and branch.

### What worked
- Loops unrolled in the benchmarks (11-unroll-candidates): binary_trees 6 loops by 8; chacha20's buffer fill by 8;
  crc32 two by 8; jacobi2d two by 8, the two stencils by 2 (510 trips); matmul three by 8; quicksort's fill by 8;
  sha256 four by 8 and the rounds by 4.
- Hot loops, instructions per original iteration (Step 9's build → now), plain: sha256 rounds 47 → 38.5, schedule
  30 → 27.25; matmul dot 8 → 6.25, middle 13 → 11.25, outer 34 → 32.25; jacobi2d stencil 12 → 10, sum 8 → 6.25, init
  16 → 14.25; crc32 bytes 15 → 13.25; binary_trees 12 → 8.4; the shared xorshift fill 25 → 23.25; chacha20's double
  round unchanged at 152. Checked, fast versions: the same numbers (sha256 rounds 40.5: two spill accesses per 4
  rounds); the slow versions keep one check per iteration.
- Mutations: the last copy's back edge to copy 1 instead of the block: both tests fail. The factor computed from
  trips + 2 (k = 4 for the 50-trip loop): the shape test fails at once; the outcome test then does not finish (the
  dropped test lets the counter run past 0, about 2^32 iterations): I stopped it.
- Gates: `npm run spec -- --legalize unroll` and `--legalize unroll,bounds,checks` on the interpreter: v1 18830 /
  v2 27343 passed, 0 failed. Checksums equal native's. `npm run spec:native` and `-- --checked`: v1 18830 / v2 27343
  passed, 0 failed. `npm test` 138/138 in both modes.

### What didn't work
- Unrolling chacha20's double round (148 values, 10 trips, by 2): 324 instructions per two rounds with 93 stack
  accesses, against 2 × 152 with 70. Hence MAX_BODY = 64.
- Unrolling chacha20's 8-word keystream loop fully (8 trips, by 8) made the same function's double round worse: 168
  instructions, 47 stack accesses instead of 35, though the double round itself was not unrolled (the allocator
  spills by cost over the whole function). Hence MIN_TRIPS = 16; with it the double round is back to 152.
- First test run: the down-counters were not unrolled (`i32.sub n, 1` was not a step; clang emits `i32.add n, -1`,
  my test did not). `stepOf` takes `i32.sub` of a constant now.

### What I learned
- A pass that clones code needs the analyses that read it to see through the copies; the range analysis was the one
  that mattered here (address folding and loop versioning both depend on it).

### What was tricky to build
- Exactness: `trips` is an upper bound in general (a loop may leave early through another exit); unrolling needs the
  exact count, hence one block (one exit) and one initial value.

### What warrants a second pair of eyes
- `stepOf` through block parameters: sound because a block with one incoming edge is entered only through it, so its
  parameter is that edge's argument in the same iteration.

### What should be done in the future
- Loops whose trip count is not a multiple of k (a remainder loop), and unknown trip counts (sieve, nbody).
- The allocator's sensitivity to unrelated code in the same function (chacha20) is a spill-choice problem.

### Code review instructions
- `src/opt/unroll.ts`, `stepOf` and `exact` in `src/opt/ranges.ts`, `test/unroll.test.ts`.

### Technical details
- Interface: `Induction` gains `exact: boolean` (opt/ranges.ts, my file in this phase); no change in `common/` or
  `Target`. The RV32 pipeline does not run `unrollLoops`; it can, before its legalizations.

## Step 11: Alternating runs of Steps 9 and 10 against native

Unrolling shows in time: plain 1.175 → 1.126 × native (geometric mean of minimums), checked 1.205 → 1.188; by
medians 1.143 → 1.118 and 1.178 → 1.134.

### Evidence and commits
- `09-ab.ts --rounds 3 --runs 3 native=apps/wasm/bench/out s9=… s10=… s9c=… s10c=…` (s9: commit 278b121's build,
  s10: fa698a0's), under the marker (`… A/B native vs steps 9 and 10`), 00:26:54–00:36:35. Load 3.75, 3.95, 3.34 at
  the start (`ps`: a CTK-008 `node` test at 99 %, another agent's `node` at 82 %), 4.08, 3.89, 3.58 at the end.
  Minimum over 3 rounds, ratio to native:

| benchmark | s9 | s10 | s9c | s10c |
|---|---:|---:|---:|---:|
| fib | 1.00 | 0.98 | 1.02 | 1.01 |
| sieve | 1.14 | 1.12 | 1.34 | 1.35 |
| matmul | 2.10 | 1.70 | 1.86 | 1.71 |
| nbody | 1.19 | 1.16 | 1.30 | 1.26 |
| mandelbrot | 1.03 | 1.00 | 1.00 | 1.03 |
| fannkuch | 0.99 | 0.96 | 0.98 | 1.00 |
| sha256 | 1.24 | 1.13 | 1.20 | 1.21 |
| chacha20 | 1.32 | 1.30 | 1.34 | 1.39 |
| crc32 | 1.01 | 1.00 | 1.02 | 1.01 |
| quicksort | 1.15 | 1.09 | 1.19 | 1.18 |
| xorshift64 | 0.94 | 0.93 | 0.96 | 0.95 |
| jacobi2d | 2.09 | 1.85 | 1.90 | 1.85 |
| binary_trees | 0.76 | 0.80 | 0.98 | 0.90 |
| **geomean (min)** | 1.175 | 1.126 | 1.205 | 1.188 |
| geomean (med) | 1.143 | 1.118 | 1.178 | 1.134 |

### Noteworthy decisions or failures
- s9's matmul (2.10) is s5's code for that loop (1.68 in Step 9's session): the noise of a row is still ±20 %; the
  geomeans move by about 4 % (plain) and 2–4 % (checked), larger than the s5/s8 difference of Step 9.

### Remaining requirements and next action
- The final table (run.ts, native, native-novec, wazero-compiler, ours, ours-checked).

## Step 12: The final table of phase 3 (2026-12-06-f)

`ours` is now 1.11 × native (1.02 × native-novec, 0.53 × wazero's compiler), `ours-checked` 1.17 × native (1.07 ×
native-novec, 0.55 × wazero); phase 2 ended at 1.25 and 1.52 × native. The date changed during the work, so run.ts
named the files `2026-12-06-f.{json,md}` (its default, `<date>-<host>`), not `2026-12-05-f-6`.

### Evidence and commits
- `node --conditions=ctk-source apps/wasm/bench/run.ts --no-build --engines native,native-novec,wazero-compiler
  --extra ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked`, the build of fa698a0
  (nothing but the diary changed since), under the marker (`… final table (run.ts)`), 00:39:46–00:48:26. I waited
  for the load to fall below 2.5 first (other agents' compiles had it at 6.38 at 00:38:21). Load 2.04, 3.71, 3.61 at
  the start (`ps`: nothing busy but firefox), 1.64, 1.91, 2.69 at the end. Every engine's checksum agrees with
  native's. Status 0.
- Time relative to native (median of 9 calls):

| benchmark | native-novec | wazero-compiler | ours | ours-checked |
|---|---:|---:|---:|---:|
| fib | 1.05 | 2.09 | 1.08 | 1.05 |
| sieve | 1.04 | 1.92 | 1.07 | 1.22 |
| matmul | 1.63 | 5.79 | 1.60 | 1.63 |
| nbody | 1.12 | 2.80 | 1.17 | 1.36 |
| mandelbrot | 1.00 | 1.19 | 1.00 | 1.04 |
| fannkuch | 1.11 | 1.74 | 0.93 | 0.99 |
| sha256 | 1.02 | 2.09 | 1.15 | 1.20 |
| chacha20 | 1.01 | 2.01 | 1.36 | 1.42 |
| crc32 | 0.79 | 1.08 | 0.80 | 0.82 |
| quicksort | 1.03 | 1.60 | 1.05 | 1.11 |
| xorshift64 | 1.01 | 1.00 | 0.97 | 0.93 |
| jacobi2d | 1.80 | 10.61 | 1.93 | 1.88 |
| binary_trees | 0.95 | 1.69 | 0.82 | 0.93 |
| **geometric mean** | **1.09** | **2.12** | **1.11** | **1.17** |

- Geometric means from the JSON: ours 1.115 × native, 1.020 × native-novec, 0.526 × wazero-compiler; ours-checked
  1.167, 1.067, 0.551.

### Noteworthy decisions or failures
- Single rows carry ±15 % (Steps 6, 9, 11); the geometric means are what to compare. Against phase 2's table: plain
  1.25 → 1.11, checked 1.52 → 1.17 × native.

### Remaining requirements and next action
What remains, by expected gain:
1. chacha20 (1.36 / 1.42; clang's non-vectorized code 1.01): spill choice and live-range splitting. Its double round
   has 35 stack accesses in 152 instructions (clang: 28 in about 140), and the allocator is sensitive to other code in
   the same function (Step 10). Gap 3's second and third items are not done.
2. jacobi2d and matmul (1.93, 1.60): at native-novec's level (1.80, 1.63); beyond needs SIMD (clang vectorizes them).
3. nbody checked (1.36 vs 1.17 plain): the pair loop's down-counter starts from a guarded value; the range analysis
   needs refinement by branch conditions to version it (and sieve checked, 1.22 vs 1.07: a loop bounded by a
   variable needs versioning against a symbolic bound).
4. sha256 (1.15): `rorx`/`andn` (BMI) would remove the copies before rotates; that needs a CPU feature decision.
5. Loop-invariant code motion was not done (xorshift64's 64-bit constant is loaded twice per iteration; that
   benchmark is already at 0.97).
6. Unrolling with a remainder loop, and of loops with unknown trip counts.
