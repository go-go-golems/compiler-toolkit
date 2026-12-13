---
Title: Profile the remaining React SSR gap against Node
Ticket: CTK-JS-044
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/design-doc/01-where-react-ssr-spends-time-and-which-compiler-change-to-try-next.md
      Note: Findings and proposed CTK-JS-045 scope
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/log/01-diary.md
      Note: Capture and analysis record
ExternalSources: []
Summary: The optimized renderer took 2.099 times Node’s adjusted time. The next target is three repeated array element definitions in retryNode.
LastUpdated: 2026-12-12T20:17:13.235617918-05:00
WhatFor: Locate remaining React SSR costs using perf, Callgrind and trace-repl.
WhenToUse: When planning the next JS frontend optimization.
---

# Profile the remaining React SSR gap against Node

## Scope

Identify the next compiler experiment after CTK-JS-043 using one matched React SSR workload. This investigation changes no compiler or runtime code.

- [Report and proposal](design-doc/01-where-react-ssr-spends-time-and-which-compiler-change-to-try-next.md)
- [Investigation diary](log/01-diary.md)
- [Capture and analysis scripts](scripts/) and [compact evidence](sources/)
- [Tasks](tasks.md) and [changelog](changelog.md)
