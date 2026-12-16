---
Title: Review native runtime and compiler toolkit reuse
Ticket: CTK-CL-RET5
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native-transfer.ts
      Note: Backward region input analysis and direct service requests
    - Path: repo://packages/mid/src/functions.ts
      Note: Shared interpretation of function references
    - Path: repo://packages/mid/src/opt/slots.ts
      Note: Stable assignment for Scheme roots and Lisp lexicals
    - Path: repo://packages/run/src/native/snapshot.ts
      Note: Owned ranges from persistent guest memory
ExternalSources: []
Summary: Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure.
LastUpdated: 2026-12-16T02:36:11.833859213-05:00
WhatFor: Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure.
WhenToUse: Read before planning or changing this subsystem.
---

# Review native runtime and compiler toolkit reuse

[Design and implementation guide](design-doc/01-reviewing-native-call-boundaries-across-common-lisp-and-scheme.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure.

The revised guide uses the CL-016 implementation at `ff32cdc`. The [probe](scripts/00-boundaries.mjs) and [observations](sources/00-boundaries.log) establish the client contracts. The design was uploaded before implementation to `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp/CTK-CL-RET5 Reviewing call boundaries and frame ownership after native compilation.pdf`.

## Results

The [combined replay](sources/ret5-replay.txt) passed 155 checks and the [checkpoint](sources/ret5-checkpoint.txt) accepted 2,655. The [repeat timing](sources/47-repeat.txt) found a 0.6161 wall ratio relative to the original native crossings and 1.6919 relative to bytecode. The VM remains the default. The [published technical report](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET5%20-%20Stable%20slots%20and%20native%20call%20boundaries%20in%20Common%20Lisp%20and%20Scheme.md) covers both language clients.

The revised guide and three field studies are on reMarkable as `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/CTK-CL-RET5 Native call boundaries in Lisp and Scheme with measured decisions.pdf`.
