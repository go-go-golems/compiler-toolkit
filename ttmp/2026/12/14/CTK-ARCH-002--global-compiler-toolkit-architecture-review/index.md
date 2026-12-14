---
Title: Global compiler toolkit architecture review
Ticket: CTK-ARCH-002
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/index.ts
      Note: Public toolkit API
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-002--global-compiler-toolkit-architecture-review/design-doc/01-reviewing-the-compiler-toolkit-from-five-research-languages-to-production-backends.md
      Note: Intern guide and review decisions
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-002--global-compiler-toolkit-architecture-review/sources/routes.json
      Note: Three output route observations
ExternalSources: []
Summary: A code and experiment based review of ownership, invalidation and compiler architecture at 6e5cf36.
LastUpdated: 2026-12-14T10:23:48.187663044-05:00
WhatFor: Decide which compiler mechanisms to share and how to check their soundness.
WhenToUse: When onboarding, reviewing a compiler change or considering a toolkit extension.
---

# Global compiler toolkit architecture review

## Reading order

[Read the intern guide](./design-doc/01-reviewing-the-compiler-toolkit-from-five-research-languages-to-production-backends.md) for the architecture at `6e5cf36`. Chapters 2 to 5 trace the system and the five research implementations. Chapter 6 contains edit experiments. Chapters 7 to 9 cover design decisions, a proposed convention for declaring new compilers, a three-output prototype and practical review questions.

The review recommends small named strategies with explicit dependencies. A language can stop at its own executable plan, use a dedicated backend or adopt Mid where its semantics fit. The worked Halide example keeps all three outputs in one graph. No production implementation changed.

## Reproduction and measurements

| Investigation | Script | Recorded output |
|---|---|---|
| Workspace declarations | [Inventory](scripts/01-map.py) | [25 manifests](sources/workspaces.json) |
| Query and equality search | [Policy](scripts/02-policy.mjs) | [Rows and stage counts](sources/policy.json) |
| Typed optimizer | [Prefix replay](scripts/03-prefix.mjs) | [Pass and owner counts](sources/prefix.json) |
| Ordered scanner rules | [Labels](scripts/04-lexer.mjs) | [Token streams](sources/lexer.json) |
| Direct and Mid outputs | [Route declarations](scripts/05-routes.mjs) | [Stage counts and emission](sources/routes.json) |

## Earlier evidence

- [CTK-ARCH-001 measured decisions](../../13/CTK-ARCH-001--architecture-experiments/design-doc/02-measured-decisions-for-lowering-sessions-browser-inspection-and-terms.md)
- [CTK-REPRO-001 integration](../../13/CTK-REPRO-001--compiler-research-reproductions/index.md) and [post-GC probe](../../13/CTK-REPRO-001--compiler-research-reproductions/sources/integration-gc.json)
- [CTK-MK-002 recursive search](../CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren/index.md)
- [CTK-HALIDE-002 scheduling](../CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/index.md) and [paired measurements](../CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/sources/depth-a6cc069.jsonl)

See the [diary](log/01-architecture-review-diary.md), [tasks](tasks.md) and [changelog](changelog.md) for progress and delivery.
