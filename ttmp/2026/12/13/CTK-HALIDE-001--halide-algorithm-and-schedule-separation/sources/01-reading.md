---
Title: "Reading notes for Halide algorithm and schedule separation"
Ticket: CTK-HALIDE-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://halide-lang.org/docs/tutorial/lesson_08_scheduling_2.html
    - https://halide-lang.org/index.html
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Halide algorithm and schedule separation

[Halide tutorial, lesson 8](https://halide-lang.org/docs/tutorial/lesson_08_scheduling_2.html)

Lesson 8 compares inline and materialized producers and separates the point of computation from the scope of allocation. The tutorial uses different pixel expressions from the fixed integer sum in this guide.

[Halide publications](https://halide-lang.org/index.html)

To isolate placement, this experiment counts each producer evaluation and live scratch element under a serial schedule. Production Halide can perform additional transformations.

## Evidence from this checkout

Inline, root and strip produced 27, 15 and 21 modeled evaluations. The checked domain was computed once for three plans. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
