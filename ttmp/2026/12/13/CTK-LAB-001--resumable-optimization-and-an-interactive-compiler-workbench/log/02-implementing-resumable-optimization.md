---
Title: Implementing resumable optimization
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:32:00.196958491-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementing resumable optimization

## Step 1. Assign the ownership boundaries

I split native timing from the laboratory changes at d13863c. The laboratory has one shared worktree so its two front ends exercise the live toolkit and the same page components.

### Prompt Context

> ok now tackle
> 1. CTK-RUN-001 — Native tail calls. Fix the measured regression. This benefits Scheme, Elixir and Wasm, and is exactly the kind of shared infrastructure CTK should provide.
> 2. Resumable optimizer toolkit. Extend the existing compilation graph with pass-level checkpoints, configurable replay, IR snapshots, invalidation and comparisons. Integrate it into the workbench with JS and Typed as initial clients.
> 3. Workbench as a compiler laboratory. Add interactive pass experimentation, allocation profiles, optimization explanations and source-to-native navigation across languages.

### What I did

Read the designs, stage graph, Pipeline, clone implementation and existing trace. Agreed on occurrence IDs, a capture callback and a structured experiment in the existing worker output. Created /tmp/ctk-experiments and installed dependencies in tmux.

### Why

Pipeline definitions can be reused directly. Attaching an owner to the upstream graph node lets its ordinary dependency check invalidate every checkpoint.

### What worked

`npm install --no-audit --no-fund` exited 0. The API-001 diary identified its existing QuickJS runner.

### What didn't work

`ls -l /home/manuel/.cache/ctk-gate/third-party/qjs-run` returned `ls: cannot access '/home/manuel/.cache/ctk-gate/third-party/qjs-run': No such file or directory`. Use the previous ticket's explicit third-party path. `ls .gate.d/*local*` returned `zsh:1: no matches found: .gate.d/*local*` before linking.

### What I learned

The worker already serializes compile and output. Keep the existing protocol for edits and ship immutable evidence with outputs.

### What was tricky to build

A prefix needs its original observations. Pass names repeat and matching only on names would conflate decisions.

### What warrants a second pair of eyes

Review cloning and JS mutable statistics, and check UI edits with training enabled.

### What should be done in the future

Validate the live integrations through gated.

### Code review instructions

Follow the companion Typed and workbench diaries here and the native diary in CTK-RUN-001.

### Technical details

Optimizations run synchronously. Clients own the storage policy and supply stable slots. Intermediate refactors are verified at integration.

## Step 2. Retain executable pass boundaries

Implemented tk.replay and its graph integration using the existing plan and change detector. The graph controls the owner's lifetime. The application controls which occurrences to keep.

### Prompt Context

See step 1.

### What I did

Added replay.ts, public exports, the toolkit manual, behavior and compile-time tests. Linked CTK-API-001/gate for its distribution and QuickJS checks.

### Why

The one-anchor design requires preparation when an arbitrary later occurrence is edited. The new owner supports one explicit boundary or every boundary of the current plan for interactive lists. The owner replaces its prior suffix after each request.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base d13863c --suites test/packages/toolkit,definitions/dist,definitions/quickjs` passed all 18 items in local r1 including 76 toolkit cases per mode.

### What didn't work

No failures on the first core run.

### What I learned

The existing changes(pass, module) operation captures pass-reported changes and composite revisions. No duplicate pass runner was needed.

### What was tricky to build

Freeze the prefix observations and continue on an isolated copy after saving a checkpoint. Edits reuse only identical configured pass objects in matching slots.

### What warrants a second pair of eyes

A capture must return immutable observations. Data stored in mutable attributes needs an application copier.

### What should be done in the future

Exercise real JS statistics and workbench traces.

### Code review instructions

Review packages/toolkit/src/replay.ts, test/replay.test.ts and the new guide section together.

### Technical details

Source tree c82c7a7b699cb2c1. Receipt sources/replay-core.txt.
