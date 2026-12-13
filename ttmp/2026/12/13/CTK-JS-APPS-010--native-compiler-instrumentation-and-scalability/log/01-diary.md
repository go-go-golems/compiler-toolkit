---
Title: Diary
Ticket: CTK-JS-APPS-010
Status: active
Topics:
    - js
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Find where the native compiler spends time, reduce the measured cost, and validate on TypeScript."
LastUpdated: 2026-12-13T13:53:47.961578904-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define the measurement and optimization sequence

I separated the TypeScript modifier checker from the final shared work. The plan connects input function IDs and stage intervals with samples in the compiler binary.

### Prompt Context

**User request (verbatim)**

> ok, create the three tickets and write design docs, and add to ROADMAP. Then open a PR.

**Follow-up (verbatim)**

> i merged your branch btw. at the end,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The requested deliverable is a planning PR and a published project report. Implementation remains open.

### What I did

I reviewed sources/09-observe.json and sources/10-typescript-partial.json in APPS-009, compared streamProgram with the compile-time recorder and traced the streaming writer.

### Why

A long gap between assembly labels can include several compiler operations. A message after returning from the operation cannot identify a phase that has yet to finish.

### What worked

The saved receipts account for 22,043 emitted bodies plus 17 refusals. The Markdown-it comparison already isolates two revisions using the same backend.

### What didn't work

`git switch -c ctk-js-apps-010/native-roadmap` reported `fatal: unable to update HEAD` because the worktree HEAD.lock was read-only in the sandbox. The branch ref existed. The approved `git switch ctk-js-apps-010/native-roadmap` succeeded. After the merge, `git fetch origin main` and `git merge --ff-only origin/main` advanced the branch to 1bc145e without changing source files.

### What I learned

A register allocation profile under Node describes one input and engine. It cannot establish the dominant cost in the native compiler.

### What was tricky to build

A toolkit event can retain a graph through its target or result. The design saves scalar data and discharges it on return.

### What warrants a second pair of eyes

Review the clock used for joining perf samples and avoid adding nested self times twice.

### What should be done in the future

Measure the two reduced cases, implement the optimization supported by those observations and compare TypeScript with the previous scope.

### Code review instructions

Start at streamProgram, startModule and tk.instrument. Check whether every period of silent work now has a proposed entry event.

### Technical details

The old function label 7320 depends on declaration order. Use the actual declaration map for new runs. No heavy command was required to review the existing evidence.

## Step 2 — Review the proposal against the merged implementation

Commit 407ced9 added the three designs on top of the merge of PR #89. The combined project report lives in APPS-012, design-doc/02.

### Prompt Context

See Step 1 for both requests. This checkpoint covers the planning documents and their supporting evidence.

### Evidence and commits

- `docmgr doctor --ticket CTK-JS-APPS-010` passed. A local link check covered 74 paths and anchors across the original planning change.
- The report checks the earlier figures against APPS-009 sources/09-observe.json and sources/10-typescript-partial.json. It distinguishes a Node-hosted profile from the native compile.

### Noteworthy decisions or failures

The planning PR targets main directly because PR #89 merged while I was writing. No implementation, suite or timing claims are part of this change.

### Remaining requirements and next action

Map streaming function IDs to source and expose stage entry and completion without retaining graphs. The open tasks describe the remaining implementation.
