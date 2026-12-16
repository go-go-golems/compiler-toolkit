---
Title: Review native runtime and compiler toolkit reuse
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
LastUpdated: 2026-12-15T10:05:32.570985867-05:00
WhatFor: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
WhenToUse: "Read before planning or changing this subsystem."
---

# Review native runtime and compiler toolkit reuse

[Design and implementation guide](design-doc/01-reviewing-native-call-boundaries-across-common-lisp-and-scheme.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure.

The revised guide uses the CL-016 implementation at `ff32cdc`. The [probe](scripts/00-boundaries.mjs) and [observations](sources/00-boundaries.log) establish the client contracts. The design was uploaded before implementation to `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp/CTK-CL-RET5 Reviewing call boundaries and frame ownership after native compilation.pdf`.
