---
Title: Mid program construction and execution
Ticket: CTK-MID-001
Status: active
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
LastUpdated: 2026-12-13T10:32:20.381578886-05:00
WhatFor: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
WhenToUse: "Follow one imported function and one exported function from RuntimeModule.finish through removeDeadFunctions and compileNative."
---

# Mid program construction and execution

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Give compilers one Mid program artifact and move common execution services out of the Wasm frontend.

## Starting point

Follow one imported function and one exported function from RuntimeModule.finish through removeDeadFunctions and compileNative.

Read [**Building and running Mid programs across frontends**](design-doc/01-building-and-running-mid-programs-across-frontends.md). Check index consistency after renumbering, host isolation and browser-safe imports across C, Wasm, JS, QuickJS and tooling.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
