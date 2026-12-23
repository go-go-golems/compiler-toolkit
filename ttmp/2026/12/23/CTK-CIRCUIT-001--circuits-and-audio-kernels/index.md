---
Title: Circuits and audio kernels
Ticket: CTK-CIRCUIT-001
Status: review
Topics:
    - frontend
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/README.md
      Note: What the application does, how to run it, and its limits
    - Path: repo://apps/circuit/src/netlist.ts
      Note: The front end that eliminates once, on symbols
    - Path: repo://apps/circuit/test/reference.ts
      Note: The simulator that every target is compared with
ExternalSources: []
Summary: apps/circuit compiles circuits and audio kernels to arithmetic without a solver, for WebAssembly, SIMD, GLSL, WGSL and JavaScript.
LastUpdated: 2026-12-23T23:03:03.168241483Z
WhatFor: Finding the decisions and the evidence behind apps/circuit
WhenToUse: Before changing the order of elimination, the levels, or what the targets are compared with
---

# Circuits and audio kernels

New here? The [application's README](../../../../../apps/circuit/README.md) explains what goes in and what comes out.

- [Design](design-doc/01-a-netlist-becomes-straight-line-code.md): the decisions, their reasons, and what is open.
- [Diary](log/01-diary.md): what was done, what failed, and what a reviewer should look at.
- [Tasks](tasks.md) and [changes](changelog.md).
- [scripts](scripts/): break the compiler on purpose.
- [sources](sources/): the output of the long runs.
