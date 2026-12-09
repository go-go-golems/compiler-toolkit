---
Title: Diary
Ticket: CTK-JS-TRACE-REPL
Status: active
Topics:
    - compiler
    - javascript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T15:52:14.797686995-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-09 - Entry Title

<!-- Log entry content -->

## 2026-12-09 - Entry Title

<!-- Previous log entry -->

The diary of CTK-JS-TRACE-REPL: apps/js writes its stages for trace-repl (phase 4 of trace-repl's TRACE-002, the ctk
join). design-doc/01 is the contract. Steps are chronological.

## Step 1: The stages file, the shared function key, and sites that survive inlining

This step builds the compiler-toolkit side of phase 4 of trace-repl's TRACE-002: apps/js writes, for one program,
every function after each step of its whole-program compiler (ign, tjs, mid and each of mid's passes), with each op
keyed by the bytecode instruction it came from, under the same function key trace-repl gives V8's records of the same
program. `npm run js -- stages <program.js> -o FILE` writes it (src/stages.ts, format `ctk-stages/1`, design-doc/01).

The keys agree: for mandel-900.js (trace-repl's capture-v8 fixture, variant mandel), apps/js and trace-repl both give
`#496eb512800b`, `point#55160ecf8fad` and `run#59edf467919f`. Two small changes in packages/mid give an origin to ops
that had none (an inlined builtin's copy, and the root stack's stores and reloads), which takes `point`'s ops with a
site after inlining from 65 of 1122 to 1036 of 1122.

### Prompt Context
**User prompt (verbatim, 2026-12-09):** "can we stasrt phase 4?", then, while the ticket was being created: "call it
CTK-JS-TRACE-REPL". The standing instruction from earlier in the session: "Implement, commit at appropriate intervals
and keep a detailed diary as you work (using the diary format from the skill)".
**Assistant interpretation:** build the compiler-toolkit side of TRACE-002's phase 4 (TRACE-002 design-doc 01 §6.3:
apps/js writes its stages keyed by V8's bytecode) in a compiler-toolkit ticket named CTK-JS-TRACE-REPL, with a diary,
committing as milestones land; then the trace-repl side (`pkg/ctk`).
**Inferred user intent:** give apps/js's speculation work (CTK-JS-003's `speculate.ts` step 9, which will use recorded
feedback) a table of reference answers: for each instruction, V8's feedback and TurboFan's operation next to ours.
**Commit (code):** see the end of this step.

### What I did
- Worktree `../compiler-toolkit-wt/js-trace-repl`, branch `ctk-js-trace-repl/stages`, from origin/main 032d0b0 (first
  named ctk-js-013/stages; renamed when the user named the ticket). `npm install` there.
- Read: AGENTS.md; apps/js/README.md; src/{cli,program,listing,translate,whole,speculate,lower,engines,tier}.ts;
  packages/toolkit/src/{ir,instrument}.ts; packages/mid/src/opt/{pipeline,inline,gcroots,util}.ts.
- `src/program.ts`: `BytecodeFunction.key` = name `#` first 12 hex digits of sha256(instruction bytes), ranked `.1`,
  `.2`… by first source position when a name and a digest repeat (`rankKeys`).
- `src/whole.ts`: `Refusal` keeps the refused op's `loc`; `speculateWhole` and `compileWhole` return `rejectedAt`.
- `src/stages.ts` (new): `recordStages` translates nothing itself; it records ign from the module, runs `compileWhole`
  and `optimizeMid` under `tk.instrument(tk.instruments.trace({fns: ['<id>#call', …], print, same}))`, and writes
  tjs and every mid step that changed a function; `siteOfValue` walks `loc` and `origin()` breadth first.
- `src/cli.ts`: the `stages` command; `src/index.ts` exports.
- `packages/mid/src/opt/inline.ts`: `bb.origin(c)` before each copied value and terminator.
- `packages/mid/src/opt/gcroots.ts` (precise mode): the stores before a call are built with `origin(c)`, each reload
  with `origin(c, x)`.
- `apps/js/test/fixtures/trace-repl/mandel-900.{js,listing,stdout}`, made by `scripts/01-make-mandel-fixture.ts`
  under node v22.23.5; `apps/js/test/stages.test.ts` (6 tests).
- design-doc/01: the format, the key, sites through origins, refusals, open questions.

### Why
- **The key from the bytecode.** apps/js's `id` depends on the importer's walk of constant pools, and V8's addresses
  change per run. The bytes V8 printed are the one thing both tools hold. trace-repl already keys functions this way
  (`pkg/v8/model.go`), so apps/js adopts its rule rather than inventing one; the rank order is trace-repl's too
  (source start), which needed no change on its side.
- **The trace instrument for mid.** It already records a function after every step that changed it, with a custom
  print; a structured print gives the ops with their sites without a second walk of the pipeline.
- **Origins in packages/mid rather than in stages.ts.** Only the inliner knows which call a copied value is for, and
  only the root-stack pass knows which call a store is for. Without them, after inlining, 94% of `point`'s ops had no
  site. Both changes are metadata: no pass reads `origin()`; only the toolkit's `trace()` and this file do (checked:
  `grep -rn "\.origin()"` over packages and apps finds only speculate/lower/whole's resets, `b.origin()`, and stages.ts).

### What worked
- `npm run js -- stages test/fixtures/trace-repl/mandel-900.js -o …`: "3 functions (3 compiled), stages: ign 3, tjs 3,
  mid 12; 0 refused", 1,471,993 bytes.
- trace-repl's keys for the same program, asked of its fixture capture with `a.variant("mandel")` and
  `["(top)", "point", "run"].map(n => m.function(n).id)`: `{"ok":true,"value":["#496eb512800b","point#55160ecf8fad",
  "run#59edf467919f"]}`, the keys apps/js computes.
- Sites, `point`, mid stages (sited ops / ops), before and after the two origin changes:

  | stage | before | inline.ts only | both |
  |---|---|---|---|
  | lower | 71 / 267 | 71 / 267 | 224 / 267 |
  | inline | 65 / 1122 | 883 / 1122 | 1036 / 1122 |
  | gvn | 56 / 1064 | 842 / 1064 | 995 / 1064 |

- Every refused function in the corpus has a site: a sweep of corpus/ found 15 programs with refusals, all with a
  `loc` except strict.js's 4 (refused before any op: `argv`).
- `node --conditions=ctk-source --test test/stages.test.ts`: 6 pass. `npm run check` in apps/js and packages/mid:
  no errors. These are local development runs; the verdict is the gate's (next step).

### What didn't work
- The first inlining test asserted that `point@21` (`Mul r1, [3]`) gains ops in `inline`:
  `AssertionError [ERR_ASSERTION]: inline: 16 ops at @21, lower: 16`. GenericMultiply is larger than mid's inliner
  takes, so it stays a call; GenericAdd, GenericSubtract, the comparisons and GenericIncrement are inlined
  (`@24`: 16 → 143 ops). The test now checks `@24` (`zr * zr + zi * zi`).
- The first fixture header said `under node v24.18.0 (V8 13.6.233.17-node.50)`: it printed the node running the
  script, not the node `capture()` runs (v22.23.5). The fixture script now writes `NODE_RELEASE` and `V8_VERSION`.

### What I learned
- In whole-program mode mid's inliner copies the small generic builtins (add, subtract, compare, increment) into
  `point`, not GenericMultiply. In TurboFan's compile of `point` the same multiply is a `Float64Mul` (TRACE-002
  design-doc 01 §2.7); here it is a call of a builtin that is not even inlined.
