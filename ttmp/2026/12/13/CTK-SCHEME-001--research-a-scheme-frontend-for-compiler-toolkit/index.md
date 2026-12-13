---
Title: Research a Scheme frontend for compiler-toolkit
Ticket: CTK-SCHEME-001
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Research findings and reproducible Scheme tail transfer experiments for CTK.
LastUpdated: 2026-12-13T17:22:28.828287891-05:00
WhatFor: ""
WhenToUse: ""
---

# Research a Scheme frontend for compiler-toolkit

## Overview

The [study](design-doc/01-compiling-scheme-with-the-compiler-toolkit.md) recommends a private Scheme frontend with lexical binding identities, explicit continuation records and precise Mid roots. A three-procedure test exposed a native call bug. After the shared repair in `94542b6`, both lowerings reproduced all 16 Guile answers in each checks mode on x64. No production Scheme compiler is included.

## Key Links

- [Design study](design-doc/01-compiling-scheme-with-the-compiler-toolkit.md)
- [Research diary](log/01-scheme-research-diary.md)
- [Lowering experiment](scripts/03-probe.mjs)
- [Original mismatch and diagnostic control](sources/metadata-sample.txt)
- [Repaired checkpoint evidence](sources/checkpoint-sample.txt)

## Status

The research and experiments are complete.

## Topics

- backend
- tooling

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.
