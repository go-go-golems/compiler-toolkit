---
Title: Prolog tables of answers
Ticket: CTK-PROLOG-004
Status: complete
Topics:
    - prolog
    - compiler
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-24T19:05:39.76717539-05:00
WhatFor: ""
WhenToUse: ""
---

# Prolog tables of answers

## Overview

Predicates with the directive `table` keep their answers: a question that is asked again while it is answered waits for them, so programs like `path/2` end in every order of their goals and on every graph. Package P9 of CTK-LOGIC-002. Start with the design guide in `design-doc/`.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- prolog
- compiler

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
