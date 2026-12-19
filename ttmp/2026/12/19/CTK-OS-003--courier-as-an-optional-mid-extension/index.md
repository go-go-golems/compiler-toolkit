---
Title: Courier as an optional Mid extension
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/textbook/chapters/18-migration.md
      Note: Moving a running process
    - Path: repo://os/textbook/chapters/23-frontiers.md
      Note: Typed continuations and the right to resume
    - Path: repo://packages/mid/README.md
      Note: Compiler interfaces on the main baseline
ExternalSources: []
Summary: Design Courier around an optional compiler transformation, explicit guest memory limits and a transactional home.
LastUpdated: 2026-12-19T18:12:48.693314542-05:00
WhatFor: An implementation handoff that follows the review of CTK-OS-002.
WhenToUse: Before building or assessing the next Courier implementation.
---

# Courier as an optional Mid extension

## Start with the guide

[Building Courier with portable continuations and a recoverable kernel](design-doc/01-building-courier-with-portable-continuations-and-a-recoverable-kernel.md) is the implementation guide. This ticket contains the proposed design. It leaves the compiled runtime and the existing agent worktree unchanged.

- **Learn the model** in §§1–2. Build a nested sum by hand and locate the optional compiler package.
- **Build the compiler** with §§3–5. Derive the fields, emit resume functions, protect memory and reconstruct a stopped process.
- **Build the kernel** with §§6–8. Admit one worker, advance a durable console and recover from a saved image that predates the last effect.
- **Review an implementation** against §§9–11. Evaluate the frontend boundaries, failure schedules, two-host handoff and cost measurements.

## Baselines and decision

Main at `b09a630` supplies the toolchain and textbook. The implementation reviewed for CTK-OS-002 lives at `c22d462` on `ctk-os-002/courier`. In an isolated implementation branch, retain its return-on-stop strategy and general Mid utilities. Extract an optional module transformation, separate the kernel responsibilities and replace the line journal with transactional state. The design includes the five review findings as acceptance cases.

## Records

- [Tasks and implementation milestones](tasks.md)
- [Design diary and delivery receipt](log/01-courier-design-diary.md)
- [Changelog](changelog.md)
