---
Title: 'apps/js: real npm packages on the ign interpreter, the package ladder and the front end''s gaps'
Ticket: CTK-JS-001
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
Summary: "The package ladder and the front end's gaps."
LastUpdated: 2026-12-08T20:36:58.057092728-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: real npm packages on the ign interpreter, the package ladder and the front end's gaps

## Overview

The package ladder and the front end's gaps. A script downloads pinned npm packages (sha256, cache outside the repository), bundles each with esbuild with a driver, and checks its output against node; a gate suite runs the ladder. node 22.23.5 goes onto the gate hosts so they can capture. The interpreter learns what the ladder needs: literal boilerplates and non-integral numbers recovered from the source, CreateArrayLiteral, handler tables (try/catch/finally), then classes and super, mapped arguments and catch contexts.

**Done when:** The ladder through acorn (ideally React renderToString) runs on the ign interpreter with node's output.

**Depends on:** nothing (runs beside CTK-JS-002).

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
