---
Title: Mid responsibility and dependency audit
Ticket: CTK-046
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: CTK-046 traces compiler responsibilities and measures which applications and backends change together with Mid.
LastUpdated: 2026-12-12T15:49:54.813110351-05:00
WhatFor: ""
WhenToUse: ""
---

# Mid responsibility and dependency audit

Map ownership and actual change coupling at two revisions, then publish the evidence and recommendations. The audit covers this branch and local main.

**Finding** The main barrier to the renderer's string optimization is TJS eligibility. Shared arithmetic, target legalization and call liveness belong in Mid. The broad import surface and the two module descriptions are separate maintenance concerns.

- [Full report and evidence](design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md)
- [History and source inventory](scripts/01-audit.py), [module-load experiment](scripts/02-load.mjs) and [results](sources/)
- [Audit design](design-doc/01-which-compiler-decisions-belong-in-mid.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

## Related designs

Only the audit is complete. Start with [CTK-JS-040](../CTK-JS-040--exception-aware-specialization-in-tjs/index.md) for a bounded experiment. [CTK-048](../CTK-048--control-flow-transformations-with-exceptional-successors/index.md) covers protected control flow, [CTK-049](../CTK-049--effect-and-dataflow-contracts-for-speculation/index.md) covers effects at joins, and [CTK-047](../CTK-047--composable-ir-definitions-and-lowering-boundaries/index.md) covers private definitions.

[Full Obsidian article in go-go-parc](https://github.com/go-go-golems/go-go-parc/blob/689834e0e2c638fe392057e1c4230ed0d0479589/Research/2026/12/12/ARTICLE%20-%20How%20much%20of%20Compiler%20Toolkit%20depends%20on%20Mid.md)
