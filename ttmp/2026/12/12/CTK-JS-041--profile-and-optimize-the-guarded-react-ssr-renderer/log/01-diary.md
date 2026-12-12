---
Title: Diary
Ticket: CTK-JS-041
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:40:53.528479761-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Set up a matched native profile

The experiment starts from the guarded configuration at `d8466cc`. I kept the JS-040 pass list and used the 200-render workload for both metrics so they refer to the same machine code.

### Prompt Context

**User prompt (verbatim)**

> ok, profile, and then address the findings. Create a new ticket, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Profile the optimized React SSR configuration from CTK-JS-040, address a measured cause and check its effect against Node.

**Inferred user intent** Find out where the remaining execution time goes and make a demonstrable improvement without conflating earlier work.

### What I did

Opened the ticket with docmgr. Reused the JS-023 input, expected output and Callgrind reader, the JS-027 symbol mapping and the JS-040 selection list. Started `batch bash "$Q/scripts/01-profile.sh" before` from the worktree root.

### Why

An old profile includes a large equality cost since removed. A sampled instruction address shows where execution spends cycles. Inclusive edges identify which operations caused the work.

### What worked

`perf --version` reported 6.8.12. `batch perf stat -e cycles:u -- true` returned 377059 cycles outside the sandbox.

### What didn't work

`batch true` in the sandbox failed with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'` and the analogous error on `batch.lead`. The approved external invocation succeeded. `ls ttmp/2026/12/{11,12}/CTK-JS-02{7,8,9}*/scripts` reported `zsh:1: no matches found: ttmp/2026/12/11/CTK-JS-027*/scripts`. The three tickets are all under December 12.

### What I learned

The existing cost reader accepts absolute paths. Setting argv for the import avoids writing its original ticket's reports.

### What was tricky to build

Numbers in native symbols refer to a particular build. Each profile gets its own names file, host and binary under the ignored scripts/work directory.

### What warrants a second pair of eyes

Inspect self costs separately from inclusive edges. Nested edges count some instructions multiple times.

### What should be done in the future

Select the next optimization from this profile and verify the affected boundary.

### Code review instructions

Read scripts/01-build.ts for the options and scripts/02-costs.py for symbol mapping. `Q` denotes this ticket directory.

### Technical details

The native binary runs under the WASI host. The script checks the fresh Node capture against the pinned output and checks the output after each profiler. Sampling uses the previous JS-027 frequency of 997 Hz.
