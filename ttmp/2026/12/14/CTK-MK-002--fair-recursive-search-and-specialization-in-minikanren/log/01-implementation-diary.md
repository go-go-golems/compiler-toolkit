---
Title: Implementation diary
Ticket: CTK-MK-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile finite subprograms for recursive relations and preserve specialization with fair search."
LastUpdated: 2026-12-14T00:38:39.285829972-05:00
WhatFor: "Implement and review recursive calls, suspension and indexed execution."
WhenToUse: "Before editing the miniKanren compiler or interpreting bounded results."
---

# Implementation diary

## Step 1 — Locate the recursion boundary

I traced the finite compiler from the public constructors to the worklist solver and substitution chain. I measured the current handling of an unrolled two-edge walk and its recursive equivalent. This establishes a baseline for both search semantics and table selection.

### Prompt Context

**User prompt (verbatim)**

> ok, create 2 docmgr tickets, and for each: Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement in parallel, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Own the miniKanren research implementation and its first-principles guide. The coordinator handles cloud delivery and the parallel Halide workstream.

**Inferred user intent** Exercise the toolkit on real recursive relational programs while checking the useful optimizations from CTK-MK-001.

### What I did

Read the compiler and its tests at `2543d3b`, the toolkit graph and dataflow interfaces and the previous Racket workflow. Created a docmgr design document and this log. Added [a baseline script](../scripts/01-baseline.mjs) that asks for the same destinations via two formulations.

### Why

A variable-depth traversal of a cyclic network needs a finite recursive program. Unrolling another copy of every rule would hide the scheduling problem. A left-recursive branch can otherwise prevent productive siblings from running.

### What worked

The Node v24.18.0 probe found singleton strongly connected components including a self-edge. The two-edge query yielded two D tuples. The optimizer reduced table candidates from 15 to 4 with three probes. [Baseline output](../sources/baseline.txt) records both plans. `docmgr doctor --ticket CTK-MK-002` passed.

### What didn't work

`node --conditions=ctk-source "$ticket/scripts/01-baseline.mjs"` captured `recursive relation: walk` from plan construction. This is the expected limitation of the current compiler and the reason for introducing runtime call instructions.

### What I learned

Every finite call previously substituted its actual arguments while lowering. Recursive formal parameters need an activation-specific mapping. In the abstract analysis a recursive argument needs facts from every call site.

### What was tricky to build

The ordinary continuation and callee entry require different transfer functions. I designed a synthetic analysis vertex for the argument translation. The caller can keep its existing facts while the callee sees only information justified for each formal.

### What warrants a second pair of eyes

Read the fairness argument in section 5 of the guide. In particular, a divergent second conjunct must yield even if its first conjunct can produce additional answers.

### What should be done in the future

Implement and verify the proposed scheduler and groundness transfer following delivery of both guides.

### Code review instructions

Review [the guide](../design-doc/01-compiling-recursive-relations-and-scheduling-fair-search.md). From the repository root set `ticket` to this ticket directory and run the probe command above. The final line will change when recursive calls work.

### Technical details

The guide's solver bound follows from the number of edges and static slots. The execution bound is separately caller-supplied. They protect different pieces of the implementation.
## Step 2 — Compile and suspend calls

The coordinator reported `OK: uploaded CTK-MK-002 Recursive Relations and Fair Search.pdf -> /ai/2026/12/14/CTK-MK-002` for guide revision `8144000`. I then implemented cyclic call lowering and execution while retaining finite inlining. The first probe of the unbounded walk produced a finite prefix with both derivations of D.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Implement the guided compiler change on this branch with the other study in a separate worktree.

**Inferred user intent** Demonstrate real recursion with deterministic, observable fairness.

### What I did

Used `tk.std.scc` on a graph of reachable rules and emitted one procedure per member of a cyclic component. Introduced frames for actual parameters and fresh locals, explicit return addresses and a worklist split into current and suspended states. Added an optional answer limit, dispatch budget, counters and table cursors.

### Why

A call in a cyclic component must yield even before the first branch of the body. A pair of arrays can represent a queue of delayed applications while keeping the finite stack and the existing order of alternatives. A cursor for a scan lets a short prefix stop without constructing every matching substitution.

### What worked

`node --conditions=ctk-source "$ticket/scripts/01-baseline.mjs"` produced [B, C, D, D, A](../sources/first-prefix.txt) and retained the previous two-hop counts. The length comes from the number of input edges in the baseline script. Inspection of the toolkit found a graph SCC implementation and a worklist solver, but no relational execution state.

### What didn't work

No new failures observed. A successful prefix is preliminary evidence only. This intermediate commit has no argument translation in the optimizer and remains unqualified pending the integrated Gate run.

### What I learned

Tail calls can discard their current activation when only return remains. Substitutions still retain the bindings required to reify answers. Maximum pending states measures scheduling pressure only.

### What was tricky to build

The callee sees both the caller's already-resolved terms and the callee's static local slots. Resolving a formal must return its actual without looking up its numeric IDs a second time in the callee. A shared mutable frame would cross-contaminate siblings.

### What warrants a second pair of eyes

Review recursive tail calls, non-tail continuations, and table enumeration after a previous successful row has yielded. The scan resumes with the original substitution.

### What should be done in the future

Add interprocedural groundness, Racket differential checks, a network workload and full workspace validation.

### Code review instructions

Start with `recursiveRules` in `apps/minikanren/src/compile.ts` and the `call`, `return` and `scan` cases in `src/execute.ts`. Review `test/search.test.ts` for divergence and cursor boundaries.

### Technical details

`peakPending` counts state records in both arrays before each dispatch. A table dispatch scans to its next match or the end of its finite bucket. As a consequence the checked and indexed plans can have different dispatch counts for the same answer sequence.
