---
Title: Design diary
Ticket: CTK-ARCH-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Test proposed abstractions on existing compilers before expanding the public toolkit."
LastUpdated: 2026-12-13T10:32:08.592646692-05:00
WhatFor: "Test proposed abstractions on existing compilers before expanding the public toolkit."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Test proposed abstractions on existing compilers before expanding the public toolkit. Reproduce the import census and pin a small JS fixture plus the existing Acorn and React SSR workloads.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 1 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/whole.ts`, `apps/typed/src/compiler.ts`, `packages/toolkit/src/lower.ts` at `39f7e27` and wrote the [design](../design-doc/01-deciding-which-compiler-apis-to-share.md). Publish independent decisions as evidence becomes available so one inconclusive experiment cannot block the rest.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Start three independent slices

> Ok, then start the 3 tickets for now, and we'll see where we are once we are finished. You can use agents if you think it can be parallelized

I took CTK-ARCH-001 and integration at `39f7e27`. Separate agents own CTK-ELIXIR-001 and CTK-WB-001. The active V8 branch owns JS and shared lowering edits. Only the ticket will contain experiments. Running the parent import census again reproduced the attachment exactly. `npm install --offline --ignore-scripts --no-audit --no-fund` restored the workspace and linked the new dependencies. An in-memory esbuild probe emitted one file. `npm run -s gate -- hosts` returned `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known` inside the sandbox. With permission outside it both hosts answered.


## Step 3. Probe boundaries and record what failed

`npm run -s gate -- plan test --base 39f7e27` failed to build the gate snapshot inside the sandbox with `error: unable to create temporary file: Read-only file system`. Running the planner outside the sandbox worked. The lockfile reaches unrelated workspaces, so the integration runs explicitly select affected code and tooling. The standard timing family was linked only for the measurements in this worktree.

- The initial `npm run -s gate -- test --base 39f7e27 --here --suites task/arch` [passed](../sources/arch1.txt). The local probe verified the real TJS operations, getter count, throw identity, continuation values, origin metadata, Typed dependency graph, esbuild closure, worker message and RTQ checker. I added a CLI invocation, Typed result check and explicit typecheck.
- `npm run -s gate -- test --base 39f7e27 --suites task/arch,task/arch-types` passed the runtime checks in r4874 but reported [TS2345 and TS2339](../sources/arch2-types.txt). Dynamic fragments register whole-program operations at runtime. I followed the JS compiler's dynamic boundary for the input, kept the target builder typed and used literal stage keys. [r4877](../sources/arch3.txt) passed both suites.
- With `47-browser.local.ts` linked, `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --base 39f7e27 --here --suites browser/c` reported `could not be run: killed by SIGTERM (3 attempts)` during concurrent local scheduler runs. After serializing the requests, the C build fetched and verified the pinned third-party sources. The [C](../sources/browserC2.txt) and [JS](../sources/browserJS3.txt) smoke suites passed. The JS command selects `browser/js`. Chromium and its external profile require the ticket's unenforced input declaration. See the [workbench diary](../../CTK-WB-001--workbench-for-multiple-languages/log/02-workbench-implementation-diary.md).
- `npm run -s gate -- unlink 47-browser 48-arch 55-arch-timing` reported `gate: no .local link 47-browser in .gate.d/ (47-browser.local.ts, 48-arch.local.ts, 55-arch-timing.local.ts)`. Using the full link filenames worked.
- `OUT=ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments/sources tools/bench/uu.sh ctkarch1 twice react-ssr acorn-parse` ran on uu as r4864. Both small and SSR sequences completed. The first full Acorn process exited 134 after `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`. The [log](../sources/ctkarch1-failure.txt) shows 8,147.5 MB still live at the final collection. I kept the original result file and limit, added per-stage progress output, and tried the same driver at its existing training input with `OUT=ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments/sources tools/bench/uu.sh ctkarch2 acorn-train` (r4892).


## Step 4. Publish the measurements

[r4892](../sources/ctkarch2.txt) completed the [two Acorn sequences](../sources/ctkarch2.jsonl) with the pinned training input. Changing the policy avoided an approximately eight-second frontend and profile pass while the edited whole compilation and Wasm execution still took 85.746 s together. Each retained 366 Ign, 366 TJS and 1,300 Mid functions. The measured RSS difference was small. This supports per-session reuse without claiming the full Acorn workload fits.

The [scoped milestone](../sources/checkpoint2.txt) passed 58 items. [The parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) records the planner fixture correction and the separate gate coverage. No commit or merge was made. The next JS work should use the measured decisions after integrating the sibling branch.
