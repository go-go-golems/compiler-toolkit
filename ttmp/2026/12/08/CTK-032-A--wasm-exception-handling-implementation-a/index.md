---
Title: Wasm exception handling, implementation A
Ticket: CTK-032-A
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Final-form exception handling for the interpreter and the x86-64 and AArch64 native backends.
LastUpdated: 2026-12-08T00:21:16.185651163-05:00
WhatFor: ""
WhenToUse: ""
---

# Wasm exception handling, implementation A

## Overview

Implements tag definitions, imports and exports, nullable exception references, and both final-form and legacy exception control flow. The same SSA lowering drives the interpreter and both native backends.

The ticket's gate configuration adds pinned exception-handling fixtures to the native checkpoint. Request the ticket's interpreter suite with `--engines eh-interp`.

## Key Links

- [Implementation design and data pins](./design-doc/01-exception-handling.md)
- [Implementation diary](./log/01-diary.md)
- [Gate friction log](./various/gate-friction.md)
- [Ticket gate configuration](./gate/91-eh-spec.ts)

## Status

The continuation restored the complete final EH fixtures and added the legacy fixtures. Checkpoint **r738** passed all 119 final-form assertions on the interpreter and in both native modes on x86-64 and AArch64. The diary records the subsequent checkpoints and previous regression verdicts.

## Topics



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
