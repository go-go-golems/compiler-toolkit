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
Summary: "Design (design-doc/01) and build of six follow-ups of CTK-JS-015/016: the IC miss paths' root-stack traffic, polymorphic call targets and inlining in tjs, virtual objects, division by constants in mid, branch chains for combined conditions, and toFixed (already done by CTK-JS-016)."
LastUpdated: 2026-12-10T18:26:47.913470227-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js and shared backends: the follow-ups of CTK-JS-015/016 — out-of-line miss paths, polymorphic calls and inlining, allocation sinking, division by constants, fused branches, toFixed

## Overview

The design is `design-doc/01-…md`; the design agent's diary `log/01-diary.md`; scripts in `scripts/`, their output in
`sources/`. Status: designed; the build runs as three tracks (design §8): A (packages/mid and backend: root stack,
division), B (packages/backend: branch chains), C (apps/js: call targets, tjs inlining, virtual objects).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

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
