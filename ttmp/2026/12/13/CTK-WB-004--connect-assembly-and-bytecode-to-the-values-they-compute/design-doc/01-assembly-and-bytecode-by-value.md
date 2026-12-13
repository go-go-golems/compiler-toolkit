---
Title: Assembly and bytecode by value
Ticket: CTK-WB-004
Status: active
Topics:
    - workbench
    - backend
    - provenance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/rv32/emit.ts
      Note: records what each line is emitted for
    - Path: repo://packages/workbench/src/page/listing.ts
      Note: functions, branches and columns from the text
    - Path: repo://packages/workbench/src/page/output-view.ts
      Note: the Output view
ExternalSources: []
Summary: Each emitted line names the IR value it was emitted for, and one listing view connects every output to the followed value.
LastUpdated: 2026-12-13T14:06:59.160801582-05:00
WhatFor: ""
WhenToUse: ""
---

# Assembly and bytecode by value

## What a reader cannot do today

CTK-WB-003 lets a reader follow one value through every pass. The path ends at the last IR. Output shows assembly with
symbols, so the link from a value to the code is the whole function. x86-64 and AArch64 show the whole module as text.

The reader wants three answers: which instructions compute this value, which value this instruction belongs to, and
where a branch goes.

## Principles

1. **Recorded, not guessed.** A link between a line and a value comes from the emitter. A listing without records says so.
2. **The generated code does not change.** Recording is on request, like `keepOrigins`.
3. **One selection.** IR and Output follow the same value. Output adds only a cursor, which is the line being read.
4. **One listing for every target.** Columns, branch arrows, function scope and keys come from the text. Value links
   and register use appear where a target records them.

## Interfaces

```ts
// packages/backend/src/rv32/emit.ts
interface Made { value?: Value; part?: 'prologue' | 'epilogue' | 'copy' | 'slow path' | 'trap' }
EmitContext.made?: Map<Line, Made>        // filled while emitting; CompiledRv32.made with keepOrigins

// packages/rv32/src/print.ts
registers(m: Inst): { reads: string[]; writes: string[] }   // the operands, by the syntax printInst uses

// packages/workbench/src/adapter.ts
interface CodeLine { values?: number[]; part?: string; reads?: string[]; writes?: string[] }
OutputResult.code?: Record<number, CodeLine>                // by listing line; values are IRLine ids
```

Every line the RV32 emitter makes passes through `I()` or `label()`, so one variable holds what is being emitted.
Value ids are those of the IR snapshots. The last RV32 snapshot is taken after allocation, so it has the spills and
reloads too. The worker records lines of traced functions only.

A bytecode line belongs to the Ign values whose recorded position is that bytecode's offset. There can be several.

## Which lines belong to the followed value

A line belongs to the followed value when one of its values is on the followed path from the picked step onward, or was
made from such a value. Origins already on the path before the picked step are left out, because they can have other
descendants (the other half of a split 64-bit value). A value can own no line, for example a constant folded into an
immediate. The view then says that no instruction was recorded for it.

## Alternatives

- **A `loc` on each instruction in `rv32`'s `Inst`.** Simpler to look up. It puts a compiler's concern in the assembler's
  input, and each consumer would carry it. A side map has no cost when off.
- **DWARF line tables.** They map to source lines, not to IR values, and the page has the IR already.
- **Match registers and opcodes to the final IR.** That is a guess, and it fails on checks, copies and spills.

## Not in this ticket

x86-64 and AArch64 value links. Their emitters build text and then edit it (folding, relaxation), so the record has to
survive those steps. Comparing assembly across settings.
