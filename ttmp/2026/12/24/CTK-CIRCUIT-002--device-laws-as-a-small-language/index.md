---
Title: Device laws as a small language
Ticket: CTK-CIRCUIT-002
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/24/CTK-CIRCUIT-002--device-laws-as-a-small-language/scripts/01-try-laws.sh
      Note: Runs the application's tests on the prototype
ExternalSources: []
Summary: Device laws of apps/circuit as formulas in a small language, with derived slopes. A guide for implementers and a prototype.
LastUpdated: 2026-12-24T08:26:20.830391613-05:00
WhatFor: Finding the guide, the prototype and its evidence
WhenToUse: Before changing how apps/circuit describes devices
---

# Device laws as a small language

A proposal with a prototype. `apps/circuit` itself is unchanged.

- [Guide](design-doc/01-device-laws-as-text-with-derived-slopes.md): how the compiler works, the language, the derivation, the plan and the open decisions. Start here.
- [Diary](log/01-diary.md): what was done and what failed.
- [Tasks](tasks.md) and [changes](changelog.md).
- [scripts](scripts/): `01-try-laws.sh` runs the application's tests on the prototype in `laws/`.
- [sources](sources/): the output of those runs.
