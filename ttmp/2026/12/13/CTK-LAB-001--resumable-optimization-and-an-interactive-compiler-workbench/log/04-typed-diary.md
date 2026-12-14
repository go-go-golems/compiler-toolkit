---
Title: Typed compiler laboratory implementation diary
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/typed/src/compiler.ts
      Note: Compilation graph and optimizer checkpoints
ExternalSources: []
Summary: "Typed replay, decisions, allocation and source-to-RV32 inspection."
LastUpdated: 2026-12-13T23:31:00-05:00
WhatFor: "Review the compiler and browser changes for Typed."
WhenToUse: "Following the Typed laboratory implementation."
---

# Typed compiler laboratory implementation diary

## Step 1. Separate directory access from the compiler

I joined the shared ctk-lab/experiments worktree at d13863c. My scope is the Typed compiler, its browser adapter and the workbench build path.

### Prompt Context

Verbatim scope

> 2. Resumable optimizer toolkit. Extend the existing compilation graph with pass-level checkpoints, configurable replay, IR snapshots, invalidation and comparisons. Integrate it into the workbench with JS and Typed as initial clients.
> 3. Workbench as a compiler laboratory. Add interactive pass experimentation, allocation profiles, optimization explanations and source-to-native navigation across languages.

See the [coordinator's full request](02-implementing-resumable-optimization.md).

### What I did

Read the design and original probe. Inspected the pass and stage graph, browser and worker protocol, allocator, selector and image layout. Moved readProject to read-project.ts, changed all CLI, tests and probe imports, and exposed the package browser entry. Updated the workbench dependency and lockfile with `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --offline`.

### Why

projectFrom compiles an in-memory collection of files. Importing Node filesystem APIs from that module would prevent the worker from bundling it.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/typed,typecheck/apps/typed --no-supersede` passed tree cc911901a3f9f4cc with all 35 Typed tests and type checking.

### What didn't work

`cat apps/typed/src/{index,compile,project}.ts` reported `No such file or directory` for the first two files. The graph is compiler.ts and the original package had no browser entry. A lookup for packages/toolkit/src/replay.ts before the coordinator wrote it likewise reported no file.

### What I learned

The existing tk.lower already records the selected values’ Typed origins and lift.ts already emits file, line and column. The missing native connection begins at emission.

### What was tricky to build

The existing O1 plan uses two occurrences of fold. Disabling one must retain the identity of the other.

### What warrants a second pair of eyes

Review compiled graph ownership, clone metadata and any values contained in worker responses.

### What should be done in the future

Record allocation rows and actual emitter origins, instrument decisions, wire replay and expose the examples.

### Code review instructions

Inspect the project.ts split, read-project.ts and /browser export. No changes to the existing Node command surface are needed.

### Technical details

Other agents own the shared replay executor and workbench shell. I use scoped commits and unique evidence paths throughout.

## Step 2. Preserve RV32 identity through final layout

The browser-safe split landed in 4747724. The next boundary is emission, where virtual instructions become physical instructions.

### Prompt Context

Same request as step 1. This step serves allocation profiles and source-to-native navigation.

### What I did

Used MInsn.covers for the actual selected values on inspected words, including branch fusion and direct local assignments. Recorded frame setup and return as synthetic roles. Both parts of a relaxed conditional retain their source. The final assembler records word positions and branch targets. The listing callback emits line indices after inserting headings and blank lines. Factored allocationRows from the existing CLI display.

### Why

Multiple statements print the same ref. Resolving a string ref would connect different stores and branches. Live values stay inside the compiler and can be converted to workbench IDs there.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/typed,typecheck/apps/typed --no-supersede` passed 37 tests plus type checking on tree bd95a6d583e3b568. The new tests check image agreement, interval data, destination addresses and both relaxed words. See sources/typed-origins.txt.

### What didn't work

The first editing script stopped before execution with `ReferenceError: lines is not defined` from nested interpolation. I used explicit placeholders for TypeScript source. A lookup of packages/toolkit/src/graph.ts reported `No such file or directory`. The implementation is stages.ts.

### What I learned

The allocator uses physical locations for locals and temporaries, and emits no independent instruction for a fused comparison.

### What was tricky to build

The assembler changes both the branch and the address of its target during relaxation. I attached target offsets after this step.

### What warrants a second pair of eyes

Ensure every worker response erases references to live IR before posting to a page.

### What should be done in the future

Use the occurrence-aware owner for graph execution and connect pass-local facts.

### Code review instructions

Inspect emit.ts, image.ts, index.ts and inspect.test.ts in apps/typed. The emitter records additional information only with inspect enabled.

### Technical details

The special test arranges a displacement of 4096 bytes. A signed 13-bit displacement aligned to 2 bytes can reach at most +4094.
