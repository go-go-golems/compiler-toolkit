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
    - Path: repo://os/courier/src/home.ts
      Note: Admission and recovery
    - Path: repo://os/courier/src/store.ts
      Note: Durable decisions
    - Path: repo://os/courier/test/recovery.test.ts
      Note: Reproducible failure schedules
    - Path: repo://os/textbook/chapters/18-migration.md
      Note: Moving a running process
    - Path: repo://os/textbook/chapters/23-frontiers.md
      Note: Typed continuations and the right to resume
    - Path: repo://packages/continuations/src/lower.ts
      Note: Compiled start and resume entries
    - Path: repo://packages/continuations/src/plan.ts
      Note: Portable plans and liveness
    - Path: repo://packages/mid/README.md
      Note: Compiler interfaces on the main baseline
    - Path: repo://packages/mid/src/legalize.ts
      Note: Fixed guest bounds
ExternalSources: []
Summary: Implemented Courier with an optional compiler transformation, explicit guest memory limits and a transactional home.
LastUpdated: 2026-12-19T18:12:48.693314542-05:00
WhatFor: An implementation handoff that follows the review of CTK-OS-002.
WhenToUse: Before building or assessing the next Courier implementation.
---

# Courier as an optional Mid extension

## Start with the guide

[Building Courier with portable continuations and a recoverable kernel](design-doc/01-building-courier-with-portable-continuations-and-a-recoverable-kernel.md) is the implementation guide. It records the proposal before implementation. Read the [project report](reference/01-moving-compiled-processes-between-machines-with-courier.md) for the resulting API, decision log and measured transfers.

- **Learn the model** in §§1–2. Build a nested sum by hand and locate the optional compiler package.
- **Build the compiler** with §§3–5. Derive the fields, emit resume functions, protect memory and reconstruct a stopped process.
- **Build the kernel** with §§6–8. Admit one worker, advance a durable console and recover from a saved image that predates the last effect.
- **Review an implementation** against §§9–11. Evaluate the frontend boundaries, failure schedules, two-host handoff and cost measurements.

## Baselines and decision

Main at `b09a630` supplies the toolchain and textbook. The implementation reviewed for CTK-OS-002 lives at `c22d462` on `ctk-os-002/courier`. The implementation on `ctk-os-003/modular-courier` retains the original return-on-stop strategy and general Mid utilities. Commit `2ae00cd` extracts the compiler, `4970747` protects guest memory, `1c3002d` implements the transactional home and `08629b2` records both native transfers. The design includes the five review findings as acceptance cases.

## Publication and verification

The [technical report](reference/01-moving-compiled-processes-between-machines-with-courier.md) was published to go-go-parc main in `d76b2a6`. The [experiment guide](reference/02-reproducing-the-courier-experiments.md) records how to repeat the native moves and measurements. The report checker is `scripts/03-check-report.py`.

At publication, r11788 on implementation commit `1c3002d` had passed 2,760 of 2,977 items. Only x86-64 JavaScript remained. Request r11915 separately covers the JavaScript frontend corpus and Test262. Use `npm run -s gate -- status r11788` and `npm run -s gate -- status r11915` for the current results. No full integration verdict is claimed.

## Records

- [Implementation diary](log/02-implementation-diary.md)
- [Experimental protocol and inputs](reference/02-reproducing-the-courier-experiments.md)
- [Tasks and implementation milestones](tasks.md)
- [Design diary and delivery receipt](log/01-courier-design-diary.md)
- [Changelog](changelog.md)
