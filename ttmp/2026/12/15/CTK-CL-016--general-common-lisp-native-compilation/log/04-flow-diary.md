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
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Shared verifier and region identities
    - Path: repo://apps/common-lisp/src/world/native-flow.ts
      Note: Active slots, transfers, liveness and map validation
    - Path: repo://apps/common-lisp/test/native-flow.test.ts
      Note: Native flow and mutation cases
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/20-flow-probe.mjs
      Note: Backward dataflow coverage probe
ExternalSources: []
Summary: Control regions, active slots, liveness and resume verification for CTK-CL-016
LastUpdated: 2026-12-15T21:09:39.517548277-05:00
WhatFor: Review static execution facts before lowering Lisp to Mid.
WhenToUse: Use alongside the control representation section of the design guide.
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

## Step 2 — Share the verifier and compute native roots

I implemented the internal analysis over the verified instruction schedule. The first tests exercised optional defaults, guarded calls and a nonlocal exit that reaches a lexical value only through cleanup. The initial local Gate passed. I sent the implementation commit to the coordinator and Mid author for integration while expanding coverage.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve VM compilation cost and compile enough verified state for a native entry and every resumption.

**Inferred user intent** Keep semantics that are specific to Lisp close to the existing driver and apply the toolkit's solver directly.

**Commits** `330d0b4` — Probe backward liveness across Lisp loops and separate resume entries. `a431403` — Derive native Lisp resume entries and lexical liveness from verified packet flow.

### What I did

- Kept the public `verifyBytecode(program)` signature. It calls the shared `walkBytecode`. An internal visitor receives packet depths, opener identities and normal and implicit target edges. With no visitor the VM verifier allocates none of these additional program-point maps or successor arrays.
- Added `nativeFlow` and `verifyNativeFlow` to `src/world/native-flow.ts`. They read the existing `effect` classification and use the same per-function analysis. The check derives requirements from the schedule independently of the supplied candidate maps.
- Inspected the changed files, staged the three application paths explicitly and ran `git diff --cached --check`. Sent `a431403` to the integration and Mid worktrees.

### Why

The schedule already models normal and exceptional stack depths. A second implementation of optional arguments, protected packets and branch joins would need to evolve in lockstep. Keeping declarations separate from transfers preserves the distinction between a valid destination and a runtime edge. An ordinary bind can overwrite a previously dead value before any call transfers to such a destination.

### What worked

`npm run -s gate -- plan test --base a267fee --suites cl/native-application,typecheck/apps/common-lisp` listed one typecheck and both architecture variants of the native suite. In tmux, `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp` passed both local x64 items on `937f593284e0f58a`, with 3 tests per mode. See [the narrowed result](../sources/21-flow-initial.txt).

### What didn't work

No compiler or test failures on this initial tree. While looking up follow-up examples, `rg -n 'declare \(special|special.*mv|multiple-value-bind|tagbody|unwind-protect' apps/common-lisp/test/{bytecode,lexical,control,reader,world,machine,bindings}*.test.ts` gave `zsh:1: no matches found: apps/common-lisp/test/lexical*.test.ts`. `rg -n -i 'declare \(special' apps/common-lisp/test` located examples by source syntax.

### What I learned

The verifier's execution order is not ascending PC order. Every newly visited point has a predecessor in the traversal or is the entry. This permits immediate propagation of slot sequences, including restoring the opener's exact sequence at a leave. The resulting maps are emitted in PC order.

### What was tricky to build

Normal transfer to a branch target shares the input packet depth after consuming a test. An optional argument instead pushes an available packet only on the supplied edge. To keep the Mid authoring convention uniform, a two-way normal list always begins with the fallthrough and ends at the explicit target. Every service and guard is followed by a possible resume. The immediate nonlocal edge out of a protected call reaches its innermost cleanup. Any pending transfer that continues reaches an enclosing destination from the cleanup's resume.

### What warrants a second pair of eyes

Verify that every nonlocal edge corresponds to a reachable declaration and a compatible active-slot prefix. The compiler conservatively includes enclosing destinations at operations that can enter a handler, including an unbound lookup. A direct assignment kills a lexical value. A store through a captured cell uses the handle.

### What should be done in the future

Exercise shadowing, mixed special groups, recursive reservations, packet joins and control across multiple closures. Mutate individual facts while leaving the schedule unchanged and show the verifier catches each omission.

### Code review instructions

Start at `walkBytecode` in `bytecode.ts`. Compare `transfers`, `storage` and `analyze` with `Machine.unwind`, `Machine.bind` and `Machine.restore`. Read the two cases in `test/native-flow.test.ts` at `a431403`.

### Technical details

The solver bound is the number of verified PCs plus the number of edges times the number of binding identities in the program. After the initial visit each additional enqueue requires a newly observed binding at one successor. The lattice only grows. This avoids capping a legitimate large program at the solver's default visit count. Before publishing roots in active-slot order the analysis checks that every live identity has active storage.
