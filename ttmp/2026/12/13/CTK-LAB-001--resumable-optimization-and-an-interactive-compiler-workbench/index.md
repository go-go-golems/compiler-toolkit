---
Title: Resumable optimization and an interactive compiler workbench
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - js
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A measured design for reusing compiler passes and inspecting JS and Typed experiments."
LastUpdated: 2026-12-13T23:12:20.076671127-05:00
WhatFor: "Plan pass replay, comparison, allocation profiles and source navigation."
WhenToUse: "Before changing pipeline state ownership or the browser worker protocol."
---

# Resumable optimization and an interactive compiler workbench

## Purpose

Investigate a change to one optimizer pass in a running compiler, reuse valid intermediate results and follow the consequences through to a native listing. Typed and JavaScript are the first clients. The shared protocol belongs to the toolkit and workbench. Each compiler defines the state and measurements it can supply.

## Read in order

- [Intern guide](./design-doc/01-resuming-optimization-passes-and-exploring-compiler-decisions-in-the-workbench.md) covers the current code, experiment, proposed API and implementation sequence.
- [Executable experiment](./scripts/01-replay.mjs), [observations](./sources/observations.txt) and [gate receipt](./sources/probe.txt) establish what can be done today.
- [Tasks](./tasks.md) separate design delivery from implementation.
- [Diary](./log/01-optimizer-and-workbench-design-diary.md) and [changelog](./changelog.md) record the investigation.

Related work includes CTK-ARCH-001, CTK-API-001 and CTK-WB-002 through CTK-WB-004. The original design records the proposal. Use the implementation report below for the shipped API and its limitations.

## Implementation

- [Project report and worked examples](./analysis/01-replaying-optimization-passes-in-a-live-compiler.md)
- [Graph and native inspection diary](./log/02-implementing-resumable-optimization.md), [workbench diary](./log/03-workbench-diary.md) and [Typed diary](./log/04-typed-diary.md)
- [JS screenshot](./sources/ui-js-edited.png), [Typed screenshot](./sources/ui-typed-edited.png) and [Chromium results](./sources/ui-verification.txt)
- [Combined gate](./sources/combined.txt) and [workbench suite](./sources/workbench-integrated.txt)

Build the two standalone pages with `npm run build -w apps/workbench -- --typed` and `npm run build -w apps/workbench -- --js`. Open the result in `apps/workbench/dist`. Start with Typed's `constants` and JS's `hot-call`.
