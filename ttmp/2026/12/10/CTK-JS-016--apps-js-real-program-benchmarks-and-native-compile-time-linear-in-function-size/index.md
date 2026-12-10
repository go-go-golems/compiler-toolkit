---
Title: 'apps/js: real-program benchmarks, and native compile time linear in function size'
Ticket: CTK-JS-016
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Real programs as apps/js benchmarks (Octane richards, deltablue, navier-stokes, splay, crypto; acorn, React SSR, semver, picomatch, cookie over the ladder's packages) beside the kernels in tools/bench-js, and a native compile whose time is linear in function size: toolkit queries (preds, dominators, loops, use lists), mid's simplify, gvn, legalize-mid and gcroots, and the register allocator's bookkeeping."
LastUpdated: 2026-12-10T06:27:31.44949957-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: real-program benchmarks, and native compile time linear in function size

## Overview

Two goals. (1) Measure apps/js on real programs, not only on the sixteen kernels: five Octane benchmarks downloaded
from a pinned commit and five programs over the ladder's npm packages, each with a deterministic input, a checksum
against node's and a training input of its own, reported in tools/bench-js beside the kernels with their own
geometric mean and with compile time and size per program. (2) Make the native compile's time linear in function
size: inline caches made React's program 1.42× larger and its backend 3.1× slower. The causes are measured
(design-doc/01 §5) and each is replaced by a linear structure (§6): the toolkit's `preds`, dominator and loop queries
and use-list removal (toolkit 0.3.0: `uses` is no longer in creation order), mid's simplify, gvn, legalize-mid and
gcroots, and the register allocator's move and worklist bookkeeping.

Status: design approved 2026-12-10 ("design questions: go with your recommendations"); the build follows the design's
§7 phases P0–P6 (log/02-build-diary.md).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- benchmarks
- backend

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
