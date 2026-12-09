---
Title: 'apps/js: the object model in compiled code (maps, properties, prototypes, elements, a first library)'
Ticket: CTK-JS-004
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
Summary: "The object model in compiled code: maps and transitions, named properties, prototypes, elements and arrays, the global object; generic property access; a first library (Object."
LastUpdated: 2026-12-08T20:36:58.279413881-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: the object model in compiled code (maps, properties, prototypes, elements, a first library)

## Overview

The object model in compiled code: maps and transitions, named properties, prototypes, elements and arrays, the global object; generic property access; a first library (Object.keys, Array.prototype basics, Math).

**Done when:** The whole corpus compiles; fast-deep-equal runs compiled, natively, with node's output.

**Depends on:** CTK-JS-003.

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
