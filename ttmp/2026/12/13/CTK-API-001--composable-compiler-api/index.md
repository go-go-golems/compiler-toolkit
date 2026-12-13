---
Title: Composable compiler API
Ticket: CTK-API-001
Status: active
Topics:
    - tooling
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
LastUpdated: 2026-12-13T10:32:16.653007399-05:00
WhatFor: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
WhenToUse: "Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names."
---

# Composable compiler API

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI.

## Starting point

Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names.

Read [**Definitions sessions parameters and documentation**](design-doc/01-definitions-sessions-parameters-and-documentation.md). Review stage invalidation, mutable artifact ownership, public type inference and behavior when no UI is present.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
