---
Title: Service diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Daily protocol, controls and evidence for steady application latency.
LastUpdated: 2026-12-16T13:19:16.420963826-05:00
WhatFor: Reconstruct the sustained service experiment and its limits.
WhenToUse: Before repeating this comparison or attributing latency to GC.
---

# Service diary

## Step 1: Design a matched warm service comparison

The previous process studies include setup. To answer a question about recurring service, I traced the image entry to the real file reader and checked the independently maintained SBCL source setup. Both can return the same ordered report, including the rejected line.

### Prompt Context

**User prompt (verbatim)**

> is it the GC / allocation?

**Resumed implementation brief (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Measure recurring application requests and distinguish allocation pressure, observed collection overlap and the cost that remains. The coordinator handles publication.

**Inferred user intent** — Base the next performance decision on end-to-end data.

### What I did

- Switched the separate worktree `/tmp/ctk-perf07-closures` to new branch `ctk/cl-perf-07-service` from `2bae4e0`. Created this diary and a reference via `docmgr doc add`, renumbering for independent work.
- Studied the PERF-01 producer and oracle, CL-017 reference, process accounting, CTK session instrumentation and PERF-07 comparison harness.
- Designed a single-client warm workload with controlled ordering, cached reply calibration, heap collection marks and lifetime resource counters.

### Why

A microbenchmark would lose the scanner and library calls. A startup total would include work that doesn't recur on each request.

### What worked

The existing saved entry opens the file on every call. The source reference prints the corresponding two-value result.

### What didn't work

No setup failures. The existing application trial has only two unmodified calls per worker, insufficient for a distribution.

### What I learned

The two duration fields are mean and median. The independently checked malformed line matters as much as the service rows.

### What was tricky to build

The warm timing boundary must exclude compilation and restore. Lifetime peak RSS still includes both, and a counter change between replies may include bookkeeping.

### What warrants a second pair of eyes

Review whether cached responses have equal output bytes and collector instrumentation, whether both native selections actually run, and whether each file is a fresh copy.

### What should be done in the future

Probe the installed reference implementation on uu, then validate the worker protocol in Gate.

### Code review instructions

Read the [service design](../reference/50-measuring-sustained-event-report-service.md) against `03-events.mjs`, `03-events.py` and `26-reference.lisp`.

### Technical details

A four-way balanced crossover gives 16 independent workers. Each worker supplies 1,000 report observations and 1,000 cached controls, with two of each in correctness mode.
