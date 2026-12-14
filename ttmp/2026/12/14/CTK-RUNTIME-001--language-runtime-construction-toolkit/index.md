---
Title: Language runtime construction toolkit
Ticket: CTK-RUNTIME-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/design-doc/01-building-and-evaluating-a-composable-compiler-toolkit.md
      Note: Parent program and integration ownership
    - Path: repo://ttmp/2026/12/14/CTK-RUNTIME-001--language-runtime-construction-toolkit/design-doc/01-building-language-runtimes-with-precise-roots-and-explicit-layouts.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Share precise root and runtime construction mechanisms between Scheme and Elixir while preserving language-specific object layouts.
LastUpdated: 2026-12-14T11:11:56.185531115-05:00
WhatFor: Track work and decisions for CTK-RUNTIME-001.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Language runtime construction toolkit

[Building language runtimes with precise roots and explicit layouts](design-doc/01-building-language-runtimes-with-precise-roots-and-explicit-layouts.md)

Share precise root and runtime construction mechanisms between Scheme and Elixir while preserving language-specific object layouts.

## Handoff

Uses CORE root invariants and coordinates ordering with MID. The shared traversal is documented with its Scheme and Elixir callers in sections 4 and 7. [Gate checkpoint](sources/checkpoint.txt) · [Pressure samples](../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/sources/ctk-lang-001.jsonl)

Parent program [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md).



[Implementation tasks](tasks.md) · [Design diary](log/01-design-and-implementation-diary.md) · [Implementation diary](log/02-language-runtime-implementation-diary.md) · [Changelog](changelog.md)
