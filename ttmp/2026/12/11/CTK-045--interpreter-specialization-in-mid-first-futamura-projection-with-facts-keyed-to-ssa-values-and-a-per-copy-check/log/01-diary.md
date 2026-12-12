---
Title: Diary
Ticket: CTK-045
Status: active
Topics:
    - compiler
    - mid
    - specialization
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:07:00.807844626-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Entries are in chronological order. Commands are shown with their real output, abridged where marked.

## 2026-12-11 21:00 — The request, and orientation

The user's requests, verbatim, as the coordinator relayed them:

1. "can we modify quickjs to compile its bytecode to our intermediate representation ? like, we can compile quickjs to
   emit our bytecode and then compile quickjs to our bytecode for example, for a full meta loop"
2. "can we translate quickjs bytecode/VM/IR into our own IR with a compiler pass? why pass trough typescript?"
3. "ok make an artifact to explain this to me, in a textbook authoring style, with worked out examples."
4. (after a comparison with pulseengine.eu's Wasm Research Day 2026 talk) "sure, and facts keyed"

The coordinator's brief: design the pass (design-doc/01), then spike step 1 (the toy interpreter, specialized by a mid
pass, optimized, run natively, every copy checked) and step 2 (facts keyed to SSA values on a tagged toy: the loop
counter's tag and overflow checks removed, each fact used validated), stop, and assess QuickJS. The testing rule from
the user: "make sure to tell the workers not to overtest and instead move swiftly with targeted tests (using the gate
runner scripting capabilities to the best of your abilities, and assessing midcourse how well the testing is going or
if it's slowing us down)."

Two messages from the coordinator arrived while I read the code:

- CTK-JS-020 (branch `ctk-js-020/quickjs-futamura`) will apply this pass to QuickJS's `JS_CallInternal` and may merge
  this branch early: record the pass's API (intrinsics, entry point, facts) in the design doc early, push regularly,
  and list in the assessment what QuickJS needs from the pass. Do not start QuickJS here.
- From the user: "functions who exist at build time can also be folded as constants". Add a fact kind "this value is
  the constant object X", proven (constant memory, a const binding, a store-free scan) or guarded (an identity check
  with a fallback edge), attached to the refined value on the guard's success edge like `refine`. Its consumer is the
  interpreter's call handler. Implement on the toy only if cheap; otherwise a design section.

Worktree: `git worktree add -b ctk-045/specialize ../compiler-toolkit-wt/specialize origin/main` at 8be63b2 (local
`main` was behind origin; the base is 8be63b2). `npm install` in the worktree.

What I read: `packages/mid/src/{ir,facts,ssa,legalize}.ts`, `opt/{pipeline,simplify,util,alias,inline,licm,gvn,ranges}.ts`
(headers and the parts named below), the toolkit guide's sections on block parameters, side tables (`tk.attr`), and
`module.run`'s interpreter (packages/toolkit/src/ir.ts), and `apps/c`'s README, `src/index.ts` (compileProgram),
`sema/builtins.ts` and `lower/builtins.ts`. Findings that shape the design:

- mid already has *facts*, but as attributes of operations (`nsw`, `nuw`, `exact`, `inbounds`, …), checked by the
  interpreter as poison. Nothing attaches a property to an SSA value independently of the op that made it.
- `tk.attr(name)` is a side table keyed by value, held weakly; without `follows: 'replace'` an entry does not move to
  a replacement; clones copy entries. That is the storage the facts design wants.
- No pass does scalar replacement of frame slots into SSA (gvn forwards stores to loads within its scope;
  `deadSlots` removes write-only slots). The specializer has to keep the interpreter's private memory abstract itself.
- ctk-c compiles the explainer's toy interpreter as expected: `pc` and `sp` are SSA values (loop parameters),
  `stack[16]`, `locals[3]` and `Ins in` are `stack.slot`s; `Ins in = code[pc]` is a 2-byte `memory.copy` into a slot.

