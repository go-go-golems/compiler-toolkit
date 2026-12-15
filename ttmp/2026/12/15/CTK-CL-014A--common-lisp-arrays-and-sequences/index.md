---
Title: Common Lisp arrays and sequences
Ticket: CTK-CL-014A
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Represent ranked arrays and adjustable vectors, combine sequence operations and setters, and preserve identity and mutation under collection.
LastUpdated: 2026-12-15T13:06:47.462117949-05:00
WhatFor: Represent ranked arrays and adjustable vectors, combine sequence operations and setters, and preserve identity and mutation under collection.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp arrays and sequences

[Design and implementation guide](design-doc/01-sharing-array-storage-across-displaced-views-and-sequence-operations.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Represent ranked arrays and adjustable vectors, combine sequence operations and setters, and preserve identity and mutation under collection.

## Implementation and evidence

The implementation shares one logical array interface across storage, sequences, equality, text, the reader and compiled file loading. The [reference study](reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md) enumerates 4,643 registrations, 3,679 successful comparisons and the remaining cases. The [measurements](sources/array-timings.csv) compare growth and repeated logical reads on uu.

- [Storage and adjustment diary](log/04-array-storage-and-adjustment-diary.md)
- [Sequence and callback diary](log/05-sequence-operations-and-callback-order-diary.md)
- [Archive and differential diary](log/03-array-and-sequence-differential-diary.md)
- [Combined replay](sources/a14-reference-all.txt) and [checkpoint](sources/a14-checkpoint.txt)
- [Reproduction script](scripts/05-replay.sh)
- [Final readtable recheck](sources/a14-readtable.txt)
- Published to go-go-parc in `95e45ac` as `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014A - Array identity and sequence operations in a Common Lisp compiler.md`.
