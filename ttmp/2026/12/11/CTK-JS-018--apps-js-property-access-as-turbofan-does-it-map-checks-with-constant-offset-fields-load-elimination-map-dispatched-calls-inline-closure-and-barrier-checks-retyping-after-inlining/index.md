---
Title: 'apps/js: property access as TurboFan does it — map checks with constant-offset fields, load elimination, map-dispatched calls, inline closure and barrier checks, retyping after inlining'
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "apps/js property access in TurboFan's structure: map checks against run-time map cells with constant-offset fields (R1), load elimination in tjs (R2), map-dispatched polymorphic calls (R3), closure checks and the write barrier inline (R4), retyping after inlining (R5). Built (Track 1: R1-R3, PR #74; Track 2: R4-R5, PR #73), integrated on main as PR #75 and measured: sched 1,619 -> 363, props 865 -> 222, nbody 15,120 -> 8,600 instructions per unit; uu profiled kernels 0.875, programs 0.780; navier-stokes regresses (allocation in array loops). R6 (backend spills and moves) is a later ticket."
LastUpdated: 2026-12-11T14:08:30.328392528-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: property access as TurboFan does it — map checks with constant-offset fields, load elimination, map-dispatched calls, inline closure and barrier checks, retyping after inlining

## Overview

CTK-JS-017's V8 comparison (analysis/01) found that the remaining gap on sched, props and nbody is the property access
itself. This ticket gives apps/js TurboFan's structure for it, recommendations R1–R5 of that report, grouped at the
user's request ("ok, create it and design agent", 2026-12-11); R6, the backend's spills and moves, is a later ticket.

- Design: [design-doc/01-property-access-as-turbofan-does-it.md](./design-doc/01-property-access-as-turbofan-does-it.md)
- Design diary: [log/01-design-diary.md](./log/01-design-diary.md)
- Build diaries: [log/02-track-1-build-diary.md](./log/02-track-1-build-diary.md) (R1-R3, PR #74),
  [log/03-track-2-diary.md](./log/03-track-2-diary.md) (R4, R5, PR #73)
- Integration diary: [log/04-integration-diary.md](./log/04-integration-diary.md): the full verdict, the timing
  (`sources/integration/timing/`: uu-kernels.md, uu-programs.md, bling-kernels.md, bling-programs.md, gc-counts.md),
  React's compile (`sources/integration/compile-time/ct-compare.md`), the laptop counts; scripts `scripts/i-01`-`i-04`
- Evidence: `sources/03-access-counts.txt`, `sources/04-r2-simulate.txt`, `sources/05-closures-count.txt`,
  `sources/adversarial/` (programs, V8's deopts and dependencies, the apps/js baseline); scripts `scripts/01`–`05`.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active** (built, integrated and measured; open: navier-stokes/nbody allocation, props's remaining check, R6)

## Topics

- compiler
- javascript
- performance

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
