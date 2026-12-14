---
Title: Design and implementation diary
Ticket: CTK-ARCH-003
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design decisions and implementation handoff for CTK-ARCH-003."
LastUpdated: 2026-12-14T11:11:49.148121336-05:00
WhatFor: "Track work and decisions for CTK-ARCH-003."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-ARCH-003

Coordinate the six migrations and evaluate whether a compiler can share infrastructure without surrendering its own execution model. The same public stage inventory can describe different dependency graphs. The coordinator needs to distinguish declared edges from recorded execution.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/toolkit/src/index.ts` and `packages/mid/src/program.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Coordinates the other six tickets. Start with the audit.

### What worked

The source-loading probe on Node v24.18.0 returned one stage name, empty help and zero runs. Python parsed YAML successfully. Running `node --conditions=ctk-source "$T/scripts/01-inspection.mjs"` with T set to this ticket recorded 9 and 7 cold stages in `sources/inspection.json`.

### What didn't work

Names, summaries and run counts alone could not distinguish two graphs whose dependencies differ. No execution failure occurred.

### What I learned

The same public stage inventory can describe different dependency graphs. The coordinator needs to distinguish declared edges from recorded execution.

### What was tricky to build

The implementation boundary spans more than one ticket. Use the two counterexample graphs to evaluate the need for public dependency inspection.

### What warrants a second pair of eyes

Use the two counterexample graphs to evaluate the need for public dependency inspection.

### What should be done in the future

Reconfirm branch ownership and baseline before integrating the first child.

### Code review instructions

Start at `packages/toolkit/src/index.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-ARCH-003 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 01 CTK-ARCH-003 Composable compiler architecture.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Reconfirm branch ownership and baseline before integrating the first child. See [tasks](../tasks.md) for the planned implementation.

## Step 3 — Assign the integration work and revise the authoring contract

I pinned the seven guides on a shared branch, assigned code ownership and reviewed the first API with the user. The review changed how callers inspect a graph.

### Prompt Context

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> does that lead you to revise your approach? and can we maybe make this a clear document in the repo so that it gets applied when designing / refactoring APIs?

> so does "mid" play a special role as an IR in the compiler, or is it just an IR like any other that happens to be really fleshed out?

> alright, revise the docs accordingly, and then lets go

### What I did

Committed the handoff as `207a9bd` and assigned compiler construction, Mid strategy and language/runtime work to independent worktrees. Integration owns CORE, LAB and the parent. Added an API design guide and linked it from the contributor instructions and both READMEs.

### Why

A record describing a stage separated the author from its docs and behavior. A stage handle unifies them. The UI still needs a serializable snapshot.

### What worked

The first Gate submission contacted both hosts. The early failure reproduced an observable compiler bug. See CTK-CORE-001.

### What didn't work

`git switch -c ctk-arch/integration` initially reported `fatal: cannot lock ref 'refs/heads/ctk-arch/integration': unable to create directory for .git/refs/heads/ctk-arch/integration`. `npm run -s gate -- hosts` reported `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known`. `npm run -s gate -- plan test --base 207a9bd` reported `error: unable to create temporary file: Read-only file system`. Repeating with access to the protected Git metadata and host network worked.

### What I learned

The existing Documented base, fragment vocabulary and parameter controls cover most of the design.

### What was tricky to build

The first interface used detached records. We revised that before the browser became a client.

### What warrants a second pair of eyes

Check that a stage listing leaves computation counters unchanged and that callbacks stay in the worker.

### What should be done in the future

Integrate each change at a committed boundary and compare client behavior with the matrix.

### Code review instructions

Read `AGENTS.md` and `packages/toolkit/docs/api-design.md`. Follow the examples from arithmetic through dependency invalidation.

### Technical details

The source baseline is `6e5cf36`. Branches `ctk-arch/{compiler,mid,languages}` start at `207a9bd`.

## Step 4 — Observe a named occurrence on any toolkit IR

I extended the existing instrumentation path so a caller can run the same experiment on an ordinary integer IR, Typed or Mid. The IR owns its legality rules. A driver chooses the workloads, observations, variants, references and decision criteria.

### Prompt Context

> also i noticed that a lot of passes don't see to change anything on the IR that i've seen, I guess that depends on the type of code and the type of optimization. Are there ways for use to run that kind of benchmarks on a codebase, and then be able to specialize the compiler setup to say "well all this module doesn't really benefit from this expensive pass so might as well skip it, it's however very relevant in this other module"?

> ok, it's more about the methodology, right. and having the primitives / tools to make such workflows easy to specify and implement (if they would need implementation at all)

> it should be more generic than mid, though, right? it could apply to any optimization pass. it just happens that I was looking at mid optimization passes

### What I did

Committed the API principles in `ab3f08b`. In `76eab64` I added an optional schedule slot to toolkit events and traces, configurable grouping to the existing timer and documentation for custom schedules. Typed supplies replay slots. Mid supplies structural names and attaches self time to completed observations. JS now reads slots from the trace. In `21f12fa` I added a full comparison of the two O1 folds across the 50 projects in the regular Typed frontend suite.

### Why

Grouping by name loses information whenever the same implementation appears twice. A trace filtered to a single function can also omit module operations. Assigning identity at the call site removes the need to reconstruct a schedule from execution order.

### What worked

Gate ran five JS examples in each of the design and study guides. One literal expression fell from four values to two with folding enabled. The argument case kept three either way. A replay reused two steps with no fresh executions. The local study qualification ran 50 × 4 fresh graphs through the existing Typed checks. See [API example output](../sources/api-examples.txt) and [corpus qualification](../sources/typed-qualify-01.log).

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 207a9bd --suites browser/lab-graphs,test/packages/workbench,typecheck/packages/workbench,typecheck/apps/workbench,test/packages/mid,typecheck/packages/mid` failed in both modes with `Mid observations attribute toolkit self time to individual occurrences, excluding nested cleanup: Expected values to be strictly deep-equal:`. Building the fixture inside instrumentation also captured its verifiers. I moved the fixture construction out of the observation window. The rerun passed all 51 required items in [the focused receipt](../../CTK-LAB-002--universal-compiler-workbench/sources/slots-01.log).

