---
Title: The WASI host and runners move from apps/c to apps/wasm — apps/js stops depending on apps/c
Ticket: CTK-JS-009
Status: active
Topics:
    - compiler
    - javascript
    - wasm
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Move apps/c's WASI host and runners (run/wasi-host, interp, native, profile) into apps/wasm so apps/js no longer depends on apps/c; the gate stops coupling apps/c and apps/js."
LastUpdated: 2026-12-09T01:04:45.893086602-05:00
WhatFor: ""
WhenToUse: ""
---

# The WASI host and runners move from apps/c to apps/wasm — apps/js stops depending on apps/c

## Overview

apps/js depends on apps/c (`@go-go-golems/ctk-c`) only for the layer that runs a compiled program as a WASI command:
`apps/c/src/run/wasi-host.ts` (833 lines: WASI preview 1 over a module's linear memory, node-free),
`run/interp.ts` (`runWasi` on apps/wasm's interpreter), `run/native.ts` (the program as a native shared object, run
with the host) and `run/profile.ts` (`-fprofile` counters). The type they take, `MidProgram`
(`{ module, ir, features, profile? }`), has nothing C-specific in it. apps/workbench's workers use `wasi-host` too.

The cost of that dependency is the gate's: every apps/c change reaches apps/js (its tests, the package ladder, the
collector stress suite), and an apps/js change that needs one more export edits `apps/c/package.json`, which every
real-world suite takes as an input (PR #46 scheduled all of `realworld/*` and `realworld-rt/*` for two export lines).

**Decision (the user, 2026-12-09, "yes" to the proposal):** move the four files into apps/wasm (`@go-go-golems/ctk-wasm`),
not into a new package: the runners depend on apps/wasm's engines (`instantiate`, the native runtime), so a package
under `packages/` would depend on an app; running a Wasm module on an engine is apps/wasm's job, WASI is Wasm's system
interface, and apps/js, apps/c and apps/workbench already depend on apps/wasm, which depends only on packages.

## Scope

- Move `wasi-host.ts`, `interp.ts`, `native.ts`, `profile.ts` (and whatever only they use) from `apps/c/src/run/`
  to apps/wasm; export them as `@go-go-golems/ctk-wasm/wasi`, `/run/interp`, `/run/native` (names settled in the
  design doc). The runners take a mid module (`{ module, ir, features, profile? }`), named in apps/wasm.
- Update every importer: apps/c (about 25 files), apps/js (`src/engines.ts`), apps/workbench (workers, tests, build).
- apps/js drops `@go-go-golems/ctk-c` from its dependencies; `apps/c/package.json` loses the moved exports. No shims,
  no re-exports left behind (AGENTS.md: replace directly, delete the old code in the same work).
- The gate: `.gate.d/` inputs that name the moved files; tools/gate's tests that record what apps/c and apps/js reach
  (the planner's recorded pull requests, same-plans) updated to the new reach, with the differences explained.

## Done when

- `git grep "@go-go-golems/ctk-c" apps/js` is empty; apps/js's tests, the ladder and whole programs pass on mid,
  Wasm and native; apps/c's and apps/workbench's tests pass in both modes.
- `npm run gate -- plan test` for an apps/c-only change no longer plans `test/apps/js`, `ladder/js` or the collector
  stress suite; for an apps/js-only change it plans no `realworld*` suite.
- `checkpoint` passes on the final tree; the coordinator runs `pr`.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- wasm

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts
