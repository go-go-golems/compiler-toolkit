---
Title: Executable Elixir frontend
Ticket: CTK-ELIXIR-001
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable.
LastUpdated: 2026-12-13T11:05:06.623925105-05:00
WhatFor: Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable.
WhenToUse: Start with a guarded list sum through Code.string_to_quoted! and keep a normalized fixture usable without a local parser.
---

# Executable Elixir frontend

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable.

## Starting point

Start with a guarded list sum through Code.string_to_quoted! and keep a normalized fixture usable without a local parser.

Read [**From quoted Elixir to ordered pattern matching**](design-doc/01-from-quoted-elixir-to-ordered-pattern-matching.md). Publish the term fixtures, clause semantics, expected failures and source mapping for the runtime, native compiler and UI.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.

## Implementation

[App guide](../../../../../apps/elixir/README.md) · [Demo](../../../../../apps/elixir/examples/demo.ex) · [Reference terms](../../../../../apps/elixir/examples/reference.json) · [Implementation diary](log/02-elixir-frontend-implementation-diary.md)

The frontend and local differential are complete. The workspace suite replays the fixtures without Elixir. To include the live comparison with Elixir and OTP on the machine, link this ticket's `gate` directory and run the diary's local test command. The milestone checkpoint is coordinated in the parent ticket.
