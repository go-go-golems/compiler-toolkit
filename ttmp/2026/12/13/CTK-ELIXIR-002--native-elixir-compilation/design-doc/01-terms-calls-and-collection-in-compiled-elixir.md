---
Title: Terms calls and collection in compiled Elixir
Ticket: CTK-ELIXIR-002
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/rtq/gc.ts
      Note: Existing integration example
    - Path: repo://packages/backend/src/compile.ts
      Note: Native consumption
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Moving heap discipline
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Optimizer ordering
    - Path: repo://packages/mid/src/opt/tre.ts
      Note: Self recursion optimization
ExternalSources: []
Summary: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
LastUpdated: 2026-12-13T10:32:25.963549559-05:00
WhatFor: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
WhenToUse: "Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum."
---

# Terms calls and collection in compiled Elixir

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Domain and acceptance program

Compile 08's sequential programs and values. Extend normalization and Ex eval with anonymous functions of known arity, lexical capture and application, then lower them through the same representation. The native target is the existing x86-64 and AArch64 route. Reuse Wasm emission for portable inspection. Requiring a BEAM-compatible binary or scheduler would introduce a second runtime architecture outside this language subset.

Start with `Demo.sum([2, :skip, 5], 0)`. Then return a tuple containing the result and an original list tail, force a collection between construction and projection, and pass a capturing closure across the same boundary. A correct scalar result alone cannot demonstrate pointer, alias or lifetime safety.

## Representation decision

Treat a language value as a tagged machine word. Begin by comparing Mid i32 and i64 using the smallest integer and heap fixture on the chosen memory model. Derive the small-integer bounds from word width and tag bits. Measure immediate hit rate, object bytes, register pressure and helper calls on the corpus. Select one ABI and record the tag table, alignment, signed shifts and field offsets before implementing the rest. Keep addresses distinct from encoded terms. Neither the JS calling convention nor its object maps are part of this ABI.

Distinguish atoms, empty list, small integers and heap references. Nil and booleans are atoms. Use a per-program atom table. Heap layouts describe cons head and tail, tuple arity and fields, large integer sign and magnitude, and closure entry plus captures. Generate scanner metadata from the chosen layouts. Scalar lengths, code indices and integer limbs must never be traced as tagged references. For overflow, use exact signed magnitude helpers for the supported arithmetic and comparisons, normalizing back to immediates when possible. Do not silently wrap machine arithmetic.

## Calling and memory discipline

- Declare local functions before bodies. Resolve known local calls directly. A closure carries a code-table index, arity and environment. Keep language failure propagation explicit at call boundaries. Pattern failure still selects the next row until matching is exhausted.
- Lower self-tail transfers as block jumps. Check mutually recursive tail transfers for constant native stack use. For statically known recursive groups use a shared dispatch loop with a function selector and argument slots. If an indirect tail call cannot use a target-supported tail transfer, use a tail dispatcher for that path. Ordinary non-tail calls retain a return continuation. The Mid self-recursion optimizer alone cannot establish this language property.
- Use the chosen runtime implementation from 09. A single sequential heap with a copying collector is the initial design. A bump-only arena is useful to measure the first program but cannot reclaim discarded list cells. Decide space sizing through measured live data and memory limits. Test collection during construction and nested calls.
- Mark root-producing Mid values. Configure the existing precise `keepGcRoots` path with the runtime's root globals, overflow function and collector names. Place it after lowering and before the shared optimizer. A raw address calculated before collection cannot be used after a move. Recompute field addresses from the reloaded term. Retain all live-value diagnostics. Root releases must cover returns and tail transfers.

## Optimization sequence

First expose proven shape information from matching. A successful cons test permits direct head and tail projections on that edge. Being an integer does not imply fitting the machine immediate range. Specialize addition only with an overflow path. Try scalar replacement on a constructed tuple consumed by local projections. Compare allocation counts and inspect remaining collector calls. Do not apply reassociation rules relying on machine wrapping to generic Elixir arithmetic.

## Evidence and exit

Compare canonical outputs and observable failures against trusted Elixir and the Ex corpus. Include signed boundary crossings, nested tuples, captured values after movement, mutually recursive tail calls and repeated failed guards. Use a deep tail workload with stack usage observed across increasing input lengths. Record movement counts, peak live bytes, root saves and reloads, generated size and scheduled native timings. State whether parsing, startup or I/O is included in comparisons with BEAM. Attach gate verdicts and identify any unsupported host tooling.

## Later

- Per-process heaps and preemptive scheduling depend on a future actor model.
- Collection fusion needs concrete library semantics and allocation measurements first.

## Review handoff

Demonstrate equivalent values, failures and tail behavior before reporting allocation, code size and throughput changes. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
