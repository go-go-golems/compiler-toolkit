---
Title: Diary
Ticket: CTK-042
Status: active
Topics:
    - gate
    - timing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T20:36:43.459080324-05:00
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

The user, verbatim: "can't we have like, 2 timing cpus? out of our 16 cores", and, to the options (a second CPU in the
reserved group; a second group reserved; a second group borrowed): "let's not worry about boost clock, do B".

Read:
- `tools/uu/timed.sh`, `tools/uu/setup.sh` and `tools/bench/uu.sh`;
- uu's host in `.gate.d/01-hosts.ts`, `hostSpec` in `src/deploy.ts`, and the executor's lock watcher;
- the scheduler's `quiet` and `preparing` maps (host to one timed job).

uu's L3 groups, from sysfs:

    cpu15 L3: 12-15,28-31
    cpu11 L3: 8-11,24-27

`~/ctk-uu/env` line 8 pins to `0-11,16-27`.

The job database shows a 20-minute timeout killing every full timed run once (r1379, r1454, r1661, r1672), so the
timeout goes to 60 minutes here as well, as the user had been told.

Branch `ctk-042/two-timing-cpus`, from `ctk-041/elastic` 843353a: CTK-040, CTK-041 and CTK-042 go to `main` in one
pull request, since each needs its gate code deployed before its `pr` gate. The design doc was written before any
code.
