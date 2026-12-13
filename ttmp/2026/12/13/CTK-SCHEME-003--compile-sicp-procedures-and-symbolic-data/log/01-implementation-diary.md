---
Title: Implementation diary
Ticket: CTK-SCHEME-003
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T18:45:26.598664676-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1. Establish the compiler and corpus boundaries

The existing lexical compiler already resolves internal definitions and preserves tail calls. This ticket adds the data and numerical mechanisms needed to run larger programs.

### Prompt Context

**User prompt (verbatim)** “start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

**Assistant interpretation** Implement the Scheme side, with actual compilation and reference comparisons. The parent task tracks the textbook corpus separately.

### What I did

Inspected apps/scheme, the CTK-SCHEME-002 differential, toolkit documentation, the testing guide and playbook. Created this ticket and tasks with docmgr.

### Why

Compiler changes and selections of source material have different owners. Establish one public entry point for both.

### What worked

`npm install --offline --no-audit --no-fund` completed outside the sandbox after the initial failure. The worktree starts from `f5dfe78`.

### What didn't work

The first `npm install --offline --no-audit --no-fund` stopped with `Error: spawnSync /tmp/ctk-sicp/node_modules/esbuild/bin/esbuild EPERM`. The escalated retry added 32 packages.

### What I learned

Most of the binding and control machinery already exists. The largest omission is the absence of data besides numbers, Booleans and closures.

### What was tricky to build

A pair and a closure can both be represented by an aligned address. Distinguishing the pointers must precede reading closure arity.

### What warrants a second pair of eyes

Review representation choices where `decode` meets a direct host invocation.

### What should be done in the future

Build Scheme data and control, then numerical support, followed by a live differential.

### Code review instructions

Start with the design and compare the existing examples with the new data requirements.

### Technical details

The parent runner uses `compile(source, file).run()` and `decode(raw)` for integer and Boolean probes.
