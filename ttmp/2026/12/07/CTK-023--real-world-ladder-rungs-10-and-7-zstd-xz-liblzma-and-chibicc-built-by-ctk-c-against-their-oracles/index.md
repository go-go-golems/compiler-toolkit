---
Title: 'Real-world ladder rungs 10 and 7: zstd, xz (liblzma) and chibicc built by ctk-c, against their oracles'
Ticket: CTK-023
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:43:45.030215901-05:00
WhatFor: ""
WhenToUse: ""
---

# Real-world ladder rungs 10 and 7: zstd, xz (liblzma) and chibicc built by ctk-c, against their oracles

## Overview

Rungs 10 (zstd 1.6.0, xz 5.8.4's liblzma) and 7 (chibicc 90d1f7f) of CTK-011's real-world ladder, built by ctk-c
against wasi-libc and run on the native engine, in `apps/c/realworld/{zstd,xz,chibicc}/`. Oracles: round trips whose
compressed bytes equal the clang reference's and gcc's and clang's natively, zstd's and xz's own tests and test
vectors, and chibicc built by ctk-c emitting the same assembler text as chibicc built by gcc. Plan:
`design-doc/01-plan-zstd-xz-and-chibicc-on-ctk-c.md`; diary: `log/01-diary-ladder-chibicc-zstd-xz.md`; everything
reproduces with `scripts/01-reproduce.sh`.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- c-compiler
- realworld
- wasm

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
