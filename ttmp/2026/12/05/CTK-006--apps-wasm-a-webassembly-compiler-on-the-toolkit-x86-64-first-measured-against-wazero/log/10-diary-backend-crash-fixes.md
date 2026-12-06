---
Title: 'Diary: backend crash fixes'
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
LastUpdated: 2026-12-06T06:51:06.037217374-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: backend crash fixes

Two crashes in apps/wasm's backends that ctk-c's GCC torture tests found (the compiler throws instead of compiling):
the register allocator on `20021120-1` (x86-64 default and checked, RV32) and loop versioning on `pr55875` (RV32
only). Step A fixes the allocator on `ctk-006/fix-backend-crashes` (from `ctk-006/wasm`, PR #5's head); Step B merges
that into `ctk-007/fix-backend-crashes` (from `ctk-007/rv32-r5`) and fixes the rest there. Entries are in
chronological order.

## Step 1: The brief, the reproduction and the baselines

I set up the worktree, cherry-picked C2's partial fix, reproduced both crashes with the coordinator's script 22, and
took baselines before changing anything: on x86-64 a per-function fingerprint of the allocation and a hash of the
assembler for the 13 benchmark modules (new script 23), on RV32 the images and the P4 cycle model (CTK-007's script
81) on unmodified `ctk-007/rv32-r5`. While I was reading the allocator, the coordinator reported that C2's fix itself
costs chacha20 22 % on the board; the baselines show where it changes the x86-64 code too.

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief, as given)

"Fix two crashes in our WebAssembly compiler's backends (apps/wasm in the compiler-toolkit repository). Our C compiler's tests found them: on two GCC torture programs, the compiler throws instead of compiling. Neither is a wrong-code bug, but one affects the x86-64 compiler in an open PR. Work carefully, test thoroughly, keep a diary, and use absolute paths (your shell starts in an unrelated repository).

## The two crashes
Reproduce them with the coordinator's script `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/wasm/ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/scripts/22-compile-wasm-files.ts`.
- Run it from a worktree's root: `node --conditions=ctk-source --stack-size=4000 <script> FILE.wasm …`.
- It compiles each file with the x86-64 backend (default and checked) and, if the tree has it, the RV32 backend, and prints ok or THROWS.
- The modules, produced by our C compiler ctk-c: `/tmp/claude-1000/s/143966256292/scratchpad/bugs/20021120-1.wasm` and `.../bugs/pr55875.wasm`. They are compiled GCC test programs, so use them only to reproduce, never as committed fixtures.

1. **20021120-1: the register allocator crashes** with "foo: no register left for a value that cannot be spilled" (`apps/wasm/src/backend/common/regalloc.ts`, `assignColors`).
   - On `ctk-006/wasm` (the open PR #5) it throws for x64 and for x64 checked.
   - The C compiler's branch `ctk-008/c` has a partial fix by another agent: commit 8f0b862 "apps/wasm regalloc: a jump passing many spilled values no longer runs out of registers", with `apps/wasm/test/regalloc-edges.test.ts`. With it, x64 compiles, but x64 checked and RV32 still throw.
   - Find the remaining cause and fix it generally.
2. **pr55875: loop versioning crashes,** RV32 only: "Cannot read properties of undefined (reading 'erase')" in `apps/wasm/src/opt/checks.ts`, `versionOne` (`copy.values.get(v)` is undefined, so a hoisted check seems to be missing from the cloned loop).
   - It throws in the RV32 pipeline on `ctk-007/rv32-r4` and `ctk-007/rv32-r5`; x64 checked compiles it.
   - R4 changed `versionOne` (commit 5549b85: items, and sums that all wrap) and added check passes in the RV32 pipeline (17c7381). Find which assumption fails.

## Branches and order
- **Step A,** in worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/fix`, branch `ctk-006/fix-backend-crashes` (from `ctk-006/wasm`, PR #5's head). Run `npm ci` first.
  1. `git cherry-pick 8f0b862` (C2's partial fix with its test).
  2. Fix crash 1 for x64 default and x64 checked.
  3. Add a test of your own that reproduces the remaining case without GCC's code: a hand-written module, wasm text or built with the IR builders the tests use, like `regalloc-edges.test.ts`.
  4. Validate, then commit.
- **Step B:**
  1. Create a second worktree: `git -C /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/fix worktree add ../fix-rv32 -b ctk-007/fix-backend-crashes ctk-007/rv32-r5`.
  2. In it, `git merge --no-ff ctk-006/fix-backend-crashes`. Resolve conflicts keeping both sides; `rv32-r5` contains an older `ctk-006/wasm`.
  3. Make crash 1 compile on RV32 too, if it still throws.
  4. Fix crash 2 in `versionOne`. Where the RV32-specific part of the fix belongs is your call, but if it is in the shared `opt/checks.ts`, it must stay exact for x86-64.
  5. Add tests of your own for both.

## Validation (every gate, before each commit)
- **Step A:**
  - root `npm test`, which runs both modes;
  - in `apps/wasm`: `npm run spec`, `spec:native`, `spec:native -- --checked` (each v1 18830 and v2 27343 passed, 0 failed);
  - `node apps/wasm/bench/build.ts && npm run bench:build -w apps/wasm`, then `bash ttmp/2026/12/05/CTK-006*/scripts/06-quick-checksums.sh` from the repository root: all 13 "ours ok … ours-checked ok";
  - script 22 on both modules.
- **Step B:**
  - the same, plus `spec:rv32` and `spec:rv32-emu` (v1 18830 and v2 27343, 0 failed);
  - CTK-007's `scripts/61-rv32-bench.ts --div 997`: every benchmark the emulator finishes agrees with native;
  - script 22: all ok, RV32 included.
  
  Also make sure RV32 code quality does not regress: run CTK-007's `scripts/81-model-bench.ts` before and after your RV32-side change, and compare with `82-model-compare.ts`. Every benchmark's model cycles should stay within 0.5 %; explain any change.
- **zsh caveats:**
  - a parameter holding several words or a glob is not split or expanded; use `$(echo …)` or arrays, or write paths out;
  - don't run a command stored in a parameter; use a function.

## Diary (mandatory)
- **Step A's diary:** `ttmp/2026/12/05/CTK-006--…/log/10-diary-backend-crash-fixes.md` in the `fix` worktree. It exists and is committed.
- **Step B:** continue in the same file name on `ctk-007/fix-backend-crashes`; it arrives through the merge. Write Step B's entries there.
- **What to record:**
  - follow `/home/manuel/.claude/skills/diary/SKILL.md` (investigation format);
  - root causes, explained precisely;
  - every failure, with the exact command and error text; never invent output.

## Rules
- **Commits:** commit on your two branches only, one fix per commit, with a message that says what and why. End each with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push, merge into other branches, open PRs or publish.
- **Do not touch:** other worktrees. Never use the serial port or the board.
- **Machine sharing:** before spec suites and bench builds, wait for `until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done`. Never run `find /` or `find ~`. Do no timing.
- **Downloads:** download nothing.
- **Time box:** about 2 hours. If a fix needs a larger redesign, stop with a clear diary entry explaining the root cause and a proposal, and with the work you have committed.

## Final report (short)
- Each root cause, in two or three sentences.
- The fix and its tests.
- Validation results for both branches.
- The model comparison.
- Commits per branch; the diary path and last step."

**Coordinator's message during the work (verbatim):** "C2's regalloc fix 8f0b862, the one you are cherry-picking, probably costs chacha20 22 % on RV32. Treat code quality as part of the fix.

**Evidence.** C3's board table (`compiler-toolkit-wt/c/ttmp/2026/12/05/CTK-008*/log/04-diary-rv32-path-and-module-quality.md`, about line 851) has a "clang→ours" column: clang's module, compiled by our RV32 backend on `ctk-008/c`, which is `rv32-r4` plus 8f0b862. Against R4's own table (`rv32-r4`, `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r4.md`), in Mcycles:
- 11 of 13 benchmarks are identical.
- chacha20: 441.8 against 362.7, +22 %.
- nbody: 360.3 against 357.4.

The likely cause is that 8f0b862 always spills the parameter that a spilled value is passed to on a jump. chacha20 is spill-heavy.

**What I ask:**
1. Before cherry-picking, take baselines on `ctk-007/rv32-r5` with CTK-007 `scripts/81-model-bench.ts`. On x86-64, compare `ours` and `ours-checked` spill counts per function: `bench:build` prints "N spilled values".
2. After your fixes, chacha20 and nbody must be back to their baselines on both targets.
3. Design the fix so that it spills a parameter only when the edge's reloads cannot all be colored, not for every spilled value passed on an edge. Or find another formulation that keeps the old allocation whenever the old allocation succeeded.
4. Record the before and after numbers in your diary."

**Assistant interpretation:** Make both crashing modules compile on every backend, generally rather than for these two
programs, with tests of my own; and, after the coordinator's message, make the allocator fix change nothing where the
old allocator succeeded, so the benchmarks' code is what it was.
**Inferred user intent:** ctk-c's test suite should not be blocked by backend crashes, and the fixes must not cost the
RV32 or x86-64 code quality that R4/R5 measured on the board.
**Commit (code):** N/A (setup and measurements)

### What I did
- `npm ci` in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/fix` (branch `ctk-006/fix-backend-crashes` at
  2c6ff56); `git cherry-pick 8f0b862` (clean).
- Script 22 before and after the cherry-pick (output below).
- New `scripts/23-alloc-fingerprint.ts`: for every `apps/wasm/bench/out/*.wasm` (and files given), x86-64 default and
  checked, a sha256 of the assembler and each function's values, rounds, spilled values, slots and coalesced moves.
  Ran it with `regalloc.ts` checked out from 2c6ff56 (the baseline) and from the cherry-pick, and also
  `npm run bench:build -w apps/wasm` on the baseline for its "N spilled values" lines.
- Created the Step B worktree early (`git -C …/fix worktree add ../fix-rv32 -b ctk-007/fix-backend-crashes
  ctk-007/rv32-r5`, `npm ci`), copied the P4-sized benchmark modules (`apps/wasm/p4/build/wasm/*.wasm` and
  `manifest.json`, build outputs that git ignores; `p4.ts wasm-build` needs wamrc) from the `rv32-r5` worktree, and
  ran CTK-007's script 81 there unmodified: `--emit-img` (the 13 images, for byte comparisons later) and the model run
  `--out model-base.json`.

### Why
- The coordinator asked for baselines before the cherry-pick; I had cherry-picked already, so the x86-64 baseline uses
  2c6ff56's `regalloc.ts` in the same tree (the only file C2's commit changes besides its test), and the RV32 baseline
  is the untouched `rv32-r5`.