```
$ node apps/c/bin/ctk-c.mjs toy.c -nostdlib --mid -O0     (abridged)
fn run(%0, %1) {
  entry:
    %3 = frame.enter
    %5 = stack.slot %3, size=64, align=4
    %6 = stack.slot %3, size=12, align=4
    %7 = stack.slot %3, size=2, align=1
    ...
    jump loop1(%11, %10)
  loop1:
    %13 = arg
    %116 = arg
    ...
    memory.copy %7, %16, %17
    %18 = i32.load8_u %7 align=1
    switch %18 [0 -> case5(), ..., 7 -> case12()], swexit4(%13, %116)
```

The hosted toy (printf, `sum(0..4)` and `sum(1000)`) runs natively through ctk-c already:

```
$ node apps/c/bin/ctk-c.mjs toy-main.c --run --engine native
0
0
1
3
6
499500
```

## 2026-12-11 21:12 — The design, first, with the contract on top

design-doc/01 written and pushed (9ebb5ab) before any code, with §0 "The contract" (the three intrinsics, the
`specializeMid` entry point and its options, `ValueFacts`/`VALUE_FACTS`/`refine`) on top for CTK-JS-020. The
constant-object fact the user asked for is §4.5 (design only: proven facts are constants to the specializer; guarded
facts are a `refine` on the identity check's success edge).

## 2026-12-11 21:12–21:26 — Step 1: the pass on the toy

Code (commit after the first green toy: see "Commits" below):

- `packages/mid/src/ir.ts`: ops `spec.key`, `spec.const`, `spec.private` (no result, effect `write`) and `refine`
  (effect `trap`, the identity); `legalize.ts` drops all four.
- `packages/mid/src/values.ts`: `VALUE_FACTS` (a `tk.attr` side table, no `follows`), `rangeOf`, `decideByFacts`,
  `extendOfWrapByFacts`, `assertFacts`.
- `packages/mid/src/opt/simplify.ts`: folds comparisons and overflow tests the facts decide, only where a fact was
  read, reporting each to `OptOptions.onFact`; `refine` of a constant folds, an unused one goes (`util.removable`).
- `packages/mid/src/spec/specialize.ts`: `specializeMid`.
- ctk-c: `__builtin_ctk_*` in `sema/builtins.ts` and `lower/builtins.ts`; `include/ctk/specialize.h`;
  `compileProgram` runs `specializeMid` before `optimizeMid`; `-fno-specialize`.

Failures on the way, in order:

1. `the key at loop1 is not a constant (di32)`: the first run of phase 1 (which finds the leaders) joined paths at
   every block. The toy's `JZ` makes `pc` a join of `pc + 1` and `in.arg` inside one key value. Fix: the first run
   splits inside a context as the second does and only joins at every marker.
2. The same message, from `swexit4 key 7`: copies made for an earlier, less general state of a context's marker node
   used up the `split` budget. Fix: a context's blocks are keyed by the marker node's state version.
3. Then the toy specialized (62 nodes, 19 key values, leader `[4]`) and the optimized `sum` had three loop parameters
   for two locals: a local and its stale copy in a stack slot. Fix, in `opt/util.ts` `removeRedundantParams`: two
   parameters every edge gives the same value (or each itself) are one. Result, the explainer's SSA:

```
fn sum(%0) {
  entry:
    %253 = i32.const 0
    jump run.case9.k6.n116(%253, %253)
  run.case9.k6.n116:
    %116 = arg
    %119 = arg
    %261 = i32.lt_s %116, %0
    br %261, run.case8.k10.n138(), entry.spec()
  entry.spec:
    ret %119
  run.case8.k10.n138:
    %262 = i32.add %119, %116, nsw=true
    %257 = i32.const 1
    %258 = i32.add %116, %257, nsw=true
    jump run.case9.k6.n116(%258, %262)
}
```

4. The hosted build then crashed in that new rule: `TypeError: Cannot read properties of undefined (reading 'id')` at
   `opt/util.ts:184`: it read the block's parameter list from before the trivial-parameter loop removed some. Fixed
   by reading it again.

The per-copy check (`spec/check.ts`, `checkCopies`) first reported
`traps differ: interpreter UBError: i32.store: operand 1 is poison, copy none` for `sum` inputs near INT_MAX: the
interpreter's `nsw` add overflows (C's undefined behaviour), the copy keeps the value abstract. A UBError of the
interpreter allows any behaviour of the copy, and a POISON value any value: the check now treats both as passing.
Then: `copies 19 states 21280 failures []`.

