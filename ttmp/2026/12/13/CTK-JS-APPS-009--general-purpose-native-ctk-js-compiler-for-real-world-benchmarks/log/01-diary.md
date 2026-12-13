---
Title: Diary
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:15:26.870002055-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Define the untrained experiment

Starting at c82880a, I opened APPS-009 to separate the compiler build from target inputs.

### Prompt Context

**User request (verbatim)**

> ok, so next then , ticket for the full general purpose native CTK, compiling all our realworld benchmarks.
>
> then design doc, then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> thenv ault report

**Interpretation**  Build one reusable compiler and verify previously unseen scripts without target training. Publish the resulting project report in the vault.

### What I did

Created the ticket, guide and tasks. Inspected APPS-008 packaging, the benchmark definitions and WASI host.

### Why

Eliminate both the embedded source and coverage selection.

### What worked

The Node import probe for JS_WORKLOADS returned ten real programs. The pinned Octane and ladder directories and APPS-001 inputs exist locally.

### What didn't work

The initial `echo $T/design-doc/01-*.md` before doc creation returned `no matches found`. `ls apps/js/out` returned `No such file or directory`. The benchmark helper uses third-party caches instead.

### What I learned

The host already supplies fd_read. APPS-005 used an entered-body list for TypeScript.

### What was tricky to build

The compiler and its input impose separate language and memory requirements.

### What warrants a second pair of eyes

Inspect source refusals and ensure that no recorded target bodies enter the build.

### What should be done in the future

Implement and run the entire matrix.

### Code review instructions

Start with design-doc/01. $S denotes this ticket’s scripts and $W its work directory.

### Technical details

Heavy commands run through batch in sequence. No timing requests.
