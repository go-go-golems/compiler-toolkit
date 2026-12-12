---
Title: Exception-aware specialization in TJS
Ticket: CTK-JS-040
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:23:45.030277624-05:00
WhatFor: ""
WhenToUse: ""
---

# Exception-aware specialization in TJS

A local canonical guard removed 208,764 generic comparisons on six renders. Timed React SSR improved 5.21% incrementally and 21.44% versus ordinary PGO with the selected SSR passes.

- [Implementation report](design-doc/02-guarding-a-string-switch-without-replaying-javascript-effects.md)
- [Design and analysis](design-doc/01-a-guarded-literal-switch-inside-a-function-with-handlers.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.

## Published reports

- [CTK-JS-040 — Guarding a string switch without replaying JavaScript effects](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-040%20-%20Guarding%20a%20string%20switch%20without%20replaying%20JavaScript%20effects.md)
- [CTK-048 — Splitting a protected comparison while preserving its handler](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-048%20-%20Splitting%20a%20protected%20comparison%20while%20preserving%20its%20handler.md)
- [CTK-049 — Which heap facts survive a returning miss](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-049%20-%20Which%20heap%20facts%20survive%20a%20returning%20miss.md)
- [CTK-047 — Closing a private Mid definition before shared consumption](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-047%20-%20Closing%20a%20private%20Mid%20definition%20before%20shared%20consumption.md)