Native, hosted (wasi-libc), `toy-main.c`, both builds print the same:

```
sum(-1) = 0 … sum(5) = 10
sum(1000) = 499500
sum(65535) = 2147385345
```

callgrind (laptop; counts, not times), `toy N` runs `sum(60000)` N times (6 000 050 loop iterations at N = 100):

| build | N = 0 | N = 100 | per iteration |
|---|---|---|---|
| specialized | 599 284 | 24 601 153 | 4.0 |
| `-fno-specialize` | 14 510 083 | 1 292 539 440 | 213.0 |

## 2026-12-11 21:26–21:37 — Step 2: the tagged toy and the facts

`apps/c/test/specialize/tagged.c`: values are (tag, payload) in parallel arrays; ADD and LT take the integer path
when both tags are INT, ADD checks overflow as QuickJS's `OP_add` does (`(int)r != r` on the 64-bit sum), the runtime
calls (`slow_add`, `slow_lt`) return the payload and leave the tag in a global.

What it took:

1. First run: `i`'s tag was still tested in `ADD i + 1`. Cause: the interpreter branches on the tag itself
   (`br x`), not on `eqz x`. Added: the edge taken when a condition is zero knows it is zero.
2. Still tested. The dump of marker-node states showed `ltag[2]` (i's tag) dynamic at pc 7 on the integer path: each
   node entry gave every dynamic slot a fresh token, so the local and its copy on the operand stack were no longer
   one value, and the branch on the copy taught nothing about the local. Fix: dynamic slots are numbered by value in
   the shape, `fresh` maps one old token to one new one, a join keeps two slots one value when both sides do, and
   phase 2 gives such slots one parameter.
3. The order fact (`i < n`) did not reach the add: the `JZ`'s condition was a block parameter of a node by then. Fix:
   a node that one edge enters takes that edge's values directly, without parameters (filled in reverse postorder).
   The refines appeared (2: `i` and `n` on the `i < n` edge).
4. The overflow test of `i + 1` stayed on one copy: a path where `slow_lt` had run (i's tag not INT) and then the ADD's
   tag test of the same `i` said INT joined the integer path at pc 11 without the fact. That path is infeasible; the
   pass now tracks values known to be non-zero (the edge where a test was not zero), which folds the second test.
5. The per-copy check then failed on key 14: `calls differ:  vs call 2(0, -59, 0, 1); …` with input 0 for a slot the
   copy knows is non-zero. The check generated states the copy's entry excludes; it now keeps non-zero slots non-zero.
   `copies 42 states 53792 failures []`; `facts { facts: 2, samples: 4154, failures: [] }`.

The optimized tagged loop's `i = i + 1` is `i64.add (extend_s i'), 1` and `i32.wrap_i64`: no tag test, no overflow
test (simplify folded `extend_s(wrap(r))` to `r` and then `eq r, r`, reading `i'`'s range fact). The one remaining
`i64.eq` is the overflow test of `s + i`, which no fact bounds. Native, hosted: both builds print the same, including
the overflow into floats (`sum(65537) = 2147516416.0 (float)`, `sum(100000) = 4999920128.0 (float)`).

| build (tagged) | N = 0 | N = 100 | per iteration |
|---|---|---|---|
| specialized | 5 785 993 | 119 790 364 | 19.0 |
| `-fno-specialize` | 79 420 297 | 2 101 465 477 | 337.0 |

