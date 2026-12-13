---
Title: Research JVM bytecode as a compiler-toolkit frontend and backend
Ticket: CTK-JVM-001
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:21:27.112732303-05:00
WhatFor: ""
WhenToUse: ""
---

# Research JVM bytecode as a compiler-toolkit frontend and backend

## Overview

The research prototype imports a Java 21 integer method with a stack join into Mid and emits three JVM classes, two built from Mid alone. OpenJDK verified and executed the generated classes. Both toolkit modes agreed on all 15 inputs per method. The study also demonstrates a subtraction error that passed JVM verification and a difference in signed division semantics. Production compiler support remains a separate implementation project.

## Key Links

- [Design and experiments](design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md)
- [Implementation diary](log/01-implementation-diary.md)
- [Class reader and Mid importer](scripts/01-import.mjs)
- [Class writer and stack maps](scripts/02-emit.mjs)
- [Runner and independent arithmetic checks](scripts/03-roundtrip.mjs)
- [Final disassembly, Mid and results](sources/resident-run.txt)
- [Deliberate arithmetic fault](sources/fault-excerpt.txt)

## Status

Current status: **active**

## Topics

- backend
- tooling

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.
