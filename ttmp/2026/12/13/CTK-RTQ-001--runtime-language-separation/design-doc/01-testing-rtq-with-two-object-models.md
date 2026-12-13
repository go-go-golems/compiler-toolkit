---
Title: Testing RTQ with two object models
Ticket: CTK-RTQ-001
Status: active
Topics:
    - js
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/image.ts
      Note: Image registration
    - Path: repo://apps/js/src/rtq/check.ts
      Note: Current binding dependencies
    - Path: repo://apps/js/src/rtq/classes.ts
      Note: Class lookup and memoization
    - Path: repo://apps/js/src/rtq/gc.ts
      Note: Heap scanner
    - Path: repo://apps/js/src/rtq/lib.ts
      Note: Runtime construction
ExternalSources: []
Summary: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
LastUpdated: 2026-12-13T10:32:24.122656035-05:00
WhatFor: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
WhenToUse: "Use the import census and the cons and tuple fixtures from 08. Coordinate the term ABI with 10 and the builder with 07."
---

# Testing RTQ with two object models

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## What crosses the boundary

RTQ compiles the helper functions used by the JS runtime. Existing sources in `apps/js/runtime` use machine values, tagged class unions, casts, labels, allocation and throwing externs. The checker refers to `Smi`, `CLASS_MAPS`, the `JSReceiver` exception for map transitions and the concrete extern registry. The layout cache in `rtq/classes.ts` reads the checked JS sources. Heap and GC construction call back into those definitions.

The supported comparison is the present JS library plus small Elixir functions for cons allocation, tuple access, atom discrimination and preserving a term across a collecting call. Use 08's canonical terms. No claim of arbitrary object-model support follows from one additional language.

## First deliverable regardless of extraction

Break the observed checker cycle at the source. The current parse step already accepts a filename and text. Supply the checker a catalog of declared extern names, effects, permitted representation tests and assignment policy. Keep concrete extern emission in lowering. Derive both views from the same bindings to avoid mismatched throwing behavior. Make source reading an explicit host operation.

```text
host reads sources → parse → check with declarations → checked definitions
                                      ↓
                         layout for this definition and tagging
                                      ↓
               concrete bindings + module builder → Mid runtime functions
```

Replace module-wide layout lookup with lookup owned by the checked runtime and its tagging. Keep representation constants independent of class lookup. Move the declaration of memory globals out of the cycle between the code generator and GC helpers. Have the JS runtime composition root select and install the collector, roots and image tables explicitly. The parent probe's simulated checker cut leaves these two cycles intact, so checking alone cannot finish the work.

Split `rtq/check.ts` into declarations, expression and statement checking, narrowing and call effects. Split `lib.ts` around 07's builder and the JS-specific heap, tags and argument convention. Organize large RTQ sources by existing algorithm boundaries. For example, split regexp compilation from matching and decimal parsing from formatting. Verify declaration order and instance numbering dependencies before changing the loader's base-first ordering.

## An experiment with an explicit stopping point

Construct a tuple containing a nonempty list. Keep the tuple live, allocate another cell, force collection and read the original head. Also distinguish nil, an empty list, an integer and an atom through a checked branch. Give RTQ and the direct Mid experiment the same layout, GC placement, exported signature and expected result. Use the ticket experiment area for the comparison. Only the selected route becomes production code.

| Inspect | Evidence |
|---|---|
| Type model | Which operations need a fake JS map, Smi conversion or unchecked cast? |
| Heap | Can the scanner derive exactly the pointer positions without encoding JS roots in Elixir? |
| Author experience | Source and binding code required, source positions on diagnostics, changed files to add a field |
| Compiled behavior | Native values under forced movement, allocation count, code size, compile time and peak memory |

If a small declarative representation interface suffices, move syntax, checking, layout and common lowering into `packages/rtq`. Both apps supply their own bindings. If the general interface would encode essentially an entire second checker, keep RTQ in JS and build Elixir runtime functions directly on 07. Do not require Elixir to adopt V8 tags to justify reuse.

## Exit

Rerun the census on the selected boundary. Exercise the RTQ compiler, classes, builtin fixtures, wrong bindings, image construction and JS GC stress. Test independently checked programs with equal class names and different layouts. Deliver the selected term construction entry and scanner assumptions to 10, including any representation issues the experiment exposed.

## Later

- A common moving collector needs compatible scanning, lifetime and space policies from actual language runtimes.

## Review handoff

A negative extraction decision is complete when it identifies the required JS assumptions and leaves one supported runtime path per language. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).

## Decision after the native experiment

Use direct Mid for Elixir and keep RTQ in the JS workspace. Both routes can preserve a marked term across a move. The choice follows from where the representation work happens. In [the RTQ source](../scripts/02-terms.rtq), Cons, Tuple, First and MoveNow are externs. The host [implements all four](../scripts/02-terms.mjs) with the same Mid operations needed by the direct program. An RTQ machine word has no record of which results require relocation. The allocating extern must attach `GC_ROOT`. A JS class would supply more structure but its object starts with a JS map and its tagged fields follow the selected JS tagging. A term header and the two low tag bits have a different interpretation. Adding a field changes the allocator, accessor and scanner in either implementation. RTQ can locate errors in the orchestration source, but cannot check those three operations for agreement.

The experiment uses a fixed graph. A list stores the encoded integer 42 and the empty list. A tuple stores the list and an atom. One extra list becomes unreachable. The call copies exactly the live pair of cells, rewrites the inner link and root, and clears all old words. This is sufficient to falsify an omitted reload. It tests neither arbitrary traversal nor space exhaustion. A general collector must read the header to find term fields, test their low bits, and handle sharing by forwarding each object once. Payload words of a large integer must never be traced as pointers.

| Route | Term bits | Bytes allocated | Globals | Assembly characters | Root stores / reloads |
|---|---:|---:|---:|---:|---:|
| Direct | 32 | 36 | 3 | 5,709 | 1 / 1 |
| RTQ | 32 | 36 | 13 | 6,911 | 1 / 1 |
| Direct | 64 | 72 | 3 | 5,921 | 1 / 1 |
| RTQ | 64 | 72 | 13 | 7,123 | 1 / 1 |

The [eight records](../sources/terms.ndjson) include the four unmarked controls. All marked cases returned hexadecimal `a8`, or `42 << 2`. Every control trapped on the missing root. The five classification probes distinguished nil, the empty list, a small integer, another atom and a pointer. One root reserves eight bytes at either width. Each of the three allocations uses a header and two words. Text length includes assembler directives. Process high-water marks of 114,052 to 123,908 KiB accumulate over the entire run and cannot compare compilers. No isolated timing was collected. The decision depends on representation ownership, not speed.

The JS implementation now keeps the declaration catalog separate from its checked use. Class layouts depend on the definition and tagging. The host installs them on each module. The census no longer finds the checker cycle. Use the [gate configuration](../gate/62-rtq.ts) and [diary](../log/01-design-diary.md) to repeat this comparison before considering a separate language package.
