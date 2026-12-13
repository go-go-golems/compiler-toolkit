---
Title: Initialize JavaScript child arrays with guarded indexed stores
Ticket: CTK-JS-048
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/01-filling-short-holey-arrays-without-skipping-inherited-setters.md
      Note: Design
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md
      Note: Timing, profiling and follow-up evidence
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/log/01-diary.md
      Note: Investigation and decisions
ExternalSources: []
Summary: Guarded initialization of holey arrays and matched render costs.
LastUpdated: 2026-12-12T21:33:37.194876522-05:00
WhatFor: Reduce work in ordinary JavaScript indexed assignment.
WhenToUse: When assessing array stores or comparing SSR builds with Node.
---

# Initialize JavaScript child arrays with guarded indexed stores

This ticket follows the React child-array assignment from the keyed-store miss to the backing store. It also establishes the next native rendering baseline after 045–049.

- [Design](design-doc/01-filling-short-holey-arrays-without-skipping-inherited-setters.md)
- [Timing and native costs](design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

## Result

CTK SSR took 743.73 ms for 200 renders against 350.38 ms for Node in the first comparison without flagged workload samples. Including all requests in the median gives 745.48 ms against 376.49 ms. At the child store, instructions per helper call fell from 502 to 287. The ticket includes the raw [timing](sources/js048-remeasure-3.json), [executable comparison](sources/proof.json), [self costs](sources/self.tsv) and [site attribution](sources/sites.tsv).
