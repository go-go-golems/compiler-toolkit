---
Title: Review Lisp runtime representations and object protocols
Ticket: CTK-CL-RET4
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Reconcile the data, class and condition protocols and audit reusable storage and dispatch components against other toolkit clients.
LastUpdated: 2026-12-15T20:57:22.203942274-05:00
WhatFor: Reconcile the data, class and condition protocols and audit reusable storage and dispatch components against other toolkit clients.
WhenToUse: Read before planning or changing this subsystem.
---

# Review Lisp runtime representations and object protocols

[Design and implementation guide](design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Reconcile the data, class and condition protocols and audit reusable storage and dispatch components against other toolkit clients.

## Results

- [Production changes and experiments](design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md#findings-after-integration) cover collector observations, effective fields, dispatch validity and reentrant writes.
- [Collector diary](log/03-collector-diary.md) and [condition and standard field diary](log/04-slots-diary.md) contain the independent experiments. The [coordinator diary](log/01-implementation-diary.md) covers dispatch and integration.
- [Checkpoint r7540](sources/ret4-checkpoint.txt) and [cumulative replay r7549](sources/ret4-replay.txt) passed. [Reproduce the replay](scripts/05-replay.sh) from the repository root.
- The go-go-parc article `Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET4 - Object Identity and Slot Assignment Across Lisp Callbacks.md` is on vault main at `c11cd68`.
