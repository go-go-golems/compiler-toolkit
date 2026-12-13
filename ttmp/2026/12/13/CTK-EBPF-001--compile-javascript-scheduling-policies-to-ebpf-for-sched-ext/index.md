---
Title: Compile JavaScript scheduling policies to eBPF for sched_ext
Ticket: CTK-EBPF-001
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T16:59:43.739096668-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile JavaScript scheduling policies to eBPF for sched_ext

## Overview

Compile an ordinary JavaScript function deciding the time slice for a runnable task. Check its semantics on Mid and its behavior in an isolated Linux sched_ext guest. The first milestone covers enqueue on the global dispatch queue.

## Key Links

- [Design and accepted JavaScript](design-doc/01-compiling-a-javascript-subset-for-sched-ext.md)
- [Implementation diary](log/01-implementation-diary.md)

## Status

Current status: **active**

## Topics

- backend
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
