---
Title: 'apps/js: React renderToString compiled, and the first inline caches'
Ticket: CTK-045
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
Summary: "React renderToString compiled: whatever React still needs, then the first inline caches (the start of step 9)."
LastUpdated: 2026-12-08T20:36:58.523274089-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: React renderToString compiled, and the first inline caches

## Overview

React renderToString compiled: whatever React still needs, then the first inline caches (the start of step 9). Timing comes back here, against the interpreter and node.

**Done when:** React renderToString runs compiled, natively, with node's output.

**Depends on:** CTK-043, CTK-044.

**Architecture:** CTK-040 design-doc/01, "Compiling all of ign: the architecture of steps 5 to 7 and the tickets CTK-039 to CTK-045". This ticket's own design document refines its part and is written before its code.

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
