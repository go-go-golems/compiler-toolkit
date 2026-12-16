---
Title: Guarded call implementation diary
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implementation evidence for cross-function specialization in native Common Lisp."
LastUpdated: 2026-12-16T10:51:55.94970464-05:00
WhatFor: "Review changes and reproduce measurements."
WhenToUse: "Before changing the substitution proof or its runtime guards."
---

# Guarded call implementation diary

## Step 1: Reconcile the parked call experiment with the merged compiler

The release branch excluded the helper experiment. Before writing implementation code I compared the parked commits and the merged tree, then revised the implementation guide with the activation and observation constraints. The existing private-loop bailout can support this experiment without a new service dispatcher.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement CTK-CL-PERF-02 on its isolated branch. The coordinator integrates the milestone and publishes the vault report.

**Inferred user intent** Reduce whole-program cost while retaining Common Lisp's live binding model and auditable measurements.

### What I did

- Ran `git diff ee47129 9b64a50 --stat -- apps/common-lisp` and examined the two helper patches and the previous twelve-path experiment.
- Reviewed the stage graph, bytecode, loop planner, machine, tracing and loader, then revised the guide before editing code.

### Why

The frozen r10529 helper case entered the target 2,054 times despite 256 successful kernels. Fusion can avoid those transitions, but only if a call has no hidden observations.

### What worked

- The merged branch changed only generic dispatch and its tests in the application relative to the prior parent.
- `docmgr doc add --ticket CTK-CL-PERF-02 --doc-type log --title "Guarded call implementation diary"` created this diary.

### What didn't work

`npm install --offline --no-audit --no-fund` failed during esbuild installation with `Error: spawnSync /tmp/ctk-perf02-live/node_modules/esbuild/bin/esbuild EPERM`. The same command under approved execution installed 40 packages.

### What I learned

An entry selector counts calls per pool and an image restores all definition cells before installing the pools. The correct visibility order differs between images and source.

### What was tricky to build

A trace through a different symbol may still refer to the exact closure being substituted. The guard must query observability on the live closure, not the spelling of the call.

### What warrants a second pair of eyes

Examine deferral, reentrant selector edits and the meaning of an executable that explicitly opts into substitution.

### What should be done in the future

Port the isolated application edits and test missed guards with ordinary and native applications. Review whether sharing arithmetic leaf bodies warrants broadening the loader.

### Code review instructions

Read the [design revision](../design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) and compare `git diff ee47129 7f79572 -- apps/common-lisp`.

### Technical details

The starting revision is `9b64a50`. No tests have run on the feature branch yet.

## Step 2: Integrate helper proofs with the checked private loop

I ported the applicable application changes from `c453b95` and `7f79572`. The new machine interface is committed in `8d2a9ba`. A compiler graph now obtains a private memo of resolved arithmetic expressions and non-owning target words. It uses that same memo when rechecking the candidate layout.

### Prompt Context

See Step 1. The requested implementation needs to work with the parallel compilation-policy changes. I shared the linkage commit with that workstream to give both views of the image installer a common base.

### What I did

Ported only `apps/common-lisp` with `git diff ee47129 c453b95 -- apps/common-lisp | git apply` followed by `git diff c453b95 7f79572 -- apps/common-lisp | git apply`. Confirmed there are no remaining uses of `Original` or `installPool` inside the workspace.

### Why

A helper's body may contain primitive calls the caller does not otherwise reference. A verified helper adds those dependencies to the same transfer map as an ordinary kernel. This lets both entry and loop lowering use one arithmetic emitter.

### What worked

Both patches applied to the merged application. The first changed the machine and backend API, including native frame callers and image tests. The second added the private path and stage inspection metadata.

### What didn't work

No failed commands this step. The candidate still needs live-binding, path-count and timing validation.

### What I learned

The current transfer projection already packs all function cells for a private loop at entry. No special transfer opcode is needed for a hidden operator.

### What was tricky to build

The emitter can calculate an uncommitted integer value on a failed guard because all operations in the admitted IR are total. Only the success edge may publish that value. A committed operation with an effect could not use this protocol.

### What warrants a second pair of eyes

The conditional activation check on a helper and the distinction between a VM-only definition and an observed executable are the critical conditions.

### What should be done in the future

Check the proof with actual redefinition, trace and restore, then obtain matched cost data.

### Code review instructions

Start at `Machine.linkage`, `planLoop` and `frameLayout`. Follow the computed inputs into `pack` and `guardedCall`.

### Technical details

The affine expression inlines raw integer operations only after the compiler derives the exact symmetric interval. The outer loop still handles its own arithmetic overflow and backedge budget.
