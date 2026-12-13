---
Title: React SSR baseline after property iteration
Ticket: CTK-JS-043
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: React SSR after CTK-JS-042 takes 2.099 times the adjusted Node runtime with the optional passes.
LastUpdated: 2026-12-12T19:49:09.836621966-05:00
WhatFor: ""
WhenToUse: ""
---

# React SSR baseline after property iteration

The 200-render baseline is [request r4779](sources/js043-remeasure-1.json). Node took 385.209 ms, the standard profiled compiler took 1,383.273 ms and the optional SSR build took 808.598 ms after startup adjustment. Use the earlier r4774 for build and memory evidence only. Its timing was noisy.

- [Measurement report](design-doc/01-react-ssr-runtime-compiler-cost-and-memory-after-ctk-js-042.md)
- [Diary](log/01-diary.md), [tasks](tasks.md) and [changelog](changelog.md)
- [Timing script](scripts/02-timing.sh) and [temporary benchmark changes](scripts/01-baseline.patch)
