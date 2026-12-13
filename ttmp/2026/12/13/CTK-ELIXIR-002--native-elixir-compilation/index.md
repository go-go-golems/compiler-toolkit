---
Title: Native Elixir compilation
Ticket: CTK-ELIXIR-002
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
LastUpdated: 2026-12-13T10:32:25.152167849-05:00
WhatFor: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
WhenToUse: "Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum."
---

# Native Elixir compilation

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots.

## Starting point

Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum.

Read [**Terms calls and collection in compiled Elixir**](design-doc/01-terms-calls-and-collection-in-compiled-elixir.md). Demonstrate equivalent values, failures and tail behavior before reporting allocation, code size and throughput changes.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
