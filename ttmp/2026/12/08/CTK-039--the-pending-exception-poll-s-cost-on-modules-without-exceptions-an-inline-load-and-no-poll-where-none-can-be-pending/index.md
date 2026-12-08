---
Title: 'The pending-exception poll''s cost on modules without exceptions: an inline load, and no poll where none can be pending'
Ticket: CTK-039
Status: active
Topics:
    - backend
    - performance
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "PR #35's slowdown of `ours`: a pending-exception poll (a runtime call) after every call_indirect and import-reaching call in every module. An embedder now states that imports cannot throw (importsThrow: false, checked at link time), and a module that throws nothing gets no poll; micropython-nothrow drops GC root stores it never needed."
LastUpdated: 2026-12-08T18:01:17.572210168-05:00
WhatFor: ""
WhenToUse: ""
---

# The pending-exception poll's cost on modules without exceptions: an inline load, and no poll where none can be pending

## Overview

PR #35 (CTK-032, Wasm exception handling) made clang's Wasm compiled by apps/wasm (`ours`) 3.8 % slower overall and up
to 1.67× on MicroPython: after every `call_indirect` and every call that can reach an import, in every module, the code
tests for a pending exception with a call into the runtime. The benchmarks' modules throw nothing.

- `design-doc/01-…`: the cause measured (polls counted statically and per run, the cost per poll, an experiment
  timed), the design (`importsThrow: false`: the embedder's statement, the runtime's link check), the alternatives.
- `log/01-diary-…`: the work as it happened, with commands, output and commits.
- `scripts/`: 01 compares two tools/bench result files; 02 counts polls in a module's translation; 03 counts the polls
  a run executes (an `LD_PRELOAD` interposer); 04 lists a module's imports and exports.
- `results/`: the timed runs (r1379 and r1454 from CTK-032; this ticket's).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- backend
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
