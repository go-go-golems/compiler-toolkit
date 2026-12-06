---
Title: 'Our gaps with upstream LLVM: what each optimization is worth on our benchmarks, and what to improve'
Ticket: CTK-014
Status: active
Topics:
    - compilers
    - performance
    - llvm
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T15:55:05.672839167-05:00
WhatFor: ""
WhenToUse: ""
---

# Our gaps with upstream LLVM: what each optimization is worth on our benchmarks, and what to improve

## Overview

The user, 2026-12-06: "then a new ticket to inspect our gaps with upstream llvm and whch optimizations would help or
could be improved", and "then, a new ticket for going over all our work and benchmarks, and figuring out what to
improve".

The question is where our compilers lose time against upstream LLVM, and which optimizations would close the
gap. There are three gaps, and they are measured apart:

1. **C front and middle end:** ctk-c → wasm32 against clang -O2 → wasm32, both run on the same backend of ours.
   Example: QuickJS takes 2.22× gcc -O2's time with ctk-c, against 1.28× with clang's Wasm.
2. **Wasm backends:** clang → wasm32 on our x86-64 and arm64 backends, against clang -O2 compiled natively.
3. **RV32 for the P4:** our RV32 backend against clang -O2 -march=rv32imafc, on the P4 cycle model.

The method:
- **Inventory:** every benchmark we have, with its latest ratios on uu (see the dashboard artifact 17c01e0e…).
- **Knockouts:** a pass's worth is the time a benchmark loses when that one LLVM pass is turned off.
- **Pass traces:** trace-repl (go-go-golems/trace-repl, TRACE-001) shows what each pass changed in the hot functions.
- **Our side:** the same hot functions as ctk-c and our backends emit them.

The output is a ranked list of improvements. Each entry gives the evidence, the expected gain, the cost and the risk.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compilers
- performance
- llvm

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
