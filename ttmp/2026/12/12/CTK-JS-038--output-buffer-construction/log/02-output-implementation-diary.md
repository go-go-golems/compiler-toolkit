---
Title: Output implementation diary
Ticket: CTK-JS-038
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
LastUpdated: 2026-12-12T13:55:17.484046181-05:00
WhatFor: ""
WhenToUse: ""
---

# Output implementation diary

## Step 1 — Select one call with evaluated arguments

React's serializer creates output fragments with multi-argument pushes. The runtime's ArrayPrototypePush receives the entire vector of evaluated values, so this is a point at which a single guard can protect several writes. The compiler reaches this builtin through a function table. I selected the table slot after builtin pruning so that programs without push retain the same reachability.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)
>
> and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on
>
> explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Implement the output experiment for CTK-JS-038 and communicate the compiler boundary to a newcomer.

**Inferred user intent** Investigate whether a project-local semantic IR helps establish effect order with less shared compiler machinery.

### What I did

Read arrays.rtq, elements.rtq, builtins.ts, rtq/lib.ts and prune.ts. Used docmgr to create this agent diary. Probed tk.rules on a three-argument call in a tiny graph with node --conditions=ctk-source --input-type=module.

### Why

A direct replacement of SetElement would repeat the prototype test per argument. Combining different source calls would need to prove no intermediate observation of length. The function-table slot identifies the original builtin and exposes all arguments at once.

### What worked

The probe produced reserve, copy, publish and ret. tk.std.verifySSA accepted the four instructions. The image constructs a packed tagged array map and installs transitions from the more restricted maps.

### What didn't work

No probe failure. The first idea of looking for a normal direct Mid call would not cover the profiled CallFunction edge.

### What I learned

A receiver map identifies the array layout. Current prototype objects can have acquired indexed properties even if the receiver map is unchanged.

### What was tricky to build

Replacing an indirect function table slot before pruning would obscure its JavaScript key. The coordinator will select the slot after pruning and before dead function elimination.

### What warrants a second pair of eyes

Check prototype state and the non-allocating portion between writing the first element and publishing length.

### What should be done in the future

Use the same selectors in the coordinator's native harness and compare the output checksum.

### Code review instructions

Read arrays.rtq:53 and elements.rtq:369–502 to see how each fast-path condition discharges ordinary assignment checks.

### Technical details

The version in the plan uses the existing ArrayPrototypePush signature. A direct fallback to the original helper preserves the normal path.

## Step 2 — Implement the guarded batch and verify its boundary

The new selector changes one type-compatible table entry at a time. Its project-local IR expresses the ordering constraints between reservation, copy and publication. The runtime checks the array and prototype assumptions before changing anything. The coordinator ran the native differential and reported a pass.

### Prompt Context

See Step 1. Explain what this local IR verifies and what remains a runtime obligation.

### What I did

Added apps/js/src/ssr-output.ts, apps/js/runtime/ssr-output.rtq, scripts/01-plan.mjs and scripts/case.js. Updated the ticket design with a diagram, signatures, source locations, fallback proof and limitations.

### Why

The exact packed tagged map exposes writable length and contiguous general-purpose slots. A fast path for numeric-only arrays would need to inspect each value and handle transitions. The standard prototype chain can gain indexed setters. Recheck the live chain and exclude any prototype with element capacity.

### What worked

- A minimal graph probe printed the four requested operations. The runtime check in node --conditions=ctk-source --input-type=module loaded 46 classes via checkedRuntime().
- TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-plan.mjs" printed "selected original push once and retained unrelated table entry" and "rejected signature mismatch and checked fallback arguments".
- node "$T/scripts/case.js" returned the output below. The coordinator's native differential matched it.

```text
1 6 6 start| |name|=|3|true
86 0 x
5 false more
3 v 2
3 hit1 last
```

### What didn't work

No diagnostic from the implementation probes. The simpler proposal of recognizing Mid direct calls was ruled out by source inspection before implementation.

### What I learned

The table initializer carries enough information to specialize the actual builtin even if JavaScript retrieves it through a different property. The IR alone cannot witness the helper's control flow. The probe checks the helper's terminal fallback in the checked runtime syntax tree.

### What was tricky to build

A growing array may move during allocation. The helper uses GrowFastElements then loads a.elements, keeping the array live through ordinary runtime lowering. No raw pointer to the old store survives the growth call. The published length uses the same tagged number representation as the normal implementation.

### What warrants a second pair of eyes

Review assumptions about indexed elements on prototypes and whether MakeNonExtensible, SetPrototypeOfObject and length changes always transition away from the guarded map. The solution does not combine separate source calls.

### What should be done in the future

Compare direct table retargeting with local IR only if a new transformation needs an explicit proof across operations. The common experiment counts remain with the coordinator.

### Code review instructions

Start at selectOutput and follow fnNames through shell.elems. Compare the terminal branch of SSROutputPush with arrays.rtq:53. The graph probe uses the same pass as the compiler. The source fixture includes an inherited setter that increments length before the next value is written.

### Technical details

The output helper is selected after pruning, while the original remains reachable via a direct call. The two signatures include closure, receiver, new target, argument count and vector address. No shared Mid or toolkit operation changed. The coordinator owns the integration commit and benchmark.

## Step 3 — Prepare the intern's report

I wrote a standalone account of the observation boundary, setter counterexample, plan, compiler pass order and runtime layout. The article distinguishes proof of the local plan from the separate responsibility of the helper implementation.

### Prompt Context
See Step 1. The durable report should explain the IR to a new compiler engineer.

### Evidence and commits
The draft is in ignored scripts/work/report.txt, ready for the coordinator to insert the shared numbers before the section on cost. The design references the production sources and probe through docmgr.

### Noteworthy decisions or failures
The verified graph selects a helper. It currently performs no cross-site discovery. A simple direct table rewrite would generate the same behavior.

### Remaining requirements and next action
The coordinator owns commits, measurements and publication receipts. No further experiment requested of this agent.
