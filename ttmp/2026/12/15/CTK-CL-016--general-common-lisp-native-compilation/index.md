---
Title: General Common Lisp native compilation
Ticket: CTK-CL-016
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Plan and link the resumable native path
    - Path: repo://apps/common-lisp/test/native-machine.test.ts
      Note: Relocation, dynamic callbacks and recovery
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Check and compile the target memory interface
ExternalSources: []
Summary: Grow from the scalar pilot to a general backend with checked values, moving-heap roots, multiple values, dispatch and nonlocal transfers.
LastUpdated: 2026-12-16T01:56:04.163791771-05:00
WhatFor: Grow from the scalar pilot to a general backend with checked values, moving-heap roots, multiple values, dispatch and nonlocal transfers.
WhenToUse: Read before planning or changing this subsystem.
---

# General Common Lisp native compilation

[Design and implementation guide](design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

The general backend is selectable on x64 and AArch64. The [full checkpoint](sources/cl16-resume.txt) passed 2,655 obligations. The [historical run](sources/cl16-replay.txt) passed 42,612. The [paired timing report](sources/42-paired.txt) shows why the portable VM remains the default. See [the implementation record](design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md#implementation-record) for the call protocol, failed approaches and the target costs.

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Grow from the scalar pilot to a general backend with checked values, moving-heap roots, multiple values, dispatch and nonlocal transfers.
