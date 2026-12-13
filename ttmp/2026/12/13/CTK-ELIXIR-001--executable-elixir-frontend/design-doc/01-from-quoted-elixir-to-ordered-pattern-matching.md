---
Title: From quoted Elixir to ordered pattern matching
Ticket: CTK-ELIXIR-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ir.ts
      Note: Executable operations
    - Path: repo://apps/typed/src/compiler.ts
      Note: Stage design
    - Path: repo://packages/toolkit/src/frag.ts
      Note: Block parameters and branches
    - Path: repo://packages/toolkit/src/std/graph.ts
      Note: Recursive call groups
ExternalSources: []
Summary: "Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable."
LastUpdated: 2026-12-13T10:32:22.707554339-05:00
WhatFor: "Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable."
WhenToUse: "Start with a guarded list sum through Code.string_to_quoted! and keep a normalized fixture usable without a local parser."
---

# From quoted Elixir to ordered pattern matching

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## First complete program

```elixir
defmodule Demo do
  def sum([], acc), do: acc
  def sum([h | t], acc) when is_integer(h), do: sum(t, acc + h)
  def sum([_ | t], acc), do: sum(t, acc)
end
```

For `Demo.sum([2, :skip, 5], 0)` the result is 7. The second clause recognizes a cons even when its guard fails. The third clause sees the original arguments and skips the atom. This single program tests clause priority, guards, arithmetic, binding scope and a tail back edge.

## Supported source and values

Build a private `apps/elixir` workspace using the public toolkit package with `ctk-source`. The initial corpus uses a module with named `def` and `defp` functions identified by name and arity, local calls, expression sequences, fresh variable bindings, integer literals and addition/subtraction, atoms including booleans and nil, fixed tuples, proper lists, `case` and ordered clauses. Patterns include literals, wildcards, variables, repeated variables within a pattern, tuple destructuring, empty lists and cons. Begin guards with `is_integer`, `is_atom`, strict equality and conjunction. A direct local recursive call in tail position transfers without growing the host stack. Reserve anonymous functions and application for the explicit extension in 10.

## Parser contract

Use a small build-host Elixir program calling `Code.string_to_quoted!` with source metadata. It parses text without running the source. In the observed guard probe the head is wrapped in `:when` and the cons appears as a singleton list containing a `:|` node. Inspect fixtures for literal pairs versus tuple constructor nodes, zero-argument calls versus variable contexts and keyword bodies before freezing the decoder. Translate only recognized forms into an explicit data format. Carry file and available positions. Represent integers as decimal text, atoms as named values, tuples and lists with distinct tags. Never infer an atom from a bare JSON string.

Prefer the installed parser over a bespoke grammar. The simpler approach of serializing arbitrary quoted data directly loses distinctions needed by the matcher. Keep conversion in one place, with explicit diagnostics at unsupported forms naming the construct and position. Keep trusted differential execution separate from parsing. For CI arrange the Elixir toolchain through gate configuration and provide checked-in normalized examples for browser inspection.

## From clauses to Ex

1. Resolve the function table and lexical bindings. Build a normalized tree with source spans. Reject unsupported macro calls at normalization with a message naming the form. No arbitrary expansion.
2. Compile ordered rows to decision nodes. Test tuple shape or cons before projecting fields. Bind into a tentative environment. A repeated variable compares terms structurally. Guard failure goes to the next viable row. Commit bindings only in the selected body. A missing function clause reports `no function clause matching in Demo.sum/2` for the example. Preserve the distinction between unmatched case and failed binding.
3. Lower decisions into `tk.frag.edges` blocks with explicit join parameters. Turn direct self-tail calls into jumps to a header that re-enters matching with new arguments. Use an explicit dispatcher for cross-function tail transfers as coverage grows. Keep non-tail return continuations separate.
4. Define Ex operations with evals over host bigint, interned atoms, immutable tuples and cons cells. Empty list and nil are distinct. Keep source locations on tests, projections and branches. Use one executable IR for reference inside CTK. Compare with the actual Elixir implementation externally.

Start with ordered tests. Share a shape decision only when the new path preserves binding environments, failure destinations and guard order. Measure repeated tests removed on nested tuple/list fixtures before introducing a more elaborate match compiler.

## Acceptance

Compare normalized terms and failure categories against trusted Elixir runs. Include empty input, overlapping rows, failed guards, repeated variables, equal but separately built tuples, nil versus empty list, integers beyond exact JS number range and recursion beyond host stack depth. Check IR structure and source attribution. Record parser and runtime versions alongside fixtures. Expose the decision tree and Ex snapshots to the existing workbench protocol.

## Later

- General macros, comprehensions, binaries, processes, OTP libraries and a standalone browser parser require separate language or deployment work.

## Review handoff

Publish the term fixtures, clause semantics, expected failures and source mapping for the runtime, native compiler and UI. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).

## First implementation checks

The unit file will compile one checked-in module for execution, decision inspection, IR structure and source attribution. Separate negative examples test normalization diagnostics. The same module will run in the installed Elixir toolchain for the trusted differential, including repeated bindings, guard fall-through, non-tail calls, deep tail calls and large integers. Checked-in normalized and reference outputs let hosts without BEAM run the semantic coverage. The live gate will compare the parser and reference results against those artifacts.
