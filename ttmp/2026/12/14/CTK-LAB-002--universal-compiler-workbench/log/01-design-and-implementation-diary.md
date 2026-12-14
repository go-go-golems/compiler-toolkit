---
Title: Design and implementation diary
Ticket: CTK-LAB-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design decisions and implementation handoff for CTK-LAB-002."
LastUpdated: 2026-12-14T11:12:00.107279633-05:00
WhatFor: "Track work and decisions for CTK-LAB-002."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-LAB-002

Expose dependencies, pass occurrences, evidence and target comparisons through the existing Workbench protocol. The edit revision, worker run and pass occurrence have different lifetimes. A late response can be valid for an old compilation.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/workbench/src/adapter.ts` and `packages/workbench/src/worker.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Start with COMPILER and the existing Typed and JS integrations. Finish language integration with LANG.

### What worked

The current implementation gave a concrete comparison for the design. The edit revision, worker run and pass occurrence have different lifetimes. A late response can be valid for an old compilation.

### What didn't work

No command failure during this design investigation. The migration has not been run.

### What I learned

The edit revision, worker run and pass occurrence have different lifetimes. A late response can be valid for an old compilation.

### What was tricky to build

The implementation boundary spans more than one ticket. Reconcile run checks with revision checks and comparison selection.

### What warrants a second pair of eyes

Reconcile run checks with revision checks and comparison selection.

### What should be done in the future

Begin with Typed and JS, then add language and research endpoints as their declarations become available.

### Code review instructions

Start at `packages/workbench/src/adapter.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-LAB-002 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 07 CTK-LAB-002 Universal compiler workbench.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Begin with Typed and JS, then add language and research endpoints as their declarations become available. See [tasks](../tasks.md) for the planned implementation.

## Step 3 — Send passive stage evidence to the existing Lab and edit Mid passes

I followed the new public stage handles into the compiler workers, then used a real JavaScript function to test changing an individual Mid occurrence while its training profile stayed available.

### Prompt Context

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The user requested dynamic docs on composable components and asked to keep inspection separate from computation.

### What I did

Added graphSnapshot next to the worker protocol and a Graph view with input lists, output labels, cumulative counts and expandable help. Typed and JS publish the graph before and after a target is requested. A thrown compile clears the old output. The existing pin and comparison paths already separate different run IDs.

### Why

Keeping the graph and all doc callbacks in the worker makes it possible to inspect a declaration without evaluating a node. A separate recipe for each page would duplicate compiler declarations.

### What worked

Gate `r6336` passed 50 items on `5e9f6547775ebe32`. Typed image demand moved the count from zero to one. Disabling `mid/function/initial-gvn` removed that occurrence from the actual JS trace and preserved the training profile.

### What didn't work

The original pass list had no way to express an enabled conditional pass with no executions. Added `skipped` so the view can distinguish it from a deliberate disable. No Gate failure in this step.

### What I learned

The JS source policy and the Mid inliner each have a threshold. They need distinct option names in a saved project.

### What was tricky to build

The tracer records per-function boundaries. An observer is called after a Mid pass. Associate only trace records appended for that invocation with its structural slot. Missing evidence must remain absent.

### What warrants a second pair of eyes

Review the status of conditional cleanup passes and the meaning of graph counts after reusing an editor session.

### What should be done in the future

Add the five language examples through the same protocol, then qualify the standalone pages and saved projects.

### Code review instructions

Read `packages/workbench/src/graph.ts`, `page/lab.ts`, `apps/workbench/src/js/pipeline.ts` and the Typed and JS worker tests.

### Technical details

`npm run -s gate -- test --base 207a9bd --suites test/apps/workbench,typecheck/apps/workbench,test/packages/workbench,typecheck/packages/workbench,test/packages/toolkit --detach`. The verdict is in `sources/r6336.txt`.

## Step 4 — Run five language projects and repair long comparisons

The new standalone language page uses the existing project store, worker protocol, graph, lab controls and fresh runner. All routes are ordinary compiler calls. The user can change source or route, pin evidence and run a selected output offline.

### Prompt Context

Continuing the implementation request in Step 3.

### What I did

Built the three stage views in `b05e815` and `9377e30` with common occurrence support from `76eab64`. Created the five projects and a page adapter. Kept the source of each route in the corresponding compiler. Added worker round trips, a failed compile, stale output and file requests, project storage and standalone bundle checks.

### Why

The compiler can return a value, a plan, source evidence or a program. A browser needs a printed representation of the chosen result plus an explicit way to execute it. A forced translation to one backend would hide the Ex, plan and search routes.

### What worked

Gate r6336 passed its 50 required items. The browser check in [browser-02.log](../sources/browser-02.log) passed alongside 31 shared Workbench tests per mode. The final focused [four-item check](../sources/final-lab-02.log) included 15 worker and project tests per mode and the Workbench typecheck. [Chromium](../sources/chromium.txt) confirmed ten route results plus Typed and JS graphs.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 207a9bd --suites browser/lab-graphs,definitions/quickjs` failed with `RangeError: Array buffer allocation failed` at `Int32Array.slice`. Comparing large Scheme snapshots retained every edit frontier. I replaced the storage algorithm and gave Scheme Core a compact printed form. After a cleanup, `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 207a9bd --suites task/api-guides,browser/lab-graphs,task/languages,typecheck/apps/workbench` reported `src/languages/compiler.ts(120,12): error TS2551: Property 'modules' does not exist`. Chromium and the worker both reported `TypeError: Cannot read properties of undefined (reading 'set')`. Returning the map to the Ex snapshot producer fixed the three failures.

