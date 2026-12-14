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

Read the [integrated manual and results](reference/01-compiler-construction-and-optimization-studies-on-the-integrated-toolkit.md) for the implementation on `ctk-arch/integration`. The individual guides distinguish initial observations at `6e5cf36` from the design decisions made during implementation. Start with CORE for legality, COMPILER for graph declarations or the [pass methodology](../../../../../packages/toolkit/docs/optimization-studies.md) for experiments.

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

## Verification

[Combined checkpoint r6452](sources/combined.log) passed on both hosts with 4,933 scheduled items. The receipt distinguishes shared and previously proven results, allowed C corpus failures and skipped cases. [Typed study summary](sources/typed-study.txt) · [All seven ticket checks](sources/doctor.txt)

## Reading and delivery

The original numbered design guides are separate PDFs under `/ai/2026/12/14/CTK-ARCH-003` in the reMarkable cloud. [Upload receipts](sources/delivery.txt) · [Document audit](scripts/02-check-guides.py) · [Review notes](sources/guide-review.txt)

The repository contains the implementation updates, diaries and experiments. [Executable API examples](scripts/03-run-api-guides.mjs) · [Typed study](scripts/04-typed-corpus.mjs) · [Target order probe](scripts/06-output-order.mjs) · [Gate receipts](sources)
