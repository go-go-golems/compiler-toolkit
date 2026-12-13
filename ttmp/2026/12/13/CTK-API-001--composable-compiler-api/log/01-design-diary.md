---
Title: Design diary
Ticket: CTK-API-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
LastUpdated: 2026-12-13T10:32:18.721878887-05:00
WhatFor: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI. Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 5 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/toolkit/src/stages.ts`, `packages/toolkit/src/pass.ts`, `packages/toolkit/src/ir.ts` at `39f7e27` and wrote the [design](../design-doc/01-definitions-sessions-parameters-and-documentation.md). Review stage invalidation, mutable artifact ownership, public type inference and behavior when no UI is present.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Add definition help and run Typed with toolkit pipelines

The implementation starts from the existing operation metadata, pass body and revision cache. The existing combinator already supports repeatable order. The new behavior is editing that order by name and asking a definition for help without executing it.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Implemented `doc` and `help` for definitions and named members, signatures and completion from IR declarations, integer and boolean parameters, immutable configuration changes, and named pipeline edits. Replaced the old about calls across the applications and all toolkit consumers. Updated the manual, release note and examples.

### Why

A second execution mechanism would bypass the existing verification, tracing and skip instruments. Typed had its own changed flag and module pointer captured in a shared pass. The function already knows its module.

### What worked

The [probe](../sources/api-probe.txt) passed 62 existing toolkit cases per mode. The [definition gate](../sources/api-defs.txt) passed 65 per mode, declarations and QuickJS. The [consumer run](../sources/api-migrate.txt) passed 29 items including 35 Typed cases and eight dependent type checks.

### What didn't work

The normal gb-riscv32 checkout did not contain its runner. `ls -l /home/manuel/code/wesen/2026-12-04--gb-riscv32/build/qjs/qjs-run` reported `No such file or directory`. Located a built host runner under the same project’s worktrees and supplied it as declared gate data.

### What I learned

A named order must preserve repeated steps. Typed deliberately inlines twice and runs several cleanup passes repeatedly. Replacing a name edits every occurrence.

### What was tricky to build

The editor needs completion without compiling a program. The live value is available only inside the inspection callback. Tests count callback invocations and graph runs before and after help.

### What warrants a second pair of eyes

Check the Typed sweep after a rewrite and verify that rule skipping cannot leave a changed flag on another invocation.

### What should be done in the future

Port JS profile decisions and the workbench controls. Measure reuse across a real edit, including the costs of cloning TJS.

### Code review instructions

Start with `packages/toolkit/test/definitions.test.ts` and `test/types.test.ts`. Then inspect Typed’s `passes/pass.ts` and `passes/pipelines.ts`.

### Technical details

Linked `gate/56-definitions.ts` for the local request. The runner SHA-256 is `99305e866a2a8baf817743160f429b057a6a99af67c6f16c5ffb2ae62cc242a5`. See each verdict for its suite selection on base `94b68f2`.