### What I learned

Ex supplies both decision and IR snapshots. Registering its module for lineage must avoid printing a duplicate IR. A shared graph snapshot need not know that rule.

### What was tricky to build

A shortest line edit can be found by splitting at the point where forward and backward searches meet. Storing only the two frontiers limits temporary memory. The test computes a longest common subsequence independently for every pair of binary sequences up to length four. These 961 pairs include empty, repeated, reversed and interleaved lines.

### What warrants a second pair of eyes

Check the split when every line differs. Look at the cross-compilation comparison. Two different modules must never be matched by numeric value IDs alone.

### What should be done in the future

Measure selective capture for large runtime libraries before expanding their default browser trace. A fully printed function can cost much more than the compiler graph.

### Code review instructions

Start with `apps/workbench/build/language-projects.ts` and `apps/workbench/src/languages/compiler.ts`. Compare `apps/workbench/test/languages.test.ts` with the [Chromium driver](../scripts/01-graph-browser.ts). Review `packages/workbench/src/diff.ts` and `packages/workbench/test/diff.test.ts` as one change.

### Technical details

The page is built by `npm run build -w apps/workbench -- --languages`. The packed file was 439,724 bytes in the final run. Its nominal worker source was 490,528 bytes and its compressed payload 223,528 bytes. Each Run reconstructs the chosen route in a fresh worker.

## Step 5 — Exercise a late reply, keyboard controls and both layouts

I tested the actual standalone page in Chromium, including the transition between projects with a previous reply still pending. I also recorded the amount of evidence transported and rendered.

### Prompt Context

Continuing Step 4.

### What I did

Added a barrier around a real compile reply, switched projects, released the old response and checked the new project's state. Then I supplied invalid quoted JSON, restored it and checked output reuse. Captured the [Halide plan](../sources/graph-wide.png) and [Elixir graph](../sources/graph-narrow.png) after an Enter keystroke.

### Why

Unit checks of a worker alone cannot tell us whether a page has replaced its project while waiting for that worker. A deterministic barrier covers the race without relying on sleep durations.

### What worked

The second [browser run](../sources/layout-02.log) passed. All ten route results and their execution counters survived Run. The stale reply returned null, the diagnostic appeared, the project recovered and a repeated output used the stored result. Keyboard toggles worked on both sides of the layout boundary.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 207a9bd --suites browser/lab-graphs` initially reported `actual: [ true, true, true, true, false ]` from lifecycle. Elixir had saved the Mid route during the previous experiment. I requested the Ex route explicitly during recovery so the expected engine follows from the test inputs.

### What I learned

[The counts](../sources/interaction.txt) show graph JSON between 878 and 1,976 bytes. The checked Scheme trace took 3,402,420 bytes. The graph had 12 nodes. Use a separate measure for the IR payload.

### What was tricky to build

The keyboard action sends real keydown and keyup events and relies on native summary disclosure. The narrow viewport is one CSS pixel below the existing dock threshold. The wide one follows the existing lab test.

### What warrants a second pair of eyes

Inspect focus and help visibility on the screenshots. Check that the direct filter and Mid stages read unrun when only the plan is requested.

### What should be done in the future

Profile wall-clock rendering separately on a controlled host before claiming a latency improvement. The JSON byte counts are proxies for transport, not a measurement of the browser's structured clone implementation.

### Code review instructions

Read [the final browser transcript](../sources/interaction.txt) next to the two captures. The duplicate test log is retained as [the initial layout attempt](../sources/layout-01.log).

### Technical details

The script uses the existing Chromium DevTools client. The project switch is local and the malformed input lives only in the temporary page's in-memory project. No compiler source changed after `9377e30`.
