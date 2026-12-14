---
Title: Composable compiler architecture
Ticket: CTK-ARCH-003
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/index.ts
      Note: Public API surface
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/design-doc/01-building-and-evaluating-a-composable-compiler-toolkit.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Coordinate the six migrations and evaluate whether a compiler can share infrastructure without surrendering its own execution model.
LastUpdated: 2026-12-14T11:11:47.951115265-05:00
WhatFor: Track work and decisions for CTK-ARCH-003.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Composable compiler architecture

[Building and evaluating a composable compiler toolkit](design-doc/01-building-and-evaluating-a-composable-compiler-toolkit.md)

Coordinate the six migrations and evaluate whether a compiler can share infrastructure without surrendering its own execution model.

## Handoff

Coordinates the other six tickets. Start with the audit. The guide describes the design at `6e5cf36`. Implementation is open. Check the live branch and record decisions that replace a proposed interface.

| Ticket | Implementation area |
|---|---|
| [CTK-CORE-001](../CTK-CORE-001--compiler-soundness-and-responsibility-audit/index.md) | [Compiler soundness and responsibility audit](../CTK-CORE-001--compiler-soundness-and-responsibility-audit/design-doc/01-protecting-program-meaning-across-shared-compiler-operations.md) |
| [CTK-COMPILER-001](../CTK-COMPILER-001--declarative-compiler-construction/index.md) | [Declarative compiler construction](../CTK-COMPILER-001--declarative-compiler-construction/design-doc/01-declaring-compiler-routes-from-source-to-independent-outputs.md) |
| [CTK-MID-002](../CTK-MID-002--composable-mid-optimization-and-backend-preparation/index.md) | [Composable Mid optimization and backend preparation](../CTK-MID-002--composable-mid-optimization-and-backend-preparation/design-doc/01-making-mid-optimization-editable-without-changing-its-assumptions.md) |
| [CTK-RUNTIME-001](../CTK-RUNTIME-001--language-runtime-construction-toolkit/index.md) | [Language runtime construction toolkit](../CTK-RUNTIME-001--language-runtime-construction-toolkit/design-doc/01-building-language-runtimes-with-precise-roots-and-explicit-layouts.md) |
| [CTK-LANG-001](../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/index.md) | [Migrate Scheme Elixir and Common Lisp](../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/design-doc/01-moving-three-language-compilers-onto-shared-facilities.md) |
| [CTK-LAB-002](../CTK-LAB-002--universal-compiler-workbench/index.md) | [Universal compiler workbench](../CTK-LAB-002--universal-compiler-workbench/design-doc/01-inspecting-and-comparing-compiler-strategies-in-the-workbench.md) |

[Prior architecture review](../CTK-ARCH-002--global-compiler-toolkit-architecture-review/index.md)

[Inspection script](scripts/01-inspection.mjs) · [Inspection observations](sources/inspection.json)

[Implementation tasks](tasks.md) · [Diary](log/01-design-and-implementation-diary.md) · [Changelog](changelog.md)

## Reading and delivery

The numbered guides are separate PDFs under `/ai/2026/12/14/CTK-ARCH-003` in the reMarkable cloud. [Upload receipts](sources/delivery.txt) · [Document audit](scripts/02-check-guides.py) · [Review notes](sources/guide-review.txt)

The 31 implementation tasks stay open. The observed behavior comes from the reference revision and the ticket probes. Proposed API shapes can change as the first consumers are migrated.
