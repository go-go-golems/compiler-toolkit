---
Title: Gate core and evidence
Ticket: CTK-GATE-CORE-001
Status: active
Topics:
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Capture one Git tree, preserve input identity, separate work policy and assemble accepted evidence.
LastUpdated: 2026-12-13T17:37:48.954293819-05:00
WhatFor: Implementation and review in tools/gate.
WhenToUse: Start here before changing selection, submission, reuse or the host executor.
---

# Gate core and evidence

## Overview

See the [implementation guide](design-doc/01-intern-design-and-implementation-guide.md) and [diary](log/01-implementation-diary.md).

Capture one Git tree, preserve input identity, separate work policy and assemble accepted evidence. Start here before changing selection, submission, reuse or the host executor.

## Reading order

1. Trace `treeInfo` through planning and remote publication in the guide.
2. Read the regression cases in `tools/gate/test/cache.test.ts` and `scheduler.test.ts`.
3. Read the diary for the local executor recovery issue found during implementation.
4. Continue to [Gate progress and judgment](../CTK-GATE-FEEDBACK-001--gate-progress-and-judgment/index.md).

[Tasks](tasks.md) · [Changelog](changelog.md)
