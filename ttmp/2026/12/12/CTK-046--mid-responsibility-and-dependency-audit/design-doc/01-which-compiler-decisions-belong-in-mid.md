---
Title: Which compiler decisions belong in Mid
Ticket: CTK-046
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/index.ts
      Note: Surface exposed to consumers
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:31:42.183770791-05:00
WhatFor: ""
WhenToUse: ""
---

# Which compiler decisions belong in Mid

## Question and supported inputs

Which decisions currently force two compiler components to change together? Audit the tracked TypeScript under apps and packages in this worktree at `4b86034` and local main at `557aa51`. Use the history since Mid's extraction (`a3b80b4`). Identify nonstandard source roots separately. The population excludes tests, generated benchmark directories, vendored data and ticket prototypes unless explicitly identified. Inspect the implementation behind the measured edges.

## Procedure

1. Inventory semantic owners and consumers. Distinguish the toolkit's graph model, a Mid definition, a particular module instance, module metadata, optimization services and target contracts.
2. Measure changes to the package, the definition and its consumers independently. Inspect representative diffs. Counting exported operations alone cannot tell whether an edit propagates.
3. Observe the modules loaded through existing entry points. Compare a focused import with the full public root, without changing published APIs. Count loaded files, not time.
4. Follow one private IR extension, one real shared operation, Wasm and JavaScript exception paths, and at least one client that avoids Mid. Identify a negative control for any claim about coupling.
5. State what should stay shared, what can become optional, and what evidence would justify moving code. Publish the complete findings in go-go-parc.

## Decision rule

The cheapest response is to keep today's package and improve documentation. Recommend code movement only for an identified dependency or correctness obligation. A new generic API needs two consumers with the same contract. The four neighboring designs are pending. This audit changes no production code.
