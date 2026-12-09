---
Title: Diary
Ticket: CTK-JS-005
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The building agent's diary for CTK-JS-005: the precise gcroots mode, marks, generated visitors, the verifier, the copying collector and the stress mode."
LastUpdated: 2026-12-08T22:22:40.290437034-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The building agent's diary for CTK-JS-005 (design-doc/01 is the contract; log/01-diary-design.md is how it was designed).
Steps are chronological.

## Step 1: The brief, the reading, the first merge of CTK-JS-003, and the state of whole programs

### Prompt Context

**User prompt (verbatim, 2026-12-08, as the coordinator's brief quotes it):** "can we compile ign tough?", "exactly,
lower ign into mid and then generate native code / wasm", "how would you break this into tickets?", "ok, create the
tickets and their design docs, and then send off agents to build them (and have them keep diaries and all)", and "we
don't care about timing for any of this work, only once significantly bigger packages start working".

**The coordinator's brief, its Scope section (verbatim):**

> ## Scope now
> The collector's design has phases A–E (§8). Build all of them **for the heap that exists on your base**: numbers (HeapNumbers), the oddballs, and what CTK-JS-003 has landed (heap strings in `apps/js/runtime/base.rtq` / `strings.rtq`, and closures, contexts and the rest as they land on its branch). Concretely:
> - **A.** `keepGcRoots({ mode: 'precise' })` in `packages/mid`: the root stack, reloads, SSA repair, the derived-pointer check, with its tests in both modes; the guide's section changes in the same commit.
> - **B.** Marks in the tjs and rtq lowerings; apps/js runs the pass (every program still prints the same).
> - **C.** Generated sizes and visitors from the rtq class declarations; the heap verifier; zapping.
> - **D.** The collector: semispaces, evacuation, scanning, growth; the card table and `StoreTaggedField`'s barrier as far as the heap needs them; `pending_exception` as a root.
> - **E.** `--gc-interval N` and `--verify-heap`; then every program that compiles whole today under `--gc-interval 1 --verify-heap` on mid's interpreter, Wasm and native x86-64.
> **Done for this round:** CTK-JS-002's ten numbers-only corpus programs, and every corpus program CTK-JS-003's branch compiles whole at the time you finish (merge it, below), print node's output with a collection forced at every allocation, on mid, Wasm and native; the precise pass's tests pass in packages/mid in both modes; apps/js's tests pass in both modes; `npm run gate -- affected --base 4b99dd9` passes. The object model's classes (CTK-JS-004) come later: leave the visitors generated from declarations so its classes are covered when they are declared.

**The rest of the brief (summary):** worktree `compiler-toolkit-wt/js-005`, branch `ctk-js-005/collector` from 4b99dd9;
merge `origin/ctk-js-003/strings-functions` regularly (before B, before D, before the final round) and record each
merge; keep changes to `lower.ts`, `tier.ts`, `rtq/lib.ts` small; do not edit CTK-JS-003's ticket or branch; CTK-JS-006's
matcher must not allocate while it runs; design first; toolkit/mid rules (erasable TS, both modes, guide); native
engines only; no full gate; no timing of any kind; diary; small commits, push with an explicit refspec, no PR.

**Correction from the coordinator (during this step):** the gate has no `affected` event. While working, run
`npm run gate -- test --base 4b99dd9`, and `npm run gate -- checkpoint --base 4b99dd9` at the final round
(`--detach`, then `npm run gate -- wait rN`); read tools/gate/docs/user-guide.md chapters 1 and 8 and
tools/gate/docs/cli.md first. The done-when's `gate -- affected` means `test`/`checkpoint`.

**Assistant interpretation:** build phases A to E of design-doc/01 on the heap that exists (numbers, oddballs, CTK-JS-003's
strings, functions, contexts, dictionary objects), and prove it by running the programs that compile today with a
collection at every allocation on mid, Wasm and native.

### What I did

- Read design-doc/01 in full, the design diary, CTK-JS-003's design-doc/01 (§5.1 heap, §5.6 functions, §5.8 host, §5.9
  whole programs, §9 done-when) and its working diary, CTK-JS-002's design-doc/02 (§4.4 to §4.9, §8: the ten programs
  are run *mixed*, the interpreter calling compiled code through boundary entries).
