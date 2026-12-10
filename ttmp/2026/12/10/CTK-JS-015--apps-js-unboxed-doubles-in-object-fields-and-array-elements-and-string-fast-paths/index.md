---
Title: 'apps/js: unboxed doubles in object fields and array elements, and string fast paths'
Ticket: CTK-JS-015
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
Summary: "Unboxed doubles in fields and elements, known built-ins called directly, string fast paths: design written, build pending approval."
LastUpdated: 2026-12-10T06:27:31.36849192-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: unboxed doubles in object fields and array elements, and string fast paths

## Overview

Unboxed doubles in object fields (owned HeapNumber boxes written in place) and array elements (V8's six fast kinds,
FixedDoubleArray), calls of known built-ins made direct, and string fast paths (search, `+`, number-to-string), for
the kernels CTK-JS-007's timing left furthest from V8 (nbody, arrays, strbuild, strsearch, numstr). Status: design
written (design-doc/01), waiting for the user's answers to its questions; the diary is log/01-diary.md.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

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
