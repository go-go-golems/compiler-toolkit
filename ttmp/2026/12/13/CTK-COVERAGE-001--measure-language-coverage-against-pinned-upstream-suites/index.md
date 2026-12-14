---
Title: Measure language coverage against pinned upstream suites
Ticket: CTK-COVERAGE-001
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:54:30.93346436-05:00
WhatFor: ""
WhenToUse: ""
---

# Measure language coverage against pinned upstream suites

## Overview

Track each language profile against its semantic reference and pinned test corpus. The first [inventory](sources/ansi-registry.json) records 21,829 registered Common Lisp cases. The initial [direct source audit](../CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/sources/ansi-output.txt) verified 127 named expressions, including all 24 earlier translations. The inventory JSON counts the earlier translation experiment only.

The [full registry probe](../CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/index.md) verified 146 expressions. After [list support](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/index.md), 232 original bodies matched the independent oracle, 17 further bodies matched with specialized test helpers, one accepted printed form lacked source evidence and 21,579 were blocked. See [the complete table](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/inventory.tsv) and [the source forms, HyperSpec and case IDs](sources/cl-reference.md). Earlier selections overlap these figures.

The [JS discovery audit](sources/test262.md) explains the difference between 54,117 Test262 paths, the Ign selection and execution on the native path.

The [Scheme dashboard](../../../../../apps/scheme/test/chibi/README.md) accounts for all 1,240 events across 18 sections of the pinned Chibi program. See the [whole-program verification](../CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/sources/full.txt) for both checks modes.

## Key Links

- [Offline references and restore command](sources/SPECS.md)

- [Design and reference map](design-doc/01-from-upstream-inventories-to-compiler-conformance.md)
- [Investigation diary](log/01-coverage-implementation-diary.md)

## Status

Current status: **active**

## Topics

- testing
- tooling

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
