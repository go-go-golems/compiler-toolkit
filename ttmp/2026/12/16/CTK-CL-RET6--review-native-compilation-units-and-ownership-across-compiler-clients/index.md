---
Title: Review native compilation units and ownership across compiler clients
Ticket: CTK-CL-RET6
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T02:44:35.000429301-05:00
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
