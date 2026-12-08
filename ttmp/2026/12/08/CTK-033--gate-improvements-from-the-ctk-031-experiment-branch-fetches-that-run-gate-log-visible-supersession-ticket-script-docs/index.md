---
Title: 'gate improvements from the CTK-031 experiment: branch fetches that run, gate log, visible supersession, ticket-script docs, …'
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The gate backlog from the CTK-031 experiment: 18 improvements ranked by evidence, the isolation gaps as design questions."
LastUpdated: 2026-12-08T04:58:47.197769138-05:00
WhatFor: ""
WhenToUse: ""
---

# gate improvements from the CTK-031 experiment: branch fetches that run, gate log, visible supersession, ticket-script docs, …

## Overview

CTK-031 ran four coding agents against the shared gate server at once, to find where the gate (`tools/gate`, gated,
`.gate.d/`) fails its users. This ticket ranks every improvement that experiment's evidence supports, with the
verified cause, the proposed interface, the test and the size of each:
[design-doc/01](design-doc/01-gate-improvements-ranked-by-the-ctk-031-evidence.md). The first three: a branch's own
fetch runs instead of making its suite unrunnable (B1); `gate log` for a failing job's log (C1); supersession announced
at submit (C2). The experiment's results are CTK-031 `design-doc/02` on `ctk-031/experiment`. No code is changed here;
the work is in [tasks.md](./tasks.md), in rank order. Diary: [log/01](log/01-diary-improvement-plan.md).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- gate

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
