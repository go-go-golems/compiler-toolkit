---
Title: Residency diary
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
Summary: Observing the host-side resident memory that survives a temporary peak.
WhatFor: Explain the resident memory gap in the CL-018 closure churn study.
WhenToUse: During retrospective memory attribution and release reporting.
---

# Residency diary

## Step 1: Define a finite matched experiment on the frozen implementation

I created a separate branch at the implementation freeze. The original release and retention probes make the same edits but call different numbers of old closures. The first question is which resident pages differ once each process has exactly the same number of active definitions. This experiment does not change any production code.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Close the attribution gap left by PERF-05 or state precisely which mechanisms remain untested. The coordinator owns the vault post and publication.

**Inferred user intent** Tie a performance decision to repeatable evidence without introducing an unqualified runtime change.

### What I did

- Created the worktree with `git worktree add -b ctk/cl-perf-07-residency /tmp/ctk-perf07-residency e544e74`. Prepared the workspace with `npm install --offline --ignore-scripts --no-audit --no-fund`.
- Reviewed the frozen experiment in CL-018, the two-host r10636 counter table and the PERF-07 scope. Recorded the supported host domain, controls and alternatives in [the design](../reference/40-resident-memory-ownership-and-control-experiments.md) before implementation.

### Why

The original post-trim difference of 27–32 MiB was almost all anonymous pages. V8 reported an increase too small to explain them directly, and the Lisp arena answered for only 196,608 bytes of extra capacity.

### What worked

The isolated worktree resolved the same 40 npm packages offline. The original scripts and inputs are present without copying release artifacts or changing the application.

### What didn't work

No failed experiment yet. The earlier RSS and virtual space totals do not say which pages the kernel actually kept resident.

### What I learned

The release and retain drivers have identical edit and program counts. Repeated calls through older retained definitions make the number of temporary executions larger in the retain population. Match each schedule independently across interventions.

### What was tricky to build

Measuring the host's own memory can perturb its allocator. Preserve each original endpoint before taking a more detailed sample, and measure observer overhead on the real host.

### What warrants a second pair of eyes

Check the distinction between committed virtual bytes, used JS bytes, RSS and anonymous resident memory in all interpretations.

### What should be done in the future

Probe the host features through Gate, inspect the measurements and choose the smallest useful intervention supported by the data.

### Code review instructions

Start with the design and the existing CL-018 scripts it links. Confirm that the branch contains only its own ticket files.

### Technical details

The named branch base is `e544e74`. All verdict requests will use that base and explicit diagnostic suites only. The initial document paths use reserved agent-specific numbers because the shared ticket is also being written by other agents.
