---
Title: 'Timed runs that answer fast: build in parallel outside the timed core, paired A/B on one core, early stopping, itemized timing, scaled timeouts, and the memory-heavy rule recalibrated'
Ticket: CTK-036
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: .gate.d/50-campaigns.ts
      Note: The timing family whose one job builds and then measures
    - Path: tools/bench/bench.ts
      Note: The benchmark runner the timed job runs
    - Path: tools/gate/src/scheduler.ts
      Note: The timing, quiet-core and memory-heavy rules, timeouts and estimates
ExternalSources: []
Summary: "On 2026-12-08 a before/after speed measurement of one change (CTK-032's exception-handling poll) held uu's timing resource for about two hours: each timed run built on one core inside the timed job, rebuilt its programs on the reserved CPU, timed out at 20 min and started over, while the gate's cores sat idle and a checkpoint waited 39.7 min. This ticket designs timed runs that build in parallel outside the timed job, compare base and head interleaved on the one reserved core, stop early, report per workload, size their timeouts from their arguments, and recalibrate the memory-heavy rule."
LastUpdated: 2026-12-08T16:00:00-05:00
WhatFor: "The entry point for CTK-036: what happened, the design, the phased plan"
WhenToUse: "Before implementing any part of CTK-036, or changing tools/bench, tools/uu/timed.sh or the gate's timing rules"
---

# Timed runs that answer fast

## Overview

A developer landing WebAssembly exception handling (CTK-032) measured its speed cost with two timed runs through the
gate, one of main (r1379) and one of the branch (r1454), with the same arguments. Each run built every benchmark on one
core inside the timed job while holding uu's `timing` resource, rebuilt the program workloads on the reserved CPU, was
stopped by its fixed 20-minute timeout in round 2 of 5 (losing everything), and started over with 40 minutes. Meanwhile
uu's twelve gate cores were 0–27 % busy, a checkpoint waited 39.7 min for one 1.9-minute memory-heavy job, and another
timing request waited 30.2 min and was cancelled. Both runs held `timing` for 113.3 min together and ended `FAIL`
(r1379 for an expected gap on main; r1454 because `micropython/micropython ours` trapped at run time on the branch, a
trap its log showed more than 36.7 min before the request reported it). Both numbers existed 2 h 10 min after the first
submission, and 1,280 gate core-minutes sat idle while timed jobs ran.

The design (D1–D9): build outside the timed job and in parallel; compare base and head in one timed run, interleaved
on the one reserved core; stop each comparison when decided and the whole run when the question is answered; one item
per workload so results stream and survive timeouts; estimates and timeouts from the arguments; a recalibrated
memory-heavy rule; an expected-not-runnable cell; a status line that says what runs. A second timed lane is an option
with its cost.

**Status:** analysis and design written; implementation not started (tasks 2–8).

## Key Links

- **The guide** (read first): [design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md](./design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md)
- **Diary** of the analysis: [log/01-diary-analysis-and-design-guide.md](./log/01-diary-analysis-and-design-guide.md)
- **Evidence scripts** (read-only, run on uu over ssh): [scripts/01-timeline-from-snapshot.py](./scripts/01-timeline-from-snapshot.py),
  [scripts/02-cell-costs.py](./scripts/02-cell-costs.py); the timeline drawing: [scripts/03-timeline-diagram.py](./scripts/03-timeline-diagram.py)
- **Related Files**: see the frontmatter, and the guide's §24
- Origin: CTK-032's landing diary, "Findings to act on" 1 (branch `ctk-032/eh`)

## Status

Current status: **active** (design delivered; phases 1–7 open)

## Topics

tooling, testing

## Tasks

See [tasks.md](./tasks.md): the guide's seven implementation phases, one task each.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design-doc/ - the analysis, design and implementation guide
- log/ - diaries
- scripts/ - the evidence scripts
