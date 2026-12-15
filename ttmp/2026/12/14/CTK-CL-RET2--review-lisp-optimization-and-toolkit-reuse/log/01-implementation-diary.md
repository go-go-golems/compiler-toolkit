---
Title: Implementation diary
Ticket: CTK-CL-RET2
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Evaluating compiler reuse after specialization"
LastUpdated: 2026-12-14T23:20:29.634148131-05:00
WhatFor: "Evaluating compiler reuse after specialization"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-RET2.

## Step 1 — Advance a review based on two concrete consumers

The earlier review was scheduled after native language support. A closed compiler test already reimplements the native host protocol. The live compiler has verified Core, a persistent fallback and a new reason to need exact signed i64 transport.

### Prompt Context

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Interpretation.** Use a real compiler experiment to identify a shared infrastructure change and measure the value of a second path through the toolkit.

### What I did

Reviewed packages/run/src/native/instance.ts, apps/common-lisp/test/source.test.ts, apps/js/src/tier.ts, apps/elixir/src/native.ts and the Mid program and plan helpers. Revised the umbrella order and designed one bounded experiment.

### Why

A general live native compiler requires calling conventions and safepoints. A pure arithmetic kernel can already test alternate lowering and pass composition without pretending to solve heap or stack interoperability.

### What worked

The standard plan, derived plans and observer hooks exist in packages/mid/src/opt/pipeline.ts. The host already transports hexadecimal words.

### What didn't work

Probing packages/run/src/native/index.ts returned `No such file or directory`. Use the public `@go-go-golems/ctk-run/instance` subpath.

### What I learned

The wrapper converts all non-f64 output through 32-bit number. The Lisp tests compensate with their own batching code.

### What was tricky to build

Program redefinition and primitive redefinition are independent. A retained old function still has valid code but its assumptions about primitive functions can be invalidated.

### What warrants a second pair of eyes

Verify the proof for negative arguments and intermediate products, and the cleanup of native instances held by obsolete pools.

### What should be done in the future

Implement the shared scalar extension, compile a guarded arithmetic domain and compare baseline versus derived Mid plans.

### Code review instructions

Read the revised design first, then the existing node test in packages/run/test/tail.test.ts.

### Technical details

The later general native compiler milestone remains in the roadmap. A follow-up review will cover cross-frame roots and arbitrary calls.
