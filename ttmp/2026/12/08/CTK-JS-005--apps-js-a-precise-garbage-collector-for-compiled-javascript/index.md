---
Title: 'apps/js: a precise garbage collector for compiled JavaScript'
Ticket: CTK-JS-005
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A precise garbage collector for compiled JavaScript, written in rtq, with roots through mid's gcroots on Wasm and native code."
LastUpdated: 2026-12-08T20:36:58.361345088-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: a precise garbage collector for compiled JavaScript

## Overview

A precise garbage collector for compiled JavaScript, written in rtq, with roots through mid's gcroots on Wasm and native code.

**Done when:** Every compiled program gives node's output with a collection forced at every allocation.

**Depends on:** CTK-JS-004 (beside CTK-JS-006).

**Architecture:** CTK-JS-002 design-doc/01, "Compiling all of ign: the architecture of steps 5 to 7 and the tickets CTK-JS-001 to CTK-JS-007". This ticket's own design document refines its part and is written before its code.

**Measure:** coverage (packages and programs that run; functions and calls compiled). No timing for this work until significantly bigger packages run (the user, 2026-12-08).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- typescript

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
