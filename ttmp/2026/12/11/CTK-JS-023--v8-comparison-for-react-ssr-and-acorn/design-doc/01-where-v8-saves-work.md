---
Title: Where V8 saves work
Ticket: CTK-JS-023
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:15.623210477-05:00
WhatFor: ""
WhenToUse: ""
---

# Where V8 saves work

## Gate

This ticket measures existing programs. No tests or compiler changes are planned. The local planner printed the following before capture.
~~~

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree a4081fdaacd7 against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
~~~
