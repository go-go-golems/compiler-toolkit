---
Title: What circuits need from the toolkit
Ticket: CTK-HDL-001
Status: review
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/docs/circuits.md
      Note: A small hardware compiler, from words to checked gates
    - Path: repo://packages/toolkit/docs/guide.md
      Note: The changed functions, in sections 2, 7, 10, 11 and 19
    - Path: repo://packages/toolkit/test/circuits.test.ts
      Note: The same compiler as a test
    - Path: repo://packages/toolkit/src/lower.ts
      Note: Lowerings in which one value becomes a list
    - Path: repo://packages/toolkit/src/rules.ts
      Note: Commutative patterns, and the limit of rule firings
    - Path: repo://packages/toolkit/src/std/passes.ts
      Note: cse and sweep
ExternalSources: []
Summary: The toolkit gets what a compiler for circuits needs: commutative ops, common subexpressions, registers in a cycle, and lowerings from words to lists of bits.
LastUpdated: 2026-12-23T23:50:00-05:00
WhatFor: Review the changes to the toolkit, and find out where they were needed.
WhenToUse: Before building a compiler for hardware on the toolkit, or before changing cse, sweep or lowerings to many values.
---

# What circuits need from the toolkit

A textbook about FPGA place and route needed a front end: Verilog to words, words to gates, gates to look-up tables,
tables to logic cells. All four programs are IRs of the toolkit. One run of a function is one clock cycle: it reads the
registers, computes, and says with an op `next` what each register holds in the next cycle. This ticket contains the
changes that this work asked of the toolkit.

Start with [circuits.md](../../../../../packages/toolkit/docs/circuits.md). It builds a small hardware compiler in five
steps. The [diary](log/01-diary.md) says which program needed which change and what went wrong. See also the
[tasks](tasks.md) and [changes](changelog.md).

## Result

- **Commutative ops.** An op with `commutative: true` matches a pattern in both orders, and `cse` sees through the order.
- **`tk.std.cse` and `tk.std.sweep`.** `sweep` also removes registers that only feed each other, which `dce` cannot see.
- **`tk.lower(From, To, name, { many: true })`.** One value may become a list of values, for example a word its bits.
  `.same(…)` copies the ops that both IRs have.
- **`eval` gets the value** as its fourth argument, so that an op can ask for the name of the register that it reads.
- **Stages keep their old value** if the new one is the same (`{ same }`), so a remark in the source text stops at the
  first stage.
- **Three traps say so now:** a second pass in `tk.fixpoint`, an op called like a method of the builder, and a limit of
  rule firings that was too small for a netlist.

## Open

- `npm run gate -- pr` has not run: this work had no access to uu and bling. The diary lists what ran locally.
- Values have no types. The width of a word is an attribute, and the toolkit does not check that two widths fit.
- An op has at most one result. A full adder needs two ops, and a memory with 16 output bits needs seventeen.
- There is no parser for the printed form of a function.
