---
Title: JavaScript frontend and host execution
Ticket: CTK-JS-RESTRUCTURE-001
Status: active
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
LastUpdated: 2026-12-13T10:32:08.708159058-05:00
WhatFor: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
WhenToUse: "Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03."
---

# JavaScript frontend and host execution

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Split source generation, listing recovery and host execution while maintaining one bytecode program contract.

## Starting point

Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03.

Read [**From source and listings to executable Ign**](design-doc/01-from-source-and-listings-to-executable-ign.md). Review abrupt completion, lexical bindings and the browser import graph together with the module and host tests.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
