---
Title: Design diary
Ticket: CTK-STD-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
LastUpdated: 2026-12-13T10:32:16.482944034-05:00
WhatFor: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites. Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 4 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/ssa.ts`, `apps/js/src/translate.ts`, `packages/mid/src/opt/gcroots.ts` at `39f7e27` and wrote the [design](../design-doc/01-ssa-construction-and-liveness-over-block-parameters.md). Check block argument mapping, loop repair and unreachable blocks before removing the old implementations.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Move block-argument SSA and updater repair into the toolkit

Ign and Mid already shared the sealed-block algorithm. Ign depended on a separate Mid subpath to get the algorithm and mutated its internal parameter table. The GC repair code also built its own temporary merge parameters.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved VariableSsa into std/ssa.ts, added the typed tk.std.ssaBuilder factory and callbacks for parameter creation and initial values. Ign now adopts raw blocks directly. Mid holds the machine type array and supplies typed parameters and zeros. The shared adoptExisting and readIncoming methods index complete functions and support reads before a block's final write. Deleted the Mid subpath.

### Why

Both clients use block arguments. Duplicated handling of predecessor indices can corrupt edges when both arms of a conditional jump to the same block.

### What worked

[The focused gate](../sources/std-ssa.txt) passed 19 items including 68 toolkit tests, 14 Mid SSA and moving-root tests and two session tests per check mode. The added example forwards a temporary parameter through duplicate branch edges and emits a lazy initial value while inserting before a specified instruction.

### What didn't work

`npm run -s gate -- test --here --base 3d121ea --suites task/parameters,typecheck/apps/workbench,typecheck/apps/js,typecheck/packages/mid,typecheck/packages/toolkit` first failed in `test/blocks.test.ts(165,23): error TS2345: Argument of type 'AnyValue' is not assignable`. The saved expression lost the type of the builder. Parameterizing the builder with the existing ValueOfBuilder type fixed it.

### What I learned

A second use of the algorithm also required preserving the builder's insertion position. Restoring the current block alone resets the before cursor.

### What was tricky to build

The GC updater must distinguish the definition arriving at a block from its final reload. The callback records a provisional entry parameter so a cycle can refer to it.

### What warrants a second pair of eyes

Review duplicate edge indices at parameter removal, forwarding and clients of the typed local array.

### What should be done in the future

Check shared liveness, the distribution and QuickJS next.

### Code review instructions

Read the duplicate-edge test in packages/toolkit/test/blocks.test.ts, then compare Ign's initial policy with Mid's constOf in packages/mid/src/ssa.ts.

### Technical details

Base 513f672. The suite task/ssa combines the nine precise-root cases with the five existing construction cases.
