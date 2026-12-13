---
Title: Measure language coverage against pinned upstream suites
Ticket: CTK-COVERAGE-001
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:54:30.93346436-05:00
WhatFor: ""
WhenToUse: ""
---

# Measure language coverage against pinned upstream suites

## Overview

Track each language profile against its semantic reference and pinned test corpus. The first [inventory](sources/ansi-registry.json) records 21,829 registered Common Lisp cases. Of those, 24 have manually translated CTK forms.

## Key Links

- [Offline references and restore command](sources/SPECS.md)

- [Design and reference map](design-doc/01-from-upstream-inventories-to-compiler-conformance.md)
- [Investigation diary](log/01-coverage-implementation-diary.md)

## Status

Current status: **active**

## Topics

- testing
- tooling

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
