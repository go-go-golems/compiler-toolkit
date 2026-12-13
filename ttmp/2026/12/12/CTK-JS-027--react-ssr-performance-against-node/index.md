---
Title: React SSR performance against Node
Ticket: CTK-JS-027
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Measured costs and implementation guidance for the React SSR property loops."
LastUpdated: 2026-12-12T11:35:00.346614675-05:00
WhatFor: ""
WhenToUse: ""
---

# React SSR performance against Node

## Start here

[Native profiles and compiler decisions](design-doc/02-from-native-hotspots-to-compiler-decisions.md) · [Interactive hotspot breakdown](sources/hotspots.html)

[Read the implementation guide](design-doc/01-why-react-ssr-costs-more-than-node-and-how-to-improve-it.md) for the Node comparison, two annotated compiler graphs and a measured first patch. The isolated final-holder filter reduced six-render instruction count by 20.94%. The production compiler is unchanged.

- [Graph dependencies](sources/graphs.txt) and [one-render exits](sources/exits.txt)
- [Enumeration experiment](sources/costs.tsv) and [string-key experiment](sources/keyed.tsv)
- [Investigation diary](log/01-diary.md), [tasks](tasks.md) and [changelog](changelog.md)
