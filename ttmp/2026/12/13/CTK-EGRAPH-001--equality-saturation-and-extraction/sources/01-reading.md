---
Title: "Reading notes for Equality saturation and extraction"
Ticket: CTK-EGRAPH-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://egraphs-good.github.io/egg/egg/tutorials/_01_background/index.html
    - https://arxiv.org/abs/2004.03082
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Equality saturation and extraction

[egg background](https://egraphs-good.github.io/egg/egg/tutorials/_01_background/index.html)

The background tutorial describes equality classes, congruence and restoring invariants before querying the graph. A child merge can change the identity of a parent expression.

[egg, Fast and Extensible Equality Saturation](https://arxiv.org/abs/2004.03082)

The paper studies efficient rebuilding and analyses. The proposed full scan establishes a correctness baseline for this experiment without making the paper’s performance claims.

## Evidence from this checkout

Greedy strength reduction first left two shifts. Factoring first left one. Both returned 42. The public toolkit has no installed tk.std.saturate. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