- `optimizeMid` changes `point` in three passes only (inline, simplify, gvn); the other passes leave it as it is, so
  the trace records no stage for them.

### What was tricky to build
- **Which `loc` is a site.** A runtime builtin copied into a function may carry its own `loc`; a site must name an
  instruction of the program. `siteOf` accepts a `where` only when its function id is one of the program's, and the
  walk goes on through origins when a `loc` is not a site.
- **The builder's origin is sticky** (`Builder.origin` sets it for every value made after it). The inliner sets it
  before each copied value of a block builder, and gcroots sets it once per call for the stores and once per reload.

### What warrants a second pair of eyes
- The two packages/mid changes: they change what `Value.trace()` prints for inlined builtins and root-stack code
  (the call now appears as an origin). No test prints such a trace that I found; the gate's suites decide.
- The gate scope: touching packages/mid puts the real-world suites in scope (AGENTS.md: "except if we modify the mid IR
  or lowering"). These changes are metadata, not IR or lowering, but the planner decides, not me.

### What should be done in the future
- trace-repl's `pkg/ctk` domain reads this file (TRACE-002 phase 4, the trace-repl side).
- CTK-JS-012's profiles could key by the same `key@offset`.

### Code review instructions
- Start at `apps/js/src/stages.ts` (`recordStages`, `siteOfValue`), then `program.ts` (`key`, `rankKeys`), the
  `Refusal` change in `whole.ts`, and the two origin calls in `packages/mid/src/opt/{inline,gcroots}.ts`.
- `npm run js -- stages apps/js/test/fixtures/trace-repl/mandel-900.js -o /tmp/m.json` (from apps/js), then
  `npm run gate -- test --base 032d0b0`.

### Technical details
- Op record: `{id, ref, op, block, args, attrs, label, site}`; site `key@offset`, e.g. `point#55160ecf8fad@21`.
- Stage record: `{seq, track: ign|tjs|mid, name, fn: key, ops}`; mid's first stage is `lower` (the trace's `input`).
- Event: `{kind: 'refused', type: 'translate'|'speculate-whole', fn, site, reason}`.

