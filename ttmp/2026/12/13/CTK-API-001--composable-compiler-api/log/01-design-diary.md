---
Title: Design diary
Ticket: CTK-API-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
LastUpdated: 2026-12-13T10:32:18.721878887-05:00
WhatFor: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI. Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 5 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/toolkit/src/stages.ts`, `packages/toolkit/src/pass.ts`, `packages/toolkit/src/ir.ts` at `39f7e27` and wrote the [design](../design-doc/01-definitions-sessions-parameters-and-documentation.md). Review stage invalidation, mutable artifact ownership, public type inference and behavior when no UI is present.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Add definition help and run Typed with toolkit pipelines

The implementation starts from the existing operation metadata, pass body and revision cache. The existing combinator already supports repeatable order. The new behavior is editing that order by name and asking a definition for help without executing it.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Implemented `doc` and `help` for definitions and named members, signatures and completion from IR declarations, integer and boolean parameters, immutable configuration changes, and named pipeline edits. Replaced the old about calls across the applications and all toolkit consumers. Updated the manual, release note and examples.

### Why

A second execution mechanism would bypass the existing verification, tracing and skip instruments. Typed had its own changed flag and module pointer captured in a shared pass. The function already knows its module.

### What worked

The [probe](../sources/api-probe.txt) passed 62 existing toolkit cases per mode. The [definition gate](../sources/api-defs.txt) passed 65 per mode, declarations and QuickJS. The [consumer run](../sources/api-migrate.txt) passed 29 items including 35 Typed cases and eight dependent type checks.

### What didn't work

The normal gb-riscv32 checkout did not contain its runner. `ls -l /home/manuel/code/wesen/2026-12-04--gb-riscv32/build/qjs/qjs-run` reported `No such file or directory`. Located a built host runner under the same project’s worktrees and supplied it as declared gate data.

### What I learned

A named order must preserve repeated steps. Typed deliberately inlines twice and runs several cleanup passes repeatedly. Replacing a name edits every occurrence.

### What was tricky to build

The editor needs completion without compiling a program. The live value is available only inside the inspection callback. Tests count callback invocations and graph runs before and after help.

### What warrants a second pair of eyes

Check the Typed sweep after a rewrite and verify that rule skipping cannot leave a changed flag on another invocation.

### What should be done in the future

Port JS profile decisions and the workbench controls. Measure reuse across a real edit, including the costs of cloning TJS.

### Code review instructions

Start with `packages/toolkit/test/definitions.test.ts` and `test/types.test.ts`. Then inspect Typed’s `passes/pass.ts` and `passes/pipelines.ts`.

### Technical details

Linked `gate/56-definitions.ts` for the local request. The runner SHA-256 is `99305e866a2a8baf817743160f429b057a6a99af67c6f16c5ffb2ae62cc242a5`. See each verdict for its suite selection on base `94b68f2`.

## Step 3. Recompute the profiled optimizer without replaying training

The builders and Typed landed in `1bbcbdd`. JS now builds its named optimizer from the same definitions as its single-run compiler. An interactive graph can afford a private copy at the mutation boundary. The one-shot and streaming paths do not pay for that copy.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Added `jsCompilation(source, frontend)`, explicit training and settings nodes, and independent calls to specialization, optimization and linking. Bound the actual hot-callee budget and derived a variant without load elimination. Added contextual help on the live TJS guard.

### Why

Training can run arbitrary program effects. Changing an inlining limit should not silently execute them a second time.

### What worked

[The second session run](../sources/api-session2.txt) passed both cases twice. In an A/B/A sequence the session ran its frontend, recorder and specialization once each and optimization three times. Zero budget changed TJS. Both results matched fresh builds and a second graph was unaffected.

### What didn't work

`npm run -s gate -- test --here --base 94b68f2 --suites typecheck/apps/js,definitions/session` first failed with `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value: assert.ok(value)`. The ordinary result profile did not generate untag_int32. The type check also reported `TS2345: Argument of type '"overflow.js"' is not assignable to parameter of type '"retype.js"'.` Used a string source domain, explicit run keys and the existing Smi adversarial profile to produce a real guard.

### What I learned

A maximal budget and a disabled one expose different bodies. A profile alone does not imply a narrowed representation or an eligible inlining site.

### What was tricky to build

The test reads actual operation attributes from the second argument and serializes only the result of the help callback. The operation is installed by a dynamic fragment, so the test filters existing values by kind.

### What warrants a second pair of eyes

Verify clone behavior on a native backend in addition to TJS comparisons. Retained representation and cold-block side tables matter there.

### What should be done in the future

Connect the workbench editor to a graph per input, resolve controls for the page, and capture the actual pass changes.

### Code review instructions

Review `apps/js/src/whole/session.ts`, `whole/optimize.ts` and `test/session.test.ts`. Compare the boundary in `whole/plan.ts` for a one-shot call.

### Technical details

The graph is lazy. Its linked node ran zero times for a TJS-only comparison. A profile edit recomputed specialization. A source change recomputed Ign.

## Step 4. Type source choices and release consumed graph outputs

The browser controls exercise the same public API as the profiled optimization session from `3d121ea`.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Added a typed choice to tk.param and tests that infer its literal strings. The help map is available to the renderer. Invalidating a stage now drops its own cached value immediately. Used the existing invalidation operation after consuming linked Mid. Moved the TJS inliner copy number to its invocation's statistics.

### Why

The editor should hold one copy of its current Mid input before each target starts. A stale value in the node retained a whole program until a later read.

### What worked

[The corrected client run](../sources/choice-clients2.txt) passed 38 items including dist, QuickJS, 65 toolkit, 28 shared workbench, 24 flow, 21 link and two session tests in both check modes where applicable.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base 94b68f2 --suites test/packages/toolkit,definitions/dist,definitions/quickjs,typecheck/apps/workbench,typecheck/packages/workbench,typecheck/apps/js,test/packages/workbench,definitions/session,js/flow,js/link` reported `error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.` Moved the assignment after super(). Repeating with `,browser/js` added found the cold-call assumption recorded in WB-001 Step 2.

### What I learned

The graph already has a suitable public operation for relinquishing a stage. Dropping the value does not discard a dependent's own cached result.

### What was tricky to build

The TypeScript check needs to see the keys of the choices, while capture readers receive ordinary strings to validate.

### What warrants a second pair of eyes

Review the behavior of the choice named constructor and the typed negative case. The first uses an inherited key to check the own-property rule.

### What should be done in the future

Run the final retention case under the public source and distribution checks.

### Code review instructions

Read docs.ts, stages.ts, the final cases in definitions.test.ts and the browser consumer in build/bundle.ts.

### Technical details

The test verifies immediate reference release and lazy recomputation. It does not claim that an external holder of a compiled program releases memory.

### Verification and publication

Commit `082f4d5` contains the choices and graph retention changes. [The final definition gate](../sources/choice-release.txt) passed all 18 items. It includes 66 toolkit cases in each mode, the two JS session tests in each mode, JS type checking, distribution checks and QuickJS. Closed nznw and the ticket. Published *Defining passes and reusing specialization across compiler experiments* to go-go-parc and verified the remote tip `7f5f682`. The two preceding JS restructuring reports are in `29ec059`. Their distributed verdicts are still tracked independently.
