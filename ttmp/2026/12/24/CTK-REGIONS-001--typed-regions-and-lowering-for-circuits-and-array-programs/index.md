---
Title: Typed regions and lowering for circuits and array programs
Ticket: CTK-REGIONS-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: One lowering and one set of passes for circuits and typed loop bodies.
LastUpdated: 2026-12-24T10:27:54.833744-05:00
WhatFor: ""
WhenToUse: ""
---

# Typed regions and lowering for circuits and array programs

## Overview

A circuit can have branches and phi inputs. An array reduction can have a loop body with a local index.
Both must preserve the meaning of references when a lowering copies or expands an operation.
The implementation on `ctk/regions-001` extends the operation copier in [PR 139](https://github.com/go-go-golems/compiler-toolkit/pull/139)
and uses one implementation of common subexpression elimination and dead code removal for both cases.

Commit `42044efc` contains the implementation on top of the merge of PR 139 at `72ba929d`.
The diary identifies local verification commits separately.
All 60 items in the five selected Linux ARM64 suites passed. See the diary for the scope of that result.

## Review

- [Run a typed sum and emit its loop](../../../../../packages/toolkit/docs/guide.md#20-regions-types-and-text).
- [Compare the circuit example](../../../../../packages/toolkit/README.md#which-gates-and-writes-survive).
- [Check the migration and test results](log/01-diary.md).
- [Validation checklist](tasks.md) and [changes](changelog.md).
