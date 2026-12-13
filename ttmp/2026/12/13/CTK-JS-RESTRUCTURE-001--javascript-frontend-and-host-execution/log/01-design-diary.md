---
Title: Design diary
Ticket: CTK-JS-RESTRUCTURE-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
LastUpdated: 2026-12-13T10:32:10.437583272-05:00
WhatFor: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Split source generation, listing recovery and host execution while maintaining one bytecode program contract. Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 2 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/front/generate.ts`, `apps/js/src/program.ts`, `apps/js/src/translate.ts` at `39f7e27` and wrote the [design](../design-doc/01-from-source-and-listings-to-executable-ign.md). Review abrupt completion, lexical bindings and the browser import graph together with the module and host tests.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Separate the two producers and the host

With the native driver merged, a compiler that only needs function identity should be able to consume Program without loading the V8 importer. I moved the importer and split module compilation from host instantiation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Moved listing decoding to `import-program.ts`, literal shape construction to `literals.ts` and the shared handler type to `program.ts`. Split `module-package.ts` and `module-session.ts` from `modules.ts`. Rewired the browser and Node exports, command line and native outlining imports.

### Why

The source generator imported literal helpers from the source recovery module and its assembler imported the key function from the V8 linker. Both dependencies pointed toward a different frontend. Source compilation and linking now share records in the opposite direction.

### What worked

The original import census measured 17 local browser modules and 50 whole-program modules. The new graph counted 18 and 48. The change in total hides the important result, which is that recovery and listing parsing are absent from the source path. JS and workbench type checks passed locally.

### What didn't work

`git diff --cached --check` on the preceding roadmap milestone reported trailing whitespace in `ctkarch1-failure.txt:9` and two timing state files. Removed trailing spaces in those display logs. Roadmap commit `5a1ba7a` follows the scoped Elixir and gate checkpoint r4986, which passed all 33 items.

### What I learned

Both producers rank identical function keys. The source iterator already supplies source order. The listing needs a sort by the minimum source position within each group of collisions.

### What was tricky to build

Moved the grouping and suffix assignment to rankKeys. Its optional position function is used only for groups with collisions, keeping the original source order for the generator.

### What warrants a second pair of eyes

Check module path normalization and identity, especially fresh cells across sessions and cached failures within a session. Verify that function key computation still uses the same digest bytes.

### What should be done in the future

Split the generator by emission responsibilities, then exercise browser execution, JS tests and package workloads.

### Code review instructions

Review `program.ts` first, then the two rankKeys calls. The session imports the package contract and linker dependencies, while the compiler produces ordinary records.

### Technical details

`npm run -s gate -- test --here --base 5a1ba7a --suites typecheck/apps/js,typecheck/apps/workbench` passed both items. See [the verdict](../sources/js-front-boundary.txt).
