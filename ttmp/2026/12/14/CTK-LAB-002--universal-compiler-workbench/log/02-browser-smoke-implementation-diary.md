---
Title: Browser smoke implementation diary
Ticket: CTK-LAB-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/workbench/build/cdp.ts
      Note: Shared Chromium driver
    - Path: repo://ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/gate/81-browser.ts
      Note: Gate suite
    - Path: repo://ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/scripts/01-graph-browser.ts
      Note: CDP page checks
ExternalSources: []
Summary: Standalone Chromium graph inspection and fresh-worker execution for CTK-LAB-002.
LastUpdated: 2026-12-14T12:29:38.362064938-05:00
WhatFor: Reproduce browser interactions and inspect the local Gate suite.
WhenToUse: When reviewing Graph, Experiment and Run on the JavaScript, Typed and Languages pages.
---

# Browser smoke implementation diary

## Step 1. Exercise public graph and execution behavior in Chromium

The language adapter has unit coverage for transport and decoding. The standalone HTML page adds a separate set of boundaries. Bundle selection, embedded workers, Graph rendering, Experiment's route form and the terminal are all required for the user to see the selected result. I added a ticket-local Gate job for these boundaries on the compiler worktree.

### Prompt Context

**User prompt (verbatim)**

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation.** The coordinator requested an isolated smoke suite under CTK-LAB-002 using the existing Workbench Chromium driver. Production and unit-test changes remain on the integration branch.

**Inferred user intent.** Verify that the composable compiler declarations are usable through the actual interface, with observable demand and correct results.

**Commit.** `6aa1567` adds `gate/81-browser.ts` and `scripts/01-graph-browser.ts`.

### What I did

- Inspected the previous CTK-LAB-001 and CTK-WB-001 browser jobs and `apps/workbench/build/cdp.ts`. Read the integration checkout's language adapter, preset definitions, execution view, graph rendering and unit fixtures.
- Created this log with `docmgr doc add --ticket CTK-LAB-002 --doc-type log --title 'Browser smoke implementation diary'`.
- Wrote a single local job that runs standalone builds for `--languages`, `--typed` and `--js`, then drives their `file:` pages through the existing CDP library. One Chromium instance opens three separate pages.
- The script opens each example with `workbench.openProject`, waits for compilation, requests the appropriate target and reads the rendered graph. Every row's key, declared dependencies, assignment status, count and output label are compared to the transported graph. Clicking a stage summary must display its help.
- On the five language projects the script selects each additional route through the Experiment form, observes the new run revision, clicks Run and parses the terminal output. It checks the route, exit status and result before comparing the graph counters again.
- Typed uses the constants project and its RV32 image. JavaScript uses Twice and x86-64 output. The script checks that the graph reports the optimization and target demand.

### Why

A transport test can verify the shape of an adapter message without testing any of the controls that consume it. This smoke job exercises those controls and a fresh runtime worker. Reusing `Browser` and `Page` keeps browser lifecycle and protocol handling in one place.

### What worked

- `npm run gate -- link ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/gate` loaded the local suite. `npm run gate -- plan test --base 207a9bd --suites browser/lab-graphs` selected exactly one x64 item. `npm run gate -- unlink` removed the local link.
- Shared the commit and the invocation with the coordinator. The compiler worktree has the frontend declarations. The integration worktree has the new standalone build and graph views, so the coordinator owns the Chromium verdict.

### What didn't work

`npm run gate -- plan test --base 207a9bd --here --suites browser/lab-graphs` reported `gate: unknown argument --here`. The planner takes the event and suite selection. The execution command takes `--here`.

### What I learned

The language worker transports an engine, route and result as formatted JSON. The terminal adds status spans for progress and exit. Reading only the standard output span lets the assertions preserve nested values, array order and keyword spelling. The route change has two asynchronous boundaries, compiling and building the output. The test waits for both.

### What was tricky to build

The Scheme checked route must run L3, while the default direct route leaves L3 idle. An observation made against the previous output revision could miss a broken form submission. The test checks that the run ID increases and that the new output advertises the selected route before reading graph counts.

### What warrants a second pair of eyes

Check the actual browser verdict in the coordinator's integration diary. A local plan validates suite selection only. The ticket job uses the established Chromium exception for an external browser installation and a temporary profile. Its time budget uses the prior Lab browser settings, budgeting three standalone builds in one process.

### What should be done in the future

Run this suite against the integrated checkout after any change to the project presets or the standalone build. Keep the ticket link local to a browser-capable Workbench checkout.

### Code review instructions

Start with `scripts/01-graph-browser.ts` and follow `inspect`, `graph`, `changeRoute` and `run`. Compare the controls with `packages/workbench/src/page/lab.ts`, the output formatting with `apps/workbench/src/languages/worker.ts` and the fixture values with `apps/workbench/build/language-projects.ts`.

### Technical details

Run from a checkout containing the CTK-LAB-002 production changes and no other local links.

```sh
npm run gate -- link ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/gate
npm run gate -- test --here --base 207a9bd --suites browser/lab-graphs
npm run gate -- unlink
```

The language cases cover both Scheme paths, the Common Lisp multiple-value result, both Elixir paths, three Halide choices and two miniKanren plans. The smoke script compares direct Scheme with the checked result of 42, Lisp values with 42, :OK and 21, the Elixir integer encoding with 42, image pixels with the nine known sums and miniKanren with the bounded red and blue answers.
