---
Title: Adding JavaScript to the existing workbench
Ticket: CTK-WB-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/browser.ts
      Note: Portable JS entry
    - Path: repo://apps/workbench/src/ctk.ts
      Note: Trace capture
    - Path: repo://packages/workbench/src/adapter.ts
      Note: Worker contract
    - Path: repo://packages/workbench/src/page/views.ts
      Note: Settings and run assumptions
    - Path: repo://packages/workbench/src/project.ts
      Note: Saved projects
ExternalSources: []
Summary: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
LastUpdated: 2026-12-13T10:32:19.480404296-05:00
WhatFor: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
WhenToUse: "Start today with source, bytecode, Ign and host execution. Use CTK-API-001 for the subsequent controls and help milestone."
---

# Adding JavaScript to the existing workbench

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Existing assets and supported projects

Use the self-contained workbench in `packages/workbench` and the actual C projects in `apps/workbench`. Add trusted JS examples supported by `@go-go-golems/ctk-js/browser`. Start with a function-body project. Include a module project using the existing module session. Keep C compilation, terminal, SQLite and Doom workflows. The workbench must support these unlike outputs before we generalize its panel API.

The sibling `../../2026-11-24--compiler-workbench` at `1a40417` contains the earlier product. Compare CTK-026's inventory with `site-src/dsl.js` around parameters (930), tiles (1109), annotations (1231), fragments (1283) and plans (1542). The inherited dock, CSS, editor, IndexedDB overlays and worker protocol already exist here. The old DSL references `UI.wb`, `UI.views` and `UI.dock` directly. Importing it unchanged would bring a competing model for projects, queries and state.

## Milestone A — A second working frontend

Use a JS fixture equivalent to `function twice(x) { return x+x } return twice(21)`. The compiler worker runs `compileSource`, exposes refused functions, verifies bytecode, runs `translate` and surfaces skipped functions. Present the instructions and Ign snapshots. Extract `printFunction` and the reusable trace collection from `apps/workbench/src/ctk.ts:44–126`. Keep source-position interpretation with each frontend. Bytecode offsets require a function and source map before a line can be highlighted.

Today `views.ts:624` requests `wb.output('wasm')` and `RunContext` requires a Wasm byte array. Instead let the runner declare which runnable artifact to request independently of the listing being viewed. C still runs Wasm while assembly is visible. JS can pass a structured-cloneable bytecode program to a disposable runner worker for translation and host execution. Never transfer the compiler's live object graph or detach cached output buffers. Terminating execution must leave inspection available. The worker is a responsiveness boundary, not a security sandbox for hostile JS.

Move C includes, defines, defaults and source templates into the C configuration. Keep shared project identity, file overlays, selected target and trace selection. Read existing saved C projects as part of the cutover and preserve edits in place. Namespace frontend-specific settings to avoid leaking the active target or focus when switching projects. Prefer one shell configured for each compiler over a new multi-app router.

## Milestone B — Interactive compiler work

Split `views.ts` into project editing, settings, trace navigation, execution and profile views. Use the existing `View` and dock interfaces. Allow a frontend to contribute views at startup. Resolve parameter descriptions, signatures and highlights in the compiler worker using 05. Keep DOM nodes and control bindings on the page. Bind a compiler-owned parameter to a control, compare baseline and edited traces and show lineage at the selected revision. Ignore late replies for a previous project or compile. The simple alternative is raw JSON options, which cannot explain an inliner budget or link an op to its definition.

For browser TJS compilation, pack RTQ sources at build time and isolate the Node proxy recorder from profile reading. The parent census shows only these Node import areas in the local whole-compiler closure. A real browser build still has to demonstrate support. Retain the current single-file CSP and offline build.

## Milestone C — Optional contributions

Try a selected-function bailout table with clickable source locations and a custom annotation. First use direct view functions. Port reactive cells or fragments only when the same wiring repeats in a second panel, such as Elixir match tests. Support a saved quoted fixture for that panel without requiring a BEAM installation in the browser.

## Acceptance

Use current shell project, worker and UI tests plus the page smoke suite in served and file modes. Check the JS answer 42, diagnostic positions, module execution, C project reset and persistence, stopping a run, selection after an edit, output switching and missing optional capabilities. Report bundle sizes and peak memory for the selected traces.

## Later

- User-authored executable UI scripts, agent controls and a REPL need a separate trust and packaging decision.

## Review handoff

Exercise both projects through real worker messages, edits, cancellation, reload and execution from the offline page. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
