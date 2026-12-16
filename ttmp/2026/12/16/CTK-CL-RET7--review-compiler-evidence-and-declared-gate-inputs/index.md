---
Title: Review compiler evidence and declared Gate inputs
Ticket: CTK-CL-RET7
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/gate/cache.ts
      Note: Index the complete Git tree
    - Path: repo://tools/gate/inputs.ts
      Note: Resolve one declaration for selection, copy and hashing
    - Path: repo://tools/gate/select.ts
      Note: Retain individually declared ticket inputs
    - Path: repo://tools/gate/src/cli.ts
      Note: Recognize which nearby proofs can still apply
    - Path: repo://tools/gate/test/cache.test.ts
      Note: Regressions for additions, edits, exclusions and deletion
ExternalSources: []
Summary: Trace declared test inputs from the Git tree through execution and evidence reuse.
LastUpdated: 2026-12-16T04:39:23.366486671-05:00
WhatFor: Prevent a changed ticket script from inheriting a result for the previous program.
WhenToUse: Review a Gate path rule or investigate stale compiler evidence.
---

# Review compiler evidence and declared Gate inputs

Start with [the implementation guide](design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md). An edit to a declared compiler test driver was absent from its scheduler fingerprint. The [controlled experiment](sources/00-probe.txt) isolates the defect. The [historical audit](sources/01-lineage.txt) separates affected CL-017 and CL-021 jobs from the candidate CL-018 results.

- [Implementation diary and commands](log/01-implementation-diary.md)
- [Controlled probe](scripts/00-probe.mjs) and [suite declaration](gate/50-proof.ts)
- [Request projection](scripts/01-project.py) and [consumer check](scripts/01-lineage.mjs)
- [Tasks](tasks.md)
