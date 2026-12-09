---
Title: 'apps/js: a baseline compiler for every function, on numbers (tagged values, generic ops, speculate nothing)'
Ticket: CTK-JS-002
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
Summary: "The baseline compiler's foundation: the tagged representation in tjs, the generic ops, the speculate-nothing policy and its lowering to rtq builtins; the calling convention for compiled JavaScript functions; mixed execution with the interpreter for numbers, booleans, undefined and null."
LastUpdated: 2026-12-08T20:36:58.129458144-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: a baseline compiler for every function, on numbers (tagged values, generic ops, speculate nothing)

## Overview

The baseline compiler's foundation: the tagged representation in tjs, the generic ops, the speculate-nothing policy and its lowering to rtq builtins; the calling convention for compiled JavaScript functions; mixed execution with the interpreter for numbers, booleans, undefined and null.

**Done when:** Every function of every numbers-only corpus program compiles, natively and to Wasm, with node's output.

**Depends on:** nothing (runs beside CTK-JS-001).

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
