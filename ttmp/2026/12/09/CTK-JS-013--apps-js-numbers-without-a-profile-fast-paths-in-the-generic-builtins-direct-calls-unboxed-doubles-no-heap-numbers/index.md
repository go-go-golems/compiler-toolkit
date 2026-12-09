---
Title: 'apps/js: numbers without a profile - fast paths in the generic builtins, direct calls, unboxed doubles, no heap numbers'
Ticket: CTK-JS-013
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T16:21:59.432034843-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: numbers without a profile - fast paths in the generic builtins, direct calls, unboxed doubles, no heap numbers

## Overview

<!-- Provide a brief overview of the ticket, its goals, and current status -->

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- performance

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts

## Why

CTK-JS-012's design (branch `ctk-js-012/speed-design`, design-doc/01) found that in a whole program a double `+` takes
GenericAdd's slow path (ToPrimitive x2, ToNumber x2, NumberAdd and a HeapNumber), that every JavaScript call is an
indirect `CallFunction` even where the callee is known statically, and that each generic call saves and reloads 5-6
tagged words on the root stack. The user, 2026-12-09, grouped that design's S0 (fast paths, direct calls) with S3/S5
(unboxed float64, no HeapNumbers) into one ticket: "group 3 and 1", the part that needs no profile. And: "use the
playbook and apply it to our first ticket A/worktree A".

## Scope

- Number fast paths in the generic builtins (Smi and HeapNumber operands first, the generic path behind them).
- Direct calls (and mid inlining) where tjs knows the callee statically.
- Unboxed float64 where types are certain without a profile (arithmetic results, phis of doubles), boxed only where a
  value escapes; HeapNumber allocations removed where they never leave a function. The collector's rules for unboxed
  values and derived pointers (CTK-JS-005 §5.9; CTK-JS-012 §5–6).
- Tests per `tools/gate/docs/playbook-feature-tests.md` (PR #54): this ticket applies it first and corrects it.

## Done when

- Every corpus program and benchmark kernel prints node's output on every engine, also under the collector's stress mode.
- The benchmark set measured once before the first change and once after the last (CTK-JS-008's protocol, uu and
  bling), with each kernel's change explained from its compiled code.
- The narrowed checkpoint passes; GitHub Actions is green; the playbook's corrections are in this PR.
