---
Title: 'apps/js: the library and regular expressions for compiled JavaScript'
Ticket: CTK-044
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
Summary: "The library and regular expressions: a regular-expression engine of our own, RegExp and the string methods that use it, JSON, Map and Set, Symbol."
LastUpdated: 2026-12-08T20:36:58.446139487-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: the library and regular expressions for compiled JavaScript

## Overview

The library and regular expressions: a regular-expression engine of our own, RegExp and the string methods that use it, JSON, Map and Set, Symbol.

**Done when:** ms, cookie, semver, picomatch and acorn run compiled, natively, with node's output.

**Depends on:** CTK-042 (beside CTK-043).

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
