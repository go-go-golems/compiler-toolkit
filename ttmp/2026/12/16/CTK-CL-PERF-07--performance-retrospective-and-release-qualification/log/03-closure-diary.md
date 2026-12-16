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
Summary: ""
LastUpdated: 2026-12-16T11:55:19.100640662-05:00
WhatFor: ""
WhenToUse: ""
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
