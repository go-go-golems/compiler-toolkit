---
Title: Computed goto, tail calls by address, and threaded interpreters
Ticket: CTK-GOTO-001
Status: review
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/docs/computed-goto.md
      Note: The user guide
    - Path: repo://packages/mid/docs/computed-goto-implementation.md
      Note: How it works in Mid and in each backend
    - Path: repo://packages/mid/src/goto.ts
      Note: The four operations, and the join to one goto per function
    - Path: repo://packages/backend/src/common/tables.ts
      Note: Which tables never change, and the tables of code addresses made from them
    - Path: repo://packages/backend/src/wasm/reducible.ts
      Note: What making a loop reducible may copy in all
    - Path: repo://packages/meaning/src/machine.ts
      Note: The interpreters made from the meanings of ops
ExternalSources: []
Summary: Mid programs can keep code addresses and jump to them, inside a function or by a tail call. That is what direct threaded interpreters need, and packages/meaning makes them.
LastUpdated: 2026-12-23T15:45:00-05:00
WhatFor: Review the computed goto of Mid and the changes to the backends, and repeat the measurements in the guides.
WhenToUse: Before changing how a backend compiles a goto or a tail call, or before adding a pass that copies code.
---

# Computed goto, tail calls by address, and threaded interpreters

A direct threaded interpreter ends each handler with a jump to the address of the next one. Mid could not say that: it
had no code addresses. Now it has four operations for them, as a fragment that a program can add. `goto` jumps inside a
function and `tail.goto` between functions.

Start with the [user guide](../../../../../packages/mid/docs/computed-goto.md). The
[implementation guide](../../../../../packages/mid/docs/computed-goto-implementation.md) explains the design and the
code of each backend. The [diary](log/01-diary.md) has what went wrong on the way, and what to review first. The
[scripts](README.md) print the reported numbers again. See also the [tasks](tasks.md) and [changes](changelog.md).

## Result

- On the ESP32-P4 cycle model, a direct threaded interpreter takes 14 to 24% fewer cycles for each bytecode instruction
  than the best one with a switch.
- An indirect tail call on x86-64 through a table that never changes takes 2 to 4 instructions instead of 11.
- RV32 has tail calls.
- Wasm code with a switch in every handler no longer grows without limit.

## Open

- `npm run gate -- pr` has not run: this work had no access to uu and bling. The diary lists what ran locally.
- The cycle counts come from the model. Nothing ran on a P4 board.
- AArch64 compiles a goto to a switch. That code was not run.
