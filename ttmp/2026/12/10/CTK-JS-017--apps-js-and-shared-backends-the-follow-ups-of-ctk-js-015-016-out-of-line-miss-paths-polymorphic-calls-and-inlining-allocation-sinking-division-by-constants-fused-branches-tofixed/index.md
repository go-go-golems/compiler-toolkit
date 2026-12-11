---
Title: 'apps/js and shared backends: the follow-ups of CTK-JS-015/016 — out-of-line miss paths, polymorphic calls and inlining, allocation sinking, division by constants, fused branches, toFixed'
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Six follow-ups of CTK-JS-015/016, built in three tracks and merged together as PR #67 (main 874cfa6): the precise root stack without per-call zeros and division by constants (A, #64), branch chains for combined conditions (B, #62), polymorphic direct calls, tjs inlining and virtual objects (C, #66). Full integrate verdict r3883 PASS; JS kernels ours-pgo 0.90 on uu; acorn-parse's profiled build 2.4x slower, unexplained."
LastUpdated: 2026-12-11T18:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js and shared backends: the follow-ups of CTK-JS-015/016 — out-of-line miss paths, polymorphic calls and inlining, allocation sinking, division by constants, fused branches, toFixed

## Overview

The design is `design-doc/01-…md`; the design agent's diary `log/01-diary.md`; scripts in `scripts/`, their output in
`sources/`. The build ran as three tracks (design §8): A (packages/mid and backend: root stack, division; PR #64,
diary log/02), B (packages/backend: branch chains; PR #62, log/03), C (apps/js: call targets, tjs inlining, virtual
objects; PR #66, log/04 and log/05). The V8 comparison (analysis/01, log/06) is on branch `ctk-js-017/v8-compare`.

The parts and CTK-JS-016's bench-js-programs fix (#65) were merged together as PR #67 (main 874cfa6) and tested once,
in full: `integrate` r3883 PASS on x86-64 and AArch64, the real-world C programs included (log/07, the integration
diary). Timing before 80a7cd2 → after 874cfa6 (`sources/integration/`): JS kernels, geometric mean after ÷ before,
ours-pgo 0.901 on uu and 0.958 on bling (props 0.65, closures 0.71, numstr 0.81, nbody 0.85, sched 0.85 on uu); the
real programs ours 0.979, ours-pgo 1.031, ours-pgo-wasm 1.332, with acorn-parse's profiled builds 2.4–2.5× slower
(unexplained, arriving with Track C's merge); C unchanged (0.988, 0.991); React's compile 15 % fewer values and a 23 %
smaller `.so`. Open: the acorn-parse regression, the division rule on Wasm, PR #68 (Q4), and the property-access work
the V8 comparison points to (CTK-JS-018).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**: built, merged (PR #67) and verified (r3883); follow-ups in tasks.md

## Topics

- compiler
- javascript
- performance
- backend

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
