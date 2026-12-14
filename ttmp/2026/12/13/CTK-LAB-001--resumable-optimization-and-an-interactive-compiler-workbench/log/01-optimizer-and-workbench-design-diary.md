---
Title: Optimizer and workbench design diary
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
LastUpdated: 2026-12-13T23:12:21.467471269-05:00
WhatFor: ""
WhenToUse: ""
---

# Optimizer and workbench design diary

## Step 1. Measure the available replay boundary

The two work items share the same dependency. A workbench can show a pass twice without being able to resume it. I traced the objects retained by the graph and tested a real suffix on Typed before proposing a public API.

### Prompt Context

> ok, write out a single ticket for 2 and 3, with design doc (Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
> )

> also In parallel, continue Common Lisp with strings and characters, and Scheme with runtime and garbage collection work. Keep JVM lower priority.

### What I did

Created CTK-LAB-001 from `30aa102` in /tmp/ctk-lab. Read the earlier session experiments, Typed optimizer, JS pipeline, graph, snapshots and browser trace. Ran `npm install --no-audit --no-fund` in tmux. Kept language implementation in separate worktrees.

### Why

Typed O1 repeats fold, simplify and cfg. Deleting only the second fold distinguishes a position edit from a by-name edit.

### What worked

Gated local r1 passed. Captured nine states, ran three of seven steps for the late edit and all seven for the first edit. Both comparisons agreed on all 40 generated inputs. The test reused the existing case generator defaults.

### What didn't work

`ls docs |head` reported `ls: cannot access 'docs': No such file or directory`. The manual is in packages/toolkit/docs. The initial worktree discovery `ls -d /tmp/ctk-lab*` returned `zsh: no matches found: /tmp/ctk-lab*` before creation.

### What I learned

Module.clone creates distinct values but copied a mutable attribute payload by reference. Replay needs an explicit ownership policy for side data.

### What was tricky to build

A saved clone can retain prior values through origins. Releasing a cache entry alone does not establish a memory bound.

### What warrants a second pair of eyes

Check that a cold branch uses the edited pass list, including the first fold, and that evidence measures work counts only.

### What should be done in the future

Document a complete state fork, worker ownership and a way to measure retained storage.

### Code review instructions

Read scripts/01-replay.mjs beside apps/typed/src/passes/pipelines.ts. Compare sources/observations.txt to sources/probe.txt.

### Technical details

Linked gate/78-replay.ts using `npm run -s gate -- link ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/gate`. Ran `npm run -s gate -- test --here --base 30aa102 --suites lab/replay` in tmux, then `npm run -s gate -- unlink 78-replay.local.ts`. No product changes.
