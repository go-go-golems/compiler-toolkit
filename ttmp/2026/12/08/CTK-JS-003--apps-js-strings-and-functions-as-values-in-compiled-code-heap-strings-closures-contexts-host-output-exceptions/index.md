---
Title: 'apps/js: strings and functions as values in compiled code (heap strings, closures, contexts, host output, exceptions)'
Ticket: CTK-JS-003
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
Summary: "Strings and functions as values in compiled code: heap strings, string builtins, number-to-string; closures, contexts and function values called through the function table; the host output interface (console."
LastUpdated: 2026-12-08T20:36:58.203907058-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: strings and functions as values in compiled code (heap strings, closures, contexts, host output, exceptions)

## Overview

Strings and functions as values in compiled code: heap strings, string builtins, number-to-string; closures, contexts and function values called through the function table; the host output interface (console.log); exceptions in compiled code; whole programs compiled.

**Done when:** The corpus programs with strings and closures compile completely, natively and to Wasm, with node's output.

**Depends on:** CTK-JS-002.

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