## Midway: is testing slowing us down?

No, apart from one mistake. All checking so far has been local and targeted: two throwaway drivers
(`test/specialize/_dbg*.ts`, not committed) that print the specialized and optimized `sum`, the report, and the
per-copy and fact checks (2–6 s each), plus the native script. The mistake: the first version of
`test/specialize.test.ts` ran `sum(65535)` and `sum(100000)` through the *unspecialized* build on mid's interpreter,
i.e. the toy interpreter interpreted by mid's interpreter, and did not finish in 2 minutes. The test now uses n ≤ 100;
large n are the native script's (ticket `scripts/`). No gate request yet; one narrowed native checkpoint at the end.

## 2026-12-11 21:42 — Tests, docs, and the first checkpoint (cancelled)

`apps/c/test/specialize.test.ts` (3 tests: the toy's shape, outputs and copies; a mutated copy is named; the tagged
toy's facts) and `packages/mid/test/values.test.ts` (5 tests) pass with `TK_CHECKS` off and on. Two failures on the
way: the toy test asserted two loop parameters and found three, because the `n` refine flowed back to the loop
header as a different value from `n` (fixed in `removeRedundantParams`: a parameter that is a value on some edges and
a refine of it on others is the value; first version replaced a parameter all of whose edges passed the same refine
by the unrefined value and lost the fact, so the unrefined form is tried only when the exact one fails). And the
mutation test hung: the mutated `sum` (an add turned into a subtraction) never ends on the interpreter; it is now
checked, not run.

`npm run gate -- plan checkpoint --base 8be63b2`: 37 demands (packages/mid reaches every compiler and apps/js), about
20 min on idle hosts, native only. Submitted as r4332 (`submitted r4332: checkpoint ctk-045/specialize: 4013 items,
expected about 2 h (measured times)`), then cancelled (`npm run gate -- cancel r4332`) when the coordinator relayed
CTK-JS-020's requirements, since R0/R5/R11 change packages/mid again and the one checkpoint should be on the final
tree.

## 2026-12-11 21:48 — CTK-JS-020's R0, R5, R11 in the toy

The coordinator: CTK-JS-020's guide §5.7 lists R0–R11; R0 (helpers inlined before specialization), R5
(materialization at calls) and R11 (prologue loops with constant trip counts) block its phase B; build them into the
toy if cheap, record the rest, add a way to name the argument to specialize on.

- R0: `specializeMid` runs `inlineCalls` with a new `InlineOptions.callers` (only the interpreters get calls inlined).
- R11: no split limit before the first marker.
- R5: `Spec.callWithRegions`: frame slot per call, entries stored, call, entries loaded back. The privacy analysis
  accepts call arguments.
- `SpecializeOptions.on`: the parameters to specialize on, per interpreter.

The toy gained all three: `arg_of(&in)` (a helper taking a region's address: inlined), `neg_at(&stack[sp-1])` for a new
`NEG` opcode and a `negsum` program (materialized), and a prologue loop clearing the stack (unrolled). `sum`'s output
is unchanged. The per-copy check failed on negsum's NEG copy: `calls differ: call 1(65536) vs call 1(66768)`, the two
runs passing different addresses for the stack (the interpreter's region, the copy's frame slot). The check now records
512 bytes around each argument that may be an address and accepts a region's address when the region's bytes at the
call are the same; it also moved its regions to a page after the program's memory, away from the shadow stack. All
copies pass (toy: 19 and 20; tagged: 42). Native: same outputs, `negsum(1000) = -499500`; counts unchanged (toy 4.0
against 213.0 per iteration).

R0–R11 are in design-doc/01 §9.6: R0, R5, R11 met; R6, R7, R8 will be met (R6 is the next blocker: a store of
`sp` into `sf`); R4 met but untested; R9, R10 met.

Testing assessment at the end: the local targeted runs (one test file, 20 s; the two check drivers, 2–6 s each) found
every problem, including two the check itself raised (non-zero inputs, region addresses at calls). One gate request
was submitted and cancelled; the one checkpoint goes on the final tree.

## 2026-12-11 22:40 — A full design report, a narrower checkpoint, and the scripts

Three instructions from the user, through the coordinator:

- A full design report in the ticket. Added to design-doc/01: the pseudocode (§3.2), abstract memory against scalar
  replacement (§3.8), tests and gate (§10); key files related with `docmgr doc relate`. The leftover Python the
  coordinator saw in the document was in the worktree only, from a heredoc edit of mine that went wrong (it pasted its own
  source and cut off §9); no commit has it.
- "minimize testing to what is exactly necessary". r4412, the whole checkpoint on 8d9c67d, was cancelled after 52 min
  (1 092 of 3 999 items run, none failed) and replaced by r4512, narrowed (`scripts/07-gate-checkpoint.sh`).
- "save scripts and other important intermediary files in the ticket's scripts/", then "it's more about the scripts and
  \"real\" documents". Scripts 05 to 11 are new here: the mains the debug drivers read (05), the recorder of the IR and
  the checks (06), the gate request (07), two edits of the design document (08, 09; the failed heredoc is not kept), and the
  two first drivers (10, 11), superseded by 01 and 02. 02 was extended to print the IR before, right after and at the end
  of specialization. `sources/02-*` to `04-*` are what 06 and 04 wrote; the callgrind files and binaries are not
  committed, and 04 makes them again. One-line shell commands were not scripts and are only in this diary where they
  mattered.

PR #80 opened at about 21:50, before any verdict.

The laptop rebooted at 22:53 and stopped the session, with the files above uncommitted. Nothing was lost.

## 2026-12-12 00:10 — Wrap-up: the verdict, and corrections

```
PASS after 30.7 min  checkpoint ctk-045/specialize on 8cb8e185df9ed3b7 (r4512)
  1909 items run, 1030 already proven; about 13.1 min of job time not spent
  corpus/c-testsuite engine=native @x64: 1 known failures (allowed; 219 passed, at least 219 required)
  corpus/torture engine=native @x64: 126 known failures (allowed; 1518 passed, at least 1518 required)
ledger: 2939 required items: 2812 passed, 127 known failures (suites that allow them)
```

Rereading the design report against the code, the recorded outputs and CTK-JS-020's branch, I found statements of mine that
were wrong, and corrected them (`scripts/12-design-doc-and-diary-corrections.py`):

- **Times in this diary.** Five headings carried times I had estimated, up to four hours late. They now follow the commit
  and file times.
- **R0 and R4.** The entry above says R0 is met and R4 "met but untested". On QuickJS neither held: CTK-JS-020 had to lift
  the inliner's caller limit (R0) and make `alloca` regions stable (R4), in its commit 0253e0c. Neither fix is in this PR.
- **R10** is met in part: a copy that calls an import or makes a `call_indirect` is not compared past that call.
- `assertFacts` is used by one unit test; the report said the toys run with it, on the interpreter and natively.
- Order facts come from signed comparisons only; the report said unsigned ones too. The check has no boundary values of its
  own for tags; the report said it has.
- The tagged `sum` stays in integers up to n = 65 536, not 92 681; the `i + 1` that remains is an `i64.add` and a wrap, not
  one 32-bit add.
- The toy's IR, node count (85, not 62) and checked states were from before the toy changed for R0, R5 and R11.

Commits: 9ebb5ab (ticket, design), ec274c3 (the pass, facts, intrinsics), 07f4b57 (check, branch facts), 5273eb7 (tests, docs),
8d9c67d (R0, R5, R11), fcc0ed4 (design report), 57a972b (scripts and sources), and the commit of this entry.

Assessment: go for QuickJS's integer subset, which CTK-JS-020 is doing. Open: its fixes to the pass must reach main with its
branch; R6, R7, R8, constant-object facts and the resume key are not built; the suites r4512 left out (design-doc/01 §10).
