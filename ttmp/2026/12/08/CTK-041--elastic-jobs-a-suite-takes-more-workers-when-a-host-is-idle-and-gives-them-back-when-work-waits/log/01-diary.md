---
Title: Diary
Ticket: CTK-041
Status: active
Topics:
    - gate
    - scheduling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T18:41:24.612647314-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. The request and the design

The user, verbatim:

> so r1564 also just seems to use one core, is that expected / is that something the requester could update, and
> also, can we have jobs that say "hey, i want 2, but if you have more free, i can start some more process" and then
> depending on we can kill those when we again need more, or somehow wind them down / let them run out (with a
> timeout or so), so that we can benefit from an empty machine when we have access

To the proposal (a charge-cap fix in CTK-040, and this ticket with a start-sized step and a resizable step): "yes. and
make sure the docs and user guide and all that are up to date".

The first proposal had each runner's worker pool reread an allowance before each item. Reading the runners changed
that:
- `gcc-torture.ts` compiles all programs in `compileAll` (`corpus.ts:138`), a synchronous `map` on the main thread, and
  only then runs them `jobs` at a time (`runEngine`);
- `realworld.ts` and the corpus runners cap their workers at 4 (`Math.min(4, …)`), with no stated reason.

A pool that grows would only widen the run phase. The design instead batches items in `job.ts`: several runner
processes, each on a subset named by `GATED_ITEMS`, started while the allowance permits. This needs no runner change,
parallelises the compile phase too, winds down by starting no batch, and can stop a batch after a timeout and requeue
what it did not report. The design doc was written before any code.

Branch `ctk-041/elastic`, from `ctk-040/overcommit` f1b1a5b (it needs the charges).
