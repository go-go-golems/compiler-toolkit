---
Title: Workbench handoff for Claude Code
Ticket: CTK-WB-002
Status: active
Topics:
    - js
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/workbench/README.md
      Note: Operation
    - Path: repo://apps/workbench/build/smoke.ts
      Note: Browser walkthrough
    - Path: repo://packages/workbench/src/page/trace-views.ts
      Note: Pass and IR views
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T12:53:14.017537949-05:00
WhatFor: ""
WhenToUse: ""
---

# Continue the compiler workbench

**To Claude Code · Opus 5.5 · medium thinking**

Please continue the workbench in this repository. The user's brief is to make it **as elegant and feature-rich as QJS Bench**. They especially like the look of its IR listings. Start with an interaction that makes the compiler easier to understand. A reader should be able to point to one source expression, discover what an optimization did to it, and find the surviving instructions without losing their place.

## Start here

1. Read `AGENTS.md` and check `git status --short`. I worked on `main` starting at `39f7e27`. The last product commit at handoff is `dc0f1aa`. There is separate unfinished work for Elixir, roadmap tickets, the lockfile and gate configuration in this checkout. Leave those changes intact and stage your paths explicitly.
2. Read the [workbench manual](../../../../../../apps/workbench/README.md), [design](../design-doc/01-importing-traces-and-compiling-js-to-native-assembly-in-the-browser.md) and [diary](../log/01-implementation-diary.md). Look at the [Guide](../sources/guide.png) and [RV32 listing](../sources/listing.png) at desktop size. Use the [project index](../../../../../../apps/workbench/projects/js/README.md) to find the task behind each example.
3. Run `npm run build -w apps/workbench -- --js` from the repo root. Open `apps/workbench/dist/workbench-js.html#twice` directly in a browser. For a clean first look use a fresh profile. Local edits, the last target and the dock layout persist. The single-file build works offline.
4. In **Settings**, enable **Profile once** for this trusted example and click **Inspect RV32**. Select `twice` in IR. Step through Passes and select `f64.add` in Mid. Look at Lineage and compare `twice#direct` with `main#call` in Output. The caller can already contain 42 while the separate function still adds two values. Switch **Function** to **Whole module** to see why the runtime dwarfs the body.
5. Try `#gcd` for the loop back edge, `#counter` for independent captured state, `#stack` for a small interpreter and `#ledger` for three linked files. All 20 projects have a guide, an expected result and an edit to try. **Run** executes Ign. All 18 single-file examples support native inspection. The two module projects use linked bytecode and Ign.

## Study the reference

The user's local reference is `~/Downloads/qjs-bench-workspace.zip`. It is a separate QuickJS application with its own Wasm engines and dock. The archive credits Form Skate. It is outside this repository. Inspect it in place with `unzip -p ~/Downloads/qjs-bench-workspace.zip qjs-bench/README.md`. If the archive is unavailable, the following observations and the screenshots above are enough to start.

| Inside `qjs-bench/` | Look for | Apply here |
| --- | --- | --- |
| `web-src/design_note.html` and `head.html` | Six wireframes, neutral ground, fine rules, restrained accent colors, tight type hierarchy | Give listings, controls and inspectors a common rhythm. Use a second cue besides color for selection and change. Keep both themes legible. |
| `web-src/views.js` | Aligned pass rows, bytecode, frame, heap, events and contextual notes | Make a value easy to follow across panes. Show operands, effects and origins at the point of selection. |
| `web-src/shell.js` | Dock, timeline, playback and keyboard behavior | Let keyboard and pointer move the same selection. Keep its source location and scroll position intelligible. |
| `web-src/core.js` | Pass matching, binary event log and exact interpreter replay | Prefer recorded toolkit provenance for compiler steps. Treat runtime recording as a separate investigation. |
| `web-src/notes.html` and `web/examples.js` | Short explanations adjacent to executable presets | Let guides take readers directly to the stage or operation they describe. |

Keep our existing shell and compiler. QJS Bench's parser rewinds, opcode hit counts, replay, frame snapshots and heap graph rely on instrumented QuickJS. Those observations are absent from our static snapshots. Never present compiler steps as executed instructions.

## Recommended first implementation

**Make one changed expression readable across two passes.** First try today's Pin and diff on `twice` and `gcd`. Record the awkward steps and a screenshot. Improve the existing IR and Passes views before adding another panel. Use the same source program and viewport for the after screenshot.