- Read the code: `packages/mid/src/opt/gcroots.ts`, `ssa.ts` (the updater), `ir.ts` (`COLD`, `tk.attr`);
  apps/js `src/rtq/{lib,heap,classes,externs,lower,types}.ts`, `src/{image,whole,engines,lower,boundary,tier}.ts`,
  `runtime/base.rtq`.
- Merged `origin/ctk-js-003/strings-functions` (35f5a8e) before writing code: merge commit de0f0e0, no conflicts (this
  branch had no commits yet). It brings `whole.ts` (whole programs), `engines.ts` (runWhole on mid, wasm, native),
  `values.rtq`, `builtins.rtq`, `strmethods.rtq`, and the root stack (globals 4 and 5) for the uniform call's arguments.
- Wrote `scripts/01-whole-status.ts`: compiles each corpus program whole and runs it on the engines given.

### What worked

`node --conditions=ctk-source --stack-size=4000 scripts/01-whole-status.ts --engines wasm` (run from apps/js) on the merged tree:
twelve programs compile whole and print node's output on Wasm: bailouts, counter, coverage, fib, gcd, longjumps,
nested, nullish, oddballs, overflow, sum, throw. Three compile whole and abort at run time (`ctk-js: abort: a feature
this build does not support yet`: CTK-JS-003's temporary number conversions): doubles, logic, mixed. The other fifteen
do not compile whole (arrays, construct, for-in, `arguments`: CTK-JS-004).

### What I learned

- CTK-JS-003 already reserves argument areas on the root stack (`Rt.reserveRoots`, `callJS`) with `root_sp` at global 4
  and its limit at 5, as design-doc/01 §5.3 asks.
- Allocation is inline in every rtq builtin (`Rt.allocate`, used by rtq's `new` and `allocateHeapNumber`): its cold path
  grows memory. The collector hooks in there: the cold path becomes a call of `AllocateRawSlow`.
- `lower.ts`'s mixed mode (CTK-JS-002) resets `top` at every boundary entry and has no root stack; its memory does
  not grow (256 pages). The stress mode must cover it too, since the ten programs run mixed.
- `rtq/lower.ts` computes an element's address before evaluating the value stored there (`a.objects[i] = f()`): a
  derived pointer live across a call if `f` allocates. To fix in phase B.
- The toolkit's guide (`packages/toolkit/docs/guide.md`) has no section on mid or `keepGcRoots`; the pass is documented
  by its module header and by apps/c's `docs/internals.md` ("GC roots"). Those are what phase A updates.

### What was tricky to build

- Nothing built yet.

### What warrants a second pair of eyes

- The mixed mode's boundary reset of `top` must become a reset to the start of the current semispace.

### What should be done in the future

- Phase A next.

## Step 2: Phase A, the precise mode of keepGcRoots (commit 64d4c59)

### What I did

- `packages/mid/src/opt/gcroots.ts`: `keepGcRoots(ir, { mode: 'precise', isRoot, collectors, rootStack: { sp, limit,
  overflow } })`, and a side table `GC_ROOT` that is `isRoot`'s default. Per function with a collecting call: the
  roots (`isRoot`'s values and function parameters, closed under block parameters and `select`, no constants), live
  across each collecting call (the conservative mode's liveness); a reservation in the entry (the entry's values move
  to a new block; the entry compares `base + 8n` with `limit` and branches to a cold block that calls `overflow` and
  traps); stores before each call (zeros in the unused words); volatile reloads after it; `sp` restored before `ret`,
  tail calls and `exn.propagate`; the SSA repair with `SsaBuilder.updater` (each saved value a variable defined at its
  definition and at each reload; a use in a block with a definition before it takes that one, otherwise the value at
  the block's start, which for a block holding a definition is a parameter built over its predecessors); under
  TK_CHECKS the derived-pointer check.
- `packages/mid/test/gcroots-precise.test.ts`: a mock moving collector in mid (it moves every cell of a toy heap to the
  other half, poisons the old cell, and updates the roots on the root stack), seven tests.
- Design doc §5.3 and §7.1: the interface as built.

### What worked

- `npm test` in packages/mid: `ℹ tests 74 / ℹ pass 74 / ℹ fail 0` with TK_CHECKS off and on.

### What didn't work

- The first mock collector moved only the cells the roots named, so without the pass nothing moved and "missed without
  the pass" failed (`actual: 90n, expected: 90n, operator: 'notStrictEqual'`); with two roots naming one cell it moved
  the cell twice. Rewritten to move every cell of the current half.
- `precise: an inlined callee …` gave `570056n !== 56n` even before inlining: a function's parameters are not values of
  any block (`fn.params`), so `rootsOf` never saw them and the repair had no block for their definition. Fixed: roots
  include `fn.params`, and a parameter is defined where the entry begins.

### What I learned

- The toolkit's guide has no section on mid's passes; `keepGcRoots` is documented by its module header (both modes now)
  and apps/c's internals page (the conservative mode, unchanged).
- packages/mid cannot reach the backends (they depend on it), so the pass's Wasm and native coverage comes from apps/js.

## Step 3: Phase B, marks and the root pass in apps/js (commit 864b57f), and the second merge of CTK-JS-003

### What I did

- Merged `origin/ctk-js-003/strings-functions` (011c921: try/catch, new corpus programs trycatch, numtext, strmethods,
  format) before phase B: merge commit f5460a4, no conflicts.
- `src/rtq/gc.ts` (new): `tagged(v)`, the allocator's slow path behind `Rt.allocate`, `keepRoots`. Marks in
  `rtq/lower.ts` (tagged expressions, parameters, catch bindings), `lower.ts` and `whole.ts` (values of representation
  tagged), `boundary.ts` (arguments). An element store now evaluates the stored value before the element's address.

### What worked

- Every whole program printed what it printed before on mid, Wasm and native (`scripts/01-whole-status.ts`).

### What didn't work

- `npm test` in apps/js: 8 failures (generic.test.ts ×3: `TypeError: ref.get(...) is not a function`, coverage,
  format.js ×2, trycatch.js ×2). The same 8 fail on CTK-JS-003's head without my changes (checked with `git stash -u`
  at f5460a4): not mine. Because `npm test` chains the two modes with `&&`, its TK_CHECKS run never starts while they
  fail; I run the two modes separately (`node --test` and `TK_CHECKS=1 node --test`).
- ign's `trycatch` fails `verifySSA` (`jump (jump) in b11 uses %7, which does not dominate it`): CTK-JS-001/003's
  translation, not mine; my status script no longer verifies ign before compiling whole.

## Step 4: Phases C, D and E, the collector (commit ca939ff)

### What I did

- `runtime/gc.rtq` (new): `AllocateRawSlow`, `CollectGarbage(request)` (Cheney over two semispaces; roots: the root
  stack, the pending exception, the image's dirty cards), `PrepareNextSpace` (growth), the zap, `VerifyHeap(phase)` with
  object-start bitmaps written into the free semispace, `RawMessage` (an error line written from the scratch area,
  without allocating).
- `src/rtq/gc.ts`: the layout after the root stack (card table, first-object table, scratch, semispaces), a descriptor
  at a fixed address that the runtime reads, globals 7-11, `HeapObjectSize` and the visitors generated from the rtq
  class declarations, `WriteBarrier(slot)`, the externs gc.rtq uses.
- `src/rtq/lower.ts`: barrier calls after tagged field and element stores; `new` zero-fills tagged elements.
- CLI: `run --gc-interval N --verify-heap` with `--compiled` or `--whole`.
- Tests: `test/gc.test.ts` (7 tests: random graphs on mid and Wasm, growth, the verifier on broken heaps, a visitor
  missing a field), `test/gc-programs.test.ts` (the stress column).
- Design doc §5.9, "As built", written before the commit: the descriptor, the barrier on the slot's card, the zap byte,
  the growth rule, the verifier's bitmaps, rule 4 not built, globals 7-11, `new` zero-filling, i64 tagging only.

### What didn't work

- At first no collection ran under stress: `CollectorEnabled()` and the layout addresses were constants of the
  lowering, which runs before `finishGc` lays memory out, so the runtime saw "no collector". Fixed with the descriptor
  (runtime loads); only `verify` and messages stay compile-time.
- Import cycles at module load (gc.ts used `GLOBAL` and `LAYOUT` in top-level constants, which lib.ts and classes.ts
  had not defined yet): the global accessors became lazy (`g32('name')`), the descriptor a function (`gcDescriptor()`).
- `strmethods` whole failed the verifier's rule 5 under stress: a store into a string table's slot whose card was
  clean. The barrier marked the card of the object's start, the collector and verifier looked at the slot's card, and a
  FixedArray spans several cards. Fixed: the barrier marks the slot's card.
- Under the i32 tagging, gc.rtq's `CollectGarbage` failed to compile to Wasm (the pending exception global is i32
  there and the code read it as i64): `PendingWord`/`SetPendingWord` now extend and wrap by the tagging.
- Mixed mode: `doubles` and `oddballs` printed node's output under stress, but the tier counted aborts
  (`1× memory access out of bounds` for doubles, `2×` for oddballs, from `remainder`, `loose`, `strict`), which it
  absorbed by falling back to the interpreter. The boundary entry reset `root_sp` to the stack's base at its start,
  before the root pass's reservation in the same function, so after an entry that had collected the reloads read words
  the reset had let another frame overwrite. Fixed: the entry no longer resets `root_sp`; the tier calls a separate
  `#reset-roots` after a trap. Afterwards: no aborts.
- The test "a class whose visitor misses a field: the verifier finds the stale pointer" failed (`Missing expected
  exception`): the verifier walks fields with the same generated visitors, so it cannot see a field they miss. What
  catches it is the zap. The test now checks that the missed field still points into the zapped old space, and the
  design doc says so.
- "the space grows" failed on mid's interpreter only (`the next to-space is twice as large`, `actual: false`): the
  interpreter's memory context could not grow. `interpreterContext` now grows its buffer.
- A sanity check: with the root pass disabled (a temporary local change, since removed), `counter` and `strmethods`
  trap under stress with "memory access out of bounds". So the collector really moves objects, and the pass is needed.

### Stress results (`--gc-interval 1 --verify-heap`)

- Whole programs on Wasm and native (`scripts/01-whole-status.ts`, after the merge of step 5): bailouts, counter,
  coverage, doubles, fib, gcd, logic, longjumps, mixed, nested, nullish, oddballs, overflow, strmethods, sum, throw,
  trycatch: ok. format and numtext abort with "a feature this build does not support yet", without stress too
  (CTK-JS-003's numbers). The other corpus programs do not compile whole.
- Whole programs on mid's interpreter (before step 5's merge): every program that printed node's output whole was ok
  under stress.
- Mixed mode, generic versions only (`scripts/02-mixed-status.ts`, `gc-programs.test.ts`): CTK-JS-002's ten programs
  are ok on Wasm and native.

## Step 5: Third merge of CTK-JS-003 (f251476); origin/main not merged

- `git merge origin/ctk-js-003/strings-functions` (a451d7d: NumberToString by Ryu, Float64Pow, whole-program tests,
  `run --whole`). Conflicts: `src/rtq/externs.ts` (imports: kept both) and `src/cli.ts` (both branches added
  `--whole`; kept CTK-JS-003's branch and gave it `gc: gcOptions()`, removed mine). After the merge doubles, logic and
  mixed also print node's output whole, under stress too.
- The coordinator said main has CTK-JS-001/002 and three review fixes (af5866c). `git merge origin/main` conflicted in
  nine files, seven of them CTK-JS-003's (generic.rtq, generic.test.ts, interpret.ts, its design doc, README, the gate
  suite line, rtq/lib.ts). I aborted (`git merge --abort`) and will take main through CTK-JS-003's branch once it has
  merged main, as the coordinator allowed. I applied main's change to my design doc's gate lines by hand.

## Step 6: The stress column as a gate suite; checkpoint r2213; test r2315

### The request

The coordinator: make the stress column a suite whose cost is measured after one run (`gate db`), declare
`minutes`/`jobs` from that, put it where it catches what it exists to catch (checkpoint, through own/reached: a change
to packages/mid's gcroots pass reaches it), keep mid's interpreter out of default runs, and say why in the commit.

### What I did

- `test/gc-programs.test.ts` moved to `test/stress/` (not in `npm test`), `npm run test:gc-stress`; the suite
  `stress/js-gc` in `.gate.d/37-suites-js-gc.ts` (node-test report, x64 and arm64), joined to `checkpoint` with
  `when: 'reached'`. mid's interpreter only with `CTK_JS_GC_ENGINES=mid,...`.
- gc.test.ts emits each module's Wasm code once (its Wasm tests went from about 10 s to under 1 s each).
- `npm run gate -- checkpoint --base 4b99dd9 --detach` gave **r2213** (3368 items). `stress/js-gc` passed on x64 and
  arm64 (`checks-off 54 (34 skipped)`). Failed: `test/apps/js @arm64` (numtext.js ×3, the same three as CTK-JS-003's own
  r2129), `test/tools/gate @x64`, and `ladder/js` on both architectures, with "read outside its inputs:
  apps/js/runtime" (`ENOENT … scandir …/enforce/apps/js/runtime/`): the ladder's compiled columns (CTK-JS-003) read
  runtime/*.rtq, which the ladder's `inputs.own` does not declare.
- The cost, from `gate db` (jobs, family stress/js-gc): x64 264 s, cpu_p90 1.48, 1046 MB; arm64 115 s, cpu_p90 1, 934 MB.
  So I declared jobs 2 and minutes 4.5 (commit 73cf80d).
- The tools/gate failures caused by the suite: config-api §11's test compared every join with the page's script's
  (fixed: only `.local` joins); plan.test.ts's pinned plans (nine cases gain stress/js-gc at checkpoint; #26 also gains
  apps/js, stale since CTK-JS-003 made apps/js depend on apps/c); same-plans.test.ts's list of added suites.
- `npm run gate -- test --base 4b99dd9` gave **r2315** (before the plan fixes): `test/apps/js @arm64` (the same
  numtext.js failures) and `test/tools/gate` (13 failed: the pinned plans and scenarios).

### What didn't work

- The merge-day scenario (tools/gate/sim/scenarios/day.ts) claims four of five pull requests get their verdict earlier
  under gated, and with stress/js-gc only three do (`today the last pull request's verdict comes at 92:33; 3 of the
  five come earlier under gated (bo, dax, eve)`). It fails with jobs 1 or 2 and minutes 2 or 4.5, and with
  `when: 'own'`. With the suite out of the `full` tier, merge-day passes, but phase-4c's claim fails instead
  (`843 core-minutes planned under gated, against 1181 as it happened under today's gate`, the bound being 70%). I kept
  every tier and leave this to the coordinator. `scenario no-class-starves` fails without my changes as well.
  `remote: a preempted job keeps what it finished` failed once in a full local run and passed twice when run alone.
- Mixed `sum` on mid's interpreter: `TkError: run sum: out of fuel (ctx.fuel) in block GenericAdd.Slow1.i124`, without
  the collector's options too (`npm run js -- run corpus/sum.listing --compiled --engine mid --check`). This is mid's
  interpreter's step limit, not the collector.

### Stress on mid's interpreter (`scripts/01`, `scripts/02`, `--gc-interval 1 --verify-heap`)

- Whole programs (on the tree before the merge of step 5): bailouts, counter, coverage, fib, gcd, longjumps, nested,
  nullish, oddballs, overflow, strmethods, sum, throw, trycatch ok. doubles, format, logic, mixed and numtext stopped
  on "a feature this build does not support yet", as they did without stress before that merge. `sum` took more than
  an hour, because the verifier walks the heap at every allocation on an interpreter.
- Mixed (int32 versions where they exist): fib, gcd, nested, overflow, bailouts, coverage, doubles, mixed, oddballs ok;
  sum stops on mid's fuel limit (above).


## Step 7: Integrating with main after PR #46; rule 4 of the verifier

### The request

The coordinator (2026-12-09): "integrate CTK-JS-005 with main after PR #46 and bring it to a passing checkpoint" (merge
origin/main at 71681a1, 66 commits ahead: PR #46 CTK-JS-003 as merged, PRs #44/#45 on the gate; update the tools/gate
tests the live configuration's new suite changes; then `gate test` and `gate checkpoint` against 71681a1; native
engines only; no timing).

### The merge (5e48b6a)

`git merge --no-ff --no-commit origin/main` from f97775b (merge base a451d7d). Three conflicts:

- `apps/js/package.json`: both changed the scripts. Kept main's `test` (`CTK_TEST_JOBS`, PR #44), re-added this
  branch's `test:gc-stress`.
- `tools/gate/test/plan.test.ts`: every recorded plan conflicted (main added ladder/js everywhere, this branch
  stress/js-gc at checkpoint; #26 had the same apps/js fix on both sides, main's e2c07a6 and this branch's cf55265).
  Took main's file, then ran the test: exactly the nine checkpoint plans (#21, #22, #24, #25, #26, #27, #27 inline-a64,
  #27 rv32-remat, #27 vectorize) failed, each with `+ … spec/native stress/js-gc t:apps/c …` against main's expectation
  without it. Added stress/js-gc to those nine (by script, keeping the sorted order); the test plans are unchanged.
- `tools/gate/test/same-plans.test.ts`: main added differences 6 and 7 to the header where this branch extended
  difference 5. Took main's, extended difference 5 again and added `stress/js-gc` to `ADDED` (the test had failed with
  `actual: [ 'test/apps/js', 'typecheck/apps/js', 'ladder/js', 'stress/js-gc' ]`).

config-api §11's test (suite-of-your-own.test.ts) needed nothing: this branch's 73cf80d already compares only the
`.local` script's joins. tools/gate/README.md's table of `.gate.d/` scripts gained `37-suites-js-gc.ts` (the recorded
command transcripts in docs/ stay as they were captured). merge-day (sim/scenarios/day.ts) is main's, unchanged.

Auto-merged without conflict but read for interactions: main's rtq `lower.ts` (a never macro as a statement), its
`lower.ts` (`resultRep` from `fn.meta.result`), `whole.ts` (`fn.meta.result = 'tagged'`), `externs.ts`
(`AbortScratch`, `DecimalScratch`), `js.rtq` (`ReportAbort` through `WriteRaw`). None touches the marks, the barrier
or the root pass.

### Tests after the merge

- apps/js, `node --conditions=ctk-source --test --test-concurrency=4 test/*.test.ts` and the same with `TK_CHECKS=1`:
  `ℹ tests 313 / ℹ pass 313 / ℹ fail 0` in both modes (main's 306 and gc.test.ts's 7). `.gate.d/10-suites-packages.ts`
  now expects 313.
- packages/mid `npm run check`: clean. apps/js `tsc`: clean.
- tools/gate, `npm test -w tools/gate` alone: `ℹ tests 258 / ℹ pass 258 / ℹ fail 0` (the laptop's load was about 16
  from other agents; it passed regardless).
- The job database has one stress/js-gc run per architecture, r2213's (x64 264 s, cpu_p90 1.48, 1046 MB; arm64 115 s,
  1.0, 934 MB): jobs 2 and minutes 4.5 stay.

### Rule 4 of the verifier

PR #46 added `VerifyString` and `VerifyDictionary` (allocating nothing), which design-doc/01 §5.9 said rule 4 waited
for. `VerifyHeap` now ends with a walk over the roots, the image and the space that calls `VerifyInvariants(o)` (new
builtin in gc.rtq: `typeswitch` over `ObjectAt(o)`, a new extern = `rt.tagPointer`): `VerifyString` on a string,
`VerifyDictionary` on a receiver's properties. It runs after rules 1 to 3 have held for every object, because the
invariants read fields.

What it changed in gc.test.ts:

- the random graphs made cons strings whose second half was any object (a HeapNumber, an array) with a fixed length
  of 13: not strings. Rule 4 rejects them, so the graphs now make sound cons strings (a first half of 13 characters,
  a string as the second, the length the sum).
- the broken heaps gain one: a cons string whose length is not its halves' sum (rule 4; no other rule sees it).
- the missing-visitor test: with the verifier on around the collection, rule 4 now stops it (the cons string's second
  half is stale), so that module is built without it, the zap is checked as before, and then `VerifyHeap` is called and
  must fail (rule 4 sees what rules 2 and 3 cannot, for a class whose invariants read the missed field).

`node --conditions=ctk-source --test test/gc.test.ts`: `ℹ pass 7 / ℹ fail 0`.

Also: the comments in gc.ts that said `ReportAbort` allocates now say why the collector keeps its own messages (they
carry the rule and the address as digits; `ReportAbort` says only the reason). Design doc §5.9 updated (the verifier,
stopping inside the collector).

Commit 6828d84. Then the files that compile the runtime (both taggings) and the collector's:
`node --conditions=ctk-source --test --test-concurrency=4 test/rtq.test.ts test/rtq-compiler.test.ts
test/rtq-classes.test.ts test/whole.test.ts test/gc.test.ts`: `ℹ tests 78 / ℹ pass 78 / ℹ fail 0`.

### The stress column after the merge (commit f2f5197)

`npm run -s test:gc-stress` (Wasm and native, `--gc-interval 1 --verify-heap`, rule 4 included): `ℹ tests 90 /
ℹ pass 56 / ℹ fail 0 / ℹ skipped 34`. Whole, on both engines: bailouts, counter, coverage, doubles, fib, gcd, logic,
longjumps, mixed, nested, nullish, numtext, oddballs, overflow, strmethods, sum, throw, trycatch (18; numtext is new
since step 6, PR #46 fixed its numbers). Mixed: CTK-JS-002's ten, on both.

`format` and `coercions` were skipped as "does not compile whole yet" although whole.test.ts runs them: the column also
required `withoutIR` to be empty, and they have closures of functions V8 never compiled (`format`: nameless, arrow,
anonymous; `coercions`: toString; found with a scratch script calling `compileWhole`). whole.test.ts requires only that
nothing is rejected: such a closure aborts if called, and the output check catches that. The column now uses the same
criterion. `node --conditions=ctk-source --stack-size=4000 --test --test-name-pattern='^(format|coercions)'
test/stress/gc-programs.test.ts`: `ℹ pass 4 / ℹ fail 0`. So 20 programs whole and 10 mixed on two engines: the suite
expects 60.

### The coordinator's note on CTK-JS-009

PR #47 (apps/c's WASI host and runners move to apps/wasm) may merge first; if main has it before this branch is done,
merge main again (imports `@go-go-golems/ctk-wasm/{wasi,run/interp,run/native,run/profile}`, `MidProgram` from
`@go-go-golems/ctk-wasm`; plan #26 no longer reaches apps/js; same-plans gains a difference 8). At 01:5x origin/main
was still 71681a1.

### Gate: test r2589

`npm run gate -- test --base 71681a1 --detach` gave **r2589** (826 items; tree f2f5197 plus this diary), then
`npm run gate -- wait r2589`: **PASS** after 35:03 (two arm64 jobs waited on bling, busy with other branches' runs).
test/apps/js 313/313 in both modes on x64 and arm64; test/packages/mid 74/74; test/tools/gate 253 (5 skipped);
ladder/js interp 7 on both; spec/native and bench on both; every type-check.

### Gate: checkpoint r2646

`npm run gate -- checkpoint --base 71681a1 --detach` gave **r2646** (926 items, 821 already proven by r2589 and
others), `npm run gate -- wait r2646`: **PASS** after 12:22. stress/js-gc `checks-off 60 (30 skipped)` on x64 (uu) and
arm64 (bling); test/apps/js 313 both modes on both; every package and app test, ladder/js, spec/native, bench, and the
real-world native suites the plan took (doom, lua, sqlite, zstd) pass.

stress/js-gc's sizes from `gate db` (jobs, newest first): arm64 124 s, cpu_p90 1.25, 980 MB; x64 149 s, cpu_p90 1.49,
1183 MB (r2213's: x64 264 s, arm64 115 s). The declared jobs 2 and minutes 4.5 still cover the slowest run measured, so
they stay. origin/main was still 71681a1 when the checkpoint passed: CTK-JS-009 (PR #47) had not merged, so no second
merge.

## Step 8: PR #49's review, and main with PRs #47 and #48 (the coordinator, 2026-12-09)

The user: "Address code review issues #49. i merged 47 and 48".

### The review finding (Codex, P1): a too-small to-space
When semispace growth succeeded once and a later `MemoryGrow` failed, `PrepareNextSpace` kept the older, smaller
space as the next to-space, and `Evacuate` copied past `GcOtherEnd()` without a check. `Evacuate` now aborts with
`heapExhausted` when a copy would end past the to-space's end (`runtime/gc.rtq`).

gc.test.ts gains a test (interpreter and Wasm): a module without the verifier, live data of 3/4 of a semispace, the
next to-space cut to 1/4 of one (the state a failed growth leaves). Before the fix: `actual: 'collected', expected:
'abort 1'` on both engines (the collection returned normally); after: abort reason 1. gc.test.ts 9/9 in both modes.

### The merge of origin/main (b50fa0a: #47 the WASI runners in apps/wasm, #48 the regex engine)
- Conflicts: `.gate.d/10-suites-packages.ts` (apps/js now expects 321 checks-off, 320 checks-on: main's 312/311 plus
  gc.test.ts's 9) and `tools/gate/test/plan.test.ts` case #26 (main's: an apps/c-only change no longer reaches apps/js,
  so no `stress/js-gc`, `t:apps/js` or `ladder/js` there).
- What the merge broke: `test/regexp.test.ts` trapped on every engine (`wasm trap: memory access out of bounds`,
  exit 134). Its harness (`test/regexp-harness.ts`) builds its own runtime module instead of `compileWhole`, and had
  none of the collector's setup. It now does what `compileWhole` does: `m.gc` (options, a new optional parameter),
  `m.gc.image`, and `keepRoots` after `finish`. regexp.test.ts and case.test.ts pass in both modes.
- The engine under the collector's stress mode (a scratch script, not a test: the census patterns with 8 subjects
  each, 20 error cases, the corner cases, stack 200; `interval: 1, verify: true`): `wasm: 144 cases, 921 subject
  lines, exit 0, 0 mismatches`, `native: 144 cases, 921 subject lines, exit 0, 0 mismatches`.
- apps/js: `ℹ tests 321 / pass 321` (checks off), `ℹ tests 321 / pass 320 / skipped 1` (checks on). tools/gate alone:
  258/258. `git grep @go-go-golems/ctk-c apps/js`: empty.
