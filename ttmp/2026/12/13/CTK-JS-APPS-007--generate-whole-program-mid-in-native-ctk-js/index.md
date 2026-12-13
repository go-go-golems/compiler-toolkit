---
Title: Generate whole-program Mid in native CTK JS
Ticket: CTK-JS-APPS-007
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: A trained native compiler produced 314 Mid functions for the complete twice program. The linked command matched Node.
LastUpdated: 2026-12-13T07:01:44.905944657-05:00
WhatFor: ""
WhenToUse: ""
---

# Generate whole-program Mid in native CTK JS

Run CTK's whole-program JS compiler natively through Mid, then execute that module through the existing backend. This follows the integer-only assembly and whole-program TJS results in CTK-JS-APPS-006.

- [Design and results](design-doc/01-whole-program-mid-without-node-lowering.md)
- [Investigation diary](log/01-diary.md)
- [Tasks](tasks.md)

The native compiler emitted a 4,081,892-byte module with 314 functions and four data segments. The linked program and Node both printed `42` and a newline. This run used a compiler trained on the fixed source. The host supplied the final machine-code backend.

- [Final run receipt](sources/result.json)
- [Heap exhaustion diagnosis](sources/heap.txt)
- [Serial reproduction script](scripts/05-bootstrap.sh)
