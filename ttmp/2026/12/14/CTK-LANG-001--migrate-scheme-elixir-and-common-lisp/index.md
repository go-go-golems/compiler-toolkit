---
Title: Migrate Scheme Elixir and Common Lisp
Ticket: CTK-LANG-001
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
    - Path: repo://ttmp/2026/12/14/CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/design-doc/01-moving-three-language-compilers-onto-shared-facilities.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Migrate three language entry points with explicit stage ownership and preserve their existing language observations.
LastUpdated: 2026-12-14T11:11:57.461972027-05:00
WhatFor: Track work and decisions for CTK-LANG-001.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Migrate Scheme Elixir and Common Lisp

[Moving three language compilers onto shared facilities](design-doc/01-moving-three-language-compilers-onto-shared-facilities.md)

Migrate three language entry points with explicit stage ownership and preserve their existing language observations.

## Handoff

Consumes COMPILER declarations, MID policies and RUNTIME helpers. Supplies concrete endpoints to LAB. The guide describes the design at `6e5cf36`. Implementation is open. Check the live branch and record decisions that replace a proposed interface.

Parent program [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md).



[Implementation tasks](tasks.md) · [Diary](log/01-design-and-implementation-diary.md) · [Changelog](changelog.md)
