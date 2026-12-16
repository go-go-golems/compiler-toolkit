---
Title: Native design investigation
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md
      Note: Reviewed guide
ExternalSources: []
Summary: Initial design review for CTK-CL-016
LastUpdated: 2026-12-15T10:07:28.243274803-05:00
WhatFor: Record evidence and revisions for the first guide.
WhenToUse: Consult when refreshing claims and planning the next investigation.
---

# Native design investigation

## Step 1 — Determine what must cross the native boundary

The numeric backend already runs scalar machine code. The draft makes the additional state for effectful code explicit by following one function through a callback and a nonlocal transfer.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assistant interpretation** Prepare the initial native design for this reservation. The implementation pass must refresh the contracts after RET4.

**Inferred user intent** Prove that ordinary Lisp workloads can be compiled natively while retaining the toolkit's ability to compare IRs and lowering strategies.

### What I did

- Created this file with `docmgr doc add --ticket CTK-CL-016 --doc-type log --title 'Native design investigation'`.
- Reviewed the roadmap, RET2 ablation, CL-012 phases and the Core, bytecode, Machine, Mid, Scheme and Run implementations around `ca43b40`.
- Cross-checked the example against the HyperSpec pages linked beside its expected values. Wrote an initial design covering resumable blocks, service requests, liveness, guard failures and eventual removal of the old calling convention.

### Why

Simply increasing the number of scalar arguments leaves the host unaware of roots and protected exits. A resumable frame can reuse the machine's dynamic extent and condition handling.

### What worked

`docmgr status --summary-only` saw 202 tickets at entry. `rg 'tag: ' apps/common-lisp/src/world/core.ts | wc -l` counted 21 union rows, some with multiple tags. This is a reminder to enumerate variants individually. The RET2 held-out pair and triple diverged by eight Wasm bytes despite tying on the selection set.

### What didn't work

The search `rg -n 'timing|benchmark' tools/gate/src/*timing*` reported `zsh:1: no matches found: tools/gate/src/*timing*`. I read `tools/bench/uu.sh` and the documented timing event instead. No benchmark result is claimed here.

### What I learned

A live stable handle can be a root without being a payload address. Scheme's precise save and reload pass covers a related but different problem. Passing byte buffers to compiled code also requires checking the sizes on both sides of the Run transport.

### What was tricky to build

A guard failure after storing N must continue with N already incremented. A restart may reach the suspended call in a protected region. The proposed intermediate form must describe these edges before optimization.

### What warrants a second pair of eyes

Before revising the first draft I found two comprehension gaps. The introduction names ADVANCE even though the lambda is anonymous, and the service protocol needs a concrete resume map distinguishing a tagged number from an untagged count. On technical review `host.c` has a fixed module table and no release command. Naming an instance ID alone would not allow pool reclamation. The proposed transport must include disposal and bounded ID reuse.

### What should be done in the future

Refresh control and object representation after RET4. During implementation compare service counts, cold compile costs and warm execution using the app and the quiet timing service. The coordinator owns implementation, reMarkable delivery, ticket tracking and the post-implementation vault article. No application code, test runs or ticket state changes are part of this design pass.

### Code review instructions

Read the proposed counter, trace the inner lambda and check the map against `machine.ts`. Review the runner's fixed slot protocol before estimating transport cost.

### Technical details

The author review compares each proposed contract with repository files. No independent reader evaluation or execution is implied.

I corrected the example, added the NOTIFY map and described required host disposal. The guide explicitly marks current and proposed APIs. `docmgr doc relate --doc` linked six implementation files to the guide and this log to the guide. `docmgr doctor --ticket CTK-CL-016` returned `All checks passed`.
