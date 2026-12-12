---
Title: Compile regexp literals
Ticket: CTK-JS-025
Status: active
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/regexp-literals.ts
      Note: Generated literal matchers
    - Path: repo://ttmp/2026/12/11/CTK-JS-025--compile-regexp-literals/design-doc/01-compiling-regexp-literals-to-mid.md
      Note: Design and native instruction shares
    - Path: repo://ttmp/2026/12/11/CTK-JS-025--compile-regexp-literals/sources/shares.txt
      Note: Three sequential native profiles summarized
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:08.704048225-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile regexp literals

## Overview

[Design and results](design-doc/01-compiling-regexp-literals-to-mid.md) cover the literal compiler, the 37.87% instruction reduction on semver and the remaining interpreter cost on picomatch. The remote gate and timings remain blocked.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- js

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
