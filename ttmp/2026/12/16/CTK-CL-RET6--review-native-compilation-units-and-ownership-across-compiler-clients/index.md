---
Title: Review native compilation units and ownership across compiler clients
Ticket: CTK-CL-RET6
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: ProgramEntry, EntryPlan and onEntry
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Invocation, activation and frame-local ownership
    - Path: repo://apps/common-lisp/test/entry.test.ts
      Note: Reentry and lifetime regression cases
    - Path: repo://ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py
      Note: Independent six-policy audit
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T04:48:38.759253771-05:00
WhatFor: ""
WhenToUse: ""
---

# Review native compilation units and ownership across compiler clients

## Objective

A compiler that installs every saved function before the first call can spend most of its startup work preparing code the application never runs. Count the demand for complete compiler units before changing the ownership model. Then implement an explicit way to request compilation on a program entry, use it through the existing backend interface and compare the resulting behavior and costs.

- [Intern guide and decision record](design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md)
- [Chronological diary](log/01-implementation-diary.md)
- [Experiments](scripts/) and [Gate definitions](gate/)
- [Evidence](sources/), [tasks](tasks.md) and [changes](changelog.md)

The parent is CTK-CL-ROADMAP. The inputs are the CTK-CL-016 native backend, the CTK-CL-RET5 transfers, the CTK-CL-017 system and image loaders and the CTK-CL-018 qualification candidate. This review works on its own branch. It does not silently change the candidate under qualification.

## Outcome

Commit `d1d11ad` implements program activation. The [verified study](design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md#measured-decision) and [project report](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET6%20-%20Compiling%20a%20Common%20Lisp%20program%20when%20it%20is%20first%20called.md) document a large gain when restoring an image and a negative result during source boot. The VM remains the default.