### What I learned

A missing event, a completed unchanged pass and a reused prefix mean three different things. Also, seeing a later change after an omission can mean work moved later. Keep end-to-end measurements separate.

### What was tricky to build

The callback can see nested passes and parent module applications. A schedule's explicit slot wins over an inherited one. A finally block restores the enclosing scope. The observer aggregates by any string key. Including the pass name avoids mixing nested operations. Elapsed time includes nested calls, self time excludes them.

### What warrants a second pair of eyes

Check the distinction between a printed difference and a pass's change decision. The trace compares snapshots. The timer aggregates the pass's own result or revision change. Also review where replay owners are replaced when mutable inputs change.

### What should be done in the future

Test a proposed module policy on held-out projects and targets before using it as a default. No default was changed by this experiment.

### Code review instructions

Read [the methodology](../../../../../../packages/toolkit/docs/optimization-studies.md), then `packages/toolkit/src/instrument.ts`, `packages/toolkit/src/pass.ts` and `packages/toolkit/src/replay.ts`. Compare `apps/typed/test/replay.test.ts` with `packages/mid/test/opt.test.ts`.

### Technical details

The local API guide suite is `task/api-guides` in `gate/79-api-guides.ts`. [The corpus script](../scripts/04-typed-corpus.mjs) uses a fresh graph per variant with retention disabled. The timing setup runs through `tools/bench/uu.sh` on uu. The timer callback is synchronous, as is the existing toolkit instrumentation context.

## Step 5 — Integrate all six consumers and compare both fold occurrences

The worktrees now share one integration branch. I recorded the decisions as a [practical manual](../reference/01-compiler-construction-and-optimization-studies-on-the-integrated-toolkit.md) and used the shared instrument to test all four combinations of two visits to the same Typed pass.

### Prompt Context

Continuing the implementation request in Step 3 and the generic pass-study request in Step 4.

### What I did

Merged the compiler, languages and Mid work through `f8d336f`, `f21df23` and `e9da5d3`. The integration merges were `4b5f538`, `8c189b1` and `1788ca4`. Captured the browser checks in `2232b55`. I used the study in `21f12fa` to collect 200 independent module builds and instrumented observations, then timed four rotations of the variant order in Gate r6449. I also requested Halide assembly targets in both orders and checked a serial and a native sum.

### Why

Comparing a single deletion with one baseline misses interactions. The two independent edits yield four variants, small enough to cover exhaustively.

### What worked

The [typed timing job](../sources/typed-timing.log) passed in 7m29s, including queuing. The command took 32 seconds on uu. The late fold changed one project with the early fold present and 17 without it. Eight projects retained code size under either individual omission and grew under joint omission. Both [target orders](../sources/target-order.txt) compiled Mid once and agreed on 45.

### What didn't work

