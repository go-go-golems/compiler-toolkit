---
Title: SQL for functions that take seconds
Ticket: CTK-ASK-001
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/ask/README.md
      Note: how to use the engine
ExternalSources:
    - https://arxiv.org/abs/2605.27785
    - https://github.com/hyparam/squirreling
Summary: "A SQL engine for slow functions such as questions to a language model: compiled to WebAssembly that stops at every question, asks only what is needed, and can be saved half way."
LastUpdated: 2026-12-23T20:35:50-05:00
WhatFor: ""
WhenToUse: ""
---

# SQL for functions that take seconds

## Overview

Start with the [design](design-doc/01-a-query-that-can-wait.md). It follows one query from its text to the bytes that are saved when it stops. The [diary](log/01-diary.md) has the order in which things were done, what went wrong, and the measurements. [Tasks](tasks.md) and [changes](changelog.md) are short.

- `scripts/01-compare.ts` runs seven queries in SQLite, in Squirreling and here, and counts calls and time.
- `scripts/02-page.ts` builds a page that runs the engine in the browser, from the sources in `sources/page`.
- `scripts/03-mutants.ts` breaks the engine in twenty ways and checks that the tests notice.
