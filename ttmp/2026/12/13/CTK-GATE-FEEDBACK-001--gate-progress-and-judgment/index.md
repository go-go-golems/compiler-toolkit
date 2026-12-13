---
Title: Gate progress and judgment
Ticket: CTK-GATE-FEEDBACK-001
Status: active
Topics:
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Distinguish live reports, settled findings and the historical submitted verdict.
LastUpdated: 2026-12-13T17:37:49.023435407-05:00
WhatFor: Implementation and review in tools/gate.
WhenToUse: Use this when reading a progress line, changing the evaluator or querying gate.db.
---

# Gate progress and judgment

## Overview

See the [implementation guide](design-doc/01-intern-design-and-implementation-guide.md) and [diary](log/01-implementation-diary.md).

Distinguish live reports, settled findings and the historical submitted verdict. Use this when reading a progress line, changing the evaluator or querying gate.db.

## Reading order

Start with [Gate core and evidence](../CTK-GATE-CORE-001--gate-core-and-evidence/index.md). The historical study is CTK-GATE-TRACE-001 in the original checkout. Both guides include the cases needed for review.

- [Compare raw and submitted verdicts](scripts/01-compare-judgments.sql) on a schema 5 snapshot with `npm run -s gate -- db "$(cat PATH/01-compare-judgments.sql)" --file FILE`.
- [Ticket architecture settings](gate/80-gate-architectures.ts) exercise both shared executors. The diary gives the commands and results.

[Tasks](tasks.md) · [Changelog](changelog.md)
