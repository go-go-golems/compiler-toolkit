---
Title: Props IR implementation diary
Ticket: CTK-JS-036
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:55:11.971052088-05:00
WhatFor: ""
WhenToUse: ""
---

# Props IR implementation diary

## Step 1 — Find a construction proof that survives an escape

I traced a small object literal through the existing JavaScript front end. The virtualizer already removes many objects when identity cannot be observed. A fresh object that escapes at return can still contain redundant definitions before the return. That prefix is the opportunity for this experiment.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)
>
> and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on
>
> explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Implement 036 in the shared project, document what a small props IR adds, and give the coordinator reproducible evidence and a report.

**Inferred user intent** Determine where application-local semantics and verification help and where shared IR machinery is excessive.

### What I did

Read the existing ticket design and inspected apps/js/src/virtual.ts, maps.ts, whole.ts, tjs.ts and runtime/ics.rtq. Ran a small `node --conditions=ctk-source --input-type=module` probe over `speculateWhole(translate(compileSource(code).program).module)` with three functions returning or reading fresh objects. Verified a local graph with fresh, define and read operations using tk.std.verifySSA.

### Why

The existing virtualizer requires nonescape and handles bailout reconstruction. The props passed into React can escape, but a literal prefix can still admit a local proof before publication.

### What worked

`function f(t) { return {key:t}; }` yielded one definition of undefined followed by one definition from the tagged parameter. The local graph produced `%2 = define %1, %value, "id"`, followed by a read. The hot shape `{key:p.id,item:p}` inserted a separate named load between the placeholders and real values.

### What didn't work

No probe failed. The first design example assigning a new key via ordinary assignment cannot establish an own data property without guarding against inherited setters. I limited the proof to explicit definitions on a fresh receiver.

### What I learned

An overwrite can move earlier only if the projected operand is available there. Keeping the first definition's position also preserves key order. A field read with a getter on an input object is a boundary for this version.

### What was tricky to build

Reusing a JavaScript object across a call or bailout would require validating an alias relation. The region ends before unknown effects, so ordinary lowering still sees a materialized receiver wherever required.

### What warrants a second pair of eyes

Check tagged representations, property creation order, read visibility and the distinction between a placeholder definition and an assignment.

### What should be done in the future

Build a narrow graph transformation with a read and an escaping result, then compare activation on the pinned program.

### Code review instructions

Begin with whole.ts literal and virtual.ts virtualize. Compare DefineICMiss and StoreICMiss in runtime/ics.rtq.

### Technical details

The baseline commit was c11e22a at the start of the coordinated ticket work. The coordinator owns commits, native runs and publication.

## Step 2 — Project the latest private definition

I implemented `selectProps(tjs)` and a focused test program. The pass keeps one real allocation and edits only the unobserved prefix of literal definitions. The local graph models successive states, each attached to a source store. A small input exposed both an opportunity to remove placeholders and one property read.

### Prompt Context

See Step 1. The coordinator owns integration, native measurements and publication. My scope covers the project-local transformation, graph probe, JS case and technical explanation.

### What I did

Added apps/js/src/ssr-props.ts with fresh, define and read. Used a local map from names to the last surviving store and projected the selected arguments back into TJS. Added scripts/case.js and scripts/01-probe.mjs under CTK-JS-036. Updated design-doc 01 with the executable boundary.

### Why

Object identity escapes through the return. Removing the allocation would lose it, but the initial undefined definitions may be overwritten by values already available during construction. Keeping the position of the first definition preserves key order.

### What worked

`TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-probe.mjs"` printed `{ changed: 5, before: 5, after: 3 }`. The changed count covers the complete fixture. The before and after numbers describe stores in build. The local probe also confirmed preservation of one receiver, elimination of one read, unchanged assignment TJS, reads retained after mutation and redefinition, and a zero second application. `node "$T/scripts/case.js"` printed the four-line oracle in design-doc 01. T is the 036 ticket directory.

### What didn't work

In the first fixture `return [p.id,p]` allocated the array before the read. That effect correctly ended the region. Binding `const id = p.id` before the array gave an eligible read. The coordinator reported `npm run check -w apps/js` failed at `src/ssr-props.ts(37,7) TS2322 Type 'define' is not assignable to type 'fresh'`. The inferred result type of b.fresh() admitted too few operations. Annotated state as ValueOf<typeof Props>. The same check then showed no compiler diagnostics.

### What I learned

A variable denoting multiple states of one local object should use its IR's value type. Imported TJS operations remain dynamically registered, so the extraction boundary uses AnyValue. The typed local domain avoids carrying those casts into its builder.

### What was tricky to build

The final operand cannot be moved back across its own computation. The test for availability checks source order in the same block. Other-block definitions available at a valid later use already dominate the current block. The local prefix never crosses an unknown operation.

### What warrants a second pair of eyes

Inspect whether reordering definition values changes the expected map representation, especially for numeric values. Original caches and runtime handlers still construct the object, and no fixed field offsets are invented here. A conservative miss is acceptable.

### What should be done in the future

Use the common workload results to decide whether the graph warrants any continued complexity. Do not generalize across accessors or call boundaries without a new proof.

### Code review instructions

Read simplifyPrefix, then scripts/01-probe.mjs. Compare TJS before and after for build, exposed and assign.

### Technical details

The pass returns the number of stores and reads erased. It does not count dynamic invocations or entire receivers. The source fixture is unprofiled in the small graph probe. The coordinator's native benchmark uses the common profile.

## Step 3 — Explain and hand off the result

I prepared an intern-facing technical report covering state values, a source-to-graph example, key ordering, escape boundaries and counterexamples. Its closing section distinguishes the typed local language from the dynamic TJS extraction boundary. The coordinator will add benchmark evidence and publish the assembled report.

### Prompt Context

See Step 1. The intent is a reproducible comparison with the other project-local IR experiments.

### Evidence and commits

The design is related to the selector, existing virtualizer and probe with docmgr. The untracked report draft is in scripts/work/report.txt. `docmgr doctor --ticket CTK-JS-036 --stale-after 30` passed. The coordinator owns the shared commit sequence and final receipts.

### Noteworthy decisions or failures

A direct TJS scan could express this narrow proof. The local graph exposes an ordered construction history, but its value for future optimization depends on additional consumers or an independent domain verifier. No publication command ran in this agent.

### Remaining requirements and next action

The coordinator will integrate the shared experiment API, run the native comparison and publish the report. No broad test or timing job was submitted here.
