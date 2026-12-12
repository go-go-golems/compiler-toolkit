---
Title: Acorn dispatch
Ticket: CTK-JS-024
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:16.943164216-05:00
WhatFor: ""
WhenToUse: ""
---

# Acorn dispatch

## Gate

The initial plan measures the clean base. Replan after editing apps/js and select only reached suites on x64 native. Compare checksums locally and request one paired remote timing for the real programs. Correctness gates the change. Speed is reported separately.

```

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree 095505fe8db0 against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
```
