---
Title: When a project needs its own IR definition
Ticket: CTK-047
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/ir.ts
      Note: Definition ownership and extension semantics
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:31:49.242015623-05:00
WhatFor: ""
WhenToUse: ""
---

# When a project needs its own IR definition

## Decision and supported inputs

Determine whether a new project operation needs to exist in a Mid module. Compare three representations for a bounded transformation with a known signature and effects. Use the existing enumeration experiment as a reference. Require a second independently motivated consumer before generalizing anything.

## Existing route

Read `apps/js/src/ssr-ir.ts`, `ssr-mid.ts` and `ssr-intrinsic.ts` together with `packages/mid/src/ir.ts` and `packages/backend/src/compile.ts`. A local graph describes semantic relationships, a private definition from `createMid()` permits temporary operations, and a direct call can already name a known implementation. Review `packages/backend/test/local-mid.test.ts` before proposing new machinery.

## Candidate implementation and alternatives

For one known call, resolve the target and check the signature in the original module. For a relation across operations, extract only those values, keep their source origins, verify the relation and project back into the original definition. This avoids transferring ownership of a whole module. Choose a private definition only if a transformation needs to inspect real Mid operations and a local graph obscures their effects.

```text
establish input operation and original effect
construct candidate representation
verify SSA and domain postconditions
consume every temporary operation
check surviving types, effects, roots and origins
hand the actual module definition to the selected consumer
```

TypeScript compatibility cannot establish object identity. A selector built against the singleton can reject an equivalent private definition. Inventory each factory that assumes the singleton, including serialization and optional targets, before changing a shared boundary. Inspect which new operations receive poison propagation or effect checks and which require an explicit implementation.

## Validation and stop condition

Compare observable behavior and explain failure when an operation survives projection. Construct an ordinary and a private module in one process and confirm isolation. Compare the code paths and changes required in shared consumers. Reuse the existing lowering if it suffices. No plugin registry, CLI mode or production target migration is implied.

## Evidence from CTK-046

Section 7 of CTK-046 traces the existing private definition from creation to selection. Reuse the check in `packages/toolkit/src/lower.ts:50`. The x64 and AArch64 selectors already receive `ir.ir` at `packages/backend/src/compile.ts:124`. A repeat of that fix would add no evidence. Start at the first real consumer still binding the wrong definition and record which behavior would differ with an ordinary call or a local graph.
