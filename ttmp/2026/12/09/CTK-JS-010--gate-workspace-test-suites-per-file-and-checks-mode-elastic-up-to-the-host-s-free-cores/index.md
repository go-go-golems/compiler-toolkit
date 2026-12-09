---
Title: 'gate: workspace test suites per file and checks mode, elastic up to the host''s free cores'
Ticket: CTK-JS-010
Status: active
Topics:
    - compiler
    - gate
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T15:22:21.697022014-05:00
WhatFor: ""
WhenToUse: ""
---

# gate: workspace test suites per file and checks mode, elastic up to the host's free cores

## Overview

<!-- Provide a brief overview of the ticket, its goals, and current status -->

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- gate
- testing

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

## Why

A workspace's test suite (`test/<ws>`, `.gate.d/10-suites-packages.ts`) is one job with one item: `npm test`, which
type-checks, runs every test file with checks off, then every file again with checks on. Its workers
(`CTK_TEST_JOBS`, `upTo: 8`) are granted once, when the job starts. On 2026-12-09, j2957 (apps/js's tests for PR #50's
checkpoint) got 4 of uu's 16 cores because other jobs were queued at its start, and kept 4 for an estimated 19 minutes
(timeout 20) while uu went idle. The user: "isn't that something that could be split out / parallelized more? most of
uu is idle rn", and "can we elastically go beyond 8? might as well use the max if they are free".

## Scope

- A runner for workspace tests that lists its items (`<mode>/<file>`: each test file in each checks mode the
  workspace's tests use; the mode set is the suite's `expect` keys) and runs only the items in `GATED_ITEMS`, through
  the gate's node-test reporter, so the suite can be elastic while running (`upTo` + `batch` + a lister + records,
  CTK-041's mechanism, as the C corpora use it).
- `upTo` up to what the host can give: at most the number of items (apps/js: 19 files x 2 modes = 38), bounded by the
  host's free cores (uu 16, bling 4); no fixed 8. Grants stay spare capacity only (nobody waiting), and a batched job
  gives workers back between batches.
- Expected counts stay per mode (`checks-off: at(N)`) and mean the same thing as today: the sum over the mode's files.
- The type-check `npm test` runs first moves to the `typecheck/<ws>` suites, which then are no longer pruned when the
  workspace's tests run (plan.ts).
- Applied to apps/js, apps/c and apps/wasm (the long ones) first; every workspace if it is as simple. The planner's
  recorded plans and the scenario snapshot updated as needed.
- Memory: apps/js's whole.test.ts peaks at 2.7 GB; many at once must fit (uu 62 GB, bling 121 GB). Measure and state.

## Done when

- apps/js's tests run as one job per architecture whose workers grow to the free cores while it runs, both modes at
  once; their wall time on idle uu is about their slowest file's (record the measured time and the peak memory).
- The counts per mode equal today's (365 / 364 for apps/js on #50's tree, 218 / 218 for apps/c, …).
- A failing test file names its file and mode in the verdict.
- tools/gate's tests pass (new ones for the runner, the lister, the type-check pruning); the checkpoint passes.

## Links

- `.gate.d/10-suites-packages.ts` (TESTS, the `test/` and `typecheck/` suites), `.gate.d/30-suites-c.ts` (elastic
  corpora), `tools/gate/reporter.ts` (records per `<mode>/<file>`), `tools/gate/docs/config-api.md` (`list`, `upTo`,
  `batch`), `tools/gate/docs/scheduler.md` (grants), `tools/gate/src/plan.ts` (type-check pruning).