**Commit (code), Step 1:** a36b576 — "apps/js: the stages file for trace-repl (ctk-stages/1), keyed by V8's bytecode".

## Step 2: The first gate verdict, two format additions for the reader, and the reader itself

The `test` gate passed on Step 1's tree. Writing trace-repl's reader (`pkg/ctk`) then showed two things the file
lacked: a function's instructions, so the reader can list a function's sites with their text as the v8 domain does,
and which function is the top level, so it can name it `(top)` as the v8 domain does. Both are now in the file. The
reader is built and joins with V8 on the mandel fixtures: the work list of design-doc/01 §6 is its output.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Commit (code):** 85b25f0 — "apps/js stages: each function's instructions (offset, text), the sites trace-repl
lists"; 0223a36 — "apps/js stages: mark the program's top-level function".

### What I did
- `npm run -s gate -- plan test --base 032d0b0`: 15 demands, "about 43 core-minutes; expected about 6 min on idle
  hosts". `npm run -s gate -- test --base 032d0b0 --detach` → r3003 ("819 items, expected about 30 min (measured
  times)"), then `npm run gate -- wait r3003`.
- `StageFunction.instructions` (`{offset, text}` from `printInstr`) and `StageFunction.top` (`f === program.root`);
  the test pins `point`'s instructions 10–12 and each function's `top`.
- design-doc/01: the `functions` row of §2's table; §6, the reader and the six rows of the work list.
- In trace-repl (its TRACE-002 diary Step 14): `pkg/ctk`, `capture --domain ctk --ctk-js DIR`, the help page
  `trace-repl-ctk`, `examples/ctk`, a fixture made with this branch at 0223a36.

### Why
- The instructions could have been left to the reader to take from the v8 side of a join, but then a ctk variant alone
  would have sites without text, and a ctk-only query could not list a function's instructions.
- `top` instead of the convention that the root's id is `main`: a user function named `main` is `main#2` only by the
  importer's order of visiting; the flag says it outright.

### What worked
- r3003: `PASS  test ctk-js-trace-repl/stages (r3003) on tree 941618550dbd498e after 12:19: 819 items, 819 run, 0
  shared, 0 already proven`, every demand passing: test/packages/mid @x64 (74 + 74), test/apps/js @x64 and @arm64
  (327 + 326, 1 skipped each), six typechecks, ladder/js @x64 and @arm64, spec/native @x64 and @arm64, bench @x64 and
  @arm64.
- `node --conditions=ctk-source --test test/stages.test.ts`: 6 pass after each addition; `npm run check`: clean.

### What didn't work
- The first `instructions` assertion used `slice(9, 12)` and got offset 13 (`Ldar r0`) first: offset 15 is the 11th
  instruction. Fixed to `slice(10, 13)`.

### What I learned
- Joined with V8 on the fixtures, all 112 sites of the three functions have the same key and text on both sides, except
  that V8's jump texts carry a run-local target address (`JumpIfFalse [78] (0x250faebca069 @ 89)`), which `printInstr`
  leaves out.

### What should be done in the future
- The checkpoint (Step 3).

### Code review instructions
- `apps/js/src/stages.ts` (`StageFunction`), `apps/js/test/stages.test.ts`.

## Step 3: The checkpoint passes; pushed, and pull request #55

The branch's milestone verdict is in: `checkpoint` passed on the final code tree, real-world programs included. The
branch is on origin with pull request #55. Its final verdict is the coordinator's `pr`, because the change reaches
`packages/mid`.

### Prompt Context
**User prompt (verbatim):** "why wouldn't you open a PR? but yes you can push, already"
**Assistant interpretation:** push the branch and open its pull request.

### Evidence and commits
- `npm run -s gate -- test --base 032d0b0 --detach` → r3046: `PASS  test ctk-js-trace-repl/stages (r3046) on tree
  e453c45c5d76a3f3 after 9:59: 819 items, 17 run, 0 shared, 802 already proven` (85b25f0 and 0223a36 included).