- Keep the function, previous and current stage, optimization settings and direction of movement visible. Show what changed in the operands or operation. Make removed instructions discoverable. Let the reader hide unchanged rows and get back to context.
- Connect a selected row to its source span, inputs, uses and the available lowering history. Use the existing per-step identities and recorded edges. Where the compiler has only a function-level assembly symbol, jump to that function and say so. A textual diff alone can mistake renumbered values for changed semantics.
- Make **Previous change**, **Next change**, Pin and returning from Lineage work without a mouse. Preserve focus and scroll through long virtualized listings. Check narrow layouts, light and dark themes and reopening an edited project.
- Demonstrate it on `twice`, a loop in `gcd` and a nontrivial example such as `stack`. Compare a live run and an imported trace. Verify a C project in the same shared views. Measure how many manual selections it takes to explain one change before and after. Keep or drop the experiment based on those observations.

This is a suggested first slice. The user has left the design open and permits direct cutovers. Keep the scope coherent, commit at meaningful intervals, and write a detailed diary in a new docmgr workbench ticket as you go. Include screenshots, exact failures and gate verdicts.

## Code map

All paths below are relative to the repository root.

| Area | Start in |
| --- | --- |
| Shared dock, project focus, editor and selection | `packages/workbench/src/page/{app,dock,views,project-views}.ts` and `packages/workbench/src/project.ts` |
| Listing, CFG, diff, Lineage and navigation | `packages/workbench/src/page/{trace-views,instruction,vlist,execution-views}.ts` and `workbench.css` in the same directory |
| Recorded origins, printable snapshots | `packages/workbench/src/trace.ts` |
| JS compiler worker, one-shot profile, whole compilation, target output | `apps/workbench/src/js/{compiler,pipeline,worker,views}.ts` and `apps/workbench/src/rv32-listing.ts` |
| Data-only trace import | `apps/workbench/build/capture.ts` and `apps/workbench/src/js/{capture,decode,import}.ts` |
| Examples and help | `apps/workbench/build/js-projects.ts`, `apps/workbench/projects/js/` and `apps/workbench/src/js/guide.ts` |
| Browser checks and screenshots | `apps/workbench/build/smoke.ts` and the [ticket's Chromium script](../scripts/listing.mjs) |

Keep shared rendering in the workbench package and JS-specific choices in the JS app. Preserve read-only import, explicit one-shot profiling for trusted programs, Stop and Cancel. Use the existing worker boundary. A saved trace is display data. It cannot restart a compiler pass. RV32 labels and offsets describe functions in the assembled image. We do not have DWARF or a per-instruction source map.

## How to verify

The [ticket diary](../log/01-implementation-diary.md) has the exact commands and [app manual](../../../../../../apps/workbench/README.md) has the CLI options. Read the gate guide, chapters 1 and 8, and the feature-test playbook first. Use the gate for tests, with your own starting commit as base. Run long commands and any servers in tmux. The local browser suites are opt-in. From the repository root, link the browser suite if absent.

```sh
base=$(git rev-parse HEAD)  # save before the first implementation commit
npm run gate -- link ttmp/2026/12/13/CTK-WB-001--workbench-for-multiple-languages/gate
npm run gate -- test --here --base "$base" --suites browser/js
npm run gate -- unlink 47-browser.local.ts
```

Include `browser/c` when changing shared UI. It uses pinned C project downloads. The [ticket gate](../gate/53-pipeline.ts) provides `task/listing` for a built page and `task/native-examples` for the CLI sweep. Copy the screenshot script to your own ticket and point it at your own output files before recording a new baseline. Keep local links out of commits. Check the gate plan and use a scoped checkpoint at the milestone.

Baseline results are [r4929](../sources/examples-focus.txt) with 42 app cases and 15 shared cases in each checks mode, [r4921](../sources/lessons-rv32.txt) for the 18 trained RV32 listings, and [r4903](../sources/checkpoint.txt) for the earlier JS compiler checkpoint on x86-64 and Arm64. These were scoped runs. The example gate checks compilation and symbols for RV32. It does not execute RV32 code.

## Later

- Make the lesson text actionable with links to real pass and function identities. Start with a link to `gcd`'s loop header.
- Compare saved configurations and targets with explicit profile and optimization metadata. Current Pin and diff operate on one function.
- Explore Ign execution recording, a frame inspector and a timeline after measuring event volume and establishing which interpreter state is available.
- Coordinate generated settings and contextual documentation with CTK-API-001 and the local `ttmp/2026/12/13/CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md`, which is still uncommitted here.
- The user explicitly kept a persistent compiler server and resumable optimizer as discussion only. Leave that implementation for a separate request.
