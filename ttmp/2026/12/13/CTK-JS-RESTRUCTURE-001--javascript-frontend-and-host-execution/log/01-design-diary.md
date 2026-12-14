---
Title: Design diary
Ticket: CTK-JS-RESTRUCTURE-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Function state and recursive dispatch
    - Path: repo://apps/js/src/module-session.ts
      Note: Per-instance bindings
    - Path: repo://apps/js/src/program.ts
      Note: Bytecode identity
    - Path: repo://apps/js/test/language.test.ts
      Note: Observable cleanup order
ExternalSources: []
Summary: Split source generation, listing recovery and host execution while maintaining one bytecode program contract.
LastUpdated: 2026-12-13T10:32:10.437583272-05:00
WhatFor: Split source generation, listing recovery and host execution while maintaining one bytecode program contract.
WhenToUse: Resume the design and trace decisions to the source snapshot.
---

# Design diary

## Step 1 — Establish the initial scope

Split source generation, listing recovery and host execution while maintaining one bytecode program contract. Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 2 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/front/generate.ts`, `apps/js/src/program.ts`, `apps/js/src/translate.ts` at `39f7e27` and wrote the [design](../design-doc/01-from-source-and-listings-to-executable-ign.md). Review abrupt completion, lexical bindings and the browser import graph together with the module and host tests.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Separate the two producers and the host

With the native driver merged, a compiler that only needs function identity should be able to consume Program without loading the V8 importer. I moved the importer and split module compilation from host instantiation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved listing decoding to `import-program.ts`, literal shape construction to `literals.ts` and the shared handler type to `program.ts`. Split `module-package.ts` and `module-session.ts` from `modules.ts`. Rewired the browser and Node exports, command line and native outlining imports.

### Why

The source generator imported literal helpers from the source recovery module and its assembler imported the key function from the V8 linker. Both dependencies pointed toward a different frontend. Source compilation and linking now share records in the opposite direction.

### What worked

The original import census measured 17 local browser modules and 50 whole-program modules. The new graph counted 18 and 48. The change in total hides the important result, which is that recovery and listing parsing are absent from the source path. JS and workbench type checks passed locally.

### What didn't work

`git diff --cached --check` on the preceding roadmap milestone reported trailing whitespace in `ctkarch1-failure.txt:9` and two timing state files. Removed trailing spaces in those display logs. Roadmap commit `5a1ba7a` follows the scoped Elixir and gate checkpoint r4986, which passed all 33 items.

### What I learned

Both producers rank identical function keys. The source iterator already supplies source order. The listing needs a sort by the minimum source position within each group of collisions.

### What was tricky to build

Moved the grouping and suffix assignment to rankKeys. Its optional position function is used only for groups with collisions, keeping the original source order for the generator.

### What warrants a second pair of eyes

Check module path normalization and identity, especially fresh cells across sessions and cached failures within a session. Verify that function key computation still uses the same digest bytes.

### What should be done in the future

Split the generator by emission responsibilities, then exercise browser execution, JS tests and package workloads.

### Code review instructions

Review `program.ts` first, then the two rankKeys calls. The session imports the package contract and linker dependencies, while the compiler produces ordinary records.

### Technical details

`npm run -s gate -- test --here --base 5a1ba7a --suites typecheck/apps/js,typecheck/apps/workbench` passed both items. See [the verdict](../sources/js-front-boundary.txt).

## Step 3. Extract emission handlers and compare observable cleanup

The source generator is down from 1,891 lines at the merge to 639. Its recursive dispatch and register allocator remain together. Single-purpose handlers take a context exposing the capabilities needed for the operation and its callees.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path. Preceding commit `d0971e3` isolated the bytecode and module boundaries.

### What I did

Extracted bindings, control, iteration statements, the iterator protocol, operators, aggregate literals and assignment. Shared the signed small-integer test with literal construction. Added tests for equal bodies with equal names and for a pending return through synchronous and awaiting cleanup. Linked the ticket's emission suite temporarily.

### Why

Moving methods unchanged into mixins would have retained access to every field. Typed context intersections let a destructuring handler close an iterator without exposing the next register counter. Dispatch back to the generator avoids runtime import cycles.

### What worked

[The emission gate](../sources/js-emission4.txt) passed all 26 cases with checks off and on, plus type checking. The two synchronous cases and their two asynchronous counterparts compared values or exceptions and ordered effects with Node. Both paths recorded next, finally, close.

### What didn't work

`npm run -s gate -- test --here --base 5a1ba7a --suites typecheck/apps/js` first reported `src/front/generate.ts(400,7): error TS1068: Unexpected token. A constructor, method, accessor, or property was expected.` The extracted while loop lost its final three lines. After restoring the block, the same command reported `src/front/aggregates.ts(104,25): error TS2300: Duplicate identifier 'g'.` The new context name overlapped a getter register. Named the register getter and its partner setter. Adding `,js/emission` to the suites then returned `gate: 54-emission.local.ts: suite js/emission: `timeout` is required`. Applied the timeout from the local examples suite. `npm run -s gate -- plan checkpoint --base 5a1ba7a` and `npm run -s gate -- plan test --base 5a1ba7a` reported `error: unable to create temporary file: Read-only file system`. Repeated with permission for Git snapshot writes.

### What I learned

The static census reports 26 modules for browser, 48 for whole and no new runtime import cycle. Separating a dependency can increase the number of files loaded while eliminating an entire unrelated producer.

### What was tricky to build

The iterator protocol serves for-of, destructuring and spread. Moving it into the loop handler would include the complete statement and control interface in the operator for array spread.

### What warrants a second pair of eyes

Review the payload register during suspension and the catch paths in closeIterator. The source differential checks order as well as the final result.

### What should be done in the future

Wait for r4990 and the separate checkpoint. The full test request includes test262 across two architectures. Keep developing against the captured revision while the scheduler works.

### Code review instructions

Start at statement and expr in generate.ts. Follow jumpOut and tryFinally in control.ts and closeIterator in iterator.ts. Inspect [the census](../sources/frontend-imports.txt) for the unchanged RTQ cycle.

### Technical details

The successful local command was `npm run -s gate -- test --here --base 5a1ba7a --suites typecheck/apps/js,js/emission`. Unlinked 54-emission.local.ts before `npm run -s gate -- test --base 5a1ba7a --no-supersede` and `npm run -s gate -- checkpoint --base 5a1ba7a --no-supersede`.

## Step 4. Track independent frontend verdicts

The generator cutover landed in `124a63b` following the program and module change in `d0971e3`. The frontend tree can be evaluated independently while the optimizer changes.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Submitted `npm run -s gate -- test --base 5a1ba7a` and the checkpoint with supersession disabled. The sessions retain their own request handles.

### Why

A pass through the parser alone does not cover the context in which closures are created or the final completion of a protected loop.

### What worked

Both requests reached the scheduler. Test r4990 covers 41,767 items. Checkpoint r5002 covers 1,125.

### What didn't work

`git diff --cached --check` reported `apps/js/src/front/assignment.ts:219: trailing whitespace.` The same issue appeared in control.ts at 93 and iteration.ts at 150. Removed those spaces before committing.

### What I learned

The frontend type checks and emission fixture are short. The distributed request includes individual test262 cases and has a much longer life.

### What was tricky to build

The scheduler snapshots source before the diary commit. Only whitespace and documentation changed after submission.

### What warrants a second pair of eyes

Check the asynchronous close after a finally block in both the return and throw paths.

### What should be done in the future

Record both final verdicts before closing task t8na.

### Code review instructions

Review the two commits in order and consult the emission verdict in sources.

### Technical details

The two logs are `js-front-test.txt` and `js-front-checkpoint.txt`. Their progress counts are not pass counts.

## Step 5. Test what the number analysis knows about negation

The distributed checkpoint finished with four failures from one test file. I checked the failing assertion against the implementation and runtime before changing the test.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Replaced the absence check for a BigInt runtime class with a source-to-Ign check for mixed calls and numeric calls, then checked the generic case in numbers.js. Expanded the focused gate to include all six number cases.

### Why

BigInt words entered the runtime in c64506c. The transfer rule in numbers.ts and specialization in whole/build.ts already preserve an unknown operand for negation.

### What worked

Both final runs passed 32 tests per mode and the JS type check. r5002 passed the ladder, benchmark programs and GC stress on both machines for the earlier snapshot.

### What didn't work

`npm run -s gate -- log r5002 --job j5093` lists `the rules assume no BigInt: the runtime has no BigInt class` in both modes. Checkpoint r5002 passed 1121 of 1125. `npm run -s gate -- test --here --base 5a1ba7a --suites js/emission,typecheck/apps/js` then produced `error TS2345: Argument of type '"neg"' is not assignable` and `AssertionError [ERR_ASSERTION]: neg` with `'any' !== 'number'`. The lockfile preparation failure during the next attempt is in roadmap Step 8. That attempt eventually passed, and so did the explicit repeat.

### What I learned

A tagged result on unknown input and a Number on known input test both directions of the decision.

### What was tricky to build

Filtering values by kind follows other static number checks and avoids claiming the typed accessor accepts the generated name.

### What warrants a second pair of eyes

The fixture proves representation choices. It does not broaden the JS language contract.

### What should be done in the future

Read the cross-host result on the integrated compiler before finishing the ticket.

### Code review instructions

Compare test/numbers-types.test.ts against the neg rule and the lowering site. See sources/js-bigint*.txt.

### Technical details

No production number analysis changed. The extra six cases bring the ticket suite from 26 to 32 per mode.

### Cross-host and CI follow-up

The worktree repair is `b3b68fe`. The [test request](../sources/js-front-test.txt) r4990 finished with 35,871 passing items, 5,892 allowed known failures and four failures in numbers-types.test.ts on the older snapshot. The previous checkpoint r5002 had the same four failures. GitHub's test jobs on #92 through #94 all identified the same two stale assertions. The isolated local correction for #92, `e4b7000`, includes the assertion changes and the Elixir review repair. Its focused run passed. A merge-tree calculation against both published downstream heads reported no conflicts. Publishing and remote validation remain separate.

## Step 6. Check emission and host behavior after the shared host migration

The implementation is merged. This entry records the final scoped review on the integrated code at 5490a1b and distinguishes the older distributed results.

### Prompt Context

Complete consolidation and keep the implementation record with the ticket.

### What I did

Trace the two inputs to Program and the browser entry, then review the session probe. The JS host moved to ctk-run/instance after the previous two-host check.

### Why

Confirm that the boundary still works after the native instance and tail-transfer work.

### What worked

js/emission passed 32 cases per mode. The JS program and session suites passed 35 and two per mode. JS and workbench typechecking succeeded.

### What didn't work

The first job limit interrupted js/link, rtq/sources and rtq/collector. The scheduler retried all three successfully. The separate r5385 checkpoint failed in test/apps/c, jvm/jtreg and jvm/openjdk. Its JS rows are individually green.

### What I learned

Separate suites report separate observations. The earlier two-host JS receipts predate the host move.

### What was tricky to build

An old timeout does not establish a failure of any individual outstanding case. r5572 tracks the full x64 JS suite on the merged implementation.

### What warrants a second pair of eyes

Check module identity and source offsets on a second module. Compare observable behavior to the host when changing bytecode generation.

### What should be done in the future

Record the outstanding distributed outcomes in CTK-ROADMAP-001.

### Code review instructions

Read the integration review at commit 0c16328 alongside the new handoffs.txt and public-api.txt receipts in the roadmap sources.

### Technical details

Local test requests with base 1aa481b passed 73/73 on dc4eb52a2fdb24f4 and 60/60 on 7ab023d98d833f0e. The parent diary records both selections.