- `npm run -s gate -- plan checkpoint --base 032d0b0`: 24 demands, "about 117 core-minutes; expected about 10 min on
  idle hosts"; 8 suites left out for their engine (interp, rv32emu).
- `npm run -s gate -- checkpoint --base 032d0b0 --no-supersede --detach` → r3060: `PASS  checkpoint
  ctk-js-trace-repl/stages (r3060) on tree 0a24e853d1fb54ad after 12:29: 1075 items, 262 run, 0 shared, 813 already
  proven`. Every demand passed, among them test/packages/{mid,backend}, test/apps/{c,wasm,js,workbench},
  test/tools/{bench,bench-js}, ladder/js, spec/native, bench and bench-js on x86-64 and AArch64, realworld
  doom/lua/sqlite/zstd native on x86-64, and stress/js-gc on both.
- Why I had not opened a PR before being asked: CTK-JS-003's diary quotes a coordinator's brief to its sub-agent,
  "commit, push, no PR", which I took for a rule. AGENTS.md reserves only the `pr` gate event for the coordinator.
- `git push -u origin ctk-js-trace-repl/stages`; https://github.com/go-go-golems/compiler-toolkit/pull/55. It
  conflicts with draft #54 (CTK-JS-013) in `apps/js/src/program.ts` and `apps/js/src/whole.ts` (`git merge-tree
  --write-tree origin/ctk-js/test-playbook HEAD`); its body says whichever merges second resolves.

### Remaining requirements and next action
- The coordinator's `pr` on #55's final tree.

## Step 4: The review's finding: a selection's refusals, and the functions its sites name

Codex reviewed #55 at a5c8184 and found one problem (P2, `apps/js/src/stages.ts:158`). With a function selection,
`functions` and `stages` were filtered, but refusal events were not: recording only `main` of corpus/bits.js still
emitted the refusal of `ops`, a function the file did not list. Events now follow the selection. The same review made me
check sites: an op inlined from another function keeps that function's instruction, so a selection could record sites
of a function it does not list. The file now lists every function a recorded site names.

### Prompt Context
**User prompt (verbatim):** "and codex review item here https://github.com/go-go-golems/compiler-toolkit/pull/55 as
well"
**Assistant interpretation:** fix what the Codex review on #55 found, and answer it on the PR.
**Commit (code):** see the end of this step.

### What I did
- `gh api repos/go-go-golems/compiler-toolkit/pulls/55/comments`: one finding, "Apply the function selector to refusal
  events".
- `recordStages`: both refusal loops skip functions outside the selection; `listed` is the selected functions' keys
  plus the function of every site an op or event records; `functions` is filtered by `listed`.
- `test/stages.test.ts`: "a selection's events and sites name only functions the file lists" (bits.js with `main`;
  mandel with `run`).

### What worked
- `node --conditions=ctk-source --test test/stages.test.ts`: 7 pass. With `src/stages.ts` stashed, the new test fails
  as the review describes: `AssertionError [ERR_ASSERTION]: ops is refused, main is not: no event`.
- `npm run check`: clean.

### What didn't work
- The test first asserted that `run` alone records sites of `point`, on the belief that `point` is inlined into it:
  `AssertionError [ERR_ASSERTION]: run records sites of point`. TurboFan inlines `point` into `run`; mid does not. A
  sweep of every corpus program found no stage with another JavaScript function's site: calls between JavaScript
  functions are not direct in mid, so its inliner never sees them. The test now checks the rule as an invariant.

### What I learned
- The second rule has no case today; CTK-JS-013's direct calls (#54) are what will make mid inline one JavaScript
  function into another, and then this file records it correctly.
- Gate: `npm run -s gate -- test --base 032d0b0 --detach` → r3102: `PASS  test ctk-js-trace-repl/stages (r3102) on
  tree 6915ecf85430da54 after 12:49: 819 items, 17 run, 0 shared, 802 already proven`; test/apps/js 328 + 327 (1
  skipped) on x86-64 and AArch64. The checkpoint r3060 is of the tree before this fix, which reaches only apps/js.
- Replied on the review comment with the commit and the test
  (https://github.com/go-go-golems/compiler-toolkit/pull/55#discussion_r4864291251); #55's description lists r3102.

**Commit (code), Step 4:** a482663 — "apps/js stages: a selection's refusals only, and every function a recorded site
names".

## Step 5: Rebased onto main, a refusal fixture of our own, and a guide for apps/js developers

I rebased the branch onto main (c2ead36, 39 commits since 032d0b0, among them CTK-JS-004's objects and CTK-JS-010's
gate work). Two files conflicted, and main's work changed what the refusal tests could rely on: every corpus program
now compiles whole, so `bits.js` refuses nothing. A new fixture, `test/fixtures/trace-repl/refused.js`, keeps one
refusal. Then, at the user's request, I wrote `apps/js/docs/trace-repl.md`, which explains trace-repl to an apps/js
developer, with recipes whose outputs come from a real session.

### Prompt Context
**User prompts (verbatim):** "rebase on main for #55, merged https://github.com/go-go-golems/trace-repl/pull/1";
then (about documentation) "use a textbook authoring style, also add to compiler-toolkit".
**Assistant interpretation:** rebase `ctk-js-trace-repl/stages` onto main, gate it, force-push #55; add an apps/js guide
to trace-repl to this branch.

### What I did
- `git branch backup/ctk-js-trace-repl-stages-pre-rebase HEAD`, then `git rebase origin/main`.
  - `apps/js/src/program.ts`: main added `functionNameOf`, this branch `rankKeys`, at the same place; both kept. A
    function's `name` is still `raw.name`, which the key reads, so keys are unchanged.
  - `apps/js/src/whole.ts`: main implemented array literals, `define_own_keyed` with `set_name` and the `argv` case,
    which this branch had turned into `refuse(v, …)` calls. I took main's file and applied this branch's change again:
    `Refusal` with its `loc`, `rejectedAt` on `WholeSpeculation` and `WholeProgram`, and `refuse()` for the two
    refusals left (`bigint`, and an op not compiled yet).
- `npm install` (main's dependencies changed); `npm run check`: clean.
- `test/stages.test.ts`: "a refused function is an event at the op it stopped at" failed (`actual: []`): bits.js
  compiles whole on main. A sweep of the 40 corpus programs found no refusal left. `refused.js` holds `big`, whose
  object literal holds a BigInt (CTK-JS-006), next to a function that compiles; it is refused at
  `big@0 CreateObjectLiteral`. The refusal and selection tests use it. `scripts/01-make-mandel-fixture.ts` now takes
  program names and captures `refused.js` too. Commit 0e28cf3.
- Gate: `npm run -s gate -- test --base origin/main --detach` → r3157 (running when this step was written).
- `apps/js/docs/trace-repl.md` and a README entry (65d91c2): the shared key; setup; what `stages` writes and how an op
  finds its instruction; six recipes (work list, one instruction, where mid grows a function, what changed between two
  revisions, a refused function beside V8, TurboFan's view of an instruction).

### What worked
- `node --conditions=ctk-source --test test/stages.test.ts`: 7 pass; with `src/stages.ts` as at b6e5862, the selection
  test fails as the review described (`AssertionError [ERR_ASSERTION]: big is refused, inc is not: no event`).
- The guide's outputs come from one session on a capture of `mandel-900.js` and `refused.js`: v8 variants, and ctk
  variants from this branch (0e28cf3, `mandel.after`) and from the pre-rebase branch (52f35f9, `mandel.before`,
  checked out in a scratch worktree and removed afterwards). The work list and the one-instruction output equal
  trace-repl's fixture outputs.

### What didn't work
- The "where mid grows a function" recipe first reported that only offset 8 grew. `q.run` returns at most 200 rows
  unless given `maxRows` (`"note": "showing 200 of 1122; q.run(plan, { maxRows: n }) shows more"`); with
  `{ maxRows: 5000 }` the answer is right. The guide teaches it, and so does trace-repl's user guide now (18dfeb0).
- `q.compare(...).matchOn("site")` matched nothing between two variants: a site object includes its variant. Matching
  on `"site.key"` finds the one changed instruction.

### What I learned
- Between the two revisions, only `(top)` changed in mid (inline 251 → 254): `LdaGlobal [3], [0]` (`console`) at
  offset 21 has one more `i64.const`, `br` and `i64.eq` after inlining; `point` and `run` are identical.
- mid's inliner copies `GenericLessThan`, `GenericLessThanOrEqual` (20 → 208 ops at their instructions), `GenericAdd`
  (16 → 143) and `GenericSubtract` (16 → 71) into `point`, and not `GenericMultiply`.
- trace-repl's ctk fixture was made at 0223a36; on main, `(top)`'s mid stages from `inline` on have three ops more.
  trace-repl's tests read the committed fixture, so they are unaffected.

### Remaining requirements and next action
- r3157's verdict; raise apps/js's expected test count if it passes with more; force-push #55 and update its body.
