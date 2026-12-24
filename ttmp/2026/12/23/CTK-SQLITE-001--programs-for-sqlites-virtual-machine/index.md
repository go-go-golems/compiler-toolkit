---
Title: Programs for SQLite's virtual machine
Ticket: CTK-SQLITE-001
Status: review
Topics:
    - frontend
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/sqlite/README.md
      Note: What the application does, how to run it, and its limits
    - Path: repo://apps/sqlite/docs/handout.md
      Note: Teaches the parts to a newcomer
    - Path: repo://apps/sqlite/src/vdbe.ts
      Note: The IR
ExternalSources:
    - https://sqlite.org/opcode.html
Summary: apps/sqlite gives the programs of SQLite's virtual machine an IR. Datalog rules and SQLite's own plans meet in it, and leave as bytecode or as WebAssembly that is made while a statement runs.
LastUpdated: 2026-12-23T15:10:00-05:00
WhatFor: Finding the decisions and the evidence behind apps/sqlite
WhenToUse: Before changing the IR, the way into SQLite, or what compiled code keeps rows in
---

# Programs for SQLite's virtual machine

New here? Read the [handout](../../../../../apps/sqlite/docs/handout.md) first. It explains Datalog, SQLite's machine and the toolkit from the start.

- [Design](design-doc/01-an-ir-for-sqlites-virtual-machine.md): where a program can enter SQLite, the decisions, and what is open.
- [Diary](log/01-diary.md): what was done, what failed, and what a reviewer should look at.
- [Tasks](tasks.md) and [changes](changelog.md).
- [scripts](scripts/): break the code on purpose, profile the bytecode, make the handout from its document.
- [sources](sources/): the output of the long runs.
