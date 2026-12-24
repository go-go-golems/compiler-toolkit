---
Title: Device laws in two syntaxes with derived slopes
Ticket: CTK-CIRCUIT-003
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/laws/arith.ts
      Note: The rules of calculus over an arithmetic
    - Path: repo://apps/circuit/src/laws/check.ts
      Note: What both syntaxes refuse
    - Path: repo://apps/circuit/src/laws/derive.ts
      Note: From a law to currents and slopes
    - Path: repo://apps/circuit/src/laws/devices.ts
      Note: The four built-in laws
    - Path: repo://apps/circuit/src/laws/infix.ts
      Note: The infix syntax
    - Path: repo://apps/circuit/src/laws/scheme.ts
      Note: The Scheme syntax
    - Path: repo://apps/circuit/src/netlist.ts
      Note: The stamps that read a law
    - Path: repo://apps/circuit/test/own-law.test.ts
      Note: Parts with their own law against the reference
ExternalSources: []
Summary: The laws of transistors and tubes in apps/circuit are text, in infix or Scheme, their slopes are derived, and a part can bring a law of its own.
LastUpdated: 2026-12-24T10:16:37.486925894-05:00
WhatFor: Implementation of CTK-CIRCUIT-002
WhenToUse: Changing the law language, its derivation, or the devices of apps/circuit
---

# Device laws in two syntaxes with derived slopes

## Overview

The laws of the transistors and tubes in `apps/circuit` were nested calls in JavaScript, each with its derivative worked out by hand. They are text now, in one of two syntaxes, and the derivatives come from the compiler. A part of a netlist can bring its own law.

Implemented on branch `ctk/circuit-syntax`, on top of PR #140. The narrowed checkpoint r12461 passes on x86-64 and AArch64.

- [Design](./design-doc/01-one-tree-two-syntaxes-three-slopes.md), with the measurements
- [Diary](./log/01-diary.md)
- [CTK-CIRCUIT-002](../CTK-CIRCUIT-002--device-laws-as-a-small-language/index.md), the guide that this implements

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- frontend
- tooling
- testing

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
