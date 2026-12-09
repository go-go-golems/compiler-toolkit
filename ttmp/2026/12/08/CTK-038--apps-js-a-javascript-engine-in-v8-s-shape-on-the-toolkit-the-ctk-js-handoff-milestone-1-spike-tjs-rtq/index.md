---
Title: 'apps/js: a JavaScript engine in V8''s shape on the toolkit; the ctk-js handoff (milestone 1 spike, tjs, rtq)'
Ticket: CTK-038
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/sources/ctk-js-handoff/README.md
      Note: The handoff's work order (Phase A, Phase B, report back)
    - Path: repo://ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/sources/ctk-js-handoff/ctk-js-milestone-1-spike.patch
      Note: The apps/js spike against 6e334e7
    - Path: repo://ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/sources/ctk-js-handoff/docs/01-milestone-1-guide.md
      Note: Milestone 1 design and the 14-step roadmap
    - Path: repo://ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/sources/ctk-js-handoff/docs/02-tjs-typed-js-ir-step-3.md
      Note: tjs, the typed IR of step 3
    - Path: repo://ttmp/2026/12/08/CTK-038--apps-js-a-javascript-engine-in-v8-s-shape-on-the-toolkit-the-ctk-js-handoff-milestone-1-spike-tjs-rtq/sources/ctk-js-handoff/docs/03-rtq-runtime-language-step-4.md
      Note: rtq, the runtime language of step 4
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T17:12:02.009613448-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: a JavaScript engine in V8's shape on the toolkit; the ctk-js handoff (milestone 1 spike, tjs, rtq)

## Overview

`apps/js` is a proposed JavaScript engine on the toolkit, in V8's shape: it imports the Ignition bytecode node 22
prints, interprets it through ign's evals, and compiles integer-only functions through tjs and mid to Wasm and native
code. It reached this repository as a handoff zip (`~/Downloads/ctk-js-handoff.zip`, copied to
`sources/ctk-js-handoff/`): a spike patch against `6e334e7`, three design documents, and a two-phase work order.

Status: studied, not started. The summary is [analysis/01](analysis/01-what-the-ctk-js-handoff-is.md); the diary is
[log/01](log/01-diary.md). The patch has not been applied or run.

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