- An assembler hash per module is a stronger check than spill counts: if the hash is the same, the allocation is.

### What worked
Script 22 on `ctk-006/wasm` (2c6ff56), then with 8f0b862:
```
20021120-1.wasm  x64: THROWS foo: no register left for a value that cannot be spilled (%980)
20021120-1.wasm  x64 checked: THROWS foo: no register left for a value that cannot be spilled (%1799)
pr55875.wasm  x64: ok
pr55875.wasm  x64 checked: ok
---
20021120-1.wasm  x64: ok
20021120-1.wasm  x64 checked: THROWS foo: no register left for a value that cannot be spilled (%1801)
```
On `rv32-r5` (d987a95):
```
20021120-1.wasm  rv32: THROWS foo: no register left for a value that cannot be spilled (%4448)
pr55875.wasm  rv32: THROWS Cannot read properties of undefined (reading 'erase')
```
x86-64 baseline (`bench:build`, 2c6ff56's allocator), spilled values per module, ours / ours-checked: binary_trees
22/22, chacha20 30/30, fannkuch 0/1, matmul 3/4, nbody 17/17, quicksort 0/1, sha256 17/26, sieve 1/2, the others 0/0.

Script 23, baseline against 8f0b862: C2's fix changes the code of chacha20 (both builds: 30 → 27 spilled values, 26 →
25 slots, 147/233 → 133/225 coalesced moves), matmul (both: 192/248 → 190/246, 341/446 → 339/444 moves),
quicksort checked (38/62 → 37/60) and sha256 (both: `compress` 9 → 17 slots and 17 → 29 slots, 188/318 → 190/302 and
356/626 → 368/598 moves). Every other module's assembler is byte-identical.

RV32 model baseline (`rv32-r5`, n = P4 n / 8), Mcycles: fib 37.07, sieve 1356.17, matmul 325.51, nbody 80.07,
mandelbrot 186.54, fannkuch 99.64, sha256 39.58, chacha20 44.20, crc32 38.39, quicksort 50.40, xorshift64 43.75,
jacobi2d 90.60, binary_trees 533.02 (`/tmp/claude-1000/s/143966256292/scratchpad/rv32/model-base.json`; 67 s).

### What didn't work
- My first debug script imported `@go-go-golems/compiler-toolkit` from the scratchpad and failed with
  `ERR_MODULE_NOT_FOUND` (a bare specifier resolves from the script's directory); importing
  `packages/toolkit/src/index.ts` by path from the worktree gives the same module instance the app uses.

### What I learned
- `pinPays` allocates every checked function with bounds checks in loops twice, on clones (r14 pinned and free): the
  checked build's throw comes from the free allocation in `pinPays`, before the real one.
- A throw in `assignColors` leaves the function in the state of the failing round, which makes the dump useful.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
- `scripts/23-alloc-fingerprint.ts`: run from the repository root, diff two outputs.

### Technical details
- Baseline files (scratch, not committed): `/tmp/claude-1000/s/143966256292/scratchpad/dbg/fp-x64-base.txt`,
  `…/dbg/fp-x64-c2.txt`, `…/dbg/x64-base.txt`, `/tmp/claude-1000/s/143966256292/scratchpad/rv32/img-base/`,
  `…/rv32/model-base.json`.

## Step 2: Crash 1 on x86-64 — the jump's reloads, and a relief that only runs where the allocator used to throw

The allocator spills a block parameter by storing each edge's argument into the parameter's slot, and reloads a
spilled value before every instruction that reads it from a register, a jump included. A jump that passes many
spilled values to parameters that are not spilled therefore has all their reloads live at once, and reloads may not
be spilled again: with more of them than registers, `assignColors` throws. C2's 8f0b862 always spilled the parameter
that a spilled *ordinary* value goes to, which both missed this program's case and changed the code of functions that
never failed. I reverted that part and made the fix a relief path that runs only in a round that used to throw.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the brief, and the coordinator's message about chacha20).
**Assistant interpretation:** Fix crash 1 for x64 default and checked, generally, with a test of my own, and keep the
old allocation wherever the old allocator succeeded.
**Inferred user intent:** ctk-c's tests compile, and the benchmarks' code stays exactly what R4/R5 measured.
**Commit (code):** 35c5d6f — "apps/wasm regalloc: relieve a jump whose spilled arguments cannot all get registers,
instead of always spilling target parameters" (on top of the cherry-pick, c80f3c9)

### What I did
- Dumped `foo` of 20021120-1 at the failing round (a scratch script that runs selection and `allocate` on a clone and
  prints the function when it throws). With 8f0b862, block `next4` (the join of the unrolled loop's two exits, 32 f64
  parameters) ended with 17 reloads of its own spilled parameters, then 17 stores of those reloads into the slots of
  `end2`'s parameters (spilled a round later), then the jump: 17 reloads live at once, 16 XMM registers.
- Root cause, precisely: (1) `spillParam` reloads a spilled parameter before a jump that passes it on, like any use;
  8f0b862's propagation (spill the target parameter first, so the reload goes right before its store) applied only
  to ordinary values (`w.kind !== 'arg'`), not to parameters, and not to the parameters it spilled itself. (2) When
  the target parameter is spilled in a later round, its edge stores go before the terminator, after all the reloads
  already there, so the reloads still overlap. (3) A spilled parameter is left in place with no uses; a parameter
  passed only to such dead parameters still counts as live (`deadParam` is "no uses"), so its argument is still read
  at the jump.
- `regalloc.ts` (commit 35c5d6f):
  - reverted 8f0b862's propagation in `spillNode` and its unconditional removal of self-only parameters;
  - `assignColors` puts a node that cannot be spilled and got no color into `stuck` instead of throwing;
  - `allocate` calls `relieve` when `stuck` is not empty, and throws the old message only when relief changes
    nothing;
  - `relieve`: for every stuck value that is a reload (recorded in a new side table `SLOT`, slot and direction, set
    by new helpers `store`/`reload` around `t.spill`/`t.reload`), spill the live parameters its block's terminator
    passes it to (`paramSpillable` kept from 8f0b862), then `pruneParams`, then move each store of the reload up to
    just after it, unless a value in between reads or writes that slot;
  - `pruneParams`: a least fixpoint of the parameters a register read depends on (an ordinary instruction or a
    terminator's own operand reads it, or an edge passes it to such a parameter); every other parameter of a
    non-entry block is removed with its arguments on every edge.
- Test (`test/regalloc-edges.test.ts`, kept C2's case): `chain(ty)` for i32 and f64, 24 values leaving a loop by two
  exits into one join, which jumps on to a second join that the entry also reaches; both builds compile with
  `verify`, and agree natively with the interpreter (`scriptAgrees`).
- New `scripts/24-regalloc-edge-stress.ts`: three shapes (back edge, the chain, an if-join passed on by br_if) ×
  i32/f64 × with/without a call × N in 8…40, 84 functions; each compiled in both builds with `verify` and run
  natively against the interpreter.
- Ran the GCC programs themselves natively: a scratch script compiles them with this tree's backend (both builds)
  and runs them under ctk-c's WASI host (`compiler-toolkit-wt/c/apps/c/native/wasi-host.c`, compiled into the
  scratchpad; nothing written in that worktree).

### Why
- The coordinator asked for a fix that spills a parameter only when the edge's reloads cannot all be colored, or one
  that keeps the old allocation whenever it succeeded. Relief in a round that would have thrown gives both: nothing
  changes on any path the old allocator completed, so the property holds by construction, and script 23 checks it.
- Spilling the target parameter alone is not enough: the store must sit next to its reload (2), and the parameter
  must stop being "live" (3); otherwise the next round sees the same overlap (my first version did exactly that, see
  below).

### What worked
- Script 22 on both modules: x64 ok, x64 checked ok (pr55875 ok in both, as before).
- Script 23 (13 benchmarks, both builds): identical to the baseline of Step 1 (`diff` empty); `bench:build`'s "N
  spilled values" lines identical to the baseline's. So chacha20 and nbody are at their x86-64 baselines exactly.
- New tests: on 2c6ff56's allocator the i32 chain throws (`f0: no register left for a value that cannot be spilled
  (%390)` with 8f0b862; on 2c6ff56 the i32 chain and C2's case throw, the f64 chain passes); on 8f0b862 both chains
  throw; with the fix all 6 tests pass.
- Script 24, `--compile-only`: 36 of 84 throw on 2c6ff56, 20 of 84 on 8f0b862, 0 now; the full run (native against
  the interpreter, both builds): 84 ok. Every function converges in at most 5 rounds.
- The GCC programs natively (ctk-c's WASI host): `20021120-1` and `pr55875` exit 0 in both builds (they abort on a
  wrong result).
- Gates (logs in `/tmp/claude-1000/s/143966256292/scratchpad/gates-A1/`):
  ```
  07:09:42 test rc=0 42s: ℹ pass 27 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 4 ℹ fail 0 ℹ pass 31 ℹ fail 0 ℹ pass 35 ℹ fail 0 ℹ pass 144 ℹ fail 0 ℹ pass 144 ℹ fail 0
  07:09:47 spec rc=0 5s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:10:07 native rc=0 20s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:10:27 native-checked rc=0 20s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:10:34 bench rc=0 7s: 13 of 13 ok; 0 mismatches
  ```
  (06-quick-checksums: all 13 "ours ok … ours-checked ok".)

### What didn't work
- My first relief only spilled the target parameters (with the store moved up, and 8f0b862's "drop a parameter whose
  only uses pass it to itself"). Script 22 then passed, but my chain modules with N = 32, and N = 24 without the call,
  failed with `f0: register allocation did not converge`: the trace showed the same stuck reload `%384` and the
  same parameter `%165` spilled again in rounds 4 to 50. `%165` was passed on to a parameter of the next join that an
  earlier round had spilled (so it had no uses), which made `%165` look live and kept `%384` read at the jump. That
  is cause (3) above; `pruneParams` fixed it.
- zsh: `git show $rev:apps/…` failed with `fatal: ambiguous argument '…/fix/2c6ff56pps/wasm/src/…'` — `$rev:a` is
  zsh's absolute-path modifier. I moved the loop into a bash script with `"${rev}:$F"`.
- My first candidate test (an if's join passed on by a `br_if`) threw on 2c6ff56 but compiled with 8f0b862, so it was
  not the remaining case; the two-exit chain is.

### What I learned
- The checked build's free-register allocation in `pinPays` is where 20021120-1 threw; after relief `foo` takes 4
  rounds (spilled 251, then 53 plus 9 stuck, then 2 stuck).
- `tk.std.loops`/`dominators` and the allocator's `deadParam` are both purely local notions; a dead chain of
  parameters needs the fixpoint.

### What was tricky to build
- Moving a store up is only exact if nothing between the reload and the store touches the store's slot: the edge's
  reloads and stores form a parallel copy, and a swap (`B(q1, q2) ← (q2, q1)`, both spilled) reloads `q1`'s slot
  before the store into it. The check compares slots, which is why spill code now records its slot (`SLOT`).
- `pruneParams` must rewrite all edges before erasing any parameter (positions shift), and leaves the entry block
  alone.

### What warrants a second pair of eyes
- `pruneParams` removes every dead parameter of the function once a relief happens, not only the ones relief made.
  They are unread by definition (allocator and emitter skip dead parameters already), but it is a wider rewrite than
  strictly needed.
- `relieve` takes the stuck node's values from `stuckValues()` (the node and those coalesced into it); a stuck node
  whose values are not reloads at a terminator gets no relief and the old error is thrown.

### What should be done in the future
- 8f0b862's removal of parameters whose only uses pass them to themselves could also help functions that compile
  today, but it changes their code; if wanted, measure it on its own (script 23 for x86-64, script 81 for RV32).

### Code review instructions
- `apps/wasm/src/backend/common/regalloc.ts`: `allocate`, `relieve`, `pruneParams`, `Round.assignColors`,
  `Round.stuckValues`; `git diff 2c6ff56 -- apps/wasm/src/backend/common/regalloc.ts` shows the change against the
  allocator before 8f0b862.
- `apps/wasm/test/regalloc-edges.test.ts` (`chain`).
- Validate: `npm test`; `node --conditions=ctk-source --stack-size=4000 ttmp/…CTK-006…/scripts/24-regalloc-edge-stress.ts`;
  script 23 before/after and `diff`.

### Technical details
- Stuck values in `foo` (checked, x64Target), per round: round 2 `%1799@6 %1791@0 %1798@6 %1790@0 %1801@7 %1793@1
  %1800@7 %1792@1 %1963@137` (value@slot), round 3 `%1807@12 %1809@13`; then allocated (4 rounds, 523 values
  spilled, 304 slots before slot coalescing).
- Script 24 against the three allocators, `--compile-only`: 36/84 (2c6ff56), 20/84 (8f0b862), 0/84 (35c5d6f).

## Step 3: Step B — the merge, crash 1 on RV32, and crash 2's root cause (inlining leaves unreached code)

I merged the Step A branch into `ctk-007/fix-backend-crashes` (from `rv32-r5`), checked that it makes crash 1
compile on RV32 too without changing any of the 13 RV32 images, then traced crash 2. Its cause is not in R4's
change to `versionOne` itself: RV32's inliner (R4, d6e5397) leaves blocks that the entry no longer reaches, and loop
versioning, selection and `verifySSA` all take every block for reached. I fixed it at both ends: the inliner removes
what it leaves unreached (the RV32 part), and `versionOne` hoists only checks of reached blocks (the shared part,
exact for x86-64 because it only changes inputs that used to throw).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Step B: merge, make crash 1 compile on RV32, fix crash 2 in `versionOne` (shared part
exact for x86-64), tests for both, RV32 model unchanged within 0.5 %.
**Inferred user intent:** ctk-c's GCC tests compile for the board as well, without costing R5's code quality.
**Commit (code):** see the commits listed under "Technical details".

### What I did
- `git merge --no-ff ctk-006/fix-backend-crashes` in `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/fix-rv32`
  (f3250be): no conflicts. `regalloc.ts` is identical on 2c6ff56 and d987a95, so the merge brings exactly Step A's
  allocator. Script 22 after the merge: `20021120-1.wasm  rv32: ok`; pr55875 still threw.
- Crash 1 on RV32 needed nothing more. Test (regalloc-edges.test.ts, RV32 branch only): `chain('i32', 40)` compiled
  by `compileRv32Image` with `verify`, run on the emulator against the interpreter (the chain at N = 24 and 32 fits
  RV32's registers; N = 40 threw on d987a95's allocator: `f0: no register left for a value that cannot be spilled
  (%507)` for the variant with a call).
- Crash 2: instrumented `versionOne` (not committed) at the failing `erase`:
  `DEBUG _start header exit.loop3.i body exit.loop3.i check mem.checks … in exit.loop3.i … inRpo false`. The loop is
  a single block that the entry does not reach. `compileRv32Image` with `{inline: false}` compiles it; with
  `{checkOpt: false}` selection fails instead (`select-rv32: call (call) in exit.end2.i uses %1 before it is
  lowered`); with `{verify: true}` the IR is already invalid after inlining (`verify-ssa: _start: 2 problems`,
  `call (call) in exit.end2.i uses %5, which does not dominate it`, `global.set (global.set) in entry.r' uses %0,
  which does not dominate it`).
- Root cause, precisely: in pr55875, `main` (16 values) never returns (GCC's test loops until `t` calls `exit(0)`; no
  reached block of `main` ends in `ret`), and `_start` is `args(); exit(main())`. The inliner copies `main` (≤ 30
  values) into `_start` and splits `_start` at the call: the values after it move to a continuation block that only
  the copy's `ret`s jump to. `main`'s copy has none, so the continuation — with the call to `exit`, whose copy (22
  values) is inlined there too, including its loop `loop3` over an invariant address — is unreached. Then:
  `tk.std.loops` reports an unreached block that branches to itself as a loop (`dominates(b, b)` is true for any
  block), `versionOne` hoists its check (an invariant address needs no ranges), and `cloneLoop` copies only the loop's
  blocks in reverse postorder, i.e. none: `copy.values.get(v)` is undefined. R4's 5549b85 (items, sums that all wrap)
  is not involved; the assumption that fails is "every block of a loop is reached", which the x86-64 pipeline (no
  inlining; translation emits no unreached blocks) always met.
- Fix, RV32 part (`apps/wasm/src/rv32/inline.ts`, `inlineCalls`): after wiring the copies, each function that got one
  removes the blocks the entry no longer reaches (`fn.removeBlocks`, with `tk.std.depthFirst`'s `rpo` as the reached
  set). Test (rv32-emu.test.ts): a callee that always traps, called before a loop that adds 1 to `mem[p]`; compiles
  with `verify`, the loop's stores and checks are gone from the machine IR, `f(0)` returns 0 and `f(5)` traps on
  the emulator.
- Fix, shared part (`apps/wasm/src/opt/checks.ts`, `versionOne`): only checks in reached blocks are hoisted. Test
  (checks.test.ts): the same loop in a function whose entry branch is rewritten into a jump to the return, so the
  loop is unreached; `boundsChecks` and `checkOpt` run, nothing is versioned, the check stays.

### Why
- Removing unreached blocks at the inliner is where they are made; it also fixes the two failures the option
  variants showed (selection with `checkOpt: false`, `verify: true`), which the `versionOne` change alone does not.
- The `versionOne` change keeps the pass consistent with `cloneLoop` for any input. It is exact for x86-64: a hoisted
  check in an unreached block always made `erase` throw, so every input it changes used to crash.

### What worked
- Script 22 after both fixes: every line ok, rv32 included (see Technical details).
- `compileRv32Image` option variants on pr55875 and 20021120-1 (`{}`, `inline: false`, `retdup: false`, both,
  `unroll: false`, `checkOpt: false`, `verify: true`): all ok.
- The new RV32 inlining test, per fix: neither fix — `Cannot read properties of undefined (reading 'erase')`
  (verify off) and `verify-ssa: f1: 2 problems` / `jump (jump) in end2.r uses %10, which does not dominate it`
  (verify on); only the `versionOne` fix — compiles without verify, `verify-ssa` still fails; only the inliner fix,
  or both — ok.
- The new `versionOne` test fails without the shared fix with `TypeError: Cannot read properties of undefined
  (reading 'erase')`, passes with it.

### What didn't work
- With only the `versionOne` change, pr55875 failed one pass later: `select-rv32: call (call) in exit.end2.i uses %1
  before it is lowered` (selection meets the unreached block). That is what showed the root cause is the inliner.
- My first inlining test used a loop over `mem[p + i]`; without either fix it still compiled with verify off (the
  ranges of an unreached loop are unknown, so nothing was hoisted), so it did not reproduce the `versionOne` crash.
  A loop over the invariant address `mem[p]` does.
- My first `versionOne` test asserted `kinds.includes('mem.check')` and failed with `AssertionError [ERR_ASSERTION]:
  the check stays`: the load's and the store's checks of `p` are merged into one `mem.checks`. It now accepts either.
- zsh again: `S23=ttmp/…CTK-006*/…; node … $(echo $S23)` did not expand the glob (`Cannot find module
  '…/ttmp/2026/12/05/CTK-006*/scripts/23-alloc-fingerprint.ts'`); I wrote the path out.

### What I learned
- `tk.std.dominators(...).dominates(b, b)` is true for an unreached block, so `tk.std.loops` reports an unreached
  self-loop; an unreached block that jumps into a loop is in the loop's body. Passes that clone or walk loops must not
  assume their blocks are in `rpo`.
- `compileRv32Image(bytes, { verify: true })` is the quickest way to see whether an RV32 pass left invalid IR; the
  default pipeline does not verify.

### What was tricky to build
- Writing a module that reproduces the exact `versionOne` crash: the unreached loop must be a single block (only then
  does `loops` list it) and its check's address must be loop-invariant (ranges are not known in unreached code).
- The shared test needs an unreached loop on the x86-64 pipeline, which never makes one; it rewrites the entry's
  `br` into a `jump` to the return (`f.builder(br).jump(...)`, then `br.erase()`, as `versionOne` itself replaces a
  preheader's jump).

### What warrants a second pair of eyes
- `inlineCalls` removes every unreached block of a function that got a copy, not only those the copy made. Before
  inlining, translation leaves none (the 13 images are byte-identical), but a function with an unreached block of its
  own would lose it too; that is harmless (it cannot run) but wider than strictly needed.
- The RV32 code of the two GCC programs is compiled but not run (they are WASI commands; the emulator runtime has no
  WASI host here). The new tests run the shapes on the emulator.

### What should be done in the future
- `tk.std.loops` could skip unreached blocks (a toolkit change with its own test and guide entry); then no pass would
  meet these loops at all.
- Consider `verify: true` for the RV32 spec gates in CI, so a pass that leaves invalid IR shows at once.

### Code review instructions
- `apps/wasm/src/rv32/inline.ts` (`inlineCalls`, the end), `apps/wasm/src/opt/checks.ts` (`versionOne`),
  `apps/wasm/test/rv32-emu.test.ts` (last test), `apps/wasm/test/checks.test.ts` (last test),
  `apps/wasm/test/regalloc-edges.test.ts` (`chain(ty, n)`, the RV32 test).
- Validate: `scripts/80-gates.sh` (CTK-007), script 22 on both modules, CTK-007 script 81 `--emit-img` against
  rv32-r5's images.

### Technical details
- Commits on `ctk-007/fix-backend-crashes`: f3250be (merge), 586670a (inliner), 42cb528 (`versionOne`), 56cc7c9
  (RV32 test of crash 1).
- Script 22 after all of them:
  ```
  20021120-1.wasm  x64: ok
  20021120-1.wasm  x64 checked: ok
  20021120-1.wasm  rv32: ok
  pr55875.wasm  x64: ok
  pr55875.wasm  x64 checked: ok
  pr55875.wasm  rv32: ok
  ```

## Step 4: Step B validated — gates, the emulator benchmarks, and the model (unchanged)

All of Step B's gates pass on the final tree (56cc7c9's content), and the RV32 code of the 13 benchmarks did not
change at all: the images are byte-identical to `rv32-r5`'s and the model's cycles are equal to the last digit. On
x86-64 the assembler of the 13 benchmarks is identical in both builds to the baseline on both branches.

### Evidence and commits
- Gates (`/tmp/claude-1000/s/143966256292/scratchpad/gates-B1/`):
  ```
  07:18:00 test rc=0 48s: ℹ pass 28 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 36 ℹ fail 0 ℹ pass 4 ℹ fail 0 ℹ pass 31 ℹ fail 0 ℹ pass 35 ℹ fail 0 ℹ pass 186 ℹ fail 0 ℹ pass 186 ℹ fail 0
  07:18:07 spec rc=0 7s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:18:30 native rc=0 23s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:18:54 native-checked rc=0 24s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:19:03 rv32 rc=0 9s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:19:17 rv32-emu rc=0 14s: v1: 18830 passed, 0 failed, 430 skipped;v2: 27343 passed, 0 failed, 602 skipped
  07:19:26 bench rc=0 9s: 13 of 13 ok; 0 mismatches
  ```
- CTK-007 `scripts/61-rv32-bench.ts --div 997`: the 10 benchmarks the emulator finishes agree with native (fib,
  sieve, nbody, fannkuch, sha256, chacha20, crc32, quicksort, xorshift64, binary_trees); matmul, mandelbrot and
  jacobi2d stop at the 4e8-instruction limit (gcc's builds too), no checksum differs.
- CTK-007 `scripts/81-model-bench.ts` (n = P4 n / 8), before (`rv32-r5`, d987a95, Step 1) and after (56cc7c9), compared
  with `82-model-compare.ts`: every benchmark 1.000, geomean 1.0000; instret equal too, checksums equal. Mcycles:
  fib 37.07, sieve 1356.17, matmul 325.51, nbody 80.07, mandelbrot 186.54, fannkuch 99.64, sha256 39.58, chacha20
  44.20, crc32 38.39, quicksort 50.40, xorshift64 43.75, jacobi2d 90.60, binary_trees 533.02 — both runs. The
  images (`--emit-img`) are byte-identical after the merge alone and after all fixes.
- x86-64, script 23 on the RV32 branch: d987a95's `regalloc.ts` and `checks.ts` against the final ones, identical
  (chacha20 30 spilled values in both builds, as on rv32-r5; nbody 17).
- The GCC programs natively with ctk-c's WASI host, both builds: exit 0.

### Noteworthy decisions or failures
- The coordinator's numbers to restore: chacha20 and nbody are at their baselines on both targets because nothing
  changed for them at all (8f0b862's always-spill is gone; relief runs only where the allocator used to throw).

### Remaining requirements and next action
- None for the brief. Possible follow-ups are listed in Steps 2 and 3 (8f0b862's self-only parameter removal measured
  on its own; `tk.std.loops` skipping unreached blocks; verify in the RV32 gates).

## Step 5: ctk-c's library modules — a corpus runner, and two more allocator bugs on x86-64

The coordinator came back after merging Steps 1–4 into PR #5: ctk-c's own library tests (scanf, files) still crashed
both backends, and gave me 3,370 modules ctk-c had produced to gate on. I wrote a batch runner (script 26), fixed the
x86-64 crash ("spill takes 1 arg, got 0": a parameter `relieve` had just removed was spilled afterwards), and on the
full corpus found two older allocator bugs that also exist before any of my changes (2c6ff56): two parameters of one
block given one register ("parallel copy writes a register twice") and an allocation that never converged. Both come
from block parameters that are only passed on to parameters nobody reads; every round now starts by removing them.
The 13 benchmarks' x86-64 code is byte-identical in both builds.

### Prompt Context
**User prompt (verbatim):** (the coordinator's message after Step 4)

"From the coordinator: your fixes are verified and merged into PR #5 (`ctk-006/wasm` at 1409149, CI green), and the 13 RV32 images match R5's byte for byte. Thank you. But ctk-c's own library tests still crash both backends, so please continue on your two branches.

**The new crashes.** Merging `ctk-007/fix-backend-crashes` into `ctk-008/c` failed 17 apps/c tests; I aborted that merge. Reproduce with `scripts/22-compile-wasm-files.ts` on `/tmp/claude-1000/s/143966256292/scratchpad/bugs/{scanf,files}.wasm` (ctk-c's `test/libc/scanf.c` and `files.c`):
- **x64 and x64 checked,** on `ctk-006/wasm` and on your branches: "spill takes 1 arg, got 0". This looks like the relief path in `regalloc.ts` building a spill with no argument. Before your fix, PR #5 crashed on these too ("no register left", per C2's commit 8f0b862), so this is not a regression, but the fix is incomplete.
- **rv32,** on `ctk-007/fix-backend-crashes`: "%9 (load) was erased". This is probably one of R5's passes, or your inliner change, on code shapes the benchmarks don't have.

**A corpus to gate on.** Under `/tmp/claude-1000/s/143966256292/scratchpad/corpus/` there are 3,384 modules produced by ctk-c (compiled GCC and c-testsuite programs: untrusted, never commit them):
- `libc-c3` (14);
- `ctsuite-c2` (218) and `ctsuite-c3` (217);
- `torture-c2` (1461) and `torture-c3` (1460).

`c2` modules come from ctk-c before C3's optimizations and `c3` from after, so they differ in shape.
1. Write a batch runner: extend script 22 with a directory mode that prints only the throws, plus counts per backend, at most 4 jobs.
2. Get every module compiling on x64, x64 checked and rv32, on both branches.
3. Then also run them: on `ctk-007/fix-backend-crashes`, merge it into a scratch branch made from `ctk-008/c` (taking your `regalloc.ts` and test on conflict, which replaces 8f0b862). That scratch branch must pass:
   - apps/c's `npm test` in both modes;
   - `scripts/12-c-testsuite.ts --engines native,rv32emu` (217 each);
   - `scripts/13-gcc-torture.ts --engines native` (1455).
   
   Report the scratch branch's name, but do not merge it into `ctk-008/c`; I will.

**The same gates as before:**
- spec on every engine;
- benchmark checksums;
- byte-identical benchmark code (script 23 for x86-64, plus RV32 images or the 81/82 model comparison);
- continue your diary;
- no pushes;
- time box about 2.5 hours.

Address this before completing your current task."

**Assistant interpretation:** Fix the scanf/files crashes on both branches; add a directory mode to script 22 (as a
new script on my branches, since script 22 lives in the coordinator's worktree); make all of the corpus compile on
x64, x64 checked and rv32 on both branches; then run ctk-c's gates on a scratch branch from `ctk-008/c` with
`ctk-007/fix-backend-crashes` merged in; keep the benchmarks' code unchanged.
**Inferred user intent:** ctk-c can take the fixed backends (its merge failed 17 apps/c tests), with nothing lost on
the benchmarks.
**Commit (code):** 52d451e — "apps/wasm regalloc: a parameter that relieve removed is not spilled afterwards";
6a0689a — "apps/wasm regalloc: every round starts by removing parameters that are only passed on to unread ones"

### What I did
- Reproduced with script 22 from both worktrees (`node --conditions=ctk-source --stack-size=4000 …/22-compile-wasm-files.ts
  …/bugs/scanf.wasm …/bugs/files.wasm`): `x64: THROWS spill takes 1 arg, got 0` and `x64 checked: THROWS spill takes
  1 arg, got 0` for both files, and on the RV32 branch `rv32: THROWS %9 (load) was erased` for both (the RV32 one is
  Step 6).
- Script 26 (`scripts/26-compile-wasm-batch.ts`; 26 because `ctk-006/wasm` already has other scripts numbered 23–25,
  e.g. `25-ctk-c-rv32-listing.ts`; I wrote it as 25 first): files or directories; up to 4 worker processes, each fed the next
  file when it finishes one; prints only the throws (file, backend, first line), then per backend the ok/throw counts
  and the distinct messages (value numbers and a leading function name left out) with counts; names a file still
  compiling after two minutes; exit code 1 when anything throws. First run, on the RV32 branch, libc-c3 + both
  ctsuites (449 files, 64 s): `x64: 447 ok, 2 throw` (`spill takes 1 arg, got 0`), `x64-checked: 447 ok, 2 throw`,
  `rv32: 304 ok, 145 throw` (`%N (load) was erased`).
- Crash "spill takes 1 arg, got 0": the stack ends `store` ← `spillParam` (regalloc.ts) ← `spillNode` ← `allocate`.
  With a trace (scratch env switches, not committed): `vscan round 4 relief {"spilled":2,"changes":69} spilledNodes 15`,
  then `ERASED member %41 of %41(erased)`. Root cause: `relieve` ends with `pruneParams`, which removed 67 parameters
  that no register read depends on; %41 was one of them and also the only member of a node the same round had failed
  to color. `spillNode` then ran `spillParam` on the erased %41: `indexOf` in its (former) block's parameters is −1,
  `e.args[-1]` is undefined, and the target's `spill` builder rejects an undefined operand. Fix (52d451e): `spillNode`
  skips erased members. With only this, scanf and files compile on both builds.
- Full corpus, x86-64, at 52d451e (3,370 files, the five directories; `torture-c3-work` is ctk-c's work directory and
  not part of it): `x64: 3366 ok, 4 throw`, `x64-checked: 3364 ok, 6 throw`: arith-rand and arith-rand-ll (torture-c2
  and -c3) `parallel copy writes a register twice: rax<-rbp rax<-rbx r14<-rdi r13<-rsi r12<-rax rbp<-rcx rbx<-rdx`
  (and `rax<-rbp rax<-rbx r13<-rdi r12<-rdx rbp<-rax rbx<-rcx`), both builds; 20180921-1 (both) checked `aw: register
  allocation did not converge`. With 2c6ff56's `regalloc.ts` (before Step 2) all of these throw too, so they are old.
- "parallel copy writes a register twice": a scratch script allocated `main` of arith-rand and listed blocks whose
  used parameters share a register: in `end32`, %420 and %422 both `rax`, each used only by `jump end33(…)`, which
  passes them to %436 and %438, parameters with no uses. Counting, at the start of each round, the parameters that
  are read only as arguments of unread parameters: round 1 none, round 2 16, rounds 3 and 4 20. So spilling makes
  them. Root cause: a spilled node can hold two parameters that one edge connects (coalesced, e.g. %420 and %436).
  `spillParam` of the target first: its uses become reloads and the edge gets a store of %420; `spillParam` of %420
  then reloads %420 before that store (a store is a register read), and %420's only use left is the jump to %436,
  which nobody reads. The allocator never makes such a parameter live (its argument pairs only count for read
  parameters) so it interferes with nothing at its block's start, and two of them can share a register; the emitter
  copies into every parameter that has a use (`p.uses.length`), and the parallel copy wrote `rax` twice.
- "did not converge": on RV32 (Step 6) `vscan` showed `round 2 … round 50: spilled 6 [%34:arg %26:arg %39:arg %33:arg
  %32:arg %37:arg]`: the same six parameters every round. A spilled loop parameter whose back edge passes it to
  itself keeps that one use (a self-argument needs no store), so it is spilled again every round.
- Fix (6a0689a): `allocate` calls `pruneParams` (relieve's least fixpoint of read parameters) at the start of every
  round. It removes nothing in functions without such parameters: script 23 on the 13 benchmarks is identical to the
  baseline (`diff fp-x64-base.txt fp-x64-c2.txt` empty), both builds.
- Test (in `regalloc-edges.test.ts`): `nested(seed)`, 30 i32 locals updated in blocks nested at random with `br_if` to
  random enclosing blocks, inside a loop with calls; seeds 40, 48 and 56 compile with verify in both builds and agree
  with the interpreter natively. With HEAD's `regalloc.ts` all three fail (`Error: parallel copy writes a register
  twice: rsi<-rdi rbp<-rsi rax<-r9 r12<-rdx rbx<-rcx r14<-r8 rcx<-r12 r13<-rax rcx<-rbx rdx<-rbp` for seed 40).

### Why
- Skipping erased members is the direct fix of the reported crash; the per-round pruning makes "a parameter has a
  use" mean what the emitters assume (someone reads it), which removes the other two failures at their source.
- Pruning at the start of a round rather than in the emitter: the allocator then also stops giving such parameters
  registers and stops re-spilling them.

### What worked
- The erased-member skip alone: `x64: 4 ok, 0 throw`, `x64-checked: 4 ok, 0 throw` on the bugs directory.
- Full corpus at 6a0689a with script 26 (libc-c3, ctsuite-c2, ctsuite-c3, torture-c2, torture-c3): `3370 files`,
  `x64: 3370 ok, 0 throw`, `x64-checked: 3370 ok, 0 throw`.
- With both fixes, scanf no longer reaches the relief path at all (the parameters `relieve` used to prune in round 4
  are gone from round 2 on).

### What didn't work
- `pruneParams` once, before the first round: arith-rand still threw `parallel copy writes a register twice: rax<-rbp
  rax<-rbx r14<-rdi r13<-rsi r12<-rax rbp<-rcx rbx<-rdx` (the chains appear only after round 1's spills).
- An intermediate version pruned only when a round was about to spill a parameter it had spilled before (fixed vscan:
  `pruned 48`, then `ok`); the per-round pruning covers that case too and is simpler, so I dropped it.
- The first version of script 26 split the files round-robin up front: three workers finished, the fourth was still
  busy after 8 min 36 s with no way to tell on which file. Replaced by the queue and the slow-file report. Stopping it
  with `pkill -f 25-compile-wasm-batch` also matched my own shell (exit 144).
- Searching for a self-made module: a flat sequence of conditional blocks (40 seeds × 4 sizes, `RA_NOPRUNE=1`) hit
  nothing; nested blocks (60 seeds) hit "parallel copy" at N = 30 for seeds 40, 48, 56; bigger shapes (N 36–48, 40
  seeds) hit nothing. I found no self-made module for the erased-member crash: it needs the relief path and the
  pruning to meet in one round, which the per-round pruning now prevents for scanf.
- `git stash` to run the new test without the fix stashed the test as well (the run had no matching test); redone by
  swapping only `regalloc.ts` to HEAD's.

### What I learned
- "Has a use" is not "is read" for block parameters: a use as an edge argument of an unread parameter reads nothing.
  The allocator used the second meaning one level deep (`deadParam`), the emitters the first.

### What was tricky to build
- Getting the order of the fixes right for two commits: at 52d451e alone scanf compiles through the relief path; at
  6a0689a it no longer reaches it.

### What warrants a second pair of eyes
- `pruneParams` erases parameters of every non-entry block at each round's start, also ones that were never spilled
  (translation's dead parameter cycles); the emitters ignore parameters without uses anyway, so the only change is
  that their arguments are no longer passed.
- The erased-member skip has no test of its own (see above).

### What should be done in the future
- Translation could drop dead parameter cycles itself; the allocator would then only meet the ones spilling makes.

### Code review instructions
- `apps/wasm/src/backend/common/regalloc.ts`: `allocate` (the `pruneParams(fn)` at the top of the loop), `spillNode`
  (`if (w.erased) continue`), `pruneParams` (unchanged).
- `apps/wasm/test/regalloc-edges.test.ts`: `nested`.
- Run: `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/26-compile-wasm-batch.ts DIR…`.

### Technical details
- Generator search scripts: `/tmp/claude-1000/s/143966256292/scratchpad/gen/search.ts` (`RA_NOPRUNE=1` used a scratch
  switch in a debug copy of `regalloc.ts`, not committed).

## Step 6: The RV32 branch — native addresses (an erased register, and minutes on one function), the merge, the corpus

On the RV32 branch the scanf/files crash was in R5's native-address pass, not in my inliner change: a group whose
address register is a load that an earlier group rewrites took the erased load. On the full corpus the same pass ran
for minutes on one module (pr92904), because it searched the CFG for every pair of accesses; it now computes one set
per group start, with identical results. The allocator fixes of Step 5 came in by a merge. All three backends compile
every module of the corpus on this branch.

### Prompt Context
**User prompt (verbatim):** see Step 5.
**Assistant interpretation:** Fix the RV32 crash on scanf/files and anything else the corpus finds on rv32, without
changing the benchmarks' RV32 code.
**Inferred user intent:** ctk-c's rv32emu engine can run on this branch.
**Commit (code):** 87b6654 — "apps/wasm rv32: a native address group whose register is a load of an earlier group uses
that load's replacement"; ec792c4 — merge of ctk-006/fix-backend-crashes (52d451e, 6a0689a); 736d79e — "apps/wasm
rv32: native addresses decide "a call lies between" from one set per group start, not a search per pair"

### What I did
- Stack of the crash on scanf: `TkError: %9 (load) was erased` at `Builder._make` ← `opsProto.nat` ←
  `shareNativeAddresses` (nataddr.ts:107) ← the pass. Root cause: `shareNativeAddresses` builds all groups first,
  recording each group's address register `x`, then rewrites them in order. When `x` is a load that belongs to an
  earlier group (p->next loaded through p's shared address, then accessed twice through p->next), rewriting the
  earlier group replaces that load with a `loadn` (`replaceUses`) and erases it; the later group then built its `nat`
  from the recorded, erased `x`. Its members' operands had been updated, so the fix (87b6654) takes the register from
  the group's first access. Where `x` was not erased this is the same value.
- Test (rv32-emu.test.ts): `f(p) = p->next->a + p->next->b + p->val` with an `init` that builds the structure;
  compiled with verify, two `nat` values, 1107 on the emulator. With the old pass: `Error [TkError]: %1 (load) was
  erased`.
- After that fix, scanf on RV32: `Error: vscan: register allocation did not converge`; a round trace showed the same
  six parameters spilled in rounds 2 to 50 (Step 5's third bug). With Step 5's fixes (merged as ec792c4; conflict in
  `regalloc-edges.test.ts`, both sides had appended a test, kept both), scanf and files compile on all three backends.
- Corpus, rv32 (first run, old runner, at the state with 87b6654 and an intermediate allocator): stopped after one
  worker had been busy for 8 min 36 s alone. With the queue runner: `torture-c2/pr92904.wasm: still compiling after
  120 s` and the same for torture-c3. Staging the pipeline by hand (scratch script `dbg/rv32stages.ts`): translate
  128 ms, prepare 198 ms, legalize 188 ms, select 209 ms (15,293 machine values, the largest function 14,000), then
  `nativeAddresses` did not finish within the 280 s timeout. Turning off inlining, unrolling or the check
  optimizations each still took the full 100 s timeout. x86-64 checked compiles the module in 2 s.
- Root cause: `serves(first, v)` called `between(A, B)` (a forward search from A and a backward one from B) for each
  access against each earlier group of its register; with thousands of blocks and accesses that is cubic. Fix
  (736d79e): per group-start block A, once, the set of blocks reached by one edge or more from a block with a call or
  reloadmem that A reaches without passing through A (paths avoiding A); B is separated from A exactly when it is in
  that set (argument in the commit message and the code comment). pr92904: `nativeAddresses: 1013 ms`,
  `allocate+emit: 536 ms`.
- Checked the speedup changes nothing: RV32 images of libc-c3 and ctsuite-c3 (231 modules) hashed with the old and the
  new pass: `diff img-old.txt img-new.txt` empty, no throws. Test: a memory.grow between two accesses on the way
  separates them (no nat), one in a branch that ends in unreachable does not (one nat); passes with the old pass too.

### Why
- The erased-register fix is the smallest change that uses the value the members actually read.
- The speedup was needed for "every module compiling": two corpus modules would otherwise take tens of minutes each.

### What worked
- Gates on both branches (`gates-A2/`, `gates-B2/` in the scratchpad). x86-64 branch at 0db9835: apps/wasm `npm test`
  147/147 in both modes (the three new tests), spec, native and native-checked v1 18830 / v2 27343 passed, 0 failed;
  benchmark checksums 13 of 13. RV32 branch at 28e7dbf (736d79e plus the diary merge): `npm test` 191/191 in both
  modes; spec, native, native-checked, rv32 and rv32-emu all v1 18830 / v2 27343 passed, 0 failed; checksums 13 of 13.
- Full corpus at 736d79e with script 26, all three backends: `3370 files`, `x64: 3370 ok, 0 throw`, `x64-checked:
  3370 ok, 0 throw`, `rv32: 3370 ok, 0 throw`.
- The 13 benchmarks: x86-64 code identical (script 23 against this branch's baseline, `fp-rv32tree-base.txt`, both
  builds). RV32 images (`81-model-bench.ts --emit-img`): 12 byte-identical to `rv32/img-base` (rv32-r5, Step 1);
  nbody's differs, 11,720 → 11,724 bytes. Its listing (bench/out/nbody.wasm, emitted lines) has the same 2,207
  instructions before and after; three values in one cold block
  of `bench_run` (before the loop) got a10/a11/a12 in another order, so one `addi` is no longer compressible. That is
  6a0689a: with 52d451e's `regalloc.ts` the image is the old one. On the P4 model (`81-model-bench.ts --only nbody
  --base model-base.json`): `nbody | 1000 | 80.07 | 68.80 | 1.16 | 7600 | 80.07 | 1.000 | 1.000 | yes`.

### What didn't work
- `node … dbg/rv32stack.ts …/bugs/scanf.wasm` after the nataddr fix alone: `Error: vscan: register allocation did not
  converge` (fixed by Step 5's pruning).
- `for o in '{"inline":false}' '{"unroll":false}' '{"checkOpt":false}'; do timeout 100 node … rv32stack.ts
  …/pr92904.wasm "$o"; done`: each ran into the 100 s timeout.
- Stopping runs by `pkill -f` / a kill loop also ended the calling shell (exit 144) twice.

### What I learned
- R5's passes had only the benchmarks and the spec suite as tests; the corpus reaches shapes neither has (pointers
  loaded through shared addresses, functions of thousands of blocks).

### What was tricky to build
- Showing the per-A set gives the same answer as the per-pair search: for B dominated by A, the old `mid` is the set
  of blocks other than A that A reaches avoiding A and that reach B by an edge or more avoiding A; a moving block in
  it (or B itself on such a cycle with a moving value) separates them. A moving block C in that set is exactly a C
  that A reaches avoiding A and from which B is reached by one edge or more avoiding A, which is the new set's
  definition.

### What warrants a second pair of eyes
- Memory: one set per group-start block, at most blocks² entries in the worst case; pr92904 is fine.
- nbody's RV32 image is not byte-identical any more (the gate's alternative, the model, is 1.000 in cycles and
  instret); keeping the old bytes would need the pruning to run only in rounds that would otherwise fail.

### What should be done in the future
- Unit tests for R5's other machine passes (natbase, nativ, sink, wrapsplit) on shapes beyond the benchmarks.

### Code review instructions
- `apps/wasm/src/backend/rv32/nataddr.ts`: `taintedAfter`, `serves`, and the rewrite loop's `nat(members[0].args[0])`.
- `apps/wasm/test/rv32-emu.test.ts`: the two "native addresses" tests.

## Step 7: The scratch branch from ctk-008/c — ctk-c's gates pass

`ctk-008/c-backend-fixes` (worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/fix-c`) is `ctk-008/c`
(4ee1652) with `ctk-007/fix-backend-crashes` merged in. ctk-c's three gates pass on it: apps/c `npm test` 126/126 in
both modes, c-testsuite 217 on native and 217 on rv32emu, GCC torture 1455 on native. It is not merged into
`ctk-008/c`; the coordinator does that.

### Evidence and commits
- 541d8b1: the merge. Conflicts in `apps/wasm/src/backend/common/regalloc.ts` and
  `apps/wasm/test/regalloc-edges.test.ts` (8f0b862 on ctk-008/c's side); took the fix branch's versions, as asked
  (they replace 8f0b862; its test is kept in the file). `npm ci --offline` (11 packages, from the cache).
- apps/c `npm test` at 541d8b1: `ℹ tests 112 ℹ pass 111 ℹ fail 0`, both modes, one test skipped ("the libc programs
  under wazero … tools/wazero-run is not built"). Built it offline (`npm run build:wazero`: `GOPROXY=off go build`).
- 9e23c16: merged 736d79e (the native-address speedup). 13-gcc-torture `--engines native --work <scratchpad>`:
  `1701 tests, 57 not for this target, 1644 compiled`; `native: 1455 pass {"pass":1455,"compile error
  (unsupported)":172,"abort":4,"compile error (other)":11,"compile error (GCC-only …)":1,"trap":1}` (abort:
  20021127-1, bitfld-3, pr32244-1, pr34971; trap: pr67037 `wasm trap: indirect call type mismatch`).
- 12-c-testsuite `--engines native,rv32emu` at 9e23c16: `native: 217 pass {"pass":217,"compile error":3}`, `rv32emu:
  217 pass {"pass":217,"compile error":3}` (00207 variable length arrays, 00213 a label inside a statement expression,
  00219 _Generic on pointer types: ctk-c's front end).
- da46dd8: merged the diary and script 26 (no code). apps/c `npm test` there, with wazero-run built: `ℹ tests 126 ℹ pass
  126 ℹ fail 0 ℹ skipped 0`, both modes.

### Noteworthy decisions or failures
- The work directories of scripts 12 and 13 were put in my scratchpad (`--work`), not the default `/tmp/ctk-…`, which
  other agents' runs may use.
- My first attempt to start `npm test` failed before running anything: the log directory did not exist yet
  (`no such file or directory: …/c-gates/apps-c-test.log`).

### Remaining requirements and next action
- The coordinator merges `ctk-008/c-backend-fixes` into `ctk-008/c` and the two fix branches into their targets.
