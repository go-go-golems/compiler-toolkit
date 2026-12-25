---
Title: Prolog goals that wait for a value
Ticket: CTK-PROLOG-005
Status: complete
Topics:
    - prolog
    - compiler
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/compile.ts
      Note: The test behind heads and goals in line, and the functions that go on
    - Path: repo://apps/prolog/src/wait.ts
      Note: Variables with goals, going back, woken goals
    - Path: repo://apps/prolog/test/wait.test.ts
      Note: The tests
    - Path: repo://apps/prolog/test/waiting.ts
      Note: Random programs beside the textbook
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-24T19:05:43.290625185-05:00
WhatFor: ""
WhenToUse: ""
---

# Prolog goals that wait for a value

## Overview

With `freeze/2`, `dif/2` and `when/2` a goal waits until a variable has a value, and runs before the next cut. Package P8 of CTK-LOGIC-002. Start with the design guide in `design-doc/`.

## Key Links

- [Design guide](./design-doc/01-goals-that-wait-design-and-implementation-guide.md), as built
- [Diary](./log/01-diary.md)
- [Planted mistakes](./sources/04-planted-mistakes.txt), [times on uu](./sources/prolog-005-waiting.md), [`dif/2` on long terms](./sources/03-many-dif.txt)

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
