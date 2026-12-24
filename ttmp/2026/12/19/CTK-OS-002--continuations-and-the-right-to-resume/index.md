---
Title: Continuations and the right to resume
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/textbook/lib/machine.js
      Note: Snapshot and restore
    - Path: repo://os/textbook/lib/os9b.js
      Note: Teaching migration world
    - Path: repo://packages/backend/src/common/regalloc.ts
      Note: Target register locations
ExternalSources: []
Summary: A chapter draft and handoff for a first portable compiled continuation and an exclusive right to resume it.
LastUpdated: 2026-12-19T17:05:36.079003102-05:00
WhatFor: Separate the compiler, migration and resource service obligations for Courier and Continuum.
WhenToUse: For onboarding, experiment design and review of the future prototype.
---

# Continuations and the right to resume

## Start here

Read [Moving a running computation and deciding who may resume it](design-doc/01-moving-a-running-computation-and-deciding-who-may-resume-it.md). A worked nested call leads to a compiler design and a lost-acknowledgement exercise. The guide follows the book's Chapters 18 and 23 and explains the implications for Courier, Continuum, live update and Glass.

**Scope.** This ticket contains the design and a handoff. The compiler, runtime, textbook sources and gate configuration are unchanged. The implementation tasks remain open for the colleague.

## Reading paths

- A new contributor can follow §§1–3 with the existing Chapter 18 migration sketch.
- A compiler implementer can derive the four live words in §§4–6 and compare the proposed Mid lowering with native stack maps.
- An OS implementer can follow §§7–9 to separate one-shot admission, stale owners and repeated external effects.
- A reviewer can use §10 to ask for entry traces, a real cross-machine image, an ownership record and an effect record. §11 lists deferred work.

## Ticket records

- [Tasks and colleague handoff](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)
