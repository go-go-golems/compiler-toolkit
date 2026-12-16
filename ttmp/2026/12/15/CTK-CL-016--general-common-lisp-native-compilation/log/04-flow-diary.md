---
Title: Flow diary
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Control regions, active slots, liveness and resume verification for CTK-CL-016
LastUpdated: 2026-12-15T21:09:39.517548277-05:00
WhatFor: "Review static execution facts before lowering Lisp to Mid."
WhenToUse: "Use alongside the control representation section of the design guide."
---

# Flow diary

## Step 1 — Establish the analysis boundary

I started with the schedule and the actual activation driver in worktree `/tmp/ctk-cl-016-flow` at `a267fee`. The VM already computes the packet depth and identity of the control stack on every reachable instruction during verification. A separate invocation for the native stage can collect that information on demand.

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

**Assistant interpretation** Implement the flow analysis and map verifier for the first milestone of [CTK-CL-016](../design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md). The coordinator owns the stage graph, layout, driver, publication and integrated qualification.

**Inferred user intent** Keep Common Lisp execution correct through a service or control transfer. Reuse the toolkit for generic graph analysis and retain language decisions in the application.

### What I did

- Read `bytecode.ts`, `machine.ts`, `native-abi.ts`, the graph and dataflow manual sections, the Gate working loop and test playbook. The design was refreshed at `95ae771`.
- Ran `npm install --offline --ignore-scripts` and `docmgr status --summary-only`. The installation added 40 packages without a tracked change. `docmgr doc add --ticket CTK-CL-016 --doc-type log --title 'Flow diary' --summary 'Control regions, active slots, liveness and resume verification for CTK-CL-016'` created log 03. Renamed it to 04 for independent integration.
- Added [a solver probe](../scripts/20-flow-probe.mjs) and [its Gate declaration](../gate/61-flow-probe.ts). Linked `58-native.ts` for later application tests and `61-flow-probe.ts` for the experiment with `npm run -s gate -- link`.

### Why

A single normal entry would be the simplest graph. But a verified continuation can be entered by a control record even when no ordinary successor points to it. I compared the solver's two coverage policies on a five-node graph with a branch, a backedge, a terminating use and a separate resume entry that leads to that use.

### What worked

`CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/flow-probe` in tmux passed one local x64 item on tree `3783dbd3f4a8d40f`. Node v24.18.0 loaded the toolkit sources. Local job `095718-j2` reported the following solver visits and sets at entry to each instruction.

```text
reachable 6 [[7,8],[7,8],[7,8],[8],[]]
all 7 [[7,8],[7,8],[7,8],[8],[8]]
```

### What didn't work

Sandboxed `npm run -s gate -- plan test --base a267fee --suites cl/flow-probe` exited 2. Gate stages a temporary index against the enclosing repository's object store, which requires access beyond the worktree. The approved equivalent succeeded with two architecture demands.

```text
gate: Command failed: git -C /tmp/ctk-cl-016-flow add -A
error: unable to create temporary file: Read-only file system
error: package-lock.json: failed to insert into database
error: unable to index file 'package-lock.json'
fatal: updating files failed
```

### What I learned

The standard union lattice handles the tagbody cycle and separate entry with `coverage: 'all'`. This coverage should apply only to the verified PCs. The schedule can also contain unreachable instructions that require immediate checks but no native state.

### What was tricky to build

`Machine.bind` fills an existing reserved function cell and creates a new slot for an ordinary lexical or boxed variable. A special binding belongs to the dynamic stack. Conflating those cases would corrupt restoration order. `Machine.unwind` can retain the target tagbody or pop a block. The normal cleanup path and a transfer share a pending control record.

### What warrants a second pair of eyes

Keeping active slots independently from computationally live slots is necessary for debugger visibility. Ordinary fallthrough and transfer destination declarations also need different treatment in the analysis.

### What should be done in the future

Expose successful verifier states to native compilation, derive the binding sets, then challenge the checker with damaged maps.

### Code review instructions

Read the [probe](../scripts/20-flow-probe.mjs) and the logged assertions above. Re-run with the ticket's `61-flow-probe.ts` linked. I unlinked it with `npm run -s gate -- unlink 61-flow-probe.local.ts` after the experiment.

### Technical details

The minimal caller is `nativeFlow(program)`. A compiler can compose `graph.node('flow', ['bytecode'], nativeFlow)`, then inspect `graph.stages().describe()` without solving anything. The builder owns dependency evaluation. The function producing flow maps has no mutable runtime state.
