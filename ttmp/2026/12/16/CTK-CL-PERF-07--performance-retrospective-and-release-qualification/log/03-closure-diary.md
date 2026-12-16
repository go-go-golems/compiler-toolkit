---
Title: Closure diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Isolated allocation, closure lifetime and debugger experiment for the performance retrospective.
LastUpdated: 2026-12-16T11:55:19.100640662-05:00
WhatFor: Reproduce the hypothesis, decisions, negative control and measurements.
WhenToUse: Before adopting or generalizing dead lexical function elimination.
---

# Closure diary

## Step 1: Turn a closure count into a testable claim

I traced a method definition from expansion through the resolver, capture analysis and packet lowering into the VM and native backend. The original visitor has two methods on each dynamic node. The compiler emits two local closures in each method, of which the around method uses exactly one.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Carry out a separate PERF-07 attribution experiment on unused local functions. Keep it confined to this ticket. The coordinator owns publication.

**Inferred user intent** — Identify avoidable work and assess its applicability to the toolkit before adopting a new abstraction or default.

### What I did

- Created `/tmp/ctk-perf07-closures` on `ctk/cl-perf-07-closures` from the packed-heap revision `c4d4e2a`. Ran `npm install --offline --ignore-scripts --no-audit --no-fund`.
- Read the retrospective, the PERF-05 program protocol, the CL-016 fixture and current Lisp compiler and runtime. Used `docmgr doc add` to create an experiment design and a separate diary, renumbered so the coordinator can work independently.
- Specified the supported instruction shape, exclusions, proof, controls and adoption constraints before coding.

### Why

A text test on the method body is too early for macro-generated references. The packet representation has resolved identities and capture facts.

### What worked

The existing graph, verified bytecode, file instantiation callback and native link expose all required boundaries.

### What didn't work

No setup failure. The initial idea of deleting a dead Core initializer alone is insufficient. Core verification checks that all bindings and lambdas are reachable and its tables remain dense.

### What I learned

A dead closure allocation and dead code are separate questions. The allocation can disappear while a lambda body remains compiled. Debugger locals make the allocation visible even if no Lisp code reads the binding.

### What was tricky to build

A bytecode rewrite needs a consistent remapping of optional argument, branch, control and tagbody targets. Removing one position requires shortening the matching bind operation as well.

### What warrants a second pair of eyes

Check the proof against macro-expanded lexical reads, captured aliases and debug hooks. Compare the native workload's actual service count with the VM's observed allocation count.

### What should be done in the future

Probe the graph interception and then run both variants under Gate on both native hosts.

### Code review instructions

Start with the [experiment design](../reference/30-eliminating-unused-flet-allocations.md). It links the emitter, resolver, verifier and frame protocol.

### Technical details

The expected dynamic saving is `256 × 7 × 3 = 5,376` allocations. That is a hypothesis pending measurement.

## Step 2: Exercise both execution modes and measure a live debugger stop

I committed the scope and proof before coding at `c2386d3`. A minimal instance-level probe replaced the bytecode node with a verified copy, loaded the file and called its definition. I then wrote the pass and the controlled visitor experiment.

### Prompt Context

**User prompt** — Same performance, implementation and diary request as Step 1.

**Assistant interpretation** — Attribute allocations in actual VM and native execution and observe other clients of the rewritten program.

**Inferred user intent** — Establish a credible local optimization and identify limitations before assigning the work to shared infrastructure.

### What I did

- Ran `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/30-closures.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c4d4e2a --suites cl/closures` with the probe's optional `control` argument to check that a wrong answer fails Gate.
- Observed the verified sequence `block scope closure bind literal leave leave done`. Confirmed that file installation used the supplied graph and returned 42.
- Added a ticket-local copy-on-write bytecode rewrite with a complete binding-use scan, checks for incoming control edges, PC remapping and post-transformation verification. Decoded every file before applying the trial.
- Ran `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c4d4e2a --suites cl/closures` with visitor, ordinary lexical controls, macro references, escaping continuations and redefinition. Used the real packed heap's allocator, collector, verifier and stable handles. Samples had no registered roots.

### Why

This placement preserves the current macro and capture semantics. The heap and native service requests are independent evidence of what ran. A debugger stop exposes another observable surface beyond the Lisp result.

### What worked

[The first AArch64 result](../sources/31-study-arm64.txt) showed exactly 5,376 fewer closures and 21,504 fewer words allocated through closure construction. The held method continuation still called its original target across method redefinition. The current continuation observed the new method.

### What didn't work

- [Negative request r10830](../sources/30-negative.txt) returned `AssertionError [ERR_ASSERTION]: intentional answer fault` and `42n !== 41n` on [uu](../sources/30-negative-x64.txt) and [bling](../sources/30-negative-arm64.txt). Removing the deliberate assertion left the real probe active.
- A dead lexical function was visible to the debugger before transformation and absent afterwards. The observable difference argues against making the pass a default.
- The initial two-session study on bling showed one additional object and three more retained words in the candidate session before the recorded visitor even started. Run each mode in a separate fresh process next, to separate a possible process-order effect from a live-set difference.

### What I learned

The optimization removes closure creations and shortens their simultaneous bind operation. The primary method's bind disappears entirely while a used local still needs the other method's bind. The retained code table does not shrink with the closure count.

### What was tricky to build

Calling `graph.set` alone cannot repair instruction numbering. The bytecode must stay stack balanced and identify the same control targets, including branches outside the rewritten region. Native flow, service and root metadata must be computed after replacing the graph input.

### What warrants a second pair of eyes

Inspect the sole modified file instance, the union of use and capture information and the absence of heap roots for the census. Review the live debugger observation before interpreting the program results as equivalence.

### What should be done in the future

Repeat the study in separate processes and retain each architecture's receipt. Keep elapsed time outside this attribution trial.

### Code review instructions

Read the [pass](../scripts/30-elide.mjs), [controls](../scripts/31-controls.lisp), [study](../scripts/31-study.mjs) and [Gate configuration](../gate/30-closures.ts).

### Technical details

The first request used the scheduler's current server and the pinned packed-heap tree. The initial trace is intentionally available even if the independent process trial changes the interpretation. Text receipts have trailing whitespace removed.
