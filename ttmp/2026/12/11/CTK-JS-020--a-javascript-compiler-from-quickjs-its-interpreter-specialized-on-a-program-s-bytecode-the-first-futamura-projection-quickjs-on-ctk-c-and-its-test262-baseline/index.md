---
Title: 'A JavaScript compiler from QuickJS: its interpreter specialized on a program''s bytecode (the first Futamura projection), QuickJS on ctk-c and its test262 baseline'
Ticket: CTK-JS-020
Status: active
Topics:
    - js
    - quickjs
    - compiler
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:07:21.777574615-05:00
WhatFor: ""
WhenToUse: ""
---

# A JavaScript compiler from QuickJS: its interpreter specialized on a program's bytecode (the first Futamura projection), QuickJS on ctk-c and its test262 baseline

## Overview

A JavaScript compiler made of QuickJS's interpreter, compiled by ctk-c and specialized on each function's bytecode
by CTK-045's pass (`specializeMid`): the first Futamura projection. The rest of QuickJS is linked in, so the result runs
all of JavaScript; functions created at run time are interpreted. New workspace `apps/qjs`.

Status: phases A and B are built and measured. Start with the implementation report,
[design-doc/02-implementation-report.md](./design-doc/02-implementation-report.md); the design is
[design-doc/01-intern-guide-quickjs-futamura.md](./design-doc/01-intern-guide-quickjs-futamura.md), corrected where the
build differs. Diaries: `log/03-build-diary.md` (the build), `log/02-guide-diary.md` (the guide), `log/01-diary.md` (a
stopped first run).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- js
- quickjs
- compiler

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design-doc/ - the intern guide
- gate/ - the ticket's gate script (link with `npm run gate -- link <ticket>/gate`)
- log/ - diaries
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts
