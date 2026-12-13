---
Title: Diary
Ticket: CTK-JS-APPS-011
Status: active
Topics:
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share activation storage, control flow and garbage collection across native generators and async functions."
LastUpdated: 2026-12-13T13:53:49.145148224-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the native activation boundary

I followed a suspension from bytecode emission through Ign to the point where native lowering declines the function. The design uses the host implementation as the behavioral reference.

### Prompt Context

**User request (verbatim)**

> ok, create the three tickets and write design docs, and add to ROADMAP. Then open a PR.

**Follow-up (verbatim)**

> i merged your branch btw. at the end,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The requested deliverable is a planning PR and a published project report. Implementation remains open.

### What I did

I read generate.ts suspend, translateFunction, the four frame operations in ir.ts, HostRuntime.activation, the mapping iterator and the timer queue.

### Why

The existing translator already saves values and builds resume blocks. Reconstructing control flow from syntax again would duplicate that logic.

### What worked

The existing mode, purpose and site fields express the differences between awaiting, yielding and resuming through a finally block.

### What didn't work

No failure in this design step. The shared branch setup is documented in APPS-010, Step 1.

### What I learned

A saved activation needs to own its arguments. Registers and the caller's transient argv area cannot represent suspended data after return.

### What was tricky to build

The same function can have overlapping activations. A promise job may resume one while another remains pending. Jobs need independent GC roots and ordering.

### What warrants a second pair of eyes

Check the handling of delegated throw and pending return across a yielding finally. Inspect the queue when a callback schedules more work.

### What should be done in the future

Start with the two-activation forced collection case, then implement the promise and iterator milestones.

### Code review instructions

Review whole.ts around the resumable refusal against runtime.ts activation and front/generate.ts suspend. Follow the task file in order.

### Technical details

The receipt's 17 refusals describe static coverage only. No native TypeScript application execution was inferred.
