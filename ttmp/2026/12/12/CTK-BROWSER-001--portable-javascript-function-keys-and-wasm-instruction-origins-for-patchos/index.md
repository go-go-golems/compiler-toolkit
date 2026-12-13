---
Title: Portable JavaScript function keys and Wasm instruction origins for PatchOS
Ticket: CTK-BROWSER-001
Status: active
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/browser.ts
      Note: Browser compiler API
    - Path: repo://apps/js/src/program.ts
      Note: Synchronous function keys
    - Path: repo://packages/backend/src/wasm/emit.ts
      Note: Instruction and origin fusion
    - Path: repo://packages/backend/src/wasm/pipeline.ts
      Note: Opt-in contributors
    - Path: repo://packages/backend/src/wasm/structure.ts
      Note: Direct Mid origins
ExternalSources: []
Summary: Land the two PatchOS browser compiler customizations on top of PR 85.
LastUpdated: 2026-12-12T19:17:08.463832095-05:00
WhatFor: ""
WhenToUse: ""
---

# Portable JavaScript function keys and Wasm instruction origins for PatchOS

See the [design and verification plan](design-doc/01-move-browser-build-changes-into-ctk.md), [implementation diary](log/01-implementation-diary.md) and [tasks](tasks.md). The async language proposal is independent.
