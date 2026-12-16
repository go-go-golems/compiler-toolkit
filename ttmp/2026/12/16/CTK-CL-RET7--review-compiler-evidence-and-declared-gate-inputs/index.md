---
Title: Review compiler evidence and declared Gate inputs
Ticket: CTK-CL-RET7
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Trace declared test inputs from the Git tree through execution and evidence reuse.
LastUpdated: 2026-12-16T03:40:33.50100535-05:00
WhatFor: Prevent a changed ticket script from inheriting a result for the previous program.
WhenToUse: Review a Gate path rule or investigate stale compiler evidence.
---

# Review compiler evidence and declared Gate inputs

Start with [the implementation guide](design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md). An edit to a declared compiler test driver was absent from its scheduler fingerprint. The [controlled experiment](sources/00-probe.txt) isolates the defect. The [historical audit](sources/01-lineage.txt) separates affected CL-017 and CL-021 jobs from the candidate CL-018 results.

- [Implementation diary and commands](log/01-implementation-diary.md)
- [Controlled probe](scripts/00-probe.mjs) and [suite declaration](gate/50-proof.ts)
- [Request projection](scripts/01-project.py) and [consumer check](scripts/01-lineage.mjs)
- [Tasks](tasks.md)
