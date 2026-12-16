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
