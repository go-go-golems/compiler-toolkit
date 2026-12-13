---
Title: Diary
Ticket: CTK-JS-APPS-007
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
LastUpdated: 2026-12-13T06:41:56.815646227-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Set the boundary and probe training coverage

Started at 7dd543e on ctk-js-apps-001/package-probes. I used the APPS-006 control to distinguish missing runtime features from compiler stages already implemented.

### Prompt Context

> Ok, create a new ticket to implement the missing parts so we can do whole-program mid generation. Then create a design doc and impement, step by stpe, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket, design, task list and diary. Read the previous stage receipts and traced the BigInt uses through the rtq checker, image, buffers and serializer.

### Why

The generated compiler must run compileWhole for both functions. The prior integer export did not require a JS heap or console.

### What worked

`node --conditions=ctk-source --input-type=module` with a local Inspector Session and vm.runInNewContext returned 3 for a K.f call. Precise coverage recorded offsets 16 and 33 for methods f and g, counts 1 and 0. CTK recorded src@17 and src@34.

### What didn't work

The probe showed that a direct offset join would miss the called method. `cat /sys/fs/cgroup/memory.max` reported `No such file or directory`. The scheduler remains the authority for shared memory.

### What I learned

The existing decimal table generators can run during packaging. The compiler still has to initialize tagged words and produce the program-specific image itself.

### What was tricky to build

The goal requires separating static data from any program-specific lowering. I excluded runtime Mid and image snapshots from the packaging plan.

### What warrants a second pair of eyes

Review the supported word domain and training selection. A larger program needs an independent coverage run.

### What should be done in the future

Implement and exercise the word primitives, then run the actual compiler.

### Code review instructions

Read design-doc/01 with APPS-006 sources/whole.json. Where used below, $S is this ticket’s scripts directory, $B is APPS-006/scripts, $A is APPS-002/scripts and $W is $S/work.

### Technical details

Generated files stay under scripts/work. Heavy builds and runs use batch, one at a time.
