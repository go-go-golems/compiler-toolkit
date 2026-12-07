---
Title: 'Repository cleanup: wazero removed, spec suites without Go, tools/uu, one benchmark runner'
Ticket: CTK-016
Status: active
Topics:
    - cleanup
    - benchmarks
    - infrastructure
    - webassembly
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T17:16:23.255771186-05:00
WhatFor: ""
WhenToUse: ""
---

# Repository cleanup: wazero removed, spec suites without Go, tools/uu, one benchmark runner

## Overview

The cleanup PR after CTK-006 to CTK-013: wazero leaves the repository (its engines, its Go harnesses, and the Go
module cache the spec suites read from: the spec data is now a pinned download); the uu machine's scripts become
`tools/uu`; one benchmark runner, `tools/bench`, replaces five; the finished tickets are closed and stale counts
fixed. The diary is `log/01-diary-cleanup.md`.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- cleanup
- benchmarks
- infrastructure
- webassembly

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