`npm run -s gate -- wait r6441` reported `the plans differ from fixtures/plans.json in 2 places:`. The new Workbench page legitimately reads five other workspaces. `npm run -w tools/gate plans:update` printed `19 cases, 162 families`. The only 60 added lines were those dependencies and their input patterns in the Workbench test and typecheck families. Committed the fixture as `3cc2f0b`. The first wait client stopped reporting after four minutes. I resumed the existing request in tmux. Gate r6452 then superseded the old snapshot. [Diagnostic](../sources/plans-failure.log).

### What I learned

All four variants had zero observed disagreements. Each had 3,316 agreements and four inconclusive evaluations in `my-analysis`. The late fold's 91.390 ms on unchanged modules came from a single instrumented run. Whole-corpus medians varied with spread of 13.2% to 51.0%. An apparent reduction in elapsed time cannot be used as evidence of a stable speedup.

### What was tricky to build

The Typed module pass also invokes a rule pass per function. A key containing only the slot would merge them. I split events by slot and name, counted only the outer changes, and summed self time including nested rules for cost.

### What warrants a second pair of eyes

Check the grammar of supported plans and verify that conditions for skipping one fold include the rest of the plan. A change to the earlier occurrence affects the later one. Code size is the encoded image length. The experiment measures no target execution time.

### What should be done in the future

Use independent workloads and more stable timing to evaluate a policy before adoption. Keep the default intact while the speed evidence remains inconclusive.

### Code review instructions

Inspect [the summarizer](../scripts/07-review-typed.py), [reported values](../sources/typed-study.txt) and [the raw records](../sources/ctk-arch-typed-fold-v1.jsonl). Verify the observed changed counts by aggregating events with `pass === 'fold'`. Read the [Halide script](../scripts/06-output-order.mjs) with [its receipt](../sources/order-01.log).

### Technical details

`OUT=ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/sources tools/bench/uu.sh ctk-arch-typed-fold-v1` ran with the ticket's Gate timing override. `npm run -s gate -- explain r6449` reported `waiting for uu to quiet: 14 cores of other work running, at most 12 beside a timed run`. The job started with eleven other cores active. Local links were removed before submitting `npm run -s gate -- checkpoint --base 207a9bd` on the revised tree.

## Step 6 — Record the combined checkpoint on uu and bling

The final milestone request completed with all scheduled results accounted for. I added the outcome, scope and known C corpus allowances to the implementation report.

### Prompt Context

> how are things going, what did we refactor / implement?

### What I did

Committed the integrated manual and experimental evidence in `b727014`. During the checkpoint I checked the queue with `npm run -s gate -- explain r6452`. The last jobs were JS on uu and bling. I verified the fixture change through Gate's own suite and checked that no compiler or fixture code changed after `3cc2f0b`.

### Why

The compiler code reaches many clients. The narrow checks isolate problems and validate the examples. The combined event covers effects outside those examples and tests how the changes compose.

### What worked

[r6452](../sources/combined.log) passed after 37m27s on `7d7dea61057d24a4`. Of the 4,933 items, 1,948 ran, 1,635 were shared and 1,350 were already proven. Gate tests passed 285 with five skipped. The native spec and checked spec results agree on the two architectures. All four reached real-world suites passed.

### What didn't work

The previous checkpoint exposed the stale fixture documented in Step 5. The corrected request reported no failing suite. The configured corpus outcomes include one known failure in c-testsuite and 126 in torture. `git diff --cached --check` initially returned `ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/reference/01-compiler-construction-and-optimization-studies-on-the-integrated-toolkit.md:276: new blank line at EOF.` I removed the trailing blank line and reran the check.

### What I learned

The 4,933 items are scheduling units. Some contain many test cases and some inherit previous evidence. The count should not be quoted as a count of newly executed cases.

### What was tricky to build

The previously submitted jobs had long queue times. The planner reused unaffected work across submissions. The timing measurement ran separately from the correctness request.

### What warrants a second pair of eyes

Review the independent `my-analysis` inconclusive cases and check the reported timings against the raw JSON Lines before using the results to select a pipeline.

### What should be done in the future

A pull request would require its own final-tree event. No pull request, main branch merge, publication or automatic optimization policy is part of this milestone.

### Code review instructions

Read [the results](../reference/01-compiler-construction-and-optimization-studies-on-the-integrated-toolkit.md), [the full receipt](../sources/combined.log) and [the seven ticket checks](../sources/doctor.txt). Diff against `207a9bd` to isolate the implementation from the original ticket handoff.

### Technical details

The command was `npm run -s gate -- checkpoint --base 207a9bd` with the ticket-specific links removed. All seven checklists were reviewed against the implemented changes and records.
